/* HEETLAK — Smart Shopper unified workflow (customer, merchant, rider, admin).
 * Real D1-backed lifecycle with strict status transitions, sequential rider
 * dispatch, cash custody ledger, wallet/bank/cash payment handling and
 * pharmacy independent path. Mounted before smart.js / merchant.js / business.js.
 */
'use strict';
import * as ID from './identity.js';
import * as CO from './commerce.js';
import * as PE from './price-engine.js';

const now = () => Date.now();
const uid = (p) => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

export const ST = {
  NEW: 'NEW', MERCHANT_REVIEW: 'MERCHANT_REVIEW', REJECTED: 'REJECTED', ACCEPTED: 'ACCEPTED',
  ESTIMATED_QUOTE_PENDING: 'ESTIMATED_QUOTE_PENDING', PREPARING: 'PREPARING', CASHIER_REVIEW: 'CASHIER_REVIEW',
  FINAL_QUOTE_PENDING: 'FINAL_QUOTE_PENDING', FINAL_QUOTE_APPROVED: 'FINAL_QUOTE_APPROVED',
  PAYMENT_PENDING: 'PAYMENT_PENDING', PAYMENT_CONFIRMED: 'PAYMENT_CONFIRMED', READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  RIDER_ASSIGNING: 'RIDER_ASSIGNING', RIDER_OFFERED: 'RIDER_OFFERED', RIDER_ASSIGNED: 'RIDER_ASSIGNED', RIDER_REJECTED: 'RIDER_REJECTED',
  RIDER_ARRIVED_AT_STORE: 'RIDER_ARRIVED_AT_STORE', PICKED_UP: 'PICKED_UP', ON_THE_WAY: 'ON_THE_WAY',
  ARRIVED_AT_CUSTOMER: 'ARRIVED_AT_CUSTOMER', DELIVERED: 'DELIVERED', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED',
  PAYMENT_FAILED: 'PAYMENT_FAILED', REFUND_PENDING: 'REFUND_PENDING', REFUNDED: 'REFUNDED',
};
export const ALL_STATUSES = Object.values(ST);
const ACTIVE_RIDER_STATUSES = ['RIDER_ASSIGNED', 'RIDER_ARRIVED_AT_STORE', 'PICKED_UP', 'ON_THE_WAY', 'ARRIVED_AT_CUSTOMER', 'DELIVERED'];
const PRE_PAYMENT_CANCEL = ['NEW', 'MERCHANT_REVIEW', 'ESTIMATED_QUOTE_PENDING', 'ACCEPTED', 'PREPARING', 'CASHIER_REVIEW', 'FINAL_QUOTE_PENDING', 'FINAL_QUOTE_APPROVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'REJECTED', 'RIDER_ASSIGNING'];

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
function cors(request) { return { 'access-control-allow-origin': allowedOrigin(request), 'access-control-allow-credentials': 'true', vary: 'origin' }; }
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
  if (!origin) return true;
  try {
    const oh = new URL(origin).host.toLowerCase();
    const hosts = new Set([new URL(request.url).host.toLowerCase()]);
    const hh = request.headers.get('host'); if (hh) hosts.add(hh.toLowerCase());
    const xf = request.headers.get('x-forwarded-host'); if (xf) hosts.add(xf.split(',')[0].trim().toLowerCase());
    return hosts.has(oh);
  } catch (e) { return false; }
}
async function readBody(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > 4 * 1024 * 1024) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > 4 * 1024 * 1024) return { error: 'too_large' };
  if (!text) return { body: {} };
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'bad_request' };
    return { body: b };
  } catch (e) { return { error: 'bad_request' }; }
}
function changesOf(r) { return (r && r.meta && typeof r.meta.changes === 'number') ? r.meta.changes : 0; }
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = (x) => x * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ---------- schema (idempotent, additive) ---------- */
export async function ensureSmartFlowSchema(env) {
  const alters = [
    "ALTER TABLE smart_shopper_orders ADD COLUMN flow TEXT NOT NULL DEFAULT 'shopping'",
    'ALTER TABLE smart_shopper_orders ADD COLUMN payment_method TEXT',
    'ALTER TABLE smart_shopper_orders ADD COLUMN estimate_total INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN estimate_quote_id TEXT',
    'ALTER TABLE smart_shopper_orders ADD COLUMN total INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE smart_shopper_orders ADD COLUMN rider_earning INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE smart_shopper_orders ADD COLUMN accepted_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN prep_time_min INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE smart_shopper_orders ADD COLUMN assigned_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN picked_up_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN delivered_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN completed_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN rider_arrived_store_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN rider_arrived_customer_at INTEGER',
    "ALTER TABLE smart_shopper_orders ADD COLUMN store_payment_proof TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_orders ADD COLUMN pickup_proof TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_orders ADD COLUMN delivery_proof TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_orders ADD COLUMN address_id TEXT",
    'ALTER TABLE smart_shopper_orders ADD COLUMN customer_lat REAL',
    'ALTER TABLE smart_shopper_orders ADD COLUMN customer_lng REAL',
    "ALTER TABLE shopping_quotes ADD COLUMN kind TEXT NOT NULL DEFAULT 'final'",
    'ALTER TABLE shopping_quotes ADD COLUMN rejected_at INTEGER',
    'ALTER TABLE shopping_quotes ADD COLUMN discount INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE smart_shopper_orders ADD COLUMN final_store_total INTEGER',
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_order_events (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, actor_type TEXT NOT NULL, actor_id TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL, from_status TEXT, to_status TEXT, data TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_flow_events_order ON smart_order_events(order_id, created_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_order_messages (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, sender_type TEXT NOT NULL, sender_id TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_msgs_order ON smart_order_messages(order_id, created_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS rider_offers (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, driver_user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'offered',
      seq INTEGER NOT NULL DEFAULT 1, offered_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      responded_at INTEGER, distance_m INTEGER, reason TEXT, UNIQUE(order_id, driver_user_id))`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_rider_offers_driver ON rider_offers(driver_user_id, status, expires_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_rider_offers_order ON rider_offers(order_id, seq)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS rider_custody_ledger (
      id TEXT PRIMARY KEY, driver_user_id TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0,
      available_delta INTEGER NOT NULL DEFAULT 0, held_delta INTEGER NOT NULL DEFAULT 0, ref TEXT NOT NULL UNIQUE,
      order_id TEXT, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_custody_driver ON rider_custody_ledger(driver_user_id, created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_flow_status ON smart_shopper_orders(status, created_at)'),
  ]);
  try { await env.DB.prepare("INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('smart_ops',?,?)").bind(JSON.stringify({ offer_timeout_sec: 60 }), now()).run(); } catch (e) {}
}

/* ---------- settings ---------- */
export async function smartSettings(env) {
  let cur = {};
  try { const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'smart_ops'").first(); if (row && row.value) cur = JSON.parse(row.value) || {}; } catch (e) {}
  const out = Object.assign({ offer_timeout_sec: 60 }, cur);
  out.offer_timeout_sec = intIn(out.offer_timeout_sec, 15, 900) || 60;
  return out;
}

/* ---------- helpers ---------- */
async function getOrder(env, id) { return env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first(); }

async function audit(env, orderId, actorType, actorId, action, from, to, data) {
  try {
    await env.DB.prepare('INSERT INTO smart_order_events (id,order_id,actor_type,actor_id,action,from_status,to_status,data,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(uid('sf'), orderId, actorType, actorId || '', action, from || null, to || null, data ? JSON.stringify(data) : null, now()).run();
  } catch (e) {}
  try { await ID.identityAudit(env, actorType, actorId || 'system', 'smart_' + action, 'smart_order', orderId, from || null, to || null, 'smart_shopper'); } catch (e) {}
}

async function notify(env, userId, type, titleAr, titleEn, bodyAr, bodyEn, orderId, eventId) {
  if (!userId) return;
  try { await CO.notify(env, userId, type, titleAr, titleEn, bodyAr, bodyEn, orderId, eventId); } catch (e) {}
}

/* Conditional status transition: returns false when the order is not in an allowed source status. */
async function setStatus(env, id, froms, to, actorType, actorId, action, extraSets, extraBinds, data) {
  const sets = ['status = ?', 'updated_at = ?'];
  const binds = [to, now()];
  for (const s of (extraSets || [])) sets.push(s);
  for (const b of (extraBinds || [])) binds.push(b);
  binds.push(id);
  for (const f of froms) binds.push(f);
  const r = await env.DB.prepare('UPDATE smart_shopper_orders SET ' + sets.join(', ') + ' WHERE id = ? AND status IN (' + froms.map(() => '?').join(',') + ')').bind(...binds).run();
  const ok = changesOf(r) > 0;
  if (ok) await audit(env, id, actorType, actorId, action, froms.join('|'), to, data);
  if (ok) {
    try {
      const QD = await import('./quickdesk.js');
      const o = await getOrder(env, id);
      const bizId = o && (o.store_business_id || o.store_id);
      const storeId = o && (o.store_id || null);
      if (bizId && QD && typeof QD.enqueueDeviceEvents === 'function') {
        await QD.enqueueDeviceEvents(env, bizId, storeId, id, 'status_changed', 'status:' + id + ':' + to + ':' + Date.now(), { status: to, from: froms.join('|') });
      }
    } catch (e) {}
  }
  return ok;
}

function customerOrder(row) {
  return {
    id: row.id, flow: row.flow || 'shopping', category: row.category || 'other', list_text: row.list_text || '',
    list_image_url: row.list_image_url || '', city: row.city || '', area: row.area || '', address_text: row.address_text || '',
    store_name: row.store_name || '', store_id: row.store_business_id || row.store_id || '',
    note: row.note || '', status: row.status, payment_method: row.payment_method || '', payment_status: row.payment_status || 'unpaid',
    handover_mode: row.handover_mode || 'pickup', replacement_policy: row.replacement_policy || 'ask',
    budget: row.budget, estimate_total: row.estimate_total == null ? null : row.estimate_total,
    estimated_subtotal: row.estimated_subtotal == null ? 0 : row.estimated_subtotal,
    price_status: row.price_status || 'unavailable',
    total: row.total || 0, final_store_total: row.final_store_total == null ? null : row.final_store_total, delivery_fee: row.delivery_fee || 0, service_fee: row.service_fee || 0,
    quoted_total: row.quote_id ? null : undefined,
    assigned_driver_id: row.assigned_driver_id || '', assigned_driver_name: row.assigned_driver_name || '',
    quote_id: row.quote_id || '', quote_version: row.quote_version || 0,
    picking_status: row.picking_status || 'none', print_count: row.print_count || 0,
    scheduled_pickup_at: row.scheduled_pickup_at, cancelled_reason: row.cancelled_reason || '',
    refund_status: row.refund_status || '', rider_earning: row.rider_earning || 0,
    created_at: row.created_at, updated_at: row.updated_at,
    accepted_at: row.accepted_at || null, assigned_at: row.assigned_at || null, picked_up_at: row.picked_up_at || null,
    delivered_at: row.delivered_at || null, completed_at: row.completed_at || null,
    customer_lat: row.customer_lat == null ? null : row.customer_lat, customer_lng: row.customer_lng == null ? null : row.customer_lng,
  };
}

async function merchantAccess(env, userId, bizId) {
  if (!bizId) return null;
  const b = await env.DB.prepare('SELECT id,owner_user_id,name_ar,name_en FROM businesses WHERE id = ?').bind(bizId).first();
  if (!b) return null;
  if (b.owner_user_id === userId) return { isOwner: true, businessId: bizId, perms: null, business: b };
  const m = await env.DB.prepare("SELECT * FROM business_members WHERE business_id = ? AND user_id = ? AND status = 'active' LIMIT 1").bind(bizId, userId).first();
  if (!m) return null;
  let perms = [];
  try { perms = JSON.parse(m.permissions || '[]'); } catch (e) {}
  return { isOwner: false, businessId: bizId, perms, member: m, business: b };
}
function hasPerm(access, perm) { return !!access && (access.isOwner || (Array.isArray(access.perms) && access.perms.includes(perm))); }

/* ---------- custody ledger ---------- */
export async function custodyBalance(env, driverId) {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(available_delta),0) AS avail, COALESCE(SUM(held_delta),0) AS held FROM rider_custody_ledger WHERE driver_user_id = ?').bind(driverId).first();
  return { available: Number(r && r.avail) || 0, held: Number(r && r.held) || 0 };
}
async function custodyEntry(env, driverId, kind, amount, availDelta, heldDelta, ref, orderId, note, createdBy) {
  const ex = await env.DB.prepare('SELECT * FROM rider_custody_ledger WHERE ref = ?').bind(ref).first();
  if (ex) return { existing: ex };
  try {
    await env.DB.prepare('INSERT INTO rider_custody_ledger (id,driver_user_id,kind,amount,available_delta,held_delta,ref,order_id,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('cl'), driverId, kind, amount, availDelta, heldDelta, ref, orderId || null, note || '', createdBy || '', now()).run();
    return { ok: true };
  } catch (e) {
    const ex2 = await env.DB.prepare('SELECT * FROM rider_custody_ledger WHERE ref = ?').bind(ref).first();
    if (ex2) return { existing: ex2 };
    throw e;
  }
}
async function custodySummary(env, driverId) {
  const bal = await custodyBalance(env, driverId);
  const rows = await env.DB.prepare('SELECT kind, COALESCE(SUM(amount),0) AS total FROM rider_custody_ledger WHERE driver_user_id = ? GROUP BY kind').bind(driverId).all();
  const totals = {};
  for (const r of (rows.results || [])) totals[r.kind] = Number(r.total) || 0;
  const ledger = await env.DB.prepare('SELECT * FROM rider_custody_ledger WHERE driver_user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100').bind(driverId).all();
  return {
    available: bal.available, held: bal.held,
    totals: {
      topups: totals.topup || 0, merchant_paid: totals.merchant_payment || 0, collected: totals.collect || 0,
      settlements: totals.settlement || 0, earnings: totals.earning || 0, reserved: totals.reserve || 0,
    },
    ledger: ledger.results || [],
  };
}

/* ---------- payments ---------- */
async function walletBalance(env, userId) {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN amount ELSE -amount END),0) AS bal FROM customer_wallet_transactions WHERE user_id = ? AND status = 'completed'").bind(userId).first();
  return Number(r && r.bal) || 0;
}
async function latestFinalQuote(env, orderId) {
  return env.DB.prepare("SELECT * FROM shopping_quotes WHERE order_id = ? AND kind = 'final' AND status IN ('pending','approved') ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(orderId).first();
}
async function advanceAfterPayment(env, orderId) {
  const o = await getOrder(env, orderId);
  if (!o) return null;
  if (o.handover_mode === 'delivery') {
    const ok = await setStatus(env, orderId, ['PAYMENT_CONFIRMED'], 'RIDER_ASSIGNING', 'system', 'payment', 'ready_for_dispatch');
    if (ok) await dispatchNext(env, orderId);
    return await getOrder(env, orderId);
  }
  const ok = await setStatus(env, orderId, ['PAYMENT_CONFIRMED'], 'READY_FOR_PICKUP', 'system', 'payment', 'ready_for_pickup');
  if (ok) {
    const existing = await env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(orderId).first();
    if (!existing) {
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      try {
        await env.DB.prepare('INSERT INTO smart_shopper_pickup_records (id,order_id,mode,qr_code,code,created_at) VALUES (?,?,?,?,?,?)')
          .bind(uid('spr'), orderId, 'pickup', 'SS-' + orderId, code, now()).run();
      } catch (e) {}
    }
    await notify(env, o.customer_user_id, 'smart_ready', 'طلبك جاهز للاستلام', 'Order ready for pickup', 'طلبك جاهز. اعرض رمز الاستلام للكاشير.', 'Your order is ready. Show the pickup code at the cashier.', orderId, 'smart_ready:' + orderId);
  }
  return await getOrder(env, orderId);
}

/* ---------- sequential rider dispatch ---------- */
async function hasActiveMission(env, driverId) {
  const a = await env.DB.prepare("SELECT COUNT(*) AS n FROM smart_shopper_orders WHERE assigned_driver_id = ? AND status IN ('RIDER_ASSIGNED','RIDER_ARRIVED_AT_STORE','PICKED_UP','ON_THE_WAY','ARRIVED_AT_CUSTOMER','DELIVERED')").bind(driverId).first();
  if ((Number(a && a.n) || 0) > 0) return true;
  const b = await env.DB.prepare("SELECT COUNT(*) AS n FROM customer_orders WHERE driver_user_id = ? AND status IN ('confirmed','preparing','out_for_delivery')").bind(driverId).first();
  return (Number(b && b.n) || 0) > 0;
}

async function expireOffers(env, orderId) {
  const ts = now();
  const sql = "SELECT * FROM rider_offers WHERE status = 'offered' AND expires_at <= ?" + (orderId ? ' AND order_id = ?' : '');
  const rows = orderId
    ? await env.DB.prepare(sql).bind(ts, orderId).all()
    : await env.DB.prepare(sql).bind(ts).all();
  for (const ro of (rows.results || [])) {
    const up = await env.DB.prepare("UPDATE rider_offers SET status = 'expired', responded_at = ? WHERE id = ? AND status = 'offered'").bind(ts, ro.id).run();
    if (changesOf(up) > 0) {
      await audit(env, ro.order_id, 'system', 'dispatch', 'offer_expired', null, null, { offer_id: ro.id, driver_id: ro.driver_user_id });
      await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_REJECTED', updated_at = ? WHERE id = ? AND status = 'RIDER_OFFERED'").bind(ts, ro.order_id).run();
    }
  }
}

export async function dispatchNext(env, orderId) {
  await expireOffers(env, orderId);
  const ts = now();
  const o = await getOrder(env, orderId);
  if (!o) return { error: 'not_found' };
  if (!['RIDER_ASSIGNING', 'RIDER_REJECTED', 'RIDER_OFFERED'].includes(o.status)) return { error: 'not_dispatchable' };
  if (o.assigned_driver_id) return { error: 'already_assigned' };
  const active = await env.DB.prepare("SELECT * FROM rider_offers WHERE order_id = ? AND status = 'offered' AND expires_at > ?").bind(orderId, ts).first();
  if (active) return { ok: true, offer: active, already: true };
  const settings = await smartSettings(env);
  let staleSec = 300;
  try {
    const live = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'live_ops'").first();
    if (live && live.value) { const j = JSON.parse(live.value); if (j && j.stale_sec) staleSec = Math.min(3600, Math.max(30, Number(j.stale_sec) || 300)); }
  } catch (e) {}
  const bizId = o.store_business_id || o.store_id;
  const store = bizId ? await env.DB.prepare('SELECT id,lat,lng FROM businesses WHERE id = ?').bind(bizId).first() : null;
  let required = 0;
  if (o.payment_method === 'cash' && o.payment_status !== 'paid') {
    const q = await env.DB.prepare("SELECT subtotal FROM shopping_quotes WHERE order_id = ? AND kind = 'final' AND status = 'approved' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(orderId).first();
    required = Number((q && q.subtotal) || 0);
  }
  const drivers = await env.DB.prepare(`SELECT u.id, u.name, dl.lat, dl.lng, dl.updated_at FROM users u
    JOIN user_roles r ON r.user_id = u.id JOIN driver_locations dl ON dl.user_id = u.id
    WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active'
      AND dl.status = 'available' AND dl.available = 1 AND dl.updated_at >= ?
    GROUP BY u.id`).bind(ts - staleSec * 1000).all();
  const seenRows = await env.DB.prepare('SELECT driver_user_id FROM rider_offers WHERE order_id = ?').bind(orderId).all();
  const seen = new Set((seenRows.results || []).map((r) => r.driver_user_id));
  const cands = [];
  for (const d of (drivers.results || [])) {
    if (seen.has(d.id)) continue;
    if (await hasActiveMission(env, d.id)) continue;
    if (required > 0) { const bal = await custodyBalance(env, d.id); if (bal.available < required) continue; }
    const dist = (store && store.lat != null && store.lng != null && d.lat != null && d.lng != null && Number(d.lat) !== 0 && Number(d.lng) !== 0)
      ? haversine(Number(d.lat), Number(d.lng), Number(store.lat), Number(store.lng)) : null;
    cands.push({ id: d.id, dist });
  }
  cands.sort((a, b) => ((a.dist == null ? Infinity : a.dist) - (b.dist == null ? Infinity : b.dist)) || (a.id < b.id ? -1 : 1));
  if (!cands.length) {
    if (o.status !== 'RIDER_ASSIGNING') {
      await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_ASSIGNING', updated_at = ? WHERE id = ?").bind(ts, orderId).run();
      await audit(env, orderId, 'system', 'dispatch', 'dispatch_queue_empty', o.status, 'RIDER_ASSIGNING', {});
    }
    try {
      const ex = await env.DB.prepare("SELECT id FROM dispatch_exceptions WHERE order_id = ? AND type = 'smart_no_driver' AND status = 'open'").bind(orderId).first();
      if (!ex) await env.DB.prepare("INSERT INTO dispatch_exceptions (id,type,order_id,severity,status,detail,created_at) VALUES (?,?,?,?,?,?,?)").bind(uid('dx'), 'smart_no_driver', orderId, 'medium', 'open', 'No eligible driver for smart order', ts).run();
    } catch (e) {}
    return { ok: false, error: 'no_available_driver' };
  }
  const top = cands[0];
  const seqRow = await env.DB.prepare('SELECT COALESCE(MAX(seq),0) AS s FROM rider_offers WHERE order_id = ?').bind(orderId).first();
  const seq = (Number(seqRow && seqRow.s) || 0) + 1;
  const offerId = uid('ro_');
  const expires = ts + settings.offer_timeout_sec * 1000;
  try {
    await env.DB.prepare('INSERT INTO rider_offers (id,order_id,driver_user_id,status,seq,offered_at,expires_at,distance_m) VALUES (?,?,?,?,?,?,?,?)')
      .bind(offerId, orderId, top.id, 'offered', seq, ts, expires, top.dist == null ? null : Math.round(top.dist)).run();
  } catch (e) {
    return { error: 'offer_conflict' };
  }
  await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_OFFERED', updated_at = ? WHERE id = ? AND status IN ('RIDER_ASSIGNING','RIDER_REJECTED','RIDER_OFFERED')").bind(ts, orderId).run();
  await audit(env, orderId, 'system', 'dispatch', 'offer_created', null, 'RIDER_OFFERED', { offer_id: offerId, driver_id: top.id, seq, expires_at: expires });
  await notify(env, top.id, 'smart_offer', 'مهمة تسوق جديدة', 'New shopping mission',
    'وصلك عرض مهمة توصيل. لديك ' + settings.offer_timeout_sec + ' ثانية للقبول.', 'You have a delivery mission offer. Accept within ' + settings.offer_timeout_sec + ' seconds.', orderId, 'smart_offer:' + orderId + ':' + seq);
  return { ok: true, offer: { id: offerId, order_id: orderId, driver_user_id: top.id, expires_at: expires, seq } };
}

export async function sweepDispatch(env) {
  await expireOffers(env, null);
  const stuck = await env.DB.prepare("SELECT id FROM smart_shopper_orders WHERE status IN ('RIDER_ASSIGNING','RIDER_REJECTED') AND assigned_driver_id IS NULL LIMIT 50").all();
  const out = [];
  for (const o of (stuck.results || [])) {
    const r = await dispatchNext(env, o.id);
    out.push({ order_id: o.id, ok: !!(r && r.ok), driver_id: r && r.offer ? r.offer.driver_user_id : null });
  }
  return out;
}

/* ================= API router ================= */
export async function handleSmartFlowApi(request, env, url, path, method) {
  const isAccount = path === '/api/account/smart-orders' || path.startsWith('/api/account/smart-orders/');
  const isDriver = path === '/api/driver/smart-orders' || path.startsWith('/api/driver/smart-orders/') || path === '/api/driver/custody';
  const isMerchant = path === '/api/merchant/smart-orders' || path.startsWith('/api/merchant/smart-orders/');
  const isAdmin = path.startsWith('/api/admin/smart/');
  if (!isAccount && !isDriver && !isMerchant && !isAdmin) return null;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign(cors(request), {
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    }) });
  }
  const write = !['GET', 'HEAD'].includes(method);

  /* ===================== ADMIN ===================== */
  if (isAdmin) {
    const h = request.headers.get('cookie') || '';
    let token = '';
    for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === 'hc_sid') token = part.slice(i + 1).trim(); }
    const enc = new TextEncoder();
    const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const th = token ? await hex(await crypto.subtle.digest('SHA-256', enc.encode(token))) : '';
    const arow = th ? await env.DB.prepare('SELECT s.expires_at, a.id, a.name, a.email, a.role FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?').bind(th).first() : null;
    if (!arow || arow.expires_at < now()) return json({ error: 'unauthorized' }, 401);
    const admin = { id: arow.id, name: arow.name, email: arow.email, role: arow.role || 'owner' };
    if (write && !originOkPanel(request)) return json({ error: 'forbidden' }, 403);
    const ok = (d, s) => json(d, s || 200);

    if (method === 'GET' && path === '/api/admin/smart/orders') {
      const st = url.searchParams.get('status') || '';
      const q = str(url.searchParams.get('q') || '', 60);
      const where = []; const binds = [];
      if (st && ALL_STATUSES.includes(st)) { where.push('o.status = ?'); binds.push(st); }
      if (q) { where.push('(o.customer_name LIKE ? OR o.customer_phone LIKE ? OR o.id LIKE ? OR o.list_text LIKE ?)'); const like = '%' + q + '%'; binds.push(like, like, like, like); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const sql = 'SELECT o.*, (SELECT COUNT(*) FROM shopping_quotes q WHERE q.order_id = o.id) AS quote_count FROM smart_shopper_orders o' + w + ' ORDER BY o.created_at DESC LIMIT 300';
      const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
      const counts = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM smart_shopper_orders GROUP BY status').all();
      return ok({ orders: rows.results || [], counts: counts.results || [] });
    }
    if (method === 'GET' && path === '/api/admin/smart/settings') return ok({ settings: await smartSettings(env) });
    if (method === 'PUT' && path === '/api/admin/smart/settings') {
      const parsed = await readBody(request); if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const cur = await smartSettings(env);
      if (p.offer_timeout_sec !== undefined) {
        const v = intIn(p.offer_timeout_sec, 15, 900);
        if (v === null) return ok({ error: 'bad_offer_timeout' }, 400);
        cur.offer_timeout_sec = v;
      }
      await env.DB.prepare("INSERT INTO app_settings (key,value,updated_at) VALUES ('smart_ops',?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify(cur), now()).run();
      await audit(env, 'settings', 'admin', admin.email, 'settings_updated', null, null, cur);
      return ok({ ok: true, settings: cur });
    }
    if (method === 'GET' && path === '/api/admin/smart/dispatch/queue') {
      const rows = await env.DB.prepare("SELECT o.id,o.status,o.store_name,o.city,o.handover_mode,o.payment_method,o.assigned_driver_id,o.created_at,o.updated_at FROM smart_shopper_orders o WHERE o.status IN ('RIDER_ASSIGNING','RIDER_OFFERED','RIDER_REJECTED') ORDER BY o.updated_at ASC LIMIT 100").all();
      const offers = await env.DB.prepare("SELECT ro.*, u.name AS driver_name FROM rider_offers ro LEFT JOIN users u ON u.id = ro.driver_user_id WHERE ro.order_id IN (SELECT id FROM smart_shopper_orders WHERE status IN ('RIDER_ASSIGNING','RIDER_OFFERED','RIDER_REJECTED')) ORDER BY ro.seq DESC").all();
      return ok({ queue: rows.results || [], offers: offers.results || [], server_time: now() });
    }
    if (method === 'POST' && path === '/api/admin/smart/dispatch/tick') {
      const out = await sweepDispatch(env);
      return ok({ ok: true, advanced: out, server_time: now() });
    }
    if (method === 'GET' && path === '/api/admin/smart/custody') {
      const drows = await env.DB.prepare("SELECT u.id, u.name, u.phone FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active' ORDER BY u.name").all();
      const drivers = [];
      for (const d of (drows.results || [])) {
        const bal = await custodyBalance(env, d.id);
        drivers.push({ driver_id: d.id, name: d.name, phone: d.phone, available: bal.available, held: bal.held });
      }
      const ledger = await env.DB.prepare('SELECT * FROM rider_custody_ledger ORDER BY created_at DESC, rowid DESC LIMIT 200').all();
      return ok({ drivers, ledger: ledger.results || [] });
    }
    if (method === 'POST' && path === '/api/admin/smart/custody/topup') {
      const parsed = await readBody(request); if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const did = str(p.driver_id, 80);
      const amount = intIn(p.amount, 1, 100000000);
      if (!did || amount === null) return ok({ error: 'bad_request' }, 400);
      const d = await env.DB.prepare("SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.id = ? AND r.role_code = 'DRIVER' AND r.status = 'active'").bind(did).first();
      if (!d) return ok({ error: 'driver_not_found' }, 404);
      const ref = str(p.ref, 80) || uid('ct_');
      const r = await custodyEntry(env, did, 'topup', amount, amount, 0, 'topup:' + ref, null, str(p.note, 200) || 'Admin top-up', admin.email);
      await audit(env, 'custody', 'admin', admin.email, 'custody_topup', null, null, { driver_id: did, amount, ref });
      return ok({ ok: true, already: !!r.existing, balance: await custodyBalance(env, did) });
    }

    // ---- price engine admin endpoints ----
    if (method === 'GET' && path === '/api/admin/smart/price-memory') {
      const pm = url.searchParams.get('product_key') || '';
      const city = url.searchParams.get('city') || '';
      const verified = url.searchParams.get('verified');
      const q = url.searchParams.get('q') || '';
      const rows = await PE.listPriceMemory(env, { product_key: pm, city, verified: verified === null ? null : verified === '1', q });
      return ok({ items: rows });
    }
    if (method === 'POST' && path === '/api/admin/smart/price-memory') {
      const parsed = await readBody(request); if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const price = intIn(p.price, 1, 100000000);
      if (price === null) return ok({ error: 'bad_price' }, 400);
      const r = await PE.addPriceMemory(env, Object.assign({}, p, { price, created_by: admin.email }));
      await audit(env, 'price_memory', 'admin', admin.email, 'price_memory_added', null, null, { id: r.id });
      return ok({ ok: true, id: r.id, product_key: r.product_key });
    }
    const pmDel = path.match(/^\/api\/admin\/smart\/price-memory\/([^/]+)$/);
    if (pmDel && method === 'DELETE') {
      await PE.deletePriceMemory(env, decodeURIComponent(pmDel[1]));
      return ok({ ok: true });
    }
    const pmVer = path.match(/^\/api\/admin\/smart\/price-memory\/([^/]+)\/verify$/);
    if (pmVer && method === 'POST') {
      const r = await PE.verifyPriceMemory(env, decodeURIComponent(pmVer[1]), admin.email);
      if (r && r.error) return ok({ error: r.error }, 404);
      return ok({ ok: true });
    }
    if (method === 'GET' && path === '/api/admin/smart/price-settings') {
      return ok({ settings: await PE.priceSettings(env) });
    }
    if (method === 'PUT' && path === '/api/admin/smart/price-settings') {
      const parsed = await readBody(request); if (parsed.error) return ok({ error: parsed.error }, 400);
      const s = await PE.updatePriceSettings(env, parsed.body || {});
      return ok({ ok: true, settings: s });
    }
    const estTrig = path.match(/^\/api\/admin\/smart\/orders\/([^/]+)\/estimate-prices$/);
    if (estTrig && method === 'POST') {
      const id = decodeURIComponent(estTrig[1]);
      const o = await getOrder(env, id);
      if (!o) return ok({ error: 'not_found' }, 404);
      const res = await PE.estimateOrderPrices(env, id);
      return ok({ ok: true, estimate: res });
    }

    const sm = path.match(/^\/api\/admin\/smart\/orders\/([^/]+)$/);
    if (sm && method === 'GET') {
      const id = decodeURIComponent(sm[1]);
      const o = await getOrder(env, id);
      if (!o) return ok({ error: 'not_found' }, 404);
      const [items, quotes, receipts, messages, payments, offers, events, prints] = await Promise.all([
        env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all(),
        env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? ORDER BY created_at DESC').bind(id).all(),
        env.DB.prepare('SELECT * FROM shopping_receipts WHERE order_id = ? ORDER BY created_at DESC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_order_messages WHERE order_id = ? ORDER BY created_at ASC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_payment_allocations WHERE order_id = ?').bind(id).all(),
        env.DB.prepare('SELECT * FROM rider_offers WHERE order_id = ? ORDER BY seq ASC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_order_events WHERE order_id = ? ORDER BY created_at ASC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_print_logs WHERE order_id = ? ORDER BY printed_at DESC').bind(id).all(),
      ]);
      const ledger = await env.DB.prepare('SELECT * FROM rider_custody_ledger WHERE order_id = ? ORDER BY created_at ASC').bind(id).all();
      return ok({ order: o, items: items.results || [], quotes: quotes.results || [], receipts: receipts.results || [], messages: messages.results || [], payments: payments.results || [], offers: offers.results || [], events: events.results || [], prints: prints.results || [], custody: ledger.results || [] });
    }
    if (sm && method === 'POST') { /* handled below with action */ }
    const smAct = path.match(/^\/api\/admin\/smart\/orders\/([^/]+)\/(verify-payment|payment-fail|refund|assign|status|quote|quote-review|receipt|dispute|dispatch-now)$/);
    if (smAct && method === 'POST') {
      const id = decodeURIComponent(smAct[1]); const act = smAct[2];
      const parsed = await readBody(request); if (parsed.error) return ok({ error: parsed.error }, 400);
      const p = parsed.body || {};
      const o = await getOrder(env, id);
      if (!o) return ok({ error: 'not_found' }, 404);
      const ts = now();
      if (act === 'verify-payment') {
        const okS = await setStatus(env, id, ['PAYMENT_PENDING'], 'PAYMENT_CONFIRMED', 'admin', admin.email, 'payment_verified', ["payment_status = 'paid'"], []);
        if (!okS) return ok({ error: 'invalid_transition' }, 409);
        await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'confirmed' WHERE order_id = ? AND status = 'pending'").bind(id).run();
        const after = await advanceAfterPayment(env, id);
        await notify(env, o.customer_user_id, 'payment_confirmed', 'تم تأكيد الدفع', 'Payment confirmed', 'تم تأكيد دفع طلبك #' + id + '.', 'Payment for your order #' + id + ' was confirmed.', id, 'smart_paid:' + id);
        return ok({ ok: true, status: after ? after.status : 'PAYMENT_CONFIRMED' });
      }
      if (act === 'payment-fail') {
        const okS = await setStatus(env, id, ['PAYMENT_PENDING'], 'PAYMENT_FAILED', 'admin', admin.email, 'payment_failed', ["payment_status = 'failed'"], []);
        if (!okS) return ok({ error: 'invalid_transition' }, 409);
        await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'failed' WHERE order_id = ? AND status = 'pending'").bind(id).run();
        await notify(env, o.customer_user_id, 'payment_failed', 'فشل الدفع', 'Payment failed', 'تعذّر تأكيد دفع طلبك #' + id + '. يمكنك إعادة المحاولة.', 'Payment for your order #' + id + ' could not be confirmed. You can retry.', id, 'smart_payfail:' + id + ':' + ts);
        return ok({ ok: true, status: 'PAYMENT_FAILED' });
      }
      if (act === 'refund') {
        if (!['REFUND_PENDING', 'CANCELLED', 'PAYMENT_FAILED', 'PAYMENT_PENDING', 'REJECTED'].includes(o.status) && o.payment_status !== 'paid' && o.payment_status !== 'refund_pending') return ok({ error: 'invalid_transition' }, 409);
        const q = await latestFinalQuote(env, id);
        const amount = Number(o.total || (q && q.total) || 0);
        if (amount > 0 && o.payment_status === 'paid') {
          const ex = await env.DB.prepare("SELECT id,status FROM customer_wallet_transactions WHERE ref = ?").bind('SREF:' + id).first();
          if (ex) { if (ex.status !== 'completed') await env.DB.prepare("UPDATE customer_wallet_transactions SET status = 'completed', updated_at = ? WHERE id = ?").bind(ts, ex.id).run(); }
          else await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
            .bind(uid('wt'), o.customer_user_id, 'SREF:' + id, 'smart_refund', 'credit', amount, 'completed', 'wal', id, 'Smart order refund ' + id, ts, ts).run();
        }
        await DB_SMART_PAY_REFUND(env, id);
        await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'REFUNDED', payment_status = 'refunded', refund_status = 'completed', updated_at = ? WHERE id = ?").bind(ts, id).run();
        await audit(env, id, 'admin', admin.email, 'refunded', o.status, 'REFUNDED', { amount });
        await notify(env, o.customer_user_id, 'payment_refunded', 'تم استرداد المبلغ', 'Refund completed', 'أُعيد مبلغ الطلب #' + id + ' إلى محفظتك.', 'The amount of order #' + id + ' was returned to your wallet.', id, 'smart_refund:' + id);
        return ok({ ok: true, status: 'REFUNDED' });
      }
      if (act === 'assign') {
        const did = str(p.driver_id, 80);
        if (!did) return ok({ error: 'driver_required' }, 400);
        const d = await env.DB.prepare("SELECT u.id, u.name, u.phone FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.id = ? AND r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active'").bind(did).first();
        if (!d) return ok({ error: 'driver_not_found' }, 404);
        if (!['RIDER_ASSIGNING', 'RIDER_REJECTED', 'RIDER_OFFERED'].includes(o.status)) return ok({ error: 'invalid_transition' }, 409);
        if (await hasActiveMission(env, did)) return ok({ error: 'driver_busy' }, 409);
        let required = 0;
        if (o.payment_method === 'cash' && o.payment_status !== 'paid') {
          const q = await latestFinalQuote(env, id);
          required = Number((q && q.subtotal) || 0);
          const bal = await custodyBalance(env, did);
          if (bal.available < required) return ok({ error: 'insufficient_custody' }, 409);
        }
        await env.DB.prepare("UPDATE rider_offers SET status = 'cancelled', responded_at = ? WHERE order_id = ? AND status = 'offered'").bind(ts, id).run();
        const okS = await setStatus(env, id, ['RIDER_ASSIGNING', 'RIDER_REJECTED', 'RIDER_OFFERED'], 'RIDER_ASSIGNED', 'admin', admin.email, 'rider_assigned', ['assigned_driver_id = ?', 'assigned_driver_name = ?', 'assigned_at = ?'], [did, d.name || d.phone || '', ts]);
        if (!okS) return ok({ error: 'invalid_transition' }, 409);
        if (required > 0) await custodyEntry(env, did, 'reserve', required, -required, required, 'smart:reserve:' + id, id, 'Cash purchase reserve', 'admin');
        await notify(env, o.customer_user_id, 'rider_assigned', 'تم تعيين مندوب', 'Courier assigned', 'تم تعيين ' + (d.name || '') + ' لطلبك #' + id + '.', (d.name || 'A courier') + ' was assigned to your order #' + id + '.', id, 'smart_rider:' + id);
        return ok({ ok: true, status: 'RIDER_ASSIGNED', driver: { id: did, name: d.name } });
      }
      if (act === 'status') {
        const st = str(p.status, 30);
        if (!ALL_STATUSES.includes(st)) return ok({ error: 'bad_status' }, 400);
        const sets = ["note = COALESCE(?, note)"]; const binds = [p.note !== undefined ? str(p.note, 500) : null];
        await env.DB.prepare('UPDATE smart_shopper_orders SET status = ?, ' + sets.join(', ') + ', updated_at = ? WHERE id = ?').bind(st, ...binds, ts, id).run();
        await audit(env, id, 'admin', admin.email, 'status_override', o.status, st, { note: binds[0] });
        return ok({ ok: true, status: st });
      }
      if (act === 'quote') {
        const subtotal = intIn(p.subtotal, 0, 100000000) || 0;
        const delivery_fee = intIn(p.delivery_fee, 0, 100000000) || 0;
        const service_fee = intIn(p.service_fee, 0, 100000000) || 0;
        const total = intIn(p.total, 0, 100000000);
        const finalTotal = total == null ? (subtotal + delivery_fee + service_fee) : total;
        const newVersion = (o.quote_version || 0) + 1;
        const qid = uid('sq_');
        await env.DB.prepare("INSERT INTO shopping_quotes (id,order_id,driver_user_id,items,subtotal,delivery_fee,service_fee,total,note,status,created_at,expires_at,version,kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .bind(qid, id, o.assigned_driver_id || null, JSON.stringify(Array.isArray(p.items) ? p.items : []), subtotal, delivery_fee, service_fee, finalTotal, str(p.note, 500), 'pending', ts, ts + 24 * 60 * 60 * 1000, newVersion, 'final').run();
        await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'FINAL_QUOTE_PENDING', quote_id = ?, quote_version = ?, delivery_fee = ?, service_fee = ?, total = ?, updated_at = ? WHERE id = ?").bind(qid, newVersion, delivery_fee, service_fee, finalTotal, ts, id).run();
        await audit(env, id, 'admin', admin.email, 'final_quote', o.status, 'FINAL_QUOTE_PENDING', { quote_id: qid, total: finalTotal, version: newVersion });
        await notify(env, o.customer_user_id, 'smart_quote_ready', 'عرض السعر النهائي جاهز', 'Final quote ready', 'راجع عرض السعر النهائي لطلب #' + id + ' واعتمده.', 'Review and approve the final quote for order #' + id + '.', id, 'smart_fq:' + qid);
        return ok({ ok: true, quote_id: qid, total: finalTotal, version: newVersion });
      }
      if (act === 'quote-review') {
        const qid = str(p.quote_id, 80); const decision = str(p.action, 20);
        const q = await env.DB.prepare('SELECT * FROM shopping_quotes WHERE id = ? AND order_id = ?').bind(qid, id).first();
        if (!q) return ok({ error: 'not_found' }, 404);
        if (decision === 'approve') {
          await env.DB.prepare("UPDATE shopping_quotes SET status = 'approved', approved_at = ? WHERE id = ?").bind(ts, qid).run();
          await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'FINAL_QUOTE_APPROVED', quote_id = ?, quote_version = ?, total = ?, updated_at = ? WHERE id = ?").bind(qid, q.version || 1, q.total || 0, ts, id).run();
          await audit(env, id, 'admin', admin.email, 'final_quote_approved', o.status, 'FINAL_QUOTE_APPROVED', { quote_id: qid });
        } else {
          await env.DB.prepare("UPDATE shopping_quotes SET status = 'rejected', rejected_at = ? WHERE id = ?").bind(ts, qid).run();
          await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'CASHIER_REVIEW', updated_at = ? WHERE id = ?").bind(ts, id).run();
          await audit(env, id, 'admin', admin.email, 'final_quote_rejected', o.status, 'CASHIER_REVIEW', { quote_id: qid });
        }
        return ok({ ok: true });
      }
      if (act === 'receipt') {
        const q = await latestFinalQuote(env, id);
        const finalTotal = intIn(p.final_total, 0, 100000000) || 0;
        const rid = uid('sr_');
        await env.DB.prepare('INSERT INTO shopping_receipts (id,order_id,quote_id,final_total,receipt_url,note,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(rid, id, q ? q.id : null, finalTotal, str(p.receipt_url, 500), str(p.note, 500), ts, admin.email).run();
        await audit(env, id, 'admin', admin.email, 'receipt_recorded', o.status, null, { receipt_id: rid, final_total: finalTotal });
        return ok({ ok: true, id: rid });
      }
      if (act === 'dispute') {
        await env.DB.prepare('UPDATE smart_shopper_orders SET dispute_note = ?, updated_at = ? WHERE id = ?').bind(str(p.note, 500), ts, id).run();
        await audit(env, id, 'admin', admin.email, 'dispute', o.status, o.status, { note: str(p.note, 500) });
        return ok({ ok: true });
      }
      if (act === 'dispatch-now') {
        if (!['RIDER_ASSIGNING', 'RIDER_REJECTED', 'RIDER_OFFERED'].includes(o.status)) return ok({ error: 'invalid_transition' }, 409);
        const r = await dispatchNext(env, id);
        return ok(Object.assign({ ok: !!(r && r.ok) }, r || {}));
      }
      return ok({ error: 'bad_action' }, 400);
    }
    return ok({ error: 'not_found' }, 404);
  }

  /* ===================== MERCHANT ===================== */
  if (isMerchant) {
    if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const U = session.userId;
    const ok = (d, s) => corsJson(request, d, s || 200);
    const bad = (e, s) => corsJson(request, { error: e }, s || 400);

    if (method === 'GET' && path === '/api/merchant/smart-orders') {
      const bizFilter = str(url.searchParams.get('business_id') || '', 80);
      const statusF = url.searchParams.get('status') || '';
      const owned = await env.DB.prepare('SELECT id FROM businesses WHERE owner_user_id = ?').bind(U).all();
      const member = await env.DB.prepare("SELECT business_id, store_id FROM business_members WHERE user_id = ? AND status = 'active'").bind(U).all();
      const ids = new Set();
      for (const r of (owned.results || [])) ids.add(r.id);
      for (const r of (member.results || [])) { if (r.business_id) ids.add(r.business_id); if (r.store_id) ids.add(r.store_id); }
      if (bizFilter) ids.clear(), ids.add(bizFilter);
      const arr = [...ids];
      if (!arr.length) return ok({ orders: [] });
      const ph = arr.map(() => '?').join(',');
      let sql = 'SELECT * FROM smart_shopper_orders WHERE (store_business_id IN (' + ph + ') OR store_id IN (' + ph + '))';
      const binds = [...arr, ...arr];
      if (statusF) { sql += ' AND status = ?'; binds.push(statusF); }
      sql += ' ORDER BY created_at DESC LIMIT 200';
      const rows = await env.DB.prepare(sql).bind(...binds).all();
      return ok({ orders: rows.results || [] });
    }

    const smDetail = path.match(/^\/api\/merchant\/smart-orders\/([^/]+)$/);
    if (smDetail && method === 'GET') {
      const id = decodeURIComponent(smDetail[1]);
      const o = await getOrder(env, id);
      if (!o) return bad('not_found', 404);
      const access = await merchantAccess(env, U, o.store_business_id || o.store_id);
      if (!access) return bad('not_found', 404);
      if (o.status === 'NEW') await setStatus(env, id, ['NEW'], 'MERCHANT_REVIEW', 'merchant', U, 'merchant_opened', [], []);
      const [items, quotes, messages, payments, prints, pickup, offers] = await Promise.all([
        env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all(),
        env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? ORDER BY created_at DESC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_order_messages WHERE order_id = ? ORDER BY created_at ASC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_payment_allocations WHERE order_id = ?').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_print_logs WHERE order_id = ? ORDER BY printed_at DESC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(id).first(),
        env.DB.prepare('SELECT * FROM rider_offers WHERE order_id = ? ORDER BY seq ASC').bind(id).all(),
      ]);
      const fresh = await getOrder(env, id);
      return ok({ order: fresh, items: items.results || [], quotes: quotes.results || [], messages: messages.results || [], payments: payments.results || [], prints: prints.results || [], pickup, offers: offers.results || [], access: { is_owner: access.isOwner, business_id: access.businessId } });
    }

    const smAct = path.match(/^\/api\/merchant\/smart-orders\/([^/]+)\/(accept|reject|estimate|print|picking-start|basket-returned|review-item|quote|ready|confirm-handover|dispute|message)$/);
    if (smAct && method === 'POST') {
      const id = decodeURIComponent(smAct[1]); const act = smAct[2];
      const o = await getOrder(env, id);
      if (!o) return bad('not_found', 404);
      const access = await merchantAccess(env, U, o.store_business_id || o.store_id);
      if (!access) return bad('not_found', 404);
      const permMap = { accept: 'orders.accept', reject: 'orders.reject', estimate: 'orders.accept', print: 'orders.read', 'picking-start': 'orders.prepare', 'basket-returned': 'orders.prepare', 'review-item': 'orders.prepare', quote: 'orders.prepare', ready: 'orders.out', 'confirm-handover': 'orders.out', dispute: 'orders.read', message: 'orders.read' };
      if (!hasPerm(access, permMap[act] || 'orders.read')) return bad('forbidden', 403);
      const parsed = await readBody(request);
      if (parsed && parsed.error) return bad(parsed.error, 400);
      const p = (parsed && parsed.body) || {};
      const ts = now();

      if (act === 'accept') {
        const prep = intIn(p.prep_time_min, 1, 600) || 0;
        const okS = await setStatus(env, id, ['NEW', 'MERCHANT_REVIEW'], 'ACCEPTED', 'merchant', U, 'accepted', ['accepted_at = ?', 'prep_time_min = ?'], [ts, prep]);
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_accepted', 'تم قبول طلبك', 'Order accepted', 'قبل المتجر طلبك #' + id + ' وبدأ تجهيزه.', 'The store accepted your order #' + id + ' and started preparing it.', id, 'smart_accepted:' + id);
        return ok({ ok: true, status: 'ACCEPTED' });
      }
      if (act === 'reject') {
        const reason = str(p.reason, 300);
        if (reason.length < 2) return bad('reason_required', 400);
        const okS = await setStatus(env, id, ['NEW', 'MERCHANT_REVIEW', 'ESTIMATED_QUOTE_PENDING', 'ACCEPTED', 'PREPARING'], 'REJECTED', 'merchant', U, 'rejected', ['cancelled_reason = ?'], [reason]);
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_rejected', 'تم رفض طلبك', 'Order rejected', 'رفض المتجر طلبك #' + id + '. السبب: ' + reason, 'The store rejected your order #' + id + '. Reason: ' + reason, id, 'smart_rejected:' + id);
        return ok({ ok: true, status: 'REJECTED' });
      }
      if (act === 'estimate') {
        const total = intIn(p.total, 1, 100000000);
        if (total === null) return bad('bad_total', 400);
        const newVersion = (o.quote_version || 0) + 1;
        const qid = uid('sq_');
        await env.DB.prepare("INSERT INTO shopping_quotes (id,order_id,driver_user_id,items,subtotal,delivery_fee,service_fee,total,note,status,created_at,expires_at,version,kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .bind(qid, id, null, '[]', 0, 0, 0, total, str(p.note, 500), 'pending', ts, ts + 24 * 60 * 60 * 1000, newVersion, 'estimated').run();
        const okS = await setStatus(env, id, ['NEW', 'MERCHANT_REVIEW'], 'ESTIMATED_QUOTE_PENDING', 'merchant', U, 'estimate_sent', ['estimate_total = ?', 'estimate_quote_id = ?', 'quote_id = ?', 'quote_version = ?'], [total, qid, qid, newVersion]);
        if (!okS) { await env.DB.prepare("UPDATE shopping_quotes SET status = 'cancelled' WHERE id = ?").bind(qid).run(); return bad('invalid_transition', 409); }
        await notify(env, o.customer_user_id, 'smart_estimate', 'سعر تقديري للطلب', 'Estimated total', 'أرسل المتجر سعراً تقديرياً ' + total + ' لطلب #' + id + '. اعتمده لبدء التجهيز.', 'The store sent an estimated total of ' + total + ' for order #' + id + '. Approve it to start preparing.', id, 'smart_est:' + qid);
        return ok({ ok: true, quote_id: qid, status: 'ESTIMATED_QUOTE_PENDING', version: newVersion });
      }
      if (act === 'print') {
        if (o.flow === 'pharmacy') return bad('print_not_supported', 400);
        if (!['ACCEPTED', 'PREPARING', 'CASHIER_REVIEW'].includes(o.status)) return bad('invalid_transition', 409);
        const format = str(p.format, 20) || '80mm';
        const printVersion = (o.print_count || 0) + 1;
        await env.DB.prepare('INSERT INTO smart_shopper_print_logs (id,order_id,printed_by,printed_at,version,format) VALUES (?,?,?,?,?,?)')
          .bind(uid('spl'), id, U, ts, printVersion, format).run();
        await env.DB.prepare('UPDATE smart_shopper_orders SET print_count = print_count + 1, last_printed_at = ?, printed_by = ?, updated_at = ? WHERE id = ?').bind(ts, U, ts, id).run();
        await audit(env, id, 'merchant', U, 'printed', o.status, o.status, { format, print_version: printVersion });
        return ok({ ok: true, print_version: printVersion, print_count: printVersion });
      }
      if (act === 'picking-start') {
        if (o.flow === 'pharmacy') return bad('not_supported_for_pharmacy', 409);
        const okS = await setStatus(env, id, ['ACCEPTED'], 'PREPARING', 'merchant', U, 'picking_started', ["picking_status = 'in_progress'"], []);
        if (!okS) return bad('invalid_transition', 409);
        return ok({ ok: true, status: 'PREPARING' });
      }
      if (act === 'basket-returned') {
        if (o.flow === 'pharmacy') return bad('not_supported_for_pharmacy', 409);
        const okS = await setStatus(env, id, ['PREPARING'], 'CASHIER_REVIEW', 'merchant', U, 'basket_returned', ["picking_status = 'returned'"], []);
        if (!okS) return bad('invalid_transition', 409);
        return ok({ ok: true, status: 'CASHIER_REVIEW' });
      }
      if (act === 'review-item') {
        if (!['PREPARING', 'CASHIER_REVIEW'].includes(o.status) && !(o.flow === 'pharmacy' && o.status === 'ACCEPTED')) return bad('invalid_transition', 409);
        const itemId = str(p.item_id, 80);
        if (!itemId) return bad('bad_item', 400);
        const item = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE id = ? AND order_id = ?').bind(itemId, id).first();
        if (!item) return bad('not_found', 404);
        const status = ['found', 'not_found', 'substitute', 'different_qty', 'review'].includes(p.status) ? p.status : item.status;
        const actualQty = (p.actual_qty !== undefined && p.actual_qty !== null && Number.isFinite(Number(p.actual_qty))) ? Math.max(0, Number(p.actual_qty)) : (item.actual_qty != null ? item.actual_qty : item.qty);
        const actualPrice = (p.actual_price !== undefined && p.actual_price !== null && Number.isFinite(Number(p.actual_price))) ? Math.max(0, Math.round(Number(p.actual_price))) : item.actual_price;
        const lineTotal = status === 'not_found' ? 0 : (actualPrice != null ? Math.round(Number(actualQty || 0) * Number(actualPrice)) : item.line_total);
        const subName = str(p.substitute_name, 200) || item.substitute_name;
        const subQty = (p.substitute_qty !== undefined && Number.isFinite(Number(p.substitute_qty))) ? Number(p.substitute_qty) : item.substitute_qty;
        const subPrice = (p.substitute_price !== undefined && Number.isFinite(Number(p.substitute_price))) ? Math.round(Number(p.substitute_price)) : item.substitute_price;
        await env.DB.prepare('UPDATE smart_shopper_items SET status = ?, found_qty = ?, actual_qty = ?, actual_price = ?, line_total = ?, substitute_name = ?, substitute_qty = ?, substitute_price = ?, updated_at = ? WHERE id = ?')
          .bind(status, actualQty, actualQty, actualPrice, lineTotal, subName, subQty, subPrice, ts, itemId).run();
        if (subName && status === 'substitute') {
          await env.DB.prepare('INSERT INTO smart_shopper_substitutions (id,order_id,item_id,original_name,substitute_name,original_price,substitute_price,reason,approved,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
            .bind(uid('subs'), id, itemId, item.name, subName, item.actual_price, subPrice, str(p.reason, 200), 0, ts).run();
        }
        if (o.status === 'PREPARING') await setStatus(env, id, ['PREPARING'], 'CASHIER_REVIEW', 'merchant', U, 'cashier_review_started', ["picking_status = 'returned'"], []);
        const fresh = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE id = ?').bind(itemId).first();
        return ok({ ok: true, item: fresh });
      }
      if (act === 'quote') {
        const allowed = o.flow === 'pharmacy' ? ['ACCEPTED', 'CASHIER_REVIEW', 'PREPARING'] : ['PREPARING', 'CASHIER_REVIEW'];
        if (!allowed.includes(o.status)) return bad('invalid_transition', 409);
        const itemsIn = Array.isArray(p.items) ? p.items : [];
        for (const it of itemsIn) {
          if (!it || !it.id) continue;
          const price = (it.actual_price !== undefined && Number.isFinite(Number(it.actual_price))) ? Math.max(0, Math.round(Number(it.actual_price))) : null;
          const qty = (it.actual_qty !== undefined && Number.isFinite(Number(it.actual_qty))) ? Math.max(0, Number(it.actual_qty)) : null;
          const st = ['found', 'not_found', 'substitute', 'different_qty', 'review'].includes(it.status) ? it.status : null;
          const row = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE id = ? AND order_id = ?').bind(it.id, id).first();
          if (!row) continue;
          const nqty = qty != null ? qty : (row.actual_qty != null ? row.actual_qty : row.qty);
          const nprice = price != null ? price : row.actual_price;
          const nst = st || row.status;
          const lt = nst === 'not_found' ? 0 : (nprice != null ? Math.round(Number(nqty || 0) * Number(nprice)) : row.line_total);
          await env.DB.prepare('UPDATE smart_shopper_items SET actual_price = ?, actual_qty = ?, status = ?, line_total = ?, updated_at = ? WHERE id = ? AND order_id = ?').bind(nprice, nqty, nst, lt, ts, it.id, id).run();
        }
        const allItems = (await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all()).results || [];
        if (!allItems.length) return bad('items_required', 400);
        let subtotal = 0;
        for (const it of allItems) subtotal += (it.status === 'not_found') ? 0 : (Number(it.line_total) || 0);
        const deliveryFee = intIn(p.delivery_fee, 0, 100000000);
        const serviceFee = intIn(p.service_fee, 0, 100000000);
        const discount = intIn(p.discount, 0, 100000000);
        const df = deliveryFee != null ? deliveryFee : (o.delivery_fee || 0);
        const sf = serviceFee != null ? serviceFee : (o.service_fee || 0);
        const disc = discount || 0;
        const finalTotalOverride = (p.final_total !== undefined && p.final_total !== null && Number.isFinite(Number(p.final_total))) ? Math.max(0, Math.round(Number(p.final_total))) : null;
        if (finalTotalOverride === null && (p.final_total !== undefined && p.final_total !== null)) return bad('bad_total', 400);
        const total = finalTotalOverride != null ? finalTotalOverride : Math.max(0, subtotal + df + sf - disc);
        const newVersion = (o.quote_version || 0) + 1;
        const qid = uid('sq');
        const itemsPayload = allItems.map((it) => ({
          id: it.id, name: it.name, qty: it.qty, unit: it.unit, notes: it.notes,
          actual_qty: it.actual_qty, actual_price: it.actual_price, line_total: it.status === 'not_found' ? 0 : it.line_total,
          status: it.status, substitute_name: it.substitute_name, substitute_price: it.substitute_price,
        }));
        await env.DB.prepare("INSERT INTO shopping_quotes (id,order_id,driver_user_id,items,subtotal,delivery_fee,service_fee,total,note,status,created_at,expires_at,version,kind,discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .bind(qid, id, null, JSON.stringify(itemsPayload), subtotal, df, sf, total, str(p.note, 500), 'pending', ts, ts + 24 * 60 * 60 * 1000, newVersion, 'final', disc).run();
        const okS = await setStatus(env, id, allowed, 'FINAL_QUOTE_PENDING', 'merchant', U, 'final_quote_sent', ['quote_id = ?', 'quote_version = ?', 'delivery_fee = ?', 'service_fee = ?', 'total = ?', 'final_store_total = ?'], [qid, newVersion, df, sf, total, total], { quote_id: qid, total, subtotal, version: newVersion });
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_quote_ready', 'عرض السعر النهائي جاهز', 'Final quote ready', 'أرسل المتجر عرض السعر النهائي لطلب #' + id + '. راجعه واعتمده.', 'The store sent the final quote for order #' + id + '. Review and approve it.', id, 'smart_fq:' + qid);
        return ok({ ok: true, quote_id: qid, total, subtotal, delivery_fee: df, service_fee: sf, discount: disc, version: newVersion });
      }
      if (act === 'ready') {
        if (o.status === 'PAYMENT_CONFIRMED') {
          const after = await advanceAfterPayment(env, id);
          return ok({ ok: true, status: after ? after.status : 'PAYMENT_CONFIRMED' });
        }
        if (['READY_FOR_PICKUP', 'RIDER_ASSIGNING', 'RIDER_OFFERED', 'RIDER_ASSIGNED'].includes(o.status)) return ok({ ok: true, status: o.status, already: true });
        return bad('invalid_transition', 409);
      }
      if (act === 'confirm-handover') {
        if ((o.handover_mode || 'pickup') !== 'pickup') return bad('not_pickup', 409);
        if (o.status !== 'READY_FOR_PICKUP') return bad('invalid_transition', 409);
        const rec = await env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(id).first();
        if (!rec) return bad('not_found', 404);
        if (rec.verified_at) return bad('already_verified', 409);
        const code = str(p.code, 20);
        if (code && code.toUpperCase() !== String(rec.code).toUpperCase()) return bad('bad_code', 400);
        await env.DB.prepare('UPDATE smart_shopper_pickup_records SET verified_at = ?, verified_by = ?, delivered_at = ?, delivered_by = ? WHERE order_id = ? AND verified_at IS NULL').bind(ts, U, ts, U, id).run();
        const okS = await setStatus(env, id, ['READY_FOR_PICKUP'], 'COMPLETED', 'merchant', U, 'handover_confirmed', ["handover_status = 'completed'", 'completed_at = ?'], [ts]);
        if (!okS) return bad('invalid_transition', 409);
        if (o.payment_method === 'cash' && o.payment_status !== 'paid') {
          await env.DB.prepare("UPDATE smart_shopper_orders SET payment_status = 'paid' WHERE id = ? AND payment_status <> 'paid'").bind(id).run();
          await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'confirmed' WHERE order_id = ? AND status = 'cod'").bind(id).run();
        }
        await notify(env, o.customer_user_id, 'smart_completed', 'تم استلام طلبك', 'Order handed over', 'تم تسليم طلبك #' + id + ' من المتجر.', 'Your order #' + id + ' was handed over at the store.', id, 'smart_done:' + id);
        return ok({ ok: true, status: 'COMPLETED' });
      }
      if (act === 'message') {
        if (o.flow !== 'pharmacy') return bad('chat_not_supported', 400);
        const body = str(p.body, 2000);
        if (body.length < 1) return bad('body_required', 400);
        await env.DB.prepare('INSERT INTO smart_order_messages (id,order_id,sender_type,sender_id,body,created_at) VALUES (?,?,?,?,?,?)').bind(uid('smg'), id, 'merchant', U, body, ts).run();
        await audit(env, id, 'merchant', U, 'message_sent', o.status, o.status, {});
        await notify(env, o.customer_user_id, 'smart_message', 'رسالة من الصيدلية', 'Message from the pharmacy', 'وصلك رد من الصيدلية بخصوص طلب #' + id + '.', 'The pharmacy replied about order #' + id + '.', id, 'smart_msg:' + id + ':' + ts);
        return ok({ ok: true });
      }
      if (act === 'dispute') {
        await env.DB.prepare('UPDATE smart_shopper_orders SET dispute_note = ?, updated_at = ? WHERE id = ?').bind(str(p.note, 500), ts, id).run();
        await audit(env, id, 'merchant', U, 'dispute', o.status, o.status, { note: str(p.note, 500) });
        return ok({ ok: true });
      }
      return bad('bad_action', 400);
    }
    return bad('not_found', 404);
  }

  /* ===================== DRIVER ===================== */
  if (isDriver) {
    if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
    const U = session.userId;
    const roles = await ID.activeRoles(env, U);
    if (!Array.isArray(roles) || !roles.includes('DRIVER')) return corsJson(request, { error: 'forbidden' }, 403);
    const urow = await env.DB.prepare('SELECT name, phone FROM users WHERE id = ?').bind(U).first();
    const driverName = (urow && (urow.name || urow.phone)) || '';
    const ok = (d, s) => corsJson(request, d, s || 200);
    const bad = (e, s) => corsJson(request, { error: e }, s || 400);

    if (method === 'GET' && path === '/api/driver/custody') {
      return ok(await custodySummary(env, U));
    }

    if (method === 'GET' && path === '/api/driver/smart-orders') {
      await sweepDispatch(env);
      const ts = now();
      const busy = await hasActiveMission(env, U);
      const offers = busy ? { results: [] } : await env.DB.prepare(`SELECT o.id, o.flow, o.category, o.list_text, o.note, o.store_name, o.city, o.area, o.handover_mode,
          o.payment_method, o.payment_status, o.handover_mode, o.delivery_fee, o.service_fee, ro.id AS offer_id, ro.seq, ro.expires_at, ro.offered_at, ro.distance_m,
          (SELECT total FROM shopping_quotes q WHERE q.order_id = o.id AND q.kind = 'final' AND q.status = 'approved' ORDER BY q.created_at DESC LIMIT 1) AS quote_total,
          (SELECT subtotal FROM shopping_quotes q WHERE q.order_id = o.id AND q.kind = 'final' AND q.status = 'approved' ORDER BY q.created_at DESC LIMIT 1) AS quote_subtotal,
          (SELECT code FROM smart_shopper_pickup_records p WHERE p.order_id = o.id) AS pickup_code
        FROM rider_offers ro JOIN smart_shopper_orders o ON o.id = ro.order_id
        WHERE ro.driver_user_id = ? AND ro.status = 'offered' AND ro.expires_at > ? AND o.status = 'RIDER_OFFERED' AND o.assigned_driver_id IS NULL
        ORDER BY ro.offered_at DESC`).bind(U, ts).all();
      const mine = await env.DB.prepare(`SELECT o.*, b.lat AS store_lat, b.lng AS store_lng,
          (SELECT total FROM shopping_quotes q WHERE q.order_id = o.id AND q.kind = 'final' AND q.status = 'approved' ORDER BY q.created_at DESC LIMIT 1) AS quote_total,
          (SELECT code FROM smart_shopper_pickup_records p WHERE p.order_id = o.id) AS pickup_code
        FROM smart_shopper_orders o LEFT JOIN businesses b ON b.id = COALESCE(o.store_business_id, o.store_id)
        WHERE o.assigned_driver_id = ? AND o.status IN ('RIDER_ASSIGNED','RIDER_ARRIVED_AT_STORE','PICKED_UP','ON_THE_WAY','ARRIVED_AT_CUSTOMER','DELIVERED')
        ORDER BY o.updated_at DESC LIMIT 50`).bind(U).all();
      const custody = await custodyBalance(env, U);
      return ok({
        available: [], offers: offers.results || [], mine: mine.results || [],
        busy, claim_ttl_sec: (await smartSettings(env)).offer_timeout_sec,
        custody, server_time: ts,
      });
    }

    const offAct = path.match(/^\/api\/driver\/smart-orders\/([^/]+)\/offer\/(accept|reject)$/);
    if (offAct && method === 'POST') {
      const id = decodeURIComponent(offAct[1]); const act = offAct[2];
      const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
      const p = parsed.body || {};
      const ts = now();
      const offer = await env.DB.prepare('SELECT * FROM rider_offers WHERE order_id = ? AND driver_user_id = ? ORDER BY seq DESC LIMIT 1').bind(id, U).first();
      if (!offer || offer.status !== 'offered') return bad('no_offer', 409);
      if (offer.expires_at <= ts) {
        await env.DB.prepare("UPDATE rider_offers SET status = 'expired', responded_at = ? WHERE id = ? AND status = 'offered'").bind(ts, offer.id).run();
        await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_REJECTED', updated_at = ? WHERE id = ? AND status = 'RIDER_OFFERED'").bind(ts, id).run();
        await audit(env, id, 'system', 'dispatch', 'offer_expired', null, null, { offer_id: offer.id, driver_id: U });
        await dispatchNext(env, id);
        return bad('offer_expired', 409);
      }
      if (act === 'reject') {
        const up = await env.DB.prepare("UPDATE rider_offers SET status = 'rejected', responded_at = ?, reason = ? WHERE id = ? AND status = 'offered'").bind(ts, str(p.reason, 200) || 'rejected', offer.id).run();
        if (changesOf(up) < 1) return bad('no_offer', 409);
        await audit(env, id, 'driver', U, 'offer_rejected', null, null, { offer_id: offer.id, reason: str(p.reason, 200) });
        await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_REJECTED', updated_at = ? WHERE id = ? AND status = 'RIDER_OFFERED'").bind(ts, id).run();
        const next = await dispatchNext(env, id);
        return ok({ ok: true, status: next && next.ok ? 'RIDER_OFFERED' : 'RIDER_ASSIGNING' });
      }
      const o = await getOrder(env, id);
      if (!o || o.status !== 'RIDER_OFFERED') {
        await env.DB.prepare("UPDATE rider_offers SET status = 'cancelled', responded_at = ? WHERE id = ? AND status = 'offered'").bind(ts, offer.id).run();
        return bad('not_available', 409);
      }
      if (await hasActiveMission(env, U)) {
        await env.DB.prepare("UPDATE rider_offers SET status = 'rejected', responded_at = ?, reason = 'busy' WHERE id = ? AND status = 'offered'").bind(ts, offer.id).run();
        await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_REJECTED', updated_at = ? WHERE id = ? AND status = 'RIDER_OFFERED'").bind(ts, id).run();
        await audit(env, id, 'driver', U, 'offer_rejected_busy', null, null, { offer_id: offer.id });
        await dispatchNext(env, id);
        return bad('driver_busy', 409);
      }
      let required = 0;
      if (o.payment_method === 'cash' && o.payment_status !== 'paid') {
        const q = await latestFinalQuote(env, id);
        required = Number((q && q.status === 'approved' && q.subtotal) || 0);
        if (required > 0) {
          const bal = await custodyBalance(env, U);
          if (bal.available < required) {
            await env.DB.prepare("UPDATE rider_offers SET status = 'rejected', responded_at = ?, reason = 'insufficient_custody' WHERE id = ? AND status = 'offered'").bind(ts, offer.id).run();
            await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_REJECTED', updated_at = ? WHERE id = ? AND status = 'RIDER_OFFERED'").bind(ts, id).run();
            await audit(env, id, 'driver', U, 'offer_rejected_custody', null, null, { offer_id: offer.id, required, available: bal.available });
            await dispatchNext(env, id);
            return bad('insufficient_custody', 409);
          }
        }
      }
      const up = await env.DB.prepare("UPDATE rider_offers SET status = 'accepted', responded_at = ? WHERE id = ? AND status = 'offered'").bind(ts, offer.id).run();
      if (changesOf(up) < 1) return bad('no_offer', 409);
      const okS = await setStatus(env, id, ['RIDER_OFFERED'], 'RIDER_ASSIGNED', 'driver', U, 'offer_accepted', ['assigned_driver_id = ?', 'assigned_driver_name = ?', 'assigned_at = ?'], [U, driverName, ts]);
      if (!okS) return bad('invalid_transition', 409);
      if (required > 0) await custodyEntry(env, U, 'reserve', required, -required, required, 'smart:reserve:' + id, id, 'Cash purchase reserve', 'system');
      await notify(env, o.customer_user_id, 'rider_assigned', 'تم تعيين مندوب', 'Courier assigned', 'المندوب ' + driverName + ' في طريقه لتجهيز طلبك #' + id + '.', 'Courier ' + driverName + ' is handling your order #' + id + '.', id, 'smart_rider:' + id);
      return ok({ ok: true, status: 'RIDER_ASSIGNED' });
    }

    const stepAct = path.match(/^\/api\/driver\/smart-orders\/([^/]+)\/(arrive-store|pay-store|pickup|start|arrive-customer|deliver|close)$/);
    if (stepAct && method === 'POST') {
      const id = decodeURIComponent(stepAct[1]); const act = stepAct[2];
      const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
      const p = parsed.body || {};
      const ts = now();
      const o = await getOrder(env, id);
      if (!o) return bad('not_found', 404);
      if (o.assigned_driver_id !== U) return bad('not_yours', 404);

      if (act === 'arrive-store') {
        const okS = await setStatus(env, id, ['RIDER_ASSIGNED'], 'RIDER_ARRIVED_AT_STORE', 'driver', U, 'arrived_store', ['rider_arrived_store_at = ?'], [ts], { lat: p.lat, lng: p.lng });
        if (!okS) return bad('invalid_transition', 409);
        return ok({ ok: true, status: 'RIDER_ARRIVED_AT_STORE' });
      }
      if (act === 'pay-store') {
        if (o.payment_method !== 'cash' || o.payment_status === 'paid') return bad('not_required', 400);
        if (o.status !== 'RIDER_ARRIVED_AT_STORE') return bad('invalid_transition', 409);
        const q = await latestFinalQuote(env, id);
        if (!q || q.status !== 'approved') return bad('final_quote_required', 409);
        const reserve = await env.DB.prepare("SELECT * FROM rider_custody_ledger WHERE ref = ?").bind('smart:reserve:' + id).first();
        if (!reserve) return bad('reserve_missing', 409);
        const amount = Number(q.subtotal) || 0;
        const proof = str(p.proof_note || p.proof || '', 300);
        await custodyEntry(env, U, 'merchant_payment', amount, 0, -amount, 'smart:merchant_pay:' + id, id, proof || 'Paid to store', 'driver');
        await env.DB.prepare('UPDATE smart_shopper_orders SET store_payment_proof = ?, updated_at = ? WHERE id = ?').bind(proof, ts, id).run();
        await audit(env, id, 'driver', U, 'paid_store', o.status, o.status, { amount, proof });
        return ok({ ok: true, paid: amount });
      }
      if (act === 'pickup') {
        if (o.status === 'PICKED_UP') return ok({ ok: true, status: 'PICKED_UP', already: true });
        if (o.status !== 'RIDER_ARRIVED_AT_STORE') return bad('invalid_transition', 409);
        if (o.payment_method === 'cash' && o.payment_status !== 'paid') {
          const paid = await env.DB.prepare("SELECT id FROM rider_custody_ledger WHERE ref = ?").bind('smart:merchant_pay:' + id).first();
          if (!paid) return bad('pay_store_required', 409);
        }
        const okS = await setStatus(env, id, ['RIDER_ARRIVED_AT_STORE'], 'PICKED_UP', 'driver', U, 'picked_up', ['picked_up_at = ?', 'pickup_proof = ?'], [ts, str(p.proof_note || p.proof || '', 300)]);
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_picked_up', 'المندوب استلم طلبك', 'Order picked up', 'استلم المندوب طلبك #' + id + ' من المتجر.', 'The courier picked up your order #' + id + ' from the store.', id, 'smart_pickup:' + id);
        return ok({ ok: true, status: 'PICKED_UP' });
      }
      if (act === 'start') {
        const okS = await setStatus(env, id, ['PICKED_UP'], 'ON_THE_WAY', 'driver', U, 'on_the_way', [], []);
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_on_the_way', 'المندوب في الطريق إليك', 'Courier on the way', 'طلبك #' + id + ' في الطريق إليك. تابع المندوب على الخريطة.', 'Your order #' + id + ' is on the way. Track the courier on the map.', id, 'smart_otw:' + id);
        return ok({ ok: true, status: 'ON_THE_WAY' });
      }
      if (act === 'arrive-customer') {
        const okS = await setStatus(env, id, ['ON_THE_WAY'], 'ARRIVED_AT_CUSTOMER', 'driver', U, 'arrived_customer', ['rider_arrived_customer_at = ?'], [ts], { lat: p.lat, lng: p.lng });
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_arrived', 'وصل المندوب', 'Courier arrived', 'وصل المندوب إلى عنوانك لطلب #' + id + '.', 'The courier arrived at your address for order #' + id + '.', id, 'smart_arrived:' + id);
        return ok({ ok: true, status: 'ARRIVED_AT_CUSTOMER' });
      }
      if (act === 'deliver') {
        if (o.status === 'DELIVERED') return ok({ ok: true, status: 'DELIVERED', already: true });
        if (o.status !== 'ARRIVED_AT_CUSTOMER') return bad('invalid_transition', 409);
        const q = await latestFinalQuote(env, id);
        const total = Number((q && q.total) || o.total || o.estimate_total || 0);
        const subtotal = Number((q && q.subtotal) || 0);
        const deliveryFee = Number((q && q.delivery_fee) || o.delivery_fee || 0);
        let pct = 80;
        try { const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'courier_share_pct'").first(); if (row && row.value) pct = Number(JSON.parse(row.value)) || 80; } catch (e) {}
        const courierShare = Math.round(deliveryFee * pct / 100);
        const isCash = o.payment_method === 'cash' && o.payment_status !== 'paid';
        if (isCash) {
          if (total > 0) await custodyEntry(env, U, 'collect', total, total, 0, 'smart:collect:' + id, id, 'Collected from customer', 'driver');
          const companyPart = Math.max(0, total - subtotal - courierShare);
          if (companyPart > 0) await custodyEntry(env, U, 'settlement', companyPart, -companyPart, 0, 'smart:settlement:' + id, id, 'Company settlement', 'system');
          const exAlloc = await env.DB.prepare("SELECT id FROM smart_shopper_payment_allocations WHERE order_id = ? AND method = 'cash'").bind(id).first();
          if (exAlloc) await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'confirmed', amount = ?, ref = ? WHERE id = ?").bind(total, 'COL:' + id, exAlloc.id).run();
          else await env.DB.prepare('INSERT INTO smart_shopper_payment_allocations (id,order_id,method,amount,ref,status,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(uid('SPA'), id, 'cash', total, 'COL:' + id, 'confirmed', ts, U).run();
        }
        if (courierShare > 0) await custodyEntry(env, U, 'earning', courierShare, 0, 0, 'smart:earning:' + id, id, 'Delivery fee share', 'system');
        const okS = await setStatus(env, id, ['ARRIVED_AT_CUSTOMER'], 'DELIVERED', 'driver', U, 'delivered', ['delivered_at = ?', 'delivery_proof = ?', 'rider_earning = ?', "payment_status = CASE WHEN ? = 1 THEN 'paid' ELSE payment_status END"], [ts, str(p.proof_note || p.proof || '', 300), courierShare, isCash ? 1 : 0], { total, courier_share: courierShare });
        if (!okS) return bad('invalid_transition', 409);
        await notify(env, o.customer_user_id, 'smart_delivered', 'تم توصيل طلبك', 'Order delivered', 'تم توصيل طلبك #' + id + '. شكراً لاستخدامك هيتلك.', 'Your order #' + id + ' was delivered. Thank you for using HEETLAK.', id, 'smart_delivered:' + id);
        return ok({ ok: true, status: 'DELIVERED' });
      }
      if (act === 'close') {
        const okS = await setStatus(env, id, ['DELIVERED'], 'COMPLETED', 'driver', U, 'mission_closed', ['completed_at = ?', "handover_status = 'completed'"], [ts]);
        if (!okS) {
          if (o.status === 'COMPLETED') return ok({ ok: true, status: 'COMPLETED', already: true });
          return bad('invalid_transition', 409);
        }
        return ok({ ok: true, status: 'COMPLETED' });
      }
      return bad('bad_action', 400);
    }
    return bad('not_found', 404);
  }

  /* ===================== CUSTOMER ===================== */
  if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);
  const session = await ID.getIdentitySession(request, env);
  if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
  const U = session.userId;
  const ok = (d, s) => corsJson(request, d, s || 200);
  const bad = (e, s) => corsJson(request, { error: e }, s || 400);

  if (method === 'GET' && path === '/api/account/smart-orders') {
    const rows = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE customer_user_id = ? ORDER BY created_at DESC LIMIT 100').bind(U).all();
    return ok({ orders: (rows.results || []).map(customerOrder) });
  }

  if (method === 'POST' && path === '/api/account/smart-orders') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body || {};
    const listText = str(p.list_text, 4000);
    const listImage = str(p.list_image_url, 200000);
    if (listText.length < 2 && !listImage) return bad('list_required');
    const category = ['grocery', 'cleaning', 'other'].includes(p.category) ? p.category : 'other';
    const storeIdIn = str(p.store_id, 80) || str(p.store_business_id, 80);
    let storeRow = null;
    if (storeIdIn) storeRow = await env.DB.prepare('SELECT id,owner_user_id,name_ar,name_en,type,lat,lng FROM businesses WHERE id = ?').bind(storeIdIn).first();
    let storeName = str(p.store_name, 120);
    if (!storeName && storeRow) storeName = storeRow.name_ar || storeRow.name_en || '';
    const storeBizId = storeRow ? storeRow.id : (storeIdIn || null);
    const merchantUserId = storeRow ? (storeRow.owner_user_id || null) : null;
    const storeType = storeRow ? (storeRow.type || 'ret') : '';
    const flow = storeType === 'phar' ? 'pharmacy' : storeType === 'rest' ? 'restaurant' : storeType === 'hb' ? 'home' : 'shopping';
    const handoverMode = p.handover_mode === 'delivery' ? 'delivery' : 'pickup';
    const budget = (typeof p.budget === 'number' && Number.isFinite(p.budget) && p.budget >= 0) ? Math.round(p.budget) : null;
    const replacementPolicy = ['ask', 'similar', 'same_price', 'same_brand', 'remove'].includes(p.replacement_policy) ? p.replacement_policy : 'ask';
    const scheduledPickup = (typeof p.scheduled_pickup_at === 'number' && Number.isFinite(p.scheduled_pickup_at)) ? Math.round(p.scheduled_pickup_at) : null;
    const note = str(p.note, 500);
    let city = str(p.city, 30), area = str(p.area, 80), addressText = str(p.address_text, 300);
    let addressId = str(p.address_id, 80) || null;
    let cLat = Number.isFinite(+p.lat) ? +p.lat : null;
    let cLng = Number.isFinite(+p.lng) ? +p.lng : null;
    if (addressId) {
      const ad = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ? AND user_id = ?').bind(addressId, U).first();
      if (!ad) return bad('bad_address');
      if (!addressText) addressText = [ad.area, ad.street, ad.details].filter(Boolean).join(', ');
      if (!city) city = ad.city || '';
      if (!area) area = ad.area || '';
      if (cLat == null && ad.lat != null) cLat = ad.lat;
      if (cLng == null && ad.lng != null) cLng = ad.lng;
    }
    if (addressText.length < 3) return bad('address_required');
    if (!city) city = 'tri';
    const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM smart_shopper_orders WHERE customer_user_id = ? AND status NOT IN ('COMPLETED','CANCELLED','REJECTED','REFUNDED')").bind(U).first();
    if (active && Number(active.n) >= 30) return bad('too_many_active');
    const urow = await env.DB.prepare('SELECT name, phone FROM users WHERE id = ?').bind(U).first();
    const ts = now();
    const id = 'SS' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
    await env.DB.prepare(`INSERT INTO smart_shopper_orders
      (id,customer_user_id,customer_name,customer_phone,list_text,list_image_url,city,area,address_text,status,assigned_driver_id,assigned_driver_name,store_id,store_name,note,category,created_at,updated_at,
       merchant_user_id,store_business_id,handover_mode,budget,replacement_policy,scheduled_pickup_at,flow,address_id,customer_lat,customer_lng)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, U, (urow && urow.name) || '', (urow && urow.phone) || '', listText, listImage, city, area, addressText, 'NEW', null, null, storeBizId, storeName, note, category, ts, ts,
        merchantUserId, storeBizId, handoverMode, budget, replacementPolicy, scheduledPickup, flow, addressId, cLat, cLng).run();
    const items = Array.isArray(p.items) ? p.items : [];
    let sort = 0;
    for (const it of items) {
      const name = str(it && it.name, 200);
      if (!name) continue;
      const qty = (typeof it.qty === 'number' && Number.isFinite(it.qty) && it.qty > 0) ? it.qty : 1;
      const unit = str(it.unit, 40);
      const brand = str(it.brand, 80);
      const notes = str(it.notes, 300);
      const image = str(it.image_url, 200000);
      const rp = ['ask', 'similar', 'same_price', 'same_brand', 'remove'].includes(it.replacement_policy) ? it.replacement_policy : replacementPolicy;
      await env.DB.prepare('INSERT INTO smart_shopper_items (id,order_id,name,qty,unit,brand,notes,image_url,replacement_policy,sort_order,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind('SSI' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), id, name, qty, unit, brand, notes, image, rp, sort++, 'pending', ts, ts).run();
    }
    // Best-effort AI price estimation (never blocks order creation).
    try { await PE.estimateOrderPrices(env, id); } catch (e) { console.error('price estimate err', e && e.message); }
    await audit(env, id, 'customer', U, 'order_created', null, 'NEW', { flow, store_id: storeBizId, items: sort });
    try {
      const QD = await import('./quickdesk.js');
      if (storeBizId && QD && typeof QD.enqueueDeviceEvents === 'function') {
        await QD.enqueueDeviceEvents(env, storeBizId, storeBizId, id, 'order_created', 'order_created:' + id, { status: 'NEW', flow, store_id: storeBizId });
      }
    } catch (e) {}
    if (merchantUserId) await notify(env, merchantUserId, 'smart_new_order', 'طلب متسوق ذكي جديد', 'New Smart Shopper order', 'وصلك طلب جديد #' + id + ' من ' + ((urow && urow.name) || 'عميل') + '.', 'You received a new order #' + id + ' from ' + ((urow && urow.name) || 'a customer') + '.', id, 'smart_new:' + id);
    await notify(env, U, 'smart_order_created', 'تم إرسال قائمتك', 'List sent', 'تم إرسال طلب المتسوق الذكي #' + id + '.', 'Your Smart Shopper order #' + id + ' was sent.', id, 'smart_created:' + id);
    const row = await getOrder(env, id);
    return ok({ ok: true, order: customerOrder(row) }, 201);
  }

  const ep = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/estimate-prices$/);
  if (ep && method === 'POST') {
    const id = decodeURIComponent(ep[1]);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    const res = await PE.estimateOrderPrices(env, id);
    const fresh = await getOrder(env, id);
    const items = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all();
    return ok({ ok: true, estimate: res, order: customerOrder(fresh), items: items.results || [] });
  }
  if (ep && method === 'GET') {
    const id = decodeURIComponent(ep[1]);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    const items = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all();
    return ok({ order: customerOrder(o), items: items.results || [], estimated_subtotal: o.estimated_subtotal || 0, price_status: o.price_status || 'unavailable' });
  }

  const cl = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/items\/([^/]+)\/clarify$/);
  if (cl && method === 'POST') {
    const orderId = decodeURIComponent(cl[1]);
    const itemId = decodeURIComponent(cl[2]);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(orderId, U).first();
    if (!o) return bad('not_found', 404);
    const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const answer = str(p.answer, 300);
    const it = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE id = ? AND order_id = ?').bind(itemId, orderId).first();
    if (!it) return bad('not_found', 404);
    await env.DB.prepare('UPDATE smart_shopper_items SET clarification_answer = ?, updated_at = ? WHERE id = ? AND order_id = ?').bind(answer, now(), itemId, orderId).run();
    const res = await PE.estimateOrderPrices(env, orderId);
    const fresh = await getOrder(env, orderId);
    const items = await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(orderId).all();
    return ok({ ok: true, estimate: res, order: customerOrder(fresh), items: items.results || [] });
  }

  const gd = path.match(/^\/api\/account\/smart-orders\/([^/]+)$/);
  if (gd && method === 'GET') {
    const id = decodeURIComponent(gd[1]);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    const [items, quotes, payments, messages, pickup, prints] = await Promise.all([
      env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all(),
      env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? ORDER BY created_at DESC, rowid DESC').bind(id).all(),
      env.DB.prepare('SELECT * FROM smart_shopper_payment_allocations WHERE order_id = ?').bind(id).all(),
      env.DB.prepare('SELECT * FROM smart_order_messages WHERE order_id = ? ORDER BY created_at ASC').bind(id).all(),
      env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(id).first(),
      env.DB.prepare('SELECT * FROM smart_shopper_print_logs WHERE order_id = ? ORDER BY printed_at DESC').bind(id).all(),
    ]);
    const est = (quotes.results || []).filter((q) => q.kind === 'estimated').sort((a, b) => (b.created_at - a.created_at))[0] || null;
    const fin = (quotes.results || []).filter((q) => q.kind === 'final').sort((a, b) => (b.created_at - a.created_at))[0] || null;
    return ok({
      order: customerOrder(o), items: items.results || [], quotes: quotes.results || [],
      estimate_quote: est, final_quote: fin,
      payments: payments.results || [], messages: messages.results || [], pickup, prints: prints.results || [],
    });
  }

  const trm = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/tracking$/);
  if (trm && method === 'GET') {
    const id = decodeURIComponent(trm[1]);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    const bizId = o.store_business_id || o.store_id;
    const store = bizId ? await env.DB.prepare('SELECT name_ar,name_en,lat,lng FROM businesses WHERE id = ?').bind(bizId).first() : null;
    const active = ACTIVE_RIDER_STATUSES.filter((s) => s !== 'DELIVERED').includes(o.status);
    let driver = null;
    if (active && o.assigned_driver_id) {
      const d = await env.DB.prepare('SELECT lat,lng,speed,heading,accuracy,updated_at FROM driver_locations WHERE user_id = ?').bind(o.assigned_driver_id).first();
      if (d && d.lat != null && d.lng != null && Number(d.lat) !== 0 && Number(d.lng) !== 0) {
        driver = { name: o.assigned_driver_name || '', lat: d.lat, lng: d.lng, speed: d.speed, heading: d.heading, accuracy: d.accuracy, updated_at: d.updated_at };
      }
    }
    return ok({
      order_id: o.id, status: o.status,
      store: { name: o.store_name || (store ? (store.name_ar || store.name_en) : ''), lat: store ? store.lat : null, lng: store ? store.lng : null },
      destination: { lat: o.customer_lat == null ? null : o.customer_lat, lng: o.customer_lng == null ? null : o.customer_lng, address: o.address_text || '' },
      driver: active ? driver : null, server_time: now(),
    });
  }

  const aq = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/approve-quote$/);
  if (aq && method === 'POST') {
    const id = decodeURIComponent(aq[1]);
    const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    const qid = str(p.quote_id, 80) || o.quote_id;
    const q = await env.DB.prepare('SELECT * FROM shopping_quotes WHERE id = ? AND order_id = ?').bind(qid, id).first();
    if (!q) return bad('not_found', 404);
    if (q.status !== 'pending') {
      if (q.status === 'approved' && ['FINAL_QUOTE_APPROVED', 'PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'READY_FOR_PICKUP', 'RIDER_ASSIGNING', 'RIDER_OFFERED', 'RIDER_ASSIGNED', 'RIDER_ARRIVED_AT_STORE', 'PICKED_UP', 'ON_THE_WAY', 'ARRIVED_AT_CUSTOMER', 'DELIVERED', 'COMPLETED'].includes(o.status)) return ok({ ok: true, already: true, status: o.status });
      return bad('quote_not_pending', 409);
    }
    const ts = now();
    if (q.kind === 'estimated') {
      if (o.status !== 'ESTIMATED_QUOTE_PENDING') return bad('invalid_transition', 409);
      await env.DB.prepare("UPDATE shopping_quotes SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'pending'").bind(ts, q.id).run();
      const okS = await setStatus(env, id, ['ESTIMATED_QUOTE_PENDING'], 'PREPARING', 'customer', U, 'estimate_approved', ["picking_status = 'in_progress'"], []);
      if (!okS) return bad('invalid_transition', 409);
      if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_estimate_approved', 'العميل اعتمد السعر التقديري', 'Customer approved the estimate', 'اعتمد العميل السعر التقديري للطلب #' + id + '. ابدأ التجهيز.', 'The customer approved the estimated total for order #' + id + '. Start preparing.', id, 'smart_estok:' + id);
      return ok({ ok: true, status: 'PREPARING' });
    }
    if (o.status !== 'FINAL_QUOTE_PENDING') return bad('invalid_transition', 409);
    await env.DB.prepare("UPDATE shopping_quotes SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'pending'").bind(ts, q.id).run();
    const okS = await setStatus(env, id, ['FINAL_QUOTE_PENDING'], 'FINAL_QUOTE_APPROVED', 'customer', U, 'final_quote_approved', ['quote_id = ?', 'quote_version = ?', 'total = ?'], [q.id, q.version || 1, q.total || 0]);
    if (!okS) return bad('invalid_transition', 409);
    if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_final_approved', 'العميل اعتمد السعر النهائي', 'Customer approved the final quote', 'اعتمد العميل عرض السعر النهائي للطلب #' + id + '.', 'The customer approved the final quote for order #' + id + '.', id, 'smart_fqok:' + id);
    return ok({ ok: true, status: 'FINAL_QUOTE_APPROVED' });
  }

  const rq = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/reject-quote$/);
  if (rq && method === 'POST') {
    const id = decodeURIComponent(rq[1]);
    const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    const qid = str(p.quote_id, 80) || o.quote_id;
    const q = qid ? await env.DB.prepare('SELECT * FROM shopping_quotes WHERE id = ? AND order_id = ?').bind(qid, id).first() : null;
    if (!q) return bad('not_found', 404);
    if (q.status !== 'pending') return bad('quote_not_pending', 409);
    const ts = now();
    await env.DB.prepare("UPDATE shopping_quotes SET status = 'rejected', rejected_at = ? WHERE id = ? AND status = 'pending'").bind(ts, q.id).run();
    const reason = str(p.reason, 200);
    if (q.kind === 'estimated') {
      const okS = await setStatus(env, id, ['ESTIMATED_QUOTE_PENDING'], 'MERCHANT_REVIEW', 'customer', U, 'estimate_rejected', ['cancelled_reason = ?'], [reason || 'estimate_rejected']);
      if (!okS) return bad('invalid_transition', 409);
      if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_estimate_rejected', 'العميل رفض السعر التقديري', 'Customer rejected the estimate', 'رفض العميل السعر التقديري للطلب #' + id + '.', 'The customer rejected the estimated total for order #' + id + '.', id, 'smart_estrej:' + id);
      return ok({ ok: true, status: 'MERCHANT_REVIEW' });
    }
    const okS = await setStatus(env, id, ['FINAL_QUOTE_PENDING'], 'CASHIER_REVIEW', 'customer', U, 'final_quote_rejected', [], []);
    if (!okS) return bad('invalid_transition', 409);
    if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_final_rejected', 'العميل رفض السعر النهائي', 'Customer rejected the final quote', 'رفض العميل عرض السعر النهائي للطلب #' + id + '. راجع الأسعار وأعد الإرسال.', 'The customer rejected the final quote for order #' + id + '. Review the prices and resend.', id, 'smart_fqrej:' + id);
    return ok({ ok: true, status: 'CASHIER_REVIEW' });
  }

  const pay = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/payment$/);
  if (pay && method === 'POST') {
    const id = decodeURIComponent(pay[1]);
    const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    if (o.payment_status === 'paid' && ['PAYMENT_CONFIRMED', 'READY_FOR_PICKUP', 'RIDER_ASSIGNING', 'RIDER_OFFERED', 'RIDER_ASSIGNED', 'RIDER_ARRIVED_AT_STORE', 'PICKED_UP', 'ON_THE_WAY', 'ARRIVED_AT_CUSTOMER', 'DELIVERED', 'COMPLETED'].includes(o.status)) return ok({ ok: true, already: true, status: o.status });
    if (!['FINAL_QUOTE_APPROVED', 'PAYMENT_FAILED'].includes(o.status)) return bad('final_quote_required', 409);
    const q = await env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? AND kind = ? AND status = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(id, 'final', 'approved').first();
    if (!q) return bad('final_quote_required', 409);
    const methodRaw = str(p.method || p.payment_method, 20).toLowerCase();
    const method = methodRaw === 'wallet' ? 'wal' : methodRaw;
    if (!['cash', 'bank', 'wal'].includes(method)) return bad('bad_payment_method', 400);
    let allowedMethods = ['cash', 'bank', 'wal'];
    try {
      const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'payment_methods'").first();
      if (row && row.value) { const j = JSON.parse(row.value); if (Array.isArray(j) && j.length) allowedMethods = j.map((x) => x === 'wallet' ? 'wal' : x); }
    } catch (e) {}
    if (!allowedMethods.includes(method)) return bad('payment_method_disabled', 400);
    const ts = now();
    const total = Number(q.total) || 0;
    if (method === 'cash') {
      const okS = await setStatus(env, id, ['FINAL_QUOTE_APPROVED', 'PAYMENT_FAILED'], 'PAYMENT_CONFIRMED', 'customer', U, 'payment_selected', ["payment_method = 'cash'", "payment_status = 'cod'"], []);
      if (!okS) return bad('invalid_transition', 409);
      const ex = await env.DB.prepare("SELECT id FROM smart_shopper_payment_allocations WHERE order_id = ? AND method = 'cash'").bind(id).first();
      if (!ex) await env.DB.prepare('INSERT INTO smart_shopper_payment_allocations (id,order_id,method,amount,ref,status,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(uid('SPA'), id, 'cash', total, '', 'cod', ts, U).run();
      const after = await advanceAfterPayment(env, id);
      if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_paid', 'العميل اختار الدفع نقداً', 'Customer chose cash', 'طلب #' + id + ' جاهز للتسليم والدفع نقداً.', 'Order #' + id + ' is ready for handover with cash payment.', id, 'smart_pay:' + id);
      await notify(env, U, 'smart_payment_selected', 'تم تأكيد طريقة الدفع', 'Payment method confirmed', 'اخترت الدفع نقداً لطلب #' + id + '.', 'You chose cash for order #' + id + '.', id, 'smart_paycust:' + id);
      return ok({ ok: true, status: after ? after.status : 'PAYMENT_CONFIRMED', payment_method: 'cash' });
    }
    if (method === 'wal') {
      const bal = await walletBalance(env, U);
      if (bal < total) return bad('insufficient_balance', 400);
      const ex = await env.DB.prepare("SELECT * FROM customer_wallet_transactions WHERE ref = ?").bind('SPAY:' + id).first();
      if (!ex) {
        try {
          await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
            .bind(uid('wt'), U, 'SPAY:' + id, 'smart_order_payment', 'debit', total, 'completed', 'wal', id, 'Smart order payment ' + id, ts, ts).run();
        } catch (e) {
          const ex2 = await env.DB.prepare("SELECT * FROM customer_wallet_transactions WHERE ref = ?").bind('SPAY:' + id).first();
          if (!ex2) throw e;
        }
      }
      const okS = await setStatus(env, id, ['FINAL_QUOTE_APPROVED', 'PAYMENT_FAILED'], 'PAYMENT_CONFIRMED', 'customer', U, 'payment_confirmed', ["payment_method = 'wal'", "payment_status = 'paid'"], []);
      if (!okS) return bad('invalid_transition', 409);
      const exA = await env.DB.prepare("SELECT id FROM smart_shopper_payment_allocations WHERE order_id = ? AND method = 'wal'").bind(id).first();
      if (!exA) await env.DB.prepare('INSERT INTO smart_shopper_payment_allocations (id,order_id,method,amount,ref,status,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(uid('SPA'), id, 'wal', total, 'SPAY:' + id, 'confirmed', ts, U).run();
      const after = await advanceAfterPayment(env, id);
      await notify(env, U, 'smart_paid', 'تم الدفع بنجاح', 'Payment successful', 'تم خصم ' + total + ' من محفظتك لطلب #' + id + '.', total + ' was deducted from your wallet for order #' + id + '.', id, 'smart_paidcust:' + id);
      if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_paid', 'تم دفع الطلب', 'Order paid', 'تم دفع طلب #' + id + ' إلكترونياً.', 'Order #' + id + ' was paid online.', id, 'smart_paidm:' + id);
      return ok({ ok: true, status: after ? after.status : 'PAYMENT_CONFIRMED', payment_method: 'wal' });
    }
    // bank transfer: pending verification by admin
    const okS = await setStatus(env, id, ['FINAL_QUOTE_APPROVED', 'PAYMENT_FAILED'], 'PAYMENT_PENDING', 'customer', U, 'payment_pending', ["payment_method = 'bank'", "payment_status = 'pending_review'"], []);
    if (!okS) return bad('invalid_transition', 409);
    const ref = str(p.ref, 120);
    await env.DB.prepare('INSERT INTO smart_shopper_payment_allocations (id,order_id,method,amount,ref,status,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(uid('SPA'), id, 'bank', total, ref, 'pending', ts, U).run();
    await notify(env, U, 'smart_payment_pending', 'بانتظار تأكيد التحويل', 'Awaiting transfer confirmation', 'سجّلنا دفعتك المصرفية لطلب #' + id + '. سيتم التأكيد بعد مراجعة الإدارة.', 'We recorded your bank payment for order #' + id + '. It will be confirmed after admin review.', id, 'smart_bank:' + id);
    return ok({ ok: true, status: 'PAYMENT_PENDING', payment_method: 'bank', pending_verification: true });
  }

  const cp = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/confirm-pickup$/);
  if (cp && method === 'POST') {
    const id = decodeURIComponent(cp[1]);
    const parsed = await readBody(request); const p = (parsed && parsed.body) || {};
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    if ((o.handover_mode || 'pickup') !== 'pickup') return bad('not_pickup', 409);
    if (o.status !== 'READY_FOR_PICKUP') return bad('invalid_transition', 409);
    const rec = await env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(id).first();
    if (!rec) return bad('not_found', 404);
    if (rec.verified_at) return bad('already_verified', 409);
    const code = str(p.code, 20);
    if (!code || code.toUpperCase() !== String(rec.code).toUpperCase()) return bad('bad_code', 400);
    const ts = now();
    await env.DB.prepare('UPDATE smart_shopper_pickup_records SET verified_at = ?, verified_by = ?, delivered_at = ?, delivered_by = ? WHERE order_id = ? AND verified_at IS NULL').bind(ts, U, ts, U, id).run();
    const okS = await setStatus(env, id, ['READY_FOR_PICKUP'], 'COMPLETED', 'customer', U, 'pickup_confirmed', ["handover_status = 'completed'", 'completed_at = ?'], [ts]);
    if (!okS) return bad('invalid_transition', 409);
    if (o.payment_method === 'cash' && o.payment_status !== 'paid') {
      await env.DB.prepare("UPDATE smart_shopper_orders SET payment_status = 'paid' WHERE id = ? AND payment_status <> 'paid'").bind(id).run();
      await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'confirmed' WHERE order_id = ? AND status = 'cod'").bind(id).run();
    }
    return ok({ ok: true, status: 'COMPLETED' });
  }

  const cm = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/cancel$/);
  if (cm && method === 'POST') {
    const id = decodeURIComponent(cm[1]);
    const parsed = await readBody(request); const p = (parsed && parsed.body) || {};
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    if (!PRE_PAYMENT_CANCEL.includes(o.status)) return bad('cancel_not_allowed', 409);
    const ts = now();
    const reason = str(p.reason, 200) || 'customer_cancelled';
    await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'cancelled' WHERE order_id = ? AND status IN ('pending','cod')").bind(id).run();
    if (o.payment_status === 'paid') {
      await env.DB.prepare("UPDATE customer_wallet_transactions SET status = 'completed', updated_at = ? WHERE ref = ? AND status <> 'completed'").bind(ts, 'SREF:' + id).run();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status = 'REFUND_PENDING', refund_status = 'pending', cancelled_reason = ?, updated_at = ? WHERE id = ? AND customer_user_id = ?").bind(reason, ts, id, U).run();
      const ex = await env.DB.prepare('SELECT id,status FROM customer_wallet_transactions WHERE ref = ?').bind('SREF:' + id).first();
      if (!ex) {
        const total = Number(o.total || 0);
        if (total > 0) await env.DB.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(uid('wt'), U, 'SREF:' + id, 'smart_refund', 'credit', total, 'pending', 'wal', id, 'Smart order refund ' + id, ts, ts).run();
      }
      await audit(env, id, 'customer', U, 'cancelled_refund_pending', o.status, 'REFUND_PENDING', { reason });
    } else {
      const okS = await setStatus(env, id, PRE_PAYMENT_CANCEL, 'CANCELLED', 'customer', U, 'cancelled', ['cancelled_reason = ?'], [reason]);
      if (!okS) return bad('cancel_not_allowed', 409);
      await env.DB.prepare("UPDATE rider_offers SET status = 'cancelled', responded_at = ? WHERE order_id = ? AND status = 'offered'").bind(ts, id).run();
    }
    if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_cancelled', 'ألغى العميل الطلب', 'Customer cancelled the order', 'ألغى العميل طلب #' + id + '.', 'The customer cancelled order #' + id + '.', id, 'smart_cancel:' + id);
    const fresh = await getOrder(env, id);
    return ok({ ok: true, status: fresh ? fresh.status : 'CANCELLED' });
  }

  const msg = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/messages$/);
  if (msg && method === 'POST') {
    const id = decodeURIComponent(msg[1]);
    const parsed = await readBody(request); if (parsed.error) return bad(parsed.error, 400);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
    if (!o) return bad('not_found', 404);
    if (o.flow !== 'pharmacy') return bad('chat_not_supported', 400);
    const body = str((parsed.body || {}).body, 2000);
    if (!body) return bad('body_required', 400);
    await env.DB.prepare('INSERT INTO smart_order_messages (id,order_id,sender_type,sender_id,body,created_at) VALUES (?,?,?,?,?,?)').bind(uid('smg'), id, 'customer', U, body, now()).run();
    if (o.merchant_user_id) await notify(env, o.merchant_user_id, 'smart_message', 'رسالة من العميل', 'Message from the customer', 'وصلك رد من العميل بخصوص طلب #' + id + '.', 'The customer replied about order #' + id + '.', id, 'smart_cmsg:' + id + ':' + now());
    return ok({ ok: true });
  }

  return bad('not_found', 404);
}

async function DB_SMART_PAY_REFUND(env, id) {
  await env.DB.prepare("UPDATE smart_shopper_payment_allocations SET status = 'refunded' WHERE order_id = ? AND status IN ('confirmed','pending','cod')").bind(id).run();
}

export default { ensureSmartFlowSchema, handleSmartFlowApi };
