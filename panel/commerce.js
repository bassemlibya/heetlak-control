/* HEETLAK — Commerce core (same Worker + D1 as identity & account).
 * Single source of truth for catalog, orders, drivers, notifications and fees.
 * Customer endpoints use the identity session (hi_sid); admin endpoints use the panel session (hc_sid).
 */
'use strict';
import * as PUSH from './push.js';
import * as FCM from './fcm.js';
import * as ID from './identity.js';

const now = () => Date.now();
const uid = (p) => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra || {}),
  });
}
function allowedOrigin(request) {
  const o = request.headers.get('origin') || '';
  if (!o) return '';
  try {
    const h = new URL(o).hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1') return o;
    if (h === 'haoma.ly' || h.endsWith('.haoma.ly')) return o;
    if (h.endsWith('.freebuff.site')) return o;
  } catch (e) {}
  return '';
}
function cors(request) {
  return { 'access-control-allow-origin': allowedOrigin(request), 'access-control-allow-credentials': 'true', vary: 'origin' };
}
function writeOriginOk(request) {
  const site = (request.headers.get('sec-fetch-site') || '').toLowerCase();
  if (site === 'same-origin') return true;
  if (allowedOrigin(request)) return true;
  if (!request.headers.get('origin')) return true;
  return false;
}
function corsJson(request, data, status) { return json(data, status || 200, cors(request)); }
function originOkPanel(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site === 'same-origin') return true;
  if (site && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (origin) {
    let oh;
    try { oh = new URL(origin).host.toLowerCase(); } catch { return false; }
    const hosts = new Set([new URL(request.url).host.toLowerCase()]);
    const hh = request.headers.get('host');
    if (hh) hosts.add(hh.toLowerCase());
    const xf = request.headers.get('x-forwarded-host');
    if (xf) hosts.add(xf.split(',')[0].trim().toLowerCase());
    if (!hosts.has(oh)) return false;
  }
  return true;
}
async function readBody(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > 300 * 1024) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > 300 * 1024) return { error: 'too_large' };
  if (!text) return { body: {} };
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'bad_request' };
    return { body: b };
  } catch (e) { return { error: 'bad_request' }; }
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

export const ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];
const ACTIVE = ['pending', 'confirmed', 'preparing', 'out_for_delivery'];

/* ---------- schema (idempotent, additive only) ---------- */
export async function ensureCommerceSchema(env) {
  const alters = [
    "ALTER TABLE businesses ADD COLUMN eta TEXT NOT NULL DEFAULT '30–45'",
    "ALTER TABLE businesses ADD COLUMN icon TEXT NOT NULL DEFAULT 'store'",
    'ALTER TABLE businesses ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE businesses ADD COLUMN is_open INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE businesses ADD COLUMN rating REAL NOT NULL DEFAULT 0',
    "ALTER TABLE businesses ADD COLUMN phone TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE customer_orders ADD COLUMN driver_user_id TEXT',
    'ALTER TABLE customer_orders ADD COLUMN discount INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE customer_orders ADD COLUMN commission INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE customer_orders ADD COLUMN courier_share INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE businesses ADD COLUMN archived_at INTEGER',
    'ALTER TABLE customer_orders ADD COLUMN rejection_reason TEXT',
    'ALTER TABLE customer_order_items ADD COLUMN product_id TEXT',
    'ALTER TABLE customer_order_items ADD COLUMN note TEXT',
    'ALTER TABLE businesses ADD COLUMN lat REAL',
    'ALTER TABLE businesses ADD COLUMN lng REAL',
    'ALTER TABLE businesses ADD COLUMN address TEXT',
    'ALTER TABLE businesses ADD COLUMN hours TEXT',
    'ALTER TABLE businesses ADD COLUMN maps_url TEXT',
    'ALTER TABLE businesses ADD COLUMN facebook_url TEXT',
    'ALTER TABLE businesses ADD COLUMN logo_url TEXT',
    'ALTER TABLE customer_orders ADD COLUMN delivery_lat REAL',
    'ALTER TABLE customer_orders ADD COLUMN delivery_lng REAL',
    'ALTER TABLE customer_orders ADD COLUMN group_id TEXT',
    'ALTER TABLE products ADD COLUMN stock INTEGER',
    'ALTER TABLE products ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 5',
    'ALTER TABLE customer_orders ADD COLUMN delivery_otp TEXT',
    'ALTER TABLE customer_orders ADD COLUMN delivery_otp_verified INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE customer_orders ADD COLUMN delivery_otp_attempts INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE customer_orders ADD COLUMN delivery_otp_locked_until INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE notifications ADD COLUMN event_id TEXT',
    'ALTER TABLE notifications ADD COLUMN priority INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE driver_locations ADD COLUMN available INTEGER NOT NULL DEFAULT 1',
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  // Seed default app settings once (idempotent).
  try {
    const cc = await env.DB.prepare('SELECT COUNT(*) AS n FROM app_settings').first();
    if (!cc || !cc.n) {
      const defaults = [
        ['service_fee', 1000],
        ['commission_pct', 10],
        ['courier_share_pct', 80],
        ['delivery_otp_required', 0],
        ['payment_methods', ['cash', 'bank', 'wal']],
        ['cities', { tri: { ar: 'طرابلس', en: 'Tripoli', on: 1, base: 3000, km: 700 }, ben: { ar: 'بنغازي', en: 'Benghazi', on: 1, base: 3500, km: 800 }, mis: { ar: 'مصراتة', en: 'Misrata', on: 1, base: 3000, km: 700 }, zaw: { ar: 'الزاوية', en: 'Zawiya', on: 1, base: 3000, km: 700 }, sab: { ar: 'سبها', en: 'Sabha', on: 1, base: 4000, km: 900 } }],
      ];
      for (const [k, v] of defaults) {
        await env.DB.prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?,?,?)').bind(k, JSON.stringify(v), now()).run();
      }
    }
  } catch (e) {}
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL, name_ar TEXT NOT NULL, name_en TEXT,
      description TEXT, price INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL DEFAULT '',
      rx INTEGER NOT NULL DEFAULT 0, available INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
      stock INTEGER, low_stock_threshold INTEGER NOT NULL DEFAULT 5,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_products_business ON products(business_id, available)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, title_ar TEXT, title_en TEXT,
      body_ar TEXT, body_en TEXT, order_id TEXT, channel TEXT NOT NULL DEFAULT 'inapp',
      status TEXT NOT NULL DEFAULT 'sent', read_at INTEGER, created_at INTEGER NOT NULL,
      event_id TEXT, priority INTEGER NOT NULL DEFAULT 0)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_notifications_event ON notifications(event_id, user_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS coupons (
      code TEXT PRIMARY KEY, type TEXT NOT NULL, value INTEGER NOT NULL, min_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, expires_at INTEGER, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS idempotency_keys (
      user_id TEXT NOT NULL, key TEXT NOT NULL, order_id TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, key))`),
  ]);
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS driver_locations (
      user_id TEXT PRIMARY KEY, lat REAL NOT NULL, lng REAL NOT NULL, speed REAL, heading REAL,
      accuracy REAL, status TEXT NOT NULL DEFAULT 'available', updated_at INTEGER NOT NULL)`),
  ]);
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS settlements (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, ref_type TEXT, ref_id TEXT,
      driver_user_id TEXT, business_id TEXT, amount INTEGER NOT NULL DEFAULT 0,
      commission INTEGER NOT NULL DEFAULT 0, courier_share INTEGER NOT NULL DEFAULT 0,
      platform_fee INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, settled_at INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_settlements_driver ON settlements(driver_user_id, status)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_settlements_status ON settlements(status, created_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS dispatch_exceptions (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, order_id TEXT, driver_user_id TEXT,
      business_id TEXT, severity TEXT NOT NULL DEFAULT 'medium', status TEXT NOT NULL DEFAULT 'open',
      detail TEXT, created_at INTEGER NOT NULL, resolved_at INTEGER, resolved_by TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_dispatch_exc_status ON dispatch_exceptions(status, created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_dispatch_exc_order ON dispatch_exceptions(order_id)'),
  ]);
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
      user_agent TEXT, role TEXT, created_at INTEGER NOT NULL, last_used INTEGER, revoked_at INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id, revoked_at)'),
    env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_push_subs_endpoint ON push_subscriptions(endpoint)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS fcm_tokens (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'android',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_fcm_tokens_token ON fcm_tokens(token)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_fcm_tokens_user ON fcm_tokens(user_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS device_tokens (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'android',
      app TEXT NOT NULL DEFAULT 'customer', device TEXT, active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id, active)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY, prefs TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS notification_events (
      event_id TEXT PRIMARY KEY, type TEXT NOT NULL, entity_type TEXT, entity_id TEXT, created_at INTEGER NOT NULL,
      payload TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS notification_delivery_logs (
      id TEXT PRIMARY KEY, notification_id TEXT, channel TEXT NOT NULL, status TEXT NOT NULL,
      error TEXT, ts INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_delivery_logs_notif ON notification_delivery_logs(notification_id)'),
  ]);
  // Default settings once.
  const defs = {
    service_fee: 1000,
    commission_pct: 10,
    courier_share_pct: 80,
    delivery_otp_required: 0,
    payment_methods: ['cash', 'bank', 'wallet'],
    cities: {
      tri: { ar: 'طرابلس', en: 'Tripoli', on: 1, base: 3000, km: 700 },
      ben: { ar: 'بنغازي', en: 'Benghazi', on: 1, base: 3500, km: 800 },
      mis: { ar: 'مصراتة', en: 'Misrata', on: 1, base: 3000, km: 700 },
      zaw: { ar: 'الزاوية', en: 'Zawiya', on: 1, base: 3000, km: 700 },
      sab: { ar: 'سبها', en: 'Sabha', on: 1, base: 4000, km: 900 },
    },
  };
  for (const [k, v] of Object.entries(defs)) {
    try { await env.DB.prepare('INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES (?,?,?)').bind(k, JSON.stringify(v), now()).run(); } catch (e) {}
  }
  try { await env.DB.prepare("INSERT OR IGNORE INTO coupons (code,type,value,min_order,active,created_at) VALUES ('WELCOME','fixed',5000,0,1,?)").bind(now()).run(); } catch (e) {}
  try { await env.DB.prepare("INSERT OR IGNORE INTO coupons (code,type,value,min_order,active,created_at) VALUES ('HEETLAK10','percent',10,0,1,?)").bind(now()).run(); } catch (e) {}
}

export async function getSettings(env) {
  const rows = await env.DB.prepare('SELECT key, value FROM app_settings').all();
  const out = {};
  for (const r of rows.results || []) { try { out[r.key] = JSON.parse(r.value); } catch (e) { out[r.key] = r.value; } }
  return out;
}

/* ---------- notifications ---------- */
export async function notify(env, userId, type, titleAr, titleEn, bodyAr, bodyEn, orderId, eventId, priority) {
  if (!userId) return;
  const eid = eventId || (orderId ? (type + ':' + orderId) : (type + ':' + Date.now()));
  // Idempotency: skip if this user already received this event.
  try {
    const ex = await env.DB.prepare('SELECT id FROM notifications WHERE event_id = ? AND user_id = ?').bind(eid, userId).first();
    if (ex) return;
  } catch (e) {}
  const nid = uid('nt');
  const pr = (typeof priority === 'number') ? priority : (type === 'urgent_alert' ? 2 : 0);
  try {
    await env.DB.prepare('INSERT INTO notifications (id,user_id,type,title_ar,title_en,body_ar,body_en,order_id,channel,status,created_at,event_id,priority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(nid, userId, type, titleAr || '', titleEn || titleAr || '', bodyAr || '', bodyEn || bodyAr || '', orderId || null, 'inapp', 'sent', now(), eid, pr).run();
  } catch (e) { console.error('notify err', e && e.message); return; }
  // Record event (best-effort).
  try { await env.DB.prepare('INSERT OR IGNORE INTO notification_events (event_id,type,entity_type,entity_id,created_at,payload) VALUES (?,?,?,?,?,?)').bind(eid, type, 'order', orderId || null, now(), null).run(); } catch (e) {}
  // Delivery log.
  try { await env.DB.prepare('INSERT INTO notification_delivery_logs (id,notification_id,channel,status,ts) VALUES (?,?,?,?,?)').bind(uid('dl'), nid, 'inapp', 'sent', now()).run(); } catch (e) {}
  // Push (best-effort, async-ish but awaited for cleanup).
  try {
    const pushPayload = { title: titleAr || '', body: bodyAr || '', type, order_id: orderId || null, notification_id: nid, urgent: pr >= 2, url: '/?n=' + encodeURIComponent(nid) };
    await PUSH.sendWebPushToUser(env, userId, pushPayload);
  } catch (e) { console.error('push err', e && e.message); }
  // FCM (Android, best-effort).
  try {
    const fcmMsg = { notification: { title: titleAr || '', body: bodyAr || '' }, data: { type: String(type || ''), order_id: String(orderId || ''), notification_id: String(nid), url: '/?n=' + encodeURIComponent(nid) } };
    await FCM.sendFcmToUser(env, userId, fcmMsg);
  } catch (e) { console.error('fcm err', e && e.message); }
}

/* ---------- catalog ---------- */
async function catalog(env) {
  const bs = await env.DB.prepare("SELECT * FROM businesses WHERE status = 'active' ORDER BY created_at ASC").all();
  const ps = await env.DB.prepare('SELECT * FROM products WHERE available = 1 ORDER BY sort ASC, created_at ASC').all();
  const byBiz = {};
  for (const p of ps.results || []) (byBiz[p.business_id] = byBiz[p.business_id] || []).push(p);
  return (bs.results || []).map((b) => ({
    id: b.id, business_id: b.id, type: b.type, name_ar: b.name_ar, name_en: b.name_en || b.name_ar,
    city: b.city || '', eta: b.eta || '30–45', icon: b.icon || 'store', is_open: b.is_open ? 1 : 0,
    delivery_fee: b.delivery_fee || 0, rating: b.rating || 0, phone: b.phone || '',
    address: b.address || '', hours: b.hours || '', maps_url: b.maps_url || '', facebook_url: b.facebook_url || '', logo_url: b.logo_url || '',
    lat: b.lat, lng: b.lng,
    products: byBiz[b.id] || [],
  }));
}

async function adminProducts(env, businessId) {
  if (businessId) {
    const rows = await env.DB.prepare('SELECT * FROM products WHERE business_id = ? ORDER BY sort ASC, created_at ASC').bind(businessId).all();
    return rows.results || [];
  }
  const rows = await env.DB.prepare('SELECT * FROM products ORDER BY business_id, sort ASC, created_at ASC LIMIT 2000').all();
  return rows.results || [];
}

/* ---------- pricing ---------- */
async function priceCart(env, storeId, itemsIn) {
  const settings = await getSettings(env);
  const store = await env.DB.prepare("SELECT * FROM businesses WHERE id = ? AND status = 'active'").bind(storeId).first();
  if (!store) return { error: 'store_not_found' };
  if (!store.is_open) return { error: 'store_closed' };
  if (!Array.isArray(itemsIn) || !itemsIn.length) return { error: 'items_required' };
  if (itemsIn.length > 60) return { error: 'too_many_items' };
  const ids = [...new Set(itemsIn.map((x) => str(x && x.product_id, 60)).filter(Boolean))];
  if (!ids.length) return { error: 'items_required' };
  const ph = ids.map(() => '?').join(',');
  const rows = await env.DB.prepare('SELECT * FROM products WHERE id IN (' + ph + ')').bind(...ids).all();
  const byId = {};
  for (const p of rows.results || []) byId[p.id] = p;
  const merged = {};
  for (const it of itemsIn) {
    const pid = str(it && it.product_id, 60);
    const qty = intIn(it && it.qty, 1, 999);
    if (!pid || qty === null) return { error: 'bad_item' };
    const p = byId[pid];
    if (!p || p.business_id !== store.id || !p.available) return { error: 'product_unavailable', product_id: pid };
    if (p.stock != null && p.stock < qty) return { error: 'insufficient_stock', product_id: pid };
    merged[pid] = (merged[pid] || 0) + qty;
  }
  const items = Object.entries(merged).map(([pid, qty]) => {
    const p = byId[pid];
    return { product_id: p.id, name_ar: p.name_ar, name_en: p.name_en || p.name_ar, qty, unit_price: p.price, rx: p.rx ? 1 : 0 };
  });
  const subtotal = items.reduce((a, i) => a + i.qty * i.unit_price, 0);
  const cityKey = String(store.city || 'tri');
  const city = (settings.cities || {})[cityKey] || (settings.cities || {}).tri || { base: 3000, km: 700 };
  const delivery_fee = Math.max(0, store.delivery_fee || city.base || 0);
  const service_fee = Math.max(0, Number(settings.service_fee) || 0);
  return { store, settings, items, subtotal, delivery_fee, service_fee, city: cityKey, cityName: city.en || cityKey };
}

async function couponDiscount(env, code, subtotal) {
  const c = str(code, 30).toUpperCase();
  if (!c) return { code: null, discount: 0 };
  const row = await env.DB.prepare('SELECT * FROM coupons WHERE code = ? AND active = 1').bind(c).first();
  if (!row) return { error: 'bad_coupon' };
  if (row.expires_at && row.expires_at < now()) return { error: 'bad_coupon' };
  if (subtotal < (row.min_order || 0)) return { error: 'coupon_min_order' };
  const disc = row.type === 'percent' ? Math.round(subtotal * row.value / 100) : Math.min(subtotal, row.value);
  return { code: row.code, discount: Math.max(0, disc) };
}

async function walletBalance(env, userId) {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN amount ELSE -amount END),0) AS bal FROM customer_wallet_transactions WHERE user_id = ? AND status = 'completed'").bind(userId).first();
  return Number(r && r.bal) || 0;
}

async function orderFull(env, id) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
  if (!o) return null;
  const items = await env.DB.prepare('SELECT id, name_ar, name_en, qty, unit_price, product_id, note FROM customer_order_items WHERE order_id = ? ORDER BY rowid').bind(id).all();
  const events = await env.DB.prepare('SELECT status, note, ts FROM customer_order_events WHERE order_id = ? ORDER BY ts ASC, rowid ASC').bind(id).all();
  return { order: o, items: items.results || [], events: events.results || [] };
}

