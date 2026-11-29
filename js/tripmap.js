// The trip map: places and food spots together, with filters and live location.
// Restaurants are stored by name only, so this also finds them on OpenStreetMap
// (once, then the position is saved on the dish for everyone).

import { makeMap, pinIcon, cityCenter, linkCoords } from './destinations.js';

let C;
export function setup(ctx) { C = ctx; }

const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const svg = (paths, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICON = {
  locate: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/>'),
  pin: svg('<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>', 16),
  go: svg('<path d="M3 11l18-8-8 18-2-8-8-2z"/>', 14),
};
const VEG = { yes: 'Vegetarian', maybe: 'Veg version possible', no: 'Not vegetarian' };

// ---------------------------------------------------------------- settings

function loadSettings() {
  let s = {};
  try { s = JSON.parse(lsGet('tt.map', '{}')); } catch { s = {}; }
  return { show: ['places', 'food', 'both'].includes(s.show) ? s.show : 'both', top: [1, 2, 3].includes(s.top) ? s.top : 1, veg: Array.isArray(s.veg) ? s.veg : ['yes', 'maybe', 'no'], dish: '' };
}
const ms = loadSettings();
const saveSettings = () => lsSet('tt.map', JSON.stringify({ show: ms.show, top: ms.top, veg: ms.veg }));

let mv = null; // { el, map, L, layer, tripId, me, acc, watch, follow }

// ---------------------------------------------------------------- the tab

export function mapTab(trip) {
  const dishes = [...trip.foods].sort((a, b) => a.name.localeCompare(b.name));
  if (ms.dish && !trip.foods.some((f) => f.id === ms.dish)) ms.dish = '';
  const seg = (key, opts) => `<div class="segmented${key === 'top' ? ' sm' : ''}" role="group" data-mc="${key}"><span class="thumb"></span>${opts.map(([v, l]) => `<button type="button" data-value="${v}" aria-pressed="${String(ms[key]) === String(v)}">${l}</button>`).join('')}</div>`;
  return `
    <div class="map-controls">
      ${seg('show', [['places', 'Places'], ['food', 'Food'], ['both', 'Both']])}
      <details class="map-food" id="map-food"${ms.show === 'places' ? ' hidden' : ''}>
        <summary><span>Food filters</span><span class="mf-sum" id="mf-sum">${filterSummary(trip)}</span></summary>
        <div class="mf-row"><label class="label" for="map-dish">Dish</label>
          <select class="input" id="map-dish"><option value="">All dishes</option>${dishes.map((f) => `<option value="${C.esc(f.id)}"${ms.dish === f.id ? ' selected' : ''}>${C.esc(f.name)}</option>`).join('')}</select></div>
        <div class="mf-row" id="mf-top"${ms.dish ? ' hidden' : ''}><span class="label">Spots per dish</span>${seg('top', [[1, 'Top 1'], [2, 'Top 2'], [3, 'All']])}</div>
        <div class="mf-row" id="mf-veg"${ms.dish ? ' hidden' : ''}><span class="label">Vegetarian</span>
          <div class="chips" style="margin:0">${['yes', 'maybe', 'no'].map((v) => `<button type="button" class="chip sm veg-chip ${v}" data-veg="${v}" aria-pressed="${ms.veg.includes(v)}">${{ yes: 'Yes', maybe: 'Maybe', no: 'No' }[v]}</button>`).join('')}</div></div>
      </details>
    </div>
    <div class="trip-map-wrap">
      <div id="trip-map" class="trip-map" role="application" aria-label="Map of places and food spots"></div>
      <button type="button" class="icon-btn float map-locate${mv && mv.watch != null ? ' on' : ''}" data-mc="locate" aria-label="Show my location">${ICON.locate}</button>
      <div class="map-legend" aria-hidden="true">
        <span><i class="lg place"></i>Place</span><span><i class="lg food-yes"></i>Veg</span><span><i class="lg food-maybe"></i>Maybe</span><span><i class="lg food-no"></i>Not veg</span><span><i class="lg me"></i>You</span>
      </div>
    </div>
    <div id="geo-status" class="geo-status" hidden></div>`;
}

function filterSummary(trip) {
  if (ms.dish) { const f = trip.foods.find((x) => x.id === ms.dish); return f ? `${C.esc(f.name)} only` : ''; }
  const veg = ms.veg.length === 3 ? 'All' : ms.veg.map((v) => ({ yes: 'Veg', maybe: 'Maybe', no: 'Not veg' }[v])).join(', ');
  return `${ms.top === 3 ? 'All spots' : `Top ${ms.top}`} · ${veg}`;
}

export const isMounted = () => !!(mv && mv.el && document.body.contains(mv.el));

/** After the tab is in the page: build the map, wire controls, start finding restaurants. */
export async function mount(root, trip) {
  const el = root.querySelector('#trip-map');
  if (!el) return;
  C.syncSegmented(root, false);
  wireControls(root, trip);
  const keepWatch = mv && mv.watch != null ? mv.watch : null;
  if (mv && mv.map) { try { mv.map.remove(); } catch { /* ignore */ } }
  mv = { el, tripId: trip.id, watch: keepWatch, follow: false };
  try {
    const { L, map } = await makeMap(el);
    if (!mv || mv.el !== el) { map.remove(); return; }
    Object.assign(mv, { L, map, layer: L.layerGroup().addTo(map) });
    map.on('dragstart', () => { if (mv) { mv.follow = false; root.querySelector('.map-locate')?.classList.remove('following'); } });
    draw(trip, true);
    if (keepWatch != null) { mv.watch = null; startLocate(root, false); }
  } catch (e) { el.innerHTML = `<p class="hint" style="padding:16px">${C.esc(e.message)}</p>`; }
  findSpots(trip, root);
}

/** Data changed: redraw markers without rebuilding the map. */
export function refresh(trip) {
  if (!isMounted() || !trip) return;
  draw(trip, false);
  updateStatus(trip);
}

/** City chip changed. */
export function fitCity(trip) { if (isMounted()) draw(trip, true); }

function wireControls(root, trip0) {
  const tr = () => C.getTrip(trip0.id) || trip0;
  root.querySelectorAll('[data-mc="show"], [data-mc="top"]').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    C.pressOnly(g, b);
    ms[g.dataset.mc] = g.dataset.mc === 'top' ? +b.dataset.value : b.dataset.value;
    root.querySelector('#map-food').hidden = ms.show === 'places';
    saveSettings(); draw(tr(), g.dataset.mc === 'show');
  }));
  root.querySelectorAll('[data-veg]').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.veg;
    const on = b.getAttribute('aria-pressed') !== 'true';
    if (!on && ms.veg.length === 1) { C.toast('Keep at least one option on'); return; }
    b.setAttribute('aria-pressed', String(on));
    ms.veg = on ? [...new Set([...ms.veg, v])] : ms.veg.filter((x) => x !== v);
    saveSettings(); draw(tr(), false);
  }));
  root.querySelector('#map-dish').addEventListener('change', (e) => {
    ms.dish = e.target.value;
    root.querySelector('#mf-top').hidden = !!ms.dish; root.querySelector('#mf-veg').hidden = !!ms.dish;
    if (ms.dish && ms.show === 'places') { ms.show = 'food'; }
    C.syncSegmented(root, false);
    draw(tr(), true);
  });
  root.querySelector('[data-mc="locate"]').addEventListener('click', () => startLocate(root, true));
}

