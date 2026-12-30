'use strict';
/* HEETLAK CONTROL — live operations views (D1-backed orders, stores, products, drivers, settings) */
(function () {
  const api2 = (path, method, body) => api(path, { method: method || 'GET', body: body !== undefined ? JSON.stringify(body) : undefined });
  const LV = {
    orders: { list: null, total: 0, page: 1, limit: 20, status: '', q: '', loading: false, detail: null, detailId: '' },
    stores: null, products: null, drivers: null, notifs: null, settings: null, owners: [],
    map: { overview: null, drivers: null, businesses: null, orders: null, instance: null, markers: [], layers: { drivers: true, businesses: true, orders: true }, selected: null, loading: false, lastUpdate: 0 },
    dispatch: { exceptions: null, performance: null, settlement: null, loading: false, lastUpdate: 0, tab: 'map' },
  };
  const ST_LBL = {
    pending: ['warn', ['بانتظار القبول', 'Pending']], confirmed: ['info', ['تم القبول', 'Confirmed']], preparing: ['warn', ['قيد التجهيز', 'Preparing']],
    out_for_delivery: ['info', ['في الطريق', 'Out for delivery']], delivered: ['ok', ['تم التسليم', 'Delivered']], cancelled: ['err', ['ملغى', 'Cancelled']],
  };
  const stPill = (s) => { const x = ST_LBL[s] || ['', [s || '—', s || '—']]; return `<span class="pill ${x[0]}">${esc(L(x[1][0], x[1][1]))}</span>`; };
  const pstPill = (s) => {
    const M2 = { cod: ['', ['الدفع عند الاستلام', 'Cash on delivery']], pending: ['warn', ['بانتظار الدفع', 'Awaiting payment']], pending_review: ['warn', ['إيصال قيد المراجعة', 'Receipt under review']], paid: ['ok', ['مدفوع', 'Paid']], refund_pending: ['warn', ['استرداد قيد المعالجة', 'Refund pending']], refunded: ['', ['مسترد', 'Refunded']], failed: ['err', ['فشل', 'Failed']] };
    const x = M2[s] || ['', [s || '—', s || '—']]; return `<span class="pill ${x[0]}">${esc(L(x[1][0], x[1][1]))}</span>`;
  };
  const payLbl = (k) => ({ cash: L('نقداً', 'Cash'), bank: L('تحويل مصرفي', 'Bank transfer'), wal: L('المحفظة', 'Wallet') }[k] || k);

  function toast(text, kind) { showToast(text, kind); }

  /* ---------- loaders ---------- */
  async function loadOrders() {
    const o = LV.orders; if (o.loading) return; o.loading = true;
    try {
      const qs = new URLSearchParams({ page: String(o.page), limit: String(o.limit) });
      if (o.status) qs.set('status', o.status);
      if (o.q) qs.set('q', o.q);
      const r = await api2('/admin/orders?' + qs.toString(), 'GET');
      o.list = r.orders || []; o.total = r.total || 0;
    } catch (e) { o.list = o.list || []; toast(errText(e), 'err'); }
    o.loading = false;
    if (S.boot === 'app') render();
  }
  async function loadDetail(id) {
    const o = LV.orders; o.detailId = id; o.detail = null;
    try { o.detail = await api2('/admin/orders/' + encodeURIComponent(id), 'GET'); } catch (e) { toast(errText(e), 'err'); }
    if (S.boot === 'app' && S.route.page === 'orders') render();
  }
  async function loadStores() {
    try { const r = await api2('/admin/stores', 'GET'); LV.stores = r.stores || []; LV.owners = r.owners || []; } catch (e) { LV.stores = []; toast(errText(e), 'err'); }
    if (S.boot === 'app') render();
  }
  async function loadProducts() { try { const r = await api2('/admin/products', 'GET'); LV.products = r.products || []; } catch (e) { LV.products = []; } if (S.boot === 'app') render(); }
  async function loadDrivers() { try { const r = await api2('/admin/drivers', 'GET'); LV.drivers = r.drivers || []; } catch (e) { LV.drivers = []; } }
  async function loadNotifs() { try { const r = await api2('/admin/notifications', 'GET'); LV.notifs = r.notifications || []; } catch (e) { LV.notifs = []; } }
  async function loadSettings() { try { const r = await api2('/admin/settings', 'GET'); LV.settings = r.settings || {}; } catch (e) { LV.settings = {}; } }
  async function loadDevices() { try { LV.devices = await api2('/admin/devices', 'GET'); } catch (e) { LV.devices = { devices: [], total: 0, active: 0, configured: false, err: true }; } }

  function refreshAll() { loadOrders(); loadStores(); loadDrivers(); loadNotifs(); loadSettings(); }

  /* ---------- dashboard ---------- */
  function liveKpis() {
    const rows = (S.data && S.data.state && S.data.state.orders) || [];
    let gmv = 0, commission = 0, courier = 0, active = 0, delivered = 0, cancelled = 0;
    for (const o of rows) {
      if (o.status !== 'cancelled') gmv += o.total;
      commission += o.commission || 0; courier += o.courierShare || 0;
      if (['pending', 'confirmed', 'preparing', 'out_for_delivery'].includes(o.status)) active++;
      if (o.status === 'delivered') delivered++;
      if (o.status === 'cancelled') cancelled++;
    }
    return { rows, gmv, commission, courier, active, delivered, cancelled };
  }
  function pageDashboard() {
    if (!LV.orders.list) loadOrders();
    const k = liveKpis();
    const admin = S.admin || {};
    const hour = new Date().getHours();
    const greet = hour < 12 ? L('صباح الخير', 'Good morning') : L('مساء الخير', 'Good evening');
    const un = (LV.notifs || []).length;
    return `<div class="page-head"><div class="grow"><h2>${greet}، ${esc(admin.name || '')}</h2><p>${L('نظرة مباشرة على الطلبات الحقيقية من تطبيق العميل.', 'A live view of real orders from the customer app.')}</p></div><a class="btn outline" href="#/orders">${icon('receipt', 17)} ${L('كل الطلبات', 'All orders')}</a></div>
    <div class="grid g4">
      ${kpiCard('receipt', '', `${k.rows.length}`, L('إجمالي الطلبات', 'Total orders'), `${L('نشطة', 'Active')}: <b>${k.active}</b> · ${L('مسلّمة', 'Delivered')}: <b>${k.delivered}</b> · ${L('ملغاة', 'Cancelled')}: <b>${k.cancelled}</b>`)}
      ${kpiCard('card', 'ok', money(k.gmv), L('إجمالي المبيعات (GMV)', 'Gross merchandise value'), L('بدون الطلبات الملغاة', 'Excluding cancelled orders'))}
      ${kpiCard('store', 'info', money(k.commission), L('عمولات المنصة', 'Platform commission'), L('من الطلبات المسلّمة', 'From delivered orders'))}
      ${kpiCard('bike', 'warn', money(k.courier), L('مستحقات المناديب', 'Courier payouts'), `${L('إشعارات مرسلة', 'Notifications sent')}: <b>${un}</b>`)}
    </div>
    <div class="card">
      <div class="card-head"><h3>${L('أحدث الطلبات الحقيقية', 'Latest live orders')}</h3><span class="spacer"></span><a class="muted" style="font-size:12.5px" href="#/orders">${L('عرض الكل', 'View all')}</a></div>
      ${liveOrdersTable(k.rows.slice(0, 8))}
    </div>`;
  }

  function liveOrdersTable(rows) {
    if (!rows.length) return `<div class="empty">${icon('receipt', 34)}<span>${L('لا طلبات بعد. ستظهر الطلبات هنا فور إنشائها من تطبيق العميل.', 'No orders yet. Orders appear here as soon as a customer places one.')}</span></div>`;
    return `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>${L('الطلب', 'Order')}</th><th>${L('العميل', 'Customer')}</th><th>${L('المتجر', 'Store')}</th><th>${L('المندوب', 'Courier')}</th><th>${L('الإجمالي', 'Total')}</th><th>${L('الحالة', 'Status')}</th><th>${L('الدفع', 'Payment')}</th>
    </tr></thead><tbody>${rows.map((o) => `<tr class="clickable" data-live="openOrder" data-id="${esc(o.id)}" tabindex="0">
      <td><b class="num" dir="ltr">#${esc(o.id)}</b><span class="sub num">${fmtDT(o.created_at)}</span></td>
      <td>${esc(o.customer_name || o.customer || '—')}<span class="sub num" dir="ltr">${esc(o.customer_phone || '')}</span></td>
      <td>${esc(o.store_name || o.storeName || '—')}</td>
      <td>${o.driver_name ? esc(o.driver_name) : '<span class="muted">—</span>'}</td>
      <td class="num strong" dir="ltr">${money(o.total)}</td>
      <td>${stPill(o.status)}</td>
      <td>${pstPill(o.payment_status)}</td>
    </tr>`).join('')}</tbody></table></div>`;
  }

  function pageOrders(sub) {
    if (sub) return liveOrderDetail(sub);
    const o = LV.orders;
    if (!o.list) loadOrders();
    const pages = Math.max(1, Math.ceil((o.total || 0) / o.limit));
    const chip = (key, label) => `<button class="chip ${o.status === key ? 'on' : ''}" data-live="oFilter" data-arg="${key}">${esc(label)}</button>`;
    return `<div class="page-head"><div class="grow"><h2>${L('الطلبات', 'Orders')}</h2><p>${L('كل الطلبات الحقيقية مع الحالة والدفع والتفاصيل. تُحدَّث من خادم HEETLAK.', 'All real orders with status, payment and details, loaded from the HEETLAK server.')}</p></div></div>
    <div class="card">
      <div class="toolbar" style="margin-bottom:12px">
        <div class="chips">${chip('', L('الكل', 'All'))}${chip('pending', L('بانتظار القبول', 'Pending'))}${chip('confirmed', L('تم القبول', 'Confirmed'))}${chip('preparing', L('قيد التجهيز', 'Preparing'))}${chip('out_for_delivery', L('في الطريق', 'Out for delivery'))}${chip('delivered', L('تم التسليم', 'Delivered'))}${chip('cancelled', L('ملغى', 'Cancelled'))}</div>
        <div class="search">${icon('search', 17)}<input type="search" id="lvOrdQ" placeholder="${esc(L('ابحث برقم الطلب، العميل، المتجر…', 'Search order, customer, store…'))}" value="${esc(o.q || '')}" data-live-ordq aria-label="${esc(L('بحث', 'Search'))}"></div>
      </div>
      ${o.list ? liveOrdersTable(o.list) : `<div class="empty"><span class="spinner"></span></div>`}
      <div class="row wrap" style="justify-content:space-between;margin-top:10px;gap:8px">
        <span class="muted num" style="font-size:12px">${L('عرض', 'Showing')} ${o.total ? (o.page - 1) * o.limit + 1 : 0}–${Math.min(o.total || 0, o.page * o.limit)} ${L('من', 'of')} ${o.total || 0}</span>
        <div class="row"><button class="btn sm outline" data-live="oPage" data-arg="-1" ${o.page <= 1 ? 'disabled' : ''}>${L('السابق', 'Previous')}</button><button class="btn sm outline" data-live="oPage" data-arg="1" ${o.page >= pages ? 'disabled' : ''}>${L('التالي', 'Next')}</button></div>
      </div>
    </div>`;
  }

  function liveOrderDetail(id) {
    const o = LV.orders;
    const back = `<div>${backLink('#/orders', L('كل الطلبات', 'All orders'))}</div>`;
    if (!o.detail || o.detailId !== id || (o.detail.order && o.detail.order.id !== id)) {
      if (o.detailId !== id) loadDetail(id);
      return `${back}<div class="card"><div class="empty"><span class="spinner"></span><span>${L('جارٍ تحميل الطلب…', 'Loading order…')}</span></div></div>`;
    }
    const d = o.detail;
    if (!d.order) return `${back}${notFoundView(L('الطلب غير موجود', 'Order not found'))}`;
    const ord = d.order, items = d.items || [], evs = d.events || [];
    const s = ord.status;
    const drv = LV.drivers || [];
    const btn = (action, label, cls) => `<button class="btn sm ${cls || 'primary'}" data-live="oAction" data-id="${esc(id)}" data-arg="${action}">${esc(label)}</button>`;
    let actions = '';
    if (s === 'pending') actions = btn('accept', L('قبول الطلب', 'Accept order'), 'ok') + btn('reject', L('رفض الطلب', 'Reject order'), 'danger');
    else if (s === 'confirmed') actions = btn('prepare', L('بدء التجهيز', 'Start preparing')) + btn('cancel', L('إلغاء الطلب', 'Cancel order'), 'danger');
    else if (s === 'preparing') actions = btn('out', L('إرسال مع المندوب (في الطريق)', 'Out for delivery')) + btn('cancel', L('إلغاء الطلب', 'Cancel order'), 'danger');
    else if (s === 'out_for_delivery') actions = btn('deliver', L('تأكيد التسليم', 'Confirm delivery'), 'ok');
    else actions = `<span class="muted" style="font-size:13px">${s === 'delivered' ? L('الطلب مسلّم ومغلق. لا يمكن تعديله.', 'The order is delivered and locked.') : L('الطلب ملغى.', 'The order is cancelled.')}</span>`;
    const canAssign = ['confirmed', 'preparing', 'out_for_delivery'].includes(s);
    const assign = canAssign ? `<div class="card"><div class="card-head"><h3>${L('إسناد مندوب', 'Assign a courier')}</h3></div>
      ${drv.length ? `<div class="row wrap" style="gap:8px">${drv.map((x) => `<button class="chip ${ord.driver_user_id === x.id ? 'on' : ''}" data-live="oAssign" data-id="${esc(id)}" data-arg="${esc(x.id)}">${esc(x.name)} · ${esc(x.phone)}${ord.driver_user_id === x.id ? ' ✓' : ''}</button>`).join('')}</div>` : `<div class="muted" style="font-size:13px">${L('لا يوجد مندوبون. امنح دور «مندوب» (DRIVER) لمستخدم من صفحة المستخدمين.', 'No couriers yet. Grant the DRIVER role to a user from the Users page.')}</div>`}
      </div>` : '';
    const payBox = `<div class="card"><div class="card-head"><h3>${L('الدفع', 'Payment')}</h3></div><div class="kv">
      <div class="kv-row"><span>${L('الطريقة', 'Method')}</span><span>${esc(payLbl(ord.payment_method))}</span></div>
      <div class="kv-row"><span>${L('الحالة', 'Status')}</span><span>${pstPill(ord.payment_status)}</span></div>
      <div class="kv-row"><span>${L('قيمة الأصناف', 'Items')}</span><span class="num">${money(ord.subtotal)}</span></div>
      <div class="kv-row"><span>${L('التوصيل', 'Delivery')}</span><span class="num">${money(ord.delivery_fee)}</span></div>
      ${ord.service_fee ? `<div class="kv-row"><span>${L('رسوم الخدمة', 'Service fee')}</span><span class="num">${money(ord.service_fee)}</span></div>` : ''}
      ${ord.discount ? `<div class="kv-row"><span>${L('الخصم', 'Discount')}</span><span class="num">−${money(ord.discount)}</span></div>` : ''}
      <div class="kv-row total"><span>${L('الإجمالي', 'Total')}</span><span class="num">${money(ord.total)}</span></div>
      ${ord.commission ? `<div class="kv-row"><span>${L('عمولة المنصة', 'Platform commission')}</span><span class="num">${money(ord.commission)}</span></div>` : ''}
      ${ord.courier_share ? `<div class="kv-row"><span>${L('حصة المندوب', 'Courier share')}</span><span class="num">${money(ord.courier_share)}</span></div>` : ''}
    </div>
    ${(['pending_review', 'pending'].includes(ord.payment_status) && ord.payment_method === 'bank') ? `<button class="btn primary" style="width:100%;margin-top:12px" data-live="oVerifyPay" data-id="${esc(id)}">${icon('check', 17)} ${L('اعتماد استلام التحويل', 'Confirm transfer received')}</button>` : ''}
    ${ord.payment_status === 'paid' ? `<button class="btn danger" style="width:100%;margin-top:12px" data-live="oRefund" data-id="${esc(id)}">${icon('card', 17)} ${L('استرداد المبلغ إلى المحفظة', 'Refund to wallet')}</button>` : ''}
    ${ord.payment_status === 'refund_pending' ? `<button class="btn primary" style="width:100%;margin-top:12px" data-live="oRefundDone" data-id="${esc(id)}">${icon('check', 17)} ${L('إتمام الاسترداد', 'Complete refund')}</button>` : ''}
    </div>`;
    return `${back}
    <div class="page-head"><div class="grow"><h2>${L('الطلب', 'Order')} <span class="num" dir="ltr">#${esc(ord.id)}</span></h2><p>${fmtDT(ord.created_at)} · ${esc(ord.store_name || '')}</p></div><div class="chips">${stPill(ord.status)}${pstPill(ord.payment_status)}</div></div>
    <div class="split"><div class="stack">
      <div class="card"><div class="card-head"><h3>${L('الإجراء التالي', 'Next action')}</h3></div><div class="row wrap" style="gap:8px">${actions}</div>
        ${ord.rejection_reason ? `<div class="note err" style="margin-top:10px">${L('سبب الرفض', 'Rejection reason')}: ${esc(ord.rejection_reason)}</div>` : ''}
        ${ord.cancel_reason && ord.status === 'cancelled' && ord.cancel_reason !== 'admin_cancelled' ? `<div class="note" style="margin-top:10px">${L('سبب الإلغاء', 'Cancel reason')}: ${esc(ord.cancel_reason)}</div>` : ''}
      </div>
      <div class="card"><div class="card-head"><h3>${L('الأصناف', 'Items')}</h3></div><div class="kv">
        ${items.map((i) => `<div class="kv-row"><span>${esc(L(i.name_ar, i.name_en || i.name_ar))} <span class="num">×${i.qty}</span></span><span class="num">${money(i.qty * i.unit_price)}</span></div>`).join('') || '<div class="muted">—</div>'}
      </div></div>
      <div class="card"><div class="card-head"><h3>${L('سجل مراحل الطلب', 'Order timeline')}</h3></div><div class="timeline">
        ${evs.map((e) => `<div class="tl-item done"><span class="tl-dot"></span><div class="tl-body"><div class="tl-title">${esc(L((ST_LBL[e.status] || ['', [e.status, e.status]])[1][0], (ST_LBL[e.status] || ['', [e.status, e.status]])[1][1]))}${e.note && e.note !== 'order_created' ? ` · ${esc(e.note)}` : ''}</div><div class="tl-time num" dir="ltr">${fmtDT(e.ts)}</div></div></div>`).join('') || `<div class="muted">${L('لا أحداث بعد.', 'No events yet.')}</div>`}
      </div></div>
      ${assign}
    </div><div class="stack">
      <div class="card"><div class="card-head"><h3>${L('العميل والتوصيل', 'Customer and delivery')}</h3></div><div class="kv">
        <div class="kv-row"><span>${L('العميل', 'Customer')}</span><span>${esc((d.customer && d.customer.name) || '—')}</span></div>
        <div class="kv-row"><span>${L('الهاتف', 'Phone')}</span><span class="num" dir="ltr">${esc((d.customer && d.customer.phone) || '—')}</span></div>
        <div class="kv-row"><span>${L('المدينة', 'City')}</span><span>${esc(({tri:'طرابلس',ben:'بنغازي',mis:'مصراتة',zaw:'الزاوية',sab:'سبها'})[ord.city] || ord.city || '—')}</span></div>
        <div class="kv-row"><span>${L('العنوان', 'Address')}</span><span>${esc(ord.address_text || '—')}</span></div>
        <div class="kv-row"><span>${L('المندوب', 'Courier')}</span><span>${ord.driver_name ? esc(ord.driver_name) + (ord.driver_phone ? ' · ' + esc(ord.driver_phone) : '') : L('لم يُسند', 'Unassigned')}</span></div>
        ${ord.notes ? `<div class="kv-row"><span>${L('ملاحظات', 'Notes')}</span><span>${esc(ord.notes)}</span></div>` : ''}
      </div></div>
      ${payBox}
    </div></div>`;
  }

  /* ---------- payments ---------- */
  function pagePayments() {
    if (!LV.orders.list) loadOrders();
    const rows = (LV.orders.list || []);
    const paid = rows.filter((o) => o.payment_status === 'paid');
    const pending = rows.filter((o) => ['pending_review', 'pending'].includes(o.payment_status));
    const refunded = rows.filter((o) => ['refunded', 'refund_pending'].includes(o.payment_status));
    const sum = (list) => list.reduce((a, o) => a + o.total, 0);
    return `<div class="page-head"><div class="grow"><h2>${L('المدفوعات', 'Payments')}</h2><p>${L('اعتماد التحويلات واسترداد المبالغ إلى محفظة العميل. لا يُعدّل الرصيد يدوياً.', 'Confirm transfers and refund to the customer wallet. Balances are never edited by hand.')}</p></div></div>
    <div class="grid g3">
      ${kpiCard('card', 'ok', money(sum(paid)), L('مدفوعات مؤكدة', 'Confirmed payments'), `${paid.length} ${L('طلب', 'orders')}`)}
      ${kpiCard('alert', pending.length ? 'warn' : '', `${pending.length}`, L('بانتظار الاعتماد', 'Awaiting confirmation'), pending.length ? money(sum(pending)) : L('لا معلّقات', 'None pending'))}
      ${kpiCard('refresh', '', money(sum(refunded)), L('مبالغ مستردة', 'Refunded amounts'), `${refunded.length} ${L('طلب', 'orders')}`)}
    </div>
    <div class="card"><div class="card-head"><h3>${L('سجل مدفوعات الطلبات', 'Order payments')}</h3><span class="muted">${L('اضغط على أي طلب لعرض تفاصيله', 'Select an order for details')}</span></div>${liveOrdersTable(rows)}</div>`;
  }

  /* ---------- stores & products ---------- */
  let lvProdStore = '';
  let lvShowArchived = false;
  function pageBusinesses() {
    if (!LV.stores) { loadStores(); loadDrivers(); return `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`; }
    if (!LV.products) loadProducts();
    const list = LV.stores || [];
    const prods = LV.products || [];
    const owners = LV.owners || [];
    const visible = list.filter((b) => lvShowArchived || b.status !== 'archived');
    const archivedCount = list.filter((b) => b.status === 'archived').length;
    const ps = lvProdStore || ((visible[0] || list[0]) && (visible[0] || list[0]).id) || '';
    const btypes = { rest: L('مطعم', 'Restaurant'), groc: L('سوق', 'Grocery'), phar: L('صيدلية', 'Pharmacy'), ret: L('متجر', 'Store'), hb: L('عمل منزلي', 'Home business') };
    const cards = visible.map((b) => {
      const bp = prods.filter((p) => p.business_id === b.id);
      return `<div class="card" style="display:flex;flex-direction:column;gap:10px">
        <div class="row"><span class="b-ic ${esc(b.type || 'ret')}" style="width:42px;height:42px;border-radius:12px">${icon(BIZ_ICON[b.type] || 'store', 20)}</span><div style="flex:1;min-width:0"><b style="display:block">${esc(L(b.name_ar, b.name_en || b.name_ar))}</b><span class="muted" style="font-size:12px">${esc(btypes[b.type] || b.type)} · ${esc(b.city || '—')}</span></div>${b.status === 'archived' ? `<span class="pill">${L('مؤرشف', 'Archived')}</span>` : (b.status === 'active' ? `<span class="pill ${b.is_open ? 'ok' : 'err'}">${b.is_open ? L('مفتوح', 'Open') : L('مغلق', 'Closed')}</span>` : `<span class="pill">${L('موقوف', 'Suspended')}</span>`)}</div>
        <div class="kv">
          <div class="kv-row"><span>${L('رسم التوصيل', 'Delivery fee')}</span><span class="num">${money(b.delivery_fee || 0)}</span></div>
          <div class="kv-row"><span>${L('مدة التحضير', 'ETA')}</span><span><bdi dir="ltr">${esc(b.eta || '')}</bdi></span></div>
          <div class="kv-row"><span>${L('المنتجات', 'Products')}</span><span class="num">${b.products != null ? b.products : bp.length}</span></div>
        </div>
        <div class="row wrap">
          ${b.status === 'active' ? `<button class="btn sm ${b.is_open ? 'outline' : 'primary'}" data-live="storeOpen" data-id="${esc(b.id)}" data-arg="${b.is_open ? 0 : 1}">${icon(b.is_open ? 'lock' : 'check', 15)} ${b.is_open ? L('إغلاق مؤقت', 'Close temporarily') : L('فتح المتجر', 'Open store')}</button>` : ''}
          <button class="btn sm outline" data-live="prodPick" data-id="${esc(b.id)}">${icon('bag', 15)} ${L('المنتجات', 'Products')}</button>
          <button class="btn sm outline" data-live="storeEdit" data-id="${esc(b.id)}">${icon('gear', 15)} ${L('تعديل الرسوم', 'Edit fee')}</button>
          <button class="btn sm outline" data-live="bizAssignOwner" data-id="${esc(b.id)}">${icon('user', 15)} ${L('إسناد مالك', 'Assign owner')}</button>
          ${b.status === 'active' ? `<button class="btn sm danger" data-live="storeSuspend" data-id="${esc(b.id)}">${icon('trash', 15)} ${L('إيقاف', 'Suspend')}</button>` : `<button class="btn sm ok" data-live="storeResume" data-id="${esc(b.id)}">${L('إعادة تفعيل', 'Reactivate')}</button>`}
          ${b.status !== 'archived' ? `<button class="btn sm outline" data-live="storeArchive" data-id="${esc(b.id)}">${icon('trash', 15)} ${L('أرشفة', 'Archive')}</button>` : `<button class="btn sm ok" data-live="storeUnarchive" data-id="${esc(b.id)}">${L('استعادة', 'Restore')}</button>`}
        </div>
      </div>`;
    }).join('');
    const curStore = list.find((x) => x.id === ps);
    const prodRows = curStore ? prods.filter((p) => p.business_id === ps).map((p) => `<tr>
      <td><b>${esc(L(p.name_ar, p.name_en || p.name_ar))}</b></td>
      <td><input class="input num" style="width:110px" type="number" min="0" step="0.5" value="${(p.price / 1000).toFixed(3)}" data-live-price="${esc(p.id)}" aria-label="price"></td>
      <td><button class="chip ${p.available ? 'on' : ''}" data-live="prodAvail" data-id="${esc(p.id)}" data-arg="${p.available ? 0 : 1}">${p.available ? L('متاح', 'Available') : L('موقوف', 'Disabled')}</button></td>
      <td><button class="btn sm outline" data-live="prodSave" data-id="${esc(p.id)}">${L('حفظ السعر', 'Save price')}</button></td>
    </tr>`).join('') : '';
    return `<div class="page-head"><div class="grow"><h2>${L('الأنشطة والمتاجر', 'Stores & businesses')}</h2><p>${L('المتاجر والمطاعم والصيدليات والأنشطة المنزلية التي تظهر في تطبيق العميل.', 'Stores, restaurants, pharmacies and home businesses shown in the customer app.')}</p></div></div>
    <div class="row wrap" style="gap:8px;margin-bottom:8px">${archivedCount ? `<button class="chip ${lvShowArchived ? 'on' : ''}" data-live="storeShowArch">${L('المؤرشفة', 'Archived')} <span class="cnt">${archivedCount}</span></button>` : ''}</div>
    <div class="grid g2">${cards || `<div class="card"><div class="empty">${icon('store', 32)}<span>${L('لا أنشطة بعد. أضف أول متجر.', 'No businesses yet. Add the first store.')}</span></div></div>`}</div>

    ${curStore ? `<div class="card" style="margin-top:14px"><div class="card-head"><h3>${L('منتجات', 'Products')} · ${esc(L(curStore.name_ar, curStore.name_en || curStore.name_ar))}</h3><span class="muted">${L('السعر بالدينار الليبي. التغييرات تظهر مباشرة في التطبيق.', 'Price in LYD. Changes appear in the app immediately.')}</span></div>
      ${prodRows ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المنتج', 'Product')}</th><th>${L('السعر (د.ل)', 'Price (LYD)')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>${prodRows}</tbody></table></div>` : `<div class="empty">${L('لا منتجات لهذا المتجر.', 'No products for this store.')}</div>`}
      <form data-live="prodAdd" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
        <input type="hidden" name="business_id" value="${esc(ps)}">
        <input class="input" name="name_ar" placeholder="${L('اسم المنتج', 'Product name')}" style="flex:2;min-width:160px" required>
        <input class="input" name="name_en" placeholder="${L('الاسم بالإنجليزية (اختياري)', 'English name (optional)')}" style="flex:2;min-width:140px">
        <input class="input num" name="price" type="number" min="0" step="0.5" placeholder="${L('السعر', 'Price')}" style="width:110px" required>
        <button class="btn primary" type="submit" style="width:auto">${icon('plus', 16)} ${L('إضافة منتج', 'Add product')}</button>
      </form>
    </div>` : ''}

    <form data-live="storeAdd" class="card" style="display:flex;flex-direction:column;gap:12px;margin-top:14px">
      <div class="card-head" style="margin-bottom:0"><h3>${L('إضافة متجر / نشاط', 'Add a store / business')}</h3></div>
      <div class="input-group c3">
        <label class="field"><span>${L('النوع', 'Type')}</span><select class="input" name="type"><option value="rest">${L('مطعم', 'Restaurant')}</option><option value="groc">${L('سوق', 'Grocery')}</option><option value="phar">${L('صيدلية', 'Pharmacy')}</option><option value="ret">${L('متجر', 'Store')}</option><option value="hb">${L('عمل منزلي', 'Home business')}</option></select></label>
        <label class="field"><span>${L('الاسم', 'Name')}</span><input class="input" name="name_ar" placeholder="${L('اسم المتجر', 'Store name')}" required></label>
        <label class="field"><span>${L('المدينة', 'City')}</span><input class="input" name="city" value="tri" dir="ltr"></label>
      </div>
      <div class="input-group c3">
        <label class="field"><span>${L('المالك (حساب مستخدم)', 'Owner (user account)')}</span><select class="input" name="owner_user_id">${owners.length ? owners.map((x) => `<option value="${esc(x.user_id)}">${esc(x.name)} · ${esc(x.phone || x.email || '')}</option>`).join('') : `<option value="">${L('لا حسابات مؤهلة — امنح دور تاجر أو مندوب أولاً', 'No eligible accounts — grant a MERCHANT or DRIVER role first')}</option>`}</select></label>
        <label class="field"><span>${L('رسم التوصيل (د.ل)', 'Delivery fee (LYD)')}</span><input class="input num" name="delivery_fee" type="number" min="0" step="0.5" value="3"></label>
        <label class="field"><span>${L('مدة التحضير', 'ETA')}</span><input class="input" name="eta" value="30–45" dir="ltr"></label>
      </div>
      <div class="input-group c3">
        <label class="field"><span>${L('الهاتف (اختياري)', 'Phone (optional)')}</span><input class="input" name="phone" dir="ltr"></label>
        <label class="field"><span>${L('خط العرض (اختياري)', 'Latitude (optional)')}</span><input class="input num" name="lat" type="number" step="0.000001" dir="ltr"></label>
        <label class="field"><span>${L('خط الطول (اختياري)', 'Longitude (optional)')}</span><input class="input num" name="lng" type="number" step="0.000001" dir="ltr"></label>
      </div>
      <div class="input-group c2">
        <label class="field"><span>${L('المالك (حساب مستخدم — اختياري)', 'Owner (user account — optional)')}</span><select class="input" name="owner_user_id"><option value="">${L('متجر تابع للإدارة (بدون حساب تاجر)', 'Admin-owned store (no merchant account)')}</option>${owners.map((x) => `<option value="${esc(x.user_id)}">${esc(x.name)} · ${esc(x.phone || '')}</option>`).join('')}</select></label>
        <label class="field"><span>${L('وصف مختصر (اختياري)', 'Short description (optional)')}</span><input class="input" name="description"></label>
      </div>
      <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إنشاء المتجر', 'Create store')}</button>
    </form>`;
  }

  /* ---------- products (admin catalog management) ---------- */
  function pageProducts() {
    if (!LV.stores || !LV.products) {
      if (!LV.stores) loadStores();
      if (!LV.products) loadProducts();
      return `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`;
    }
    const stores = (LV.stores || []).filter((b) => b.status !== 'archived');
    const prods = LV.products || [];
    const sid = stores.some((b) => b.id === lvProdStore) ? lvProdStore : ((stores[0] && stores[0].id) || '');
    lvProdStore = sid;
    const cur = stores.find((b) => b.id === sid);
    const prodRows = cur ? prods.filter((p) => p.business_id === sid).map((p) => `<tr data-prow="${esc(p.id)}">
      <td><input class="input" data-lpf="name_ar" value="${esc(p.name_ar || '')}" aria-label="name" style="min-width:130px"></td>
      <td><input class="input" data-lpf="name_en" dir="ltr" value="${esc(p.name_en || '')}" aria-label="name en" style="min-width:110px"></td>
      <td><input class="input num" data-lpf="price" style="width:100px" type="number" min="0" step="0.5" value="${(p.price / 1000).toFixed(3)}" aria-label="price"></td>
      <td><input class="input num" data-lpf="stock" style="width:90px" type="number" min="0" step="1" value="${p.stock != null ? p.stock : ''}" placeholder="${esc(L('غير محدود', 'Unlimited'))}" aria-label="stock"></td>
      <td><button class="chip ${p.available ? 'on' : ''}" data-live="prodAvail" data-id="${esc(p.id)}" data-arg="${p.available ? 0 : 1}">${p.available ? L('متاح', 'Available') : L('موقوف', 'Disabled')}</button></td>
      <td><div class="row" style="gap:4px"><button class="btn sm outline" data-live="prodSave" data-id="${esc(p.id)}">${L('حفظ', 'Save')}</button><button class="btn sm danger" data-live="prodDelete" data-id="${esc(p.id)}">${icon('trash', 14)}</button></div></td>
    </tr>`).join('') : '';
    const chips = stores.map((b) => `<button class="chip ${b.id === sid ? 'on' : ''}" data-live="prodPick" data-id="${esc(b.id)}">${esc(L(b.name_ar, b.name_en || b.name_ar))}</button>`).join('');
    const addForm = cur ? `<form data-live="prodAdd" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
        <input type="hidden" name="business_id" value="${esc(cur.id)}">
        <input class="input" name="name_ar" placeholder="${L('اسم المنتج', 'Product name')}" style="flex:2;min-width:160px" required>
        <input class="input" name="name_en" dir="ltr" placeholder="${L('الاسم بالإنجليزية (اختياري)', 'English name (optional)')}" style="flex:2;min-width:140px">
        <input class="input num" name="price" type="number" min="0" step="0.5" placeholder="${L('السعر', 'Price')}" style="width:110px" required>
        <input class="input num" name="stock" type="number" min="0" step="1" placeholder="${L('المخزون (اختياري)', 'Stock (optional)')}" style="width:130px">
        <input class="input" name="category" placeholder="${L('التصنيف', 'Category')}" style="width:130px">
        <input class="input" name="description" placeholder="${L('الوصف (اختياري)', 'Description (optional)')}" style="flex:2;min-width:150px">
        <label class="switch"><input type="checkbox" name="rx"> ${L('وصفة طبية', 'Prescription')}</label>
        <button class="btn primary" type="submit" style="width:auto">${icon('plus', 16)} ${L('إضافة منتج', 'Add product')}</button>
      </form>` : '';
    return `<div class="page-head"><div class="grow"><h2>${L('المنتجات', 'Products')}</h2><p>${L('أضف المنتجات وعدّل الأسماء والأسعار والمخزون لكل متجر. المنتجات تظهر مباشرة في تطبيق العملاء.', 'Add products and edit names, prices and stock for each store. Products appear in the customer app right away.')}</p></div>
      <button class="btn sm outline" data-live="storeRefresh">${icon('refresh', 15)} ${L('تحديث', 'Refresh')}</button>
    </div>
    ${stores.length ? `<div class="card"><div class="card-head"><h3>${L('اختر المتجر', 'Choose store')}</h3></div><div class="chips">${chips}</div></div>
      <div class="card"><div class="card-head"><h3>${L('منتجات', 'Products')} · ${esc(L(cur.name_ar, cur.name_en || cur.name_ar))}</h3><span class="muted">${L('عدّل الاسم والسعر والمخزون ثم اضغط حفظ. اترك المخزون فارغًا للمنتج غير المحدود.', 'Edit name, price and stock then press Save. Leave stock empty for unlimited.')}</span></div>
        ${prodRows ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المنتج', 'Product')}</th><th>${L('بالإنجليزية', 'English')}</th><th>${L('السعر (د.ل)', 'Price (LYD)')}</th><th>${L('المخزون', 'Stock')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>${prodRows}</tbody></table></div>` : `<div class="empty">${L('لا منتجات لهذا المتجر.', 'No products for this store.')}</div>`}
        ${addForm}
      </div>` : `<div class="card"><div class="empty"><span>${L('لا متاجر بعد. أنشئ متجراً تابعاً للإدارة أولاً.', 'No stores yet. Create an admin-owned store first.')}</span></div>
        <form data-live="storeAdd" style="display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 12px">
          <input type="hidden" name="owner_user_id" value="">
          <select class="input" name="type" style="width:150px"><option value="rest">${L('مطعم', 'Restaurant')}</option><option value="groc">${L('سوق', 'Grocery')}</option><option value="phar">${L('صيدلية', 'Pharmacy')}</option><option value="ret">${L('متجر', 'Store')}</option><option value="hb">${L('عمل منزلي', 'Home business')}</option></select>
          <input class="input" name="name_ar" placeholder="${L('اسم المتجر', 'Store name')}" style="flex:2;min-width:160px" required>
          <input class="input" name="name_en" dir="ltr" placeholder="${L('الاسم بالإنجليزية (اختياري)', 'English name (optional)')}" style="flex:2;min-width:140px">
          <button class="btn primary" type="submit" style="width:auto">${icon('plus', 16)} ${L('إنشاء متجر تابع للإدارة', 'Create admin-owned store')}</button>
        </form>
      </div>`}`;
  }

  /* ---------- users (D1 only) ---------- */
  function pageUsers() {
    if (S.ui.d1Users === null) { loadD1Users(true); return `<div class="card"><div class="empty">${L('جارٍ التحميل…', 'Loading…')}</div></div>`; }
    return `<div class="page-head"><div class="grow"><h2>${L('المستخدمون والأدوار', 'Users & roles')}</h2><p>${L('حسابات العملاء الحقيقية المسجّلة في تطبيق HEETLAK.', 'Real customer accounts registered in the HEETLAK app.')}</p></div></div>${pageD1Users()}${d1DetailHtml()}`;
  }

  function pushCard() {
    if (!LV.devices) { loadDevices(); return `<div class="card" style="margin-top:14px"><div class="empty"><span class="spinner"></span></div></div>`; }
    const d = LV.devices || {};
    const devices = d.devices || [];
    const users = (S.data && S.data.state && S.data.state.users) || [];
    return `<div class="card" style="margin-top:14px">
      <div class="card-head"><h3>${L('الأجهزة المسجلة (FCM)', 'Registered devices (FCM)')}</h3><span class="muted">${L('تطبيق أندرويد', 'Android app')}</span></div>
      ${devices.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المستخدم', 'User')}</th><th>${L('المنصة', 'Platform')}</th><th>${L('التطبيق', 'App')}</th><th>${L('الحالة', 'Status')}</th><th>${L('آخر تحديث', 'Last update')}</th></tr></thead><tbody>${devices.map((x) => `<tr><td><b>${esc(x.user_name || x.user_id)}</b><span class="sub num" dir="ltr">${esc(x.user_phone || '')}</span></td><td class="num" dir="ltr">${esc(x.platform)}</td><td class="num" dir="ltr">${esc(x.app)}</td><td>${x.active ? `<span class="pill ok">${L('نشط', 'Active')}</span>` : `<span class="pill">${L('غير نشط', 'Inactive')}</span>`}</td><td class="num">${fmtDT(x.updated_at)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="muted" style="font-size:13px">${L('لا أجهزة مسجلة بعد. سجّل الدخول من تطبيق أندرويد واسمح بالإشعارات.', 'No devices yet. Sign in from the Android app and allow notifications.')}</div>`}
      ${users.length ? `<form data-live="pushTest" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
        <select class="input" name="user_id" style="width:auto;min-width:160px">${users.slice(0, 40).map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select>
        <input class="input" name="title" placeholder="${L('عنوان الإشعار', 'Notification title')}" value="${esc(L('إشعار تجريبي', 'Test notification'))}" style="flex:1;min-width:140px">
        <input class="input" name="body" placeholder="${L('نص الإشعار', 'Notification text')}" style="flex:2;min-width:160px">
        <button class="btn primary" type="submit" style="width:auto">${icon('bell', 16)} ${L('إرسال إشعار تجريبي', 'Send test push')}</button>
      </form>` : ''}
    </div>`;
  }
  /* ---------- settings ---------- */
  function pageSettings() {
    if (!LV.settings) { loadSettings(); return `<div class="card"><div class="empty"><span class="spinner"></span></div></div>`; }
    if (S.ui.adminCats === null) loadAdminCats(true);
    const s = LV.settings;
    const cities = s.cities || {};
    const methods = [['cash', L('نقداً عند الاستلام', 'Cash on delivery')], ['bank', L('تحويل مصرفي', 'Bank transfer')], ['wal', L('المحفظة', 'HEETLAK wallet')]];
    const enabled = Array.isArray(s.payment_methods) ? s.payment_methods : [];
    const cats = S.ui.adminCats || [];
    return `<div class="page-head"><div class="grow"><h2>${L('الإعدادات', 'Settings')}</h2><p>${L('العمولات والرسوم وطرق الدفع والتوصيل حسب المدينة. تُطبَّق على الطلبات الجديدة فوراً.', 'Commissions, fees, payment methods and delivery by city. Applied to new orders immediately.')}</p></div></div>
    <form data-live="settingsSave" class="card" style="display:flex;flex-direction:column;gap:12px">
      <div class="card-head" style="margin-bottom:0"><h3>${L('العمولات والرسوم', 'Commissions & fees')}</h3></div>
      <div class="input-group c3">
        <label class="field"><span>${L('عمولة المنصة %', 'Platform commission %')}</span><input class="input num" type="number" name="commission_pct" min="0" max="100" step="1" value="${s.commission_pct != null ? s.commission_pct : 10}"></label>
        <label class="field"><span>${L('حصة المندوب %', 'Courier share %')}</span><input class="input num" type="number" name="courier_share_pct" min="0" max="100" step="1" value="${s.courier_share_pct != null ? s.courier_share_pct : 80}"></label>
        <label class="field"><span>${L('رسوم الخدمة (د.ل)', 'Service fee (LYD)')}</span><input class="input num" type="number" name="service_fee" min="0" step="0.5" value="${((s.service_fee || 0) / 1000).toFixed(3)}"></label>
      </div>
      <div class="card-head" style="margin-bottom:0"><h3>${L('طرق الدفع المتاحة للعملاء', 'Payment methods enabled for customers')}</h3></div>
      <div class="chips">${methods.map(([k, n]) => `<label class="switch"><input type="checkbox" name="pm_${k}" ${enabled.includes(k) ? 'checked' : ''}> ${esc(n)}</label>`).join(' ')}</div>
      <div class="card-head" style="margin-bottom:0"><h3>${L('التوصيل حسب المدينة', 'Delivery by city')}</h3></div>
      <div class="grid g2">${Object.entries(cities).map(([k, c]) => `<div class="card flat" style="background:var(--surface-2)">
        <div class="row wrap" style="justify-content:space-between;margin-bottom:8px"><b>${esc(L(c.ar, c.en))} <span class="muted num" style="font-size:11px;font-weight:400">${esc(k)}</span></b><label class="switch"><input type="checkbox" name="city_${esc(k)}_on" ${c.on ? 'checked' : ''}> ${L('مفعّلة', 'Enabled')}</label></div>
        <div class="input-group"><label class="field"><span>${L('الرسم الأساسي (د.ل)', 'Base fee (LYD)')}</span><input class="input num" type="number" name="city_${esc(k)}_base" min="0" step="0.5" value="${((c.base || 0) / 1000).toFixed(3)}"></label>
        <label class="field"><span>${L('لكل كم (د.ل)', 'Per km (LYD)')}</span><input class="input num" type="number" name="city_${esc(k)}_km" min="0" step="0.1" value="${((c.km || 0) / 1000).toFixed(3)}"></label></div>
      </div>`).join('')}</div>
      <button class="btn primary" type="submit" style="align-self:flex-start">${icon('check', 17)} ${L('حفظ الإعدادات', 'Save settings')}</button>
    </form>
    <div class="card" style="margin-top:14px"><div class="card-head"><h3>${L('التصنيفات', 'Categories')}</h3><span class="muted">${L('تصنيفات تطبيق العميل', 'Customer app categories')}</span></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المعرّف', 'ID')}</th><th>${L('الاسم', 'Name')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>${cats.map((c) => `<tr><td class="num" dir="ltr">${esc(c.id)}</td><td>${esc(L(c.name_ar, c.name_en))}</td><td>${c.active ? pill('ok', L('مفعّل', 'Active')) : pill('', L('موقوف', 'Disabled'))}</td><td><button class="btn sm outline" data-act="catToggle" data-id="${esc(c.id)}" data-active="${c.active ? 1 : 0}">${c.active ? L('إيقاف', 'Disable') : L('تفعيل', 'Enable')}</button></td></tr>`).join('') || `<tr><td colspan="4"><div class="empty">${L('لا تصنيفات', 'No categories')}</div></td></tr>`}</tbody></table></div>
      <form data-form="cat" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
        <input class="input" data-form-field="catId" dir="ltr" placeholder="id" style="width:110px" value="${esc(S.form.catId || '')}">
        <input class="input" data-form-field="catAr" placeholder="${L('الاسم بالعربية', 'Name (Arabic)')}" style="flex:1;min-width:140px" value="${esc(S.form.catAr || '')}">
        <input class="input" data-form-field="catEn" dir="ltr" placeholder="Name (English)" style="flex:1;min-width:140px" value="${esc(S.form.catEn || '')}">
        <button class="btn primary" type="submit" style="width:auto">${icon('plus', 15)} ${L('إضافة', 'Add')}</button>
      </form>
    </div>
    ${pushCard()}`;
  }


  /* ---------- live map ---------- */
  const BIZ_ICON2 = { rest: 'fork', groc: 'bask', phar: 'pill', ret: 'store', hb: 'home' };
  const DRIVER_STATUS_LBL = {
    available: ['ok', ['متاح', 'Available']],
    receiving_order: ['warn', ['يستلم طلباً', 'Receiving order']],
    en_route_to_store: ['info', ['في طريقه إلى المتجر', 'En route to store']],
    picking_up: ['warn', ['يستلم الطلب', 'Picking up']],
    en_route_to_customer: ['info', ['في طريقه إلى العميل', 'En route to customer']],
    busy: ['warn', ['مشغول', 'Busy']],
    offline: ['', ['غير متصل', 'Offline']],
  };
  const ORDER_STATUS_LBL2 = {
    pending: ['warn', ['جديد', 'New']],
    confirmed: ['info', ['تم القبول', 'Confirmed']],
    preparing: ['warn', ['قيد التجهيز', 'Preparing']],
    out_for_delivery: ['info', ['في الطريق', 'On the way']],
  };

  async function loadMapData() {
    const m = LV.map; if (m.loading) return; m.loading = true;
    try {
      const [ov, dr, bs, or] = await Promise.all([
        api2('/admin/live-map/overview', 'GET'),
        api2('/admin/live-map/drivers', 'GET'),
        api2('/admin/live-map/businesses', 'GET'),
        api2('/admin/live-map/orders', 'GET'),
      ]);
      m.overview = ov; m.drivers = dr.drivers || []; m.businesses = bs.businesses || []; m.orders = or.orders || []; m.lastUpdate = Date.now();
    } catch (e) { toast(errText(e), 'err'); }
    m.loading = false;
    if (S.boot === 'app') updateLiveMapUI();
  }

  async function loadDispatchData() {
    const d = LV.dispatch; if (d.loading) return; d.loading = true;
    try {
      const [ex, perf, sett] = await Promise.all([
        api2('/admin/dispatch/exceptions', 'GET').catch(() => ({ exceptions: [] })),
        api2('/admin/dispatch/performance?days=30', 'GET').catch(() => ({ drivers: [] })),
        api2('/admin/dispatch/settlement', 'GET').catch(() => ({ totals: {} })),
      ]);
      d.exceptions = ex; d.performance = perf; d.settlement = sett; d.lastUpdate = Date.now();
    } catch (e) { toast(errText(e), 'err'); }
    d.loading = false;
    if (S.boot === 'app') updateLiveMapUI();
  }

  function liveMapKpisHtml() {
    const m = LV.map;
    const ov = m.overview || { drivers: { total:0, online:0, available:0, in_delivery:0, offline:0 }, stores: { active:0, pharmacies:0 }, orders: { active:0, late:0 } };
    const d = ov.drivers || {}, st = ov.stores || {}, o = ov.orders || {};
    return kpiCard('bike', 'info', String(d.online || 0), L('مندوبون متصلون', 'Drivers online'), `${L('متاح', 'Available')}: <b>${d.available || 0}</b> · ${L('في توصيل', 'In delivery')}: <b>${d.in_delivery || 0}</b>`)
      + kpiCard('bike', '', String(d.offline || 0), L('مندوبون غير متصلين', 'Drivers offline'), `${L('إجمالي', 'Total')}: <b>${d.total || 0}</b>`)
      + kpiCard('store', 'ok', String(st.active || 0), L('متاجر نشطة', 'Active stores'), `${L('صيدليات', 'Pharmacies')}: <b>${st.pharmacies || 0}</b>`)
      + kpiCard('receipt', (o.late ? 'warn' : ''), String(o.active || 0), L('طلبات نشطة', 'Active orders'), `${L('متأخرة', 'Late')}: <b>${o.late || 0}</b>`);
  }

  function liveMapLayersHtml() {
    const m = LV.map;
    return `<label class="chip ${m.layers.drivers ? 'on' : ''}" data-live-map="layer" data-arg="drivers">${L('المندوبون', 'Drivers')}</label>
      <label class="chip ${m.layers.businesses ? 'on' : ''}" data-live-map="layer" data-arg="businesses">${L('المنشآت', 'Businesses')}</label>
      <label class="chip ${m.layers.orders ? 'on' : ''}" data-live-map="layer" data-arg="orders">${L('الطلبات', 'Orders')}</label>
      <span class="muted" style="font-size:12px;margin-inline-start:8px">${m.lastUpdate ? L('آخر تحديث', 'Last update') + ': ' + fmtDT(m.lastUpdate) : ''}</span>`;
  }

  function liveMapSideHtml() {
    const m = LV.map;
    const noCoords = (m.businesses || []).filter((b) => b.lat == null || b.lng == null);
    return `<div class="card-head"><h3>${L('المندوبون', 'Drivers')}</h3></div>
      ${(m.drivers || []).map((dr) => {
        const st = DRIVER_STATUS_LBL[dr.status] || ['', [dr.status, dr.status]];
        return `<div class="row" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line);cursor:pointer" data-live-map="focus" data-kind="driver" data-id="${esc(dr.id)}">
          <span class="b-ic ${dr.status === 'offline' ? '' : 'ok'}" style="width:30px;height:30px;border-radius:50%">${icon('bike',16)}</span>
          <div style="flex:1;min-width:0"><b style="display:block;font-size:13px">${esc(dr.name)}</b><span class="muted" style="font-size:11px">${esc(dr.phone || '')}</span></div>
          <span class="pill ${st[0]}">${esc(L(st[1][0], st[1][1]))}</span>
          <button class="btn sm outline" data-live-map="toggleavail" data-id="${esc(dr.id)}" data-status="${dr.status === 'available' ? 'offline' : 'available'}" title="${L('تبديل التوفر', 'Toggle availability')}">${dr.status === 'available' ? L('إيقاف', 'Off') : L('تفعيل', 'On')}</button>
        </div>`;
      }).join('') || `<div class="muted">${L('لا مندوبون', 'No drivers')}</div>`}
      <div class="card-head" style="margin-top:12px"><h3>${L('منشآت بدون إحداثيات', 'Businesses without coordinates')}</h3></div>
      ${noCoords.length ? noCoords.map((b) => `<div class="muted" style="font-size:12px;padding:4px 0">${esc(L(b.name_ar, b.name_en))} · ${esc(b.type)}</div>`).join('') : `<div class="muted" style="font-size:12px">${L('جميع المنشآت محددة على الخريطة', 'All businesses are located on the map')}</div>`}
      <div class="card-head" style="margin-top:12px"><h3>${L('طلبات نشطة', 'Active orders')}</h3></div>
      ${(m.orders || []).map((o) => `<div class="row" style="gap:8px;padding:4px 0;border-bottom:1px solid var(--line);font-size:12px">
        <b class="num" dir="ltr">#${esc(o.id)}</b>
        <span style="flex:1;min-width:0">${esc(o.store_name || '—')}</span>
        ${stPill(o.status)}
        <button class="btn sm outline" data-live-map="autoassign" data-id="${esc(o.id)}" title="${L('تعيين تلقائي', 'Auto-assign')}">${icon('bike',12)}</button>
      </div>`).join('') || `<div class="muted">${L('لا طلبات نشطة', 'No active orders')}</div>`}`;
  }

  function updateLiveMapUI() {
    if (S.boot !== 'app' || parseRoute().page !== 'livemap') return;
    const k = document.getElementById('lvKpis'); if (k) k.innerHTML = liveMapKpisHtml();
    const l = document.getElementById('lvLayers'); if (l) l.innerHTML = liveMapLayersHtml();
    const sd = document.getElementById('lvSide'); if (sd) sd.innerHTML = liveMapSideHtml();
    const dp = document.getElementById('lvDispatch'); if (dp) dp.innerHTML = dispatchCenterHtml();
    ensureMapInstance();
    updateMapMarkers();
  }

  function pageLiveMap() {
    const m = LV.map;
    if (!m.overview && !m.loading) loadMapData();
    if (!LV.dispatch.exceptions && !LV.dispatch.loading) loadDispatchData();
    setTimeout(() => {
      if (S.boot === 'app' && parseRoute().page === 'livemap') {
        ensureMapLib().then(() => { if (parseRoute().page === 'livemap') { ensureMapInstance(); updateMapMarkers(); } });
      }
    }, 0);
    return `<div class="page-head"><div class="grow"><h2>${L('live heetlak ●', 'live heetlak ●')}</h2><p>${L('الخريطة الحية ومركز الإرسال في الوقت الفعلي. تحديث كل 7 ثوانٍ.', 'Live map and dispatch center in real time. Updates every 7 seconds.')}</p></div>
      <div class="row" style="gap:8px">
        <button class="btn sm outline" data-live-map="refresh">${icon('refresh',15)} ${L('تحديث', 'Refresh')}</button>
        <button class="btn sm outline" data-live-map="fit">${icon('pin',15)} ${L('تحديد جميع العناصر', 'Fit all')}</button>
        <button class="btn sm outline" data-live-map="reset">${icon('refresh',15)} ${L('إعادة ضبط العرض', 'Reset view')}</button>
      </div>
    </div>
    <div id="lvKpis" class="grid g4" style="margin-bottom:12px">${liveMapKpisHtml()}</div>
    <div id="lvLayers" class="row wrap" style="gap:8px;margin-bottom:10px">${liveMapLayersHtml()}</div>
    <div style="display:grid;grid-template-columns:1fr 340px;gap:12px;align-items:start">
      <div class="card" style="padding:0;overflow:hidden"><div id="liveMap" style="height:62vh;min-height:420px;width:100%"></div></div>
      <div id="lvSide" class="card" style="max-height:62vh;overflow:auto">${liveMapSideHtml()}</div>
    </div>
    <div id="lvDispatch">${dispatchCenterHtml()}</div>`;
  }

  function dispatchCenterHtml() {
    const d = LV.dispatch;
    if (!d.exceptions && !d.loading) loadDispatchData();
    const tab = (S.ui && S.ui.dispatchTab) || 'exceptions';
    const tabs = [
      ['exceptions', L('الاستثناءات', 'Exceptions')],
      ['performance', L('أداء المندوبين', 'Driver performance')],
      ['settlement', L('التسوية المالية', 'Financial settlement')],
    ];
    const ex = (d.exceptions && d.exceptions.exceptions) || [];
    const perf = (d.performance && d.performance.drivers) || [];
    const sett = d.settlement || {};
    const totals = sett.totals || {};
    const byDriver = sett.by_driver || [];
    let body = '';
    if (tab === 'exceptions') {
      body = ex.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('النوع', 'Type')}</th><th>${L('الخطورة', 'Severity')}</th><th>${L('الطلب', 'Order')}</th><th>${L('التفاصيل', 'Detail')}</th><th>${L('الوقت', 'Time')}</th></tr></thead><tbody>${ex.map((x) => `<tr><td>${esc(x.type)}</td><td><span class="pill ${x.severity === 'high' ? 'err' : (x.severity === 'medium' ? 'warn' : '')}">${esc(x.severity)}</span></td><td class="num" dir="ltr">${x.order_id ? '#' + esc(x.order_id) : '—'}</td><td style="font-size:12px">${esc(x.detail || '')}</td><td class="num" dir="ltr">${fmtDT(x.created_at)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${L('لا توجد استثناءات', 'No exceptions')}</div>`;
    } else if (tab === 'performance') {
      body = perf.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المندوب', 'Courier')}</th><th>${L('تم التسليم', 'Delivered')}</th><th>${L('متوسط الدورة (د)', 'Avg cycle (min)')}</th></tr></thead><tbody>${perf.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.delivered}</td><td class="num">${p.avg_cycle_min == null ? '—' : p.avg_cycle_min}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${L('لا بيانات', 'No data')}</div>`;
    } else {
      body = `<div class="grid g4" style="margin-bottom:12px">
        ${kpiCard('receipt', '', String(totals.delivered_orders || 0), L('طلبات مُسلَّمة', 'Delivered orders'), '')}
        ${kpiCard('receipt', 'ok', money(totals.gross || 0), L('إجمالي', 'Gross'), '')}
        ${kpiCard('receipt', 'warn', money(totals.commission || 0), L('عمولة المنصة', 'Platform commission'), '')}
        ${kpiCard('receipt', 'info', money(totals.courier_share || 0), L('حصة المندوبين', 'Courier share'), '')}
      </div>
      ${byDriver.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المندوب', 'Courier')}</th><th>${L('طلبات', 'Orders')}</th><th>${L('إجمالي', 'Gross')}</th><th>${L('حصة', 'Share')}</th></tr></thead><tbody>${byDriver.map((r) => `<tr><td class="num" dir="ltr">${esc(r.driver_user_id)}</td><td class="num">${r.delivered_orders}</td><td class="num">${money(r.gross)}</td><td class="num">${money(r.courier_share)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    }
    return `<div class="card" style="margin-top:14px">
      <div class="card-head"><h3>${L('مركز الإرسال', 'Dispatch center')}</h3><span class="muted" style="font-size:12px">${d.lastUpdate ? L('آخر تحديث', 'Last update') + ': ' + fmtDT(d.lastUpdate) : ''}</span></div>
      <div class="row wrap" style="gap:6px;margin-bottom:10px">
        ${tabs.map(([k, lab]) => `<button class="chip ${tab === k ? 'on' : ''}" data-dispatch-tab="${k}">${lab}</button>`).join('')}
        <button class="btn sm outline" data-dispatch="refresh" style="margin-inline-start:auto">${icon('refresh',14)} ${L('تحديث', 'Refresh')}</button>
      </div>
      ${body}
    </div>`;
  }

  let _maplibrePromise = null;
  function ensureMapLib() {
    if (window.maplibregl) return Promise.resolve(true);
    if (_maplibrePromise) return _maplibrePromise;
    _maplibrePromise = new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = 'assets/map/maplibre-gl.js';
      sc.async = true;
      sc.onload = () => resolve(!!window.maplibregl);
      sc.onerror = () => { _maplibrePromise = null; resolve(false); };
      document.head.appendChild(sc);
    });
    return _maplibrePromise;
  }

  function ensureMapInstance() {
    const m = LV.map;
    if (m.instance) {
      try {
        const c = m.instance.getContainer();
        if (c && document.contains(c)) return m.instance;
      } catch (e) {}
      // The map's container was destroyed by a re-render; recreate it.
      try { const c = m.instance.getCenter(); m._savedView = { center: [c.lng, c.lat], zoom: m.instance.getZoom() }; } catch (e) {}
      try { m.instance.remove(); } catch (e) {}
      m.instance = null;
      m.markers = [];
    }
    if (!window.maplibregl) {
      ensureMapLib().then((ok) => {
        if (ok && S.boot === 'app' && parseRoute().page === 'livemap') { ensureMapInstance(); updateMapMarkers(); }
      });
      return null;
    }
    const el = document.getElementById('liveMap');
    if (!el) return null;
    const map = new maplibregl.Map({
      container: el,
      style: { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, attribution: '© OpenStreetMap contributors' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] },
      center: [13.2, 32.9], zoom: 6,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.on('load', () => {
      if (m._savedView) { try { map.setCenter(m._savedView.center); map.setZoom(m._savedView.zoom); } catch (e) {} m._savedView = null; }
      updateMapMarkers();
    });
    m.instance = map;
    return map;
  }

  function makeMarkerEl(color, label) {
    const el = document.createElement('div');
    el.style.width = '14px'; el.style.height = '14px'; el.style.borderRadius = '50%';
    el.style.background = color; el.style.border = '2px solid #fff'; el.style.boxShadow = '0 0 4px rgba(0,0,0,.4)';
    el.title = label || '';
    return el;
  }

  function updateMapMarkers() {
    const m = LV.map; const map = m.instance; if (!map || !(map.isStyleLoaded ? map.isStyleLoaded() : map.loaded())) return;
    (m.markers || []).forEach((mk) => { try { mk.remove(); } catch(e){} });
    m.markers = [];
    const bounds = new maplibregl.LngLatBounds();
    let has = false;
    if (m.layers.drivers && Array.isArray(m.drivers)) {
      for (const dr of m.drivers) {
        if (dr.lat == null || dr.lng == null) continue;
        const color = dr.status === 'offline' ? '#9ca3af' : (dr.status === 'available' ? '#22c55e' : '#3b82f6');
        const popup = new maplibregl.Popup({ offset: 12 }).setHTML(`<div style="font-size:12px"><b>${esc(dr.name)}</b><br>${esc(dr.phone||'')}<br>${esc((DRIVER_STATUS_LBL[dr.status]||['',[dr.status,dr.status]])[1][S.lang==='ar'?0:1])}${dr.current_order?`<br>#${esc(dr.current_order.id)}`:''}${dr.last_update?`<br>${fmtDT(dr.last_update)}`:''}</div>`);
        const mk = new maplibregl.Marker({ element: makeMarkerEl(color, dr.name) }).setLngLat([dr.lng, dr.lat]).setPopup(popup).addTo(map);
        m.markers.push(mk);
        bounds.extend([dr.lng, dr.lat]); has = true;
      }
    }
    if (m.layers.businesses && Array.isArray(m.businesses)) {
      for (const b of m.businesses) {
        if (b.lat == null || b.lng == null) continue;
        const color = b.type === 'phar' ? '#a855f7' : (b.type === 'rest' ? '#f97316' : '#0ea5e9');
        const popup = new maplibregl.Popup({ offset: 12 }).setHTML(`<div style="font-size:12px"><b>${esc(L(b.name_ar,b.name_en))}</b><br>${esc(b.type)} · ${esc(b.city)}<br>${b.is_open ? L('مفتوح','Open') : L('مغلق','Closed')}</div>`);
        const el = makeMarkerEl(color, b.name_ar); el.style.borderRadius = '4px';
        const mk = new maplibregl.Marker({ element: el }).setLngLat([b.lng, b.lat]).setPopup(popup).addTo(map);
        m.markers.push(mk);
        bounds.extend([b.lng, b.lat]); has = true;
      }
    }
    if (m.layers.orders && Array.isArray(m.orders)) {
      for (const o of m.orders) {
        if (o.store_lat == null || o.store_lng == null) continue;
        const color = '#f59e0b';
        const popup = new maplibregl.Popup({ offset: 12 }).setHTML(`<div style="font-size:12px"><b>#${esc(o.id)}</b><br>${esc(o.store_name)}<br>${esc((ORDER_STATUS_LBL2[o.status]||['',[o.status,o.status]])[1][S.lang==='ar'?0:1])}</div>`);
        const el = makeMarkerEl(color, o.id); el.style.borderRadius = '2px';
        const mk = new maplibregl.Marker({ element: el }).setLngLat([o.store_lng, o.store_lat]).setPopup(popup).addTo(map);
        m.markers.push(mk);
        bounds.extend([o.store_lng, o.store_lat]); has = true;
        // route line if customer coords
        if (o.customer_lat != null && o.customer_lng != null) {
          const srcId = 'route_' + o.id;
          try {
            if (map.getSource(srcId)) map.removeSource(srcId);
            map.addSource(srcId, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[o.store_lng, o.store_lat],[o.customer_lng, o.customer_lat]] } } });
            map.addLayer({ id: srcId, type: 'line', source: srcId, paint: { 'line-color': '#f59e0b', 'line-width': 2, 'line-dasharray': [2,2] } });
            m.markers.push({ remove: () => { try { if (map.getLayer(srcId)) map.removeLayer(srcId); if (map.getSource(srcId)) map.removeSource(srcId); } catch(e){} } });
          } catch(e){}
        }
      }
    }
    // fit only first time
    if (has && !m._fitted) { try { map.fitBounds(bounds, { padding: 40, maxZoom: 12 }); m._fitted = true; } catch(e){} }
  }

  // delegated events
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-live-map]'); if (!el) return;
    const act = el.dataset.liveMap, arg = el.dataset.arg || '';
    e.preventDefault();
    const m = LV.map;
    if (act === 'refresh') { await loadMapData(); return; }
    if (act === 'layer') {
      const k = arg; m.layers[k] = !m.layers[k];
      updateLiveMapUI(); return;
    }
    if (act === 'fit') {
      if (!m.instance) return;
      const b = new maplibregl.LngLatBounds(); let has=false;
      (m.drivers||[]).forEach(d=>{ if(d.lat!=null){b.extend([d.lng,d.lat]);has=true;}});
      (m.businesses||[]).forEach(bz=>{ if(bz.lat!=null){b.extend([bz.lng,bz.lat]);has=true;}});
      (m.orders||[]).forEach(o=>{ if(o.store_lat!=null){b.extend([o.store_lng,o.store_lat]);has=true;}});
      if (has) m.instance.fitBounds(b, {padding:40,maxZoom:12});
      return;
    }
    if (act === 'reset') {
      if (m.instance) m.instance.easeTo({ center: [13.2,32.9], zoom: 6 });
      return;
    }
    if (act === 'focus') {
      const kind = el.dataset.kind, id = el.dataset.id;
      let pt = null;
      if (kind === 'driver') { const d = (m.drivers||[]).find(x=>x.id===id); if (d && d.lat!=null) pt=[d.lng,d.lat]; }
      if (pt && m.instance) m.instance.easeTo({ center: pt, zoom: 13 });
      return;
    }
    if (act === 'toggleavail') {
      const did = el.dataset.id;
      const status = el.dataset.status || 'available';
      try {
        await api2('/admin/drivers/availability', 'POST', { driver_id: did, status });
        toast(L('تم', 'Done'), 'ok');
        await loadMapData();
      } catch (e) { toast(errText(e), 'err'); }
      return;
    }
    if (act === 'autoassign') {
      const oid = el.dataset.id;
      try {
        await api2('/admin/dispatch/auto-assign', 'POST', { order_id: oid });
        toast(L('تم التعيين', 'Assigned'), 'ok');
        await loadMapData();
      } catch (e) { toast(errText(e), 'err'); }
      return;
    }
  });

  document.addEventListener('click', async (e) => {
    const tabEl = e.target.closest('[data-dispatch-tab]');
    if (tabEl) { e.preventDefault(); S.ui = S.ui || {}; S.ui.dispatchTab = tabEl.dataset.dispatchTab; render(); return; }
    const refEl = e.target.closest('[data-dispatch="refresh"]');
    if (refEl) { e.preventDefault(); await loadDispatchData(); return; }
  });

  // poll data while on map page
  window.addEventListener('hashchange', () => {
    if (window.__lvCmd) return; // command center (live-command.js) manages its own polling
    const r = parseRoute();
    if (r.page === 'livemap') {
      LV.map._fitted = false;
      loadMapData();
      loadDispatchData();
      ensureMapLib().then(() => { if (parseRoute().page === 'livemap') { ensureMapInstance(); updateMapMarkers(); } });
    } else {
      if (LV.map.instance) { try { LV.map.instance.remove(); } catch(e){} LV.map.instance = null; LV.map.markers = []; }
    }
  });
  if (!window.__lvCmd && parseRoute().page === 'livemap') { loadMapData(); loadDispatchData(); ensureMapLib().then(() => { if (parseRoute().page === 'livemap') { ensureMapInstance(); updateMapMarkers(); } }); }

  // auto refresh on map page (map data every 7s, dispatch every third tick)
  let _lvTick = 0;
  setInterval(() => {
    if (window.__lvCmd) return;
    if (S.boot !== 'app') return;
    if (parseRoute().page !== 'livemap') return;
    _lvTick++;
    loadMapData();
    if (_lvTick % 3 === 0) loadDispatchData();
  }, 7000);

  /* ---------- override legacy views ---------- */
  window.pageLiveMap = pageLiveMap;
  window.pageDashboard = pageDashboard;
  window.pageOrders = pageOrders;
  window.pagePayments = pagePayments;
  window.pageBusinesses = pageBusinesses;
  window.pageProducts = pageProducts;
  window.pageUsers = pageUsers;
  window.pageSettings = pageSettings;
  window.orderStatus = function (o) {
    if (o.status === 'cancelled') return { key: 'cancelled', cls: 'err', text: L('ملغى', 'Cancelled') };
    const sts = (o.subs || []).map((s) => s.st);
    if (sts.length && sts.every((x) => x === 3)) return { key: 'done', cls: 'ok', text: L('تم التسليم', 'Delivered') };
    if (sts.some((x) => x === 2)) return { key: 'transit', cls: 'info', text: L('في الطريق', 'On the way') };
    if (sts.some((x) => x === 1)) return { key: 'prep', cls: 'warn', text: L('قيد التجهيز', 'Preparing') };
    return { key: 'new', cls: 'warn', text: L('جديد', 'New') };
  };

  /* ---------- refresh data when entering live pages ---------- */
  window.addEventListener('hashchange', () => {
    const r = parseRoute();
    if (r.page === 'dashboard' && S.boot === 'app') refreshAll();
    if (r.page === 'orders') loadOrders();
    if (r.page === 'payments') loadOrders();
    if (r.page === 'businesses') { loadStores(); loadProducts(); }
    if (r.page === 'products') { loadStores(); loadProducts(); }
    if (r.page === 'settings') { loadSettings(); loadDevices(); }
  });

  /* ---------- delegated events ---------- */
  function findOrder(id) {
    if (LV.orders.detail && LV.orders.detail.order && LV.orders.detail.order.id === id) return LV.orders.detail.order;
    return ((S.data && S.data.state && S.data.state.orders) || []).find((o) => o.id === id);
  }
  async function run(fn) { S.busy = true; setBusy(true); try { await fn(); } catch (e) { toast(errText(e), 'err'); } finally { S.busy = false; setBusy(false); } }
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-live]'); if (!el) return;
    const act = el.dataset.live, id = el.dataset.id || '', arg = el.dataset.arg || '';
    e.preventDefault();
    if (act === 'openOrder') { S.route = parseRoute(); location.hash = '#/orders/' + id; return; }
    if (act === 'oFilter') { LV.orders.status = arg; LV.orders.page = 1; LV.orders.list = null; loadOrders(); return; }
    if (act === 'oPage') { const n = LV.orders.page + (+arg); if (n < 1) return; LV.orders.page = n; loadOrders(); return; }
    if (act === 'prodPick') { lvProdStore = id; render(); return; }
    if (act === 'storeEdit') {
      const b = (LV.stores || []).find((x) => x.id === id); if (!b) return;
      const v = window.prompt(L('رسم التوصيل بالدينار (مثال 3)', 'Delivery fee in LYD (e.g. 3)'), ((b.delivery_fee || 0) / 1000).toFixed(1));
      if (v === null) return;
      await run(async () => { await api2('/admin/stores/' + encodeURIComponent(id), 'PUT', { delivery_fee: Math.round((+v) * 1000) }); toast(L('تم تحديث الرسم', 'Fee updated'), 'ok'); await loadStores(); });
      return;
    }
    if (act === 'bizAssignOwner') {
      const b = (LV.stores || []).find((x) => x.id === id); if (!b) return;
      const q = window.prompt(L('ابحث عن مستخدم (اسم أو رقم)', 'Search user (name or number)'), '');
      if (q === null) return;
      await run(async () => {
        const r = await api('/users?search=' + encodeURIComponent(q) + '&limit=20', { method: 'GET' });
        const users = r.users || r.list || [];
        if (!users.length) { toast(L('لا نتائج', 'No results'), 'err'); return; }
        const lines = users.map((u, i) => (i + 1) + '. ' + (u.name || u.phone || u.id) + ' · ' + (u.phone || ''));
        const pick = window.prompt(L('اختر رقماً:', 'Pick a number:') + '\n' + lines.join('\n'), '1');
        if (pick === null) return;
        const idx = parseInt(pick, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= users.length) { toast(L('اختيار غير صالح', 'Invalid selection'), 'err'); return; }
        const uid2 = users[idx].id;
        await api('/businesses/' + encodeURIComponent(id), 'PUT', { owner_user_id: uid2 });
        toast(L('تم إسناد المالك', 'Owner assigned'), 'ok');
        await loadStores();
      });
      return;
    }
    if (act === 'storeOpen') { await run(async () => { await api2('/admin/stores/' + encodeURIComponent(id), 'PUT', { is_open: +arg }); await loadStores(); }); return; }
    if (act === 'storeSuspend') { await run(async () => { await api2('/admin/stores/' + encodeURIComponent(id), 'DELETE'); toast(L('تم إيقاف المتجر', 'Store suspended'), 'ok'); await loadStores(); }); return; }
    if (act === 'storeResume') { await run(async () => { await api2('/admin/stores/' + encodeURIComponent(id), 'PUT', { status: 'active', is_open: 1 }); toast(L('تم إعادة التفعيل', 'Store reactivated'), 'ok'); await loadStores(); }); return; }
    if (act === 'storeArchive') { await run(async () => { await api2('/admin/stores/' + encodeURIComponent(id), 'PUT', { status: 'archived' }); toast(L('تمت الأرشفة', 'Archived'), 'ok'); await loadStores(); await loadProducts(); render(); }); return; }
    if (act === 'storeUnarchive') { await run(async () => { await api2('/admin/stores/' + encodeURIComponent(id), 'PUT', { status: 'active' }); toast(L('تمت الاستعادة', 'Restored'), 'ok'); await loadStores(); await loadProducts(); render(); }); return; }
    if (act === 'storeShowArch') { lvShowArchived = !lvShowArchived; render(); return; }
    if (act === 'prodAvail') { await run(async () => { await api2('/admin/products/' + encodeURIComponent(id), 'PUT', { available: +arg }); await loadProducts(); render(); }); return; }
    if (act === 'prodSave') {
      const inp = document.querySelector('[data-live-price="' + (window.CSS ? CSS.escape(id) : id) + '"]');
      const v = inp ? +inp.value : NaN; if (!Number.isFinite(v) || v < 0) { toast(L('سعر غير صالح', 'Invalid price'), 'err'); return; }
      await run(async () => { await api2('/admin/products/' + encodeURIComponent(id), 'PUT', { price: Math.round(v * 1000) }); toast(L('تم حفظ السعر', 'Price saved'), 'ok'); await loadProducts(); render(); });
      return;
    }
    if (act === 'oAction') {
      const o = findOrder(id);
      if (arg === 'reject' || arg === 'cancel') {
        const reason = window.prompt(arg === 'reject' ? L('سبب رفض الطلب', 'Reason for rejecting the order') : L('سبب الإلغاء', 'Reason for cancelling'), '');
        if (reason === null) return;
        await run(async () => { await api2('/admin/orders/' + encodeURIComponent(id) + '/status', 'POST', { action: arg, reason: reason || '' }); toast(L('تم تحديث حالة الطلب', 'Order status updated'), 'ok'); await loadDetail(id); await loadOrders(); });
        return;
      }
      await run(async () => { await api2('/admin/orders/' + encodeURIComponent(id) + '/status', 'POST', { action: arg }); toast(L('تم تحديث حالة الطلب', 'Order status updated'), 'ok'); await loadDetail(id); await loadOrders(); });
      return;
    }
    if (act === 'oAssign') {
      await run(async () => { await api2('/admin/orders/' + encodeURIComponent(id) + '/assign', 'POST', { driver_id: arg }); toast(L('تم إسناد المندوب', 'Courier assigned'), 'ok'); await loadDetail(id); await loadOrders(); });
      return;
    }
    if (act === 'oVerifyPay') await run(async () => { await api2('/admin/orders/' + encodeURIComponent(id) + '/verify-payment', 'POST', {}); toast(L('تم اعتماد الدفع', 'Payment confirmed'), 'ok'); await loadDetail(id); await loadOrders(); });
    if (act === 'oRefund') await run(async () => { await api2('/admin/orders/' + encodeURIComponent(id) + '/refund', 'POST', {}); toast(L('تم الاسترداد إلى المحفظة', 'Refunded to wallet'), 'ok'); await loadDetail(id); await loadOrders(); });
    if (act === 'oRefundDone') await run(async () => { await api2('/admin/orders/' + encodeURIComponent(id) + '/complete-refund', 'POST', {}); toast(L('اكتمل الاسترداد', 'Refund completed'), 'ok'); await loadDetail(id); await loadOrders(); });
  });
  document.addEventListener('input', (e) => {
    const t = e.target; if (!t || !t.dataset || t.dataset.liveOrdq === undefined && !t.hasAttribute('data-live-ordq')) return;
    clearTimeout(window.__lvq);
    window.__lvq = setTimeout(() => { LV.orders.q = t.value.trim(); LV.orders.page = 1; LV.orders.list = null; loadOrders(); }, 350);
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-live]'); if (!f) return;
    e.preventDefault();
    const kind = f.dataset.live;
    const fd = new FormData(f);
    if (kind === 'storeAdd') {
      const body = { type: fd.get('type'), name_ar: String(fd.get('name_ar') || '').trim(), city: String(fd.get('city') || 'tri').trim(), owner_user_id: String(fd.get('owner_user_id') || ''), delivery_fee: Math.round((+(fd.get('delivery_fee') || 0)) * 1000), eta: String(fd.get('eta') || '30–45').trim() };
      await run(async () => { await api2('/admin/stores', 'POST', body); toast(L('تم إنشاء المتجر', 'Store created'), 'ok'); await loadStores(); await loadDrivers(); });
      return;
    }
    if (kind === 'prodAdd') {
      const body = { business_id: String(fd.get('business_id') || ''), name_ar: String(fd.get('name_ar') || '').trim(), name_en: String(fd.get('name_en') || '').trim(), price: Math.round((+(fd.get('price') || 0)) * 1000) };
      await run(async () => { await api2('/admin/products', 'POST', body); toast(L('تمت إضافة المنتج', 'Product added'), 'ok'); await loadProducts(); render(); });
      return;
    }
    if (kind === 'pushTest') {
      const body = { user_id: String(fd.get('user_id') || ''), title: String(fd.get('title') || ''), body: String(fd.get('body') || '') };
      await run(async () => { const r = await api2('/admin/push/test', 'POST', body); toast(r && r.ok ? L('تم الإرسال', 'Sent') : L('فشل', 'Failed'), r && r.ok ? 'ok' : 'err'); });
      return;
    }
    if (kind === 'settingsSave') {
      const body = {
        commission_pct: +(fd.get('commission_pct') || 0), courier_share_pct: +(fd.get('courier_share_pct') || 0), service_fee: Math.round((+(fd.get('service_fee') || 0)) * 1000),
        payment_methods: ['cash', 'bank', 'wal'].filter((k) => fd.get('pm_' + k)), cities: {},
      };
      for (const [k, c] of Object.entries((LV.settings && LV.settings.cities) || {})) {
        body.cities[k] = { on: fd.get('city_' + k + '_on') ? 1 : 0, base: Math.round((+(fd.get('city_' + k + '_base') || 0)) * 1000), km: Math.round((+(fd.get('city_' + k + '_km') || 0)) * 1000) };
      }
      await run(async () => { const r = await api2('/admin/settings', 'PUT', body); LV.settings = r.settings || LV.settings; toast(L('تم حفظ الإعدادات', 'Settings saved'), 'ok'); render(); });
    }
  });

  // Preload everything after login so the dashboard shows live numbers.
  const _loadPanel = window.loadPanel;
  window.loadPanel = async function (quiet) {
    await _loadPanel(quiet);
    if (S.boot !== 'app') return;
    const pg = parseRoute().page;
    if (pg === 'livemap') return; // live map polls its own data
    if (pg === 'dashboard' || pg === 'orders' || pg === 'payments') { loadOrders(); loadNotifs(); }
    else if (pg === 'businesses') { loadStores(); loadProducts(); }
    else if (pg === 'settings') { loadSettings(); }
    else if (pg === 'users') { loadD1Users(true); }
    else refreshAll();
  };
  if (S.boot === 'app') { const pg0 = parseRoute().page; if (pg0 !== 'livemap') refreshAll(); }
})();
