(() => {
  'use strict';

  const I18N = window.I18N;
  const t = I18N.t;

  // Shown in the About section of the footer. Empty fields are left out.
  const AUTHOR = {
    name: { el: 'Ιωάννης Τσούρος', en: 'Ioannis Tsouros' },
    bio: {
      el: 'Ο Ιωάννης Τσούρος είναι ερευνητής στις μεταφορές και την κινητικότητα· μελετά πώς μετακινούνται οι άνθρωποι και πώς η πολιτική μπορεί να το αλλάξει. ' +
        'Είναι Lead Scientist και συνιδρυτής της MobyX και εξωτερικός επιστημονικός συνεργάτης του Εργαστηρίου Μεταφορών και Λήψης Αποφάσεων του Πανεπιστημίου Αιγαίου.',
      en: 'Ioannis Tsouros is a transportation and mobility researcher working on how people travel and how policy can change it. ' +
        'He is Lead Scientist and co-founder of MobyX, and an external scientist at the Transportation and Decision-Making Laboratory of the University of the Aegean.',
    },
    links: [
      { label: 'website', href: 'https://www.jtsouros.site' },
      { label: 'LinkedIn', href: 'https://www.linkedin.com/in/ioannis-tsouros-ba582243' },
      { label: 'MobyX', href: 'https://mobyx.co' },
      { label: 'TransDem', href: 'https://transdem.gr' },
      { label: 'GitHub', href: 'https://github.com/acesonic7' },
      { label: 'source', href: 'https://github.com/acesonic7/erchetai' },
    ],
  };

  const DEMO = { lat: 37.9755, lon: 23.7348 };       // Syntagma Square
  const REFRESH_MS = 20000;
  const RETRY_MS = 8000;
  const FETCH_TIMEOUT_MS = 8000;
  const FAR_M = 3000;
  const VISIBLE_ROWS = 6;
  const LISTED_STOPS = 5;     // the map shows every stop we got; the list only the closest
  // ?simulate=live-down  -> server skips the live feed (timetable fallback)
  // ?simulate=offline    -> every request fails (saved-data fallback)
  const SIM = new URLSearchParams(location.search).get('simulate');

  const app = document.getElementById('app');
  const locateBtn = document.getElementById('locate');
  const langBtn = document.getElementById('lang');
  const homeBtn = document.getElementById('home');

  const state = {
    view: 'intro',        // intro | main
    locating: false,
    finding: false,       // waiting for the nearby-stops answer
    locError: '',         // translation key
    demo: false,
    pos: null,            // {lat, lon}; kept in memory only
    stops: [],
    stopId: null,
    dep: null,            // last departures payload for stopId
    offline: false,       // last request to our server failed
    showAll: false,
    legend: false,
    mapBig: false,
  };
  let timer = 0;
  let seq = 0;

  // ------------------------------------------------------------ helpers

  const store = {
    get(key) {
      try { return JSON.parse(localStorage.getItem('app:' + key)); } catch (e) { return null; }
    },
    set(key, value) {
      try { localStorage.setItem('app:' + key, JSON.stringify(value)); } catch (e) { /* full or blocked */ }
    },
  };

  function saveDepartures(id, payload) {
    store.set('dep:' + id, payload);
    const keys = (store.get('depkeys') || []).filter((k) => k !== id);
    keys.unshift(id);
    keys.splice(12).forEach((k) => { try { localStorage.removeItem('app:dep:' + k); } catch (e) { /* ignore */ } });
    store.set('depkeys', keys);
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Athens' });
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' });
  const clock = (ms) => timeFmt.format(new Date(ms));
  const niceDate = (iso) => new Intl.DateTimeFormat(I18N.locale, { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(iso + 'T12:00:00'));

  function distance(m) {
    if (m < 1000) return Math.round(m / 10) * 10 + ' ' + t('metres');
    const km = m / 1000;
    const digits = km < 100 ? 1 : 0;
    return km.toLocaleString(I18N.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' ' + t('km');
  }

  async function api(path, body) {
    if (SIM === 'offline') throw new Error('simulated offline');
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const opts = { signal: ctrl.signal, cache: 'no-store' };
      if (body) {
        opts.method = 'POST';
        opts.headers = { 'Content-Type': 'application/json' };
        opts.body = JSON.stringify(body);
      }
      const res = await fetch(path, opts);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(to);
    }
  }

  // ----------------------------------------------------------- location

  function locate() {
    if (!('geolocation' in navigator)) {
      state.locError = 'errNoGeo';
      return render();
    }
    state.locating = true;
    state.locError = '';
    render();
    navigator.geolocation.getCurrentPosition(
      (p) => {
        state.locating = false;
        setPosition(p.coords.latitude, p.coords.longitude, false);
      },
      (err) => {
        state.locating = false;
        state.locError = err.code === 1 ? 'errBlocked' : 'errFailed';
        render();
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  async function setPosition(lat, lon, demo) {
    state.view = 'main';
    state.demo = demo;
    state.pos = { lat, lon };
    state.locError = '';
    state.finding = true;
    state.stops = [];
    state.stopId = null;
    state.dep = null;
    clearTimeout(timer);
    const mine = ++seq;
    render();

    let res = null;
    try {
      res = await api('/api/nearby', { lat: +lat.toFixed(5), lon: +lon.toFixed(5) });
      store.set('nearby', res);
      state.offline = false;
    } catch (e) {
      res = store.get('nearby');   // last stops this device saw
      state.offline = true;
    }
    if (mine !== seq) return;
    state.finding = false;
    state.stops = (res && res.stops) || [];
    if (state.stops.length) selectStop(state.stops[0].id);
    else render();
  }

  function goHome() {
    seq++;
    clearTimeout(timer);
    state.view = 'intro';
    state.locating = false;
    state.finding = false;
    render();
    window.scrollTo({ top: 0 });
  }

  // --------------------------------------------------------- departures

  function selectStop(id) {
    if (id === state.stopId) return;
    state.stopId = id;
    state.dep = null;
    state.showAll = false;
    render();
    window.scrollTo({ top: 0 });
    refresh();
  }

  async function refresh() {
    const id = state.stopId;
    if (!id || state.view !== 'main') return;
    clearTimeout(timer);
    const mine = ++seq;
    let payload = null;
    try {
      payload = await api('/api/departures?stop=' + encodeURIComponent(id) + (SIM === 'live-down' ? '&simulate=live-down' : ''));
    } catch (e) { /* handled below */ }
    if (mine !== seq) return;

    if (payload) {
      payload.receivedAt = Date.now();
      payload.skew = payload.generated_at - payload.receivedAt;   // server clock vs this device
      state.dep = payload;
      state.offline = false;
      saveDepartures(id, payload);
    } else {
      state.offline = true;
      if (!state.dep) state.dep = store.get('dep:' + id);
    }
    render();
    if (!document.hidden) timer = setTimeout(refresh, state.offline ? RETRY_MS : REFRESH_MS);
  }

  function upcoming() {
    const d = state.dep;
    if (!d) return [];
    const now = Date.now() + (d.skew || 0);
    return d.departures
      .filter((x) => x.at - now > -45000)
      .map((x) => Object.assign({}, x, {
        mins: Math.max(0, Math.round((x.at - now) / 60000)),
        otherDay: dayFmt.format(new Date(x.at)) !== dayFmt.format(new Date(now)),
      }));
  }

  // ------------------------------------------------------------- status

  function ago(ms) {
    const s = Math.floor((Date.now() - ms) / 10000) * 10;
    if (s < 10) return t('justNow');
    if (s < 60) return t('secAgo', s);
    return t('minAgo', Math.floor(s / 60));
  }

  function status() {
    const d = state.dep;
    if (state.offline) {
      return {
        state: 'offline', title: t('stOffline'),
        detail: d ? t('stOfflineSaved', clock(d.receivedAt)) : t('stOfflineNone'),
      };
    }
    if (!d) return { state: 'loading', title: t(state.finding || state.locating ? 'stFinding' : 'stChecking'), detail: '' };
    const why = t(d.live.ok ? 'whyNoneTracked' : 'whyDown');
    switch (d.status) {
      case 'live':
        return {
          state: 'live', title: t('stLive'),
          detail: t(d.live.count ? 'stLiveDetail' : 'stLiveEmpty') + ' · ' + t('updated', ago(d.receivedAt)),
        };
      case 'scheduled':
        return { state: 'scheduled', title: t('stScheduled'), detail: why + ' · ' + t('showingScheduled') };
      case 'historical':
        return { state: 'historical', title: t('stHistorical'), detail: why + ' · ' + t('histDetail', niceDate(d.feed.valid_to)) };
      default:
        return { state: 'offline', title: t('stNoData'), detail: t('stNoDataDetail') };
    }
  }

  const GLYPH = {
    live: '<span class="pulse"></span>',
    loading: '<span class="spinner"></span>',
    offline: '<span class="offdot"></span>',
    scheduled: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    historical: '<svg viewBox="0 0 24 24"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.4"/><path d="M3.5 4v4.4h4.4"/><path d="M12 8v4l2.8 1.8"/></svg>',
  };

  function legendHTML(current) {
    const feed = state.dep && state.dep.feed;
    const item = (key, color, name, text) =>
      '<li><span class="sw" style="background:var(' + color + ')"></span>' +
      '<span><b>' + esc(name) + '</b>' + (current === key ? '<em> · ' + esc(t('lgNow')) + '</em>' : '') + '<br>' + esc(text) + '</span></li>';
    return '<div class="legend" id="legend"><ul>' +
      item('live', '--live', t('live'), t('lgLive')) +
      item('scheduled', '--sched', t('scheduled'), t('lgScheduled')) +
      item('historical', '--hist', t('historical'), t('lgHistorical')) +
      item('offline', '--off-dot', t('stOffline'), t('lgOffline')) +
      '</ul>' +
      (feed ? '<p class="facts">' + esc(t('lgFacts', niceDate(feed.valid_from), niceDate(feed.valid_to), feed.expired)) + '</p>' : '') +
      '</div>';
  }

  // ---------------------------------------------------------------- map

  let mapCard = null;
  let stopMap = null;
  let mapShape = '';

  function renderMap() {
    if (mapCard === null) {
      if (!window.StopMap || !window.L) { mapCard = false; return; }
      mapCard = document.createElement('section');
      mapCard.className = 'mapcard';
      mapCard.innerHTML = '<div class="map"></div><div class="map-note"></div><div class="map-tools"></div>';
      stopMap = window.StopMap.create(mapCard.firstChild, selectStop, (v) =>
        v.line + ' → ' + v.dest + ' · ' + (v.minutes < 1 ? t('now') : v.minutes + ' ' + t('min', v.minutes)) +
        (v.age_s > 90 ? ' · ' + t('posAge', Math.round(v.age_s / 60)) : ''));
      if (!stopMap) { mapCard = false; return; }
    }
    if (!mapCard) return;
    const attached = mapCard.parentNode === slots.map;
    if (!attached) slots.map.appendChild(mapCard);
    mapCard.hidden = !state.pos;
    if (!state.pos) return;

    mapCard.classList.toggle('big', state.mapBig);
    const note = mapCard.children[1];
    note.hidden = !state.demo;
    note.textContent = t('demoLoc');
    mapCard.setAttribute('aria-label', t('mapLabel'));
    const toolsKey = I18N.lang + state.mapBig;
    if (cache.mapTools !== toolsKey) {
      cache.mapTools = toolsKey;
      mapCard.lastChild.innerHTML =
        '<button type="button" data-act="recentre" aria-label="' + esc(t('mapRecentre')) + '" title="' + esc(t('mapRecentre')) + '">' +
        '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5" fill="none"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg></button>' +
        '<button type="button" data-act="mapsize" aria-label="' + esc(t(state.mapBig ? 'mapShrink' : 'mapExpand')) + '" title="' + esc(t(state.mapBig ? 'mapShrink' : 'mapExpand')) + '">' +
        (state.mapBig
          ? '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none"/></svg>'
          : '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none"/></svg>') +
        '</button>';
    }
    // Leaflet needs to be told when its box appears or changes size.
    const shape = String(state.mapBig);
    const reshaped = !attached || mapShape !== shape;
    mapShape = shape;
    if (reshaped) stopMap.resized();
    // Bus positions are only drawn while fresh: never from a saved (offline) copy.
    const vehicles = !state.offline && state.dep && state.dep.stop && state.dep.stop.id === state.stopId
      ? (state.dep.vehicles || []) : [];
    const vkey = I18N.lang + JSON.stringify([state.pos, state.stops.map((x) => x.id), vehicles]);
    if (cache.vehicles !== vkey || reshaped || cache.mapStop !== state.stopId) {
      cache.vehicles = vkey;
      cache.mapStop = state.stopId;
      stopMap.update({ pos: state.pos, stops: state.stops, selectedId: state.stopId, vehicles });
    }
  }

  // ------------------------------------------------------------- render

  const slots = {};
  const cache = {};

  function put(name, html) {
    if (cache[name] === html) return;
    cache[name] = html;
    slots[name].innerHTML = html;
  }

  function renderStatus() {
    const s = status();
    const key = [I18N.lang, s.state, s.title, state.legend, state.dep && state.dep.feed && state.dep.feed.valid_to].join('|');
    if (cache.statusKey === key) {
      const el = slots.status.querySelector('.detail');
      if (el && el.textContent !== s.detail) el.textContent = s.detail;   // keep the pulse animation running
      return;
    }
    cache.statusKey = key;
    slots.status.innerHTML =
      '<button class="status" type="button" data-act="legend" data-state="' + s.state + '" aria-expanded="' + state.legend + '" aria-controls="legend">' +
      '<span class="glyph">' + GLYPH[s.state] + '</span>' +
      '<span class="text"><span class="title">' + esc(s.title) + '</span><span class="detail">' + esc(s.detail) + '</span></span>' +
      '<span class="more"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></span>' +
      '</button>' + (state.legend ? legendHTML(s.state) : '');
  }

  function stopHTML() {
    const stop = state.stops.find((s) => s.id === state.stopId);
    if (!stop) return '';
    const nearest = state.stops[0].id === stop.id;
    const label = t(nearest ? 'nearest' : 'selected') + (stop.code ? ' · ' + stop.code : '');
    const walk = Math.max(1, Math.ceil(stop.distance_m / 80));
    const maps = 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + stop.lat + ',' + stop.lon;
    let html = '<section class="stop"><div class="eyebrow">' + esc(label) + '</div><h1>' + esc(stop.name) + '</h1>' +
      '<div class="meta"><span>' + esc(distance(stop.distance_m) + ' · ' + t('walk', walk)) + '</span>' +
      '<a href="' + maps + '" target="_blank" rel="noopener">' + esc(t('directions')) + '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M9 7h8v8"/></svg></a></div></section>';
    if (!state.demo && state.stops[0].distance_m > FAR_M) {
      html += '<div class="notice">' + esc(t('farNotice', distance(state.stops[0].distance_m))) +
        ' <button type="button" data-act="demo">' + esc(t('useDemo')) + '</button></div>';
    }
    return html;
  }

  function depRow(x) {
    const kind = state.offline ? 'saved' : x.kind;
    const far = x.mins >= 60;
    const when = x.mins < 1 ? '<strong class="led now">' + esc(t('now')) + '</strong>'
      : far ? '<strong class="led">' + clock(x.at) + '</strong>'
      : '<strong class="led">' + x.mins + '</strong><small>' + esc(t('min', x.mins)) + '</small>' +
        (kind !== 'live' ? '<span class="clock">' + clock(x.at) + '</span>' : '');   // timetable rows also show the clock time
    let src = kind === 'saved'
      ? t({ live: 'savedLive', scheduled: 'savedScheduled', historical: 'savedHistorical' }[x.kind])
      : t(x.kind);
    if (far && x.otherDay) src += ' · ' + t('tomorrow');
    if (x.terminates) src += ' · ' + t('endsHere');
    const dest = x.terminates ? t('from', (x.headsign || '').split(' - ')[0]) : x.dest || x.headsign;
    const onMap = !state.offline && x.vehicle ? x.vehicle : null;
    return boardRow(kind, x.line, dest, src, when, onMap, x.mode);
  }

  function boardRow(kind, line, dest, src, whenHTML, vehicle, mode) {
    const tag = vehicle ? 'button type="button" data-act="bus" data-veh="' + esc(vehicle) + '" aria-label="' +
      esc(line + ' ' + dest + ' · ' + t('showOnMap')) + '"' : 'div';
    return '<' + tag + ' class="dep" data-kind="' + kind + '" data-mode="' + (mode === 'trolley' ? 'trolley' : 'bus') + '">' +
      '<span class="line">' + esc(line) + '</span>' +
      '<div class="where"><div class="dest">' + esc(dest) + '</div><div class="src"><i></i>' + esc(src) +
      (vehicle ? '<svg class="onmap" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="1.5" width="11" height="11" rx="2.5"/><path d="M2.5 8h11M5 12.5v2M11 12.5v2"/></svg>' : '') +
      '</div></div>' +
      '<div class="when">' + whenHTML + '</div></' + (vehicle ? 'button' : 'div') + '>';
  }

  function boardHead() {
    return '<div class="board-head" aria-hidden="true"><span>' + esc(t('colLine')) + '</span><span>' + esc(t('colDest')) +
      '</span><span>' + esc(t('colMins')) + '</span></div>';
  }

  function listHTML() {
    if (!state.stopId && !state.finding) {
      return '<div class="card"><div class="empty">' + esc(t(state.offline ? 'noStopsOffline' : 'noStops')) + '</div></div>';
    }
    if (!state.dep) {
      if (state.offline) return '<div class="card"><div class="empty">' + esc(t('waitConnection')) + '</div></div>';
      const row = '<div class="dep"><span class="sk" style="height:32px"></span><span class="sk" style="width:60%;height:14px"></span><span class="sk" style="width:44px;height:26px"></span></div>';
      return '<div class="card skeleton">' + boardHead() + row + row + row + '</div>';
    }
    const rows = upcoming();
    if (!rows.length) {
      return '<div class="card"><div class="empty">' + esc(t(state.offline ? 'savedPassed' : 'noDepartures')) + '</div></div>';
    }
    const shown = state.showAll ? rows : rows.slice(0, VISIBLE_ROWS);
    return '<div class="card board">' + boardHead() + shown.map(depRow).join('') +
      (rows.length > shown.length ? '<button class="more-btn" type="button" data-act="more">' + esc(t('showMore', rows.length - shown.length)) + '</button>' : '') +
      '</div>';
  }

  function nearHTML() {
    const others = state.stops.filter((s) => s.id !== state.stopId).slice(0, LISTED_STOPS);
    if (!others.length) return '';
    return '<div class="section-title">' + esc(t('otherStops')) + '</div><div class="card">' + others.map((s) =>
      '<button class="near" type="button" data-act="stop" data-id="' + esc(s.id) + '">' +
      '<span class="name">' + esc(s.name) + '</span><span class="dist">' + esc(distance(s.distance_m)) + '</span>' +
      (s.lines.length ? '<span class="lines">' + esc(s.lines.join(' · ')) + '</span>' : '') +
      '</button>').join('') + '</div>';
  }

  // A sample board on the intro screen, clearly tagged as an example.
  function sampleBoard() {
    const mins = (n) => '<strong class="led">' + n + '</strong><small>' + esc(t('min', n)) + '</small>';
    return '<div class="hero" aria-hidden="true"><span class="tag">' + esc(t('example')) + '</span>' +
      '<div class="card board">' + boardHead() +
      boardRow('live', 'Χ95', 'ΑΕΡΟΔΡΟΜΙΟ', t('live'), mins(3)) +
      boardRow('live', 'Α7', 'ΚΗΦΙΣΙΑ', t('live'), mins(11)) +
      boardRow('scheduled', '040', 'ΠΕΙΡΑΙΑΣ', t('scheduled'), mins(18)) +
      '</div></div>';
  }

  function introHTML() {
    const point = (color, key) => '<li><i style="background:var(' + color + ');color:var(' + color + ')"></i>' + esc(t(key)) + '</li>';
    return '<section class="intro">' +
      sampleBoard() +
      '<h1 class="led">' + t('introTitle') + '</h1>' +
      '<p class="lead">' + esc(t('introLead')) + '</p>' +
      '<ul class="points">' + point('--live', 'point1') + point('--sched', 'point2') + point('--muted', 'point3') + '</ul>' +
      (state.locError ? '<div class="error" role="alert">' + esc(t(state.locError)) + '</div>' : '') +
      '<button class="primary" type="button" data-act="locate"' + (state.locating ? ' disabled' : '') + '>' +
      (state.locating
        ? '<span class="spinner"></span>' + esc(t('locating'))
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>' + esc(t('useLocation'))) +
      '</button>' +
      '<button class="link" type="button" data-act="demo">' + esc(t('tryDemo')) + '</button>' +
      '<p class="privacy"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' + esc(t('privacy')) + '</p>' +
      '</section>';
  }

  const clockEl = document.getElementById('clock');
  function tickClock() {
    const text = clock(Date.now());
    if (clockEl.textContent !== text) clockEl.textContent = text;
  }

  function authorHTML() {
    const bio = AUTHOR.bio[I18N.lang] || AUTHOR.bio.en;
    const name = AUTHOR.name[I18N.lang] || AUTHOR.name.en;
    const links = AUTHOR.links.filter((l) => /^https:\/\//.test(l.href));
    if (!name && !bio && !links.length) return '';
    return '<div class="author">' +
      (name ? '<p><b>' + esc(t('madeBy')) + ':</b> ' + esc(name) + '</p>' : '') +
      (bio ? '<p>' + esc(bio) + '</p>' : '') +
      (links.length ? '<p class="links">' + links.map((l) =>
        '<a href="' + esc(l.href) + '" target="_blank" rel="noopener">' + esc(t('link_' + l.label) || l.label) + '</a>').join('') + '</p>' : '') +
      '</div>';
  }

  function renderChrome() {
    document.documentElement.lang = I18N.lang;
    document.title = t('docTitle');
    document.getElementById('brand-name').textContent = t('name');
    // The footer says on every screen that this is not an official app.
    document.getElementById('foot').innerHTML =
      '<details><summary><span>' + esc(t('unofficialShort')) + '</span><span>' + esc(t('about')) + '</span></summary>' +
      t('aboutParas').map((para) => '<p>' + esc(para) + '</p>').join('') +
      '<p class="credit"><b>' + esc(t('sourcesTitle')) + '</b> ' + esc(t('sources')) + '</p>' +
      '<p class="credit"><b>' + esc(t('mapCreditTitle')) + '</b> ' + esc(t('mapCredit')) + '</p>' +
      authorHTML() + '</details>';
    homeBtn.setAttribute('aria-label', t('homeLabel'));
    locateBtn.setAttribute('aria-label', t('locateLabel'));
    langBtn.textContent = t('langButton');
    langBtn.setAttribute('aria-label', t('langLabel'));
    langBtn.lang = I18N.other;
  }

  function render() {
    locateBtn.hidden = state.view !== 'main';
    locateBtn.classList.toggle('busy', state.locating);
    if (state.view === 'intro') {
      const html = introHTML();
      if (cache.intro !== html) {
        app.innerHTML = html;
        for (const k in cache) delete cache[k];
        cache.intro = html;
      }
      return;
    }
    if (!slots.status || !slots.status.isConnected) {
      for (const k in cache) delete cache[k];
      app.innerHTML = '';
      ['status', 'error', 'map', 'stop', 'list', 'near'].forEach((name) => {
        slots[name] = document.createElement('div');
        slots[name].style.display = 'contents';
        app.appendChild(slots[name]);
      });
    }
    renderStatus();
    put('error', state.locError ? '<div class="error" role="alert">' + esc(t(state.locError)) + '</div>' : '');
    renderMap();
    put('stop', stopHTML());
    put('list', listHTML());
    put('near', nearHTML());
  }

  // ------------------------------------------------------------- events

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    switch (el.dataset.act) {
      case 'locate': locate(); break;
      case 'demo': setPosition(DEMO.lat, DEMO.lon, true); break;
      case 'stop': selectStop(el.dataset.id); break;
      case 'more': state.showAll = true; render(); break;
      case 'legend': state.legend = !state.legend; render(); break;
      case 'mapsize': state.mapBig = !state.mapBig; render(); break;
      case 'recentre': if (stopMap) stopMap.recentre(); break;
      case 'bus':
        if (stopMap && stopMap.showBus(el.dataset.veh) && mapCard) mapCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
    }
  });
  locateBtn.addEventListener('click', locate);
  homeBtn.addEventListener('click', goHome);
  langBtn.addEventListener('click', () => {
    I18N.set(I18N.other);
    renderChrome();
    render();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else if (state.stopId) refresh();
  });
  window.addEventListener('online', () => { if (state.stopId) refresh(); });
  window.addEventListener('offline', () => { if (state.stopId) refresh(); });
  setInterval(() => {
    if (document.hidden) return;
    tickClock();
    if (state.view === 'main') render();   // countdowns
  }, 1000);

  async function init() {
    renderChrome();
    tickClock();
    render();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if (perm.state === 'granted') locate();   // returning visitor: skip the intro tap
    } catch (e) { /* Permissions API not available: wait for the tap */ }
  }
  init();
})();