async function addEvent(env, orderId, status, note) {
  await env.DB.prepare('INSERT INTO customer_order_events (id,order_id,status,note,ts) VALUES (?,?,?,?,?)').bind(uid('oe'), orderId, status, note || '', now()).run();
}

export async function createOrder(request, env, session, body) {
  const U = session.userId;
  const idem = str(request.headers.get('idempotency-key') || (body && body.idempotency_key) || '', 80);
  if (idem) {
    const hit = await env.DB.prepare('SELECT order_id FROM idempotency_keys WHERE user_id = ? AND key = ?').bind(U, idem).first();
    if (hit && hit.order_id) return { existing: await orderFull(env, hit.order_id) };
  }
  const p = body || {};
  const priced = await priceCart(env, str(p.store_id, 60), p.items);
  if (priced.error) return priced;
  const { store, settings, items, subtotal, delivery_fee, service_fee, city } = priced;
  const payMethods = Array.isArray(settings.payment_methods) ? settings.payment_methods : ['cash'];
  const pay = ['cash', 'bank', 'wal', 'wallet'].includes(p.payment_method) ? (p.payment_method === 'wallet' ? 'wal' : p.payment_method) : 'cash';
  if (!payMethods.includes(pay)) return { error: 'payment_method_disabled' };
  const cp = await couponDiscount(env, p.coupon, subtotal);
  if (cp.error) return cp;
  const discount = cp.discount || 0;
  const total = subtotal + delivery_fee + service_fee - discount;
  if (total < 0) return { error: 'bad_total' };
  // Address: server loads it from the owner's saved addresses when an id is given.
  let address_id = null, address_text = str(p.address_text, 300);
  if (p.address_id) {
    const ad = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ? AND user_id = ?').bind(str(p.address_id, 60), U).first();
    if (!ad) return { error: 'bad_address' };
    address_id = ad.id;
    if (!address_text) address_text = [ad.area, ad.street, ad.details].filter(Boolean).join(', ');
  }
  if (!address_text) return { error: 'address_required' };
  const dlat = Number.isFinite(+p.lat) ? +p.lat : null;
  const dlng = Number.isFinite(+p.lng) ? +p.lng : null;
  const ts = now();
  const id = 'HL' + ts.toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();
  let payment_status = pay === 'bank' ? 'pending_review' : pay === 'cash' ? 'cod' : 'pending';
  if (pay === 'wal') {
    const bal = await walletBalance(env, U);
    if (bal < total) return { error: 'insufficient_balance' };
  }
  if (pay === 'wal') payment_status = 'paid';
  if (pay === 'wal') {
    await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('wt'), U, 'PAY-' + id, 'order_payment', 'debit', total, 'completed', 'wal', id, 'Order payment ' + id, ts, ts).run();
  }
  const groupId = str(p.group_id, 60) || null;
  await env.DB.prepare(`INSERT INTO customer_orders (id,user_id,store_id,store_name,store_type,status,payment_method,payment_status,subtotal,delivery_fee,service_fee,discount,total,currency,address_id,address_text,city,notes,delivery_lat,delivery_lng,group_id,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, U, store.id, store.name_ar, store.type || 'ret', 'pending', pay, payment_status, subtotal, delivery_fee, service_fee, discount, total, 'LYD', address_id, address_text, city, str(p.notes, 300), dlat, dlng, groupId, ts, ts).run();
  for (const i of items) {
    await env.DB.prepare('INSERT INTO customer_order_items (id,order_id,product_id,name_ar,name_en,qty,unit_price) VALUES (?,?,?,?,?,?,?)').bind(uid('oi'), id, i.product_id, i.name_ar, i.name_en, i.qty, i.unit_price).run();
  }
  // Decrement stock for tracked products (null stock = unlimited).
  for (const i of items) {
    await env.DB.prepare('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock IS NOT NULL').bind(i.qty, ts, i.product_id).run();
  }
  await addEvent(env, id, 'pending', 'order_created');
  if (idem) { try { await env.DB.prepare('INSERT OR IGNORE INTO idempotency_keys (user_id,key,order_id,created_at) VALUES (?,?,?,?)').bind(U, idem, id, ts).run(); } catch (e) {} }
  await ID.identityAudit(env, 'user', U, 'order_created', 'order', id, null, JSON.stringify({ total, payment_method: pay, items: items.length, store_id: store.id }), 'commerce');
  await notify(env, U, 'order_created', 'تم استلام طلبك', 'Order received', `طلبك #${id} من ${store.name_ar} قيد المراجعة.`, `Your order #${id} from ${store.name_en || store.name_ar} is awaiting confirmation.`, id);
  if (store.owner_user_id) {
    await notify(env, store.owner_user_id, 'new_order', 'طلب جديد', 'New order', `وصلك طلب جديد #${id}.`, `You received a new order #${id}.`, id);
  }
  return { created: await orderFull(env, id) };
}

/* ---------- admin: orders ---------- */
const NEXT = {
  pending: { accept: 'confirmed', reject: 'cancelled' },
  confirmed: { prepare: 'preparing', cancel: 'cancelled' },
  preparing: { out: 'out_for_delivery', cancel: 'cancelled' },
  out_for_delivery: { deliver: 'delivered' },
};
const ACT_LABEL = {
  accept: ['قبول الطلب', 'Order accepted'], reject: ['رفض الطلب', 'Order rejected'], prepare: ['بدء التجهيز', 'Preparing order'],
  out: ['الطلب في الطريق', 'Out for delivery'], deliver: ['تم التسليم', 'Order delivered'], cancel: ['إلغاء الطلب', 'Order cancelled'],
};

export async function adminOrderAction(env, admin, id, action, p) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'not_found' };
  if (o.status === 'delivered' || o.status === 'cancelled') return { error: 'order_locked' };
  if (action === 'otp') {
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const ots = now();
    await env.DB.prepare('UPDATE customer_orders SET delivery_otp = ?, delivery_otp_verified = 0, delivery_otp_attempts = 0, delivery_otp_locked_until = 0, updated_at = ? WHERE id = ?').bind(otp, ots, id).run();
    await addEvent(env, id, o.status, 'delivery_otp_generated');
    return { ok: true, otp };
  }
  const next = NEXT[o.status] && NEXT[o.status][action];
  if (!next) return { error: 'invalid_transition' };
  if ((action === 'reject' || action === 'cancel') && str(p && p.reason, 200).length < 2) return { error: 'reason_required' };
  if (action === 'deliver' && !o.driver_user_id) return { error: 'driver_required' };
  const ts = now();
  if (action === 'deliver' && o.delivery_otp && !o.delivery_otp_verified) {
    if (o.delivery_otp_locked_until && o.delivery_otp_locked_until > ts) return { error: 'otp_locked' };
    const got = str(p && p.otp, 12);
    if (!got || got !== String(o.delivery_otp)) {
      const attempts = (Number(o.delivery_otp_attempts) || 0) + 1;
      const lockedUntil = attempts >= 5 ? ts + 10 * 60 * 1000 : 0;
      await env.DB.prepare('UPDATE customer_orders SET delivery_otp_attempts = ?, delivery_otp_locked_until = ?, updated_at = ? WHERE id = ?').bind(attempts, lockedUntil, ts, id).run();
      return { error: lockedUntil ? 'otp_locked' : 'bad_otp' };
    }
  }
  const reason = str(p && p.reason, 200);
  let payStatus = o.payment_status;
  if (next === 'cancelled' && o.payment_status === 'paid') {
    // Refund to wallet is recorded as pending for finance follow-up (no silent money movement).
    await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('wt'), o.user_id, 'REF-' + o.id, 'refund', 'credit', o.total, 'pending', o.payment_method, o.id, 'Refund for order ' + o.id, ts, ts).run();
    payStatus = 'refund_pending';
  }
  let commission = o.commission || 0, courierShare = o.courier_share || 0;
  if (next === 'delivered') {
    const s = await getSettings(env);
    commission = Math.round((o.subtotal * (Number(s.commission_pct) || 0)) / 100);
    courierShare = Math.round((o.delivery_fee * (Number(s.courier_share_pct) || 0)) / 100);
  }
  let autoOtp = null;
  if (next === 'out_for_delivery') {
    const sOtp = await getSettings(env);
    if (Number(sOtp.delivery_otp_required) === 1 && (!o.delivery_otp || o.delivery_otp_verified)) {
      autoOtp = String(Math.floor(100000 + Math.random() * 900000));
    }
  }
  const otpVerified = next === 'delivered' ? 1 : (autoOtp ? 0 : (o.delivery_otp_verified || 0));
  await env.DB.prepare('UPDATE customer_orders SET status = ?, payment_status = ?, rejection_reason = ?, commission = ?, courier_share = ?, cancelled_at = ?, cancel_reason = ?, delivery_otp = ?, delivery_otp_verified = ?, delivery_otp_attempts = ?, delivery_otp_locked_until = ?, updated_at = ? WHERE id = ?')
    .bind(next, payStatus, next === 'cancelled' ? reason : o.rejection_reason, commission, courierShare, next === 'cancelled' ? ts : o.cancelled_at, next === 'cancelled' ? (reason || 'admin_cancelled') : o.cancel_reason, autoOtp || o.delivery_otp, otpVerified, autoOtp ? 0 : (o.delivery_otp_attempts || 0), autoOtp ? 0 : (o.delivery_otp_locked_until || 0), ts, id).run();
  await addEvent(env, id, next, action + (reason ? ': ' + reason : ''));
  if (autoOtp) await addEvent(env, id, next, 'delivery_otp_generated');
  await ID.identityAudit(env, 'admin', admin.email, 'order_' + action, 'order', id, o.status, next, 'commerce');
  const lab = ACT_LABEL[action] || [action, action];
  const otpAr = autoOtp ? ` رمز التسليم: ${autoOtp}.` : '';
  const otpEn = autoOtp ? ` Delivery code: ${autoOtp}.` : '';
  const bodyAr = `طلبك #${id}: ${lab[0]}${reason ? ' — ' + reason : ''}.${otpAr}`;
  const bodyEn = `Your order #${id}: ${lab[1]}${reason ? ' — ' + reason : ''}.${otpEn}`;
  await notify(env, o.user_id, 'order_' + next, lab[0], lab[1], bodyAr, bodyEn, id);
  if (next === 'delivered' && o.driver_user_id) {
    await notify(env, o.driver_user_id, 'delivery_completed', 'اكتمل التسليم', 'Delivery completed', `أكملت توصيل الطلب #${id}.`, `You completed delivery of order #${id}.`, id);
  }
  return { ok: true, status: next };
}

