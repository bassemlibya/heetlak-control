'use strict';
/* HEETLAK CONTROL — Unified business management UI (stores, home businesses, Smart Shopper, join requests). */
(function () {
  var BZ = { tab: 'store', overview: null, list: null, listLoading: false, requests: null, smart: null, detail: null, smartDetail: null, filters: { status: '', city: '', q: '' } };
  window.BZ = BZ;

  var BZ_ST = {
    pending: ['warn', 'قيد المراجعة', 'Pending review'],
    needs_info: ['warn', 'بانتظار بيانات', 'Needs info'],
    active: ['ok', 'نشط', 'Active'],
    suspended: ['err', 'موقوف', 'Suspended'],
    rejected: ['err', 'مرفوض', 'Rejected'],
  };
  var BZ_KIND = {
    rest: ['مطعم', 'Restaurant'], groc: ['سوق', 'Grocery'], phar: ['صيدلية', 'Pharmacy'],
    ret: ['متجر', 'Store'], hb: ['عمل منزلي', 'Home business'],
  };
  var SM_ST = {
    NEW: ['warn', 'جديدة', 'New'], MERCHANT_REVIEW: ['warn', 'قيد المراجعة', 'Store review'], REJECTED: ['err', 'مرفوضة', 'Rejected'],
    ACCEPTED: ['ok', 'مقبولة', 'Accepted'], ESTIMATED_QUOTE_PENDING: ['warn', 'سعر تقديري بانتظار العميل', 'Estimate pending'],
    PREPARING: ['info', 'قيد التجهيز', 'Preparing'], CASHIER_REVIEW: ['info', 'مراجعة الكاشير', 'Cashier review'],
    FINAL_QUOTE_PENDING: ['warn', 'سعر نهائي بانتظار العميل', 'Final quote pending'], FINAL_QUOTE_APPROVED: ['ok', 'اعتمد العميل', 'Final approved'],
    PAYMENT_PENDING: ['warn', 'بانتظار الدفع', 'Payment pending'], PAYMENT_CONFIRMED: ['ok', 'تم الدفع', 'Payment confirmed'],
    READY_FOR_PICKUP: ['ok', 'جاهز للاستلام', 'Ready for pickup'], RIDER_ASSIGNING: ['info', 'إسناد مندوب', 'Assigning courier'],
    RIDER_OFFERED: ['info', 'عرض على مندوب', 'Offer sent'], RIDER_ASSIGNED: ['ok', 'مندوب معين', 'Courier assigned'],
    RIDER_REJECTED: ['warn', 'إعادة إسناد', 'Reassigning'], RIDER_ARRIVED_AT_STORE: ['ok', 'المندوب في المتجر', 'Courier at store'],
    PICKED_UP: ['ok', 'تم الاستلام', 'Picked up'], ON_THE_WAY: ['info', 'في الطريق', 'On the way'],
    ARRIVED_AT_CUSTOMER: ['ok', 'وصل للعميل', 'Arrived'], DELIVERED: ['ok', 'مُسلّمة', 'Delivered'], COMPLETED: ['ok', 'مكتملة', 'Completed'],
    CANCELLED: ['err', 'ملغاة', 'Cancelled'], PAYMENT_FAILED: ['err', 'فشل الدفع', 'Payment failed'],
    REFUND_PENDING: ['warn', 'بانتظار الاسترداد', 'Refund pending'], REFUNDED: ['ok', 'تم الاسترداد', 'Refunded'],
    new: ['warn', 'جديدة', 'New'], assigned: ['info', 'مُسندة', 'Assigned'], quoted: ['info', 'عرض سعر', 'Quoted'],
    approved: ['ok', 'موافق عليها', 'Approved'], purchased: ['ok', 'تم الشراء', 'Purchased'],
    delivering: ['info', 'قيد التوصيل', 'Delivering'], delivered: ['ok', 'مُسلّمة', 'Delivered'],
    cancelled: ['err', 'ملغاة', 'Cancelled'], disputed: ['err', 'نزاع', 'Disputed'],
  };

  function apiBz(path, method, body) { return api(path, { method: method || 'GET', body: body !== undefined ? JSON.stringify(body) : undefined }); }
  function kindLabel(t) { var k = BZ_KIND[t]; return k ? L(k[0], k[1]) : (t || '—'); }
  function stPill(st) { var x = BZ_ST[st] || ['', st || '—', st || '—']; return '<span class="pill ' + x[0] + '">' + esc(L(x[1], x[2])) + '</span>'; }

  function bzKpisHtml() {
    var k = BZ.overview || {};
    return kpiCard('store', 'info', String(k.total || 0), L('إجمالي الأنشطة', 'Total businesses'), L('نشطة', 'Active') + ': <b>' + (k.active || 0) + '</b>')
      + kpiCard('check', 'ok', String(k.active || 0), L('نشطة الآن', 'Active now'), L('موقوفة', 'Suspended') + ': <b>' + (k.suspended || 0) + '</b>')
      + kpiCard('clock', (k.pending || k.needs_info) ? 'warn' : '', String((k.pending || 0) + (k.needs_info || 0)), L('بانتظار المراجعة', 'Pending review'), L('طلبات انضمام', 'Join requests') + ': <b>' + (k.requests_pending || 0) + '</b>')
      + kpiCard('bike', '', String(k.smart_active || 0), L('طلبات المتسوق الذكي', 'Smart Shopper orders'), L('أعمال منزلية', 'Home businesses') + ': <b>' + (k.home || 0) + '</b>');
  }

  function bzTabsHtml() {
    var tabs = [['store', 'المتاجر والأنشطة', 'Stores & businesses'], ['home', 'الأعمال المنزلية', 'Home businesses'], ['smarts', 'المتسوق الذكي', 'Smart Shopper'], ['requests', 'طلبات الانضمام', 'Join requests']];
    return tabs.map(function (t) {
      return '<button class="chip ' + (BZ.tab === t[0] ? 'on' : '') + '" data-bz="tab" data-arg="' + t[0] + '">' + esc(L(t[1], t[2])) + '</button>';
    }).join('');
  }

  function bzListHtml() {
    var f = BZ.filters;
    var stOpts = [['', 'الكل', 'All']].concat(Object.keys(BZ_ST).map(function (k) { return [k, BZ_ST[k][1], BZ_ST[k][2]]; }));
    var filters = '<div class="card" style="margin-bottom:12px"><div class="row wrap" style="gap:8px;align-items:center">'
      + '<select class="input" data-bz-filter="status" style="width:auto">' + stOpts.map(function (o) { return '<option value="' + o[0] + '"' + (f.status === o[0] ? ' selected' : '') + '>' + esc(L(o[1], o[2])) + '</option>'; }).join('') + '</select>'
      + '<input class="input" data-bz-filter="city" placeholder="' + esc(L('المدينة (tri)', 'City (tri)')) + '" value="' + esc(f.city || '') + '" style="width:130px" dir="ltr">'
      + '<input class="input" data-bz-filter="q" placeholder="' + esc(L('ابحث باسم النشاط أو الهاتف', 'Search name or phone')) + '" value="' + esc(f.q || '') + '" style="flex:1;min-width:160px">'
      + '<button class="btn sm primary" data-bz="apply">' + icon('search', 15) + ' ' + L('بحث', 'Search') + '</button></div></div>';
    if (!BZ.list) return filters + '<div class="card"><div class="empty"><span class="spinner"></span></div></div>';
    if (!BZ.list.length) return filters + '<div class="card"><div class="empty">' + icon('store', 32) + '<span>' + L('لا أنشطة مطابقة.', 'No matching businesses.') + '</span></div></div>';
    var rows = BZ.list.map(function (b) {
      var openBtn = b.status === 'active' ? '<button class="btn sm ' + (b.is_open ? 'outline' : 'primary') + '" data-bz="toggleOpen" data-id="' + esc(b.id) + '" data-arg="' + (b.is_open ? 0 : 1) + '">' + (b.is_open ? L('إغلاق', 'Close') : L('فتح', 'Open')) + '</button>' : '';
      return '<tr><td><b>' + esc(L(b.name_ar, b.name_en || b.name_ar)) + '</b><span class="sub">' + esc(kindLabel(b.type)) + ' · ' + esc(b.city || '') + '</span></td>'
        + '<td>' + esc(b.owner_name || '—') + '<span class="sub" dir="ltr">' + esc(b.owner_phone || b.owner_email || '') + '</span></td>'
        + '<td class="num">' + (b.product_count || 0) + '</td><td class="num">' + (b.order_count || 0) + '</td><td class="num" dir="ltr">' + money(b.revenue || 0) + '</td>'
        + '<td>' + stPill(b.status) + '</td>'
        + '<td><div class="row" style="gap:6px"><button class="btn sm outline" data-bz="open" data-id="' + esc(b.id) + '">' + L('ملف', 'Profile') + '</button>' + openBtn + '</div></td></tr>';
    }).join('');
    return filters + '<div class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>' + L('النشاط', 'Business') + '</th><th>' + L('المالك', 'Owner') + '</th><th>' + L('المنتجات', 'Products') + '</th><th>' + L('الطلبات', 'Orders') + '</th><th>' + L('الإيراد', 'Revenue') + '</th><th>' + L('الحالة', 'Status') + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function bzDetailHtml() {
    var d = BZ.detail;
    if (!d) return '';
    if (d.loading) return '<div class="card"><div class="empty"><span class="spinner"></span></div></div>';
    var b = d.business || {}, owner = d.owner || {}, stats = d.stats || {};
    var actBtns = '';
    if (b.status === 'pending' || b.status === 'needs_info') actBtns += '<button class="btn sm ok" data-bz="review" data-id="' + esc(b.id) + '" data-arg="approve">' + L('اعتماد', 'Approve') + '</button>';
    if (b.status === 'suspended' || b.status === 'rejected') actBtns += '<button class="btn sm ok" data-bz="review" data-id="' + esc(b.id) + '" data-arg="reactivate">' + L('إعادة تفعيل', 'Reactivate') + '</button>';
    if (b.status === 'active') actBtns += '<button class="btn sm danger" data-bz="review" data-id="' + esc(b.id) + '" data-arg="suspend">' + L('إيقاف', 'Suspend') + '</button>';
    if (b.status !== 'needs_info') actBtns += '<button class="btn sm outline" data-bz="review" data-id="' + esc(b.id) + '" data-arg="needs_info">' + L('طلب بيانات', 'Request info') + '</button>';
    var infoRows = [
      [L('المالك', 'Owner'), esc(owner.name || '—') + (owner.phone ? ' · ' + esc(owner.phone) : '') + (owner.email ? ' · ' + esc(owner.email) : '')],
      [L('الهاتف', 'Phone'), esc(b.phone || '—')],
      [L('المدينة', 'City'), esc(b.city || '—')],
      [L('العنوان', 'Address'), esc(b.address || '—')],
      [L('ساعات العمل', 'Hours'), esc(b.hours || '—')],
      [L('رسم التوصيل', 'Delivery fee'), money(b.delivery_fee || 0)],
      [L('وقت التجهيز', 'ETA'), esc(b.eta || '—')],
      [L('التقييم', 'Rating'), String(stats.rating || 0)],
      [L('الطلبات المكتملة', 'Delivered orders'), String(stats.delivered_orders || 0)],
      [L('إجمالي المبيعات', 'Gross'), money(stats.gross || 0)],
      [L('العمولات', 'Commission'), money(stats.commission || 0)],
    ].map(function (r) { return '<div class="kv-row"><span>' + r[0] + '</span><span dir="auto">' + r[1] + '</span></div>'; }).join('');
    var opsForm = '<form data-bz-form="ops" data-id="' + esc(b.id) + '" class="card" style="margin-top:12px"><div class="card-head"><h3>' + L('التشغيل والعمولات والطاقة', 'Operations, commission & capacity') + '</h3></div>'
      + '<div class="input-group c3">'
      + '<label class="field"><span>' + L('عمولة المنصة % (فارغ = عام)', 'Platform commission % (blank = global)') + '</span><input class="input num" name="commission_pct" type="number" min="0" max="100" value="' + (b.commission_pct == null ? '' : esc(b.commission_pct)) + '"></label>'
      + '<label class="field"><span>' + L('الطاقة اليومية (فارغ = بلا حد)', 'Daily capacity (blank = unlimited)') + '</span><input class="input num" name="daily_capacity" type="number" min="0" value="' + (b.daily_capacity == null ? '' : esc(b.daily_capacity)) + '"></label>'
      + '<label class="field"><span>' + L('مدة التحضير (دقيقة)', 'Prep time (min)') + '</span><input class="input num" name="prep_time_min" type="number" min="0" value="' + esc(b.prep_time_min || 0) + '"></label>'
      + '</div><div class="input-group c3">'
      + '<label class="field"><span>' + L('رسم التوصيل (د.ل)', 'Delivery fee (LYD)') + '</span><input class="input num" name="delivery_fee" type="number" min="0" step="0.5" value="' + ((b.delivery_fee || 0) / 1000).toFixed(3) + '"></label>'
      + '<label class="field"><span>' + L('مدة التحضير التقريبية', 'ETA') + '</span><input class="input" name="eta" value="' + esc(b.eta || '') + '"></label>'
      + '<label class="field"><span>' + L('التصنيف', 'Category') + '</span><input class="input" name="category" value="' + esc(b.category || '') + '"></label>'
      + '</div>'
      + '<div class="card-head" style="margin-top:8px"><h3>' + L('الوصف', 'Description') + '</h3></div><textarea class="input" name="description" rows="2">' + esc(b.description || '') + '</textarea>'
      + '<div class="chips" style="margin-top:8px"><label class="switch"><input type="checkbox" name="is_open" ' + (b.is_open ? 'checked' : '') + '> ' + L('المتجر مفتوح', 'Store open') + '</label><label class="switch"><input type="checkbox" name="orders_open" ' + (b.orders_open ? 'checked' : '') + '> ' + L('استقبال الطلبات', 'Accepting orders') + '</label></div>'
      + '<button class="btn primary" type="submit" style="margin-top:10px;width:auto">' + icon('check', 16) + ' ' + L('حفظ التشغيل', 'Save operations') + '</button></form>';
    var prodRows = (d.products || []).map(function (p) {
      return '<tr><td>' + esc(L(p.name_ar, p.name_en || p.name_ar)) + '</td><td><input class="input num" style="width:110px" type="number" min="0" step="0.5" value="' + ((p.price || 0) / 1000).toFixed(3) + '" data-bz-price="' + esc(p.id) + '"></td>'
        + '<td><button class="chip ' + (p.available ? 'on' : '') + '" data-bz="prodAvail" data-id="' + esc(p.id) + '" data-arg="' + (p.available ? 0 : 1) + '">' + (p.available ? L('متاح', 'Available') : L('موقوف', 'Disabled')) + '</button></td>'
        + '<td><button class="btn sm outline" data-bz="prodSave" data-id="' + esc(p.id) + '">' + L('حفظ السعر', 'Save price') + '</button></td></tr>';
    }).join('');
    var prodAdd = '<form data-bz-form="prod" data-id="' + esc(b.id) + '" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">'
      + '<input class="input" name="name_ar" placeholder="' + esc(L('اسم المنتج', 'Product name')) + '" style="flex:2;min-width:150px" required>'
      + '<input class="input num" name="price" type="number" min="0" step="0.5" placeholder="' + esc(L('السعر', 'Price')) + '" style="width:110px" required>'
      + '<button class="btn primary" type="submit" style="width:auto">' + icon('plus', 15) + ' ' + L('إضافة منتج', 'Add product') + '</button></form>';
    var ordersRows = (d.orders || []).map(function (o) { return '<tr><td class="num" dir="ltr">#' + esc(o.id) + '</td><td>' + esc(o.status) + '</td><td class="num" dir="ltr">' + money(o.total || 0) + '</td><td class="num">' + fmtDT(o.created_at) + '</td></tr>'; }).join('');
    var areasRows = (d.service_areas || []).map(function (a) { return '<tr><td>' + esc(a.city || '') + '</td><td>' + esc(a.area || '') + '</td><td class="num">' + money(a.fee || 0) + '</td><td><button class="btn sm danger" data-bz="areaDel" data-id="' + esc(a.id) + '">' + L('حذف', 'Delete') + '</button></td></tr>'; }).join('');
    var staffRows = (d.staff || []).map(function (s) { return '<tr><td>' + esc(s.name || s.user_id) + '</td><td>' + esc(s.position || '') + '</td><td>' + esc(s.status || '') + '</td></tr>'; }).join('');
    var docsRows = (d.documents || []).map(function (x) { return '<tr><td>' + esc(x.type || '') + '</td><td>' + esc(x.status || '') + '</td><td class="num">' + fmtDT(x.created_at) + '</td></tr>'; }).join('');
    return '<div class="card" style="margin-bottom:12px"><div class="row wrap" style="justify-content:space-between;gap:8px"><button class="btn sm outline" data-bz="close">' + L('رجوع', 'Back') + '</button><div class="row wrap" style="gap:6px">' + actBtns + '</div></div>'
      + '<div class="page-head" style="margin:10px 0 0"><div class="grow"><h2>' + esc(L(b.name_ar, b.name_en || b.name_ar)) + '</h2><p>' + esc(kindLabel(b.type)) + ' · ' + esc(b.city || '') + ' · ' + stPill(b.status) + '</p></div></div>'
      + (b.review_note ? '<div class="note" style="margin-top:8px">' + L('ملاحظة المراجعة', 'Review note') + ': ' + esc(b.review_note) + '</div>' : '')
      + '<div class="kv" style="margin-top:10px">' + infoRows + '</div></div>'
      + opsForm
      + '<div class="card" style="margin-top:12px"><div class="card-head"><h3>' + L('المنتجات', 'Products') + '</h3></div>' + (prodRows ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>' + L('المنتج', 'Product') + '</th><th>' + L('السعر (د.ل)', 'Price (LYD)') + '</th><th>' + L('الحالة', 'Status') + '</th><th></th></tr></thead><tbody>' + prodRows + '</tbody></table></div>' : '<div class="empty">' + L('لا منتجات.', 'No products.') + '</div>') + prodAdd + '</div>'
      + '<div class="card" style="margin-top:12px"><div class="card-head"><h3>' + L('مناطق الخدمة', 'Service areas') + '</h3><button class="btn sm outline" data-bz="areaAdd" data-id="' + esc(b.id) + '">' + icon('plus', 14) + ' ' + L('إضافة منطقة', 'Add area') + '</button></div>' + (areasRows ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>' + L('المدينة', 'City') + '</th><th>' + L('المنطقة', 'Area') + '</th><th>' + L('الرسم', 'Fee') + '</th><th></th></tr></thead><tbody>' + areasRows + '</tbody></table></div>' : '<div class="empty">' + L('لا مناطق خدمة.', 'No service areas.') + '</div>') + '</div>'
      + '<div class="grid g2" style="margin-top:12px"><div class="card"><div class="card-head"><h3>' + L('آخر الطلبات', 'Recent orders') + '</h3></div>' + (ordersRows ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>' + L('الحالة', 'Status') + '</th><th>' + L('الإجمالي', 'Total') + '</th><th>' + L('الوقت', 'Time') + '</th></tr></thead><tbody>' + ordersRows + '</tbody></table></div>' : '<div class="empty">' + L('لا طلبات.', 'No orders.') + '</div>') + '</div>'
      + '<div class="card"><div class="card-head"><h3>' + L('الموظفون', 'Staff') + '</h3></div>' + (staffRows ? '<div class="table-wrap"><table class="tbl"><tbody>' + staffRows + '</tbody></table></div>' : '<div class="empty">' + L('لا موظفون.', 'No staff.') + '</div>') + '<div class="card-head" style="margin-top:10px"><h3>' + L('المستندات', 'Documents') + '</h3></div>' + (docsRows ? '<div class="table-wrap"><table class="tbl"><tbody>' + docsRows + '</tbody></table></div>' : '<div class="empty">' + L('لا مستندات.', 'No documents.') + '</div>') + '</div></div>';
  }

  function bzRequestsHtml() {
    if (!BZ.requests) return '<div class="card"><div class="empty"><span class="spinner"></span></div></div>';
    var head = '<div class="row wrap" style="justify-content:space-between;margin-bottom:10px"><span class="muted">' + L('مراجعة طلبات الانضمام واعتمادها.', 'Review and approve join requests.') + '</span><button class="btn sm outline" data-bz="reqReload">' + icon('refresh', 15) + ' ' + L('تحديث', 'Refresh') + '</button></div>';
    if (!BZ.requests.length) return head + '<div class="card"><div class="empty">' + icon('users', 32) + '<span>' + L('لا طلبات انضمام.', 'No join requests.') + '</span></div></div>';
    var rows = BZ.requests.map(function (r) {
      var cls = r.status === 'approved' ? 'ok' : (r.status === 'rejected' ? 'err' : 'warn');
      return '<div class="card" style="margin-bottom:10px"><div class="row wrap" style="justify-content:space-between;gap:8px"><div><b>' + esc(r.name_ar) + '</b> <span class="pill ' + cls + '">' + esc(r.status) + '</span>'
        + '<div class="muted" style="font-size:12px">' + esc(kindLabel(r.type)) + ' · ' + esc(r.city || '') + ' · ' + esc(r.phone || '') + ' · ' + esc(r.owner_name || '') + '</div>'
        + (r.description ? '<div class="muted" style="font-size:12px;margin-top:4px">' + esc(r.description) + '</div>' : '')
        + (r.review_note ? '<div class="note" style="margin-top:6px">' + esc(r.review_note) + '</div>' : '') + '</div>'
        + '<div class="row wrap" style="gap:6px">' + (r.status !== 'approved' && r.status !== 'rejected' ? '<button class="btn sm ok" data-bz="reqReview" data-id="' + esc(r.id) + '" data-arg="approve">' + L('اعتماد', 'Approve') + '</button><button class="btn sm outline" data-bz="reqReview" data-id="' + esc(r.id) + '" data-arg="needs_info">' + L('طلب بيانات', 'Request info') + '</button><button class="btn sm danger" data-bz="reqReview" data-id="' + esc(r.id) + '" data-arg="reject">' + L('رفض', 'Reject') + '</button>' : '') + '</div></div></div>';
    }).join('');
    return head + rows;
  }

  function bzSmartHtml() {
    if (BZ.smartDetail) return bzSmartDetailHtml();
    if (!BZ.smart) return '<div class="card"><div class="empty"><span class="spinner"></span></div></div>';
    var head = '<div class="row wrap" style="justify-content:space-between;margin-bottom:10px"><span class="muted">' + L('القوائم والفواتير والمشتريات والتسويات. الفاتورة التقديرية ليست نهائية.', 'Lists, invoices, purchases and settlement. An estimate is not a final invoice.') + '</span><div class="row" style="gap:6px"><button class="btn sm primary" data-bz="smartNew">' + icon('plus', 15) + ' ' + L('طلب جديد', 'New order') + '</button><button class="btn sm outline" data-bz="smartReload">' + icon('refresh', 15) + ' ' + L('تحديث', 'Refresh') + '</button></div></div>';
    if (!BZ.smart.length) return head + '<div class="card"><div class="empty">' + icon('bike', 32) + '<span>' + L('لا طلبات تسوق ذكي.', 'No Smart Shopper orders.') + '</span></div></div>';
    var rows = BZ.smart.map(function (o) {
      var st = SM_ST[o.status] || ['', o.status, o.status];
      return '<tr><td class="num" dir="ltr"><b>' + esc(o.id) + '</b></td><td>' + esc(o.customer_name || '—') + '<span class="sub" dir="ltr">' + esc(o.customer_phone || '') + '</span></td><td style="max-width:220px;font-size:12px">' + esc((o.list_text || '').slice(0, 80)) + '</td><td>' + esc(o.assigned_driver_name || '—') + '</td><td><span class="pill ' + st[0] + '">' + esc(L(st[1], st[2])) + '</span></td><td><button class="btn sm outline" data-bz="smartOpen" data-id="' + esc(o.id) + '">' + L('فتح', 'Open') + '</button></td></tr>';
    }).join('');
    return head + '<div class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>' + L('العميل', 'Customer') + '</th><th>' + L('القائمة', 'List') + '</th><th>' + L('المندوب', 'Courier') + '</th><th>' + L('الحالة', 'Status') + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function bzSmartDetailHtml() {
    var d = BZ.smartDetail;
    if (!d || d.loading) return '<div class="card"><div class="empty"><span class="spinner"></span></div></div>';
    var o = d.order || {};
    var st = SM_ST[o.status] || ['', o.status, o.status];
    var quotesRows = (d.quotes || []).map(function (q) {
      var qs = q.status === 'approved' ? 'ok' : (q.status === 'rejected' ? 'err' : 'warn');
      var acts = q.status === 'pending' ? '<button class="btn sm ok" data-bz="quoteApprove" data-id="' + esc(o.id) + '" data-qid="' + esc(q.id) + '">' + L('موافقة العميل', 'Client approves') + '</button><button class="btn sm danger" data-bz="quoteReject" data-id="' + esc(o.id) + '" data-qid="' + esc(q.id) + '">' + L('رفض', 'Reject') + '</button>' : '';
      return '<tr><td class="num" dir="ltr">' + esc(q.id) + '</td><td class="num">' + money(q.subtotal || 0) + '</td><td class="num">' + money(q.delivery_fee || 0) + '</td><td class="num">' + money(q.service_fee || 0) + '</td><td class="num"><b>' + money(q.total || 0) + '</b></td><td><span class="pill ' + qs + '">' + esc(q.status) + '</span></td><td>' + acts + '</td></tr>';
    }).join('');
    var recRows = (d.receipts || []).map(function (r) { return '<tr><td class="num" dir="ltr">' + esc(r.id) + '</td><td class="num">' + money(r.final_total || 0) + '</td><td>' + esc(r.note || '') + '</td><td class="num">' + fmtDT(r.created_at) + '</td></tr>'; }).join('');
    var statusBtns = '<button class="btn sm outline" data-bz="smartStatus" data-id="' + esc(o.id) + '" data-arg="delivering">' + L('قيد التوصيل', 'Delivering') + '</button><button class="btn sm ok" data-bz="smartStatus" data-id="' + esc(o.id) + '" data-arg="delivered">' + L('تم التسليم', 'Delivered') + '</button><button class="btn sm danger" data-bz="smartStatus" data-id="' + esc(o.id) + '" data-arg="cancelled">' + L('إلغاء', 'Cancel') + '</button>';
    return '<div class="card" style="margin-bottom:12px"><div class="row wrap" style="justify-content:space-between;gap:8px"><button class="btn sm outline" data-bz="smartClose">' + L('رجوع', 'Back') + '</button><div class="row wrap" style="gap:6px"><button class="btn sm primary" data-bz="smartAssign" data-id="' + esc(o.id) + '">' + L('تعيين مندوب', 'Assign courier') + '</button><button class="btn sm primary" data-bz="smartQuote" data-id="' + esc(o.id) + '">' + L('عرض سعر تقديري', 'Estimated quote') + '</button><button class="btn sm primary" data-bz="smartReceipt" data-id="' + esc(o.id) + '">' + L('فاتورة نهائية', 'Final receipt') + '</button></div></div>'
      + '<div class="page-head" style="margin:10px 0 0"><div class="grow"><h2>' + L('طلب تسوق', 'Smart order') + ' <span class="num" dir="ltr">' + esc(o.id) + '</span></h2><p><span class="pill ' + st[0] + '">' + esc(L(st[1], st[2])) + '</span> · ' + esc(o.customer_name || '') + ' · ' + esc(o.customer_phone || '') + ' · ' + esc(o.area || '') + '</p></div></div>'
      + '<div class="note" style="margin-top:8px"><b>' + L('قائمة المشتريات', 'Shopping list') + ':</b> ' + esc(o.list_text || '—') + '</div>'
      + '<div class="row wrap" style="gap:6px;margin-top:10px">' + statusBtns + '<button class="btn sm outline" data-bz="smartDispute" data-id="' + esc(o.id) + '">' + L('تسجيل نزاع', 'Record dispute') + '</button></div>'
      + '<div class="card-head" style="margin-top:12px"><h3>' + L('عروض الأسعار (تقديرية)', 'Quotes (estimated)') + '</h3></div>' + (quotesRows ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>' + L('المشتريات', 'Items') + '</th><th>' + L('التوصيل', 'Delivery') + '</th><th>' + L('الخدمة', 'Service') + '</th><th>' + L('الإجمالي', 'Total') + '</th><th>' + L('الحالة', 'Status') + '</th><th></th></tr></thead><tbody>' + quotesRows + '</tbody></table></div>' : '<div class="empty">' + L('لا عروض بعد.', 'No quotes yet.') + '</div>')
      + '<div class="card-head" style="margin-top:12px"><h3>' + L('الفواتير النهائية والإثباتات', 'Final receipts & proof') + '</h3></div>' + (recRows ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>' + L('الإجمالي النهائي', 'Final total') + '</th><th>' + L('ملاحظة', 'Note') + '</th><th>' + L('الوقت', 'Time') + '</th></tr></thead><tbody>' + recRows + '</tbody></table></div>' : '<div class="empty">' + L('لا فواتير نهائية بعد.', 'No final receipts yet.') + '</div>')
      + '</div>';
  }

  function bzBodyHtml() {
    if (BZ.tab === 'requests') return bzRequestsHtml();
    if (BZ.tab === 'smarts') return bzSmartHtml();
    if (BZ.detail) return bzDetailHtml();
    return bzListHtml();
  }

  function updateBizUI() {
    if (S.boot !== 'app' || parseRoute().page !== 'businesses') return;
    var k = document.getElementById('bzKpis'); if (k) k.innerHTML = bzKpisHtml();
    var t = document.getElementById('bzTabs'); if (t) t.innerHTML = bzTabsHtml();
    var b = document.getElementById('bzBody'); if (b) b.innerHTML = bzBodyHtml();
  }

  async function loadOverview() {
    try { var r = await apiBz('/admin/business/overview'); BZ.overview = r.kpis || null; } catch (e) { BZ.overview = BZ.overview || null; }
    updateBizUI();
  }
  async function loadList() {
    if (BZ.listLoading) return; BZ.listLoading = true;
    try {
      var qs = new URLSearchParams();
      qs.set('kind', BZ.tab === 'home' ? 'home' : 'store');
      if (BZ.filters.status) qs.set('status', BZ.filters.status);
      if (BZ.filters.city) qs.set('city', BZ.filters.city);
      if (BZ.filters.q) qs.set('q', BZ.filters.q);
      var r = await apiBz('/admin/business/list?' + qs.toString());
      BZ.list = r.businesses || [];
    } catch (e) { BZ.list = []; showToast(errText(e), 'err'); }
    BZ.listLoading = false;
    updateBizUI();
  }
  async function loadRequests() {
    try { var r = await apiBz('/admin/business/requests'); BZ.requests = r.requests || []; } catch (e) { BZ.requests = []; showToast(errText(e), 'err'); }
    updateBizUI();
  }
  async function loadSmart() {
    try { var r = await apiBz('/admin/smart/orders'); BZ.smart = r.orders || []; } catch (e) { BZ.smart = []; showToast(errText(e), 'err'); }
    updateBizUI();
  }
  async function loadDetail(id) {
    BZ.detail = { loading: true }; updateBizUI();
    try { BZ.detail = await apiBz('/admin/business/' + encodeURIComponent(id) + '/profile'); } catch (e) { showToast(errText(e), 'err'); BZ.detail = null; }
    updateBizUI();
  }
  async function loadSmartDetail(id) {
    BZ.smartDetail = { loading: true }; updateBizUI();
    try { BZ.smartDetail = await apiBz('/admin/smart/orders/' + encodeURIComponent(id)); } catch (e) { showToast(errText(e), 'err'); BZ.smartDetail = null; }
    updateBizUI();
  }

  function reloadCurrent() {
    loadOverview();
    if (BZ.tab === 'requests') { BZ.requests = null; loadRequests(); }
    else if (BZ.tab === 'smarts') { BZ.smart = null; loadSmart(); }
    else { BZ.list = null; loadList(); }
  }

  window.pageBusinesses = function () {
    if (!BZ.overview) loadOverview();
    if (BZ.tab === 'requests' && !BZ.requests) loadRequests();
    if (BZ.tab === 'smarts' && !BZ.smart && !BZ.smartDetail) loadSmart();
    if ((BZ.tab === 'store' || BZ.tab === 'home') && !BZ.list && !BZ.listLoading) loadList();
    return '<div class="page-head"><div class="grow"><h2>' + L('إدارة الأنشطة التجارية', 'Business management') + '</h2><p>' + L('المتاجر والأعمال المنزلية والمتسوق الذكي وطلبات الانضمام من مكان واحد.', 'Stores, home businesses, Smart Shopper and join requests in one place.') + '</p></div><button class="btn sm outline" data-bz="refresh">' + icon('refresh', 15) + ' ' + L('تحديث', 'Refresh') + '</button></div>'
      + '<div id="bzKpis" class="grid g4" style="margin-bottom:12px">' + bzKpisHtml() + '</div>'
      + '<div id="bzTabs" class="row wrap" style="gap:6px;margin-bottom:12px">' + bzTabsHtml() + '</div>'
      + '<div id="bzBody">' + bzBodyHtml() + '</div>';
  };

  document.addEventListener('click', async function (e) {
    var el = e.target.closest('[data-bz]'); if (!el) return;
    var act = el.dataset.bz, id = el.dataset.id || '', arg = el.dataset.arg || '', qid = el.dataset.qid || '';
    if (parseRoute().page !== 'businesses') return;
    if (act === 'tab') { e.preventDefault(); BZ.tab = arg; BZ.detail = null; BZ.smartDetail = null; updateBizUI(); if (arg === 'requests' && !BZ.requests) loadRequests(); if (arg === 'smarts' && !BZ.smart) loadSmart(); if ((arg === 'store' || arg === 'home') && !BZ.list) loadList(); return; }
    if (act === 'refresh') { e.preventDefault(); BZ.detail = null; BZ.smartDetail = null; reloadCurrent(); return; }
    if (act === 'apply') {
      e.preventDefault();
      var body = document.getElementById('bzBody');
      if (body) {
        var st = body.querySelector('[data-bz-filter="status"]'), ct = body.querySelector('[data-bz-filter="city"]'), qq = body.querySelector('[data-bz-filter="q"]');
        BZ.filters = { status: st ? st.value : '', city: ct ? ct.value.trim() : '', q: qq ? qq.value.trim() : '' };
      }
      BZ.list = null; loadList(); return;
    }
    if (act === 'open') { await loadDetail(id); return; }
    if (act === 'close') { BZ.detail = null; updateBizUI(); if (!BZ.list) loadList(); return; }
    if (act === 'toggleOpen') { try { await apiBz('/admin/business/' + encodeURIComponent(id) + '/ops', 'POST', { is_open: arg === '1' }); showToast(L('تم', 'Done'), 'ok'); BZ.list = null; loadList(); } catch (err) { showToast(errText(err), 'err'); } return; }
    if (act === 'review') {
      var reason = '';
      if (arg === 'suspend' || arg === 'reject' || arg === 'needs_info') { reason = window.prompt(L('السبب / الملاحظة', 'Reason / note'), ''); if (reason === null) return; }
      try { await apiBz('/admin/business/' + encodeURIComponent(id) + '/review', 'POST', { action: arg, reason: reason || '' }); showToast(L('تم', 'Done'), 'ok'); BZ.list = null; loadOverview(); loadList(); if (BZ.detail && BZ.detail.business) loadDetail(id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'reqReview') {
      var note = '';
      if (arg !== 'approve') { note = window.prompt(L('الملاحظة', 'Note'), ''); if (note === null) return; }
      try { await apiBz('/admin/business/requests/' + encodeURIComponent(id) + '/review', 'POST', { action: arg, note: note || '' }); showToast(L('تم', 'Done'), 'ok'); BZ.requests = null; loadRequests(); loadOverview(); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'reqReload') { BZ.requests = null; loadRequests(); return; }
    if (act === 'areaAdd') {
      var city = window.prompt(L('المدينة', 'City'), 'tri'); if (city === null) return;
      var area = window.prompt(L('المنطقة', 'Area'), ''); if (area === null) return;
      var fee = window.prompt(L('رسوم التوصيل (د.ل)', 'Delivery fee (LYD)'), '0'); if (fee === null) return;
      try { await apiBz('/admin/business/' + encodeURIComponent(id) + '/service-areas', 'POST', { city: city, area: area, fee: Math.round((+(fee) || 0) * 1000) }); showToast(L('تمت الإضافة', 'Added'), 'ok'); loadDetail(BZ.detail && BZ.detail.business ? BZ.detail.business.id : id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'areaDel') {
      try { await apiBz('/admin/business/service-areas/' + encodeURIComponent(id), 'DELETE'); showToast(L('تم', 'Done'), 'ok'); loadDetail(BZ.detail && BZ.detail.business ? BZ.detail.business.id : ''); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'prodAvail') {
      try { await apiBz('/admin/products/' + encodeURIComponent(id), 'PUT', { available: +arg }); showToast(L('تم', 'Done'), 'ok'); loadDetail(BZ.detail && BZ.detail.business ? BZ.detail.business.id : ''); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'prodSave') {
      var inp = document.querySelector('[data-bz-price="' + (window.CSS ? CSS.escape(id) : id) + '"]');
      var v = inp ? +inp.value : NaN; if (!isFinite(v) || v < 0) { showToast(L('سعر غير صالح', 'Invalid price'), 'err'); return; }
      try { await apiBz('/admin/products/' + encodeURIComponent(id), 'PUT', { price: Math.round(v * 1000) }); showToast(L('تم حفظ السعر', 'Price saved'), 'ok'); loadDetail(BZ.detail && BZ.detail.business ? BZ.detail.business.id : ''); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'smartReload') { BZ.smart = null; loadSmart(); return; }
    if (act === 'smartOpen') { await loadSmartDetail(id); return; }
    if (act === 'smartClose') { BZ.smartDetail = null; updateBizUI(); BZ.smart = null; loadSmart(); return; }
    if (act === 'smartNew') {
      var list = window.prompt(L('اكتب قائمة المشتريات', 'Write the shopping list'), ''); if (!list) return;
      var nm = window.prompt(L('اسم العميل', 'Customer name'), '') || '';
      var ph = window.prompt(L('هاتف العميل', 'Customer phone'), '') || '';
      var ct2 = window.prompt(L('المدينة', 'City'), 'tri') || 'tri';
      var ar = window.prompt(L('المنطقة', 'Area'), '') || '';
      try { await apiBz('/admin/smart/orders', 'POST', { list_text: list, customer_name: nm, customer_phone: ph, city: ct2, area: ar }); showToast(L('تم إنشاء الطلب', 'Order created'), 'ok'); BZ.smart = null; loadSmart(); loadOverview(); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'smartAssign') {
      try {
        var r = await apiBz('/admin/drivers');
        var users = (r.drivers || []).map(function (d) { return { id: d.id || d.user_id, name: d.name || d.phone || '' }; });
        if (!users.length) { showToast(L('لا مندوبون متاحون', 'No couriers available'), 'err'); return; }
        var lines = users.map(function (u, i) { return (i + 1) + '. ' + u.name; });
        var pick = window.prompt(L('اختر رقماً:', 'Pick a number:') + '\n' + lines.join('\n'), '1'); if (pick === null) return;
        var idx = parseInt(pick, 10) - 1; if (isNaN(idx) || idx < 0 || idx >= users.length) { showToast(L('اختيار غير صالح', 'Invalid selection'), 'err'); return; }
        await apiBz('/admin/smart/orders/' + encodeURIComponent(id) + '/assign', 'POST', { driver_id: users[idx].id });
        showToast(L('تم التعيين', 'Assigned'), 'ok'); loadSmartDetail(id);
      } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'smartQuote') {
      var sub = window.prompt(L('إجمالي المشتريات التقديري (د.ل)', 'Estimated items total (LYD)'), '0'); if (sub === null) return;
      var df = window.prompt(L('رسوم التوصيل (د.ل)', 'Delivery fee (LYD)'), '0') || '0';
      var sf = window.prompt(L('رسوم الخدمة (د.ل)', 'Service fee (LYD)'), '0') || '0';
      var note = window.prompt(L('ملاحظة (اختياري)', 'Note (optional)'), '') || '';
      var subM = Math.round((+(sub) || 0) * 1000), dfM = Math.round((+(df) || 0) * 1000), sfM = Math.round((+(sf) || 0) * 1000);
      try { await apiBz('/admin/smart/orders/' + encodeURIComponent(id) + '/quote', 'POST', { subtotal: subM, delivery_fee: dfM, service_fee: sfM, total: subM + dfM + sfM, note: note }); showToast(L('تم إنشاء عرض السعر', 'Quote created'), 'ok'); loadSmartDetail(id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'quoteApprove' || act === 'quoteReject') {
      var ok = await confirmBox(L('تأكيد قرار العميل', 'Confirm client decision'), act === 'quoteApprove' ? L('العميل وافق على العرض التقديري.', 'The client approved the estimated quote.') : L('العميل رفض العرض التقديري.', 'The client rejected the estimated quote.'), L('تأكيد', 'Confirm'), act === 'quoteReject');
      if (!ok) return;
      try { await apiBz('/admin/smart/orders/' + encodeURIComponent(id) + '/quote-review', 'POST', { quote_id: qid, action: act === 'quoteApprove' ? 'approve' : 'reject' }); showToast(L('تم', 'Done'), 'ok'); loadSmartDetail(id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'smartReceipt') {
      var ft = window.prompt(L('الإجمالي النهائي (د.ل)', 'Final total (LYD)'), '0'); if (ft === null) return;
      var rn = window.prompt(L('ملاحظة / رابط الإيصال (اختياري)', 'Note / receipt link (optional)'), '') || '';
      try { await apiBz('/admin/smart/orders/' + encodeURIComponent(id) + '/receipt', 'POST', { final_total: Math.round((+(ft) || 0) * 1000), note: rn }); showToast(L('تم تسجيل الفاتورة النهائية', 'Final receipt saved'), 'ok'); loadSmartDetail(id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'smartStatus') {
      if (arg === 'cancelled' && !(await confirmBox(L('إلغاء الطلب؟', 'Cancel order?'), '', L('إلغاء', 'Cancel'), true))) return;
      try { await apiBz('/admin/smart/orders/' + encodeURIComponent(id) + '/status', 'POST', { status: arg }); showToast(L('تم', 'Done'), 'ok'); loadSmartDetail(id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
    if (act === 'smartDispute') {
      var dn = window.prompt(L('تفاصيل النزاع', 'Dispute details'), ''); if (dn === null) return;
      try { await apiBz('/admin/smart/orders/' + encodeURIComponent(id) + '/dispute', 'POST', { note: dn }); showToast(L('تم تسجيل النزاع', 'Dispute recorded'), 'ok'); loadSmartDetail(id); } catch (err) { showToast(errText(err), 'err'); }
      return;
    }
  });

  document.addEventListener('submit', async function (e) {
    var f = e.target.closest('form[data-bz-form]'); if (!f) return;
    e.preventDefault();
    var kind = f.dataset.bzForm, id = f.dataset.id;
    var fd = new FormData(f);
    if (kind === 'ops') {
      var body = {
        commission_pct: fd.get('commission_pct') === '' ? null : +fd.get('commission_pct'),
        daily_capacity: fd.get('daily_capacity') === '' ? null : +fd.get('daily_capacity'),
        prep_time_min: +(fd.get('prep_time_min') || 0),
        delivery_fee: Math.round((+(fd.get('delivery_fee') || 0)) * 1000),
        eta: String(fd.get('eta') || ''),
        category: String(fd.get('category') || ''),
        description: String(fd.get('description') || ''),
        is_open: f.querySelector('[name=is_open]').checked,
        orders_open: f.querySelector('[name=orders_open]').checked,
      };
      try { await apiBz('/admin/business/' + encodeURIComponent(id) + '/ops', 'POST', body); showToast(L('تم الحفظ', 'Saved'), 'ok'); loadDetail(id); loadOverview(); } catch (err) { showToast(errText(err), 'err'); }
    } else if (kind === 'prod') {
      var body2 = { business_id: id, name_ar: String(fd.get('name_ar') || '').trim(), price: Math.round((+(fd.get('price') || 0)) * 1000) };
      try { await apiBz('/admin/products', 'POST', body2); showToast(L('تمت الإضافة', 'Added'), 'ok'); loadDetail(id); } catch (err) { showToast(errText(err), 'err'); }
    }
  });

  document.addEventListener('change', function (e) {
    if (parseRoute().page !== 'businesses') return;
    var t = e.target;
    if (t && t.dataset && t.dataset.bzFilter) {
      if (t.dataset.bzFilter === 'status') { BZ.filters.status = t.value; BZ.list = null; loadList(); }
      if (t.dataset.bzFilter === 'city') { BZ.filters.city = t.value.trim(); BZ.list = null; loadList(); }
    }
  });
})();
