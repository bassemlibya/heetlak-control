/* ===== HEETLAK — live route tracking map (MapLibre + OpenStreetMap) =====
 * Works for three views from one module:
 *  - customer: [data-hl-track="order"][data-order=id] polls /api/account/orders/:id/tracking
 *  - driver:   [data-hl-track="driver"][data-order=id][data-dest-lat][data-dest-lng] uses live GPS
 *  - admin live map uses its own MapLibre instance in live-command.js
 * Draws the driver marker, the destination marker and the road route (OSRM, straight-line
 * fallback). ETA is recomputed from the remaining distance and the live speed:
 * ETA(min) = distance(km) / speed(km/h) * 60, with a slow/stopped fallback speed.
 */
(function () {
  'use strict';
  var API = (typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : '';
  var LIB = '../assets/map/maplibre-gl.js';
  var CSS = '../assets/map/maplibre-gl.css';
  var libP = null, libAsked = false, libFailed = false;

  function tr(a, b) { try { return L(a, b); } catch (e) { return a; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function isAr() { try { return !(typeof isArFn !== 'undefined') && document.documentElement.lang !== 'en'; } catch (e) { return true; } }
  function geo(a, b) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function fmtKm(m) { return m >= 1000 ? (m / 1000).toFixed(1) + ' ' + tr('كم', 'km') : Math.round(m) + ' ' + tr('م', 'm'); }
  function etaInfo(distM, speedKmh) {
    var moving = isFinite(speedKmh) && speedKmh >= 2;
    var eff = moving ? Math.max(5, Math.min(90, speedKmh)) : 15;
    var min = Math.max(1, Math.round(distM / (eff * 1000 / 60)));
    return { moving: moving, eff: eff, min: min };
  }
  function clock(mins) {
    var d = new Date(Date.now() + mins * 60000);
    try { return d.toLocaleTimeString(isAr() ? 'ar-LY' : 'en-GB', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }

  function loadLib() {
    if (window.maplibregl) return Promise.resolve(true);
    if (libP) return libP;
    libP = new Promise(function (resolve) {
      try {
        if (!document.querySelector('link[data-hl-mapcss]')) {
          var lk = document.createElement('link'); lk.rel = 'stylesheet'; lk.href = CSS; lk.setAttribute('data-hl-mapcss', '1'); document.head.appendChild(lk);
        }
      } catch (e) {}
      var sc = document.createElement('script'); sc.src = LIB; sc.async = true;
      sc.onload = function () { resolve(!!window.maplibregl); };
      sc.onerror = function () { libP = null; resolve(false); };
      document.head.appendChild(sc);
    });
    return libP;
  }

  function fetchRoute(a, b) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    var url = 'https://router.project-osrm.org/route/v1/driving/' + a.lng.toFixed(6) + ',' + a.lat.toFixed(6) + ';' + b.lng.toFixed(6) + ',' + b.lat.toFixed(6) + '?overview=full&geometries=geojson&alternatives=false&steps=false';
    var ctrl = null, tm = null;
    try { ctrl = new AbortController(); tm = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 7000); } catch (e) {}
    return fetch(url, { method: 'GET', signal: ctrl ? ctrl.signal : undefined }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (tm) clearTimeout(tm);
      var rt = j && j.routes && j.routes[0];
      if (!rt || !rt.geometry || !rt.geometry.coordinates || rt.geometry.coordinates.length < 2) return null;
      return { coords: rt.geometry.coordinates, dist: rt.distance };
    }).catch(function () { if (tm) clearTimeout(tm); return null; });
  }
  function remaining(coords, pos) {
    var best = 0, bd = Infinity, i;
    for (i = 0; i < coords.length; i++) {
      var d = geo(pos, { lat: coords[i][1], lng: coords[i][0] });
      if (d < bd) { bd = d; best = i; }
    }
    var rem = 0;
    for (i = best; i < coords.length - 1; i++) rem += geo({ lat: coords[i][1], lng: coords[i][0] }, { lat: coords[i + 1][1], lng: coords[i + 1][0] });
    return rem + Math.min(bd, 250);
  }

  var maps = {};
  function infoEl(st) {
    if (st.infoEl && document.body.contains(st.infoEl)) return st.infoEl;
    st.infoEl = null;
    var list = document.querySelectorAll('[data-hl-info]');
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute('data-hl-info') === st.kind && (list[i].getAttribute('data-order') || '') === st.order) { st.infoEl = list[i]; break; }
    }
    return st.infoEl;
  }
  function setInfo(st, html) { var el = infoEl(st); if (el) el.innerHTML = html; }
  function msgBox(text) { return '<div class="muted" style="font-size:12px;padding:4px 2px">' + esc(text) + '</div>'; }
  function setData(st, srcId, data) {
    if (!st.ready || !st.map) return;
    try { var s = st.map.getSource(srcId); if (s) s.setData(data); } catch (e) {}
  }
  function fit(st, a, b) {
    if (!st.map || !st.ready) return;
    try {
      var bounds = new maplibregl.LngLatBounds([Math.min(a.lng, b.lng), Math.min(a.lat, b.lat)], [Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)]);
      st.map.fitBounds(bounds, { padding: 34, maxZoom: 15.5, duration: 700 });
    } catch (e) {}
  }

  function create(key, kind, order, el, info) {
    var st = { key: key, kind: kind, order: order, el: el, map: null, ready: false, timer: null, route: null, routeKey: '', routeAt: 0, routeBusy: false, lastRoutePos: null, fitted: false, lastData: null, lastSpeed: 0, lastPos: null, infoEl: info || null };
    el.innerHTML = '';
    try {
      el.style.position = 'relative';
      st.map = new maplibregl.Map({
        container: el,
        style: {
          version: 8,
          sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
        },
        center: [13.19, 32.89], zoom: 11, attributionControl: false,
        dragRotate: false, pitchWithRotate: false,
      });
    } catch (e) {
      el.innerHTML = msgBox(tr('تعذّر تحميل الخريطة على هذا الجهاز.', 'Could not load the map on this device.'));
      return st;
    }
    st.map.on('load', function () {
      st.ready = true;
      var map = st.map;
      map.addSource('hl-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'hl-route-line', type: 'line', source: 'hl-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7046C7', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 6], 'line-opacity': 0.9 } });
      map.addSource('hl-dest', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'hl-dest-pt', type: 'circle', source: 'hl-dest', paint: { 'circle-radius': 7, 'circle-color': '#e11d48', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
      map.addSource('hl-driver', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'hl-driver-halo', type: 'circle', source: 'hl-driver', paint: { 'circle-radius': 17, 'circle-color': '#7046C7', 'circle-opacity': 0.18 } });
      map.addLayer({ id: 'hl-driver-pt', type: 'circle', source: 'hl-driver', paint: { 'circle-radius': 8, 'circle-color': '#7046C7', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
      tick(st);
    });
    st.timer = setInterval(function () {
      if (!document.body.contains(el)) { destroy(key); return; }
      tick(st);
    }, 5000);
    return st;
  }

  function destroy(key) {
    var st = maps[key]; if (!st) return;
    if (st.timer) clearInterval(st.timer);
    if (st.map) { try { st.map.remove(); } catch (e) {} }
    delete maps[key];
  }

  function tick(st) {
    if (st.kind === 'driver') return tickDriver(st);
    return tickCustomer(st);
  }

  function tickCustomer(st) {
    var now = Date.now();
    if (st.fetching || (st.lastFetch && now - st.lastFetch < 4500)) return;
    st.fetching = true; st.lastFetch = now;
    var trackUrl = API + (st.kind === 'smart' ? '/api/account/smart-orders/' : '/api/account/orders/') + encodeURIComponent(st.order) + '/tracking';
    fetch(trackUrl, { method: 'GET', credentials: 'include', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        st.fetching = false;
        if (maps[st.key] !== st) return;
        if (!j) { setInfo(st, msgBox(tr('تعذّر تحميل موقع المندوب حالياً.', 'Could not load the courier location now.'))); return; }
        apply(st, { status: j.status, driver: j.driver, dest: j.destination, store: j.store });
      }).catch(function () {
        st.fetching = false;
        if (maps[st.key] !== st) return;
        setInfo(st, msgBox(tr('تعذّر الاتصال بالخادم لتحديث الموقع.', 'Could not reach the server to update the location.')));
      });
  }

  function tickDriver(st) {
    var pos = window.__hlDriverPos;
    if (!pos && navigator.geolocation && !st.geoAsked) {
      st.geoAsked = true;
      try {
        navigator.geolocation.getCurrentPosition(function (p) {
          window.__hlDriverPos = { lat: p.coords.latitude, lng: p.coords.longitude, speedKmh: p.coords.speed != null ? Math.max(0, p.coords.speed * 3.6) : null, heading: p.coords.heading, ts: Date.now() };
          tick(st);
        }, function () {}, { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 });
      } catch (e) {}
    }
    var dLat = parseFloat(st.el.getAttribute('data-dest-lat')), dLng = parseFloat(st.el.getAttribute('data-dest-lng'));
    var hasDest = isFinite(dLat) && isFinite(dLng);
    var dest = hasDest ? { lat: dLat, lng: dLng } : null;
    if (!pos || pos.lat == null || pos.lng == null) {
      setInfo(st, msgBox(tr('جارٍ تحديد موقعك… اسمح بالموقع لعرض المسار.', 'Locating you… allow location to show the route.')));
      return;
    }
    var kmh = null;
    var ts = pos.ts || Date.now();
    if (pos.speedKmh != null && isFinite(pos.speedKmh)) kmh = +pos.speedKmh;
    if (st.lastPos) {
      var dt = (ts - st.lastPos.ts) / 1000;
      if (dt > 0.4 && dt < 30) {
        var dm = geo(st.lastPos, { lat: pos.lat, lng: pos.lng });
        var derived = (dm / dt) * 3.6;
        if (kmh == null || derived > 0.3) kmh = (kmh == null ? derived : (kmh * 0.5 + derived * 0.5));
      }
    }
    st.lastPos = { lat: pos.lat, lng: pos.lng, ts: ts };
    apply(st, {
      status: 'out_for_delivery',
      driver: { name: '', lat: pos.lat, lng: pos.lng, speed: kmh, updated_at: ts },
      dest: dest,
      store: null,
    });
  }

  function apply(st, data) {
    st.lastData = data;
    var d = data.driver, dest = data.dest;
    var drvPos = d && d.lat != null && d.lng != null && isFinite(+d.lat) && isFinite(+d.lng) ? { lat: +d.lat, lng: +d.lng } : null;
    var destPos = dest && dest.lat != null && dest.lng != null && isFinite(+dest.lat) && isFinite(+dest.lng) ? { lat: +dest.lat, lng: +dest.lng } : null;

    if (data.status && ['delivered', 'cancelled', 'COMPLETED', 'DELIVERED', 'CANCELLED', 'REJECTED', 'REFUNDED'].indexOf(data.status) >= 0) {
      setInfo(st, msgBox(['delivered', 'DELIVERED', 'COMPLETED'].indexOf(data.status) >= 0 ? tr('تم تسليم الطلب.', 'The order was delivered.') : tr('تم إلغاء الطلب.', 'The order was cancelled.')));
      setData(st, 'hl-route', { type: 'FeatureCollection', features: [] });
      setData(st, 'hl-driver', { type: 'FeatureCollection', features: [] });
      setData(st, 'hl-dest', { type: 'FeatureCollection', features: [] });
      return;
    }
    if (!destPos) {
      setInfo(st, msgBox(tr('لا تتوفر إحداثيات عنوان التسليم لهذا الطلب.', 'No delivery coordinates are available for this order.')));
      if (drvPos) setData(st, 'hl-driver', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [drvPos.lng, drvPos.lat] } }] });
      return;
    }
    if (!drvPos) {
      setInfo(st, msgBox(tr('بانتظار موقع المندوب… سيظهر المسار عند أول تحديث للموقع.', 'Waiting for the courier location… the route appears on the first location update.')));
      setData(st, 'hl-dest', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [destPos.lng, destPos.lat] } }] });
      return;
    }

    var nowTs = Date.now();
    var sp = d.speed != null && isFinite(+d.speed) ? Math.max(0, +d.speed) : 0;
    if (sp > 0) st.lastSpeed = sp;
    var speedNow = sp > 0 ? sp : st.lastSpeed;
    // Decay stale speed so ETA reacts when the driver slows down or stops.
    if (sp <= 0) st.lastSpeed = st.lastSpeed * 0.7;
    if (sp <= 0 && st.lastSpeed < 1) st.lastSpeed = 0;

    var destKey = destPos.lat.toFixed(4) + ',' + destPos.lng.toFixed(4);
    var moved = st.lastRoutePos ? geo(st.lastRoutePos, drvPos) : 1e9;
    if (!st.routeBusy && (!st.route || st.routeKey !== destKey || moved > 120 || (nowTs - st.routeAt > 45000))) {
      st.routeBusy = true; st.routeAt = nowTs; st.routeKey = destKey; st.lastRoutePos = drvPos;
      fetchRoute(drvPos, destPos).then(function (r) {
        st.routeBusy = false;
        if (maps[st.key] !== st) return;
        st.route = r ? { coords: r.coords, dist: r.dist } : { coords: [[drvPos.lng, drvPos.lat], [destPos.lng, destPos.lat]], dist: geo(drvPos, destPos) * 1.35 };
        st.routeAt = Date.now();
        apply(st, st.lastData || data);
      });
    }

    var coords = st.route && st.route.coords ? st.route.coords : [[drvPos.lng, drvPos.lat], [destPos.lng, destPos.lat]];
    var rem = st.route && st.route.coords ? remaining(coords, drvPos) : geo(drvPos, destPos) * 1.35;
    var eta = etaInfo(rem, speedNow);
    var moving = speedNow >= 2;

    if (st.ready) {
      setData(st, 'hl-route', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] });
      setData(st, 'hl-driver', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [drvPos.lng, drvPos.lat] } }] });
      setData(st, 'hl-dest', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [destPos.lng, destPos.lat] } }] });
      var camKey = drvPos.lat.toFixed(2) + ',' + drvPos.lng.toFixed(2) + ',' + destKey;
      if (!st.camKey || st.camKey !== camKey || nowTs - (st.camAt || 0) > 25000) { st.camKey = camKey; st.camAt = nowTs; fit(st, drvPos, destPos); }
    }

    var upd = d.updated_at ? (function () { try { return new Date(+d.updated_at).toLocaleTimeString(isAr() ? 'ar-LY' : 'en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (e) { return ''; } })() : '';
    var html = '<div class="card" style="padding:10px;display:flex;flex-direction:column;gap:6px;box-shadow:none;background:var(--tint)">' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
        '<span class="bd ok" style="font-size:13px">' + esc(tr('يصل خلال', 'Arrives in')) + ' <b>' + eta.min + ' ' + esc(tr('دقيقة', 'min')) + '</b></span>' +
        '<span class="muted" style="font-size:12px">' + esc(tr('الوصول المتوقع', 'ETA')) + ': <bdi dir="ltr">' + esc(clock(eta.min)) + '</bdi></span>' +
      '</div>' +
      '<div class="muted" style="font-size:12px;display:flex;gap:10px;flex-wrap:wrap">' +
        '<span>' + esc(tr('المسافة المتبقية', 'Remaining')) + ': <bdi dir="ltr">' + esc(fmtKm(rem)) + '</bdi></span>' +
        '<span>' + esc(tr('السرعة', 'Speed')) + ': <bdi dir="ltr">' + Math.round(speedNow) + ' ' + esc(tr('كم/س', 'km/h')) + '</bdi>' + (moving ? '' : ' · ' + esc(tr('متوقف', 'stopped'))) + '</span>' +
        (d.name ? '<span>' + esc(tr('المندوب', 'Courier')) + ': ' + esc(d.name) + '</span>' : '') +
      '</div>' +
      (upd ? '<div class="muted" style="font-size:11px">' + esc(tr('آخر تحديث للموقع', 'Last location update')) + ': <bdi dir="ltr">' + esc(upd) + '</bdi></div>' : '') +
      '</div>';
    setInfo(st, html);
  }

  function scan() {
    var els = document.querySelectorAll('[data-hl-track]');
    if (!els.length) {
      Object.keys(maps).forEach(destroy);
      return;
    }
    if (!window.maplibregl) {
      if (libFailed) {
        for (var q = 0; q < els.length; q++) if (!els[q].getAttribute('data-hl-failed')) { els[q].setAttribute('data-hl-failed', '1'); els[q].innerHTML = msgBox(tr('تعذّر تحميل الخريطة.', 'Could not load the map.')); }
        return;
      }
      if (!libAsked) {
        libAsked = true;
        loadLib().then(function (ok) { libFailed = !ok; scan(); });
      }
      return;
    }
    var seen = {};
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var kind = el.getAttribute('data-hl-track') || 'order';
      var oid = el.getAttribute('data-order') || '';
      var key = kind + ':' + oid;
      seen[key] = 1;
      if (!maps[key] || maps[key].el !== el) {
        if (maps[key]) destroy(key);
        maps[key] = create(key, kind, oid, el);
      }
    }
    Object.keys(maps).forEach(function (k) { if (!seen[k] || !document.body.contains(maps[k].el)) destroy(k); });
  }

  window.HeetlakTrack = { scan: scan, maps: maps };
  window.addEventListener('heetlak:driverpos', function () {
    Object.keys(maps).forEach(function (k) { if (maps[k].kind === 'driver') tick(maps[k]); });
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { scan(); Object.keys(maps).forEach(function (k) { tick(maps[k]); }); } });
  setInterval(scan, 1200);
  setTimeout(scan, 400);
})();