export async function adminAssignDriver(env, admin, id, driverId) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'not_found' };
  if (!['confirmed', 'preparing', 'out_for_delivery'].includes(o.status)) return { error: 'assign_not_allowed' };
  const did = str(driverId, 80);
  const drv = await env.DB.prepare("SELECT u.id, u.name, u.phone FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.id = ? AND r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active'").bind(did).first();
  if (!drv) return { error: 'driver_not_found' };
  await env.DB.prepare('UPDATE customer_orders SET driver_user_id = ?, driver_name = ?, driver_phone = ?, updated_at = ? WHERE id = ?').bind(drv.id, drv.name, drv.phone, now(), id).run();
  await addEvent(env, id, o.status, 'driver_assigned: ' + drv.name);
  await ID.identityAudit(env, 'admin', admin.email, 'order_driver_assigned', 'order', id, o.driver_user_id || null, drv.id, 'commerce');
  await notify(env, o.user_id, 'driver_assigned', 'تم تعيين مندوب', 'Courier assigned', `تم تعيين ${drv.name} لتوصيل طلبك #${id}.`, `${drv.name} was assigned to deliver your order #${id}.`, id);
  await notify(env, drv.id, 'new_delivery', 'مهمة توصيل جديدة', 'New delivery', `تم إسناد الطلب #${id} إليك.`, `Order #${id} was assigned to you.`, id);
  return { ok: true, driver: { id: drv.id, name: drv.name, phone: drv.phone } };
}

export async function adminRefundOrder(env, admin, id) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'not_found' };
  if (o.payment_status !== 'paid') return { error: 'invalid_transition' };
  const ts = now();
  await env.DB.prepare("UPDATE customer_orders SET payment_status = 'refunded', updated_at = ? WHERE id = ?").bind(ts, id).run();
  await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid('wt'), o.user_id, 'REF-' + id, 'refund', 'credit', o.total, 'completed', o.payment_method, id, 'Refund for order ' + id, ts, ts).run();
  await ID.identityAudit(env, 'admin', admin.email, 'order_refunded', 'order', id, 'paid', 'refunded', 'commerce');
  await notify(env, o.user_id, 'payment_refunded', 'تم استرداد مبلغ الطلب', 'Order refunded', `أُضيف مبلغ الطلب #${id} إلى محفظتك.`, `The amount of order #${id} was added to your wallet.`, id);
  return { ok: true };
}

export async function adminVerifyPayment(env, admin, id) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'not_found' };
  if (o.payment_status !== 'pending_review' && o.payment_status !== 'pending') return { error: 'invalid_transition' };
  await env.DB.prepare("UPDATE customer_orders SET payment_status = 'paid', updated_at = ? WHERE id = ?").bind(now(), id).run();
  await ID.identityAudit(env, 'admin', admin.email, 'payment_verified', 'order', id, o.payment_status, 'paid', 'commerce');
  await notify(env, o.user_id, 'payment_confirmed', 'تم تأكيد الدفع', 'Payment confirmed', `تم تأكيد دفع الطلب #${id}.`, `Payment for order #${id} was confirmed.`, id);
  return { ok: true };
}

export async function adminCancelAndRefund(env, admin, id) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'not_found' };
  if (o.payment_status !== 'paid') return { error: 'invalid_transition' };
  const ts = now();
  await env.DB.prepare('UPDATE customer_wallet_transactions SET status = ?, updated_at = ? WHERE order_id = ? AND kind = ? AND status = ?').bind('completed', ts, id, 'refund', 'pending').run();
  await env.DB.prepare("UPDATE customer_orders SET payment_status = 'refunded', updated_at = ? WHERE id = ?").bind(ts, id).run();
  await ID.identityAudit(env, 'admin', admin.email, 'refund_completed', 'order', id, 'refund_pending', 'refunded', 'commerce');
  await notify(env, o.user_id, 'payment_refunded', 'اكتمل استرداد المبلغ', 'Refund completed', `أُضيف مبلغ الطلب #${id} إلى محفظتك.`, `The amount of order #${id} was added to your wallet.`, id);
  return { ok: true };
}

/* ---------- admin: drivers ---------- */
async function listDrivers(env) {
  const rows = await env.DB.prepare("SELECT u.id, u.name, u.phone, u.haoma_id, (SELECT COUNT(*) FROM customer_orders o WHERE o.driver_user_id = u.id AND o.status = 'out_for_delivery') AS active_orders, (SELECT COUNT(*) FROM customer_orders o WHERE o.driver_user_id = u.id AND o.status = 'delivered') AS delivered FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active' ORDER BY u.name").all();
  return rows.results || [];
}

/* ---------- admin panel state (legacy panel shape from D1) ---------- */
export async function buildPanelState(env, admin) {
  const settings = await getSettings(env);
  const orders = await env.DB.prepare('SELECT * FROM customer_orders ORDER BY created_at DESC LIMIT 500').all();
  const oRows = orders.results || [];
  const items = oRows.length ? await env.DB.prepare('SELECT * FROM customer_order_items WHERE order_id IN (SELECT id FROM customer_orders ORDER BY created_at DESC LIMIT 500) ORDER BY rowid').all() : { results: [] };
  const evs = oRows.length ? await env.DB.prepare('SELECT * FROM customer_order_events WHERE order_id IN (SELECT id FROM customer_orders ORDER BY created_at DESC LIMIT 500) ORDER BY ts ASC, rowid ASC').all() : { results: [] };
  const byOrder = {}, byOrderEv = {};
  for (const i of items.results || []) (byOrder[i.order_id] = byOrder[i.order_id] || []).push(i);
  for (const e of evs.results || []) (byOrderEv[e.order_id] = byOrderEv[e.order_id] || []).push(e);
  const urows = await env.DB.prepare('SELECT id, haoma_id, phone, name, email, status, created_at FROM users ORDER BY created_at DESC LIMIT 500').all();
  const rrows = await env.DB.prepare("SELECT user_id, role_code FROM user_roles WHERE status = 'active'").all();
  const roleMap = {};
  for (const r of rrows.results || []) (roleMap[r.user_id] = roleMap[r.user_id] || []).push(r.role_code);
  const CODE = { CUSTOMER: 'c', DRIVER: 'k', MERCHANT: 'm', BUSINESS_OWNER: 'm', STORE_MANAGER: 'm', EMPLOYEE: 'm', ADMIN: 'a', SYSTEM_OWNER: 'a', RESTAURANT_OWNER: 'm', PHARMACY_OWNER: 'm', SUPERMARKET_OWNER: 'm', STORE_OWNER: 'm', HOME_BUSINESS_OWNER: 'm', SUPPORT_AGENT: 'a', OPERATIONS_MANAGER: 'a', FINANCE_MANAGER: 'a', ADMINISTRATOR: 'a' };
  const accounts = (urows.results || []).map((u) => ({
    id: u.id, name: u.name, nm: u.name, phone: u.phone, haoma_id: u.haoma_id, status: u.status,
    roles: [...new Set(['c', ...(roleMap[u.id] || []).map((r) => CODE[r]).filter(Boolean)])],
    biz: [],
  }));
  const brows = await env.DB.prepare('SELECT * FROM businesses ORDER BY created_at DESC LIMIT 500').all();
  const businesses = (brows.results || []).map((b) => ({ id: b.id, ty: b.type, ar: b.name_ar, en: b.name_en || b.name_ar, city: b.city || 'tri', eta: b.eta, open: b.is_open ? 1 : 0, owner_user_id: b.owner_user_id, status: b.status }));
  const accById = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const bizById = Object.fromEntries(businesses.map((b) => [b.id, b]));
  const ST = { pending: 0, confirmed: 0, preparing: 1, out_for_delivery: 2, delivered: 3, cancelled: 3 };
  const out = oRows.map((o) => {
    const its = byOrder[o.id] || [];
    const subTotal = its.reduce((a, i) => a + i.qty * i.unit_price, 0);
    const b = bizById[o.store_id];
    return {
      id: o.id, ts: o.created_at, city: o.city || 'tri', area: '', address: o.address_text || '', customerId: o.user_id,
      customer: (accById[o.user_id] || {}).name || '', pay: o.payment_method === 'wal' ? 'wal' : o.payment_method,
      ps: o.payment_status === 'refund_pending' ? 'paid' : o.payment_status, rcv: o.payment_status === 'pending_review' ? 'pending' : null,
      total: o.total, status: o.status, cancelled: o.status === 'cancelled', rejection: o.rejection_reason || '', cancelReason: o.cancel_reason || '',
      commission: o.commission || 0, courierShare: o.courier_share || 0, discount: o.discount || 0, driverId: o.driver_user_id || null, driverName: o.driver_name || '', driverPhone: o.driver_phone || '',
      subs: [{
        idx: 0, bizId: o.store_id, bizTy: o.store_type || (b ? b.ty : 'ret'),
        lines: its.map((i) => ({ ar: i.name_ar, en: i.name_en || i.name_ar, q: i.qty, price: i.unit_price })),
        subTotal, fee: o.delivery_fee, st: ST[o.status] == null ? 0 : ST[o.status], courierId: o.driver_user_id || null,
        ready: ['preparing', 'out_for_delivery', 'delivered'].includes(o.status) ? 1 : 0, flags: o.status === 'cancelled' ? ['cancelled'] : [],
        readyAt: null, assignedAt: null, arrive: null, pickup: null, delivery: null, deliveredAt: o.status === 'delivered' ? o.updated_at : null, closedAt: null, track: [],
      }],
      events: (byOrderEv[o.id] || []).map((e) => ({ status: e.status, note: e.note, ts: e.ts })),
      storeName: o.store_name, storeId: o.store_id,
    };
  });
  // Store owners' businesses list for account cards.
  for (const b of businesses) { if (accById[b.owner_user_id]) accById[b.owner_user_id].biz.push(b.id); }
  const auditRows = await env.DB.prepare('SELECT * FROM identity_audit ORDER BY ts DESC LIMIT 300').all();
  const audit = (auditRows.results || []).map((a, i) => ({ seq: i + 1, ts: a.ts, type: a.action, actor: a.actor_id, order: a.target_type === 'order' ? a.target_id : '', sub: null, data: { target: a.target_id }, prev: '', hash: a.hash })).reverse();
  const notifs = await env.DB.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 200').all();
  return {
    meta: { demo: false, live: true, seededAt: now() },
    admin,
    settings: {
      cities: settings.cities || {},
      mcom: Number(settings.commission_pct) || 0, ccut: Number(settings.courier_share_pct) || 0, svc: Number(settings.service_fee) || 0,
      pay: settings.payment_methods || [], pc: {}, trust: { fb: '', rStore: 300, rCust: 500, waitMin: 20, delayMin: 60, speed: 180, accMax: 100 },
    },
    accounts, businesses, orders: out,
    trust: { reports: [], ratings: [], cases: [], audit },
    reviews: { images: [], prescriptions: [], current: {} },
    comm: { version: { current: '0.6.0', latest: '0.6.0', updateUrl: '', checkedAt: 0 }, messages: [], notifications: notifs.results || [], rules: [], templates: [], signatures: [], broadcasts: [], queue: [], staff: [] },
  };
}


/* ---------- live map helpers ---------- */
async function validateCoords(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null;
  return { lat: la, lng: ln };
}

export async function recordDriverLocation(env, userId, body) {
  const v = await validateCoords(body && body.lat, body && body.lng);
  if (!v) return { error: 'bad_coords' };
  const speed = Number.isFinite(+ (body && body.speed)) ? +body.speed : null;
  const heading = Number.isFinite(+ (body && body.heading)) ? +body.heading : null;
  const accuracy = Number.isFinite(+ (body && body.accuracy)) ? +body.accuracy : null;
  const status = typeof (body && body.status) === 'string' ? String(body.status).slice(0,40) : 'available';
  const vehicle = typeof (body && body.vehicle) === 'string' && ['bike', 'car', 'van', 'truck'].includes(body.vehicle) ? body.vehicle : null;
  const ts = now();
  await env.DB.prepare('INSERT INTO driver_locations (user_id,lat,lng,speed,heading,accuracy,status,vehicle,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET lat=excluded.lat,lng=excluded.lng,speed=excluded.speed,heading=excluded.heading,accuracy=excluded.accuracy,status=excluded.status,vehicle=COALESCE(?, driver_locations.vehicle),updated_at=excluded.updated_at')
    .bind(userId, v.lat, v.lng, speed, heading, accuracy, status, vehicle || 'bike', ts, vehicle).run();
  // Sampled location history for replay/audit (never store every ping; cap retention).
  try {
    const last = await env.DB.prepare('SELECT ts FROM location_history WHERE user_id = ? ORDER BY ts DESC LIMIT 1').bind(userId).first();
    if (!last || ts - last.ts >= 20000) {
      await env.DB.prepare('INSERT INTO location_history (user_id,lat,lng,speed,heading,accuracy,status,ts) VALUES (?,?,?,?,?,?,?,?)')
        .bind(userId, v.lat, v.lng, speed, heading, accuracy, status, ts).run();
    }
    if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM location_history WHERE ts < ?').bind(ts - 7 * 24 * 60 * 60 * 1000).run();
  } catch (e) {}
  return { ok: true, updated_at: ts };
}

