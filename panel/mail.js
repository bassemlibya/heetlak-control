/* HEETLAK — transactional email (Resend).
 * Sends bilingual (Arabic/English) event emails to customers.
 * Config: env.RESEND_API_KEY (required), env.RESEND_FROM (optional, default noreply@haoma.ly).
 * Toggles: app_settings key `email_events` = { enabled: true, events: { order_created: false, ... } }.
 */
'use strict';

const FROM_DEFAULT = 'noreply@haoma.ly';
const APP_URL = 'https://heetlak.haoma.ly';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (Number(n || 0) / 1000).toFixed(2) + ' LYD';

async function sendEmail(env, opts) {
  const key = env && env.RESEND_API_KEY;
  if (!key) return { error: 'resend_not_configured' };
  const to = Array.isArray(opts.to) ? opts.to : [opts.to];
  if (!to.length || !to[0]) return { error: 'bad_to' };
  if (typeof opts.subject !== 'string' || !opts.subject.trim()) return { error: 'bad_subject' };
  const from = (typeof opts.from === 'string' && opts.from.trim())
    ? opts.from.trim()
    : (env && env.RESEND_FROM ? String(env.RESEND_FROM).trim() : FROM_DEFAULT);
  const body = { from, to, subject: opts.subject.trim() };
  if (typeof opts.html === 'string' && opts.html.trim()) body.html = opts.html;
  if (typeof opts.text === 'string' && opts.text.trim()) body.text = opts.text;
  if (!body.html && !body.text) return { error: 'bad_body' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { error: 'send_failed', status: r.status, detail: data };
    return { ok: true, id: data.id || null };
  } catch (e) {
    return { error: 'send_failed', detail: String(e && e.message ? e.message : e) };
  }
}

/* ---------- templates ---------- */
const EVENTS = {
  welcome: {
    ar: 'مرحباً بك في هيتلك',
    en: 'Welcome to heetlak',
    arBody: (d) => `أهلاً ${esc(d.name || '')}، تم إنشاء حسابك بنجاح. اطلب من مطاعمك ومتاجرك المفضلة ووصلك كل شيء في فاتورة واحدة.`,
    enBody: (d) => `Hi ${esc(d.name || '')}, your account is ready. Order from your favourite restaurants and stores and get everything in one bill.`,
  },
  order_created: {
    ar: 'تم استلام طلبك',
    en: 'Order received',
    arBody: (d) => `استلمنا طلبك من ${esc(d.storeName || '')} وهو الآن بانتظار تأكيد المتجر.`,
    enBody: (d) => `We received your order from ${esc(d.storeNameEn || d.storeName || '')}. It is awaiting store confirmation.`,
  },
  order_confirmed: {
    ar: 'تم تأكيد طلبك',
    en: 'Order confirmed',
    arBody: (d) => `أكد ${esc(d.storeName || 'المتجر')} طلبك وبدأ التحضير قريباً.`,
    enBody: (d) => `${esc(d.storeNameEn || d.storeName || 'The store')} confirmed your order.`,
  },
  order_preparing: {
    ar: 'طلبك قيد التجهيز',
    en: 'Order being prepared',
    arBody: (d) => `${esc(d.storeName || 'المتجر')} يجهّز طلبك الآن.`,
    enBody: (d) => `${esc(d.storeNameEn || d.storeName || 'The store')} is preparing your order now.`,
  },
  order_out_for_delivery: {
    ar: 'طلبك في الطريق',
    en: 'Order out for delivery',
    arBody: (d) => `طلبك في الطريق إليك${d.driverName ? ' مع المندوب ' + esc(d.driverName) : ''}.`,
    enBody: (d) => `Your order is on its way${d.driverName ? ' with ' + esc(d.driverName) : ''}.`,
  },
  order_delivered: {
    ar: 'تم تسليم طلبك',
    en: 'Order delivered',
    arBody: () => 'تم تسليم طلبك بنجاح. نتمنى أن تجربتك كانت ممتازة.',
    enBody: () => 'Your order was delivered. We hope you enjoyed it.',
  },
  order_cancelled: {
    ar: 'تم إلغاء طلبك',
    en: 'Order cancelled',
    arBody: (d) => `تم إلغاء طلبك${d.reason ? '. السبب: ' + esc(d.reason) : ''}.`,
    enBody: (d) => `Your order was cancelled${d.reason ? '. Reason: ' + esc(d.reason) : ''}.`,
  },
  driver_assigned: {
    ar: 'تم تعيين مندوب لطلبك',
    en: 'Courier assigned',
    arBody: (d) => `تم تعيين ${esc(d.driverName || 'مندوب')} لتوصيل طلبك${d.driverPhone ? '. هاتف المندوب: ' + esc(d.driverPhone) : ''}.`,
    enBody: (d) => `${esc(d.driverName || 'A courier')} was assigned to deliver your order${d.driverPhone ? '. Courier phone: ' + esc(d.driverPhone) : ''}.`,
  },
  payment_confirmed: {
    ar: 'تم تأكيد الدفع',
    en: 'Payment confirmed',
    arBody: () => 'تم تأكيد دفعة طلبك. شكراً لك.',
    enBody: () => 'Your order payment was confirmed. Thank you.',
  },
  payment_refunded: {
    ar: 'تم استرداد مبلغ الطلب',
    en: 'Order refunded',
    arBody: () => 'أُضيف مبلغ الطلب إلى محفظتك في هيتلك.',
    enBody: () => 'The order amount was added to your heetlak wallet.',
  },
};