// ---------------------------------------------------------------- markers

function foodSpots(trip) {
  const out = new Map(); // one marker per restaurant, even if it's on several dishes
  trip.foods.forEach((f) => {
    if (ms.dish ? f.id !== ms.dish : !ms.veg.includes(f.veg)) return;
    trip.locations.forEach((l) => {
      const list = ((f.spots || {})[l.id] || []).filter((s) => s.name);
      list.slice(0, ms.dish ? 3 : ms.top).forEach((s, i) => {
        if (s.lat == null) return;
        const key = `${s.name.toLowerCase()}|${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
        const e = out.get(key) || { name: s.name, lat: s.lat, lng: s.lng, loc: l, dishes: [], rank: 9, veg: f.veg, vegSpot: false };
        e.dishes.push({ f, rank: i + 1, veg: s.veg });
        e.rank = Math.min(e.rank, i + 1);
        if (s.veg) e.vegSpot = true;
        if (f.veg === 'yes' || (e.veg !== 'yes' && f.veg === 'maybe')) e.veg = f.veg;
        out.set(key, e);
      });
    });
  });
  return [...out.values()];
}

const dirUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

function draw(trip, refit) {
  const sum = document.getElementById('mf-sum');
  if (sum) sum.innerHTML = filterSummary(trip);
  if (!mv || !mv.map) return;
  const { L, map, layer } = mv;
  layer.clearLayers();
  const pts = []; const cityPts = [];
  const loc = C.activeLoc(trip);
  const inCity = (locId) => !loc || !locId || locId === loc.id;
  if (ms.show !== 'food' && !ms.dish) {
    (trip.places || []).filter((p) => p.lat != null).forEach((p) => {
      const stay = p.kind === 'stay';
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(L, stay ? 'H' : p.kind === 'event' ? '★' : '', stay ? 'stay' : p.kind === 'event' ? 'ev' : `place ${p.setting || ''}`), zIndexOffset: 100 }).addTo(layer);
      m.bindPopup(`<div class="mp"><span class="mp-kind">${stay ? 'Stay' : p.kind === 'event' ? 'Event' : 'Place'}</span><b>${C.esc(p.name)}</b>
        ${p.address ? `<span>${C.esc(p.address)}</span>` : ''}
        <div class="mp-actions"><a href="#/trip/${encodeURIComponent(trip.id)}/place/${encodeURIComponent(p.id)}">Details</a><a href="${dirUrl(p.lat, p.lng)}" target="_blank" rel="noopener">${ICON.go}Directions</a></div></div>`);
      pts.push([p.lat, p.lng]); if (inCity(p.locationId)) cityPts.push([p.lat, p.lng]);
    });
  }
  if (ms.show !== 'places' || ms.dish) {
    foodSpots(trip).forEach((e) => {
      const m = L.marker([e.lat, e.lng], { icon: pinIcon(L, e.rank, `food veg-${e.veg}`), zIndexOffset: 200 - e.rank * 10 }).addTo(layer);
      const lines = e.dishes.sort((a, b) => a.rank - b.rank).map((d) => `<li><a href="#/trip/${encodeURIComponent(trip.id)}/food/${encodeURIComponent(d.f.id)}">${C.esc(d.f.name)}</a> · #${d.rank}${d.veg ? ' · veg option' : ''}</li>`).join('');
      m.bindPopup(`<div class="mp"><span class="mp-kind">Food · ${C.esc(e.loc.name)}</span><b>${C.esc(e.name)}</b>
        <ul class="mp-dishes">${lines}</ul><span>${C.esc(VEG[e.veg] || '')}</span>
        <div class="mp-actions"><a href="${dirUrl(e.lat, e.lng)}" target="_blank" rel="noopener">${ICON.go}Directions</a></div></div>`);
      pts.push([e.lat, e.lng]); if (inCity(e.loc.id)) cityPts.push([e.lat, e.lng]);
    });
  }
  if (refit && !mv.follow) {
    const target = (ms.dish ? pts : cityPts.length ? cityPts : pts);
    if (target.length) map.fitBounds(target, { padding: [40, 40], maxZoom: 15 });
    else cityCenter(loc ? loc.name : (trip.locations[0] || {}).name).then((c) => { if (c && mv && mv.map === map) map.setView([c.lat, c.lng], 12); });
  }
  setTimeout(() => { if (mv && mv.map === map) map.invalidateSize(); }, 60);
}

// ---------------------------------------------------------------- live location

function startLocate(root, recenter) {
  if (!mv || !mv.map) return;
  const btn = root.querySelector('.map-locate');
  if (!navigator.geolocation) { C.toast("This browser can't share your location", true); return; }
  if (mv.watch != null) {
    if (mv.me && recenter) { mv.follow = true; btn && btn.classList.add('following'); mv.map.setView(mv.me.getLatLng(), Math.max(mv.map.getZoom(), 16)); }
    return;
  }
  btn && btn.classList.add('on', 'busy');
  mv.follow = recenter;
  mv.watch = navigator.geolocation.watchPosition((pos) => {
    if (!mv || !mv.map) return;
    btn && btn.classList.remove('busy');
    const ll = [pos.coords.latitude, pos.coords.longitude];
    const { L, map } = mv;
    if (!mv.me || !map.hasLayer(mv.me)) {
      mv.acc = L.circle(ll, { radius: pos.coords.accuracy, color: '#3B82C4', weight: 1, fillColor: '#3B82C4', fillOpacity: 0.12 }).addTo(map);
      mv.me = L.marker(ll, { icon: L.divIcon({ className: '', html: '<span class="me-dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: 1000 }).addTo(map);
      mv.me.bindPopup('You are here');
      if (mv.follow) { map.setView(ll, 16); btn && btn.classList.add('following'); }
    } else {
      mv.me.setLatLng(ll); mv.acc.setLatLng(ll).setRadius(pos.coords.accuracy);
      if (mv.follow) map.panTo(ll, { animate: true });
    }
  }, (err) => {
    btn && btn.classList.remove('busy', 'on');
    if (mv) { if (mv.watch != null) navigator.geolocation.clearWatch(mv.watch); mv.watch = null; }
    C.toast(err.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings.' : "Couldn't get your location", true);
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
}

/** Stop location updates when leaving the map tab. */
export function unmount() {
  if (!mv) return;
  if (mv.watch != null) navigator.geolocation.clearWatch(mv.watch);
  try { mv.map && mv.map.remove(); } catch { /* ignore */ }
  mv = null;
}

// ---------------------------------------------------------------- finding restaurants (OpenStreetMap)

async function fetchT(url, ms = 7000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { signal: ctl.signal }); } finally { clearTimeout(t); }
}
async function searchNear(q, center) {
  const vb = center ? `&bounded=1&viewbox=${center.lng - 0.35},${center.lat + 0.3},${center.lng + 0.35},${center.lat - 0.3}` : '';
  const res = await fetchT(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=en${vb}&q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error('Location search is busy, try again in a moment');
  return (await res.json()).map((r) => ({ name: r.display_name, lat: +(+r.lat).toFixed(6), lng: +(+r.lon).toFixed(6) }));
}

const RETRY_MISSING = 7 * 864e5;
function todo(trip) {
  const seen = new Map();
  trip.foods.forEach((f) => trip.locations.forEach((l) => ((f.spots || {})[l.id] || []).forEach((s) => {
    if (!s.name || s.lat != null) return;
    if (s.geo === 'missing' && Date.now() - (s.geoAt || 0) < RETRY_MISSING) return;
    const k = `${s.name.toLowerCase()}|${l.id}`;
    if (!seen.has(k)) seen.set(k, { name: s.name, locId: l.id, city: l.name });
  })));
  return [...seen.values()];
}
function missing(trip) {
  const seen = new Map();
  trip.foods.forEach((f) => trip.locations.forEach((l) => ((f.spots || {})[l.id] || []).forEach((s) => {
    if (!s.name || s.lat != null || s.geo !== 'missing') return;
    const k = `${s.name.toLowerCase()}|${l.id}`;
    const e = seen.get(k) || { name: s.name, locId: l.id, city: l.name, dishes: [] };
    e.dishes.push(f.name); seen.set(k, e);
  })));
  return [...seen.values()];
}

/** Save positions on every spot with that restaurant name in that city. */
function saveSpots(tripId, results, message) {
  if (!results.length) return;
  C.store.update((d) => {
    const t = d.trips.find((x) => x.id === tripId); if (!t) return;
    results.forEach((r) => t.foods.forEach((f) => ((f.spots || {})[r.locId] || []).forEach((s) => {
      if (s.name.toLowerCase() !== r.name.toLowerCase()) return;
      if (s.geo === 'manual' && r.geo !== 'manual') return;
      if (r.lat != null) { s.lat = r.lat; s.lng = r.lng; s.geo = r.geo; delete s.geoAt; } else if (s.lat == null) { s.geo = 'missing'; s.geoAt = Date.now(); }
    })));
  }, message, null, { quiet: true });
}

let running = null;
const progress = { done: 0, total: 0 };
async function findSpots(trip, root) {
  if (running === trip.id) { updateStatus(trip); return; }
  const list = todo(trip);
  if (!list.length) { updateStatus(trip); return; }
  running = trip.id; progress.done = 0; progress.total = list.length;
  updateStatus(trip);
  const batch = [];
  try {
    for (const item of list) {
      if (!document.body.contains(root) && !isMounted()) break; // left the map: stop for now
      const center = await cityCenter(item.city);
      let r = null;
      try { [r] = await searchNear(item.name, center); } catch { /* treat as not found this time */ }
      batch.push({ ...item, lat: r ? r.lat : null, lng: r ? r.lng : null, geo: 'auto' });
      progress.done++;
      updateStatus(C.getTrip(trip.id) || trip);
      if (batch.length >= 6) saveSpots(trip.id, batch.splice(0), 'Find restaurants on the map');
      await new Promise((res) => setTimeout(res, 1100)); // OpenStreetMap asks for at most one search per second
    }
  } finally {
    saveSpots(trip.id, batch.splice(0), 'Find restaurants on the map');
    running = null;
    updateStatus(C.getTrip(trip.id) || trip);
  }
}

function updateStatus(trip) {
  const box = document.getElementById('geo-status');
  if (!box) return;
  const miss = missing(trip);
  if (running === trip.id) {
    box.hidden = false;
    box.innerHTML = `<div class="gs-row"><span class="spinner sm"></span><span class="grow">Finding restaurants on the map… ${progress.done} of ${progress.total}</span></div>
      <div class="gs-bar"><div style="width:${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%"></div></div>`;
  } else if (miss.length) {
    box.hidden = false;
    box.innerHTML = `<div class="gs-row"><span class="grow">${miss.length} restaurant${miss.length === 1 ? '' : 's'} couldn't be found automatically</span><button type="button" class="secondary-btn" id="gs-fix">Fix</button></div>`;
    box.querySelector('#gs-fix').addEventListener('click', () => missingSheet(trip.id));
  } else box.hidden = true;
}

function missingSheet(tripId) {
  const trip = C.getTrip(tripId);
  const list = missing(trip);
  C.openSheet({
    title: 'Place restaurants',
    body: `<p class="hint" style="margin:0">These weren't found on OpenStreetMap by name. Set each one by searching or pasting a Google Maps link. It's saved for everyone.</p>
      <div class="check-list">${list.map((m, i) => `<button type="button" class="check-row" data-miss="${i}"><span class="grow"><b>${C.esc(m.name)}</b><span class="hint" style="display:block">${C.esc(m.city)} · ${C.esc(m.dishes.join(', '))}</span></span>${ICON.pin}</button>`).join('')}</div>`,
    onMount({ el, close }) {
      el.querySelectorAll('[data-miss]').forEach((b) => b.addEventListener('click', async () => {
        const m = list[+b.dataset.miss];
        const r = await pickLocation({ title: m.name, query: `${m.name}, ${m.city}`, city: m.city });
        if (!r) return;
        if (!(await C.ensureName())) return;
        saveSpots(tripId, [{ name: m.name, locId: m.locId, lat: r.lat, lng: r.lng, geo: 'manual' }], `Place ${m.name} on the map`);
        b.remove();
        C.toast(`${m.name} is on the map`);
        if (!el.querySelector('[data-miss]')) close();
      }));
    },
  });
}

/** Ask for a location: search, paste a Google Maps link, or drag a pin. Resolves {lat,lng} or null. */
export function pickLocation({ title, query = '', city = '', start = null }) {
  return new Promise((resolve) => {
    let picked = start ? { ...start } : null; let done = false; let map = null; let marker = null;
    C.openSheet({
      title: `Location of ${title}`,
      saveLabel: 'Use',
      body: `
        <div class="join-row" style="margin:0;max-width:none">
          <input class="input" id="pl-q" value="${C.esc(query)}" placeholder="Search, or paste a Google Maps link" autocomplete="off">
          <button type="button" class="secondary-btn" id="pl-go">Search</button>
        </div>
        <div id="pl-res" class="check-list"></div>
        <div class="mini-map form-map" id="pl-map"${picked ? '' : ' hidden'}></div>
        <span class="hint" id="pl-hint">${picked ? 'Drag the pin or tap the map to adjust.' : 'Search for it, then pick a result.'}</span>
        <span class="hint err" id="pl-err" hidden></span>`,
      onClose() { if (map) { try { map.remove(); } catch { /* ignore */ } } if (!done) resolve(null); },
      onMount({ el }) {
        const show = async () => {
          const box = el.querySelector('#pl-map'); box.hidden = false;
          el.querySelector('#pl-hint').textContent = 'Drag the pin or tap the map to adjust.';
          if (!map) {
            const r = await makeMap(box, { zoomControl: false });
            map = r.map;
            marker = r.L.marker([picked.lat, picked.lng], { draggable: true, icon: pinIcon(r.L, '', 'drag') }).addTo(map);
            marker.on('dragend', () => { const ll = marker.getLatLng(); picked = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }; });
            map.on('click', (ev) => { marker.setLatLng(ev.latlng); picked = { lat: +ev.latlng.lat.toFixed(6), lng: +ev.latlng.lng.toFixed(6) }; });
          } else marker.setLatLng([picked.lat, picked.lng]);
          map.setView([picked.lat, picked.lng], 17);
          setTimeout(() => map.invalidateSize(), 80);
        };
        if (picked) setTimeout(show, 380);
        const go = async () => {
          const q = el.querySelector('#pl-q').value.trim(); if (!q) return;
          const res = el.querySelector('#pl-res');
          const direct = linkCoords(q);
          if (direct) { picked = direct; res.innerHTML = ''; show(); return; }
          res.innerHTML = '<p class="hint">Searching…</p>';
          try {
            const center = city ? await cityCenter(city) : null;
            let list = await searchNear(q, center);
            if (!list.length) list = await searchNear(q, null);
            if (!list.length) { res.innerHTML = '<p class="hint">No results. Try the name in Japanese or the area, or paste a Google Maps link.</p>'; return; }
            res.innerHTML = list.map((r, i) => `<button type="button" class="check-row" data-r="${i}"><span class="grow">${C.esc(r.name)}</span></button>`).join('');
            res.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { picked = list[+b.dataset.r]; res.innerHTML = ''; show(); }));
          } catch (er) { res.innerHTML = `<p class="hint err">${C.esc(er.message)}</p>`; }
        };
        el.querySelector('#pl-go').addEventListener('click', go);
        el.querySelector('#pl-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      },
      onSave({ el }) {
        if (!picked) { const e = el.querySelector('#pl-err'); e.textContent = 'Pick a location first.'; e.hidden = false; return false; }
        done = true; resolve({ lat: picked.lat, lng: picked.lng });
        return true;
      },
    });
  });
}