async function liveMapOverview(env) {
  const drivers = await env.DB.prepare("SELECT COUNT(*) AS n FROM users u JOIN user_roles r ON r.user_id=u.id WHERE r.role_code='DRIVER' AND r.status='active' AND u.status='active'").first();
  const locs = await env.DB.prepare('SELECT user_id, updated_at FROM driver_locations').all();
  const nowTs = now();
  const staleMs = 5 * 60 * 1000;
  let online = 0, available = 0, inDelivery = 0, offline = 0;
  const locMap = {};
  for (const l of (locs.results || [])) locMap[l.user_id] = l;
  const activeOrders = await env.DB.prepare("SELECT driver_user_id FROM customer_orders WHERE driver_user_id IS NOT NULL AND status='out_for_delivery'").all();
  const inDelSet = new Set((activeOrders.results || []).map((x) => x.driver_user_id));
  const drows = await env.DB.prepare("SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE r.role_code='DRIVER' AND r.status='active' AND u.status='active'").all();
  for (const d of (drows.results || [])) {
    const l = locMap[d.id];
    const isOffline = !l || (nowTs - (l.updated_at || 0) > staleMs);
    if (isOffline) { offline++; continue; }
    online++;
    if (inDelSet.has(d.id)) inDelivery++; else available++;
  }
  const stores = await env.DB.prepare("SELECT type, COUNT(*) AS n FROM businesses WHERE status='active' GROUP BY type").all();
  let activeStores = 0, pharmacies = 0;
  for (const r of (stores.results || [])) { activeStores += Number(r.n) || 0; if (r.type === 'phar') pharmacies += Number(r.n) || 0; }
  const activeOrdersCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM customer_orders WHERE status IN ('pending','confirmed','preparing','out_for_delivery')").first();
  const lateThreshold = nowTs - 60 * 60 * 1000;
  const late = await env.DB.prepare("SELECT COUNT(*) AS n FROM customer_orders WHERE status IN ('pending','confirmed','preparing','out_for_delivery') AND created_at < ?").bind(lateThreshold).first();
  return {
    drivers: { total: Number(drivers && drivers.n) || 0, online, available, in_delivery: inDelivery, offline },
    stores: { active: activeStores, pharmacies },
    orders: { active: Number(activeOrdersCount && activeOrdersCount.n) || 0, late: Number(late && late.n) || 0 },
    serverTime: nowTs,
  };
}

async function liveMapDrivers(env) {
  const drows = await env.DB.prepare("SELECT u.id, u.name, u.phone, u.haoma_id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role_code='DRIVER' AND r.status='active' AND u.status='active' ORDER BY u.name").all();
  const locs = await env.DB.prepare('SELECT * FROM driver_locations').all();
  const locMap = {};
  for (const l of (locs.results || [])) locMap[l.user_id] = l;
  const activeOrders = await env.DB.prepare("SELECT id, driver_user_id, status, store_name FROM customer_orders WHERE driver_user_id IS NOT NULL AND status IN ('confirmed','preparing','out_for_delivery')").all();
  const orderMap = {};
  for (const o of (activeOrders.results || [])) orderMap[o.driver_user_id] = o;
  const nowTs = now();
  const staleMs = 5 * 60 * 1000;
  return (drows.results || []).map((d) => {
    const l = locMap[d.id];
    const offline = !l || (nowTs - (l.updated_at || 0) > staleMs);
    const o = orderMap[d.id];
    let status = 'available';
    if (offline) status = 'offline';
    else if (o) {
      if (o.status === 'out_for_delivery') status = 'en_route_to_customer';
      else if (o.status === 'preparing') status = 'en_route_to_store';
      else status = 'receiving_order';
    }
    return {
      id: d.id, name: d.name, phone: d.phone, haoma_id: d.haoma_id,
      lat: l ? l.lat : null, lng: l ? l.lng : null,
      speed: l ? l.speed : null, heading: l ? l.heading : null, accuracy: l ? l.accuracy : null,
      status, last_update: l ? l.updated_at : null,
      current_order: o ? { id: o.id, status: o.status, store_name: o.store_name } : null,
    };
  });
}

async function liveMapBusinesses(env) {
  const rows = await env.DB.prepare('SELECT id,type,name_ar,name_en,city,status,is_open,delivery_fee,lat,lng,phone FROM businesses ORDER BY created_at DESC LIMIT 1000').all();
  return (rows.results || []).map((b) => ({
    id: b.id, type: b.type, name_ar: b.name_ar, name_en: b.name_en || b.name_ar,
    city: b.city || '', status: b.status, is_open: b.is_open ? 1 : 0,
    delivery_fee: b.delivery_fee || 0, phone: b.phone || '',
    lat: b.lat, lng: b.lng,
  }));
}

async function liveMapOrders(env) {
  const sql = `SELECT o.id, o.status, o.created_at, o.updated_at, o.city, o.address_text, o.store_id, o.store_name, o.store_type,
    o.driver_user_id, o.driver_name, o.total, o.delivery_lat, o.delivery_lng,
    b.lat AS store_lat, b.lng AS store_lng, b.type AS biz_type
    FROM customer_orders o LEFT JOIN businesses b ON b.id = o.store_id
    WHERE o.status IN ('pending','confirmed','preparing','out_for_delivery')
    ORDER BY o.created_at DESC LIMIT 300`;
  const rows = await env.DB.prepare(sql).all();
  return (rows.results || []).map((o) => ({
    id: o.id, status: o.status, created_at: o.created_at, updated_at: o.updated_at,
    city: o.city || '', address: o.address_text || '',
    store_id: o.store_id, store_name: o.store_name || '', store_type: o.store_type || o.biz_type || '',
    store_lat: o.store_lat, store_lng: o.store_lng,
    customer_lat: o.delivery_lat, customer_lng: o.delivery_lng,
    driver_id: o.driver_user_id || null, driver_name: o.driver_name || '',
    total: o.total,
  }));
}

