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

  function create(container, onSelect) {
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
      if (pts.length === 1) map.setView(pts[0], 16, { animate: false });
      else map.fitBounds(L.latLngBounds(pts), { padding: [34, 34], maxZoom: 17, animate: false });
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

      const sel = stops.find((s) => s.id === view.selectedId);
      walk.setLatLngs(pos && sel ? [[pos.lat, pos.lon], [sel.lat, sel.lon]] : []);

      // Re-frame only when the position or the set of stops changes, so the
      // map does not jump back while someone is panning around.
      const nextFit = (pos ? pos.lat.toFixed(4) + ',' + pos.lon.toFixed(4) : '') + '|' + key;
      if (nextFit !== fitKey) {
        fitKey = nextFit;
        fit();
      } else if (sel && !map.getBounds().pad(-0.12).contains([sel.lat, sel.lon])) {
        map.panTo([sel.lat, sel.lon]);
      }
    }

    return {
      update,
      recentre: fit,
      resized() {
        map.invalidateSize({ animate: false });
        fit();
      },
    };
  }

  window.StopMap = { create };
})();
