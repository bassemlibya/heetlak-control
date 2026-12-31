'use strict';
/* HEETLAK CONTROL — SendOS-style live operations.
 * Map-first dispatch center, courier availability/workload, auto + manual assignment,
 * real-time order lifecycle, exception management, driver performance, merchant ops, settlements.
 * Backend: /api/admin/dispatch/*, /api/admin/drivers/performance, /api/admin/settlements, /api/admin/merchants/ops.
 */
(function () {
  const api2 = (path, method, body) => api(path, { method: method || 'GET', body: body !== undefined ? JSON.stringify(body) : undefined });

  const OPS = {
    board: null, loading: false, last: 0, fetchErr: '',
    map: null, markers: [], layers: { drivers: true, stores: true, orders: true }, fitted: false,
    selected: null, candidates: null, candLoading: false,
    perf: null, perfDays: 7, settle: null, settleDays: 7, merch: null, merchDays: 7,
    filter: 'all',
  };

  const ST = {
    pending: ['warn', ['جديد', 'New']], confirmed: ['info', ['تم القبول', 'Confirmed']], preparing: ['warn', ['قيد التجهيز', 'Preparing']],
    out_for_delivery: ['info', ['في الطريق', 'Out for delivery']], delivered: ['ok', ['تم التسليم', 'Delivered']], cancelled: ['err', ['ملغى', 'Cancelled']],
  };
  const stPill = (s) => { const x = ST[s] || ['', [s || '—', s || '—']]; return `<span class="pill ${x[0]}">${esc(L(x[1][0], x[1][1]))}</span>`; };
  const AVAIL = {
    available: ['ok', ['متاح', 'Available']], busy: ['info', ['مشغول', 'Busy']], offline: ['', ['غير متصل', 'Offline']],
    assigned: ['info', ['مُسند', 'Assigned']], en_route_to_customer: ['info', ['في طريقه للعميل', 'En route to customer']],
  };
  const availPill = (a) => { const x = AVAIL[a] || ['', [a || '—', a || '—']]; return `<span class="pill ${x[0]}">${esc(L(x[1][0], x[1][1]))}</span>`; };
  const ageTxt = (m) => (m == null ? '—' : (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`));
  const DIST = (m) => (m == null ? '—' : (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`));
  const EXC = {
    late_order: ['err', ['طلب متأخر', 'Late order'], 'clock'],
    unassigned_order: ['warn', ['طلب بلا مندوب', 'Unassigned order'], 'bike'],
    stale_driver: ['warn', ['انقطاع تتبع المندوب', 'Courier tracking lost'], 'pin'],
    payment_review: ['warn', ['تحويل بانتظار الاعتماد', 'Transfer awaiting review'], 'card'],
    refund_pending: ['info', ['استرداد معلّق', 'Refund pending'], 'card'],
  };
  const NEXT_ACTION = {
    pending: [['accept', 'قبول', 'Accept', 'ok'], ['reject', 'رفض', 'Reject', 'danger']],
    confirmed: [['prepare', 'بدء التجهيز', 'Prepare', 'primary'], ['cancel', 'إلغاء', 'Cancel', 'danger']],
    preparing: [['out', 'في الطريق', 'Out for delivery', 'primary'], ['cancel', 'إلغاء', 'Cancel', 'danger']],
    out_for_delivery: [['deliver', 'تأكيد التسليم', 'Deliver', 'ok']],
  };

  function boardSig(b) {
    if (!b) return '';
    const ov = b.overview || {};
    return JSON.stringify([
      (b.orders || []).map((o) => [o.id, o.status, o.driver_id, !!o.late, o.driver_online]),
      (b.drivers || []).map((d) => [d.id, d.online, d.workload, d.availability, d.delivered_today]),
      (b.exceptions || []).map((x) => [x.kind, x.order_id, x.driver_id]),
      [ov.active_orders, ov.unassigned, ov.late_orders, ov.drivers_online, ov.drivers_available, ov.orders_today, ov.gmv_today, ov.delivered_today],
    ]);
  }
  async function loadBoard(silent) {
    if (OPS.loading) return;
    OPS.loading = true;
    try {
      OPS.board = await api2('/admin/dispatch/board', 'GET');
      OPS.last = Date.now(); OPS.fetchErr = '';
    } catch (e) { OPS.fetchErr = errText(e); if (!silent) showToast(OPS.fetchErr, 'err'); }
    OPS.loading = false;
    if (S.boot === 'app' && parseRoute().page === 'dispatch') {
      const sig = boardSig(OPS.board);
      const lu = document.getElementById('opsLastUpd');
      if (OPS.sig !== sig || !document.getElementById('opsMap')) {
        OPS.sig = sig; render();
      } else if (lu) lu.textContent = L('آخر تحديث', 'Updated') + ': ' + fmtT(OPS.last);
      ensureMap(); drawMap();
    }
  }
  async function loadPerf() { try { OPS.perf = await api2('/admin/drivers/performance?days=' + OPS.perfDays, 'GET'); } catch (e) { showToast(errText(e), 'err'); } if (parseRoute().page === 'performance') render(); }
  async function loadSettle() { try { OPS.settle = await api2('/admin/settlements?days=' + OPS.settleDays, 'GET'); } catch (e) { showToast(errText(e), 'err'); } if (parseRoute().page === 'settlements') render(); }
  async function loadMerch() { try { OPS.merch = await api2('/admin/merchants/ops?days=' + OPS.merchDays, 'GET'); } catch (e) { showToast(errText(e), 'err'); } if (parseRoute().page === 'merchants') render(); }

  /* ---------- map ---------- */
  function destroyMap() {
    if (OPS.map) { try { OPS.map.remove(); } catch (e) {} OPS.map = null; }
    OPS.markers = []; OPS.fitted = false; OPS.view = null;
  }
  function ensureMap() {
    if (!window.maplibregl) return null;
    const el = document.getElementById('opsMap');
    if (!el) return null;
    if (OPS.map && OPS.map.getContainer() !== el) {
      // The shell re-rendered: keep the user's view and rebuild the map in the new container.
      try { OPS.view = { center: OPS.map.getCenter(), zoom: OPS.map.getZoom() }; } catch (e) {}
      const wasFitted = OPS.fitted;
      destroyMap(); OPS.fitted = wasFitted;
    }
    if (OPS.map) return OPS.map;
    const v = OPS.view || { center: [13.2, 32.9], zoom: 6 };
    const map = new maplibregl.Map({
      container: el,
      style: { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, attribution: '© OpenStreetMap contributors' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] },
      center: v.center, zoom: v.zoom,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.on('load', () => drawMap());
    OPS.map = map;
    return map;
  }
  function markerEl(color, label, square) {
    const wrap = document.createElement('div');
    wrap.className = 'ops-mk';
    const dot = document.createElement('span');
    dot.style.background = color;
    if (square) dot.style.borderRadius = '3px';
    wrap.appendChild(dot);
    if (label) { const t = document.createElement('span'); t.className = 'ops-mk-lbl'; t.textContent = label; wrap.appendChild(t); }
    return wrap;
  }
  function clearMarkers() {
    for (const mk of OPS.markers) { try { mk.remove(); } catch (e) {} }
    OPS.markers = [];
    const map = OPS.map;
    if (map) {
      for (const o of ((OPS.board && OPS.board.orders) || [])) {
        const rid = 'ops_route_' + o.id;
        try { if (map.getLayer(rid)) map.removeLayer(rid); if (map.getSource(rid)) map.removeSource(rid); } catch (e) {}
      }
    }
  }
  function drawMap() {
    if (parseRoute().page === 'dispatch' && OPS.board) ensureMap();
    const map = OPS.map; const b = OPS.board;
    if (!map || !map.loaded() || !b) return;
    clearMarkers();
    const bounds = new maplibregl.LngLatBounds(); let has = false;
    const ext = (lng, lat) => { bounds.extend([lng, lat]); has = true; };
    if (OPS.layers.drivers) {
      for (const d of (b.drivers || [])) {
        if (d.lat == null || d.lng == null) continue;
        const color = !d.online ? '#9ca3af' : (d.workload === 0 ? '#16a34a' : '#2563eb');
        const popup = new maplibregl.Popup({ offset: 14 }).setHTML(`<div style="font-size:12px;direction:${S.lang === 'ar' ? 'rtl' : 'ltr'}"><b>${esc(d.name)}</b><br>${esc(d.phone || '')}<br>${esc(L((AVAIL[d.availability] || ['', [d.availability, d.availability]])[1][0], (AVAIL[d.availability] || ['', [d.availability, d.availability]])[1][1]))} · ${L('مهام', 'load')}: ${d.workload}<br>${d.last_update ? fmtDT(d.last_update) : ''}</div>`);
        const mk = new maplibregl.Marker({ element: markerEl(color, d.name) }).setLngLat([d.lng, d.lat]).setPopup(popup).addTo(map);
        OPS.markers.push(mk); ext(d.lng, d.lat);
      }
    }
    if (OPS.layers.stores && b.orders) {
      const seen = new Set();
      for (const o of b.orders) {
        if (o.store_lat == null || o.store_lng == null || seen.has(o.store_id)) continue;
        seen.add(o.store_id);
        const popup = new maplibregl.Popup({ offset: 12 }).setHTML(`<div style="font-size:12px"><b>${esc(o.store_name)}</b></div>`);
        OPS.markers.push(new maplibregl.Marker({ element: markerEl('#f97316', '', true) }).setLngLat([o.store_lng, o.store_lat]).setPopup(popup).addTo(map));
        ext(o.store_lng, o.store_lat);
      }
    }
    if (OPS.layers.orders) {
      for (const o of (b.orders || [])) {
        if (o.store_lat == null || o.store_lng == null) continue;
        const sel = OPS.selected === o.id;
        const color = sel ? '#7c3aed' : (o.late ? '#dc2626' : (o.driver_id ? '#0ea5e9' : '#f59e0b'));
        const el = markerEl(color, '#' + o.id, true);
        if (sel) el.classList.add('sel');
        el.addEventListener('click', () => { OPS.selected = o.id; OPS.candidates = null; loadCandidates(o.id); render(); });
        const popup = new maplibregl.Popup({ offset: 14 }).setHTML(`<div style="font-size:12px"><b>#${esc(o.id)}</b><br>${esc(o.store_name)}<br>${esc(L('العمر', 'Age') + ': ' + ageTxt(o.age_min))}${o.driver_name ? '<br>' + esc(o.driver_name) : ''}</div>`);
        const mk = new maplibregl.Marker({ element: el }).setLngLat([o.store_lng, o.store_lat]).setPopup(popup).addTo(map);
        OPS.markers.push(mk); ext(o.store_lng, o.store_lat);
        if (o.customer_lat != null && o.customer_lng != null) {
          ext(o.customer_lng, o.customer_lat);
          if (sel) {
            const srcId = 'ops_route_' + o.id;
            try {
              map.addSource(srcId, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[o.store_lng, o.store_lat], [o.customer_lng, o.customer_lat]] } } });
              map.addLayer({ id: srcId, type: 'line', source: srcId, paint: { 'line-color': '#7c3aed', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
            } catch (e) {}
          }
          const dsel = markerEl('#111827', '', false);
          dsel.style.width = '10px'; dsel.style.height = '10px';
          const dmk = new maplibregl.Marker({ element: dsel.firstChild }).setLngLat([o.customer_lng, o.customer_lat]).addTo(map);
          OPS.markers.push(dmk);
        }
      }
    }
    if (has && !OPS.fitted) { try { map.fitBounds(bounds, { padding: 40, maxZoom: 12 }); OPS.fitted = true; } catch (e) {} }
  }
  function fitAll() {
    const map = OPS.map, b = OPS.board; if (!map || !b) return;
    const bounds = new maplibregl.LngLatBounds(); let has = false;
    for (const d of (b.drivers || [])) if (d.lat != null) { bounds.extend([d.lng, d.lat]); has = true; }
    for (const o of (b.orders || [])) { if (o.store_lat != null) { bounds.extend([o.store_lng, o.store_lat]); has = true; } if (o.customer_lat != null) { bounds.extend([o.customer_lng, o.customer_lat]); has = true; } }
    if (has) map.fitBounds(bounds, { padding: 40, maxZoom: 12 });
  }
  function focusPoint(lng, lat) { if (OPS.map && lng != null && lat != null) OPS.map.easeTo({ center: [lng, lat], zoom: 13 }); }

  async function loadCandidates(id) {
    OPS.candLoading = true;
    try { OPS.candidates = await api2('/admin/dispatch/candidates?order_id=' + encodeURIComponent(id), 'GET'); }
    catch (e) { OPS.candidates = { error: e.code || 'error' }; }
    OPS.candLoading = false;
    if (parseRoute().page === 'dispatch') { render(); ensureMap(); drawMap(); }
  }

  /* ---------- dispatch center page ---------- */
  function kpi(iconName, cls, value, label, sub) {
    return `<div class="kpi ops-kpi"><span class="kpi-ic ${cls || ''}">${icon(iconName, 20)}</span><div class="kpi-body"><div class="kpi-val num" dir="ltr">${value}</div><div class="kpi-lbl">${esc(label)}</div><div class="kpi-sub">${sub || ''}</div></div></div>`;
  }

  function orderCard(o) {
    const acts = NEXT_ACTION[o.status] || [];
    const sel = OPS.selected === o.id;
    return `<div class="card flat ops-ord ${sel ? 'sel' : ''}" style="background:var(--surface-2);padding:10px;border-radius:12px;border:1px solid ${sel ? 'var(--pri)' : 'var(--line)'}">
      <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
        <b class="num" dir="ltr">#${esc(o.id)}</b>
        ${stPill(o.status)}
        ${o.late ? `<span class="pill err">${L('متأخر', 'Late')} · ${ageTxt(o.age_min)}</span>` : `<span class="muted" style="font-size:12px">${ageTxt(o.age_min)}</span>`}
        <span class="spacer" style="flex:1"></span>
        <b class="num" dir="ltr" style="font-size:13px">${money(o.total)}</b>
      </div>
      <div class="muted" style="font-size:12px;margin:4px 0">${esc(o.store_name || '')}${o.address ? ' · ' + esc(o.address) : ''}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
        ${o.driver_id ? `<span class="pill info">${esc(o.driver_name || L('مندوب', 'Courier'))}${o.driver_online === false ? ' · ' + L('غير متصل', 'offline') : ''}</span>` : `<span class="pill warn">${L('بلا مندوب', 'Unassigned')}</span>`}
        <button class="btn sm outline" data-ops="select" data-id="${esc(o.id)}">${icon('pin', 14)} ${L('عرض', 'Show')}</button>
        ${['confirmed', 'preparing', 'out_for_delivery'].includes(o.status) ? `<button class="btn sm primary" data-ops="auto" data-id="${esc(o.id)}">${icon('bike', 14)} ${L('إسناد تلقائي', 'Auto assign')}</button>` : ''}
        ${acts.map((a) => `<button class="btn sm ${a[3] === 'danger' ? 'danger' : (a[3] === 'ok' ? 'ok' : 'outline')}" data-ops="status" data-id="${esc(o.id)}" data-arg="${a[0]}">${esc(L(a[1], a[2]))}</button>`).join('')}
      </div>
    </div>`;
  }

  function selectedPanel() {
    const b = OPS.board; if (!b || !OPS.selected) return '';
    const o = (b.orders || []).find((x) => x.id === OPS.selected);
    if (!o) return '';
    const cands = OPS.candidates && OPS.candidates.order_id === o.id ? OPS.candidates.candidates : null;
    const canAssign = ['confirmed', 'preparing', 'out_for_delivery'].includes(o.status);
    return `<div class="card" style="margin-top:12px">
      <div class="card-head"><h3>${L('الطلب المحدد', 'Selected order')} <span class="num" dir="ltr">#${esc(o.id)}</span></h3><span class="spacer"></span><a class="btn sm ghost" href="#/orders/${esc(o.id)}">${L('التفاصيل الكاملة', 'Full details')} ${icon('chev', 14, 'flip-ltr')}</a></div>
      <div class="grid g4" style="gap:8px">
        <div><span class="muted" style="font-size:11px">${L('المتجر', 'Store')}</span><div><b>${esc(o.store_name)}</b></div></div>
        <div><span class="muted" style="font-size:11px">${L('العنوان', 'Address')}</span><div style="font-size:13px">${esc(o.address || '—')}</div></div>
        <div><span class="muted" style="font-size:11px">${L('العمر / الحالة', 'Age / Status')}</span><div>${ageTxt(o.age_min)} · ${stPill(o.status)}</div></div>
        <div><span class="muted" style="font-size:11px">${L('الدفع', 'Payment')}</span><div style="font-size:13px">${esc(o.payment_method)} · ${esc(o.payment_status)}</div></div>
      </div>
      ${canAssign ? `<div style="margin-top:12px">
        <div class="row wrap" style="gap:8px;margin-bottom:8px">
          <button class="btn sm primary" data-ops="auto" data-id="${esc(o.id)}">${icon('bike', 15)} ${L('إسناد أفضل مندوب', 'Assign best courier')}</button>
          ${cands ? '' : `<button class="btn sm outline" data-ops="select" data-id="${esc(o.id)}">${OPS.candLoading ? L('جارٍ التحقق…', 'Checking…') : L('ترتيب المرشحين', 'Rank couriers')}</button>`}
        </div>
        ${cands ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المندوب', 'Courier')}</th><th>${L('المسافة للمتجر', 'Distance to store')}</th><th>${L('المهام النشطة', 'Active load')}</th><th>${L('الحالة', 'Availability')}</th><th></th></tr></thead><tbody>${cands.map((c) => `<tr>
          <td><b>${esc(c.name)}</b><span class="sub num" dir="ltr">${esc(c.phone || '')}</span></td>
          <td class="num" dir="ltr">${DIST(c.distance_m)}</td>
          <td class="num">${c.workload}</td>
          <td>${availPill(c.availability)}</td>
          <td>${c.current ? `<span class="pill ok">${L('مُسند', 'Assigned')}</span>` : `<button class="btn sm outline" data-ops="assign" data-id="${esc(o.id)}" data-arg="${esc(c.id)}">${L('إسناد', 'Assign')}</button>`}</td>
        </tr>`).join('') || `<tr><td colspan="5"><div class="empty">${L('لا مناديب متاحون', 'No couriers available')}</div></td></tr>`}</tbody></table></div>` : ''}
      </div>` : ''}
    </div>`;
  }

  function pageDispatch() {
    if (!OPS.board) {
      if (!OPS.loading) loadBoard();
      return `<div class="card"><div class="empty"><span class="spinner"></span><span>${L('جارٍ تحميل مركز الإرسال…', 'Loading dispatch center…')}</span></div></div>`;
    }
    const b = OPS.board, ov = b.overview || {};
    const exc = b.exceptions || [];
    const orders = (b.orders || []).slice().sort((x, y) => {
      const wx = (x.late ? 0 : 1) * 10 + (x.driver_id ? 1 : 0), wy = (y.late ? 0 : 1) * 10 + (y.driver_id ? 1 : 0);
      return (wx - wy) || (y.age_min - x.age_min);
    });
    const drivers = (b.drivers || []).slice().sort((x, y) => (Number(y.online) - Number(x.online)) || (y.workload - x.workload));
    const maxLoad = Math.max(1, ...drivers.map((d) => d.workload));
    return `<div class="page-head"><div class="grow"><h2>${L('مركز الإرسال', 'Dispatch center')} <span class="ops-live"><span class="ops-live-dot"></span>${L('مباشر', 'Live')}</span></h2><p>${L('خريطة أولاً: الطلبات، المناديب، الإسناد التلقائي واليدوي، والاستثناءات — تحديث كل 5 ثوانٍ.', 'Map first: orders, couriers, automatic and manual assignment, and exceptions — updates every 5 seconds.')}</p></div>
      <div class="row wrap" style="gap:8px">
        <span class="muted" style="font-size:12px" id="opsLastUpd">${OPS.last ? L('آخر تحديث', 'Updated') + ': ' + fmtT(OPS.last) : ''}</span>
        <button class="btn sm outline" data-ops="refresh">${icon('refresh', 15)} ${L('تحديث', 'Refresh')}</button>
        <button class="btn sm outline" data-ops="fit">${icon('pin', 15)} ${L('عرض الكل', 'Fit all')}</button>
      </div>
    </div>
    <div class="grid g5 ops-kpis">
      ${kpi('receipt', '', String(ov.active_orders || 0), L('طلبات نشطة', 'Active orders'), L('اليوم', 'Today') + ': <b>' + (ov.orders_today || 0) + '</b> · ' + L('مبيعات', 'GMV') + ' <b>' + money(ov.gmv_today || 0) + '</b>')}
      ${kpi('bike', (ov.unassigned ? 'warn' : ''), String(ov.unassigned || 0), L('بانتظار مندوب', 'Awaiting courier'), '')}
      ${kpi('users', 'ok', `${ov.drivers_available || 0}/${ov.drivers_total || 0}`, L('مندوبون متاحون', 'Couriers available'), L('متصل', 'Online') + ': <b>' + (ov.drivers_online || 0) + '</b> · ' + L('مشغول', 'Busy') + ': <b>' + (ov.drivers_busy || 0) + '</b>')}
      ${kpi('clock', (ov.late_orders ? 'err' : ''), String(ov.late_orders || 0), L('طلبات متأخرة', 'Late orders'), L('متوسط التسليم', 'Avg delivery') + ': <b>' + (ov.avg_delivery_min_7d != null ? ov.avg_delivery_min_7d + ' ' + L('د', 'min') : '—') + '</b>')}
      ${kpi('alert', (exc.length ? 'warn' : ''), String(exc.length), L('استثناءات مفتوحة', 'Open exceptions'), L('تسليمات اليوم', 'Delivered today') + ': <b>' + (ov.delivered_today || 0) + '</b>')}
    </div>
    ${exc.length ? `<div class="ops-exc">${exc.slice(0, 8).map((x) => { const e = EXC[x.kind] || ['warn', [x.kind, x.kind], 'alert']; return `<button class="ops-exc-item ${e[0]}" data-ops="select" data-id="${esc(x.order_id || '')}">${icon(e[2], 15)}<span><b>${esc(L(e[1][0], e[1][1]))}</b>${x.order_id ? ` <span class="num" dir="ltr">#${esc(x.order_id)}</span>` : ''}${x.driver_name ? ' · ' + esc(x.driver_name) : ''}${x.store_name ? ' · ' + esc(x.store_name) : ''} · <span class="num">${ageTxt(x.age_min)}</span></span></button>`; }).join('')}${exc.length > 8 ? `<span class="muted" style="font-size:12px;padding:6px">+${exc.length - 8} ${L('أخرى', 'more')}</span>` : ''}</div>` : ''}
    <div class="ops-grid">
      <div>
        <div class="card" style="padding:0;overflow:hidden;position:relative">
          <div id="opsMap" style="height:52vh;min-height:380px;width:100%"></div>
          <div class="ops-layers">
            <button class="chip ${OPS.layers.drivers ? 'on' : ''}" data-ops="layer" data-arg="drivers">${L('المناديب', 'Couriers')}</button>
            <button class="chip ${OPS.layers.stores ? 'on' : ''}" data-ops="layer" data-arg="stores">${L('المتاجر', 'Stores')}</button>
            <button class="chip ${OPS.layers.orders ? 'on' : ''}" data-ops="layer" data-arg="orders">${L('الطلبات', 'Orders')}</button>
          </div>
        </div>
        ${selectedPanel()}
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>${L('طابور الإرسال', 'Dispatch queue')}</h3><span class="pill ${ov.unassigned ? 'warn' : 'ok'} num">${orders.length}</span></div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:46vh;overflow:auto">
            ${orders.map(orderCard).join('') || `<div class="empty">${icon('check', 30)}<span>${L('لا طلبات نشطة الآن', 'No active orders now')}</span></div>`}
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>${L('طاقة المناديب', 'Courier capacity')}</h3><span class="muted" style="font-size:12px">${L('متصل', 'Online')}: ${ov.drivers_online || 0}/${ov.drivers_total || 0}</span></div>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:34vh;overflow:auto">
            ${drivers.map((d) => `<div class="ops-drv" data-ops="focus-driver" data-id="${esc(d.id)}">
              <span class="ops-drv-dot" style="background:${!d.online ? '#9ca3af' : (d.workload === 0 ? '#16a34a' : '#2563eb')}"></span>
              <div style="flex:1;min-width:0"><b style="font-size:13px">${esc(d.name)}</b><span class="muted num" style="font-size:11px" dir="ltr"> ${esc(d.phone || '')}</span>
                <div class="ops-load"><span style="width:${Math.round((d.workload / maxLoad) * 100)}%"></span></div>
              </div>
              <div style="text-align:end"><span class="pill ${d.availability === 'available' ? 'ok' : (d.availability === 'offline' ? '' : 'info')}">${esc(L((AVAIL[d.availability] || ['', [d.availability, '']])[1][0], (AVAIL[d.availability] || ['', ['', d.availability]])[1][1]))}</span><div class="muted" style="font-size:11px">${L('مهام', 'load')}: <b class="num">${d.workload}</b> · ${L('اليوم', 'today')}: <b class="num">${d.delivered_today}</b></div></div>
            </div>`).join('') || `<div class="empty">${L('لا مناديب. امنح دور DRIVER لمستخدم.', 'No couriers. Grant the DRIVER role to a user.')}</div>`}
          </div>
        </div>
      </div>
    </div>`;
  }

  /* ---------- driver performance ---------- */
  function daysChips(cur, key) {
    return `<div class="chips">${[1, 7, 14, 30].map((d) => `<button class="chip ${cur === d ? 'on' : ''}" data-ops="${key}" data-arg="${d}">${d === 1 ? L('اليوم', 'Today') : `${d} ${L('يوم', 'days')}`}</button>`).join('')}</div>`;
  }
  function pagePerformance() {
    if (!OPS.perf) { if (!OPS.perfLoading) { OPS.perfLoading = true; loadPerf().then(() => { OPS.perfLoading = false; }); } return `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`; }
    const p = OPS.perf, t = p.totals || {};
    return `<div class="page-head"><div class="grow"><h2>${L('أداء المناديب', 'Courier performance')}</h2><p>${L('الإنتاجية، الالتزام بالوقت، الحمل الحالي، والمستحقات حسب الفترة.', 'Productivity, on-time rate, current load and earnings by period.')}</p></div>${daysChips(OPS.perfDays, 'perf-days')}</div>
    <div class="grid g4">
      ${kpi('bike', 'ok', `${t.online || 0}/${t.drivers || 0}`, L('متصل / الإجمالي', 'Online / total'), '')}
      ${kpi('check', '', String(t.delivered || 0), L('تسليمات الفترة', 'Deliveries in period'), '')}
      ${kpi('receipt', 'info', String(t.active || 0), L('مهام نشطة', 'Active assignments'), '')}
      ${kpi('card', 'warn', money(t.payout || 0), L('مستحقات المناديب', 'Courier payouts'), L('من الطلبات المسلّمة', 'From delivered orders'))}
    </div>
    <div class="card"><div class="card-head"><h3>${L('جدول الأداء', 'Performance table')}</h3><span class="muted" style="font-size:12px">${L('نسبة الالتزام = التسليم خلال الوقت المحدد', 'On-time = delivered within the configured limit')}</span></div>
    <div class="table-wrap"><table class="tbl"><thead><tr>
      <th>${L('المندوب', 'Courier')}</th><th>${L('التوفر', 'Availability')}</th><th>${L('الحمل', 'Load')}</th><th>${L('تسليمات', 'Delivered')}</th><th>${L('الالتزام بالوقت', 'On time')}</th><th>${L('متوسط الوقت', 'Avg time')}</th><th>${L('الإلغاء', 'Cancel %')}</th><th>${L('المستحقات', 'Payout')}</th><th>${L('نقد محصّل', 'COD collected')}</th>
    </tr></thead><tbody>${(p.drivers || []).map((d) => `<tr>
      <td><b>${esc(d.name)}</b><span class="sub num" dir="ltr">${esc(d.phone || '')}</span></td>
      <td>${availPill(d.availability)}${d.online ? '' : ` <span class="muted" style="font-size:11px">${d.last_update ? fmtDT(d.last_update) : ''}</span>`}</td>
      <td class="num">${d.workload}</td>
      <td class="num">${d.delivered}</td>
      <td class="num">${d.on_time_pct == null ? '—' : d.on_time_pct + '%'}</td>
      <td class="num">${d.avg_minutes == null ? '—' : d.avg_minutes + ' ' + L('د', 'min')}</td>
      <td class="num">${d.cancel_pct}%</td>
      <td class="num strong" dir="ltr">${money(d.payout)}</td>
      <td class="num" dir="ltr">${money(d.cod_collected)}</td>
    </tr>`).join('') || `<tr><td colspan="9"><div class="empty">${L('لا مناديب بعد', 'No couriers yet')}</div></td></tr>`}</tbody></table></div></div>`;
  }

  /* ---------- settlements ---------- */
  function pageSettlements() {
    if (!OPS.settle) { if (!OPS.settleLoading) { OPS.settleLoading = true; loadSettle().then(() => { OPS.settleLoading = false; }); } return `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`; }
    const s = OPS.settle, t = s.totals || {};
    return `<div class="page-head"><div class="grow"><h2>${L('التسويات المالية', 'Financial settlements')}</h2><p>${L('مستحقات المتاجر والمناديب وصافي المنصة من الطلبات المسلّمة في الفترة المحددة.', 'Merchant and courier payouts and platform net from delivered orders in the selected period.')}</p></div>${daysChips(OPS.settleDays, 'settle-days')}</div>
    <div class="grid g4">
      ${kpi('receipt', '', money(t.gmv || 0), L('إجمالي المبيعات', 'Gross merchandise value'), `${t.delivered || 0} ${L('طلب مسلّم', 'delivered')} · ${t.cancelled || 0} ${L('ملغى', 'cancelled')}`)}
      ${kpi('card', 'ok', money(t.platform_net || 0), L('صافي المنصة', 'Platform net'), L('عمولات', 'Commission') + ' ' + money(t.commission || 0) + ' · ' + L('خدمة', 'Service') + ' ' + money(t.service_fees || 0))}
      ${kpi('store', 'info', money(t.merchant_payout || 0), L('مستحقات المتاجر', 'Merchant payouts'), L('قبل خصم عمولة المنصة', 'Items value minus commission'))}
      ${kpi('bike', 'warn', money(t.courier_payout || 0), L('مستحقات المناديب', 'Courier payouts'), L('نقد محصّل', 'COD collected') + ': <b>' + money(t.cod_collected || 0) + '</b>')}
    </div>
    <div class="grid g3" style="margin-top:12px">
      ${kpi('alert', (t.pending_review_count ? 'warn' : ''), `${t.pending_review_count || 0}`, L('دفعات بانتظار الاعتماد', 'Payments awaiting review'), money(t.pending_review || 0))}
      ${kpi('refresh', (t.refunded ? 'warn' : ''), money(t.refunded || 0), L('مبالغ مستردة/قيد الاسترداد', 'Refunded / refund pending'), '')}
      ${kpi('check', '', money(t.prepaid_collected || 0), L('مدفوعات مسبقة', 'Prepaid collected'), '')}
    </div>
    <div class="grid g2" style="margin-top:12px">
      <div class="card"><div class="card-head"><h3>${L('مستحقات المتاجر', 'Merchant payouts')}</h3></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المتجر', 'Store')}</th><th>${L('طلبات', 'Orders')}</th><th>${L('قيمة الأصناف', 'Items')}</th><th>${L('عمولة المنصة', 'Commission')}</th><th>${L('صافي المستحق', 'Net payout')}</th></tr></thead><tbody>
        ${(s.merchants || []).map((m) => `<tr><td><b>${esc(m.store_name)}</b></td><td class="num">${m.orders}</td><td class="num" dir="ltr">${money(m.gross)}</td><td class="num" dir="ltr">${money(m.commission)}</td><td class="num strong" dir="ltr">${money(m.net_payout)}</td></tr>`).join('') || `<tr><td colspan="5"><div class="empty">${L('لا طلبات مسلّمة في الفترة', 'No delivered orders in this period')}</div></td></tr>`}
        </tbody></table></div></div>
      <div class="card"><div class="card-head"><h3>${L('مستحقات المناديب', 'Courier payouts')}</h3></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المندوب', 'Courier')}</th><th>${L('تسليمات', 'Deliveries')}</th><th>${L('رسوم التوصيل', 'Delivery fees')}</th><th>${L('الحصة', 'Share')}</th><th>${L('نقد محصّل', 'COD')}</th><th>${L('الصافي', 'Net')}</th></tr></thead><tbody>
        ${(s.couriers || []).map((c) => `<tr><td><b>${esc(c.driver_name)}</b></td><td class="num">${c.deliveries}</td><td class="num" dir="ltr">${money(c.delivery_fees)}</td><td class="num" dir="ltr">${money(c.payout)}</td><td class="num" dir="ltr">${money(c.cod_collected)}</td><td class="num strong" dir="ltr">${money(c.net_payout)}</td></tr>`).join('') || `<tr><td colspan="6"><div class="empty">${L('لا تسليمات في الفترة', 'No deliveries in this period')}</div></td></tr>`}
        </tbody></table></div>
        <p class="muted" style="font-size:12px;margin-top:8px">${L('الصافي = حصة المندوب ناقص النقد المحصّل لصالح المتجر/المنصة.', 'Net = courier share minus cash collected on behalf of stores/platform.')}</p>
      </div>
    </div>`;
  }

  /* ---------- merchant operations ---------- */
  function pageMerchants() {
    if (!OPS.merch) { if (!OPS.merchLoading) { OPS.merchLoading = true; loadMerch().then(() => { OPS.merchLoading = false; }); } return `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`; }
    const m = OPS.merch, t = m.totals || {};
    const bt = { rest: ['مطعم', 'Restaurant'], groc: ['سوق', 'Grocery'], phar: ['صيدلية', 'Pharmacy'], ret: ['متجر', 'Store'], hb: ['عمل منزلي', 'Home business'] };
    return `<div class="page-head"><div class="grow"><h2>${L('عمليات المتاجر', 'Merchant operations')}</h2><p>${L('حالة المتاجر، سرعة القبول والتجهيز، الطلبات النشطة، والإلغاءات.', 'Store status, acceptance and preparation speed, active orders and cancellations.')}</p></div>${daysChips(OPS.merchDays, 'merch-days')}</div>
    <div class="grid g5">
      ${kpi('store', '', String(t.stores || 0), L('المتاجر', 'Stores'), L('مفتوح الآن', 'Open now') + ': <b>' + (t.open_now || 0) + '</b>')}
      ${kpi('alert', (t.missing_coords ? 'warn' : ''), String(t.missing_coords || 0), L('بلا إحداثيات', 'Missing coordinates'), L('تحتاج تحديد الموقع على الخريطة', 'Need map location'))}
      ${kpi('receipt', 'info', String(t.active_orders || 0), L('طلبات نشطة', 'Active orders'), '')}
      ${kpi('card', 'ok', money(t.revenue || 0), L('مبيعات مسلّمة', 'Delivered revenue'), '')}
      ${kpi('check', '', String((m.stores || []).filter((x) => x.status !== 'active').length), L('موقوفة', 'Suspended'), '')}
    </div>
    <div class="card"><div class="card-head"><h3>${L('جدول المتاجر', 'Stores table')}</h3></div>
    <div class="table-wrap"><table class="tbl"><thead><tr>
      <th>${L('المتجر', 'Store')}</th><th>${L('النوع', 'Type')}</th><th>${L('المدينة', 'City')}</th><th>${L('الحالة', 'Status')}</th><th>${L('نشط', 'Active')}</th><th>${L('طلبات الفترة', 'Orders')}</th><th>${L('مسلّم', 'Delivered')}</th><th>${L('إلغاء', 'Cancel %')}</th><th>${L('مرفوض', 'Rejected')}</th><th>${L('المبيعات', 'Revenue')}</th><th>${L('متوسط القبول', 'Avg accept')}</th><th>${L('متوسط التجهيز', 'Avg prep')}</th>
    </tr></thead><tbody>${(m.stores || []).map((s) => `<tr>
      <td><b>${esc(L(s.name_ar, s.name_en))}</b>${s.has_coords ? '' : ` <span class="pill warn">${L('بلا موقع', 'No location')}</span>`}</td>
      <td>${esc(L((bt[s.type] || [s.type, s.type])[0], (bt[s.type] || [s.type, s.type])[1]))}</td>
      <td class="num">${esc(s.city)}</td>
      <td>${s.status !== 'active' ? `<span class="pill">${L('موقوف', 'Suspended')}</span>` : (s.is_open ? `<span class="pill ok">${L('مفتوح', 'Open')}</span>` : `<span class="pill err">${L('مغلق', 'Closed')}</span>`)}</td>
      <td class="num">${s.active}</td>
      <td class="num">${s.orders}</td>
      <td class="num">${s.delivered}</td>
      <td class="num">${s.cancel_pct}%</td>
      <td class="num">${s.rejected}</td>
      <td class="num" dir="ltr">${money(s.revenue)}</td>
      <td class="num">${s.avg_accept_min == null ? '—' : s.avg_accept_min + ' ' + L('د', 'min')}</td>
      <td class="num">${s.avg_prep_min == null ? '—' : s.avg_prep_min + ' ' + L('د', 'min')}</td>
    </tr>`).join('') || `<tr><td colspan="12"><div class="empty">${L('لا متاجر بعد', 'No stores yet')}</div></td></tr>`}</tbody></table></div></div>`;
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-ops]'); if (!el) return;
    const act = el.dataset.ops, id = el.dataset.id || '', arg = el.dataset.arg || '';
    e.preventDefault();
    if (act === 'refresh') { await loadBoard(); if (parseRoute().page === 'performance') await loadPerf(); if (parseRoute().page === 'settlements') await loadSettle(); if (parseRoute().page === 'merchants') await loadMerch(); return; }
    if (act === 'fit') { fitAll(); return; }
    if (act === 'layer') { OPS.layers[arg] = !OPS.layers[arg]; render(); drawMap(); return; }
    if (act === 'select') { OPS.selected = id; OPS.candidates = null; if (id) { loadCandidates(id); const o = OPS.board && (OPS.board.orders || []).find((x) => x.id === id); if (o && o.store_lat != null) focusPoint(o.store_lng, o.store_lat); } render(); return; }
    if (act === 'focus-driver') { const d = OPS.board && (OPS.board.drivers || []).find((x) => x.id === id); if (d && d.lat != null) focusPoint(d.lng, d.lat); return; }
    if (act === 'auto') {
      S.busy = true; setBusy(true);
      try {
        const r = await api2('/admin/orders/' + encodeURIComponent(id) + '/auto-assign', 'POST', {});
        showToast(L('أُسند الطلب إلى ', 'Assigned to ') + ((r.driver && r.driver.name) || '') + (r.reason && r.reason.distance_m != null ? ' · ' + DIST(r.reason.distance_m) : ''), 'ok');
        OPS.selected = id; await loadBoard(true);
      } catch (err) { showToast(errText(err), 'err'); }
      finally { S.busy = false; setBusy(false); }
      return;
    }
    if (act === 'assign') {
      S.busy = true; setBusy(true);
      try {
        await api2('/admin/orders/' + encodeURIComponent(id) + '/assign', 'POST', { driver_id: arg });
        showToast(L('تم إسناد المندوب', 'Courier assigned'), 'ok');
        await loadBoard(true);
      } catch (err) { showToast(errText(err), 'err'); }
      finally { S.busy = false; setBusy(false); }
      return;
    }
    if (act === 'status') {
      const body = { action: arg };
      if (arg === 'reject' || arg === 'cancel') {
        const reason = window.prompt(arg === 'reject' ? L('سبب رفض الطلب', 'Reason for rejecting the order') : L('سبب الإلغاء', 'Reason for cancelling'), '');
        if (reason === null) return;
        body.reason = reason || '';
      }
      S.busy = true; setBusy(true);
      try {
        await api2('/admin/orders/' + encodeURIComponent(id) + '/status', 'POST', body);
        showToast(L('تم تحديث حالة الطلب', 'Order status updated'), 'ok');
        await loadBoard(true);
      } catch (err) { showToast(errText(err), 'err'); }
      finally { S.busy = false; setBusy(false); }
      return;
    }
    if (act === 'perf-days') { OPS.perfDays = +arg; OPS.perf = null; render(); loadPerf(); return; }
    if (act === 'settle-days') { OPS.settleDays = +arg; OPS.settle = null; render(); loadSettle(); return; }
    if (act === 'merch-days') { OPS.merchDays = +arg; OPS.merch = null; render(); loadMerch(); return; }
  });

  /* ---------- lifecycle, polling, routing ---------- */
  window.addEventListener('hashchange', () => {
    const r = parseRoute();
    if (r.page === 'dispatch') {
      if (!OPS.board) loadBoard();
      else { OPS.sig = null; loadBoard(true); }
      setTimeout(() => { ensureMap(); drawMap(); }, 60);
    } else if (OPS.map) { destroyMap(); }
    if (r.page === 'performance' && !OPS.perf) loadPerf();
    if (r.page === 'settlements' && !OPS.settle) loadSettle();
    if (r.page === 'merchants' && !OPS.merch) loadMerch();
  });
  if (parseRoute().page === 'dispatch') { loadBoard(); setTimeout(() => { ensureMap(); drawMap(); }, 120); }

  setInterval(() => {
    if (S.boot !== 'app') return;
    if (parseRoute().page === 'dispatch') loadBoard(true);
  }, 5000);

  window.pageDispatch = pageDispatch;
  window.pagePerformance = pagePerformance;
  window.pageSettlements = pageSettlements;
  window.pageMerchants = pageMerchants;
})();