/* ---------- router ---------- */
export async function handleCommerceApi(request, env, url, path, method) {
  const isCatalog = path === '/api/catalog' || path.startsWith('/api/catalog/');
  const isAdmin = path.startsWith('/api/admin/');
  const isAccountOrders = path.startsWith('/api/account/orders') || path.startsWith('/api/account/notifications') || path === '/api/account/coupon' || path.startsWith('/api/account/notification-preferences') || path.startsWith('/api/account/push') || path.startsWith('/api/account/fcm');
  const isDriverLoc = path === '/api/driver/location';
  const isDriverOrders = path === '/api/driver/orders' || /^\/api\/driver\/orders\/[^/]+\/deliver$/.test(path);
  const isDriverAvail = path === '/api/driver/availability';
  const isMerchantOrders = path === '/api/merchant/orders';
  const isMerchantStore = path === '/api/merchant/store';
  const isDevices = path === '/api/devices/register' || path === '/api/devices/unregister';
  if (!isCatalog && !isAdmin && !isAccountOrders && !isDriverLoc && !isDriverOrders && !isDriverAvail && !isMerchantOrders && !isMerchantStore && !isDevices) return null;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign(cors(request), { 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-allow-headers': 'content-type, idempotency-key', 'access-control-max-age': '86400' }) });
  }
  const write = !['GET', 'HEAD'].includes(method);

  /* ---------- Device registration (FCM) ---------- */
  if (isDevices) {
    const session = await ID.getIdentitySession(request, env);
    if (!session || !session.userId) return ok({ error: 'unauthorized' }, 401);
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const r = path === '/api/devices/register'
      ? await PUSH.registerDevice(env, session.userId, parsed.body || {})
      : await PUSH.unregisterDevice(env, session.userId, parsed.body || {});
    if (r.error) return ok({ error: r.error }, 400);
    return ok(r);
  }

  if (isCatalog) {
    if (method !== 'GET') return corsJson(request, { error: 'method_not_allowed' }, 405);
    const stores = await catalog(env);
    if (path === '/api/catalog') {
      const st = await getSettings(env);
      const config = { service_fee: Number(st.service_fee) || 0, payment_methods: Array.isArray(st.payment_methods) ? st.payment_methods : ['cash'], cities: st.cities || {} };
      return corsJson(request, { stores, config, serverTime: now() });
    }
    const id = decodeURIComponent(path.slice('/api/catalog/'.length));
    const s = stores.find((x) => x.id === id);
    if (!s) return corsJson(request, { error: 'not_found' }, 404);
    return corsJson(request, { store: s, serverTime: now() });
  }

  if (isDriverLoc) {
    if (method !== 'POST') return corsJson(request, { error: 'method_not_allowed' }, 405);
    if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const roles = await ID.activeRoles(env, session.userId);
    if (!roles.includes('DRIVER')) return corsJson(request, { error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return corsJson(request, { error: parsed.error }, 400);
    const r = await recordDriverLocation(env, session.userId, parsed.body || {});
    if (r.error) return corsJson(request, { error: r.error }, 400);
    return corsJson(request, r);
  }

  if (isDriverOrders) {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const roles = await ID.activeRoles(env, session.userId);
    if (!roles.includes('DRIVER')) return corsJson(request, { error: 'forbidden' }, 403);
    const safeOrder = (o) => { const c = Object.assign({}, o); delete c.delivery_otp; delete c.delivery_otp_attempts; delete c.delivery_otp_locked_until; return c; };
    if (method === 'GET' && path === '/api/driver/orders') {
      const rows = await env.DB.prepare("SELECT * FROM customer_orders WHERE driver_user_id = ? ORDER BY created_at DESC LIMIT 100").bind(session.userId).all();
      return corsJson(request, { orders: (rows.results || []).map(safeOrder) });
    }
    const dm = path.match(/^\/api\/driver\/orders\/([^/]+)\/deliver$/);
    if (dm && method === 'POST') {
      if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
      const id = decodeURIComponent(dm[1]);
      const parsed = await readBody(request);
      if (parsed.error) return corsJson(request, { error: parsed.error }, 400);
      const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
      if (!o || o.driver_user_id !== session.userId) return corsJson(request, { error: 'not_found' }, 404);
      if (o.status !== 'out_for_delivery') return corsJson(request, { error: 'invalid_transition' }, 409);
      const ts = now();
      if (o.delivery_otp && !o.delivery_otp_verified) {
        if (o.delivery_otp_locked_until && o.delivery_otp_locked_until > ts) return corsJson(request, { error: 'otp_locked' }, 429);
        const got = str(parsed.body && parsed.body.otp, 12);
        if (!got || got !== String(o.delivery_otp)) {
          const attempts = (Number(o.delivery_otp_attempts) || 0) + 1;
          const lockedUntil = attempts >= 5 ? ts + 10 * 60 * 1000 : 0;
          await env.DB.prepare('UPDATE customer_orders SET delivery_otp_attempts = ?, delivery_otp_locked_until = ?, updated_at = ? WHERE id = ?').bind(attempts, lockedUntil, ts, id).run();
          return corsJson(request, { error: lockedUntil ? 'otp_locked' : 'bad_otp' }, lockedUntil ? 429 : 400);
        }
      }
      const s = await getSettings(env);
      const commission = Math.round((o.subtotal * (Number(s.commission_pct) || 0)) / 100);
      const courierShare = Math.round((o.delivery_fee * (Number(s.courier_share_pct) || 0)) / 100);
      const up = await env.DB.prepare("UPDATE customer_orders SET status = 'delivered', commission = ?, courier_share = ?, delivery_otp_verified = 1, delivery_otp_attempts = 0, delivery_otp_locked_until = 0, updated_at = ? WHERE id = ? AND driver_user_id = ? AND status = 'out_for_delivery'")
        .bind(commission, courierShare, ts, id, session.userId).run();
      const changes = up && up.meta ? Number(up.meta.changes || 0) : 0;
      if (!changes) return corsJson(request, { error: 'invalid_transition' }, 409);
      await addEvent(env, id, 'delivered', 'deliver: driver');
      await ID.identityAudit(env, 'driver', session.userId, 'order_delivered', 'order', id, 'out_for_delivery', 'delivered', 'commerce');
      await notify(env, o.user_id, 'order_delivered', 'تم التسليم', 'Order delivered', `تم توصيل طلبك #${id}.`, `Your order #${id} was delivered.`, id);
      await notify(env, session.userId, 'delivery_completed', 'اكتمل التسليم', 'Delivery completed', `أكملت توصيل الطلب #${id}.`, `You completed delivery of order #${id}.`, id);
      return corsJson(request, { ok: true, status: 'delivered', order_id: id });
    }
    return corsJson(request, { error: 'method_not_allowed' }, 405);
  }

  if (isDriverAvail) {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const roles = await ID.activeRoles(env, session.userId);
    if (!roles.includes('DRIVER')) return corsJson(request, { error: 'forbidden' }, 403);
    if (method === 'GET') {
      const r = await env.DB.prepare('SELECT status, available, updated_at FROM driver_locations WHERE user_id = ?').bind(session.userId).first();
      return corsJson(request, { status: (r && r.status) || 'offline', available: !!(r && r.available), updated_at: r && r.updated_at });
    }
    if (method !== 'POST') return corsJson(request, { error: 'method_not_allowed' }, 405);
    if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return corsJson(request, { error: parsed.error }, 400);
    const p = parsed.body || {};
    const status = ['available', 'busy', 'offline'].includes(p.status) ? p.status : null;
    if (!status) return corsJson(request, { error: 'bad_request' }, 400);
    const avail = status === 'available' ? 1 : 0;
    await env.DB.prepare('INSERT INTO driver_locations (user_id, lat, lng, status, available, updated_at) VALUES (?,?,0,?,?,?) ON CONFLICT(user_id) DO UPDATE SET status=excluded.status, available=excluded.available, updated_at=excluded.updated_at').bind(session.userId, 0, status, avail, now()).run();
    await env.DB.prepare('UPDATE driver_locations SET status = ?, available = ?, updated_at = ? WHERE user_id = ?').bind(status, avail, now(), session.userId).run();
    return corsJson(request, { ok: true, status, available: !!avail });
  }

  if (isMerchantOrders) {
    if (method !== 'GET') return corsJson(request, { error: 'method_not_allowed' }, 405);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const roles = await ID.activeRoles(env, session.userId);
    if (!roles.includes('MERCHANT') && !roles.includes('BUSINESS_OWNER') && !roles.includes('STORE_MANAGER') && !roles.includes('RESTAURANT_OWNER') && !roles.includes('PHARMACY_OWNER') && !roles.includes('SUPERMARKET_OWNER') && !roles.includes('STORE_OWNER') && !roles.includes('HOME_BUSINESS_OWNER')) return corsJson(request, { error: 'forbidden' }, 403);
    const stores = await env.DB.prepare('SELECT id FROM businesses WHERE owner_user_id = ?').bind(session.userId).all();
    const storeIds = (stores.results || []).map((s) => s.id);
    if (!storeIds.length) return corsJson(request, { orders: [] });
    const ph = storeIds.map(() => '?').join(',');
    const rows = await env.DB.prepare(`SELECT * FROM customer_orders WHERE store_id IN (${ph}) ORDER BY created_at DESC LIMIT 100`).bind(...storeIds).all();
    return corsJson(request, { orders: rows.results || [] });
  }

  if (isMerchantStore) {
    if (method !== 'GET') return corsJson(request, { error: 'method_not_allowed' }, 405);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const roles = await ID.activeRoles(env, session.userId);
    if (!roles.includes('MERCHANT') && !roles.includes('BUSINESS_OWNER') && !roles.includes('STORE_MANAGER') && !roles.includes('RESTAURANT_OWNER') && !roles.includes('PHARMACY_OWNER') && !roles.includes('SUPERMARKET_OWNER') && !roles.includes('STORE_OWNER') && !roles.includes('HOME_BUSINESS_OWNER')) return corsJson(request, { error: 'forbidden' }, 403);
    const stores = await env.DB.prepare('SELECT * FROM businesses WHERE owner_user_id = ?').bind(session.userId).all();
    return corsJson(request, { stores: stores.results || [] });
  }

  if (isAccountOrders) {
    if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const U = session.userId;
    const ok = (d, s) => corsJson(request, d, s || 200);
    if (method === 'POST' && path === '/api/account/orders') {
      const parsed = await readBody(request);
      if (parsed.error) return ok({ error: parsed.error }, 400);
      const r = await createOrder(request, env, session, parsed.body || {});
      if (r.error) return ok({ error: r.error, product_id: r.product_id }, r.error === 'store_not_found' ? 404 : 400);
      if (r.existing) return ok(r.existing, 200);
      return ok(r.created, 201);
    }
    if (method === 'POST' && path === '/api/account/coupon') {
      const parsed = await readBody(request);
      if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const priced = await priceCart(env, str(p.store_id, 60), p.items);
      if (priced.error) return ok({ error: priced.error }, 400);
      const cp = await couponDiscount(env, p.code, priced.subtotal);
      if (cp.error) return ok({ error: cp.error }, 400);
      const total = priced.subtotal + priced.delivery_fee + priced.service_fee - cp.discount;
      return ok({ coupon: cp.code, discount: cp.discount, subtotal: priced.subtotal, delivery_fee: priced.delivery_fee, service_fee: priced.service_fee, total: Math.max(0, total) });
    }
    if (method === 'GET' && path === '/api/account/notifications') {
      const qs = url.searchParams;
      let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
      let limit = parseInt(qs.get('limit') || '20', 10); if (!Number.isFinite(limit) || limit < 1) limit = 20; limit = Math.min(50, limit);
      const tot = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?').bind(U).first();
      const unread = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(U).first();
      const rows = await env.DB.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?').bind(U, limit, (page - 1) * limit).all();
      return ok({ notifications: rows.results || [], total: Number(tot && tot.n) || 0, unread: Number(unread && unread.n) || 0, page, limit });
    }
    const rm = path.match(/^\/api\/account\/notifications\/([^/]+)\/read$/);
    if (method === 'POST' && rm) {
      const id = decodeURIComponent(rm[1]);
      const ex = await env.DB.prepare('SELECT id FROM notifications WHERE id = ? AND user_id = ?').bind(id, U).first();
      if (!ex) return ok({ error: 'not_found' }, 404);
      await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').bind(now(), id, U).run();
      return ok({ ok: true });
    }
    if (method === 'POST' && path === '/api/account/notifications/read-all') {
      await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(now(), U).run();
      return ok({ ok: true });
    }

    // ---- VAPID public key ----
    if (method === 'GET' && path === '/api/account/push/vapid-public-key') {
      return ok({ publicKey: PUSH.vapidPublicKey(env) });
    }
    // ---- push subscribe ----
    if (method === 'POST' && path === '/api/account/push/subscribe') {
      const parsed = await readBody(request);
      if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const endpoint = (typeof p.endpoint === 'string' ? p.endpoint.trim() : '');
      const keys = (p.keys && typeof p.keys === 'object') ? p.keys : {};
      const p256dh = (typeof keys.p256dh === 'string') ? keys.p256dh.trim() : '';
      const auth = (typeof keys.auth === 'string') ? keys.auth.trim() : '';
      if (!endpoint || !p256dh || !auth) return ok({ error: 'bad_subscription' }, 400);
      // Validate endpoint URL
      try { new URL(endpoint); } catch (e) { return ok({ error: 'bad_endpoint' }, 400); }
      const ua = String(request.headers.get('user-agent') || '').slice(0, 200);
      const roles = await ID.activeRoles(env, U);
      const role = (roles && roles[0]) || 'CUSTOMER';
      const id = uid('ps');
      try {
        await env.DB.prepare('INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,user_agent,role,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, user_agent=excluded.user_agent, role=excluded.role, revoked_at=NULL, last_used=?')
          .bind(id, U, endpoint, p256dh, auth, ua, role, now(), now()).run();
      } catch (e) {
        // fallback for older D1 without upsert: try update then insert
        try { await env.DB.prepare('UPDATE push_subscriptions SET user_id=?, p256dh=?, auth=?, user_agent=?, role=?, revoked_at=NULL, last_used=? WHERE endpoint=?').bind(U, p256dh, auth, ua, role, now(), endpoint).run(); } catch (e2) {}
        const ex = await env.DB.prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first();
        if (!ex) {
          try { await env.DB.prepare('INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,user_agent,role,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, U, endpoint, p256dh, auth, ua, role, now()).run(); } catch (e3) { return ok({ error: 'subscribe_failed' }, 500); }
        }
      }
      return ok({ ok: true });
    }
    if (method === 'POST' && path === '/api/account/push/unsubscribe') {
      const parsed = await readBody(request);
      const p = (parsed && parsed.body) ? parsed.body : {};
      const endpoint = (typeof p.endpoint === 'string') ? p.endpoint.trim() : '';
      if (endpoint) {
        await env.DB.prepare('UPDATE push_subscriptions SET revoked_at = ? WHERE user_id = ? AND endpoint = ?').bind(now(), U, endpoint).run();
      } else {
        await env.DB.prepare('UPDATE push_subscriptions SET revoked_at = ? WHERE user_id = ?').bind(now(), U).run();
      }
      return ok({ ok: true });
    }
    if (method === 'GET' && path === '/api/account/push/subscriptions') {
      const rows = await env.DB.prepare('SELECT id, endpoint, user_agent, role, created_at, last_used, revoked_at FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC').bind(U).all();
      return ok({ subscriptions: rows.results || [] });
    }
    // ---- FCM (Android) token registration ----
    if (method === 'POST' && path === '/api/account/fcm/register') {
      const parsed = await readBody(request);
      if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const token = (typeof p.token === 'string') ? p.token.trim() : '';
      const platform = (typeof p.platform === 'string') ? p.platform.trim().slice(0, 20) : 'android';
      if (!token || token.length < 10 || token.length > 4096) return ok({ error: 'bad_token' }, 400);
      const ts = now();
      const id = uid('ft');
      try {
        await env.DB.prepare('INSERT INTO fcm_tokens (id,user_id,token,platform,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id, platform=excluded.platform, updated_at=excluded.updated_at')
          .bind(id, U, token, platform, ts, ts).run();
      } catch (e) {
        const ex = await env.DB.prepare('SELECT id FROM fcm_tokens WHERE token = ?').bind(token).first();
        if (ex) await env.DB.prepare('UPDATE fcm_tokens SET user_id=?, platform=?, updated_at=? WHERE token=?').bind(U, platform, ts, token).run();
        else await env.DB.prepare('INSERT INTO fcm_tokens (id,user_id,token,platform,created_at,updated_at) VALUES (?,?,?,?,?,?)').bind(id, U, token, platform, ts, ts).run();
      }
      return ok({ ok: true });
    }
    if (method === 'POST' && path === '/api/account/fcm/unregister') {
      const parsed = await readBody(request);
      const p = (parsed && parsed.body) ? parsed.body : {};
      const token = (typeof p.token === 'string') ? p.token.trim() : '';
      if (token) await env.DB.prepare('DELETE FROM fcm_tokens WHERE user_id = ? AND token = ?').bind(U, token).run();
      else await env.DB.prepare('DELETE FROM fcm_tokens WHERE user_id = ?').bind(U).run();
      return ok({ ok: true });
    }
    if (method === 'GET' && path === '/api/account/fcm/tokens') {
      const rows = await env.DB.prepare('SELECT id, platform, created_at, updated_at FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at DESC').bind(U).all();
      return ok({ tokens: rows.results || [] });
    }
    // ---- notification preferences ----
    if (method === 'GET' && path === '/api/account/notification-preferences') {
      const row = await env.DB.prepare('SELECT prefs, updated_at FROM notification_preferences WHERE user_id = ?').bind(U).first();
      let prefs = {};
      if (row && row.prefs) { try { prefs = JSON.parse(row.prefs); } catch (e) { prefs = {}; } }
      return ok({ preferences: prefs, updated_at: row ? row.updated_at : null });
    }
    if (method === 'POST' && path === '/api/account/notification-preferences') {
      const parsed = await readBody(request);
      if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const prefs = (p.preferences && typeof p.preferences === 'object') ? p.preferences : p;
      const clean = {};
      // whitelist keys
      const allowed = ['on', 'vol', 'vib', 'dnd', 'dndStart', 'dndEnd', 'events'];
      for (const k of allowed) { if (Object.prototype.hasOwnProperty.call(prefs, k)) clean[k] = prefs[k]; }
      await env.DB.prepare('INSERT INTO notification_preferences (user_id, prefs, updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET prefs=excluded.prefs, updated_at=excluded.updated_at')
        .bind(U, JSON.stringify(clean), now()).run().catch(async () => {
          const ex = await env.DB.prepare('SELECT user_id FROM notification_preferences WHERE user_id = ?').bind(U).first();
          if (ex) await env.DB.prepare('UPDATE notification_preferences SET prefs=?, updated_at=? WHERE user_id=?').bind(JSON.stringify(clean), now(), U).run();
          else await env.DB.prepare('INSERT INTO notification_preferences (user_id, prefs, updated_at) VALUES (?,?,?)').bind(U, JSON.stringify(clean), now()).run();
        });
      return ok({ ok: true });
    }
    return null; // other /api/account/orders* routes are handled by account.js
  }

  /* ---------- admin ---------- */
  const token = (() => {
    const h = request.headers.get('cookie') || '';
    for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === 'hc_sid') return part.slice(i + 1).trim(); }
    return '';
  })();
  if (!token) return json({ error: 'unauthorized' }, 401);
  const th = await sha256(token);
  const arow = await env.DB.prepare('SELECT s.expires_at, a.id, a.name, a.email, a.role FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?').bind(th).first();
  if (!arow || arow.expires_at < now()) return json({ error: 'unauthorized' }, 401);
  const admin = { id: arow.id, name: arow.name, email: arow.email, role: arow.role || 'owner' };
  if (write && !originOkPanel(request)) return json({ error: 'forbidden' }, 403);
  const ok = (d, s) => json(d, s || 200);

  if (method === 'GET' && path === '/api/admin/orders') {
    const qs = url.searchParams;
    let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
    let limit = parseInt(qs.get('limit') || '20', 10); if (!Number.isFinite(limit) || limit < 1) limit = 20; limit = Math.min(100, limit);
    const st = qs.get('status') || '';
    const q = str(qs.get('q') || '', 60);
    const sortMap = { created_at: 'o.created_at', total: 'o.total', updated_at: 'o.updated_at' };
    const scol = sortMap[qs.get('sort')] || 'o.created_at';
    const dir = String(qs.get('order') || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const where = []; const binds = [];
    if (ORDER_STATUSES.includes(st)) { where.push('o.status = ?'); binds.push(st); }
    if (q) { where.push('(o.id LIKE ? OR o.store_name LIKE ? OR o.customer_name LIKE ? OR u.phone LIKE ?)'); const like = '%' + q + '%'; binds.push(like, like, like, like); }
    const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const base = ' FROM customer_orders o LEFT JOIN users u ON u.id = o.user_id';
    const tot = binds.length ? await env.DB.prepare('SELECT COUNT(*) AS n' + base + w).bind(...binds).first() : await env.DB.prepare('SELECT COUNT(*) AS n' + base + w).first();
    const sql = 'SELECT o.*, u.name AS customer_name, u.phone AS customer_phone' + base + w + ' ORDER BY ' + scol + ' ' + dir + ', o.rowid DESC LIMIT ? OFFSET ?';
    const rows = binds.length ? await env.DB.prepare(sql).bind(...binds, limit, (page - 1) * limit).all() : await env.DB.prepare(sql).bind(limit, (page - 1) * limit).all();
    return ok({ orders: rows.results || [], total: Number(tot && tot.n) || 0, page, limit });
  }
  const om = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
  if (method === 'GET' && om) {
    const r = await orderFull(env, decodeURIComponent(om[1]));
    if (!r) return ok({ error: 'not_found' }, 404);
    const cust = await env.DB.prepare('SELECT id, name, phone, haoma_id FROM users WHERE id = ?').bind(r.order.user_id).first();
    r.customer = cust || null;
    return ok(r);
  }
  const oam = path.match(/^\/api\/admin\/orders\/([^/]+)\/(status|assign|refund|verify-payment|complete-refund)$/);
  if (method === 'POST' && oam) {
    const id = decodeURIComponent(oam[1]);
    const act = oam[2];
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    let r;
    if (act === 'status') r = await adminOrderAction(env, admin, id, str(p.action, 20), p);
    else if (act === 'assign') r = await adminAssignDriver(env, admin, id, p.driver_id);
    else if (act === 'refund') r = await adminRefundOrder(env, admin, id);
    else if (act === 'verify-payment') r = await adminVerifyPayment(env, admin, id);
    else r = await adminCancelAndRefund(env, admin, id);
    if (r.error) return ok({ error: r.error }, r.error === 'not_found' ? 404 : 400);
    return ok(r);
  }

  // Smart dispatch suggestion (nearest available drivers)
  if (method === 'GET' && path === '/api/admin/dispatch/suggest') {
    const oid = str(url.searchParams.get('order_id') || '', 60);
    if (!oid) return ok({ error: 'order_id_required' }, 400);
    const r = await suggestDriver(env, oid);
    if (r.error) return ok({ error: r.error }, 404);
    return ok(r);
  }
  // Operations control tower alerts
  if (method === 'GET' && path === '/api/admin/ops/alerts') {
    const r = await opsAlerts(env);
    return ok(r);
  }

  // Dispatch: auto-assign nearest available courier
  if (method === 'POST' && path === '/api/admin/dispatch/auto-assign') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const oid = str(p.order_id, 60);
    if (!oid) return ok({ error: 'order_id_required' }, 400);
    const r = await autoAssignDriver(env, admin, oid);
    if (r.error) return ok({ error: r.error }, r.error === 'not_found' ? 404 : 400);
    return ok(r);
  }
  // Dispatch: unassign courier
  if (method === 'POST' && path === '/api/admin/dispatch/unassign') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const oid = str(p.order_id, 60);
    if (!oid) return ok({ error: 'order_id_required' }, 400);
    const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(oid).first();
    if (!o) return ok({ error: 'not_found' }, 404);
    await env.DB.prepare('UPDATE customer_orders SET driver_user_id = NULL, driver_name = NULL, driver_phone = NULL, updated_at = ? WHERE id = ?').bind(now(), oid).run();
    await addEvent(env, oid, o.status, 'driver_unassigned');
    await ID.identityAudit(env, 'admin', admin.email, 'order_driver_unassigned', 'order', oid, o.driver_user_id || null, null, 'commerce');
    return ok({ ok: true });
  }
  // Dispatch: exceptions feed
  if (method === 'GET' && path === '/api/admin/dispatch/exceptions') {
    const r = await dispatchExceptions(env);
    return ok(r);
  }
  // Dispatch: driver performance
  if (method === 'GET' && path === '/api/admin/dispatch/performance') {
    const days = intIn(url.searchParams.get('days') || 30, 1, 365);
    const r = await driverPerformance(env, days || 30);
    return ok(r);
  }
  // Dispatch: settlement summary
  if (method === 'GET' && path === '/api/admin/dispatch/settlement') {
    const r = await settlementSummary(env);
    return ok(r);
  }
  // Driver availability toggle (admin)
  if (method === 'POST' && path === '/api/admin/drivers/availability') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const did = str(p.driver_id, 80);
    const status = ['available', 'busy', 'offline'].includes(p.status) ? p.status : null;
    if (!did || !status) return ok({ error: 'bad_request' }, 400);
    await env.DB.prepare('INSERT INTO driver_locations (user_id, lat, lng, status, available, updated_at) VALUES (?,?,0,?,?,?) ON CONFLICT(user_id) DO UPDATE SET status=excluded.status, available=excluded.available, updated_at=excluded.updated_at').bind(did, 0, status, status === 'available' ? 1 : 0, now()).run();
    // ensure row exists with lat/lng 0 default; better update only status if exists
    await env.DB.prepare('UPDATE driver_locations SET status = ?, available = ?, updated_at = ? WHERE user_id = ?').bind(status, status === 'available' ? 1 : 0, now(), did).run();
    return ok({ ok: true });
  }

  /* ---------- SENDOS-style operations endpoints (restored) ---------- */
  if (method === 'GET' && path === '/api/admin/dispatch/board') return ok(await dispatchBoard(env));
  if (method === 'GET' && path === '/api/admin/dispatch/candidates') {
    const oid = str(url.searchParams.get('order_id') || '', 60);
    if (!oid) return ok({ error: 'order_id_required' }, 400);
    const r = await dispatchCandidates(env, oid);
    if (r.error) return ok({ error: r.error }, r.error === 'not_found' ? 404 : 400);
    return ok(r);
  }
  if (method === 'GET' && path === '/api/admin/exceptions') {
    const nowMs = now();
    const list = await opsExceptions(env, nowMs);
    return ok({ exceptions: list, generated_at: nowMs });
  }
  if (method === 'GET' && path === '/api/admin/drivers/performance') return ok(await driverPerformance(env, url.searchParams.get('days')));
  /* ---------- Firebase push (FCM) admin ---------- */
  if (method === 'GET' && path === '/api/admin/devices') {
    const rows = await env.DB.prepare("SELECT d.token, d.user_id, d.platform, d.app, d.device, d.active, d.created_at, d.updated_at, u.name AS user_name, u.phone AS user_phone FROM device_tokens d LEFT JOIN users u ON u.id = d.user_id ORDER BY d.updated_at DESC LIMIT 200").all();
    const devices = rows.results || [];
    const configured = !!(env && env.FIREBASE_SERVICE_ACCOUNT);
    return ok({ devices, total: devices.length, active: devices.filter((d) => d.active).length, configured });
  }
  if (method === 'POST' && path === '/api/admin/push/test') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const target = str(p.user_id, 80);
    if (!target) return ok({ error: 'user_required' }, 400);
    const r = await PUSH.sendPushToUser(env, target, { title: str(p.title, 120) || 'هيتلك', body: str(p.body, 300) || 'إشعار تجريبي', data: { type: 'test', order_id: str(p.order_id, 60) || '' } });
    if (r.skipped === 'not_configured') return ok({ error: 'push_not_configured' }, 503);
    await ID.identityAudit(env, 'admin', admin.email, 'push_test_sent', 'user', target, null, JSON.stringify(r), 'push');
    return ok(r);
  }
  if (method === 'GET' && path === '/api/admin/settlements') return ok(await financialSettlements(env, url.searchParams.get('days')));
  if (method === 'GET' && path === '/api/admin/merchants/ops') return ok(await merchantOps(env, url.searchParams.get('days')));

  // Stores (businesses) + products
  if (method === 'GET' && path === '/api/admin/stores') {
    const rows = await env.DB.prepare('SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.business_id = b.id) AS products, (SELECT COUNT(*) FROM customer_orders o WHERE o.business_id = b.id) AS orders_count FROM businesses b ORDER BY b.created_at DESC LIMIT 500').all();
    const stores = rows.results || [];
    const owners = await env.DB.prepare("SELECT ur.user_id, ur.role_code, u.name, u.phone FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE ur.role_code IN ('BUSINESS_OWNER','MERCHANT','DRIVER','RESTAURANT_OWNER','PHARMACY_OWNER','SUPERMARKET_OWNER','STORE_OWNER','HOME_BUSINESS_OWNER') AND ur.status = 'active'").all();
    return ok({ stores, owners: owners.results || [] });
  }
  if (method === 'POST' && path === '/api/admin/stores') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const type = ['rest', 'groc', 'phar', 'ret', 'hb'].includes(p.type) ? p.type : '';
    const name_ar = str(p.name_ar, 80);
    const name_en = str(p.name_en, 80) || name_ar;
    const owner = str(p.owner_user_id, 80);
    if (!type || name_ar.length < 2) return ok({ error: 'bad_request' }, 400);
    let bid = '';
    const city = str(p.city, 30) || 'tri';
    if (owner) {
      const r = await ID.createBusiness(env, { type, name_ar, name_en, city, owner_user_id: owner }, admin.email);
      if (r.error) return ok({ error: r.error }, 400);
      bid = r.id;
    } else {
      // Admin-owned store: created by the panel without a merchant user account.
      bid = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      await env.DB.prepare('INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(bid, type, name_ar, name_en, city, '', 'active', now()).run();
      await ID.identityAudit(env, 'admin', admin.email, 'business_created', 'business', bid, null, JSON.stringify({ type, name_ar, owner_user_id: '', admin_owned: true }), '');
    }
    const fee = intIn(p.delivery_fee, 0, 1000000);
    const lat = (p.lat === null || p.lat === undefined || p.lat === '') ? null : (Number.isFinite(+p.lat) && +p.lat >= -90 && +p.lat <= 90 ? +p.lat : null);
    const lng = (p.lng === null || p.lng === undefined || p.lng === '') ? null : (Number.isFinite(+p.lng) && +p.lng >= -180 && +p.lng <= 180 ? +p.lng : null);
    const is_open = (p.is_open === 0 || p.is_open === false) ? 0 : 1;
    await env.DB.prepare('UPDATE businesses SET eta = ?, icon = ?, delivery_fee = ?, phone = ?, is_open = ?, status = ?, lat = ?, lng = ?, description = ? WHERE id = ?')
      .bind(str(p.eta, 20) || '30–45', str(p.icon, 20) || 'store', fee === null ? 0 : fee, str(p.phone, 30), is_open, 'active', lat, lng, str(p.description, 500), bid).run();
    await ID.identityAudit(env, 'admin', admin.email, 'business_created', 'business', bid, null, JSON.stringify({ type, name_ar, owner_user_id: owner, delivery_fee: fee || 0 }), 'commerce');
    return ok({ ok: true, id: bid });
  }
  const sm = path.match(/^\/api\/admin\/stores\/([^/]+)$/);
  if (sm && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(sm[1]);
    const cur = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(id).first();
    if (!cur) return ok({ error: 'not_found' }, 404);
    if (method === 'DELETE') {
      await env.DB.prepare("UPDATE businesses SET status = 'suspended' WHERE id = ?").bind(id).run();
      await env.DB.prepare('UPDATE products SET available = 0, updated_at = ? WHERE business_id = ?').bind(now(), id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'business_suspended', 'business', id, cur.status, 'suspended', 'commerce');
      return ok({ ok: true });
    }
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const name_ar = p.name_ar !== undefined ? str(p.name_ar, 80) : cur.name_ar;
    const name_en = p.name_en !== undefined ? str(p.name_en, 80) : cur.name_en;
    const type = p.type !== undefined && ['rest', 'groc', 'phar', 'ret', 'hb'].includes(p.type) ? p.type : cur.type;
    const city = p.city !== undefined ? str(p.city, 30) : cur.city;
    const status = p.status !== undefined && ['active', 'suspended', 'pending', 'archived'].includes(p.status) ? p.status : cur.status;
    const eta = p.eta !== undefined ? str(p.eta, 20) : cur.eta;
    const fee = p.delivery_fee !== undefined ? intIn(p.delivery_fee, 0, 1000000) : cur.delivery_fee;
    if (fee === null) return ok({ error: 'bad_fee' }, 400);
    const is_open = p.is_open !== undefined ? (p.is_open ? 1 : 0) : cur.is_open;
    const phone = p.phone !== undefined ? str(p.phone, 30) : cur.phone;
    const lat = p.lat !== undefined ? (p.lat === null || p.lat === '' ? null : (Number.isFinite(+p.lat) ? +p.lat : cur.lat)) : cur.lat;
    const lng = p.lng !== undefined ? (p.lng === null || p.lng === '' ? null : (Number.isFinite(+p.lng) ? +p.lng : cur.lng)) : cur.lng;
    if (name_ar.length < 2) return ok({ error: 'name_required' }, 400);
    const archived_at = status === 'archived' ? (cur.archived_at || now()) : null;
    const description = p.description !== undefined ? str(p.description, 500) : (cur.description || '');
    await env.DB.prepare('UPDATE businesses SET type=?, name_ar=?, name_en=?, city=?, status=?, eta=?, delivery_fee=?, is_open=?, phone=?, lat=?, lng=?, description=?, archived_at=? WHERE id=?')
      .bind(type, name_ar, name_en, city, status, eta, fee, is_open, phone, lat, lng, description, archived_at, id).run();
    await ID.identityAudit(env, 'admin', admin.email, 'business_updated', 'business', id, JSON.stringify({ status: cur.status, is_open: cur.is_open }), JSON.stringify({ status, is_open }), 'commerce');
    return ok({ ok: true });
  }

  if (method === 'GET' && path === '/api/admin/products') {
    return ok({ products: await adminProducts(env, url.searchParams.get('business_id') || '') });
  }
  if (method === 'POST' && path === '/api/admin/products') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const bid = str(p.business_id, 60);
    const name_ar = str(p.name_ar, 120);
    const price = intIn(p.price, 0, 100000000);
    if (!bid || name_ar.length < 1 || price === null) return ok({ error: 'bad_request' }, 400);
    const b = await env.DB.prepare('SELECT id FROM businesses WHERE id = ?').bind(bid).first();
    if (!b) return ok({ error: 'store_not_found' }, 404);
    const id = uid('pr'), ts = now();
    await env.DB.prepare('INSERT INTO products (id,business_id,name_ar,name_en,description,price,category,rx,available,sort,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, bid, name_ar, str(p.name_en, 120) || name_ar, str(p.description, 300), price, str(p.category, 40), p.rx ? 1 : 0, p.available === 0 ? 0 : 1, intIn(p.sort, 0, 10000) || 0, ts, ts).run();
    await ID.identityAudit(env, 'admin', admin.email, 'product_created', 'product', id, null, JSON.stringify({ business_id: bid, price }), 'commerce');
    return ok({ ok: true, id }, 201);
  }
  const pm = path.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (pm && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(pm[1]);
    const cur = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!cur) return ok({ error: 'not_found' }, 404);
    if (method === 'DELETE') {
      await env.DB.prepare('UPDATE products SET available = 0, updated_at = ? WHERE id = ?').bind(now(), id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'product_disabled', 'product', id, cur.available, 0, 'commerce');
      return ok({ ok: true });
    }
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const name_ar = p.name_ar !== undefined ? str(p.name_ar, 120) : cur.name_ar;
    const name_en = p.name_en !== undefined ? str(p.name_en, 120) : cur.name_en;
    const price = p.price !== undefined ? intIn(p.price, 0, 100000000) : cur.price;
    const available = p.available !== undefined ? (p.available ? 1 : 0) : cur.available;
    const rx = p.rx !== undefined ? (p.rx ? 1 : 0) : cur.rx;
    const sort = p.sort !== undefined ? (intIn(p.sort, 0, 10000) || 0) : cur.sort;
    if (name_ar.length < 1 || price === null) return ok({ error: 'bad_request' }, 400);
    await env.DB.prepare('UPDATE products SET name_ar=?, name_en=?, price=?, available=?, rx=?, sort=?, updated_at=? WHERE id=?').bind(name_ar, name_en, price, available, rx, sort, now(), id).run();
    await ID.identityAudit(env, 'admin', admin.email, 'product_updated', 'product', id, JSON.stringify({ price: cur.price, available: cur.available }), JSON.stringify({ price, available }), 'commerce');
    return ok({ ok: true });
  }

  if (method === 'GET' && path === '/api/admin/drivers') return ok({ drivers: await listDrivers(env) });
  if (method === 'GET' && path === '/api/admin/notifications') {
    const rows = await env.DB.prepare('SELECT n.*, u.name AS user_name, u.phone AS user_phone FROM notifications n LEFT JOIN users u ON u.id = n.user_id ORDER BY n.created_at DESC LIMIT 200').all();
    return ok({ notifications: rows.results || [] });
  }
  if (method === 'GET' && path === '/api/admin/settings') return ok({ settings: await getSettings(env) });
  if (method === 'PUT' && path === '/api/admin/settings') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const updates = {};
    if (p.service_fee !== undefined) { const v = intIn(p.service_fee, 0, 100000); if (v === null) return ok({ error: 'bad_request' }, 400); updates.service_fee = v; }
    if (p.commission_pct !== undefined) { const v = intIn(p.commission_pct, 0, 100); if (v === null) return ok({ error: 'bad_request' }, 400); updates.commission_pct = v; }
    if (p.courier_share_pct !== undefined) { const v = intIn(p.courier_share_pct, 0, 100); if (v === null) return ok({ error: 'bad_request' }, 400); updates.courier_share_pct = v; }
    if (p.delivery_otp_required !== undefined) { updates.delivery_otp_required = p.delivery_otp_required ? 1 : 0; }
    if (p.payment_methods !== undefined) {
      const allowed = ['cash', 'bank', 'wal'];
      if (!Array.isArray(p.payment_methods) || p.payment_methods.some((x) => !allowed.includes(x))) return ok({ error: 'bad_request' }, 400);
      updates.payment_methods = p.payment_methods;
    }
    if (p.cities !== undefined) {
      if (!p.cities || typeof p.cities !== 'object') return ok({ error: 'bad_request' }, 400);
      const cur = (await getSettings(env)).cities || {};
      const cities = {};
      for (const [k, c] of Object.entries(cur)) {
        const src = p.cities[k] || c;
        const base = intIn(src.base, 0, 100000), km = intIn(src.km, 0, 100000);
        if (base === null || km === null) return ok({ error: 'bad_request' }, 400);
        cities[k] = { ar: c.ar, en: c.en, on: src.on ? 1 : 0, base, km };
      }
      updates.cities = cities;
    }
    const ts = now();
    for (const [k, v] of Object.entries(updates)) {
      await env.DB.prepare('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(k, JSON.stringify(v), ts).run();
    }
    await ID.identityAudit(env, 'admin', admin.email, 'settings_updated', 'settings', 'app', null, JSON.stringify(updates), 'commerce');
    return ok({ ok: true, settings: await getSettings(env) });
  }
  // Live map endpoints
  if (method === 'GET' && path === '/api/admin/live-map/overview') {
    return ok(await liveMapOverview(env));
  }
  if (method === 'GET' && path === '/api/admin/live-map/drivers') {
    return ok({ drivers: await liveMapDrivers(env), serverTime: now() });
  }
  if (method === 'GET' && path === '/api/admin/live-map/businesses') {
    return ok({ businesses: await liveMapBusinesses(env), serverTime: now() });
  }
  if (method === 'GET' && path === '/api/admin/live-map/orders') {
    return ok({ orders: await liveMapOrders(env), serverTime: now() });
  }
  if (method === 'GET' && path === '/api/admin/live-map/stream') {
    const enc = new TextEncoder();
    let timer = null;
    const stream = new ReadableStream({
      async start(controller) {
        const send = async () => {
          try {
            const payload = {
              overview: await liveMapOverview(env),
              drivers: await liveMapDrivers(env),
              businesses: await liveMapBusinesses(env),
              orders: await liveMapOrders(env),
              serverTime: now(),
            };
            controller.enqueue(enc.encode('data: ' + JSON.stringify(payload) + '\n\n'));
          } catch (e) {
            controller.enqueue(enc.encode('event: error\ndata: ' + JSON.stringify({ error: String(e && e.message || e) }) + '\n\n'));
          }
        };
        await send();
        timer = setInterval(send, 5000);
      },
      cancel() { if (timer) clearInterval(timer); },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        'connection': 'keep-alive',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  return ok({ error: 'not_found' }, 404);
}

const OPS_ACTIVE = ['pending', 'confirmed', 'preparing', 'out_for_delivery'];
const OPS_STALE_MS = 5 * 60 * 1000;
const OPS_LATE_MS = 30 * 60 * 1000;
const OPS_UNASSIGNED_MS = 5 * 60 * 1000;
function ageMin(ts, nowMs) { return Math.max(0, Math.round((nowMs - (ts || nowMs)) / 60000)); }
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (x) => x * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function suggestDriver(env, orderId) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(orderId).first();
  if (!o) return { error: 'not_found' };
  if (o.delivery_lat == null || o.delivery_lng == null) return { error: 'no_delivery_location' };
  const locs = await env.DB.prepare('SELECT user_id, lat, lng, updated_at FROM driver_locations').all();
  const active = await env.DB.prepare("SELECT driver_user_id, COUNT(*) AS c FROM customer_orders WHERE status IN ('confirmed','preparing','out_for_delivery') AND driver_user_id IS NOT NULL GROUP BY driver_user_id").all();
  const busy = {};
  for (const r of (active.results || [])) busy[r.driver_user_id] = r.c;
  const cands = [];
  for (const l of (locs.results || [])) {
    if (busy[l.user_id]) continue;
    const dist = haversine(Number(l.lat), Number(l.lng), Number(o.delivery_lat), Number(o.delivery_lng));
    cands.push({ user_id: l.user_id, distance_m: Math.round(dist), last_seen: l.updated_at });
  }
  cands.sort((a, b) => a.distance_m - b.distance_m);
  return { order_id: orderId, candidates: cands.slice(0, 5) };
}

export async function opsAlerts(env) {
  const nowMs = now();
  const LATE = 30 * 60 * 1000;
  const STALE = 5 * 60 * 1000;
  const late = await env.DB.prepare("SELECT id, store_name, status, created_at FROM customer_orders WHERE status NOT IN ('delivered','cancelled') AND created_at < ? ORDER BY created_at ASC LIMIT 50").bind(nowMs - LATE).all();
  const unassigned = await env.DB.prepare("SELECT id, store_name, status, created_at FROM customer_orders WHERE status IN ('pending','confirmed') AND driver_user_id IS NULL ORDER BY created_at ASC LIMIT 50").all();
  const unresponsive = await env.DB.prepare("SELECT dl.user_id, dl.updated_at, co.id AS order_id FROM driver_locations dl JOIN customer_orders co ON co.driver_user_id = dl.user_id WHERE co.status = 'out_for_delivery' AND dl.updated_at < ?").bind(nowMs - STALE).all();
  return { late_orders: late.results || [], unassigned_orders: unassigned.results || [], unresponsive_drivers: unresponsive.results || [], generated_at: nowMs };
}

export async function dispatchExceptions(env) {
  const nowMs = now();
  const STALE = 5 * 60 * 1000;
  const LATE = 30 * 60 * 1000;
  const out = [];
  // late orders
  const late = await env.DB.prepare("SELECT id, store_name, status, created_at, driver_user_id FROM customer_orders WHERE status NOT IN ('delivered','cancelled') AND created_at < ? ORDER BY created_at ASC LIMIT 50").bind(nowMs - LATE).all();
  for (const o of (late.results || [])) out.push({ type: 'late_order', severity: 'high', order_id: o.id, store_name: o.store_name, status: o.status, created_at: o.created_at, detail: 'Order open longer than 30 min' });
  // unassigned active orders
  const unassigned = await env.DB.prepare("SELECT id, store_name, status, created_at FROM customer_orders WHERE status IN ('pending','confirmed') AND driver_user_id IS NULL ORDER BY created_at ASC LIMIT 50").all();
  for (const o of (unassigned.results || [])) out.push({ type: 'unassigned', severity: 'medium', order_id: o.id, store_name: o.store_name, status: o.status, created_at: o.created_at, detail: 'No courier assigned' });
  // unresponsive drivers
  const unresp = await env.DB.prepare("SELECT dl.user_id, dl.updated_at, co.id AS order_id FROM driver_locations dl JOIN customer_orders co ON co.driver_user_id = dl.user_id WHERE co.status = 'out_for_delivery' AND dl.updated_at < ?").bind(nowMs - STALE).all();
  for (const r of (unresp.results || [])) out.push({ type: 'unresponsive_driver', severity: 'high', order_id: r.order_id, driver_user_id: r.user_id, created_at: r.updated_at, detail: 'Courier location stale > 5 min' });
  // DB exceptions table
  const dbx = await env.DB.prepare("SELECT * FROM dispatch_exceptions WHERE status = 'open' ORDER BY created_at DESC LIMIT 100").all();
  for (const x of (dbx.results || [])) out.push({ type: x.type, severity: x.severity, order_id: x.order_id, driver_user_id: x.driver_user_id, business_id: x.business_id, detail: x.detail, created_at: x.created_at, id: x.id });
  out.sort((a, b) => b.created_at - a.created_at);
  return { exceptions: out, generated_at: nowMs };
}

export async function driverPerformance(env, windowDays = 30) {
  const since = now() - windowDays * 24 * 60 * 60 * 1000;
  const rows = await env.DB.prepare("SELECT driver_user_id, COUNT(*) AS delivered, AVG(updated_at - created_at) AS avg_cycle_ms FROM customer_orders WHERE status = 'delivered' AND driver_user_id IS NOT NULL AND created_at >= ? GROUP BY driver_user_id").bind(since).all();
  const users = await env.DB.prepare("SELECT u.id, u.name, u.phone FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active'").all();
  const byId = {};
  for (const r of (rows.results || [])) byId[r.driver_user_id] = r;
  const list = (users.results || []).map((u) => {
    const r = byId[u.id] || {};
    return { id: u.id, name: u.name, phone: u.phone, delivered: Number(r.delivered || 0), avg_cycle_min: r.avg_cycle_ms ? Math.round(Number(r.avg_cycle_ms) / 60000) : null };
  });
  list.sort((a, b) => b.delivered - a.delivered);
  return { drivers: list, window_days: windowDays, generated_at: now() };
}

export async function settlementSummary(env) {
  // Per-driver and totals for delivered orders in the last 30 days.
  const since = now() - 30 * 24 * 60 * 60 * 1000;
  const drvRows = await env.DB.prepare("SELECT driver_user_id, COUNT(*) AS delivered_orders, COALESCE(SUM(total),0) AS gross, COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(courier_share),0) AS courier_share FROM customer_orders WHERE status = 'delivered' AND driver_user_id IS NOT NULL AND created_at >= ? GROUP BY driver_user_id").bind(since).all();
  const totals = await env.DB.prepare("SELECT COUNT(*) AS delivered_orders, COALESCE(SUM(total),0) AS gross, COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(courier_share),0) AS courier_share FROM customer_orders WHERE status='delivered' AND created_at >= ?").bind(since).first();
  return {
    window_days: 30,
    totals: { delivered_orders: Number(totals && totals.delivered_orders || 0), gross: Number(totals && totals.gross || 0), commission: Number(totals && totals.commission || 0), courier_share: Number(totals && totals.courier_share || 0), platform_fee: Number((totals && totals.commission || 0)) },
    by_driver: (drvRows.results || []).map((r) => ({ driver_user_id: r.driver_user_id, delivered_orders: Number(r.delivered_orders || 0), gross: Number(r.gross || 0), commission: Number(r.commission || 0), courier_share: Number(r.courier_share || 0) })),
    generated_at: now(),
  };
}

export async function autoAssignDriver(env, admin, orderId) {
  const sug = await suggestDriver(env, orderId);
  if (sug.error) return sug;
  const cands = sug.candidates || [];
  if (!cands.length) return { error: 'no_available_driver' };
  return await adminAssignDriver(env, admin, orderId, cands[0].user_id);
}

async function opsDrivers(env, nowMs) {
  const drows = await env.DB.prepare("SELECT u.id, u.name, u.phone, u.haoma_id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active' ORDER BY u.name").all();
  const locs = await env.DB.prepare('SELECT * FROM driver_locations').all();
  const locMap = {};
  for (const l of (locs.results || [])) locMap[l.user_id] = l;
  const active = await env.DB.prepare("SELECT id, driver_user_id, status, store_name, created_at FROM customer_orders WHERE driver_user_id IS NOT NULL AND status IN ('confirmed','preparing','out_for_delivery') ORDER BY created_at ASC").all();
  const byDriver = {};
  for (const o of (active.results || [])) (byDriver[o.driver_user_id] = byDriver[o.driver_user_id] || []).push({ id: o.id, status: o.status, store_name: o.store_name, age_min: ageMin(o.created_at, nowMs) });
  const dayStart = new Date(nowMs); dayStart.setHours(0, 0, 0, 0);
  const doneRows = await env.DB.prepare("SELECT driver_user_id, COUNT(*) AS n, COALESCE(SUM(courier_share),0) AS share FROM customer_orders WHERE status = 'delivered' AND driver_user_id IS NOT NULL AND updated_at >= ? GROUP BY driver_user_id").bind(dayStart.getTime()).all();
  const doneMap = {};
  for (const r of (doneRows.results || [])) doneMap[r.driver_user_id] = { n: Number(r.n) || 0, share: Number(r.share) || 0 };
  return (drows.results || []).map((d) => {
    const l = locMap[d.id];
    const online = !!l && (nowMs - (l.updated_at || 0) <= OPS_STALE_MS);
    const orders = byDriver[d.id] || [];
    const onDelivery = orders.some((o) => o.status === 'out_for_delivery');
    const dstat = onDelivery ? 'en_route_to_customer' : (orders.length ? 'assigned' : (online ? 'available' : 'offline'));
    const done = doneMap[d.id] || { n: 0, share: 0 };
    return {
      id: d.id, name: d.name, phone: d.phone || '', haoma_id: d.haoma_id,
      online, status: dstat, availability: online ? (orders.length ? 'busy' : 'available') : 'offline',
      lat: l ? l.lat : null, lng: l ? l.lng : null, last_update: l ? l.updated_at : null,
      speed: l ? l.speed : null, heading: l ? l.heading : null, accuracy: l ? l.accuracy : null,
      workload: orders.length, active_orders: orders, delivered_today: done.n, share_today: done.share,
    };
  });
}

async function opsExceptions(env, nowMs, driversIn) {
  const out = [];
  const orders = await env.DB.prepare("SELECT id, store_name, store_id, status, payment_method, payment_status, driver_user_id, driver_name, created_at, updated_at, total FROM customer_orders WHERE status NOT IN ('cancelled') ORDER BY created_at DESC LIMIT 1000").all();
  const drivers = driversIn || await opsDrivers(env, nowMs);
  const dmap = Object.fromEntries(drivers.map((d) => [d.id, d]));
  for (const o of (orders.results || [])) {
    const age = ageMin(o.created_at, nowMs);
    if (OPS_ACTIVE.includes(o.status)) {
      if (nowMs - o.created_at > OPS_LATE_MS) out.push({ kind: 'late_order', severity: age > 60 ? 'critical' : 'warn', order_id: o.id, store_name: o.store_name, status: o.status, age_min: age, ts: o.created_at });
      if ((o.status === 'confirmed' || o.status === 'preparing' || o.status === 'pending') && !o.driver_user_id && nowMs - o.created_at > OPS_UNASSIGNED_MS) out.push({ kind: 'unassigned_order', severity: 'warn', order_id: o.id, store_name: o.store_name, status: o.status, age_min: age, ts: o.created_at });
      if (o.driver_user_id) {
        const d = dmap[o.driver_user_id];
        if (o.status === 'out_for_delivery' && (!d || !d.online)) out.push({ kind: 'stale_driver', severity: 'warn', order_id: o.id, driver_id: o.driver_user_id, driver_name: o.driver_name || (d && d.name) || '', store_name: o.store_name, age_min: age, ts: o.created_at });
      }
    }
    if ((o.payment_status === 'pending_review' || o.payment_status === 'pending') && o.payment_method === 'bank' && nowMs - o.created_at > 60 * 60 * 1000) out.push({ kind: 'payment_review', severity: 'warn', order_id: o.id, store_name: o.store_name, total: o.total, age_min: age, ts: o.created_at });
    if (o.payment_status === 'refund_pending') out.push({ kind: 'refund_pending', severity: 'info', order_id: o.id, store_name: o.store_name, total: o.total, age_min: age, ts: o.updated_at || o.created_at });
  }
  const rank = { critical: 0, warn: 1, info: 2 };
  out.sort((a, b) => (rank[a.severity] - rank[b.severity]) || (b.age_min - a.age_min));
  return out.slice(0, 100);
}

export async function dispatchBoard(env) {
  const nowMs = now();
  const drivers = await opsDrivers(env, nowMs);
  const orows = await env.DB.prepare("SELECT o.*, u.phone AS customer_phone, b.lat AS store_lat, b.lng AS store_lng, b.type AS biz_type FROM customer_orders o LEFT JOIN users u ON u.id = o.user_id LEFT JOIN businesses b ON b.id = o.store_id WHERE o.status IN ('pending','confirmed','preparing','out_for_delivery') ORDER BY o.created_at ASC LIMIT 200").all();
  const orders = (orows.results || []).map((o) => {
    const d = o.driver_user_id ? drivers.find((x) => x.id === o.driver_user_id) : null;
    const age = ageMin(o.created_at, nowMs);
    return {
      id: o.id, status: o.status, created_at: o.created_at, updated_at: o.updated_at, age_min: age, late: nowMs - o.created_at > OPS_LATE_MS,
      store_id: o.store_id, store_name: o.store_name || '', store_type: o.store_type || o.biz_type || '', store_lat: o.store_lat, store_lng: o.store_lng,
      customer_phone: o.customer_phone || '', address: o.address_text || '', city: o.city || '', total: o.total, payment_method: o.payment_method, payment_status: o.payment_status,
      driver_id: o.driver_user_id || null, driver_name: o.driver_name || (d && d.name) || '', driver_phone: o.driver_phone || (d && d.phone) || '',
      driver_online: d ? d.online : null, driver_lat: d ? d.lat : null, driver_lng: d ? d.lng : null,
      customer_lat: o.delivery_lat, customer_lng: o.delivery_lng,
    };
  });
  const exceptions = await opsExceptions(env, nowMs, drivers);
  const dayStart = new Date(nowMs); dayStart.setHours(0, 0, 0, 0);
  const today = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS gmv FROM customer_orders WHERE created_at >= ?").bind(dayStart.getTime()).first();
  const delivToday = await env.DB.prepare("SELECT COUNT(*) AS n FROM customer_orders WHERE status = 'delivered' AND updated_at >= ?").bind(dayStart.getTime()).first();
  const deliv7 = await env.DB.prepare("SELECT AVG(updated_at - created_at) AS avg_ms, COUNT(*) AS n FROM customer_orders WHERE status = 'delivered' AND updated_at >= ?").bind(nowMs - 7 * 24 * 3600 * 1000).first();
  return {
    serverTime: nowMs,
    overview: {
      active_orders: orders.length,
      unassigned: orders.filter((o) => !o.driver_id).length,
      late_orders: orders.filter((o) => o.late).length,
      drivers_total: drivers.length,
      drivers_online: drivers.filter((d) => d.online).length,
      drivers_available: drivers.filter((d) => d.online && d.workload === 0).length,
      drivers_busy: drivers.filter((d) => d.online && d.workload > 0).length,
      orders_today: Number(today && today.n) || 0,
      gmv_today: Number(today && today.gmv) || 0,
      delivered_today: Number(delivToday && delivToday.n) || 0,
      avg_delivery_min_7d: deliv7 && deliv7.avg_ms ? Math.round(Number(deliv7.avg_ms) / 60000) : null,
      exceptions: exceptions.length,
    },
    drivers,
    orders,
    exceptions,
  };
}

export async function dispatchCandidates(env, orderId) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(orderId).first();
  if (!o) return { error: 'not_found' };
  if (!OPS_ACTIVE.includes(o.status) || o.status === 'pending') return { error: 'assign_not_allowed' };
  const nowMs = now();
  const drivers = await opsDrivers(env, nowMs);
  const b = await env.DB.prepare('SELECT lat, lng FROM businesses WHERE id = ?').bind(o.store_id).first();
  const refLat = (b && b.lat != null) ? Number(b.lat) : (o.delivery_lat != null ? Number(o.delivery_lat) : null);
  const refLng = (b && b.lng != null) ? Number(b.lng) : (o.delivery_lng != null ? Number(o.delivery_lng) : null);
  const cands = drivers.map((d) => {
    const dist = (d.lat != null && refLat != null) ? Math.round(haversine(Number(d.lat), Number(d.lng), refLat, refLng)) : null;
    // Ownfleet-style: proximity tier first, then workload fairness.
    const tier = dist == null ? 3 : (dist <= 1000 ? 0 : (dist <= 3000 ? 1 : 2));
    const score = (tier * 1e7) + (d.workload * 1e4) + (dist == null ? 5e4 : dist) + (d.online ? 0 : 1e6) + (d.id === o.driver_user_id ? -1 : 0);
    return { id: d.id, name: d.name, phone: d.phone, online: d.online, availability: d.availability, workload: d.workload, distance_m: dist, tier, score, current: d.id === o.driver_user_id, active_orders: d.active_orders.map((x) => x.id) };
  });
  cands.sort((a, b2) => a.score - b2.score);
  return { order_id: orderId, store_id: o.store_id, has_ref: refLat != null, candidates: cands.slice(0, 8) };
}

