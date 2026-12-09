// Small Leaflet wrapper: your location, the nearby stops, and the selected stop.
// If Leaflet or the tiles cannot load, the rest of the app keeps working; the
// markers still draw on a plain background when only the tiles are missing.
(() => {
  'use strict';

  // OpenStreetMap's public tiles are fine for a testbed. For real traffic,
  // point this at a tile provider you have an agreement with.
  const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const FIT_STOPS = 6;      // frame the user plus this many closest stops
  const FIT_BUSES = 3;      // ...and the buses arriving soonest at the selected stop
  const FIT_BUS_MINUTES = 10;

  const BUS_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="1.5" width="11" height="11" rx="2.5"/><path d="M2.5 8h11M5 12.5v2M11 12.5v2"/></svg>';
  const TROLLEY_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4 4 0.5M10 4l2-3.5"/><rect x="2.5" y="4" width="11" height="9" rx="2.5"/><path d="M2.5 9h11M5 13v2M11 13v2"/></svg>';

  // busLabel(v) -> accessible text for a bus marker, in the current language.
  function create(container, onSelect, busLabel) {
    const L = window.L;
    if (!L) return null;

    const map = L.map(container, {
      zoomControl: false,
      scrollWheelZoom: false,     // don't hijack page scrolling on desktop
      zoomSnap: 0.5,
    });
    map.attributionControl.setPrefix(false);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    map.setView([37.9755, 23.7348], 15);

    const walk = L.polyline([], { className: 'walk-line', weight: 3, dashArray: '1 8', interactive: false }).addTo(map);
    const stopLayer = L.layerGroup().addTo(map);
    const busLayer = L.layerGroup().addTo(map);
    const buses = new Map();   // vehicle id -> marker
    const pin = (on) => L.divIcon({ className: 'pin' + (on ? ' pin-on' : ''), iconSize: [28, 28] });
    const markers = new Map();
    let you = null;
    let stopsKey = '';
    let selectedId = null;
    let fitKey = '';
    let last = null;

    function fit() {
      if (!last || !last.pos) return;
      const pts = [[last.pos.lat, last.pos.lon]];
      last.stops.slice(0, FIT_STOPS).forEach((s) => pts.push([s.lat, s.lon]));
      const sel = last.stops.find((s) => s.id === last.selectedId);
      if (sel) pts.push([sel.lat, sel.lon]);
      (last.vehicles || [])
        .filter((v) => v.minutes <= FIT_BUS_MINUTES)
        .slice(0, FIT_BUSES)
        .forEach((v) => pts.push([v.lat, v.lon]));
      if (pts.length === 1) map.setView(pts[0], 16, { animate: false });
      else map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [30, 40], paddingBottomRight: [60, 30], maxZoom: 17, animate: false });   // right side: map buttons
    }

    function update(view) {
      last = view;
      const { pos, stops } = view;

      if (pos) {
        if (!you) {
          you = L.marker([pos.lat, pos.lon], {
            icon: L.divIcon({ className: 'you', iconSize: [18, 18] }),
            interactive: false, keyboard: false, zIndexOffset: 600,
          }).addTo(map);
        } else {
          you.setLatLng([pos.lat, pos.lon]);
        }
      }

      const key = stops.map((s) => s.id).join(',');
      if (key !== stopsKey) {
        stopsKey = key;
        selectedId = null;
        stopLayer.clearLayers();
        markers.clear();
        stops.forEach((s) => {
          const label = s.name + (s.lines.length ? ' · ' + s.lines.join(' ') : '');
          const m = L.marker([s.lat, s.lon], { icon: pin(false), title: label, alt: label });
          m.on('click', () => onSelect(s.id));
          m.addTo(stopLayer);
          markers.set(s.id, m);
        });
      }

      if (view.selectedId !== selectedId) {
        const prev = markers.get(selectedId);
        if (prev) prev.setIcon(pin(false)).setZIndexOffset(0);
        const next = markers.get(view.selectedId);
        if (next) next.setIcon(pin(true)).setZIndexOffset(400);
        selectedId = view.selectedId;
      }

      updateBuses(view.vehicles || []);

      const sel = stops.find((s) => s.id === view.selectedId);
      walk.setLatLngs(pos && sel ? [[pos.lat, pos.lon], [sel.lat, sel.lon]] : []);

      // Re-frame only when the position or the set of stops changes, so the
      // map does not jump back while someone is panning around.
      // Also re-frame once when a stop is chosen and once its buses first arrive.
      const nextFit = (pos ? pos.lat.toFixed(4) + ',' + pos.lon.toFixed(4) : '') + '|' + key +
        '|' + view.selectedId + '|' + ((view.vehicles || []).length > 0);
      if (nextFit !== fitKey) {
        fitKey = nextFit;
        fit();
      } else if (sel && !map.getBounds().pad(-0.12).contains([sel.lat, sel.lon])) {
        map.panTo([sel.lat, sel.lon]);
      }
    }

    function busIcon(v) {
      // Heading in degrees clockwise from north, drawn as a small arrow in the chip.
      const turn = typeof v.heading === 'number' && v.heading >= 0
        ? '<i class="bus-dir" style="transform:rotate(' + Math.round(v.heading) + 'deg)"></i>' : '';
      const line = String(v.line).replace(/[&<>"']/g, '');
      return L.divIcon({
        className: 'bus bus-' + (v.mode === 'trolley' ? 'trolley' : 'bus') + (v.minutes <= 1 ? ' bus-due' : ''),
        html: '<span class="bus-chip">' + (v.mode === 'trolley' ? TROLLEY_SVG : BUS_SVG) + line + turn + '</span>',
        iconSize: null,
      });
    }

    function updateBuses(list) {
      const seen = new Set();
      list.forEach((v) => {
        seen.add(v.id);
        const label = busLabel(v);
        const sig = v.line + '|' + v.mode + '|' + v.heading + '|' + (v.minutes <= 1);
        let m = buses.get(v.id);
        if (!m) {
          m = L.marker([v.lat, v.lon], { icon: busIcon(v), title: label, alt: label, zIndexOffset: 500, keyboard: false });
          m.bindTooltip(label, { direction: 'top', offset: [0, -14], className: 'bus-tip' });
          m.sig = sig;
          m.addTo(busLayer);
          buses.set(v.id, m);
        } else {
          m.setLatLng([v.lat, v.lon]);
          if (m.sig !== sig) { m.setIcon(busIcon(v)); m.sig = sig; }
          m.setTooltipContent(label);
          const el = m.getElement();
          if (el) el.title = label;
        }
      });
      buses.forEach((m, id) => {
        if (!seen.has(id)) { busLayer.removeLayer(m); buses.delete(id); }
      });
    }

    function showBus(id) {
      const m = buses.get(id);
      if (!m) return false;
      map.panTo(m.getLatLng());
      m.openTooltip();
      return true;
    }

    return {
      update,
      showBus,
      recentre: fit,
      resized() {
        map.invalidateSize({ animate: false });
        fit();
      },
    };
  }

  window.StopMap = { create };
})();
