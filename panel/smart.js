/* HEETLAK — Smart Shopper (customer requests + exclusive driver pool).
 * Customer creates a shopping list (groceries, cleaning, or any request).
 * The request appears to drivers. When a driver opens it, the server locks it to
 * that driver so it disappears for every other driver (privacy). If the driver
 * rejects it, the lock is released immediately and the request becomes available
 * to another driver (the rejecting driver no longer sees it). An expired lock
 * also returns the request to the pool so it never gets stuck.
 */
'use strict';
import * as ID from './identity.js';

const now = () => Date.now();
const uid = (p) => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

const CLAIM_TTL_MS = 90 * 1000;
const CATEGORIES = ['grocery', 'cleaning', 'other'];
const ACTIVE_STATUSES = ['new', 'assigned', 'quoted', 'approved', 'purchased', 'delivering', 'disputed'];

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
  if (!request.headers.get('origin')) return true; // non-browser clients (tests)
  return false;
}
function corsJson(request, data, status) { return json(data, status || 200, cors(request)); }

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

export async function ensureSmartSchema(env) {
  const alters = [
    "ALTER TABLE smart_shopper_orders ADD COLUMN category TEXT NOT NULL DEFAULT 'other'",
    'ALTER TABLE smart_shopper_orders ADD COLUMN claimed_by TEXT',
    'ALTER TABLE smart_shopper_orders ADD COLUMN claimed_at INTEGER',
    'ALTER TABLE smart_shopper_orders ADD COLUMN claim_expires_at INTEGER',
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_order_rejections (
      order_id TEXT NOT NULL, driver_id TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (order_id, driver_id))`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_rejections_driver ON smart_order_rejections(driver_id, created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_orders_claim ON smart_shopper_orders(status, claimed_by, claim_expires_at)'),
  ]);
}

function customerOrder(row) {
  return {
    id: row.id, category: row.category || 'other', list_text: row.list_text || '',
    city: row.city || '', area: row.area || '', address_text: row.address_text || '',
    store_name: row.store_name || '', store_id: row.store_business_id || row.store_id || '',
    note: row.note || '', status: row.status,
    assigned_driver_name: row.assigned_driver_name || '',
    claimed: !!(row.claimed_by && row.claim_expires_at && row.claim_expires_at > now()),
    created_at: row.created_at, updated_at: row.updated_at,
    merchant_user_id: row.merchant_user_id || '', store_business_id: row.store_business_id || '',
    handover_mode: row.handover_mode || 'pickup', budget: row.budget,
    replacement_policy: row.replacement_policy || 'ask', picking_status: row.picking_status || 'none',
    quote_id: row.quote_id || '', quote_version: row.quote_version || 0,
    payment_status: row.payment_status || 'unpaid', handover_status: row.handover_status || 'none',
    print_count: row.print_count || 0, scheduled_pickup_at: row.scheduled_pickup_at,
    delivery_fee: row.delivery_fee || 0, service_fee: row.service_fee || 0,
  };
}
function publicPreview(row) {
  // Available pool: no customer identity, phone or delivery address (privacy).
  return {
    id: row.id, category: row.category || 'other', list_text: row.list_text || '',
    city: row.city || '', area: row.area || '', store_name: row.store_name || '',
    created_at: row.created_at, updated_at: row.updated_at,
  };
}
function driverFull(row) {
  return {
    id: row.id, category: row.category || 'other', list_text: row.list_text || '',
    customer_name: row.customer_name || '', customer_phone: row.customer_phone || '',
    city: row.city || '', area: row.area || '', address_text: row.address_text || '',
    store_name: row.store_name || '', note: row.note || '', status: row.status,
    assigned_driver_id: row.assigned_driver_id || '', assigned_driver_name: row.assigned_driver_name || '',
    claim_expires_at: row.claim_expires_at || null, created_at: row.created_at, updated_at: row.updated_at,
  };
}
function rowChanges(r) {
  return (r && r.meta && typeof r.meta.changes === 'number') ? r.meta.changes : 0;
}

async function driverHasRole(env, userId) {
  const roles = await ID.activeRoles(env, userId);
  return Array.isArray(roles) && roles.includes('DRIVER');
}

export async function handleSmartApi(request, env, url, path, method) {
  const isAccount = path === '/api/account/smart-orders' || path.startsWith('/api/account/smart-orders/');
  const isDriver = path === '/api/driver/smart-orders' || path.startsWith('/api/driver/smart-orders/');
  if (!isAccount && !isDriver) return null;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign(cors(request), {
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    }) });
  }
  const write = !['GET', 'HEAD'].includes(method);
  if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);

  const session = await ID.getIdentitySession(request, env);
  if (!session) return corsJson(request, { error: 'unauthorized' }, 401);
  const U = session.userId;
  const ok = (d, s) => corsJson(request, d, s || 200);
  const bad = (e, s) => corsJson(request, { error: e }, s || 400);

  /* ---------- customer: create / list / cancel own smart orders ---------- */
  if (isAccount) {
    if (method === 'GET' && path === '/api/account/smart-orders') {
      const rows = await env.DB.prepare(`SELECT * FROM smart_shopper_orders WHERE customer_user_id = ? ORDER BY created_at DESC LIMIT 100`).bind(U).all();
      return ok({ orders: (rows.results || []).map(customerOrder) });
    }

    if (method === 'POST' && path === '/api/account/smart-orders') {
      const parsed = await readBody(request);
      if (parsed.error) return bad(parsed.error, parsed.error === 'too_large' ? 413 : 400);
      const p = parsed.body || {};
      const listText = str(p.list_text, 4000);
      if (listText.length < 2) return bad('list_required');
      const category = CATEGORIES.includes(p.category) ? p.category : 'other';
      let storeName = str(p.store_name, 120);
      const note = str(p.note, 500);
      const handoverMode = (p.handover_mode === 'delivery') ? 'delivery' : 'pickup';
      const budget = (typeof p.budget === 'number' && Number.isFinite(p.budget) && p.budget >= 0) ? Math.round(p.budget) : null;
      const replacementPolicy = ['ask','similar','same_price','same_brand','remove'].includes(p.replacement_policy) ? p.replacement_policy : 'ask';
      const scheduledPickup = (typeof p.scheduled_pickup_at === 'number' && Number.isFinite(p.scheduled_pickup_at)) ? Math.round(p.scheduled_pickup_at) : null;
      const storeBusinessId = str(p.store_id, 80) || str(p.store_business_id, 80);
      const items = Array.isArray(p.items) ? p.items : [];
      let city = str(p.city, 30);
      let area = str(p.area, 80);
      let addressText = str(p.address_text, 300);
      const addressId = str(p.address_id, 80);
      if (addressId) {
        const ad = await env.DB.prepare('SELECT * FROM customer_addresses WHERE id = ? AND user_id = ?').bind(addressId, U).first();
        if (!ad) return bad('bad_address');
        if (!addressText) addressText = [ad.area, ad.street, ad.details].filter(Boolean).join(', ');
        if (!city) city = ad.city || '';
        if (!area) area = ad.area || '';
      }
      if (addressText.length < 3) return bad('address_required');
      if (!city) city = 'tri';
      // Simple anti-spam cap: max 10 active requests per customer.
      const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM smart_shopper_orders WHERE customer_user_id = ? AND status IN ('new','assigned','quoted','approved','purchased','delivering')").bind(U).first();
      if (active && Number(active.n) >= 10) return bad('too_many_active');
      const urow = await env.DB.prepare('SELECT name, phone FROM users WHERE id = ?').bind(U).first();
      const ts = now();
      const id = 'SS' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
      // Resolve merchant owner from store business id (if provided).
      let merchantUserId = null;
      if (storeBusinessId) {
        const biz = await env.DB.prepare('SELECT id, owner_user_id, name_ar, name_en FROM businesses WHERE id = ?').bind(storeBusinessId).first();
        if (biz) {
          merchantUserId = biz.owner_user_id || null;
          if (!storeName) storeName = (biz.name_ar || biz.name_en || storeName);
        }
      }
      await env.DB.prepare(`INSERT INTO smart_shopper_orders
        (id,customer_user_id,customer_name,customer_phone,list_text,list_image_url,city,area,address_text,status,assigned_driver_id,assigned_driver_name,store_id,store_name,note,category,created_at,updated_at,
         merchant_user_id,store_business_id,handover_mode,budget,replacement_policy,scheduled_pickup_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, U, (urow && urow.name) || '', (urow && urow.phone) || '', listText, '', city, area, addressText, 'new', null, null, storeBusinessId || null, storeName, note, category, ts, ts,
          merchantUserId, storeBusinessId || null, handoverMode, budget, replacementPolicy, scheduledPickup).run();
      // Insert structured items (if provided).
      if (items.length) {
        let sort = 0;
        for (const it of items) {
          const name = str(it && it.name, 200);
          if (!name) continue;
          const qty = (typeof it.qty === 'number' && Number.isFinite(it.qty) && it.qty > 0) ? it.qty : 1;
          const unit = str(it.unit, 40);
          const brand = str(it.brand, 80);
          const notes = str(it.notes, 300);
          const image = str(it.image_url, 200000);
          const rp = ['ask','similar','same_price','same_brand','remove'].includes(it.replacement_policy) ? it.replacement_policy : replacementPolicy;
          const iid = 'SSI' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
          await env.DB.prepare(`INSERT INTO smart_shopper_items (id,order_id,name,qty,unit,brand,notes,image_url,replacement_policy,sort_order,status,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .bind(iid, id, name, qty, unit, brand, notes, image, rp, sort++, 'pending', ts, ts).run();
        }
      }
      await ID.identityAudit(env, 'user', U, 'smart_order_created', 'smart_order', id, null, listText.slice(0, 80), 'smart_shopper');
      const row = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
      return ok({ ok: true, order: customerOrder(row) }, 201);
    }

    // GET detail
    const gd = path.match(/^\/api\/account\/smart-orders\/([^/]+)$/);
    if (gd && method === 'GET') {
      const id = decodeURIComponent(gd[1]);
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
      if (!o) return bad('not_found', 404);
      const items = (await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all()).results || [];
      const quotes = (await env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? ORDER BY created_at DESC').bind(id).all()).results || [];
      const payments = (await env.DB.prepare('SELECT * FROM smart_shopper_payment_allocations WHERE order_id = ?').bind(id).all()).results || [];
      const pickup = await env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(id).first();
      return ok({ order: customerOrder(o), items, quotes, payments, pickup });
    }

    // Approve quote
    const aq = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/approve-quote$/);
    if (aq && method === 'POST') {
      const id = decodeURIComponent(aq[1]);
      const parsed = await readBody(request);
      const p = parsed.body || {};
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
      if (!o) return bad('not_found', 404);
      const qid = str(p.quote_id, 80) || o.quote_id;
      const q = await env.DB.prepare('SELECT * FROM shopping_quotes WHERE id = ? AND order_id = ?').bind(qid, id).first();
      if (!q) return bad('not_found', 404);
      const ts = now();
      await env.DB.prepare("UPDATE shopping_quotes SET status='approved', approved_at=? WHERE id=?").bind(ts, qid).run();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='AWAITING_PAYMENT', quote_id=?, quote_version=?, updated_at=? WHERE id=?").bind(qid, q.version || o.quote_version || 1, ts, id).run();
      await ID.identityAudit(env, 'user', U, 'smart_quote_approved', 'smart_order', id, o.status, 'AWAITING_PAYMENT', 'smart_shopper');
      return ok({ ok: true });
    }

    // Reject quote
    const rq = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/reject-quote$/);
    if (rq && method === 'POST') {
      const id = decodeURIComponent(rq[1]);
      const parsed = await readBody(request);
      const p = parsed.body || {};
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
      if (!o) return bad('not_found', 404);
      const qid = str(p.quote_id, 80) || o.quote_id;
      const ts = now();
      if (qid) await env.DB.prepare("UPDATE shopping_quotes SET status='rejected' WHERE id=?").bind(qid).run();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='AWAITING_CUSTOMER_APPROVAL', updated_at=? WHERE id=?").bind(ts, id).run();
      await ID.identityAudit(env, 'user', U, 'smart_quote_rejected', 'smart_order', id, o.status, 'rejected', 'smart_shopper');
      return ok({ ok: true });
    }

    // Payment allocation
    const pay = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/payment$/);
    if (pay && method === 'POST') {
      const id = decodeURIComponent(pay[1]);
      const parsed = await readBody(request);
      if (parsed.error) return bad(parsed.error, 400);
      const p = parsed.body || {};
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
      if (!o) return bad('not_found', 404);
      const allocs = Array.isArray(p.allocations) ? p.allocations : [];
      if (!allocs.length) return bad('bad_allocations');
      const ts = now();
      // idempotency: if already paid, return ok
      if (o.payment_status === 'paid') return ok({ ok: true, already: true });
      let total = 0;
      for (const a of allocs) {
        const method = str(a.method, 20);
        const amount = intIn(a.amount, 1, 100000000);
        if (!method || !amount) return bad('bad_allocations');
        total += amount;
        const aid = 'SPA' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        await env.DB.prepare('INSERT INTO smart_shopper_payment_allocations (id,order_id,method,amount,ref,status,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)')
          .bind(aid, id, method, amount, str(a.ref, 120), 'confirmed', ts, U).run();
      }
      await env.DB.prepare("UPDATE smart_shopper_orders SET payment_status='paid', status='READY_FOR_HANDOVER', updated_at=? WHERE id=?").bind(ts, id).run();
      await ID.identityAudit(env, 'user', U, 'smart_payment', 'smart_order', id, o.status, 'paid', 'smart_shopper');
      return ok({ ok: true, total });
    }

    // Confirm pickup (customer)
    const cp = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/confirm-pickup$/);
    if (cp && method === 'POST') {
      const id = decodeURIComponent(cp[1]);
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
      if (!o) return bad('not_found', 404);
      const ts = now();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='CUSTOMER_PICKED_UP', handover_status='picked_up', updated_at=? WHERE id=?").bind(ts, id).run();
      await ID.identityAudit(env, 'user', U, 'smart_customer_picked_up', 'smart_order', id, o.status, 'CUSTOMER_PICKED_UP', 'smart_shopper');
      return ok({ ok: true });
    }

    const cm = path.match(/^\/api\/account\/smart-orders\/([^/]+)\/cancel$/);
    if (cm && method === 'POST') {
      const id = decodeURIComponent(cm[1]);
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ? AND customer_user_id = ?').bind(id, U).first();
      if (!o) return bad('not_found', 404);
      if (!['new', 'assigned', 'MERCHANT_REVIEW', 'AWAITING_CUSTOMER_APPROVAL', 'AWAITING_PAYMENT'].includes(o.status)) return bad('cancel_not_allowed', 409);
      const ts = now();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='cancelled', claimed_by=NULL, claimed_at=NULL, claim_expires_at=NULL, updated_at=? WHERE id=? AND customer_user_id=?").bind(ts, id, U).run();
      await ID.identityAudit(env, 'user', U, 'smart_order_cancelled', 'smart_order', id, o.status, 'cancelled', 'smart_shopper');
      return ok({ ok: true });
    }
    return bad('not_found', 404);
  }

  /* ---------- driver: exclusive pool ---------- */
  const isDriverUser = await driverHasRole(env, U);
  if (!isDriverUser) return bad('forbidden', 403);
  const urow = await env.DB.prepare('SELECT name, phone FROM users WHERE id = ?').bind(U).first();
  const driverName = (urow && (urow.name || urow.phone)) || '';

  if (method === 'GET' && path === '/api/driver/smart-orders') {
    const ts = now();
    const avail = await env.DB.prepare(`SELECT o.id,o.category,o.list_text,o.city,o.area,o.store_name,o.created_at,o.updated_at
      FROM smart_shopper_orders o
      WHERE o.status='new' AND o.assigned_driver_id IS NULL
        AND (o.claimed_by IS NULL OR o.claim_expires_at IS NULL OR o.claim_expires_at <= ?)
        AND NOT EXISTS (SELECT 1 FROM smart_order_rejections r WHERE r.order_id = o.id AND r.driver_id = ?)
      ORDER BY o.created_at ASC LIMIT 100`).bind(ts, U).all();
    const mine = await env.DB.prepare(`SELECT * FROM smart_shopper_orders
      WHERE (claimed_by = ? AND status='new' AND claim_expires_at > ?)
         OR (assigned_driver_id = ? AND status NOT IN ('delivered','cancelled','disputed'))
      ORDER BY updated_at DESC LIMIT 50`).bind(U, ts, U).all();
    return ok({
      available: (avail.results || []).map(publicPreview),
      mine: (mine.results || []).map(driverFull),
      claim_ttl_sec: Math.round(CLAIM_TTL_MS / 1000),
    });
  }

  const actM = path.match(/^\/api\/driver\/smart-orders\/([^/]+)\/(open|close|reject|accept)$/);
  if (actM && method === 'POST') {
    const id = decodeURIComponent(actM[1]);
    const act = actM[2];
    const ts = now();

    if (act === 'open') {
      const rejected = await env.DB.prepare('SELECT 1 AS x FROM smart_order_rejections WHERE order_id = ? AND driver_id = ?').bind(id, U).first();
      if (rejected) return bad('not_available', 409);
      const expires = ts + CLAIM_TTL_MS;
      // Atomic claim/extend: succeeds only if the order is still in the pool,
      // unclaimed, or already claimed by this same driver.
      const upd = await env.DB.prepare(`UPDATE smart_shopper_orders
        SET claimed_by = ?, claimed_at = ?, claim_expires_at = ?, updated_at = ?
        WHERE id = ? AND status = 'new' AND assigned_driver_id IS NULL
          AND (claimed_by IS NULL OR claimed_by = ? OR claim_expires_at IS NULL OR claim_expires_at <= ?)`)
        .bind(U, ts, expires, ts, id, U, ts).run();
      if (rowChanges(upd) < 1) {
        const cur = await env.DB.prepare('SELECT status, claimed_by, claim_expires_at FROM smart_shopper_orders WHERE id = ?').bind(id).first();
        if (!cur) return bad('not_found', 404);
        return bad('already_claimed', 409);
      }
      const row = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
      await ID.identityAudit(env, 'user', U, 'smart_order_opened', 'smart_order', id, null, 'driver:' + U, 'smart_shopper');
      return ok({ ok: true, order: driverFull(row), claim_ttl_sec: Math.round(CLAIM_TTL_MS / 1000) });
    }

    if (act === 'close') {
      await env.DB.prepare("UPDATE smart_shopper_orders SET claimed_by=NULL, claimed_at=NULL, claim_expires_at=NULL, updated_at=? WHERE id=? AND claimed_by=? AND status='new'").bind(ts, id, U).run();
      return ok({ ok: true });
    }

    if (act === 'reject') {
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
      if (!o) return bad('not_found', 404);
      if (o.status !== 'new' || o.claimed_by !== U) return bad('not_yours', 409);
      const upd = await env.DB.prepare("UPDATE smart_shopper_orders SET claimed_by=NULL, claimed_at=NULL, claim_expires_at=NULL, updated_at=? WHERE id=? AND claimed_by=? AND status='new'").bind(ts, id, U).run();
      if (rowChanges(upd) < 1) return bad('not_yours', 409);
      await env.DB.prepare('INSERT OR REPLACE INTO smart_order_rejections (order_id, driver_id, created_at) VALUES (?,?,?)').bind(id, U, ts).run();
      await ID.identityAudit(env, 'user', U, 'smart_order_rejected', 'smart_order', id, 'claimed', 'released', 'smart_shopper');
      return ok({ ok: true });
    }

    if (act === 'accept') {
      const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
      if (!o) return bad('not_found', 404);
      if (o.status !== 'new' || o.claimed_by !== U) return bad('not_yours', 409);
      const upd = await env.DB.prepare(`UPDATE smart_shopper_orders
        SET status='assigned', assigned_driver_id=?, assigned_driver_name=?, claimed_by=NULL, claimed_at=NULL, claim_expires_at=NULL, updated_at=?
        WHERE id=? AND claimed_by=? AND status='new'`).bind(U, driverName, ts, id, U).run();
      if (rowChanges(upd) < 1) return bad('not_yours', 409);
      await ID.identityAudit(env, 'user', U, 'smart_order_accepted', 'smart_order', id, 'new', 'assigned:' + U, 'smart_shopper');
      const row = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
      return ok({ ok: true, order: driverFull(row) });
    }
    return bad('bad_action', 400);
  }

  return bad('not_found', 404);
}

export default { ensureSmartSchema, handleSmartApi };