export async function autoAssignBest(env, admin, orderId) {
  const cands = await dispatchCandidates(env, orderId);
  if (cands.error) return cands;
  const list = cands.candidates || [];
  if (!list.length) return { error: 'no_drivers' };
  // Prefer an online, free courier in the nearest tier; fall back to the best scored candidate.
  const best = list.find((c) => c.online && c.workload === 0) || list.find((c) => c.online) || list[0];
  const r = await adminAssignDriver(env, admin, orderId, best.id);
  if (r.error) return r;
  await ID.identityAudit(env, 'admin', admin.email, 'order_auto_assigned', 'order', orderId, null, JSON.stringify({ driver_id: best.id, distance_m: best.distance_m, workload: best.workload }), 'dispatch');
  return { ok: true, driver: r.driver, reason: { distance_m: best.distance_m, workload: best.workload, online: best.online, tier: best.tier, alternatives: list.slice(1, 4).map((c) => ({ id: c.id, name: c.name, distance_m: c.distance_m, workload: c.workload })) } };
}

export async function financialSettlements(env, daysIn) {
  const days = [1, 7, 14, 30, 90].includes(+daysIn) ? +daysIn : 7;
  const nowMs = now();
  const cutoff = nowMs - days * 24 * 3600 * 1000;
  const rows = await env.DB.prepare("SELECT id, store_id, store_name, user_id, status, payment_method, payment_status, subtotal, delivery_fee, service_fee, discount, total, commission, courier_share, driver_user_id, driver_name, created_at, updated_at FROM customer_orders WHERE created_at >= ? LIMIT 5000").bind(cutoff).all();
  const merchants = {}, couriers = {};
  const totals = { gmv: 0, orders: 0, delivered: 0, cancelled: 0, commission: 0, service_fees: 0, delivery_fees: 0, courier_payout: 0, merchant_payout: 0, platform_net: 0, refunded: 0, pending_review: 0, pending_review_count: 0, cod_collected: 0, prepaid_collected: 0 };
  for (const o of (rows.results || [])) {
    if (o.status === 'cancelled') { totals.cancelled++; continue; }
    totals.orders++;
    if (o.payment_status === 'pending_review' || o.payment_status === 'pending') { totals.pending_review += Number(o.total) || 0; totals.pending_review_count++; }
    if (o.payment_status === 'refunded' || o.payment_status === 'refund_pending') totals.refunded += Number(o.total) || 0;
    if (o.status !== 'delivered') continue;
    totals.delivered++;
    const sub = Number(o.subtotal) || 0, fee = Number(o.delivery_fee) || 0, svc = Number(o.service_fee) || 0, disc = Number(o.discount) || 0;
    const comm = Number(o.commission) || 0, share = Number(o.courier_share) || 0;
    totals.gmv += Number(o.total) || 0; totals.commission += comm; totals.service_fees += svc; totals.delivery_fees += fee; totals.courier_payout += share;
    totals.merchant_payout += Math.max(0, sub - comm);
    totals.platform_net += comm + svc + Math.max(0, fee - share) - disc;
    if (o.payment_method === 'cash') totals.cod_collected += Number(o.total) || 0; else totals.prepaid_collected += Number(o.total) || 0;
    const m = merchants[o.store_id] = merchants[o.store_id] || { store_id: o.store_id, store_name: o.store_name || '', orders: 0, gross: 0, commission: 0, net_payout: 0, delivery_fees: 0 };
    m.orders++; m.gross += sub; m.commission += comm; m.net_payout += Math.max(0, sub - comm);
    if (o.driver_user_id) {
      const c = couriers[o.driver_user_id] = couriers[o.driver_user_id] || { driver_id: o.driver_user_id, driver_name: o.driver_name || '', deliveries: 0, delivery_fees: 0, payout: 0, cod_collected: 0, net_payout: 0 };
      c.deliveries++; c.delivery_fees += fee; c.payout += share;
      if (o.payment_method === 'cash') c.cod_collected += Number(o.total) || 0;
    }
  }
  for (const c of Object.values(couriers)) c.net_payout = c.payout - c.cod_collected;
  return {
    days, generated_at: nowMs, currency: 'LYD', basis: 'milli-LYD (1000 = 1 LYD)',
    totals, merchants: Object.values(merchants).sort((a, b) => b.gross - a.gross), couriers: Object.values(couriers).sort((a, b) => b.payout - a.payout),
  };
}

