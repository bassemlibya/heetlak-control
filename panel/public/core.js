'use strict';
/* HEETLAK CONTROL — core helpers, state, labels, icons, API */

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

const S = {
  lang: store.get('hc_lang', 'ar'),
  theme: store.get('hc_theme', 'light'),
  boot: 'loading',
  err: '',
  admin: null,
  data: null,
  auditValid: true,
  busy: false,
  form: {},
  route: { page: 'dashboard', sub: '', id: '' },
  ui: {
    ordersFilter: 'all', reportFilter: 'all', auditLimit: 60, auditType: 'all',
    auditGroup: 'all', caseFor: '', caseOutcome: 'none', caseNote: '', caseErr: '',
    reason: {},
    commTab: 'inbox', commFilter: 'all', commSearch: '', notifFilter: 'all', commStaff: [],
    d1Users: null, d1Total: 0, d1Search: '', d1Role: '', d1Status: '', d1Sort: 'created_at', d1Order: 'desc',
    d1Offset: 0, d1Limit: 20, d1Detail: null,
    groups: {}, searchOpen: false, searchQ: '', notifOpen: false, profileOpen: false, adminCats: null,
  },
  campaigns: null,
  campForm: { title: '', image: '', status: 'draft', priority: 0, start_at: '', end_at: '', city_id: 'all', focus_position: 'center' },
};
const L = (ar, en) => (S.lang === 'ar' ? ar : en);

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  receipt: '<path d="M5 3h14a1 1 0 0 1 1 1v17l-3-2-2 2-3-2-3 2-2-2-3 2V4a1 1 0 0 1 1-1z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  scale: '<path d="M12 3v18M5 21h14M7 7l-4 7a4 4 0 0 0 8 0l-4-7zM17 7l-4 7a4 4 0 0 0 8 0l-4-7zM7 7h10"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  store: '<path d="m2 7 2-4h16l2 4M4 7v13h16V7"/><path d="M2 7a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  chev: '<path d="m9 18 6-6-6-6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  bike: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h-3l-3 6 3 2 2 3.5M12 6l-1-2h-2"/>',
  fork: '<path d="M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3zm0 0v7"/>',
  pill: '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z"/><path d="m8.5 8.5 7 7"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-7h6v7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6M10 14 21 3"/>',
};
const icon = (name, size = 18, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;

const BIZ_ICON = { rest: 'fork', groc: 'bag', phar: 'pill', ret: 'store', hb: 'home' };
const BIZ_TYPES = { rest: ['مطعم', 'Restaurant'], groc: ['سوق', 'Grocery'], phar: ['صيدلية', 'Pharmacy'], ret: ['متجر', 'Store'], hb: ['عمل منزلي', 'Home business'] };
const ROLES = { c: ['عميل', 'Customer'], k: ['مندوب', 'Courier'], m: ['متجر', 'Store'], r: ['مطعم', 'Restaurant'], p: ['صيدلية', 'Pharmacy'], h: ['عمل منزلي', 'Home business'], a: ['إدارة', 'Admin'] };
const D1_ROLES = {
  CUSTOMER: ['عميل', 'Customer'], MERCHANT: ['تاجر', 'Merchant'], BUSINESS_OWNER: ['مالك النشاط', 'Business owner'],
  STORE_MANAGER: ['مدير المتجر', 'Store manager'], EMPLOYEE: ['موظف', 'Employee'], DRIVER: ['مندوب', 'Driver'],
  ADMIN: ['مدير النظام', 'Admin'], SYSTEM_OWNER: ['مالك النظام', 'System owner'],
};
const D1_STATUS = { active: ['ok', ['نشط', 'Active']], suspended: ['warn', ['موقوف', 'Suspended']], banned: ['err', ['محظور', 'Banned']], pending: ['warn', ['قيد التفعيل', 'Pending']] };
const PAY_METHODS = [
  ['cash', ['نقدًا', 'Cash']], ['bank', ['تحويل مصرفي', 'Bank transfer']], ['wal', ['محفظة إلكترونية', 'E-wallet']], ['card', ['بطاقة بنكية', 'Bank card']],
  ['yusr', ['يسر باي', 'Yusr Pay']], ['masrafi', ['مصرفي باي', 'Masrafi Pay']], ['mobi', ['موبي كاش', 'Mobi Cash']], ['sahara', ['صحارى باي', 'Sahara Pay']],
];
const PAY_ST = {
  cod: ['', ['الدفع عند الاستلام', 'Cash on delivery']], receipt: ['warn', ['إيصال قيد المراجعة', 'Receipt under review']],
  pending: ['warn', ['بانتظار الدفع', 'Awaiting payment']], paid: ['ok', ['مدفوع', 'Paid']],
  failed: ['err', ['فشل الدفع', 'Payment failed']], refunded: ['', ['مسترد', 'Refunded']],
};
const SUB_STATUS = [['warn', ['جديد', 'New']], ['warn', ['قيد التجهيز', 'Preparing']], ['info', ['في الطريق', 'On the way']], ['ok', ['تم التسليم', 'Delivered']]];
const REPORT_ST = { open: ['warn', ['مفتوح', 'Open']], under_review: ['info', ['قيد المراجعة', 'Under review']], resolved: ['ok', ['تم الحل', 'Resolved']], rejected: ['err', ['مرفوض', 'Rejected']] };
const CASE_ST = { open: ['warn', ['مفتوح', 'Open']], decided: ['ok', ['تم القرار', 'Decided']], appealed: ['err', ['اعتراض قيد المراجعة', 'Appeal pending']] };
const OUTCOMES = [
  ['none', ['لا مخالفة', 'No violation'], 'ok'], ['warn_courier', ['تنبيه للمندوب', 'Courier warning'], 'warn'],
  ['warn_merchant', ['تنبيه للنشاط', 'Merchant warning'], 'warn'], ['hold_courier', ['تعليق مؤقت لمستحقات المندوب', 'Temporary courier payout hold'], 'warn'],
  ['refund_review', ['مراجعة استرداد للعميل', 'Customer refund review'], 'warn'],
];
const REPORT_TYPES = {
  not_arrived: ['الطلب لم يصل', 'Order not arrived'], missing: ['الطلب ناقص', 'Missing items'], wrong: ['طلب مختلف', 'Wrong order'],
  spoiled: ['الطعام تالف', 'Spoiled food'], late: ['تأخر التوصيل', 'Late delivery'], courier: ['مشكلة مع المندوب', 'Courier issue'],
  restaurant: ['مشكلة مع النشاط', 'Merchant issue'], payment: ['مشكلة دفع', 'Payment issue'], other: ['أخرى', 'Other'],
};
const FLAGS = {
  out_of_range_store: ['خارج نطاق النشاط', 'Outside store range', 'err'], out_of_range_customer: ['خارج نطاق العميل', 'Outside customer range', 'err'],
  low_accuracy: ['دقة موقع منخفضة', 'Low location accuracy', 'warn'], gps_jump: ['قفزة غير طبيعية في الموقع', 'Unusual location jump', 'err'],
  invalid_coords: ['إحداثيات غير صالحة', 'Invalid coordinates', 'err'], route_deviation: ['مؤشر انحراف مسار', 'Route deviation indicator', 'warn'],
  late_pickup: ['تأخر الاستلام من النشاط', 'Late pickup', 'warn'], late_delivery: ['تأخر التسليم', 'Late delivery', 'warn'], late_open: ['الطلب متأخر', 'Order overdue', 'warn'],
};
const LATE_KEYS = ['late_pickup', 'late_delivery', 'late_open'];
const isGeoFlag = (k) => !LATE_KEYS.includes(k);
const AUDIT_LABELS = {
  order_created: ['إنشاء طلب', 'Order created'], merchant_ready: ['تأكيد جهوزية الطلب', 'Order marked ready'], courier_assigned: ['قبول المندوب للمهمة', 'Courier accepted'],
  courier_arrived: ['وصول المندوب للنشاط', 'Courier arrived'], order_picked: ['استلام الطلب من النشاط', 'Order picked up'], order_delivered: ['تسليم الطلب — إغلاق الطلب', 'Order delivered — closed'],
  courier_rating: ['تقييم العميل للمندوب', 'Courier rating'], problem_report: ['بلاغ من العميل', 'Customer report'], report_status: ['تحديث حالة بلاغ', 'Report status changed'],
  case_opened: ['فتح نزاع', 'Dispute opened'], admin_decision: ['قرار إداري', 'Admin decision'], party_appeal: ['اعتراض طرف', 'Party appeal'],
  receipt_verified: ['اعتماد إيصال الدفع', 'Receipt verified'], order_refunded: ['استرداد مبلغ طلب', 'Order refunded'], image_reviewed: ['مراجعة صورة', 'Image reviewed'],
  prescription_reviewed: ['مراجعة وصفة طبية', 'Prescription reviewed'], user_role_changed: ['تعديل أدوار مستخدم', 'User roles changed'], user_created: ['إضافة مستخدم', 'User created'],
  business_created: ['إنشاء نشاط', 'Business created'], business_updated: ['تحديث حالة نشاط', 'Business updated'], settings_updated: ['تعديل الإعدادات', 'Settings updated'],   data_reset: ['إعادة تعيين البيانات', 'Data reset'],
  comm_message_sent: ['إرسال رسالة', 'Message sent'], comm_message_received: ['استلام رسالة', 'Message received'],
  comm_message_read: ['قراءة رسالة', 'Message read'], comm_message_pinned: ['تثبيت رسالة', 'Message pinned'],
  comm_message_archived: ['أرشفة رسالة', 'Message archived'], comm_message_assigned: ['تعيين رسالة', 'Message assigned'],
  comm_message_status: ['تحديث حالة رسالة', 'Message status'], comm_notification_created: ['إنشاء إشعار', 'Notification created'],
  comm_notification_pinned: ['تثبيت إشعار', 'Notification pinned'], comm_notification_archived: ['أرشفة إشعار', 'Notification archived'],
  comm_notification_read: ['قراءة إشعار', 'Notification read'], comm_notification_engine: ['إشعار تلقائي', 'Auto notification'],
  comm_template_created: ['إنشاء قالب', 'Template created'], comm_template_deleted: ['حذف قالب', 'Template deleted'],
  comm_signature_created: ['إنشاء توقيع', 'Signature created'], comm_signature_deleted: ['حذف توقيع', 'Signature deleted'],
  comm_rule_created: ['إنشاء قاعدة', 'Rule created'], comm_rule_toggled: ['تبديل قاعدة', 'Rule toggled'],
  comm_rule_deleted: ['حذف قاعدة', 'Rule deleted'], comm_broadcast_created: ['إنشاء تعميم', 'Broadcast created'],
  comm_broadcast_sent: ['إرسال تعميم', 'Broadcast sent'], comm_email_sent: ['إرسال بريد', 'Email sent'],
  comm_email_failed: ['فشل إرسال بريد', 'Email failed'], comm_email_retry_ok: ['إعادة إرسال ناجحة', 'Email retry ok'],
  comm_email_retry_fail: ['فشل إعادة إرسال', 'Email retry failed'], comm_version_set: ['تحديث إصدار', 'Version set'],
};
const TRUST_TABS = [
  ['overview', ['ملخص الثقة', 'Trust overview'], 'shield'], ['flags', ['الموقع والتوقيت', 'Location & time'], 'pin'], ['reports', ['البلاغات', 'Reports'], 'alert'],
  ['cases', ['النزاعات', 'Disputes'], 'scale'], ['ratings', ['التقييمات', 'Ratings'], 'star'], ['audit', ['سجل التدقيق', 'Audit log'], 'link'],
];
const AUDIT_GROUPS = {
  all: null, delivery: ['order_created', 'merchant_ready', 'courier_assigned', 'courier_arrived', 'order_picked', 'order_delivered', 'courier_rating'],
  reports: ['problem_report', 'report_status'], cases: ['case_opened', 'admin_decision', 'party_appeal'],
  admin: ['settings_updated', 'image_reviewed', 'prescription_reviewed', 'user_role_changed', 'user_created', 'business_created', 'business_updated', 'receipt_verified', 'order_refunded', 'data_reset'],
};

/* ---------- formatting ---------- */
const money = (n) => `${(n / 1000).toFixed(3)} ${L('د.ل', 'LYD')}`;
const LOC = () => (S.lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB');
const fmtDT = (ts) => { if (!ts) return '—'; const d = new Date(ts); return d.toLocaleDateString(LOC(), { day: '2-digit', month: 'short' }) + ' · ' + d.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit', hour12: false }); };
const fmtD = (ts) => (ts ? new Date(ts).toLocaleDateString(LOC(), { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtT = (ts) => (ts ? new Date(ts).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit', hour12: false }) : '—');
const starsHtml = (n, size = 15) => `<span class="stars" aria-label="${n}/5">${[1, 2, 3, 4, 5].map((k) => `<span class="${(n || 0) >= k ? '' : 'off'}">${icon('star', size)}</span>`).join('')}</span>`;
const pill = (cls, text) => `<span class="pill ${cls || ''}">${esc(text)}</span>`;

/* ---------- domain helpers ---------- */
const D = () => (S.data && S.data.state) || null;
const acc = (id) => { const st = D(); return st ? st.accounts.find((a) => a.id === id) : null; };
const biz = (id) => { const st = D(); return st ? st.businesses.find((b) => b.id === id) : null; };
const order = (id) => { const st = D(); return st ? st.orders.find((o) => o.id === String(id)) : null; };
const accName = (a) => (!a ? '—' : S.lang === 'ar' ? a.name : a.nm || a.name);
const bizName = (b) => (!b ? '—' : S.lang === 'ar' ? b.ar : b.en || b.ar);
const cityName = (k) => { const c = D().settings.cities[k]; return c ? L(c.ar, c.en) : k; };
const courierOf = (s) => (s && s.courierId ? acc(s.courierId) : null);
const courierName = (s) => { const a = courierOf(s); return a ? accName(a) : L('لم يُسند', 'Unassigned'); };
const payMethod = (k) => { const x = PAY_METHODS.find((m) => m[0] === k); return x ? L(x[1][0], x[1][1]) : k; };
const subStatus = (st) => { const x = SUB_STATUS[st] || ['warn', ['—', '—']]; return { cls: x[0], text: L(x[1][0], x[1][1]) }; };
const outcomeInfo = (k) => { const x = OUTCOMES.find((o) => o[0] === k); return x ? { key: k, text: L(x[1][0], x[1][1]), cls: x[2] } : { key: k, text: k || '—', cls: 'warn' }; };
const reportType = (k) => { const x = REPORT_TYPES[k]; return x ? L(x[0], x[1]) : k; };
const reportSt = (k) => { const x = REPORT_ST[k] || ['', ['—', '—']]; return { cls: x[0], text: L(x[1][0], x[1][1]) }; };
const caseSt = (k) => { const x = CASE_ST[k] || ['', ['—', '—']]; return { cls: x[0], text: L(x[1][0], x[1][1]) }; };
const paySt = (k) => { const x = PAY_ST[k] || ['', ['—', '—']]; return { cls: x[0], text: L(x[1][0], x[1][1]) }; };
const flagsHtml = (list) => { const a = (list || []).map((k) => (FLAGS[k] ? `<span class="pill ${FLAGS[k][2]}">${esc(L(FLAGS[k][0], FLAGS[k][1]))}</span>` : '')).filter(Boolean); return a.length ? `<div class="flags">${a.join('')}</div>` : ''; };
const logoUrl = (bizId) => { const st = D(); return st && st.reviews && st.reviews.current ? st.reviews.current['logo:' + bizId] : ''; };
function bizTile(bizId, size = 42) {
  const b = biz(bizId); const u = logoUrl(bizId); const ty = b ? b.ty : 'rest';
  const st = u ? `background-image:url('${esc(u)}')` : '';
  return `<span class="b-ic ${esc(ty)}" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.3)}px;${st}">${u ? '' : icon(BIZ_ICON[ty] || 'store', Math.round(size * 0.5))}</span>`;
}
function orderStatus(o) {
  const sts = o.subs.map((s) => s.st);
  if (sts.length && sts.every((x) => x === 3)) return { key: 'done', cls: 'ok', text: L('تم التسليم', 'Delivered') };
  if (sts.some((x) => x === 2)) return { key: 'transit', cls: 'info', text: L('في الطريق', 'On the way') };
  if (sts.some((x) => x === 1)) return { key: 'prep', cls: 'warn', text: L('قيد التجهيز', 'Preparing') };
  return { key: 'new', cls: 'warn', text: L('جديد', 'New') };
}
const logoSvg = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 512 512" aria-hidden="true"><defs><linearGradient id="lgmark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8B68DE"/><stop offset="1" stop-color="#7046C7"/></linearGradient></defs><rect width="512" height="512" rx="148" fill="url(#lgmark)"/><g transform="translate(134 134) scale(10.08)" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/></g></svg>`;

/* ---------- stats ---------- */
function computeStats() {
  const st = D();
  const subs = [];
  let gmv = 0, commission = 0, payouts = 0, delivered = 0, onTime = 0, late = 0, geoFlags = 0, active = 0;
  st.orders.forEach((o) => {
    gmv += o.total;
    o.subs.forEach((s, i) => {
      subs.push({ o, s, i });
      const f = s.flags || [];
      if (s.st === 3) {
        delivered++;
        if (!f.some((k) => k === 'late_pickup' || k === 'late_delivery')) onTime++;
        commission += Math.round((s.subTotal * st.settings.mcom) / 100);
        payouts += Math.round((s.fee * st.settings.ccut) / 100);
      } else active++;
      if (f.some((k) => !isGeoFlag(k))) late++;
      if (f.some(isGeoFlag)) geoFlags++;
    });
  });
  let held = 0;
  subs.forEach(({ o, s, i }) => {
    if (s.st !== 3) return;
    const cs = st.trust.cases.filter((c) => c.orderId === o.id && c.sub === i && c.decision).sort((a, b) => b.decision.at - a.decision.at)[0];
    if (cs && cs.decision.outcome === 'hold_courier') held += Math.round((s.fee * st.settings.ccut) / 100);
  });
  const ratings = st.trust.ratings;
  const avg = ratings.length ? ratings.reduce((a, r) => a + r.stars, 0) / ratings.length : 0;
  const openReports = st.trust.reports.filter((r) => r.status === 'open' || r.status === 'under_review').length;
  const openCases = st.trust.cases.filter((c) => c.status !== 'decided').length;
  const pendingReviews = st.reviews.images.filter((x) => x.st === 'pending').length + st.reviews.prescriptions.filter((x) => x.st === 'pending').length;
  const trusted = delivered + late + geoFlags ? Math.round((onTime / Math.max(1, delivered + late)) * 100) : 0;
  return { subs, gmv, commission, payouts, held, delivered, onTime, late, geoFlags, active, avg, ratings, openReports, openCases, pendingReviews, onTimePct: delivered ? Math.round((onTime / delivered) * 100) : 0, trusted };
}
function last7() {
  const out = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const start = d.getTime(), end = start + 86400000;
    const dayOrders = D().orders.filter((o) => o.ts >= start && o.ts < end);
    out.push({ count: dayOrders.length, revenue: dayOrders.reduce((a, o) => a + o.total, 0), label: d.toLocaleDateString(LOC(), { weekday: 'short' }), today: i === 0 });
  }
  return out;
}

/* ---------- API ---------- */
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const err = new Error(data.error || 'http_' + res.status);
    err.code = data.error || 'http_' + res.status;
    err.retry = data.retry;
    throw err;
  }
  return data;
}
const ERR = {
  bad_credentials: ['رقم الهاتف أو البريد الإلكتروني أو كلمة المرور غير صحيحة.', 'Incorrect phone number, email or password.'],
  phone_taken: ['رقم الهاتف مستخدم لحساب آخر.', 'This phone number is already registered.'],
  email_taken: ['البريد الإلكتروني مستخدم لحساب آخر.', 'This email is already registered.'],
  email_required: ['البريد الإلكتروني مطلوب.', 'Email is required.'],
  otp_send_failed: ['تعذّر إرسال رمز التحقق.', 'Could not send the verification code.'],
  locked: ['محاولات كثيرة. حاول بعد قليل.', 'Too many attempts. Try again shortly.'],
  unauthorized: ['انتهت الجلسة. سجّل الدخول مرة أخرى.', 'Session ended. Sign in again.'],
  setup_done: ['تم إعداد اللوحة بالفعل.', 'The panel is already set up.'],
  weak_password: ['كلمة المرور يجب أن تكون 8 أحرف على الأقل.', 'Password must be at least 8 characters.'],
  bad_email: ['البريد الإلكتروني غير صالح.', 'Email address is not valid.'],
  name_required: ['الاسم مطلوب (حرفان على الأقل).', 'Name is required (at least 2 characters).'],
  bad_phone: ['رقم الهاتف غير صالح.', 'Phone number is not valid.'],
  not_found: ['العنصر غير موجود.', 'Item not found.'],
  invalid_transition: ['هذا الإجراء غير متاح في الحالة الحالية.', 'This action is not allowed in the current state.'],
  note_required: ['اكتب سبب القرار (3 أحرف على الأقل).', 'Write the decision reason (at least 3 characters).'],
  reason_required: ['اكتب سبب الرفض.', 'Write a rejection reason.'],
  invalid_role: ['الدور غير صالح.', 'Invalid role.'],
  invalid_outcome: ['القرار غير صالح.', 'Invalid decision.'],
  invalid_status: ['الحالة غير صالحة.', 'Invalid status.'],
  forbidden: ['الطلب مرفوض.', 'Request rejected.'],
  too_large: ['حجم البيانات كبير جدًا.', 'Payload is too large.'],
  bad_request: ['تحقق من القيم المدخلة.', 'Check the entered values.'],
  db_not_bound: ['قاعدة البيانات غير مربوطة.', 'Database is not bound.'],
  server_error: ['خطأ في الخادم. حاول مرة أخرى.', 'Server error. Try again.'],
  not_ready: ['اللوحة غير مهيأة.', 'Panel is not ready.'],
  has_orders: ['هذا المتجر له طلبات سابقة. استخدم الأرشفة بدل الحذف.', 'This store has past orders. Use archive instead of delete.'],
  bad_stock: ['كمية المخزون غير صالحة.', 'Stock value is not valid.'],
  bad_fee: ['رسم التوصيل غير صالح.', 'Delivery fee is not valid.'],
  push_not_configured: ['إشعارات Firebase غير مهيأة على الخادم.', 'Firebase push is not configured on the server.'],
  no_drivers: ['لا يوجد مندوبون متاحون.', 'No couriers available.'],
  bad_token: ['رمز الجهاز غير صالح.', 'Device token is not valid.'],
  user_required: ['اختر مستخدماً.', 'Select a user.'],
};
function errText(e) {
  const k = (e && e.code) || '';
  const m = ERR[k] || [((e && e.message) || 'خطأ'), ((e && e.message) || 'Error')];
  let s = L(m[0], m[1]);
  if (k === 'locked' && e.retry) s += L(` (${e.retry} ثانية)`, ` (${e.retry}s)`);
  return s;
}
function showToast(msg, kind) {
  const box = $('#toasts'); if (!box || !msg) return;
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || 'ok');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 3400);
}
function setBusy(on) {
  let el = $('#busybar');
  if (on) { if (!el) { el = document.createElement('div'); el.id = 'busybar'; el.className = 'progress'; document.body.appendChild(el); } }
  else if (el) el.remove();
}
function confirmBox(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    const root = $('#overlay-root');
    root.innerHTML = `<div class="modal-wrap" role="dialog" aria-modal="true"><div class="modal"><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="acts"><button class="btn ghost" data-modal="0">${esc(L('إلغاء', 'Cancel'))}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-modal="1">${esc(okLabel)}</button></div></div></div>`;
    const onClick = (e) => {
      const b = e.target.closest('[data-modal]');
      if (b) { close(b.dataset.modal === '1'); return; }
      if (e.target.classList && e.target.classList.contains('modal-wrap')) close(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    function close(v) { root.innerHTML = ''; document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); resolve(v); }
    setTimeout(() => { document.addEventListener('click', onClick); document.addEventListener('keydown', onKey); const b = root.querySelector('[data-modal="1"]'); if (b) b.focus(); }, 0);
  });
}
async function loadPanel(quiet) {
  try {
    const r = await api('/panel');
    S.admin = r.admin;
    S.data = { admin: r.admin, state: r.state };
    S.auditValid = r.auditValid;
    S.boot = 'app';
    if (!quiet) render();
  } catch (e) {
    if (e.code === 'unauthorized') {
      S.boot = 'login'; S.data = null; S.admin = null;
      if (!quiet) { S.err = L('سجّل الدخول للمتابعة.', 'Sign in to continue.'); render(); }
    } else if (!quiet) { S.boot = 'error'; S.err = errText(e); render(); }
  }
}
async function reloadPanel() { await loadPanel(true); render(); }
async function loadCampaigns() {
  try { const r = await api('/campaigns'); S.campaigns = r.campaigns || []; }
  catch (e) { S.campaigns = []; showToast(errText(e), 'err'); }
  render();
}
async function loadCommStaff() {
  try { const r = await api('/comm/staff'); S.ui.commStaff = r.staff || []; }
  catch (e) { S.ui.commStaff = []; }
  render();
}
async function loadD1Users(quiet) {
  const u = S.ui;
  const qs = new URLSearchParams();
  if (u.d1Search) qs.set('search', u.d1Search);
  if (u.d1Role) qs.set('role', u.d1Role);
  if (u.d1Status) qs.set('status', u.d1Status);
  qs.set('sort', u.d1Sort || 'created_at');
  qs.set('order', u.d1Order || 'desc');
  qs.set('limit', String(u.d1Limit || 20));
  qs.set('offset', String(u.d1Offset || 0));
  try {
    const r = await api('/users?' + qs.toString());
    u.d1Users = r.users || [];
    u.d1Total = r.total || 0;
  } catch (e) {
    u.d1Users = [];
    u.d1Total = 0;
    if (!quiet) showToast(errText(e), 'err');
  }
  if (S.boot === 'app') {
    render();
    const inp = document.getElementById('d1Search');
    if (inp && document.activeElement !== inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {} }
  }
}
async function loadAdminCats(quiet) {
  try {
    const r = await api('/categories/all');
    S.ui.adminCats = r.categories || [];
  } catch (e) {
    S.ui.adminCats = [];
    if (!quiet) showToast(errText(e), 'err');
  }
  if (S.boot === 'app') render();
}
async function loadD1User(id) {
  try {
    const r = await api('/users/' + encodeURIComponent(id));
    S.ui.d1Detail = r;
  } catch (e) { showToast(errText(e), 'err'); S.ui.d1Detail = null; }
  render();
}
async function loadCommMailboxes() {
  try { const r = await api('/comm/mailboxes'); S.ui.commMailboxes = r.mailboxes || []; }
  catch (e) { S.ui.commMailboxes = []; }
  // merge into comm data for view
  const c = (D() && D().comm) ? D().comm : null;
  if (c) c.mailboxes = S.ui.commMailboxes || c.mailboxes || [];
  render();
}
async function createCampaign() {
  const f = S.campForm;
  if (!f.image) { showToast(L('اختر صورة أولاً.', 'Choose an image first.'), 'err'); return; }
  S.busy = true; setBusy(true);
  try {
    const body = {
      title: f.title,
      image: f.image,
      status: f.status,
      priority: +f.priority || 0,
      start_at: f.start_at ? new Date(f.start_at).getTime() : null,
      end_at: f.end_at ? new Date(f.end_at).getTime() : null,
      city_id: f.city_id,
      focus_position: f.focus_position,
    };
    await api('/campaigns', { method: 'POST', body: JSON.stringify(body) });
    S.campForm = { title: '', image: '', status: 'draft', priority: 0, start_at: '', end_at: '', city_id: 'all', focus_position: 'center' };
    showToast(L('تم إنشاء الحملة.', 'Campaign created.'), 'ok');
    await loadCampaigns();
  } catch (e) { showToast(errText(e), 'err'); }
  finally { S.busy = false; setBusy(false); render(); }
}
async function campaignStatus(id, status) {
  S.busy = true; setBusy(true);
  try { await api('/campaigns/' + encodeURIComponent(id) + '/status', { method: 'POST', body: JSON.stringify({ status }) }); await loadCampaigns(); }
  catch (e) { showToast(errText(e), 'err'); }
  finally { S.busy = false; setBusy(false); render(); }
}
async function deleteCampaign(id) {
  const ok = await confirmDialog(L('حذف الحملة؟', 'Delete campaign?'), L('لا يمكن التراجع.', 'This cannot be undone.'));
  if (!ok) return;
  S.busy = true; setBusy(true);
  try { await api('/campaigns/' + encodeURIComponent(id), { method: 'DELETE' }); showToast(L('تم الحذف.', 'Deleted.'), 'ok'); await loadCampaigns(); }
  catch (e) { showToast(errText(e), 'err'); }
  finally { S.busy = false; setBusy(false); render(); }
}
async function doAction(action, payload, okMsg) {
  if (S.busy) return null;
  S.busy = true; setBusy(true);
  try {
    const r = await api('/actions', { method: 'POST', body: JSON.stringify(Object.assign({ action }, payload || {})) });
    if (r.state) { S.data = { admin: S.data ? S.data.admin : S.admin, state: r.state }; S.auditValid = r.auditValid; }
    if (okMsg) showToast(okMsg, 'ok');
    return r;
  } catch (e) {
    if (e.code === 'unauthorized') { S.boot = 'login'; S.data = null; S.err = errText(e); render(); return null; }
    showToast(errText(e), 'err');
    return null;
  } finally {
    S.busy = false; setBusy(false);
    if (S.boot === 'app') render();
  }
}

/* ---------- global search ---------- */
function searchAll(q) {
  const st = D();
  const out = [];
  if (!st || !q) return out;
  const term = q.trim().toLowerCase();
  if (term.length < 2) return out;
  const has = (v) => String(v == null ? '' : v).toLowerCase().includes(term);
  // orders
  for (const o of st.orders) {
    if (has(o.id) || has(o.customer) || (o.subs || []).some((s) => has(bizName(biz(s.bizId))))) {
      out.push({ ic: 'receipt', label: L('طلب', 'Order') + ' #' + o.id, sub: o.customer || '', hash: '#/orders/' + o.id });
      if (out.length >= 6) break;
    }
  }
  // accounts
  for (const a of st.accounts) {
    if (has(a.name) || has(a.nm) || has(a.phone)) {
      out.push({ ic: 'users', label: accName(a), sub: a.phone || (a.roles || []).map((r) => (ROLES[r] ? L(ROLES[r][0], ROLES[r][1]) : r)).join(' · '), hash: '#/users' });
    }
    if (out.length >= 12) break;
  }
  // businesses
  for (const b of st.businesses) {
    if (has(b.ar) || has(b.en) || has(cityName(b.city))) {
      out.push({ ic: 'store', label: bizName(b), sub: L(BIZ_TYPES[b.ty] ? BIZ_TYPES[b.ty][0] : '', BIZ_TYPES[b.ty] ? BIZ_TYPES[b.ty][1] : '') + ' · ' + cityName(b.city), hash: '#/businesses' });
    }
    if (out.length >= 18) break;
  }
  // cached identity users
  for (const u of (S.ui.d1Users || [])) {
    if (has(u.name) || has(u.phone) || has(u.haoma_id)) {
      out.push({ ic: 'user', label: u.name || '—', sub: (u.haoma_id || '') + (u.phone ? ' · ' + u.phone : ''), hash: '#/users' });
    }
    if (out.length >= 24) break;
  }
  return out;
}
function gsResultsHtml(q) {
  const res = searchAll(q);
  if (!res.length) return `<div class="gs-empty">${L('لا نتائج', 'No results')}</div>`;
  return res.map((x) => `<button type="button" class="gs-item" data-act="gsGo" data-hash="${esc(x.hash)}">${icon(x.ic, 16)}<span class="gs-lbl"><b>${esc(x.label)}</b><small>${esc(x.sub || '')}</small></span></button>`).join('');
}

