'use strict';
/* HEETLAK LIVE — Real-time Operations & Geolocation Command Center (UI).
 * Overrides pageLiveMap from live.js. Talks only to /api/admin/live/* (read-only real data).
 * Three parts: LIVE MAP, LIVE MONITOR, SMART DISPATCH.
 */
(function () {
  window.__lvCmd = true;

  const lcApi = (path, method, body) => api(path, { method: method || 'GET', body: body !== undefined ? JSON.stringify(body) : undefined });

  const CITY = {
    tri: ['طرابلس', 'Tripoli'], ben: ['بنغازي', 'Benghazi'], mis: ['مصراتة', 'Misrata'],
    zaw: ['الزاوية', 'Zawiya'], sab: ['سبها', 'Sabha'],
  };
  const cityLbl = (k) => (CITY[k] ? L(CITY[k][0], CITY[k][1]) : (k || '—'));

  const ST = {
    available: ['ok', '✓', ['متاح', 'Available']],
    assigned: ['info', '▲', ['طلب معيّن', 'Assigned']],
    waiting_preparation: ['warn', '…', ['ينتظر التجهيز', 'Waiting for preparation']],
    heading_to_customer: ['info', '→', ['في الطريق إلى العميل', 'Heading to customer']],
    paused: ['warn', 'II', ['متوقف مؤقتاً', 'Paused']],
    offline: ['', '×', ['غير متصل', 'Offline']],
    location_unavailable: ['err', '!', ['الموقع غير متاح', 'Location unavailable']],
  };
  const ALERT_TYPE = {
    late_order: ['alert', 'err'], stale_location: ['clock', 'err'], driver_shortage: ['bike', 'warn'],
    unassigned_order: ['receipt', 'warn'], paused_business: ['store', 'warn'], completed_order: ['check', 'ok'],
  };
  const FLAG_LBL = {
    high_demand: ['طلب مرتفع', 'High demand', 'warn'],
    needs_couriers: ['نقص مندوبين', 'Needs couriers', 'err'],
    underserved: ['لا توجد أنشطة كافية', 'Underserved', ''],
  };
  const LAYERS = [
    ['businesses', ['المتاجر والأنشطة', 'Businesses']],
    ['drivers', ['المندوبون', 'Drivers']],
    ['customers', ['العملاء النشطون', 'Active customers']],
    ['orders', ['الطلبات', 'Orders']],
    ['home', ['الأعمال المنزلية', 'Home businesses']],
    ['smart', ['المتسوق الذكي', 'Smart Shopper']],
    ['zones', ['مناطق التغطية', 'Coverage zones']],
    ['heatmap', ['كثافة الطلب', 'Heatmap']],
    ['routes', ['المسارات المتوقعة', 'Expected routes']],
  ];
  const CLICK_LAYERS = ['lc-biz-points', 'lc-home-points', 'lc-drv-points', 'lc-ord-pickup', 'lc-ord-dest', 'lc-cust', 'lc-smart'];
  const CLUSTER_LAYERS = ['lc-biz-cluster', 'lc-home-cluster', 'lc-drv-cluster'];

  const LC = {
    state: null, loading: false, lastUpdate: 0, error: '',
    filters: { city: '', area: '', category: '', status: '', dstatus: '' },
    layers: { businesses: true, drivers: true, customers: true, orders: true, home: true, smart: true, zones: true, heatmap: false, routes: true },
    selected: null, tab: 'details', collapsed: false,
    map: null, mapReady: false, _fitted: false,
    q: '', searchRes: [],
    suggest: null, suggestLoading: false,
    replay: null, replayTimer: null,
    settingsMsg: '',
  };

  function statusPill(s) {
    const x = ST[s] || ['', '•', [s || '—', s || '—']];
    return `<span class="pill ${x[0]}"><span class="lc-glyph">${esc(x[1])}</span> ${esc(L(x[2][0], x[2][1]))}</span>`;
  }
  function statPills(o) {
    const map = {
      pending: ['warn', ['جديد', 'New']], confirmed: ['info', ['تم القبول', 'Confirmed']],
      preparing: ['warn', ['قيد التجهيز', 'Preparing']], out_for_delivery: ['info', ['في الطريق', 'Out for delivery']],
      delivered: ['ok', ['تم التسليم', 'Delivered']], cancelled: ['err', ['ملغى', 'Cancelled']],
    };
    const x = map[o] || ['', [o || '—', o || '—']];
    return `<span class="pill ${x[0]}">${esc(L(x[1][0], x[1][1]))}</span>`;
  }
  function ageTxt(sec) {
    if (sec == null) return L('لا يوجد تحديث', 'No update');
    if (sec < 60) return L(`${sec} ثانية`, `${sec}s`);
    if (sec < 3600) return L(`${Math.floor(sec / 60)} دقيقة`, `${Math.floor(sec / 60)} min`);
    return L(`${Math.floor(sec / 3600)} ساعة`, `${Math.floor(sec / 3600)} h`);
  }
  function kv(label, value) {
    return `<div class="kv-row"><span>${esc(label)}</span><span>${value}</span></div>`;
  }

  /* ---------- page scaffold ---------- */
  function pageLiveMap() {
    setTimeout(() => {
      if (S.boot === 'app' && parseRoute().page === 'livemap') {
        loadState();
        ensureMapLib().then((ok) => { if (ok && parseRoute().page === 'livemap') initMap(); });
        startPolling();
      }
    }, 0);
    const cityOpts = ['', ...Object.keys(CITY)].map((k) => `<option value="${esc(k)}">${esc(k ? cityLbl(k) : L('جميع المدن', 'All cities'))}</option>`).join('');
    return `<div id="lcRoot" class="lc-root">
      <div class="page-head lc-head">
        <div class="grow">
          <div class="lc-brand"><span class="lc-live-dot" aria-hidden="true"></span><h2>HEETLAK LIVE</h2><span class="pill err lc-live-pill">LIVE</span></div>
          <p class="lc-sub">REAL-TIME OPERATIONS CENTER</p>
          <div class="lc-counts" id="lcCounts"><span class="muted">${L('جارٍ التحميل…', 'Loading…')}</span></div>
        </div>
        <div class="row wrap lc-tools" style="gap:6px">
          <button class="btn sm outline" data-lc="refresh" title="${esc(L('تحديث', 'Refresh'))}">${icon('refresh', 15)} ${L('تحديث', 'Refresh')}</button>
          <button class="btn sm outline" data-lc="fit" title="${esc(L('تحديد جميع العناصر', 'Fit all'))}">${icon('pin', 15)} ${L('الكل', 'Fit')}</button>
          <button class="btn sm outline" data-lc="locate" title="${esc(L('الانتقال إلى العنصر المحدد', 'Locate selected'))}">${icon('search', 15)} ${L('تحديد', 'Locate')}</button>
          <button class="btn sm outline" data-lc="fullscreen" title="${esc(L('ملء الشاشة', 'Fullscreen'))}">${icon('external', 15)} ${L('ملء الشاشة', 'Fullscreen')}</button>
        </div>
      </div>
      <div id="lcKpis" class="grid g4 lc-kpis"></div>
      <div class="card lc-toolbar">
        <div class="lc-search-wrap">
          <div class="search lc-search">${icon('search', 17)}<input type="search" id="lcSearch" data-lc-search placeholder="${esc(L('ابحث عن متجر، مندوب، طلب، عميل…', 'Search store, courier, order, customer…'))}" aria-label="${esc(L('البحث الذكي', 'Smart search'))}"></div>
          <div id="lcSearchRes" class="lc-search-res" hidden></div>
        </div>
        <div class="lc-filters">
          <select class="input sm" data-lc-filter="city" aria-label="${esc(L('المدينة', 'City'))}">${cityOpts}</select>
          <input class="input sm" data-lc-filter="area" placeholder="${esc(L('المنطقة / الحي', 'District / area'))}" aria-label="${esc(L('المنطقة', 'Area'))}">
          <select class="input sm" data-lc-filter="category" aria-label="${esc(L('التصنيف', 'Category'))}">
            <option value="">${L('جميع الأنشطة', 'All categories')}</option>
            <option value="rest">${L('مطاعم', 'Restaurants')}</option><option value="groc">${L('سوبرماركت', 'Grocery')}</option>
            <option value="phar">${L('صيدليات', 'Pharmacies')}</option><option value="ret">${L('متاجر', 'Retail')}</option>
            <option value="hb">${L('أعمال منزلية', 'Home businesses')}</option>
          </select>
          <select class="input sm" data-lc-filter="status" aria-label="${esc(L('حالة الطلب', 'Order status'))}">
            <option value="">${L('كل الطلبات', 'All orders')}</option>
            <option value="pending">${L('جديد', 'Pending')}</option><option value="confirmed">${L('تم القبول', 'Confirmed')}</option>
            <option value="preparing">${L('قيد التجهيز', 'Preparing')}</option><option value="out_for_delivery">${L('في الطريق', 'Out for delivery')}</option>
            <option value="late">${L('متأخرة', 'Late')}</option>
          </select>
          <select class="input sm" data-lc-filter="dstatus" aria-label="${esc(L('حالة المندوب', 'Courier status'))}">
            <option value="">${L('كل المندوبين', 'All couriers')}</option>
            <option value="available">${L('متاح', 'Available')}</option><option value="busy">${L('في مهمة', 'On a task')}</option>
            <option value="paused">${L('متوقف مؤقتاً', 'Paused')}</option><option value="offline">${L('غير متصل', 'Offline')}</option>
            <option value="location_unavailable">${L('الموقع غير متاح', 'Location unavailable')}</option>
          </select>
        </div>
        <div id="lcLayers" class="chips lc-layers"></div>
      </div>
      <div class="lc-layout${LC.collapsed ? ' collapsed' : ''}" id="lcLayout">
        <div class="lc-map-wrap card" id="lcMapWrap">
          <div id="lcMap" class="lc-map" role="application" aria-label="${esc(L('خريطة العمليات الحية', 'Live operations map'))}"></div>
          <div id="lcLegend" class="lc-legend"></div>
          <button class="lc-collapse-btn btn sm outline" data-lc="collapse" title="${esc(L('طي/فتح اللوحة الجانبية', 'Collapse/expand sidebar'))}">${icon('menu', 15)}</button>
        </div>
        <aside class="lc-side card" id="lcSide" aria-live="polite"></aside>
      </div>
    </div>`;
  }

  /* ---------- data ---------- */
  async function loadState(quiet) {
    if (LC.loading) return;
    LC.loading = true;
    const qs = new URLSearchParams();
    for (const k of ['city', 'area', 'category', 'status', 'dstatus']) if (LC.filters[k]) qs.set(k, LC.filters[k]);
    try {
      const st = await lcApi('/admin/live/state?' + qs.toString(), 'GET');
      if (st && st.error) throw Object.assign(new Error(st.error), { code: st.error });
      LC.state = st; LC.lastUpdate = Date.now(); LC.error = '';
      if (LC.selected) { const e = entity(LC.selected.kind, LC.selected.id, LC.selected); if (!e) LC.selected = null; }
      renderDynamic(quiet); updateMapData();
    } catch (e) {
      LC.error = errText(e);
      if (!quiet) showToast(LC.error, 'err');
      renderDynamic();
    }
    LC.loading = false;
  }

  function sideHasFocus() {
    const a = document.activeElement; const side = document.getElementById('lcSide');
    if (!a || !side || !side.contains(a)) return false;
    const tag = (a.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || !!a.closest('details');
  }

  function renderDynamic(quiet) {
    const c = document.getElementById('lcCounts'); if (c && LC.state) {
      const k = LC.state.kpis;
      c.innerHTML = `<span class="lc-count"><b>${k.businesses_active}</b> ${L('نشاط','businesses')}</span><span class="lc-sep">—</span>
        <span class="lc-count"><b>${k.drivers_total}</b> ${L('مندوب','couriers')}</span><span class="lc-sep">—</span>
        <span class="lc-count"><b>${k.customers_active}</b> ${L('عميل نشط','active customers')}</span><span class="lc-sep">—</span>
        <span class="lc-count"><b>${k.orders_active}</b> ${L('طلب','orders')}</span>
        <span class="lc-updated">${LC.lastUpdate ? L('آخر تحديث', 'Updated') + ': ' + fmtDT(LC.lastUpdate) : ''}</span>`;
    }
    const kp = document.getElementById('lcKpis');
    if (kp && LC.state) {
      const k = LC.state.kpis;
      kp.innerHTML = kpiCard('store', 'ok', String(k.businesses_active), L('أنشطة تستقبل الطلبات', 'Businesses accepting orders'), `${L('الإجمالي','Total')}: <b>${k.businesses_total}</b> · ${L('منزلية','Home')}: <b>${k.home_businesses}</b>`)
        + kpiCard('bike', 'info', String(k.drivers_online), L('مندوبون متصلون', 'Couriers online'), `${L('متاح','Available')}: <b>${k.drivers_available}</b> · ${L('في مهمة','On a task')}: <b>${k.drivers_busy}</b> · ${L('موقع قديم','Stale GPS')}: <b>${k.drivers_stale}</b>`)
        + kpiCard('alert', k.orders_late ? 'err' : 'warn', String(k.orders_active), L('طلبات نشطة', 'Active orders'), `${L('متأخرة','Late')}: <b>${k.orders_late}</b> · ${L('بدون مندوب','Unassigned')}: <b>${k.orders_unassigned}</b> · ${L('عملاء نشطون','Active customers')}: <b>${k.customers_active}</b>`)
        + kpiCard('bell', k.alerts_high ? 'err' : '', String(k.alerts_total), L('تنبيهات تشغيلية', 'Operational alerts'), `${L('عالية','High')}: <b>${k.alerts_high}</b> · ${L('المتسوق الذكي','Smart Shopper')}: <b>${k.smart_active}</b> · ${L('مناطق','Zones')}: <b>${k.zones}</b>`);
    } else if (kp && !LC.state) {
      kp.innerHTML = `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`;
    }
    renderLayerChips();
    if (!quiet || !sideHasFocus()) updateSide();
  }

  function renderLayerChips() {
    const box = document.getElementById('lcLayers'); if (!box) return;
    const k = (LC.state && LC.state.kpis) || {};
    const counts = { businesses: k.businesses_active, drivers: k.drivers_total, customers: k.customers_active, orders: k.orders_active, home: k.home_businesses, smart: k.smart_active, zones: k.zones };
    box.innerHTML = LAYERS.map(([key, lab]) => `<button class="chip lc-layer-chip ${LC.layers[key] ? 'on' : ''}" data-lc="layer" data-arg="${key}" aria-pressed="${LC.layers[key] ? 'true' : 'false'}">${esc(L(lab[0], lab[1]))}${counts[key] != null ? ` <span class="num">${counts[key]}</span>` : ''}</button>`).join('');
  }

  /* ---------- entity lookup ---------- */
  function entity(kind, id, extra) {
    const st = LC.state; if (!st) return null;
    if (kind === 'driver') return st.drivers.find((d) => d.id === id) || null;
    if (kind === 'business') return st.businesses.find((b) => b.id === id) || null;
    if (kind === 'order') return st.orders.find((o) => o.id === id) || null;
    if (kind === 'smart') return st.smart.find((s) => s.id === id) || null;
    if (kind === 'area') return st.areas.find((a) => a.key === id) || null;
    if (kind === 'customer') {
      const uid = extra && extra.userId;
      return st.customers.find((c) => c.order_id === id && (!uid || c.id === uid)) || st.customers.find((c) => c.order_id === id) || null;
    }
    return null;
  }
  function entityPoint(kind, ent) {
    if (!ent) return null;
    if (kind === 'driver') return ent.lat != null && ent.lng != null ? [ent.lng, ent.lat] : null;
    if (kind === 'business') return ent.lat != null && ent.lng != null ? [ent.lng, ent.lat] : null;
    if (kind === 'order') return ent.store_lat != null ? [ent.store_lng, ent.store_lat] : (ent.customer_lat != null ? [ent.customer_lng, ent.customer_lat] : null);
    if (kind === 'customer') return ent.lat != null ? [ent.lng, ent.lat] : null;
    if (kind === 'smart') {
      const d = (LC.state.drivers || []).find((x) => x.id === ent.assigned_driver_id);
      if (d && d.lat != null) return [d.lng, d.lat];
      const b = (LC.state.businesses || []).find((x) => x.id === ent.store_id);
      if (b && b.lat != null) return [b.lng, b.lat];
    }
    return null;
  }

  /* ---------- MapLibre ---------- */
  let _mlPromise = null;
  function ensureMapLib() {
    if (window.maplibregl) return Promise.resolve(true);
    if (_mlPromise) return _mlPromise;
    _mlPromise = new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = 'assets/map/maplibre-gl.js'; sc.async = true;
      sc.onload = () => resolve(!!window.maplibregl);
      sc.onerror = () => { _mlPromise = null; resolve(false); };
      document.head.appendChild(sc);
    });
    return _mlPromise;
  }
  const EMPTY = { type: 'FeatureCollection', features: [] };

  function badge(glyph, bg, shape) {
    const c = document.createElement('canvas'); c.width = 40; c.height = 40;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 40, 40);
    ctx.fillStyle = bg; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (shape === 'square') ctx.rect(5, 5, 30, 30); else ctx.arc(20, 20, 14, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(glyph, 20, 21);
    return ctx.getImageData(0, 0, 40, 40);
  }

  const ICONS_DEF = {
    drv_available: ['✓', '#16a34a', 'circle'], drv_assigned: ['▲', '#2563eb', 'circle'],
    drv_waiting_preparation: ['…', '#d97706', 'circle'], drv_heading_to_customer: ['→', '#0ea5e9', 'circle'],
    drv_paused: ['II', '#b45309', 'circle'], drv_offline: ['×', '#6b7280', 'circle'], drv_location_unavailable: ['!', '#dc2626', 'circle'],
    biz_rest: ['R', '#f97316', 'square'], biz_groc: ['G', '#0ea5e9', 'square'], biz_phar: ['+', '#a855f7', 'square'], biz_ret: ['S', '#64748b', 'square'], biz_hb: ['H', '#10b981', 'square'],
    ord_pickup: ['▲', '#f59e0b', 'circle'], ord_dest: ['●', '#ef4444', 'circle'], cust: ['C', '#8b5cf6', 'circle'], smart: ['S', '#14b8a6', 'circle'], replay: ['●', '#111827', 'circle'],
  };

  function destroyMap() {
    if (LC.map) { try { LC.map.remove(); } catch (e) {} }
    LC.map = null; LC.mapReady = false;
  }

  function initMap() {
    const el = document.getElementById('lcMap');
    if (!el || !window.maplibregl) return;
    if (LC.map) {
      try { if (document.contains(LC.map.getContainer())) return; } catch (e) {}
      destroyMap();
    }
    const map = new maplibregl.Map({
      container: el,
      style: {
        version: 8,
        sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
        layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
      },
      center: [13.2, 32.9], zoom: 6, attributionControl: true,
    });
    LC.map = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

    map.on('load', () => {
      LC.mapReady = true;
      for (const [k, def] of Object.entries(ICONS_DEF)) {
        try { map.addImage(k, badge(def[0], def[1], def[2])); } catch (e) {}
      }
      // Zones (bottom)
      map.addSource('lc-src-zones', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-zone-fill', type: 'fill', source: 'lc-src-zones', paint: { 'fill-color': ['coalesce', ['get', 'color'], '#6D45C4'], 'fill-opacity': 0.13 } });
      map.addLayer({ id: 'lc-zone-line', type: 'line', source: 'lc-src-zones', paint: { 'line-color': ['coalesce', ['get', 'color'], '#6D45C4'], 'line-width': 2 } });
      // Heatmap
      map.addSource('lc-src-heat', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-heat', type: 'heatmap', source: 'lc-src-heat', paint: {
        'heatmap-weight': 1, 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 13, 2.2],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 5, 14, 13, 34],
        'heatmap-opacity': 0.62,
      } });
      // Expected routes
      map.addSource('lc-src-routes', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-routes', type: 'line', source: 'lc-src-routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#f59e0b', 'line-width': 2, 'line-dasharray': [2, 2], 'line-opacity': 0.75 } });
      // Live courier route (driver current location -> destination), road geometry when available
      map.addSource('lc-src-live', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-live-routes', type: 'line', source: 'lc-src-live', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#2563eb', 'line-width': 4, 'line-opacity': 0.9 } });
      // Businesses (clustered)
      map.addSource('lc-src-biz', { type: 'geojson', data: EMPTY, cluster: true, clusterMaxZoom: 14, clusterRadius: 46 });
      map.addLayer({ id: 'lc-biz-cluster', type: 'circle', source: 'lc-src-biz', filter: ['has', 'point_count'], paint: {
        'circle-color': '#0ea5e9', 'circle-opacity': 0.85, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
        'circle-radius': ['step', ['get', 'point_count'], 14, 10, 19, 50, 25],
      } });
      map.addLayer({ id: 'lc-biz-points', type: 'symbol', source: 'lc-src-biz', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['get', 'icon'], 'icon-size': 0.62, 'icon-allow-overlap': true } });
      // Home businesses (clustered)
      map.addSource('lc-src-home', { type: 'geojson', data: EMPTY, cluster: true, clusterMaxZoom: 14, clusterRadius: 46 });
      map.addLayer({ id: 'lc-home-cluster', type: 'circle', source: 'lc-src-home', filter: ['has', 'point_count'], paint: {
        'circle-color': '#10b981', 'circle-opacity': 0.85, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
        'circle-radius': ['step', ['get', 'point_count'], 14, 10, 19, 50, 25],
      } });
      map.addLayer({ id: 'lc-home-points', type: 'symbol', source: 'lc-src-home', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['get', 'icon'], 'icon-size': 0.62, 'icon-allow-overlap': true } });
      // Orders
      map.addSource('lc-src-orders', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-ord-dest', type: 'symbol', source: 'lc-src-orders', filter: ['==', ['get', 'role'], 'dest'], layout: { 'icon-image': 'ord_dest', 'icon-size': 0.6, 'icon-allow-overlap': true } });
      map.addLayer({ id: 'lc-ord-pickup', type: 'symbol', source: 'lc-src-orders', filter: ['==', ['get', 'role'], 'pickup'], layout: { 'icon-image': 'ord_pickup', 'icon-size': 0.66, 'icon-allow-overlap': true } });
      // Customers (active orders only)
      map.addSource('lc-src-customers', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-cust', type: 'symbol', source: 'lc-src-customers', layout: { 'icon-image': 'cust', 'icon-size': 0.5, 'icon-allow-overlap': true } });
      // Smart Shopper
      map.addSource('lc-src-smart', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-smart', type: 'symbol', source: 'lc-src-smart', layout: { 'icon-image': 'smart', 'icon-size': 0.6, 'icon-allow-overlap': true } });
      // Drivers (clustered)
      map.addSource('lc-src-drivers', { type: 'geojson', data: EMPTY, cluster: true, clusterMaxZoom: 14, clusterRadius: 46 });
      map.addLayer({ id: 'lc-drv-cluster', type: 'circle', source: 'lc-src-drivers', filter: ['has', 'point_count'], paint: {
        'circle-color': '#6D45C4', 'circle-opacity': 0.88, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
        'circle-radius': ['step', ['get', 'point_count'], 14, 10, 19, 50, 25],
      } });
      map.addLayer({ id: 'lc-drv-points', type: 'symbol', source: 'lc-src-drivers', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['get', 'icon'], 'icon-size': 0.68, 'icon-allow-overlap': true } });
      // Track + replay point (top)
      map.addSource('lc-src-track', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-track-line', type: 'line', source: 'lc-src-track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#06b6d4', 'line-width': 3.5 } });
      map.addSource('lc-src-replay', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'lc-replay-pt', type: 'symbol', source: 'lc-src-replay', layout: { 'icon-image': 'replay', 'icon-size': 0.75, 'icon-allow-overlap': true } });

      applyVisibility();
      // Cluster click -> expand.
      for (const [layerId, srcId] of [['lc-biz-cluster', 'lc-src-biz'], ['lc-home-cluster', 'lc-src-home'], ['lc-drv-cluster', 'lc-src-drivers']]) {
        map.on('click', layerId, (e) => {
          try {
            const f = map.queryRenderedFeatures(e.point, { layers: [layerId] })[0];
            if (!f) return;
            const src = map.getSource(srcId);
            src.getClusterExpansionZoom(f.properties.cluster_id).then((z) => map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(18, z + 0.4) })).catch(() => {});
          } catch (err) {}
        });
      }
      map.on('click', (e) => {
        try {
          const hits = map.queryRenderedFeatures(e.point, { layers: CLUSTER_LAYERS.filter((l) => map.getLayer(l)) });
          if (hits.length) return;
          const feats = map.queryRenderedFeatures(e.point, { layers: CLICK_LAYERS.filter((l) => map.getLayer(l)) });
          if (!feats.length) return;
          const p = feats[0].properties || {};
          if (!p.kind || !p.id) return;
          select(p.kind, p.id, { userId: p.userId });
        } catch (err) {}
      });
      for (const id of CLICK_LAYERS.concat(CLUSTER_LAYERS)) {
        if (!map.getLayer(id)) continue;
        map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
      }
      updateMapData();
    });
    if (LC.state) updateMapData();
  }

  function setData(srcId, data) {
    const map = LC.map; if (!map || !LC.mapReady) return;
    try { const s = map.getSource(srcId); if (s) s.setData(data); } catch (e) {}
  }

  function hdistKm(lat1, lng1, lat2, lng2) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
    const x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function liveEta(d, o) {
    if (!d || d.lat == null || d.lng == null || !o) return null;
    let lat = null, lng = null;
    if (o.status === 'out_for_delivery' && o.customer_lat != null && o.customer_lng != null) { lat = +o.customer_lat; lng = +o.customer_lng; }
    else if (o.store_lat != null && o.store_lng != null) { lat = +o.store_lat; lng = +o.store_lng; }
    if (lat == null || lng == null) return null;
    const km = hdistKm(+d.lat, +d.lng, lat, lng) * 1.35;
    const sp = (d.speed != null && +d.speed >= 2) ? Math.min(90, +d.speed) : 20;
    const eta = Math.max(1, Math.round(km / sp * 60));
    return { km, eta, speed: sp, live: d.speed != null && +d.speed >= 2 };
  }
  function roadRoute(o, d, to) {
    LC._rt = LC._rt || {};
    const k = Math.round(+d.lat * 1000) + ',' + Math.round(+d.lng * 1000) + '>' + Math.round(to[1] * 1000) + ',' + Math.round(to[0] * 1000);
    const c = LC._rt[o.id];
    if (c && c.key === k && c.coords && Date.now() - c.at < 60000) return c.coords;
    if (!c || c.busyKey !== k) {
      LC._rt[o.id] = { key: k, busyKey: k, coords: c ? c.coords : null, at: c ? c.at : 0 };
      try {
        fetch('https://router.project-osrm.org/route/v1/driving/' + (+d.lng).toFixed(6) + ',' + (+d.lat).toFixed(6) + ';' + (+to[0]).toFixed(6) + ',' + (+to[1]).toFixed(6) + '?overview=full&geometries=geojson&steps=false')
          .then((r) => r.ok ? r.json() : null).then((j) => {
            const rt = j && j.routes && j.routes[0];
            LC._rt[o.id] = { key: k, coords: rt && rt.geometry ? rt.geometry.coordinates : null, at: Date.now() };
            if (LC.map && LC.mapReady) updateMapData();
          }).catch(() => { LC._rt[o.id] = { key: k, coords: null, at: Date.now() }; });
      } catch (e) {}
    }
    return (c && c.coords) ? c.coords : [[+d.lng, +d.lat], to];
  }
  function updateMapData() {
    const st = LC.state; if (!st || !LC.map || !LC.mapReady) return;
    const feat = (lng, lat, props) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lng, lat] } });
    const drvF = [], bizF = [], homeF = [], ordF = [], custF = [], smartF = [], heatF = [], routeF = [], liveF = [], zoneF = [];
    const drvById = {};
    for (const d of st.drivers || []) {
      drvById[d.id] = d;
      if (d.lat == null || d.lng == null) continue;
      drvF.push(feat(d.lng, d.lat, { kind: 'driver', id: d.id, icon: 'drv_' + d.status, name: d.name, status: d.status }));
    }
    for (const b of st.businesses || []) {
      if (b.lat == null || b.lng == null) continue;
      const f = feat(b.lng, b.lat, { kind: 'business', id: b.id, icon: 'biz_' + (b.type || 'ret'), name: b.name_ar });
      if (b.home) homeF.push(f); else bizF.push(f);
    }
    for (const o of st.orders || []) {
      if (o.store_lat != null && o.store_lng != null) {
        ordF.push(feat(o.store_lng, o.store_lat, { kind: 'order', id: o.id, role: 'pickup' }));
        heatF.push(feat(o.store_lng, o.store_lat, {}));
      }
      if (o.customer_lat != null && o.customer_lng != null) {
        ordF.push(feat(o.customer_lng, o.customer_lat, { kind: 'order', id: o.id, role: 'dest' }));
        heatF.push(feat(o.customer_lng, o.customer_lat, {}));
      }
      if (o.store_lat != null && o.customer_lat != null) {
        routeF.push({ type: 'Feature', properties: { id: o.id, late: o.late ? 1 : 0 }, geometry: { type: 'LineString', coordinates: [[o.store_lng, o.store_lat], [o.customer_lng, o.customer_lat]] } });
      }
      const dOrd = o.driver_id ? drvById[o.driver_id] : null;
      if (dOrd && dOrd.lat != null && dOrd.lng != null) {
        let to = null;
        if (o.status === 'out_for_delivery' && o.customer_lat != null && o.customer_lng != null) to = [+o.customer_lng, +o.customer_lat];
        else if (o.store_lat != null && o.store_lng != null) to = [+o.store_lng, +o.store_lat];
        if (to) liveF.push({ type: 'Feature', properties: { id: o.id, status: o.status }, geometry: { type: 'LineString', coordinates: roadRoute(o, dOrd, to) } });
      }
    }
    for (const c of st.customers || []) {
      if (c.lat == null || c.lng == null) continue;
      custF.push(feat(c.lng, c.lat, { kind: 'customer', id: c.order_id, userId: c.id }));
    }
    for (const s of (st.smart || [])) {
      const d = drvById[s.assigned_driver_id];
      let pt = null;
      if (d && d.lat != null) pt = [d.lng, d.lat];
      else { const b = (st.businesses || []).find((x) => x.id === s.store_id); if (b && b.lat != null) pt = [b.lng, b.lat]; }
      if (pt) smartF.push(feat(pt[0], pt[1], { kind: 'smart', id: s.id }));
    }
    for (const z of st.zones || []) {
      try {
        const g = typeof z.geojson === 'string' ? JSON.parse(z.geojson) : z.geojson;
        const geom = g && g.type === 'Feature' ? g.geometry : g;
        if (geom && ['Polygon', 'MultiPolygon'].includes(geom.type)) zoneF.push({ type: 'Feature', properties: { id: z.id, color: z.color || '#6D45C4' }, geometry: geom });
      } catch (e) {}
    }
    for (const d of st.drivers || []) if (d.lat != null && d.lng != null) heatF.push(feat(d.lng, d.lat, {}));
    setData('lc-src-drivers', { type: 'FeatureCollection', features: drvF });
    setData('lc-src-biz', { type: 'FeatureCollection', features: bizF });
    setData('lc-src-home', { type: 'FeatureCollection', features: homeF });
    setData('lc-src-orders', { type: 'FeatureCollection', features: ordF });
    setData('lc-src-customers', { type: 'FeatureCollection', features: custF });
    setData('lc-src-smart', { type: 'FeatureCollection', features: smartF });
    setData('lc-src-zones', { type: 'FeatureCollection', features: zoneF });
    setData('lc-src-heat', { type: 'FeatureCollection', features: heatF });
    setData('lc-src-routes', { type: 'FeatureCollection', features: routeF });
    setData('lc-src-live', { type: 'FeatureCollection', features: liveF });
    applyVisibility();
    renderLegend();
    if (!LC._fitted) fitAll();
  }

  function applyVisibility() {
    const map = LC.map; if (!map || !LC.mapReady) return;
    const pairs = [
      ['businesses', ['lc-biz-cluster', 'lc-biz-points']], ['home', ['lc-home-cluster', 'lc-home-points']],
      ['drivers', ['lc-drv-cluster', 'lc-drv-points']], ['orders', ['lc-ord-pickup', 'lc-ord-dest']],
      ['customers', ['lc-cust']], ['smart', ['lc-smart']], ['zones', ['lc-zone-fill', 'lc-zone-line']],
      ['heatmap', ['lc-heat']], ['routes', ['lc-routes', 'lc-live-routes']],
    ];
    for (const [key, ids] of pairs) {
      const v = LC.layers[key] ? 'visible' : 'none';
      for (const id of ids) { try { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v); } catch (e) {} }
    }
  }

  function fitAll() {
    const map = LC.map; if (!map || !LC.mapReady || !LC.state) return;
    const b = new maplibregl.LngLatBounds(); let has = false;
    const ext = (lng, lat) => { if (lng != null && lat != null && Number.isFinite(+lng) && Number.isFinite(+lat)) { b.extend([+lng, +lat]); has = true; } };
    for (const d of LC.state.drivers) if (d.lat != null) ext(d.lng, d.lat);
    for (const x of LC.state.businesses) if (x.lat != null) ext(x.lng, x.lat);
    for (const o of LC.state.orders) { if (o.store_lat != null) ext(o.store_lng, o.store_lat); if (o.customer_lat != null) ext(o.customer_lng, o.customer_lat); }
    if (has) { try { map.fitBounds(b, { padding: 46, maxZoom: 13 }); LC._fitted = true; } catch (e) {} }
    else { LC._fitted = true; }
  }

  function renderLegend() {
    const box = document.getElementById('lcLegend'); if (!box) return;
    box.innerHTML = `<div class="lc-legend-row">
      <span><i class="lc-dot" style="background:#16a34a"></i>${L('مندوب متاح','Courier available')}</span>
      <span><i class="lc-dot" style="background:#2563eb"></i>${L('في مهمة','On a task')}</span>
      <span><i class="lc-dot" style="background:#d97706"></i>${L('ينتظر التجهيز','Waiting prep')}</span>
      <span><i class="lc-dot" style="background:#6b7280"></i>${L('غير متصل','Offline')}</span>
      <span><i class="lc-dot" style="background:#dc2626"></i>${L('موقع قديم','Stale GPS')}</span>
      <span><i class="lc-dot" style="background:#f59e0b"></i>${L('استلام','Pickup')}</span>
      <span><i class="lc-dot" style="background:#ef4444"></i>${L('تسليم','Delivery')}</span>
      <span class="muted">${L('حجم الدوائر = تجميع العلامات','Circle size = marker cluster')}</span>
    </div>`;
  }

  /* ---------- selection + replay ---------- */
  function select(kind, id, extra) {
    if (LC.replay && (LC.replay.kind !== kind || LC.replay.id !== id)) clearReplay();
    LC.selected = { kind, id, userId: extra && extra.userId };
    LC.tab = 'details';
    const ent = entity(kind, id, LC.selected);
    const pt = entityPoint(kind, ent);
    if (pt && LC.map && LC.mapReady) { try { LC.map.easeTo({ center: pt, zoom: Math.max(LC.map.getZoom(), 14) }); } catch (e) {} }
    updateSide();
  }
  function focusSelected() {
    if (!LC.selected) { fitAll(); return; }
    const ent = entity(LC.selected.kind, LC.selected.id, LC.selected);
    const pt = entityPoint(LC.selected.kind, ent);
    if (pt && LC.map && LC.mapReady) { try { LC.map.easeTo({ center: pt, zoom: Math.max(LC.map.getZoom(), 15) }); } catch (e) {} }
    else showToast(L('العنصر المحدد لا يملك إحداثيات.', 'The selected item has no coordinates.'), 'err');
  }
  function clearReplay() {
    if (LC.replayTimer) { clearInterval(LC.replayTimer); LC.replayTimer = null; }
    LC.replay = null;
    setData('lc-src-track', EMPTY); setData('lc-src-replay', EMPTY);
  }
  async function startReplay(kind, id) {
    if (LC.replayTimer) { clearInterval(LC.replayTimer); LC.replayTimer = null; }
    try {
      const hrs = (LC.state && LC.state.settings && LC.state.settings.replay_hours) || 6;
      const to = Date.now();
      const from = to - hrs * 3600 * 1000;
      const t = await lcApi('/admin/live/track?kind=' + encodeURIComponent(kind) + '&id=' + encodeURIComponent(id) + '&from=' + from + '&to=' + to, 'GET');
      if (t.error) throw Object.assign(new Error(t.error), { code: t.error });
      LC.replay = { kind, id, points: t.points || [], idx: 0, playing: false, from: t.from, to: t.to, order: t.order || null, retention_days: t.retention_days };
      updateReplayLayer(true);
      updateSide();
      if (!(t.points || []).length) showToast(L('لا يوجد سجل حركة في الفترة المسموحة.', 'No movement history in the allowed window.'), 'err');
    } catch (e) { showToast(errText(e), 'err'); }
  }
  function updateReplayLayer(fit) {
    const r = LC.replay; if (!r) return;
    const pts = r.points || [];
    const coords = pts.map((p) => [p.lng, p.lat]);
    if (coords.length >= 2) setData('lc-src-track', { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
    else setData('lc-src-track', EMPTY);
    drawReplayPoint();
    if (fit && coords.length && LC.map && LC.mapReady) {
      try {
        if (coords.length === 1) LC.map.easeTo({ center: coords[0], zoom: 15 });
        else { const b = new maplibregl.LngLatBounds(); coords.forEach((c) => b.extend(c)); LC.map.fitBounds(b, { padding: 60, maxZoom: 15 }); }
      } catch (e) {}
    }
  }
  function drawReplayPoint() {
    const r = LC.replay; if (!r || !r.points || !r.points.length) { setData('lc-src-replay', EMPTY); return; }
    const p = r.points[r.idx] || r.points[0];
    setData('lc-src-replay', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }] });
    const tm = document.getElementById('lcReplayTime'); if (tm) tm.textContent = fmtDT(p.ts);
    const sl = document.getElementById('lcReplaySeek'); if (sl && +sl.value !== r.idx) sl.value = String(r.idx);
  }
  function toggleReplayPlay() {
    const r = LC.replay; if (!r) return;
    if (r.playing) { clearInterval(LC.replayTimer); LC.replayTimer = null; r.playing = false; updateReplayBar(); return; }
    if ((r.points || []).length < 2) return;
    r.playing = true;
    LC.replayTimer = setInterval(() => {
      if (!LC.replay) return;
      if (LC.replay.idx >= LC.replay.points.length - 1) { clearInterval(LC.replayTimer); LC.replayTimer = null; LC.replay.playing = false; updateReplayBar(); return; }
      LC.replay.idx++;
      drawReplayPoint();
    }, 450);
    updateReplayBar();
  }
  function updateReplayBar() {
    const box = document.getElementById('lcReplayBar'); const r = LC.replay;
    if (!box) return;
    if (!r) { box.innerHTML = ''; return; }
    box.innerHTML = `<button class="btn sm primary" data-lc="replay-play">${r.playing ? L('إيقاف', 'Pause') : L('تشغيل', 'Play')}</button>
      <span class="num muted" id="lcReplayTime" style="font-size:12px"></span>
      <button class="btn sm outline" data-lc="replay-close">${L('إغلاق', 'Close')}</button>`;
    drawReplayPoint();
  }

  /* ---------- Smart Dispatch ---------- */
  async function runSuggest(orderId) {
    LC.suggestLoading = true; LC.suggest = null; updateSide();
    try {
      const r = await lcApi('/admin/live/dispatch/suggest', 'POST', { order_id: orderId });
      if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
      LC.suggest = r;
    } catch (e) { showToast(errText(e), 'err'); }
    LC.suggestLoading = false; updateSide();
  }
  async function assignDriver(orderId, driverId, auto) {
    try {
      if (auto) {
        const r = await lcApi('/admin/live/dispatch/auto-assign', 'POST', { order_id: orderId });
        if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
        showToast(L('تم التعيين التلقائي', 'Auto-assigned'), 'ok');
      } else {
        const r = await lcApi('/admin/orders/' + encodeURIComponent(orderId) + '/assign', 'POST', { driver_id: driverId });
        if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
        showToast(L('تم إسناد المندوب', 'Courier assigned'), 'ok');
      }
      LC.suggest = null;
      await loadState(true);
    } catch (e) { showToast(errText(e), 'err'); }
  }

  /* ---------- sidebar ---------- */
  function updateSide() {
    const box = document.getElementById('lcSide'); if (!box) return;
    if (!LC.state) {
      box.innerHTML = `<div class="empty">${LC.error ? esc(LC.error) : `<span class="spinner"></span><span>${L('جارٍ التحميل…', 'Loading…')}</span>`}</div>`;
      return;
    }
    const st = LC.state;
    const tab = LC.tab;
    const tabs = [
      ['details', L('التفاصيل', 'Details'), ''],
      ['alerts', L('التنبيهات', 'Alerts'), st.alerts.length],
      ['areas', L('مراقبة المناطق', 'Areas'), st.areas.length],
    ];
    let body = '';
    if (tab === 'alerts') body = alertsHtml();
    else if (tab === 'areas') body = areasHtml();
    else body = detailsHtml();
    box.innerHTML = `<div class="lc-side-tabs">
        ${tabs.map(([k, lab, n]) => `<button class="lc-tab ${tab === k ? 'on' : ''}" data-lc="tab" data-arg="${k}">${esc(lab)}${n !== '' ? ` <span class="lc-badge ${k === 'alerts' && st.kpis.alerts_high ? 'err' : ''}">${n}</span>` : ''}</button>`).join('')}
      </div>
      <div class="lc-side-body">${body}</div>`;
    if (LC.replay) updateReplayBar();
  }

  function detailsHtml() {
    if (LC.selected) {
      const ent = entity(LC.selected.kind, LC.selected.id, LC.selected);
      if (!ent) return `<div class="empty">${L('العنصر لم يعد موجوداً.', 'Item no longer exists.')}</div>`;
      let card = '';
      if (LC.selected.kind === 'driver') card = driverCard(ent);
      else if (LC.selected.kind === 'business') card = businessCard(ent);
      else if (LC.selected.kind === 'order') card = orderCard(ent);
      else if (LC.selected.kind === 'customer') card = customerCard(ent);
      else if (LC.selected.kind === 'smart') card = smartCard(ent);
      return card + replayHtml();
    }
    return defaultDetailsHtml();
  }

  function replayHtml() {
    const r = LC.replay; if (!r) return '';
    const n = (r.points || []).length;
    return `<div class="lc-replay card flat">
      <div class="lc-replay-head"><b>${L('إعادة تشغيل الحركة', 'Movement replay')}</b><span class="muted" style="font-size:11px">${L('فترة مسموحة', 'Allowed window')}: ${r.retention_days || 7} ${L('يوم', 'days')} · ${n} ${L('نقطة', 'points')}</span></div>
      ${n ? `<input type="range" id="lcReplaySeek" min="0" max="${n - 1}" value="${r.idx}" data-lc="replay-seek" style="width:100%" aria-label="${esc(L('شريط الزمن', 'Timeline'))}">` : `<div class="muted" style="font-size:12px">${L('لا نقاط موقع مسجلة.', 'No recorded location points.')}</div>`}
      <div class="row wrap" id="lcReplayBar" style="gap:6px;margin-top:6px"></div>
    </div>`;
  }

  function driverCard(d) {
    const canMove = ['available', 'paused', 'offline'].includes(d.status) || d.load === 0;
    const curO = (LC.state.orders || []).find((x) => x.id === (d.current_order && d.current_order.id)) || (LC.state.orders || []).find((x) => x.driver_id === d.id && ['confirmed', 'preparing', 'out_for_delivery'].includes(x.status));
    const le = liveEta(d, curO);
    const statusBtns = d.status === 'available'
      ? `<button class="btn sm outline" data-lc="drv-status" data-id="${esc(d.id)}" data-arg="paused">${L('إيقاف مؤقت', 'Pause')}</button><button class="btn sm danger" data-lc="drv-status" data-id="${esc(d.id)}" data-arg="offline">${L('غير متصل', 'Offline')}</button>`
      : (d.status === 'paused' || d.status === 'offline' || d.status === 'location_unavailable')
        ? `<button class="btn sm primary" data-lc="drv-status" data-id="${esc(d.id)}" data-arg="available">${L('تفعيل كمتاح', 'Set available')}</button>`
        : '';
    return `<div class="lc-card">
      <div class="lc-card-head">
        <span class="lc-ico">${icon('bike', 20)}</span>
        <div class="grow"><b class="lc-title">${esc(d.name)}</b><span class="muted lc-sub2 num" dir="ltr">${esc(d.id)}${d.haoma_id ? ' · ' + esc(d.haoma_id) : ''}</span></div>
      </div>
      <div class="lc-pills">${statusPill(d.status)}<span class="pill ${d.stale ? 'err' : 'ok'}">${d.stale ? L('بيانات الموقع قديمة', 'Stale location') : L('تحديث حديث', 'Fresh location')}</span>${d.load > 1 ? `<span class="pill warn">${L('يحمل', 'Carries')} ${d.load}</span>` : ''}</div>
      <div class="kv">
        ${kv(L('حالة الاتصال', 'Connection'), d.stale || d.status === 'offline' || d.status === 'location_unavailable' ? L('غير متصل / غير محدث', 'Offline / not updating') : L('متصل', 'Online'))}
        ${kv(L('حالة العمل', 'Work status'), statusPill(d.status))}
        ${kv(L('الطلب الحالي', 'Current order'), d.current_order ? `<button class="btn sm outline" data-lc="open-order" data-id="${esc(d.current_order.id)}">#${esc(d.current_order.id)}</button>` : L('لا يوجد', 'None'))}
        ${kv(L('عدد الطلبات النشطة', 'Active orders'), `<b class="num">${d.load}</b>`)}
        ${kv(L('آخر تحديث GPS', 'Last GPS update'), d.last_update ? `${fmtDT(d.last_update)} <span class="muted">(${esc(ageTxt(d.age_sec))})</span>` : '—')}
        ${kv(L('السرعة', 'Speed'), d.speed != null ? `<span class="num" dir="ltr">${Math.round(Number(d.speed))} km/h</span>` : '—')}
        ${le ? kv(L('المسافة المتبقية', 'Remaining distance'), `<span class="num" dir="ltr">${le.km.toFixed(1)} km</span>`) : ''}
        ${le ? kv(L('الوصول المتوقع', 'Estimated arrival'), `<span class="num" dir="ltr">${le.eta} min</span> <span class="muted">(${new Date(Date.now() + le.eta * 60000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})</span>`) : ''}
        ${kv(L('المركبة', 'Vehicle'), esc(d.vehicle || 'bike'))}
        ${kv(L('الهاتف', 'Phone'), d.phone ? `<a class="num" dir="ltr" href="tel:${esc(d.phone)}">${esc(d.phone)}</a>` : '<span class="muted">' + L('حسب الصلاحية', 'By permission') + '</span>')}
      </div>
      <div class="row wrap lc-actions">
        <button class="btn sm primary" data-lc="replay" data-kind="driver" data-id="${esc(d.id)}">${icon('pin', 14)} ${L('عرض المسار', 'Show route')}</button>
        <button class="btn sm outline" data-lc="replay" data-kind="driver" data-id="${esc(d.id)}">${icon('clock', 14)} ${L('سجل الحركة', 'Movement log')}</button>
        ${d.current_order ? `<button class="btn sm outline" data-lc="open-order" data-id="${esc(d.current_order.id)}">${icon('receipt', 14)} ${L('عرض الطلب', 'View order')}</button>` : ''}
        ${d.phone ? `<a class="btn sm outline" href="tel:${esc(d.phone)}">${icon('user', 14)} ${L('التواصل', 'Contact')}</a>` : ''}
      </div>
      ${statusBtns ? `<div class="row wrap lc-actions">${statusBtns}</div>` : ''}
      ${!canMove ? '' : ''}
    </div>`;
  }

  function businessCard(b) {
    const prep = b.prep_time_min ? `${b.prep_time_min} ${L('دقيقة', 'min')}` : (b.eta || '—');
    const density = b.active_orders >= 3 ? `<span class="pill err">${L('كثافة طلبات عالية', 'High order density')}</span>` : (b.active_orders > 0 ? `<span class="pill warn">${L('طلبات جارية', 'Orders in progress')}</span>` : '');
    return `<div class="lc-card">
      <div class="lc-card-head">
        <span class="lc-ico ${b.type || 'ret'}">${icon(BIZ_ICON[b.type] || 'store', 20)}</span>
        <div class="grow"><b class="lc-title">${esc(L(b.name_ar, b.name_en))}</b><span class="muted lc-sub2">${esc(L((BIZ_TYPES[b.type] || [b.type, b.type])[0], (BIZ_TYPES[b.type] || [b.type, b.type])[1]))} · ${esc(cityLbl(b.city))}${b.area ? ' · ' + esc(b.area) : ''}</span></div>
      </div>
      <div class="lc-pills">
        <span class="pill ${b.accepts_orders ? 'ok' : (b.is_open ? 'warn' : 'err')}">${b.accepts_orders ? L('يستقبل الطلبات', 'Accepting orders') : (b.is_open ? L('أوقف استقبال الطلبات', 'Orders paused') : L('مغلق', 'Closed'))}</span>
        ${density}
      </div>
      <div class="kv">
        ${kv(L('المدينة / المنطقة', 'City / area'), `${esc(cityLbl(b.city))}${b.area ? ' · ' + esc(b.area) : ''}`)}
        ${kv(L('حالة العمل', 'Status'), b.status === 'active' ? L('نشط', 'Active') : esc(b.status))}
        ${kv(L('الطلبات النشطة', 'Active orders'), `<b class="num">${b.active_orders}</b>`)}
        ${kv(L('متوسط وقت التجهيز', 'Avg prep time'), esc(prep))}
        ${kv(L('المندوبون المرتبطون', 'Linked couriers'), `<span class="num">${b.drivers_linked}</span>`)}
        ${kv(L('التقييم', 'Rating'), b.rating ? `<span class="num" dir="ltr">${Number(b.rating).toFixed(1)} / 5</span>` : '—')}
        ${kv(L('الهاتف', 'Phone'), b.phone ? `<span class="num" dir="ltr">${esc(b.phone)}</span>` : '—')}
        ${kv(L('الإحداثيات', 'Coordinates'), b.lat != null ? `<span class="num" dir="ltr">${Number(b.lat).toFixed(5)}, ${Number(b.lng).toFixed(5)}</span>` : `<span class="pill warn">${L('بدون إحداثيات', 'No coordinates')}</span>`)}
      </div>
      <div class="row wrap lc-actions">
        <button class="btn sm outline" data-lc="open-business" data-id="${esc(b.id)}">${icon('external', 14)} ${L('ملف النشاط', 'Business profile')}</button>
        ${b.phone ? `<a class="btn sm outline" href="tel:${esc(b.phone)}">${icon('user', 14)} ${L('التواصل', 'Contact')}</a>` : ''}
      </div>
    </div>`;
  }

  function suggestHtml(orderId) {
    if (LC.suggestLoading) return `<div class="lc-suggest"><div class="muted"><span class="spinner"></span> ${L('جارٍ تحليل أقرب المندوبين…', 'Scoring couriers…')}</div></div>`;
    const s = LC.suggest; if (!s || s.order_id !== orderId) return '';
    const list = s.candidates || [];
    return `<div class="lc-suggest">
      <div class="lc-suggest-head"><b>${L('التوزيع الذكي — أفضل المندوبين', 'Smart Dispatch — top couriers')}</b><span class="muted" style="font-size:11px">${L('النتيجة الأقل أفضل', 'Lower score is better')}</span></div>
      ${list.length ? list.map((c) => `<div class="lc-cand">
        <div class="lc-cand-main">
          <b>${esc(c.name)}</b>
          <span class="muted num" dir="ltr">${(c.distance_m / 1000).toFixed(1)} km · ${L('حمل', 'load')} ${c.load} · ${esc(ageTxt(c.age_sec))} · ${esc(c.vehicle || 'bike')}</span>
          <span class="lc-reasons">${(c.reasons || []).map((x) => `<span class="pill">${esc(x)}</span>`).join('')}<span class="pill info">${L('نتيجة', 'score')} ${c.score}</span></span>
        </div>
        <button class="btn sm primary" data-lc="assign-driver" data-order="${esc(orderId)}" data-id="${esc(c.driver_id)}">${L('إسناد', 'Assign')}</button>
      </div>`).join('') : `<div class="muted" style="font-size:12px">${L('لا يوجد مندوب متاح حالياً.', 'No courier is available now.')}</div>`}
    </div>`;
  }

  function orderCard(o) {
    const cust = (LC.state.customers || []).find((c) => c.order_id === o.id);
    const dOrd = o.driver_id ? (LC.state.drivers || []).find((x) => x.id === o.driver_id) : null;
    const leO = liveEta(dOrd, o);
    const lateMin = (LC.state.settings && LC.state.settings.late_min) || 45;
    const delay = o.age_min > lateMin ? o.age_min - lateMin : 0;
    return `<div class="lc-card">
      <div class="lc-card-head">
        <span class="lc-ico warn">${icon('receipt', 20)}</span>
        <div class="grow"><b class="lc-title">${L('طلب', 'Order')} <span class="num" dir="ltr">#${esc(o.id)}</span></b><span class="muted lc-sub2">${esc(o.store_name || '—')} · ${esc(cityLbl(o.city))}</span></div>
      </div>
      <div class="lc-pills">${statPills(o.status)}${o.late ? `<span class="pill err">${L('متأخر', 'Late')} +${delay} ${L('د', 'min')}</span>` : `<span class="pill ok">${L('ضمن الوقت', 'On time')}</span>`}${!o.driver_id ? `<span class="pill warn">${L('بدون مندوب', 'Unassigned')}</span>` : ''}</div>
      <div class="kv">
        ${kv(L('نوع الطلب', 'Order type'), esc(L((BIZ_TYPES[o.store_type] || [o.store_type || '—', o.store_type || '—'])[0], (BIZ_TYPES[o.store_type] || [o.store_type || '—', o.store_type || '—'])[1])))}
        ${kv(L('المتجر', 'Store'), esc(o.store_name || '—'))}
        ${kv(L('المندوب', 'Courier'), o.driver_id ? esc(o.driver_name || o.driver_id) : `<span class="muted">${L('لم يُسند', 'Unassigned')}</span>`)}
        ${kv(L('العميل', 'Customer'), cust ? `${esc(cust.name || '—')}${cust.phone ? ` · <span class="num" dir="ltr">${esc(cust.phone)}</span>` : ''}` : '<span class="muted">' + L('بيانات محدودة', 'Limited data') + '</span>')}
        ${kv(L('الحالة', 'Status'), statPills(o.status))}
        ${kv(L('الوقت المنقضي', 'Elapsed'), `<span class="num">${o.age_min} ${L('دقيقة', 'min')}</span>`)}
        ${kv(L('التأخير', 'Delay'), o.late ? `<span class="pill err">${delay} ${L('دقيقة', 'min')}</span>` : L('لا تأخير', 'No delay'))}
        ${kv(L('المسار', 'Route'), `${o.store_lat != null ? L('استلام محدد', 'Pickup set') : L('لا يوجد موقع استلام', 'No pickup')} · ${o.customer_lat != null ? L('تسليم محدد', 'Drop-off set') : L('لا يوجد موقع تسليم', 'No drop-off')}`)}
        ${leO ? kv(L('المسافة المتبقية', 'Remaining distance'), `<span class="num" dir="ltr">${leO.km.toFixed(1)} km</span>`) : ''}
        ${leO ? kv(L('الوصول المتوقع', 'Estimated arrival'), `<span class="num" dir="ltr">${leO.eta} min</span> <span class="muted">(${new Date(Date.now() + leO.eta * 60000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})</span>`) : ''}
        ${kv(L('تاريخ الإنشاء', 'Created'), fmtDT(o.created_at))}
      </div>
      <div class="row wrap lc-actions">
        <button class="btn sm outline" data-lc="open-order" data-id="${esc(o.id)}">${icon('external', 14)} ${L('تفاصيل الطلب', 'Order details')}</button>
        ${['confirmed', 'preparing', 'out_for_delivery'].includes(o.status) ? `<button class="btn sm primary" data-lc="suggest" data-id="${esc(o.id)}">${icon('bike', 14)} ${L('اقتراح مندوب', 'Suggest courier')}</button><button class="btn sm outline" data-lc="autoassign" data-id="${esc(o.id)}">${L('تعيين تلقائي', 'Auto-assign')}</button>` : ''}
        ${o.driver_id ? `<button class="btn sm outline" data-lc="replay" data-kind="order" data-id="${esc(o.id)}">${icon('clock', 14)} ${L('إعادة المسار', 'Replay route')}</button>` : ''}
      </div>
      ${suggestHtml(o.id)}
    </div>`;
  }

  function customerCard(c) {
    const o = (LC.state.orders || []).find((x) => x.id === c.order_id);
    return `<div class="lc-card">
      <div class="lc-card-head">
        <span class="lc-ico info">${icon('user', 20)}</span>
        <div class="grow"><b class="lc-title">${esc(c.name || L('عميل', 'Customer'))}</b><span class="muted lc-sub2">${L('عميل مرتبط بطلب نشط فقط', 'Customer linked to an active order only')}</span></div>
      </div>
      <div class="lc-pills">${o ? statPills(o.status) : ''}<span class="pill">${L('بيانات محدودة بالصلاحية', 'Permission-limited data')}</span></div>
      <div class="kv">
        ${kv(L('رقم الطلب', 'Order'), `<span class="num" dir="ltr">#${esc(c.order_id)}</span>`)}
        ${kv(L('المتجر', 'Store'), esc(c.store_name || '—'))}
        ${kv(L('المدينة / المنطقة', 'City / area'), esc(cityLbl(c.city)) + (c.address_limited ? ' · ' + esc(c.address_limited) : ''))}
        ${kv(L('الهاتف', 'Phone'), c.phone ? `<span class="num" dir="ltr">${esc(c.phone)}</span>` : '<span class="muted">' + L('حسب الصلاحية', 'By permission') + '</span>')}
      </div>
      <div class="row wrap lc-actions"><button class="btn sm outline" data-lc="open-order" data-id="${esc(c.order_id)}">${icon('receipt', 14)} ${L('عرض الطلب', 'View order')}</button></div>
    </div>`;
  }

  function smartCard(s) {
    return `<div class="lc-card">
      <div class="lc-card-head">
        <span class="lc-ico ok">${icon('bag', 20)}</span>
        <div class="grow"><b class="lc-title">${L('مهمة المتسوق الذكي', 'Smart Shopper mission')} <span class="num" dir="ltr">#${esc(s.id)}</span></b><span class="muted lc-sub2">${esc(cityLbl(s.city))}${s.area ? ' · ' + esc(s.area) : ''}</span></div>
      </div>
      <div class="lc-pills"><span class="pill info">${esc(s.status)}</span></div>
      <div class="kv">
        ${kv(L('المندوب', 'Courier'), s.assigned_driver_name || s.assigned_driver_id || L('لم يُسند', 'Unassigned'))}
        ${kv(L('المتجر المستهدف', 'Target store'), esc(s.store_name || '—'))}
        ${kv(L('العنوان', 'Address'), esc(s.address_text || '—'))}
        ${kv(L('تاريخ الإنشاء', 'Created'), fmtDT(s.created_at))}
      </div>
      <div class="row wrap lc-actions"><button class="btn sm outline" data-lc="open-smart">${icon('external', 14)} ${L('إدارة المتسوق الذكي', 'Smart Shopper workspace')}</button></div>
    </div>`;
  }

  function alertsHtml() {
    const st = LC.state; const as = st.alerts || [];
    if (!as.length) return `<div class="empty">${icon('check', 30)}<span>${L('لا توجد تنبيهات تشغيلية الآن.', 'No operational alerts now.')}</span></div>`;
    return `<div class="lc-alerts">${as.slice(0, 60).map((a) => {
      const ic = ALERT_TYPE[a.type] || ['alert', 'warn'];
      return `<button class="lc-alert sev-${esc(a.severity)}" data-lc="alert-focus" data-kind="${esc(a.entity.kind)}" data-id="${esc(a.entity.id)}">
        <span class="lc-alert-ic ${ic[1]}">${icon(ic[0], 16)}</span>
        <span class="grow"><b>${esc(L(a.title_ar, a.title_en))}</b><span class="lc-alert-detail">${esc(L(a.detail_ar, a.detail_en))}</span><span class="muted lc-alert-time">${fmtDT(a.at)}</span></span>
        <span class="pill ${a.severity === 'high' ? 'err' : (a.severity === 'medium' ? 'warn' : '')}">${a.severity === 'high' ? L('عالٍ', 'High') : (a.severity === 'medium' ? L('متوسط', 'Medium') : L('منخفض', 'Low'))}</span>
      </button>`;
    }).join('')}</div>`;
  }

  function areasHtml() {
    const st = LC.state; const areas = st.areas || [];
    if (!areas.length) return `<div class="empty">${L('لا بيانات مناطق بعد.', 'No area data yet.')}</div>`;
    return `<div class="lc-areas">${areas.map((a) => {
      const flags = (a.flags || []).map((f) => { const x = FLAG_LBL[f] || [f, f, '']; return `<span class="pill ${x[2]}">${esc(L(x[0], x[1]))}</span>`; }).join('');
      return `<div class="lc-area">
        <div class="row wrap" style="justify-content:space-between;gap:6px">
          <b>${esc(a.area || L('كل المنطقة', 'Whole city'))} <span class="muted" style="font-weight:400">· ${esc(cityLbl(a.city))}</span></b>
          <button class="btn sm outline" data-lc="area-filter" data-city="${esc(a.city)}" data-arg="${esc(a.area)}">${L('عرض', 'Show')}</button>
        </div>
        <div class="lc-area-stats num"><span>${L('طلبات', 'Orders')}: <b>${a.orders}</b></span><span>${L('بدون مندوب', 'Unassigned')}: <b>${a.unassigned}</b></span><span>${L('أنشطة', 'Businesses')}: <b>${a.businesses}</b></span><span>${L('مندوبون', 'Couriers')}: <b>${a.drivers}</b></span></div>
        ${flags ? `<div class="lc-pills">${flags}</div>` : ''}
      </div>`;
    }).join('')}</div>
    <div class="muted lc-note">${L('التحليل مبني على الطلبات والأنشطة والمندوبين الحاليين فقط.', 'Analytics use only current orders, businesses and couriers.')}</div>`;
  }

  function defaultDetailsHtml() {
    const st = LC.state;
    return `<div class="lc-card">
      <div class="card-head" style="margin-bottom:8px"><h3>${L('مركز القيادة', 'Command center')}</h3></div>
      <p class="muted" style="font-size:12.5px">${L('اضغط على أي مندوب أو متجر أو طلب على الخريطة لعرض بطاقته التشغيلية. استخدم الطبقات والفلاتر لتقليل العناصر.', 'Select any courier, business or order on the map to open its operational card. Use layers and filters to narrow the view.')}</p>
      <div class="lc-legend-list">
        ${['available', 'assigned', 'waiting_preparation', 'heading_to_customer', 'paused', 'offline', 'location_unavailable'].map((k) => `<div class="lc-legend-item"><span class="lc-mini">${esc(ST[k][1])}</span><span>${esc(L(ST[k][2][0], ST[k][2][1]))}</span><span class="pill ${ST[k][0]}">${esc(L(ST[k][2][0], ST[k][2][1]))}</span></div>`).join('')}
      </div>
    </div>
    ${zonesFormHtml()}
    ${settingsFormHtml()}`;
  }

  function zonesFormHtml() {
    const st = LC.state; const zones = st.zones || [];
    return `<div class="lc-card">
      <div class="card-head" style="margin-bottom:6px"><h3>${L('مناطق التغطية (Geofencing)', 'Coverage zones (Geofencing)')}</h3><span class="muted" style="font-size:11px">${zones.length}</span></div>
      ${zones.length ? zones.map((z) => `<div class="row" style="gap:6px;padding:4px 0;border-bottom:1px solid var(--line);font-size:12px"><span class="lc-dot" style="background:${esc(z.color || '#6D45C4')}"></span><span class="grow">${esc(L(z.name_ar, z.name_en || z.name_ar))} · ${esc(cityLbl(z.city))}${z.area ? ' · ' + esc(z.area) : ''}</span><button class="btn sm danger" data-lc="zone-del" data-id="${esc(z.id)}">${icon('trash', 12)}</button></div>`).join('') : `<div class="muted" style="font-size:12px">${L('لا مناطق تغطية بعد.', 'No coverage zones yet.')}</div>`}
      <details class="lc-details"><summary>${L('إضافة منطقة (Polygon GeoJSON)', 'Add zone (Polygon GeoJSON)')}</summary>
        <form data-lc-form="zoneAdd" class="lc-form">
          <div class="input-group c2"><label class="field"><span>${L('اسم المنطقة', 'Zone name')}</span><input class="input" name="name_ar" required minlength="2" placeholder="${L('حي / منطقة', 'District / area')}"></label>
          <label class="field"><span>${L('المدينة', 'City')}</span><select class="input" name="city">${Object.keys(CITY).map((k) => `<option value="${esc(k)}">${esc(cityLbl(k))}</option>`).join('')}</select></label></div>
          <div class="input-group c3"><label class="field"><span>${L('المنطقة', 'Area')}</span><input class="input" name="area" placeholder="area"></label>
          <label class="field"><span>${L('اللون', 'Color')}</span><input class="input" name="color" value="#6D45C4" dir="ltr"></label>
          <label class="field"><span>${L('GeoJSON', 'GeoJSON')}</span><input class="input" name="geojson" dir="ltr" placeholder='{"type":"Polygon","coordinates":[...]}' required></label></div>
          <button class="btn sm primary" type="submit" style="width:auto">${icon('plus', 14)} ${L('حفظ المنطقة', 'Save zone')}</button>
        </form>
      </details>
    </div>`;
  }

  function settingsFormHtml() {
    const s = LC.state.settings || {};
    return `<div class="lc-card">
      <details class="lc-details"><summary>${L('إعدادات المراقبة والتوزيع', 'Monitoring & dispatch settings')}</summary>
        <form data-lc-form="liveSettings" class="lc-form">
          <div class="input-group c2">
            <label class="field"><span>${L('اعتبار الموقع قديماً (ثانية)', 'Stale location (sec)')}</span><input class="input num" type="number" name="stale_sec" min="30" max="3600" value="${esc(s.stale_sec || 300)}"></label>
            <label class="field"><span>${L('حد تأخر الطلب (دقيقة)', 'Late order threshold (min)')}</span><input class="input num" type="number" name="late_min" min="5" max="1440" value="${esc(s.late_min || 45)}"></label>
          </div>
          <div class="input-group c2">
            <label class="field"><span>${L('حفظ سجل المواقع (يوم)', 'Keep location history (days)')}</span><input class="input num" type="number" name="retention_days" min="1" max="30" value="${esc(s.retention_days || 7)}"></label>
            <label class="field"><span>${L('نافذة إعادة التشغيل (ساعة)', 'Replay window (hours)')}</span><input class="input num" type="number" name="replay_hours" min="1" max="24" value="${esc(s.replay_hours || 6)}"></label>
          </div>
          <label class="switch"><input type="checkbox" name="auto_assign" ${s.auto_assign ? 'checked' : ''}> ${L('تفضيل التعيين التلقائي في التوزيع الذكي', 'Prefer auto-assign in Smart Dispatch')}</label>
          <button class="btn sm primary" type="submit" style="width:auto">${icon('check', 14)} ${L('حفظ الإعدادات', 'Save settings')}</button>
        </form>
      </details>
    </div>`;
  }

  /* ---------- search ---------- */
  function runSearch(q) {
    const st = LC.state; const box = document.getElementById('lcSearchRes');
    LC.q = q;
    if (!box) return;
    const s = String(q || '').trim().toLowerCase();
    if (!s || !st) { box.hidden = true; box.innerHTML = ''; LC.searchRes = []; return; }
    const out = [];
    const add = (kind, id, label, sub, extra) => { if (out.length < 14) out.push({ kind, id, label, sub, extra }); };
    for (const d of st.drivers || []) {
      if ((d.name || '').toLowerCase().includes(s) || (d.id || '').toLowerCase().includes(s) || (d.phone || '').includes(s)) add('driver', d.id, d.name, `${L('مندوب', 'Courier')} · ${L(ST[d.status] ? ST[d.status][2][0] : d.status, ST[d.status] ? ST[d.status][2][1] : d.status)}`);
    }
    for (const b of st.businesses || []) {
      if ((b.name_ar || '').toLowerCase().includes(s) || (b.name_en || '').toLowerCase().includes(s) || (b.id || '').toLowerCase().includes(s)) add('business', b.id, L(b.name_ar, b.name_en), `${L('نشاط', 'Business')} · ${cityLbl(b.city)}`);
    }
    for (const o of st.orders || []) {
      if ((o.id || '').toLowerCase().includes(s) || (o.store_name || '').toLowerCase().includes(s) || (o.driver_name || '').toLowerCase().includes(s)) add('order', o.id, '#' + o.id, `${L('طلب', 'Order')} · ${o.store_name || ''}`);
    }
    for (const c of st.customers || []) {
      if ((c.name || '').toLowerCase().includes(s) || (c.phone || '').includes(s)) add('customer', c.order_id, c.name || L('عميل', 'Customer'), `${L('عميل', 'Customer')} · #${c.order_id}`, { userId: c.id });
    }
    for (const m of st.smart || []) {
      if ((m.id || '').toLowerCase().includes(s) || (m.area || '').toLowerCase().includes(s) || (m.assigned_driver_name || '').toLowerCase().includes(s)) add('smart', m.id, '#' + m.id, `${L('المتسوق الذكي', 'Smart Shopper')} · ${m.area || ''}`);
    }
    LC.searchRes = out;
    if (!out.length) { box.hidden = false; box.innerHTML = `<div class="lc-sr-empty muted">${L('لا نتائج', 'No results')}</div>`; return; }
    box.hidden = false;
    box.innerHTML = out.map((x, i) => `<button class="lc-sr-item" data-lc="search-pick" data-arg="${i}"><b>${esc(x.label)}</b><span class="muted">${esc(x.sub)}</span></button>`).join('');
  }

  /* ---------- polling / lifecycle ---------- */
  let _pollTimer = null;
  function startPolling() {
    if (_pollTimer) return;
    _pollTimer = setInterval(() => {
      if (S.boot !== 'app' || parseRoute().page !== 'livemap' || document.hidden) return;
      if (LC.loading || !document.getElementById('lcMap')) return;
      loadState(true);
      if (LC.replay && LC.replay.playing) drawReplayPoint();
    }, 7000);
  }

  async function refreshNow() {
    await loadState(true);
    if (LC.map && LC.mapReady) { LC._fitted = LC._fitted; updateMapData(); }
    showToast(L('تم تحديث البيانات الحية', 'Live data refreshed'), 'ok');
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async (e) => {
    if (parseRoute().page !== 'livemap') return;
    const el = e.target.closest('[data-lc]'); if (!el) return;
    const act = el.dataset.lc, id = el.dataset.id || '', arg = el.dataset.arg || '';
    if (!act) return;
    if (act === 'refresh') { e.preventDefault(); await refreshNow(); return; }
    if (act === 'fit') { e.preventDefault(); fitAll(); return; }
    if (act === 'locate') { e.preventDefault(); focusSelected(); return; }
    if (act === 'fullscreen') {
      e.preventDefault();
      const wrap = document.getElementById('lcMapWrap'); if (!wrap) return;
      try { if (!document.fullscreenElement) await wrap.requestFullscreen(); else await document.exitFullscreen(); } catch (err) {}
      return;
    }
    if (act === 'collapse') {
      e.preventDefault(); LC.collapsed = !LC.collapsed;
      const lay = document.getElementById('lcLayout'); if (lay) lay.classList.toggle('collapsed', LC.collapsed);
      setTimeout(() => { if (LC.map) LC.map.resize(); }, 240);
      return;
    }
    if (act === 'layer') { e.preventDefault(); LC.layers[arg] = !LC.layers[arg]; applyVisibility(); renderLayerChips(); return; }
    if (act === 'tab') { e.preventDefault(); LC.tab = arg; updateSide(); return; }
    if (act === 'alert-focus') {
      e.preventDefault();
      const kind = el.dataset.kind; const aid = id;
      if (kind === 'area') { LC.tab = 'areas'; const a = entity('area', aid); if (a) { LC.filters.city = a.city; LC.filters.area = a.area; syncFilterInputs(); loadState(); } updateSide(); return; }
      const ent = entity(kind, aid);
      LC.selected = { kind, id: aid }; LC.tab = 'details';
      const a = (LC.state.alerts || []).find((x) => x.entity && x.entity.kind === kind && x.entity.id === aid);
      let pt = entityPoint(kind, ent);
      if (!pt && a && a.lat != null && a.lng != null) pt = [a.lng, a.lat];
      if (pt && LC.map && LC.mapReady) { try { LC.map.easeTo({ center: pt, zoom: Math.max(LC.map.getZoom(), 14) }); } catch (err) {} }
      updateSide();
      return;
    }
    if (act === 'area-filter') {
      e.preventDefault();
      LC.filters.city = el.dataset.city || '';
      const area = el.dataset.arg || '';
      LC.filters.area = LC.filters.area === area && area ? '' : area;
      syncFilterInputs(); LC.tab = 'details'; loadState();
      return;
    }
    if (act === 'search-pick') {
      e.preventDefault();
      const x = LC.searchRes[+arg]; if (!x) return;
      const box = document.getElementById('lcSearchRes'); if (box) { box.hidden = true; box.innerHTML = ''; }
      select(x.kind, x.id, x.extra);
      return;
    }
    if (act === 'open-order') { e.preventDefault(); if (id) location.hash = '#/orders/' + encodeURIComponent(id); return; }
    if (act === 'open-business') { e.preventDefault(); location.hash = '#/businesses'; return; }
    if (act === 'open-smart') { e.preventDefault(); location.hash = '#/businesses'; return; }
    if (act === 'suggest') { e.preventDefault(); await runSuggest(id); return; }
    if (act === 'assign-driver') { e.preventDefault(); const oid = el.dataset.order; if (oid && id) await assignDriver(oid, id, false); return; }
    if (act === 'autoassign') { e.preventDefault(); await assignDriver(id, '', true); return; }
    if (act === 'replay') {
      e.preventDefault();
      const kind = el.dataset.kind || 'driver';
      await startReplay(kind, id);
      return;
    }
    if (act === 'replay-play') { e.preventDefault(); toggleReplayPlay(); return; }
    if (act === 'replay-close') { e.preventDefault(); clearReplay(); updateSide(); return; }
    if (act === 'drv-status') {
      e.preventDefault();
      try {
        const r = await lcApi('/admin/live/drivers/status', 'POST', { driver_id: id, status: arg });
        if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
        showToast(L('تم تحديث حالة المندوب', 'Courier status updated'), 'ok');
        await loadState(true);
      } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'zone-del') {
      e.preventDefault();
      try {
        const r = await lcApi('/admin/live/zones/' + encodeURIComponent(id), 'DELETE');
        if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
        showToast(L('تم حذف المنطقة', 'Zone deleted'), 'ok');
        await loadState(true);
      } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
  });

  document.addEventListener('change', async (e) => {
    if (parseRoute().page !== 'livemap') return;
    const f = e.target.closest('[data-lc-filter]');
    if (f) {
      LC.filters[f.dataset.lcFilter] = f.value;
      await loadState();
      return;
    }
    if (e.target && e.target.id === 'lcReplaySeek' && LC.replay) {
      LC.replay.idx = Math.max(0, Math.min(LC.replay.points.length - 1, +e.target.value || 0));
      drawReplayPoint();
    }
  });

  document.addEventListener('input', (e) => {
    if (parseRoute().page !== 'livemap') return;
    if (e.target && e.target.matches('[data-lc-search]')) { runSearch(e.target.value); return; }
    if (e.target && e.target.id === 'lcReplaySeek' && LC.replay) {
      LC.replay.idx = Math.max(0, Math.min(LC.replay.points.length - 1, +e.target.value || 0));
      drawReplayPoint();
    }
  });

  document.addEventListener('submit', async (e) => {
    if (parseRoute().page !== 'livemap') return;
    const f = e.target.closest('form[data-lc-form]'); if (!f) return;
    e.preventDefault();
    const fd = new FormData(f); const kind = f.dataset.lcForm;
    try {
      if (kind === 'zoneAdd') {
        const geojson = String(fd.get('geojson') || '').trim();
        const r = await lcApi('/admin/live/zones', 'POST', {
          name_ar: String(fd.get('name_ar') || '').trim(), city: String(fd.get('city') || ''),
          area: String(fd.get('area') || '').trim(), color: String(fd.get('color') || '#6D45C4'), geojson,
        });
        if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
        showToast(L('تم حفظ منطقة التغطية', 'Coverage zone saved'), 'ok');
        f.reset();
        await loadState(true);
      } else if (kind === 'liveSettings') {
        const r = await lcApi('/admin/live/settings', 'PUT', {
          stale_sec: +fd.get('stale_sec'), late_min: +fd.get('late_min'),
          retention_days: +fd.get('retention_days'), replay_hours: +fd.get('replay_hours'),
          auto_assign: fd.get('auto_assign') ? 1 : 0,
        });
        if (r.error) throw Object.assign(new Error(r.error), { code: r.error });
        showToast(L('تم حفظ الإعدادات', 'Settings saved'), 'ok');
        await loadState(true);
      }
    } catch (err) { showToast(errText(err), 'err'); }
  });

  document.addEventListener('keydown', (e) => {
    if (parseRoute().page !== 'livemap') return;
    if (e.key === 'Escape') {
      const box = document.getElementById('lcSearchRes'); if (box) { box.hidden = true; }
    }
  });

  function syncFilterInputs() {
    for (const k of ['city', 'area', 'category', 'status', 'dstatus']) {
      const el = document.querySelector('[data-lc-filter="' + k + '"]');
      if (el) el.value = LC.filters[k] || '';
    }
  }

  window.addEventListener('hashchange', () => {
    const r = parseRoute();
    if (r.page !== 'livemap') {
      destroyMap();
      clearReplay();
      LC.selected = null; LC.suggest = null; LC._fitted = false;
    }
  });

  document.addEventListener('fullscreenchange', () => { if (LC.map) setTimeout(() => { try { LC.map.resize(); } catch (e) {} }, 80); });

  window.pageLiveMap = pageLiveMap;
})();