export async function merchantOps(env, daysIn) {
  const days = [1, 7, 14, 30, 90].includes(+daysIn) ? +daysIn : 7;
  const nowMs = now();
  const cutoff = nowMs - days * 24 * 3600 * 1000;
  const srows = await env.DB.prepare("SELECT id, type, name_ar, name_en, city, status, is_open, delivery_fee, lat, lng, phone, eta FROM businesses ORDER BY created_at DESC LIMIT 500").all();
  const orows = await env.DB.prepare("SELECT id, store_id, store_name, status, payment_status, subtotal, total, commission, rejection_reason, cancel_reason, created_at, updated_at FROM customer_orders WHERE created_at >= ? LIMIT 5000").bind(cutoff).all();
  const evs = await env.DB.prepare("SELECT e.order_id, e.status, e.ts FROM customer_order_events e WHERE e.ts >= ? ORDER BY e.ts ASC").bind(cutoff).all();
  const firstEv = {};
  for (const e of (evs.results || [])) { const k = e.order_id + ':' + e.status; if (!(k in firstEv)) firstEv[k] = e.ts; }
  const map = {};
  for (const b of (srows.results || [])) map[b.id] = { id: b.id, type: b.type, name_ar: b.name_ar, name_en: b.name_en || b.name_ar, city: b.city || '', status: b.status, is_open: b.is_open ? 1 : 0, delivery_fee: b.delivery_fee || 0, has_coords: b.lat != null && b.lng != null, phone: b.phone || '', eta: b.eta || '', active: 0, orders: 0, delivered: 0, cancelled: 0, rejected: 0, revenue: 0, commission: 0, prep_min_total: 0, prep_n: 0, accept_min_total: 0, accept_n: 0 };
  for (const o of (orows.results || [])) {
    const m = map[o.store_id]; if (!m) continue;
    m.orders++;
    if (OPS_ACTIVE.includes(o.status)) m.active++;
    if (o.status === 'cancelled') { m.cancelled++; if (o.rejection_reason) m.rejected++; }
    if (o.status === 'delivered') { m.delivered++; m.revenue += Number(o.total) || 0; m.commission += Number(o.commission) || 0; }
    const conf = firstEv[o.id + ':confirmed'];
    if (conf && conf > o.created_at) { m.accept_min_total += (conf - o.created_at) / 60000; m.accept_n++; }
    const prep = firstEv[o.id + ':preparing'];
    if (prep && conf && prep >= conf) { m.prep_min_total += (prep - conf) / 60000; m.prep_n++; }
  }
  const out = Object.values(map).map((m) => ({
    ...m,
    avg_accept_min: m.accept_n ? Math.round(m.accept_min_total / m.accept_n * 10) / 10 : null,
    avg_prep_min: m.prep_n ? Math.round(m.prep_min_total / m.prep_n * 10) / 10 : null,
    cancel_pct: m.orders ? Math.round((m.cancelled / m.orders) * 100) : 0,
  }));
  out.sort((a, b) => (b.active - a.active) || (b.revenue - a.revenue));
  return { days, generated_at: nowMs, stores: out, totals: { stores: out.length, active_stores: out.filter((x) => x.status === 'active').length, open_now: out.filter((x) => x.status === 'active' && x.is_open).length, missing_coords: out.filter((x) => !x.has_coords).length, active_orders: out.reduce((t, x) => t + x.active, 0), revenue: out.reduce((t, x) => t + x.revenue, 0) } };
}

export default { ensureCommerceSchema };
