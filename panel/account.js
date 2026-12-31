/* HEETLAK — Customer Account Center API (same Worker + D1 as identity).
 * All data is scoped by the authenticated identity session user id (never by client input).
 */
'use strict';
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
  const o = allowedOrigin(request);
  return { 'access-control-allow-origin': o, 'access-control-allow-credentials': 'true', vary: 'origin' };
}
function writeOriginOk(request) {
  const site = (request.headers.get('sec-fetch-site') || '').toLowerCase();
  if (site === 'same-origin') return true;
  const o = allowedOrigin(request);
  if (o) return true;
  if (!request.headers.get('origin')) return true; // non-browser clients (tests)
  return false;
}
function corsJson(request, data, status) { return json(data, status || 200, cors(request)); }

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

export async function ensureAccountSchema(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_profiles (
      user_id TEXT PRIMARY KEY, avatar TEXT, lang TEXT NOT NULL DEFAULT 'ar', theme TEXT NOT NULL DEFAULT 'auto',
      notif_orders INTEGER NOT NULL DEFAULT 1, notif_offers INTEGER NOT NULL DEFAULT 1, notif_support INTEGER NOT NULL DEFAULT 1,
      privacy_geo INTEGER NOT NULL DEFAULT 1, privacy_phone INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_addresses (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'other',
      area TEXT NOT NULL DEFAULT '', street TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
      lat REAL, lng REAL, is_default INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_addresses_user ON customer_addresses(user_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_orders (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, store_id TEXT, store_name TEXT, store_type TEXT,
      status TEXT NOT NULL DEFAULT 'pending', payment_method TEXT NOT NULL DEFAULT 'cash', payment_status TEXT NOT NULL DEFAULT 'cod',
      subtotal INTEGER NOT NULL DEFAULT 0, delivery_fee INTEGER NOT NULL DEFAULT 0, service_fee INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'LYD', address_id TEXT, address_text TEXT, city TEXT,
      driver_name TEXT, driver_phone TEXT, notes TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      cancelled_at INTEGER, cancel_reason TEXT)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_orders_user ON customer_orders(user_id, created_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_order_items (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, name_ar TEXT NOT NULL, name_en TEXT, qty INTEGER NOT NULL, unit_price INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_order_items_order ON customer_order_items(order_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_order_events (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, status TEXT NOT NULL, note TEXT, ts INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_order_events_order ON customer_order_events(order_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_wallet_transactions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, ref TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
      direction TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      method TEXT, order_id TEXT, description TEXT, provider_ref TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_wallet_user ON customer_wallet_transactions(user_id, created_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_reviews (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, order_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT,
      target_name TEXT, rating INTEGER NOT NULL, comment TEXT, status TEXT NOT NULL DEFAULT 'approved',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE(user_id, order_id, target_type))`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_reviews_user ON customer_reviews(user_id, created_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, order_id TEXT,
      category TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, created_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, sender TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, created_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_payment_methods (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, method TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_customer_payment_methods_user ON customer_payment_methods(user_id)`),
  ]);
  // Session device columns (idempotent).
  for (const sql of ['ALTER TABLE identity_sessions ADD COLUMN user_agent TEXT', 'ALTER TABLE identity_sessions ADD COLUMN last_seen_at INTEGER']) {
    try { await env.DB.prepare(sql).run(); } catch (e) {}
  }
  try { await env.DB.prepare("UPDATE users SET phone = '0926942830' WHERE phone = '018926942830'").run(); } catch (e) {}
}

const TICKET_CATS = ['order_issue', 'payment', 'account', 'address', 'other'];
const ACTIVE_STATUSES = ['pending', 'confirmed', 'preparing', 'out_for_delivery'];
const ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];

function phoneOk(p) { return typeof p === 'string' && /^09[1-6]\d{7}$/.test(p); }
function emailOk(e) { return typeof e === 'string' && e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function intIn(v, min, max) { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; }
function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }

async function getProfile(env, session) {
  const u = await env.DB.prepare('SELECT id, haoma_id, phone, name, email, status, phone_verified, created_at, last_login_at FROM users WHERE id = ?').bind(session.userId).first();
  let p = await env.DB.prepare('SELECT * FROM customer_profiles WHERE user_id = ?').bind(session.userId).first();
  if (!p) { p = { user_id: session.userId, avatar: null, lang: 'ar', theme: 'auto', notif_orders: 1, notif_offers: 1, notif_support: 1, privacy_geo: 1, privacy_phone: 1 }; }
  return {
    user: { id: u.id, haomaId: u.haoma_id, name: u.name, phone: u.phone, email: u.email || '', phoneVerified: !!u.phone_verified, status: u.status, createdAt: u.created_at, lastLoginAt: u.last_login_at || null },
    profile: { avatar: p.avatar || '' },
    preferences: { lang: p.lang || 'ar', theme: p.theme || 'auto', notif_orders: !!p.notif_orders, notif_offers: !!p.notif_offers, notif_support: !!p.notif_support, privacy_geo: !!p.privacy_geo, privacy_phone: !!p.privacy_phone },
  };
}

async function ensureProfileRow(env, userId) {
  await env.DB.prepare('INSERT OR IGNORE INTO customer_profiles (user_id, updated_at) VALUES (?, ?)').bind(userId, now()).run();
}

async function stats(env, userId) {
  const o = await env.DB.prepare(`SELECT COUNT(*) AS total,
    SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS completed,
    SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
    SUM(CASE WHEN status IN ('pending','confirmed','preparing','out_for_delivery') THEN 1 ELSE 0 END) AS active
    FROM customer_orders WHERE user_id = ?`).bind(userId).first();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_reviews WHERE user_id = ?').bind(userId).first();
  return { total: Number(o && o.total) || 0, completed: Number(o && o.completed) || 0, cancelled: Number(o && o.cancelled) || 0, active: Number(o && o.active) || 0, reviews: Number(r && r.n) || 0 };
}

function publicOrder(o) {
  if (!o) return o;
  const c = Object.assign({}, o);
  delete c.delivery_otp_attempts;
  delete c.delivery_otp_locked_until;
  if (c.status === 'out_for_delivery' && c.delivery_otp && !c.delivery_otp_verified) c.delivery_otp = String(c.delivery_otp);
  else delete c.delivery_otp;
  return c;
}

async function orderFull(env, userId, id) {
  const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ? AND user_id = ?').bind(id, userId).first();
  if (!o) return null;
  const items = await env.DB.prepare('SELECT id, name_ar, name_en, qty, unit_price FROM customer_order_items WHERE order_id = ? ORDER BY rowid').bind(id).all();
  const events = await env.DB.prepare('SELECT status, note, ts FROM customer_order_events WHERE order_id = ? ORDER BY ts ASC').bind(id).all();
  const reviewed = await env.DB.prepare('SELECT id, target_type, rating, comment, status, created_at FROM customer_reviews WHERE user_id = ? AND order_id = ?').bind(userId, id).all();
  return { order: publicOrder(o), items: items.results || [], events: events.results || [], reviews: reviewed.results || [] };
}

async function walletBalance(env, userId) {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN amount ELSE -amount END),0) AS bal FROM customer_wallet_transactions WHERE user_id = ? AND status = 'completed'").bind(userId).first();
  return Number(r && r.bal) || 0;
}

async function walletTx(env, userId, page, limit) {
  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_wallet_transactions WHERE user_id = ?').bind(userId).first();
  const rows = await env.DB.prepare('SELECT * FROM customer_wallet_transactions WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?').bind(userId, limit, (page - 1) * limit).all();
  return { transactions: rows.results || [], total: Number(total && total.n) || 0, page, limit };
}

/* Admin session check for support replies (same admins/sessions tables as the panel). */
async function getAdminSession(request, env) {
  const h = request.headers.get('cookie') || '';
  let token = '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === 'hc_sid') token = part.slice(i + 1).trim();
  }
  if (!token) return null;
  const th = await sha256(token);
  const row = await env.DB.prepare('SELECT s.expires_at, a.id, a.name, a.email, a.role FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?').bind(th).first();
  if (!row || row.expires_at < now()) return null;
  return { id: row.id, name: row.name, email: row.email, role: row.role || 'owner' };
}

export async function handleAccountApi(request, env, url, path, method) {
  const isAccount = path.startsWith('/api/account') || path === '/api/support' || path.startsWith('/api/support/');
  if (!isAccount) return null;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign(cors(request), {
      'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    }) });
  }
  const write = !['GET', 'HEAD'].includes(method);
  if (write && !writeOriginOk(request)) return json({ error: 'forbidden' }, 403);

  const isSupportAdmin = path === '/api/support' || path.startsWith('/api/support/');
  if (isSupportAdmin) return handleSupportAdmin(request, env, url, path, method);

  const session = await ID.getIdentitySession(request, env);
  if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
  const U = session.userId;
  const ok = (data, status) => corsJson(request, data, status || 200);
  const bad = (error, status) => corsJson(request, { error }, status || 400);

  /* ---------- profile ---------- */
  if (method === 'GET' && path === '/api/account/profile') {
    return ok(await getProfile(env, session));
  }
  if (method === 'PATCH' && path === '/api/account/profile') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(U).first();
    if (!u) return bad('not_found', 404);
    let name = u.name, email = u.email;
    if (p.name !== undefined) {
      const n = str(p.name, 60);
      if (n.length < 2) return bad('name_required', 400);
      name = n;
    }
    if (p.email !== undefined) {
      const e = str(p.email, 120).toLowerCase();
      if (e && !emailOk(e)) return bad('bad_email', 400);
      email = e || null;
    }
    let avatar = null;
    await ensureProfileRow(env, U);
    if (p.avatar !== undefined) {
      if (p.avatar === null || p.avatar === '') avatar = '';
      else if (typeof p.avatar === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(p.avatar) && p.avatar.length <= 200000) avatar = p.avatar;
      else return bad('bad_avatar', 400);
    }
    await env.DB.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').bind(name, email, U).run();
    if (avatar !== null) await env.DB.prepare('UPDATE customer_profiles SET avatar = ?, updated_at = ? WHERE user_id = ?').bind(avatar || null, now(), U).run();
    await ID.identityAudit(env, 'user', U, 'profile_updated', 'user', U, JSON.stringify({ name: u.name, email: u.email }), JSON.stringify({ name, email: email || '' }), 'customer_account');
    return ok(await getProfile(env, session));
  }
  if (method === 'POST' && path === '/api/account/phone/request') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const np = str((parsed.body || {}).new_phone, 20);
    if (!phoneOk(np)) return bad('bad_phone', 400);
    if (np === session.phone) return bad('same_phone', 400);
    const ex = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(np).first();
    if (ex) return bad('phone_taken', 409);
    const tc = await ID.throttleCheck(env, 'otp:' + np);
    if (tc && tc.error === 'locked') return bad('locked', 429);
    const tf = await ID.throttleFail(env, 'otp:' + np, 6, 10 * 60 * 1000);
    if (tf.locked) return bad('locked', 429);
    const r = await ID.sendOtp(env, np, 'verify_phone');
    return ok(r);
  }
  if (method === 'POST' && path === '/api/account/phone/confirm') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const np = str(p.new_phone, 20), code = str(p.code, 10);
    if (!phoneOk(np) || !/^\d{4}$/.test(code)) return bad('bad_code', 400);
    const vr = await ID.verifyOtp(env, np, code, 'verify_phone');
    if (vr && vr.error) return bad(vr.error, 400);
    const ex = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(np).first();
    if (ex) return bad('phone_taken', 409);
    await env.DB.prepare('UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?').bind(np, U).run();
    await ID.throttleClear(env, 'otp:' + np);
    await ID.identityAudit(env, 'user', U, 'phone_changed', 'user', U, session.phone, np, 'customer_account');
    return ok(await getProfile(env, session));
  }

  /* ---------- stats ---------- */
  if (method === 'GET' && path === '/api/account/stats') {
    return ok(await stats(env, U));
  }

  /* ---------- orders ---------- */
  if (method === 'GET' && path === '/api/account/orders') {
    const qs = url.searchParams;
    const status = qs.get('status') || 'all';
    const q = str(qs.get('q') || '', 40);
    const from = parseInt(qs.get('from') || '', 10), to = parseInt(qs.get('to') || '', 10);
    let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
    let limit = parseInt(qs.get('limit') || '10', 10); if (!Number.isFinite(limit) || limit < 1) limit = 10; limit = Math.min(50, limit);
    const where = ['user_id = ?']; const binds = [U];
    if (status === 'active') where.push("status IN ('pending','confirmed','preparing','out_for_delivery')");
    else if (status === 'completed') where.push("status = 'delivered'");
    else if (status === 'cancelled') where.push("status = 'cancelled'");
    if (q) { where.push('(id LIKE ? OR store_name LIKE ?)'); binds.push('%' + q + '%', '%' + q + '%'); }
    if (Number.isFinite(from)) { where.push('created_at >= ?'); binds.push(from); }
    if (Number.isFinite(to)) { where.push('created_at <= ?'); binds.push(to); }
    const w = where.join(' AND ');
    const tot = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_orders WHERE ' + w).bind(...binds).first();
    const rows = await env.DB.prepare('SELECT * FROM customer_orders WHERE ' + w + ' ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?').bind(...binds, limit, (page - 1) * limit).all();
    const list = (rows.results || []).map((o) => { const c = publicOrder(o); delete c.delivery_otp; return c; });
    return ok({ orders: list, total: Number(tot && tot.n) || 0, page, limit });
  }
  if (method === 'POST' && path === '/api/account/orders') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const itemsIn = Array.isArray(p.items) ? p.items.slice(0, 60) : [];
    if (!itemsIn.length) return bad('items_required', 400);
    const items = [];
    for (const it of itemsIn) {
      const name_ar = str(it && it.name_ar, 120), name_en = str(it && it.name_en, 120) || name_ar;
      const qty = intIn(it && it.qty, 1, 999), unit_price = intIn(it && it.unit_price, 0, 100000000);
      if (!name_ar || qty === null || unit_price === null) return bad('bad_item', 400);
      items.push({ name_ar, name_en, qty, unit_price });
    }
    const subtotal = items.reduce((a, i) => a + i.qty * i.unit_price, 0);
    const delivery_fee = intIn(p.delivery_fee === undefined ? 0 : p.delivery_fee, 0, 10000000) || 0;
    const service_fee = intIn(p.service_fee === undefined ? 0 : p.service_fee, 0, 10000000) || 0;
    const calc = subtotal + delivery_fee + service_fee;
    if (intIn(p.total, 0, 1000000000) !== calc) return bad('total_mismatch', 400);
    const total = calc;
    const methodPay = ['cash', 'bank', 'wal', 'card', 'yusr'].includes(p.payment_method) ? p.payment_method : 'cash';
    let payment_status = methodPay === 'bank' ? 'pending_review' : methodPay === 'wal' ? 'pending' : methodPay === 'cash' ? 'cod' : 'pending';
    let address_id = null, address_text = str(p.address_text, 300), city = str(p.city, 30);
    if (p.address_id) {
      const ad = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ? AND user_id = ?').bind(str(p.address_id, 60), U).first();
      if (!ad) return bad('bad_address', 400);
      address_id = ad.id;
      if (!address_text) address_text = [ad.area, ad.street, ad.details].filter(Boolean).join(', ');
      if (!city) city = ad.city || '';
    }
    if (!address_text) return bad('address_required', 400);
    const id = 'HL' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();
    const ts = now();
    if (methodPay === 'wal') {
      const bal = await walletBalance(env, U);
      if (bal < total) return bad('insufficient_balance', 400);
      await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid('wt'), U, 'PAY-' + id, 'order_payment', 'debit', total, 'completed', 'wal', id, 'Order payment ' + id, ts, ts).run();
      payment_status = 'paid';
    }
    await env.DB.prepare(`INSERT INTO customer_orders (id,user_id,store_id,store_name,store_type,status,payment_method,payment_status,subtotal,delivery_fee,service_fee,total,currency,address_id,address_text,city,notes,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, U, str(p.store_id, 40), str(p.store_name, 120), str(p.store_type, 20), 'pending', methodPay, payment_status, subtotal, delivery_fee, service_fee, total, 'LYD', address_id, address_text, city, str(p.notes, 300), ts, ts).run();
    for (const i of items) {
      await env.DB.prepare('INSERT INTO customer_order_items (id,order_id,name_ar,name_en,qty,unit_price) VALUES (?,?,?,?,?,?)').bind(uid('oi'), id, i.name_ar, i.name_en, i.qty, i.unit_price).run();
    }
    await env.DB.prepare('INSERT INTO customer_order_events (id,order_id,status,note,ts) VALUES (?,?,?,?,?)').bind(uid('oe'), id, 'pending', 'order_created', ts).run();
    await ID.identityAudit(env, 'user', U, 'order_created', 'order', id, null, JSON.stringify({ total, payment_method: methodPay, items: items.length }), 'customer_account');
    return ok(await orderFull(env, U, id), 201);
  }
  const trm = path.match(/^\/api\/account\/orders\/([^/]+)\/tracking$/);
  if (method === 'GET' && trm) {
    const id = decodeURIComponent(trm[1]);
    const o = await env.DB.prepare('SELECT id,user_id,status,store_id,store_name,address_id,address_text,driver_user_id,driver_name,delivery_lat,delivery_lng FROM customer_orders WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    let store = null;
    if (o.store_id) store = await env.DB.prepare('SELECT lat,lng FROM businesses WHERE id = ?').bind(o.store_id).first();
    let dLat = o.delivery_lat, dLng = o.delivery_lng;
    if ((dLat == null || dLng == null) && o.address_id) {
      const a = await env.DB.prepare('SELECT lat,lng FROM customer_addresses WHERE id = ? AND user_id = ?').bind(o.address_id, U).first();
      if (a && a.lat != null && a.lng != null) { dLat = a.lat; dLng = a.lng; }
    }
    const active = ['confirmed', 'preparing', 'out_for_delivery'].includes(o.status);
    let driver = null;
    if (active && o.driver_user_id) {
      const d = await env.DB.prepare('SELECT lat,lng,speed,heading,accuracy,updated_at FROM driver_locations WHERE user_id = ?').bind(o.driver_user_id).first();
      if (d && d.lat != null && d.lng != null && Number(d.lat) !== 0 && Number(d.lng) !== 0) {
        driver = { name: o.driver_name || '', lat: d.lat, lng: d.lng, speed: d.speed, heading: d.heading, accuracy: d.accuracy, updated_at: d.updated_at };
      }
    }
    return ok({
      order_id: o.id, status: o.status,
      store: { name: o.store_name || '', lat: store ? store.lat : null, lng: store ? store.lng : null },
      destination: { lat: dLat != null ? dLat : null, lng: dLng != null ? dLng : null, address: o.address_text || '' },
      driver,
      server_time: now(),
    });
  }
  const om = path.match(/^\/api\/account\/orders\/([^/]+)$/);
  if (method === 'GET' && om) {
    const r = await orderFull(env, U, decodeURIComponent(om[1]));
    if (!r) return bad('not_found', 404);
    return ok(r);
  }
  const ocm = path.match(/^\/api\/account\/orders\/([^/]+)\/cancel$/);
  if (method === 'POST' && ocm) {
    const id = decodeURIComponent(ocm[1]);
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const reason = str((parsed.body || {}).reason, 200);
    const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    if (o.status === 'cancelled') return bad('already_cancelled', 400);
    if (!['pending', 'confirmed', 'preparing'].includes(o.status)) return bad('cancel_not_allowed', 409);
    const ts = now();
    let payStatus = o.payment_status;
    if (o.payment_status === 'paid') {
      await env.DB.prepare("INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(uid('wt'), U, 'REF-' + id, 'refund', 'credit', o.total, 'pending', o.payment_method, id, 'Refund for order ' + id, ts, ts).run();
      payStatus = 'refund_pending';
    }
    await env.DB.prepare("UPDATE customer_orders SET status='cancelled', cancelled_at=?, cancel_reason=?, payment_status=?, updated_at=? WHERE id=? AND user_id=?").bind(ts, reason, payStatus, ts, id, U).run();
    await env.DB.prepare('INSERT INTO customer_order_events (id,order_id,status,note,ts) VALUES (?,?,?,?,?)').bind(uid('oe'), id, 'cancelled', reason || 'customer_cancelled', ts).run();
    await ID.identityAudit(env, 'user', U, 'order_cancelled', 'order', id, o.status, 'cancelled', 'customer_account');
    return ok(await orderFull(env, U, id));
  }
  const orm = path.match(/^\/api\/account\/orders\/([^/]+)\/reorder$/);
  if (method === 'POST' && orm) {
    const r = await orderFull(env, U, decodeURIComponent(orm[1]));
    if (!r) return bad('not_found', 404);
    return ok({ store_id: r.order.store_id, store_name: r.order.store_name, items: r.items.map((i) => ({ name_ar: i.name_ar, name_en: i.name_en, qty: i.qty, unit_price: i.unit_price })) });
  }

  /* ---------- addresses ---------- */
  if (method === 'GET' && path === '/api/account/addresses') {
    const rows = await env.DB.prepare('SELECT * FROM customer_addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC').bind(U).all();
    return ok({ addresses: rows.results || [] });
  }
  if (method === 'POST' && path === '/api/account/addresses') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const v = parseAddress(parsed.body || {});
    if (v.error) return bad(v.error);
    const ts = now(), id = uid('ad');
    if (v.is_default) await env.DB.prepare('UPDATE customer_addresses SET is_default = 0, updated_at = ? WHERE user_id = ?').bind(ts, U).run();
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_addresses WHERE user_id = ?').bind(U).first();
    const isDef = v.is_default || !(cnt && cnt.n) ? 1 : 0;
    await env.DB.prepare('INSERT INTO customer_addresses (id,user_id,label,kind,area,street,details,city,lat,lng,is_default,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, U, v.label, v.kind, v.area, v.street, v.details, v.city, v.lat, v.lng, isDef, ts, ts).run();
    await ID.identityAudit(env, 'user', U, 'address_added', 'address', id, null, JSON.stringify({ kind: v.kind, city: v.city }), 'customer_account');
    const row = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ?').bind(id).first();
    return ok({ address: row }, 201);
  }
  const am = path.match(/^\/api\/account\/addresses\/([^/]+)$/);
  if (am && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(am[1]);
    const cur = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!cur) return bad('not_found', 404);
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM customer_addresses WHERE id = ? AND user_id = ?').bind(id, U).run();
      if (cur.is_default) {
        const next = await env.DB.prepare('SELECT id FROM customer_addresses WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').bind(U).first();
        if (next) await env.DB.prepare('UPDATE customer_addresses SET is_default = 1, updated_at = ? WHERE id = ?').bind(now(), next.id).run();
      }
      await ID.identityAudit(env, 'user', U, 'address_deleted', 'address', id, cur.label || cur.kind, null, 'customer_account');
      return ok({ ok: true });
    }
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const v = parseAddress(Object.assign({ label: cur.label, kind: cur.kind, area: cur.area, street: cur.street, details: cur.details, city: cur.city, lat: cur.lat, lng: cur.lng, is_default: !!cur.is_default }, parsed.body || {}));
    if (v.error) return bad(v.error);
    const ts = now();
    if (v.is_default) await env.DB.prepare('UPDATE customer_addresses SET is_default = 0, updated_at = ? WHERE user_id = ?').bind(ts, U).run();
    await env.DB.prepare('UPDATE customer_addresses SET label=?, kind=?, area=?, street=?, details=?, city=?, lat=?, lng=?, is_default=?, updated_at=? WHERE id=? AND user_id=?')
      .bind(v.label, v.kind, v.area, v.street, v.details, v.city, v.lat, v.lng, v.is_default ? 1 : 0, ts, id, U).run();
    await ID.identityAudit(env, 'user', U, 'address_updated', 'address', id, null, JSON.stringify({ kind: v.kind, is_default: v.is_default }), 'customer_account');
    const row = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ?').bind(id).first();
    return ok({ address: row });
  }

  /* ---------- wallet & payment methods ---------- */
  if (method === 'GET' && path === '/api/account/wallet') {
    const qs = url.searchParams;
    let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
    let limit = parseInt(qs.get('limit') || '10', 10); if (!Number.isFinite(limit) || limit < 1) limit = 10; limit = Math.min(50, limit);
    const bal = await walletBalance(env, U);
    const list = await walletTx(env, U, page, limit);
    const ref = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total FROM customer_wallet_transactions WHERE user_id = ? AND kind = 'refund'").bind(U).first();
    return ok({ enabled: true, balance: bal, currency: 'LYD', totalTransactions: list.total, transactions: list.transactions, page, limit, refunds: { count: Number(ref && ref.n) || 0, total: Number(ref && ref.total) || 0 } });
  }
  if (method === 'POST' && path === '/api/account/wallet/topup') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const amount = intIn(p.amount, 1000, 300000);
    if (amount === null) return bad('bad_amount', 400);
    const methodPay = ['bank_transfer', 'card', 'wallet'].includes(p.method) ? p.method : 'bank_transfer';
    const id = uid('wt'), ref = 'TOP-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
    const ts = now();
    // Pending request only. Balance is credited after the payment provider / server confirms it.
    await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, U, ref, 'topup', 'credit', amount, 'pending', methodPay, 'Wallet top-up request', ts, ts).run();
    await ID.identityAudit(env, 'user', U, 'wallet_topup_requested', 'wallet_transaction', id, null, JSON.stringify({ amount, method: methodPay }), 'customer_account');
    const row = await env.DB.prepare('SELECT * FROM customer_wallet_transactions WHERE id = ?').bind(id).first();
    return ok({ transaction: row, message: 'pending_provider_confirmation' }, 201);
  }
  if (method === 'GET' && path === '/api/account/payment-methods') {
    const rows = await env.DB.prepare('SELECT * FROM customer_payment_methods WHERE user_id = ? ORDER BY is_default DESC, created_at DESC').bind(U).all();
    return ok({ available: [{ code: 'cash', name_ar: 'نقداً عند الاستلام', name_en: 'Cash on delivery', connected: true }, { code: 'bank_transfer', name_ar: 'تحويل مصرفي', name_en: 'Bank transfer', connected: true }, { code: 'wallet', name_ar: 'المحفظة', name_en: 'Wallet', connected: true }, { code: 'card', name_ar: 'بطاقة بنكية', name_en: 'Bank card', connected: false }, { code: 'yusr', name_ar: 'يسر باي', name_en: 'Yusr Pay', connected: false }], methods: rows.results || [] });
  }
  if (method === 'POST' && path === '/api/account/payment-methods') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const methodPay = ['cash', 'bank_transfer', 'wallet'].includes(p.method) ? p.method : '';
    if (!methodPay) return bad('unsupported_method', 400);
    const label = str(p.label, 40) || ({ cash: 'Cash on delivery', bank_transfer: 'Bank transfer', wallet: 'HEETLAK wallet' })[methodPay];
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_payment_methods WHERE user_id = ?').bind(U).first();
    const isDef = (p.is_default || !(cnt && cnt.n)) ? 1 : 0;
    const id = uid('pm'), ts = now();
    if (isDef) await env.DB.prepare('UPDATE customer_payment_methods SET is_default = 0 WHERE user_id = ?').bind(U).run();
    await env.DB.prepare('INSERT INTO customer_payment_methods (id,user_id,method,label,is_default,created_at) VALUES (?,?,?,?,?,?)').bind(id, U, methodPay, label, isDef, ts).run();
    await ID.identityAudit(env, 'user', U, 'payment_method_added', 'payment_method', id, null, JSON.stringify({ method: methodPay }), 'customer_account');
    const row = await env.DB.prepare('SELECT * FROM customer_payment_methods WHERE id = ?').bind(id).first();
    return ok({ method: row }, 201);
  }
  const pmm = path.match(/^\/api\/account\/payment-methods\/([^/]+)$/);
  if (pmm && (method === 'DELETE' || method === 'PATCH')) {
    const id = decodeURIComponent(pmm[1]);
    const cur = await env.DB.prepare('SELECT * FROM customer_payment_methods WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!cur) return bad('not_found', 404);
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM customer_payment_methods WHERE id = ? AND user_id = ?').bind(id, U).run();
      return ok({ ok: true });
    }
    await env.DB.prepare('UPDATE customer_payment_methods SET is_default = 0 WHERE user_id = ?').bind(U).run();
    await env.DB.prepare('UPDATE customer_payment_methods SET is_default = 1 WHERE id = ? AND user_id = ?').bind(id, U).run();
    return ok({ ok: true });
  }

  /* ---------- reviews ---------- */
  if (method === 'GET' && path === '/api/account/reviews') {
    const qs = url.searchParams;
    let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
    let limit = parseInt(qs.get('limit') || '20', 10); if (!Number.isFinite(limit) || limit < 1) limit = 20; limit = Math.min(50, limit);
    const tt = qs.get('target_type') || '';
    const where = ['user_id = ?']; const binds = [U];
    if (['store', 'courier'].includes(tt)) { where.push('target_type = ?'); binds.push(tt); }
    const w = where.join(' AND ');
    const tot = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_reviews WHERE ' + w).bind(...binds).first();
    const rows = await env.DB.prepare('SELECT * FROM customer_reviews WHERE ' + w + ' ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?').bind(...binds, limit, (page - 1) * limit).all();
    return ok({ reviews: rows.results || [], total: Number(tot && tot.n) || 0, page, limit });
  }
  if (method === 'POST' && path === '/api/account/reviews') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const orderId = str(p.order_id, 40), target = ['store', 'courier'].includes(p.target_type) ? p.target_type : '';
    const rating = intIn(p.rating, 1, 5);
    const comment = str(p.comment, 500);
    if (!orderId || !target || rating === null) return bad('bad_request', 400);
    const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ? AND user_id = ?').bind(orderId, U).first();
    if (!o) return bad('not_found', 404);
    if (o.status !== 'delivered') return bad('order_not_delivered', 409);
    if (target === 'courier' && !o.driver_name) return bad('no_courier', 409);
    const dup = await env.DB.prepare('SELECT id FROM customer_reviews WHERE user_id = ? AND order_id = ? AND target_type = ?').bind(U, orderId, target).first();
    if (dup) return bad('duplicate_review', 409);
    const id = uid('rv'), ts = now();
    const targetId = target === 'store' ? (o.store_id || '') : '';
    const targetName = target === 'store' ? (o.store_name || '') : (o.driver_name || '');
    const status = rating <= 2 && comment ? 'pending_review' : 'approved';
    try {
      await env.DB.prepare('INSERT INTO customer_reviews (id,user_id,order_id,target_type,target_id,target_name,rating,comment,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, U, orderId, target, targetId, targetName, rating, comment, status, ts, ts).run();
    } catch (e) { return bad('duplicate_review', 409); }
    await ID.identityAudit(env, 'user', U, 'review_added', 'review', id, null, JSON.stringify({ order_id: orderId, target_type: target, rating }), 'customer_account');
    const row = await env.DB.prepare('SELECT * FROM customer_reviews WHERE id = ?').bind(id).first();
    return ok({ review: row }, 201);
  }
  const rvm = path.match(/^\/api\/account\/reviews\/([^/]+)$/);
  if (rvm && method === 'PATCH') {
    const id = decodeURIComponent(rvm[1]);
    const cur = await env.DB.prepare('SELECT * FROM customer_reviews WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!cur) return bad('not_found', 404);
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const ts = now();
    if (ts - cur.created_at > 7 * 24 * 60 * 60 * 1000) return bad('edit_window_closed', 409);
    if (cur.status === 'rejected') return bad('review_rejected', 409);
    const rating = p.rating === undefined ? cur.rating : intIn(p.rating, 1, 5);
    const comment = p.comment === undefined ? cur.comment : str(p.comment, 500);
    if (rating === null) return bad('bad_rating', 400);
    const status = rating <= 2 && comment ? 'pending_review' : 'approved';
    await env.DB.prepare('UPDATE customer_reviews SET rating = ?, comment = ?, status = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind(rating, comment, status, ts, id, U).run();
    await ID.identityAudit(env, 'user', U, 'review_updated', 'review', id, JSON.stringify({ rating: cur.rating }), JSON.stringify({ rating }), 'customer_account');
    const row = await env.DB.prepare('SELECT * FROM customer_reviews WHERE id = ?').bind(id).first();
    return ok({ review: row });
  }

  /* ---------- support tickets ---------- */
  if (method === 'GET' && path === '/api/account/tickets') {
    const qs = url.searchParams;
    let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
    let limit = parseInt(qs.get('limit') || '10', 10); if (!Number.isFinite(limit) || limit < 1) limit = 10; limit = Math.min(50, limit);
    const tot = await env.DB.prepare('SELECT COUNT(*) AS n FROM support_tickets WHERE user_id = ?').bind(U).first();
    const rows = await env.DB.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT ? OFFSET ?').bind(U, limit, (page - 1) * limit).all();
    const tickets = rows.results || [];
    for (const t of tickets) {
      const lm = await env.DB.prepare('SELECT sender, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(t.id).first();
      t.last_message = lm || null;
    }
    return ok({ tickets, total: Number(tot && tot.n) || 0, page, limit });
  }
  if (method === 'POST' && path === '/api/account/tickets') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const cat = TICKET_CATS.includes(p.category) ? p.category : '';
    const subject = str(p.subject, 80);
    const message = str(p.message, 2000);
    if (!cat) return bad('bad_category', 400);
    if (subject.length < 3) return bad('subject_required', 400);
    if (message.length < 5) return bad('message_required', 400);
    let orderId = null;
    if (p.order_id) {
      const o = await env.DB.prepare('SELECT id FROM customer_orders WHERE id = ? AND user_id = ?').bind(str(p.order_id, 40), U).first();
      if (!o) return bad('bad_order', 400);
      orderId = o.id;
    }
    const id = uid('tk'), ts = now();
    const ref = 'HLT-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
    await env.DB.prepare('INSERT INTO support_tickets (id,ref,user_id,order_id,category,subject,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(id, ref, U, orderId, cat, subject, 'open', ts, ts).run();
    await env.DB.prepare('INSERT INTO support_messages (id,ticket_id,sender,body,created_at) VALUES (?,?,?,?,?)').bind(uid('sm'), id, 'customer', message, ts).run();
    await ID.identityAudit(env, 'user', U, 'ticket_created', 'support_ticket', id, null, JSON.stringify({ category: cat, order_id: orderId }), 'customer_account');
    const t = await env.DB.prepare('SELECT * FROM support_tickets WHERE id = ?').bind(id).first();
    return ok({ ticket: t }, 201);
  }
  const tm = path.match(/^\/api\/account\/tickets\/([^/]+)$/);
  if (method === 'GET' && tm) {
    const id = decodeURIComponent(tm[1]);
    const t = await env.DB.prepare('SELECT * FROM support_tickets WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!t) return bad('not_found', 404);
    const msgs = await env.DB.prepare('SELECT sender, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC, rowid ASC').bind(id).all();
    return ok({ ticket: t, messages: msgs.results || [] });
  }
  const tmm = path.match(/^\/api\/account\/tickets\/([^/]+)\/messages$/);
  if (method === 'POST' && tmm) {
    const id = decodeURIComponent(tmm[1]);
    const t = await env.DB.prepare('SELECT * FROM support_tickets WHERE id = ? AND user_id = ?').bind(id, U).first();
    if (!t) return bad('not_found', 404);
    if (t.status === 'closed') return bad('ticket_closed', 409);
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const body = str((parsed.body || {}).message, 2000);
    if (body.length < 1) return bad('message_required', 400);
    const ts = now();
    await env.DB.prepare('INSERT INTO support_messages (id,ticket_id,sender,body,created_at) VALUES (?,?,?,?,?)').bind(uid('sm'), id, 'customer', body, ts).run();
    await env.DB.prepare("UPDATE support_tickets SET status = 'open', updated_at = ? WHERE id = ? AND user_id = ?").bind(ts, id, U).run();
    const msgs = await env.DB.prepare('SELECT sender, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC, rowid ASC').bind(id).all();
    return ok({ ticket: Object.assign({}, t, { status: 'open', updated_at: ts }), messages: msgs.results || [] });
  }

  /* ---------- preferences, sessions, password, delete ---------- */
  if (method === 'PATCH' && path === '/api/account/preferences') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    await ensureProfileRow(env, U);
    const cur = await env.DB.prepare('SELECT * FROM customer_profiles WHERE user_id = ?').bind(U).first();
    const nxt = {
      lang: ['ar', 'en'].includes(p.lang) ? p.lang : cur.lang,
      theme: ['auto', 'light', 'dark'].includes(p.theme) ? p.theme : cur.theme,
      notif_orders: p.notif_orders === undefined ? cur.notif_orders : (p.notif_orders ? 1 : 0),
      notif_offers: p.notif_offers === undefined ? cur.notif_offers : (p.notif_offers ? 1 : 0),
      notif_support: p.notif_support === undefined ? cur.notif_support : (p.notif_support ? 1 : 0),
      privacy_geo: p.privacy_geo === undefined ? cur.privacy_geo : (p.privacy_geo ? 1 : 0),
      privacy_phone: p.privacy_phone === undefined ? cur.privacy_phone : (p.privacy_phone ? 1 : 0),
    };
    await env.DB.prepare('UPDATE customer_profiles SET lang=?, theme=?, notif_orders=?, notif_offers=?, notif_support=?, privacy_geo=?, privacy_phone=?, updated_at=? WHERE user_id=?')
      .bind(nxt.lang, nxt.theme, nxt.notif_orders, nxt.notif_offers, nxt.notif_support, nxt.privacy_geo, nxt.privacy_phone, now(), U).run();
    return ok(await getProfile(env, session));
  }
  if (method === 'GET' && path === '/api/account/sessions') {
    const rows = await env.DB.prepare('SELECT token_hash, created_at, expires_at, user_agent, last_seen_at, active_role FROM identity_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC').bind(U, now()).all();
    const sessions = (rows.results || []).map((r) => ({
      id: String(r.token_hash).slice(0, 16),
      current: r.token_hash === session.tokenHash,
      created_at: r.created_at, expires_at: r.expires_at, last_seen_at: r.last_seen_at || null,
      user_agent: r.user_agent || '', active_role: r.active_role || 'CUSTOMER',
    }));
    return ok({ sessions });
  }
  if (method === 'POST' && path === '/api/account/sessions/revoke-others') {
    const ts = now();
    await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND token_hash != ? AND revoked_at IS NULL').bind(ts, U, session.tokenHash).run();
    await ID.identityAudit(env, 'user', U, 'sessions_revoked_others', 'user', U, null, null, 'customer_account');
    return ok({ ok: true });
  }
  const sm = path.match(/^\/api\/account\/sessions\/([^/]+)$/);
  if (sm && method === 'DELETE') {
    const pref = decodeURIComponent(sm[1]);
    if (!/^[0-9a-f]{8,16}$/i.test(pref)) return bad('bad_request', 400);
    const rows = await env.DB.prepare('SELECT token_hash FROM identity_sessions WHERE user_id = ? AND revoked_at IS NULL').bind(U).all();
    const hit = (rows.results || []).find((r) => String(r.token_hash).startsWith(pref));
    if (!hit) return bad('not_found', 404);
    await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND token_hash = ?').bind(now(), U, hit.token_hash).run();
    await ID.identityAudit(env, 'user', U, 'session_revoked', 'user', U, null, pref, 'customer_account');
    const isCurrent = hit.token_hash === session.tokenHash;
    const h = cors(request);
    if (isCurrent) h['set-cookie'] = ID.makeSessionCookie(request, '', 0, 'hi_sid', 'None');
    return json({ ok: true, current: isCurrent }, 200, h);
  }
  if (method === 'POST' && path === '/api/account/change-password') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const curPw = typeof p.current_password === 'string' ? p.current_password : '';
    const newPw = typeof p.new_password === 'string' ? p.new_password : '';
    if (newPw.length < 8 || newPw.length > 200) return bad('weak_password', 400);
    const r = await ID.login(env, session.phone, curPw);
    if (r && r.error) return bad('wrong_password', 400);
    const { salt, hash } = await ID.makePw(newPw);
    await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, U).run();
    await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND token_hash != ? AND revoked_at IS NULL').bind(now(), U, session.tokenHash).run();
    await ID.identityAudit(env, 'user', U, 'password_changed', 'user', U, null, null, 'customer_account');
    return ok({ ok: true });
  }
  if (method === 'POST' && path === '/api/account/delete') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error);
    const p = parsed.body || {};
    const pw = typeof p.password === 'string' ? p.password : '';
    if (p.confirm !== 'DELETE') return bad('confirm_required', 400);
    const r = await ID.login(env, session.phone, pw);
    if (r && r.error) return bad('wrong_password', 400);
    const ts = now();
    const anon = 'deleted:' + U;
    // Retention policy: orders and the wallet ledger are kept for accounting/legal records;
    // profile, addresses, saved payment methods, preferences, reviews and support chats are deleted/anonymised.
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET status='deleted', name='Deleted user', email=NULL, phone=?, phone_verified=0 WHERE id=?").bind(anon, U),
      env.DB.prepare('DELETE FROM customer_profiles WHERE user_id = ?').bind(U),
      env.DB.prepare('DELETE FROM customer_addresses WHERE user_id = ?').bind(U),
      env.DB.prepare('DELETE FROM customer_payment_methods WHERE user_id = ?').bind(U),
      env.DB.prepare('DELETE FROM customer_reviews WHERE user_id = ?').bind(U),
      env.DB.prepare("UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(ts, U),
      env.DB.prepare("DELETE FROM support_messages WHERE ticket_id IN (SELECT id FROM support_tickets WHERE user_id = ?)").bind(U),
      env.DB.prepare('DELETE FROM support_tickets WHERE user_id = ?').bind(U),
      env.DB.prepare("UPDATE customer_orders SET store_id = store_id, updated_at = updated_at WHERE user_id = ?").bind(U),
    ]);
    await ID.identityAudit(env, 'user', U, 'account_deleted', 'user', U, null, JSON.stringify({ retention: ['orders', 'wallet_ledger'] }), 'customer_account');
    return json({ ok: true, retention: 'orders_and_wallet_ledger_retained', deleted_at: ts }, 200, Object.assign(cors(request), { 'set-cookie': ID.makeSessionCookie(request, '', 0, 'hi_sid', 'None') }));
  }

  return bad('not_found', 404);
}

function parseAddress(p) {
  const kind = ['home', 'work', 'other'].includes(p.kind) ? p.kind : 'other';
  const label = str(p.label, 40) || ({ home: 'Home', work: 'Work', other: 'Address' })[kind];
  const area = str(p.area, 120), street = str(p.street, 160), details = str(p.details, 300), city = str(p.city, 30);
  if ((area + street + details).trim().length < 3) return { error: 'address_required' };
  let lat = null, lng = null;
  if (p.lat !== undefined && p.lat !== null && p.lat !== '') {
    lat = Number(p.lat);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { error: 'bad_lat' };
  }
  if (p.lng !== undefined && p.lng !== null && p.lng !== '') {
    lng = Number(p.lng);
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) return { error: 'bad_lng' };
  }
  if ((lat === null) !== (lng === null)) return { error: 'bad_coordinates' };
  if (lat !== null && lng !== null) {
    // Libya bounding box (with a small margin) — rejects clearly invalid map locations.
    if (lat < 19 || lat > 34 || lng < 9 || lng > 26) return { error: 'location_outside_libya' };
  }
  return { label, kind, area, street, details, city, lat, lng, is_default: !!p.is_default };
}

async function handleSupportAdmin(request, env, url, path, method) {
  const admin = await getAdminSession(request, env);
  const ok = (data, status) => corsJson(request, data, status || 200);
  if (!admin) return ok({ error: 'unauthorized' }, 401);
  if (method === 'GET' && path === '/api/support/tickets') {
    const qs = url.searchParams;
    let page = parseInt(qs.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;
    let limit = parseInt(qs.get('limit') || '20', 10); if (!Number.isFinite(limit) || limit < 1) limit = 20; limit = Math.min(100, limit);
    const st = qs.get('status') || '';
    const where = []; const binds = [];
    if (['open', 'answered', 'closed'].includes(st)) { where.push('status = ?'); binds.push(st); }
    const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const tot = binds.length ? await env.DB.prepare('SELECT COUNT(*) AS n FROM support_tickets' + w).bind(...binds).first() : await env.DB.prepare('SELECT COUNT(*) AS n FROM support_tickets' + w).first();
    const rows = binds.length ? await env.DB.prepare('SELECT * FROM support_tickets' + w + ' ORDER BY updated_at DESC LIMIT ? OFFSET ?').bind(...binds, limit, (page - 1) * limit).all() : await env.DB.prepare('SELECT * FROM support_tickets' + w + ' ORDER BY updated_at DESC LIMIT ? OFFSET ?').bind(limit, (page - 1) * limit).all();
    return ok({ tickets: rows.results || [], total: Number(tot && tot.n) || 0, page, limit });
  }
  const m = path.match(/^\/api\/support\/tickets\/([^/]+)$/);
  if (method === 'GET' && m) {
    const id = decodeURIComponent(m[1]);
    const t = await env.DB.prepare('SELECT * FROM support_tickets WHERE id = ?').bind(id).first();
    if (!t) return ok({ error: 'not_found' }, 404);
    const msgs = await env.DB.prepare('SELECT sender, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC, rowid ASC').bind(id).all();
    return ok({ ticket: t, messages: msgs.results || [] });
  }
  const rm = path.match(/^\/api\/support\/tickets\/([^/]+)\/reply$/);
  if (method === 'POST' && rm) {
    const id = decodeURIComponent(rm[1]);
    const t = await env.DB.prepare('SELECT * FROM support_tickets WHERE id = ?').bind(id).first();
    if (!t) return ok({ error: 'not_found' }, 404);
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const body = str((parsed.body || {}).message, 2000);
    if (!body) return ok({ error: 'message_required' }, 400);
    const ts = now();
    await env.DB.prepare('INSERT INTO support_messages (id,ticket_id,sender,body,created_at) VALUES (?,?,?,?,?)').bind(uid('sm'), id, 'support', body, ts).run();
    await env.DB.prepare("UPDATE support_tickets SET status = 'answered', updated_at = ? WHERE id = ?").bind(ts, id).run();
    await ID.identityAudit(env, 'admin', admin.email, 'ticket_replied', 'support_ticket', id, null, null, 'customer_account');
    return ok({ ok: true });
  }
  const clm = path.match(/^\/api\/support\/tickets\/([^/]+)\/status$/);
  if (method === 'POST' && clm) {
    const id = decodeURIComponent(clm[1]);
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const st = (parsed.body || {}).status;
    if (!['open', 'answered', 'closed'].includes(st)) return ok({ error: 'bad_status' }, 400);
    const t = await env.DB.prepare('SELECT id FROM support_tickets WHERE id = ?').bind(id).first();
    if (!t) return ok({ error: 'not_found' }, 404);
    await env.DB.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').bind(st, now(), id).run();
    await ID.identityAudit(env, 'admin', admin.email, 'ticket_status_changed', 'support_ticket', id, null, st, 'customer_account');
    return ok({ ok: true });
  }
  return ok({ error: 'not_found' }, 404);
}
export default { ensureAccountSchema };