function layout(titleAr, titleEn, bodyAr, bodyEn, rows) {
  const rowHtml = rows.map((r) => `<tr><td style="padding:6px 0;color:#64748b;font-size:14px">${esc(r[0])}</td><td align="left" dir="ltr" style="padding:6px 0;color:#111827;font-size:14px;font-weight:600">${esc(r[1])}</td></tr>`).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titleAr)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Segoe UI',Tahoma,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb">
<tr><td style="background:#191724;padding:20px 24px;color:#ffffff;font-size:20px;font-weight:700">هيتلك <span style="color:#a5b4fc;font-weight:500" dir="ltr">· heetlak</span></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 12px;font-size:20px;color:#111827">${esc(titleAr)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:#334155">${bodyAr}</p>
<hr style="border:0;border-top:1px solid #e5e7eb;margin:16px 0">
<h2 style="margin:0 0 8px;font-size:16px;color:#111827" dir="ltr" align="left">${esc(titleEn)}</h2>
<p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:#475569" dir="ltr" align="left">${bodyEn}</p>
${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:10px;padding:12px 16px">${rowHtml}</table>` : ''}
<div style="text-align:center;margin:24px 0 4px"><a href="${APP_URL}" style="display:inline-block;background:#5b5bd6;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 28px;border-radius:10px">هيتلك · heetlak</a></div>
</td></tr>
<tr><td style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e5e7eb;color:#64748b;font-size:12px;text-align:center">هذه رسالة تلقائية من هيتلك. · This is an automatic message from heetlak.<br><span dir="ltr">${APP_URL}</span></td></tr>
</table></td></tr></table></body></html>`;
}

async function emailEventsConfig(env) {
  try {
    const row = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind('email_events').first();
    if (!row) return { enabled: true, events: {} };
    const v = JSON.parse(row.value);
    return { enabled: v.enabled !== false && v.enabled !== 0, events: (v && typeof v.events === 'object' && v.events) || {} };
  } catch (e) {
    return { enabled: true, events: {} };
  }
}

/* Send a customer event email. Never throws: returns {ok} | {skipped} | {error}. */
export async function notifyUserEmail(env, userId, event, data) {
  try {
    if (!env || !env.RESEND_API_KEY) return { skipped: 'not_configured' };
    const ev = EVENTS[event];
    if (!ev || !userId) return { skipped: 'unknown_event' };
    const cfg = await emailEventsConfig(env);
    if (!cfg.enabled) return { skipped: 'disabled' };
    if (cfg.events[event] === false) return { skipped: 'event_disabled' };
    const u = await env.DB.prepare('SELECT name, email, status FROM users WHERE id = ?').bind(userId).first();
    if (!u || !u.email || u.status === 'deleted') return { skipped: 'no_email' };
    const d = Object.assign({ name: u.name || '' }, data || {});
    const rows = [];
    if (d.orderId) rows.push(['رقم الطلب / Order', '#' + d.orderId]);
    if (d.storeName) rows.push(['المتجر / Store', d.storeNameEn || d.storeName]);
    if (d.total != null) rows.push(['الإجمالي / Total', money(d.total)]);
    if (d.reason) rows.push(['السبب / Reason', d.reason]);
    if (d.driverName) rows.push(['المندوب / Courier', d.driverName + (d.driverPhone ? ' · ' + d.driverPhone : '')]);
    const subject = 'هيتلك · ' + ev.ar + (d.orderId ? ' #' + d.orderId : '');
    const html = layout(ev.ar, ev.en, ev.arBody(d), ev.enBody(d), rows);
    const text = `${ev.ar}\n${ev.en}\n${d.orderId ? '#' + d.orderId + '\n' : ''}${APP_URL}`;
    const r = await sendEmail(env, { to: u.email, subject, html, text });
    if (r && r.error) { console.error('email event failed', event, r.error); return r; }
    return r;
  } catch (e) {
    console.error('notifyUserEmail err', event, e && e.message ? e.message : String(e));
    return { error: 'email_exception' };
  }
}

export async function sendWelcomeEmail(env, userId, data) {
  return notifyUserEmail(env, userId, 'welcome', data || {});
}

export const EMAIL_EVENTS = Object.keys(EVENTS);
export { sendEmail };
