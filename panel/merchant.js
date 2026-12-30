/* HEETLAK — Merchant operations API (server-enforced RBAC + order workflow).
 * Mounted before the commerce router for /api/merchant/*.
 * Security rules:
 * - Auth: identity session cookie (same as /api/account/*).
 * - Access: business owner OR active business_members row.
 * - Permissions: owner = '*'; staff = explicit permissions or position defaults.
 * - Store-scoped staff only access their store. Others get 404/403.
 * - Merchant staff can never set financial totals or commissions; only the
 *   server calculates them when an order is delivered.
 */
import * as ID from './identity.js';

const now = () => Date.now();
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

const ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];

/* Merchant permission catalogue. Codes are intentionally fine-grained so read,
 * create, update, approve and financial permissions are separate. */
const POSITION_PERMS = {
  owner: ['*'],
  manager: ['orders.read', 'orders.accept', 'orders.reject', 'orders.prepare', 'orders.out', 'products.read', 'products.manage', 'inventory.manage', 'staff.read', 'staff.manage', 'reports.read', 'support.read', 'support.manage'],
  branch_manager: ['orders.read', 'orders.accept', 'orders.reject', 'orders.prepare', 'orders.out', 'products.read', 'inventory.manage', 'staff.read', 'reports.read', 'support.read'],
  order_operator: ['orders.read', 'orders.accept', 'orders.reject', 'orders.prepare', 'orders.out', 'products.read'],
  kitchen: ['orders.read', 'orders.prepare', 'orders.out'],
  inventory: ['products.read', 'products.manage', 'inventory.manage'],
  accountant: ['orders.read', 'reports.read', 'invoices.read', 'finance.read'],
  support: ['orders.read', 'support.read', 'support.manage'],
  employee: ['orders.read'],
};
const ASSIGNABLE_POSITIONS = ['manager', 'branch_manager', 'order_operator', 'kitchen', 'inventory', 'accountant', 'support', 'employee'];
const VALID_PERMISSIONS = ['orders.read', 'orders.accept', 'orders.reject', 'orders.prepare', 'orders.out', 'products.read', 'products.manage', 'inventory.manage', 'staff.read', 'staff.manage', 'reports.read', 'invoices.read', 'finance.read', 'support.read', 'support.manage'];
const ACTION_PERM = { accept: 'orders.accept', reject: 'orders.reject', prepare: 'orders.prepare', out: 'orders.out' };
const NEXT = {
  pending: { accept: 'confirmed', reject: 'cancelled' },
  confirmed: { prepare: 'preparing' },
  preparing: { out: 'out_for_delivery' },
};
const ACT_LABEL = {
  accept: ['تم قبول الطلب', 'Order accepted'],
  reject: ['تم رفض الطلب', 'Order rejected'],
  prepare: ['بدأ تجهيز الطلب', 'Order is being prepared'],
  out: ['الطلب في الطريق إليك', 'Order is out for delivery'],
};

const SEC = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
function allowedOrigin(o) {
  if (!o) return '';
  try {
    const h = new URL(o).hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1') return o;
    if (h === 'haoma.ly' || h.endsWith('.haoma.ly') || h.endsWith('.freebuff.site')) return o;
  } catch (e) {}
  return '';
}
function corsHeaders(request) {
  const allow = allowedOrigin(request.headers.get('origin') || '');
  if (!allow) return {};
  return { 'access-control-allow-origin': allow, 'access-control-allow-credentials': 'true', 'vary': 'Origin' };
}
function jsonOut(request, data, status = 200) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: Object.assign({}, SEC, corsHeaders(request)) });
}
function originOk(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site === 'same-origin') return true;
  const o = request.headers.get('origin');
  if (!o) return true;
  if (allowedOrigin(o)) return true;
  try {
    const oh = new URL(o).host.toLowerCase();
    const hosts = new Set([new URL(request.url).host.toLowerCase()]);
    const hh = request.headers.get('host'); if (hh) hosts.add(hh.toLowerCase());
    const xf = request.headers.get('x-forwarded-host'); if (xf) hosts.add(xf.split(',')[0].trim().toLowerCase());
    return hosts.has(oh);
  } catch (e) { return false; }
}
async function readBody(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > 256 * 1024) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > 256 * 1024) return { error: 'too_large' };
  if (!text) return { body: {} };
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'bad_request' };
    return { body: b };
  } catch (e) { return { error: 'bad_request' }; }
}

function parsePerms(raw) {
  try { const a = JSON.parse(raw || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch (e) { return []; }
}
function permsFor(position, raw) {
  const explicit = parsePerms(raw);
  if (explicit.length) return explicit;
  return (POSITION_PERMS[position] || POSITION_PERMS.employee).slice();
}
function hasPerm(access, perm) {
  if (!access) return false;
  if (access.is_owner) return true;
  const p = access.permissions || [];
  return p.includes('*') || p.includes(perm) || (access.position && (POSITION_PERMS[access.position] || []).includes(perm));
}
function sanitizeOrder(o) {
  if (!o) return o;
  const c = Object.assign({}, o);
  delete c.delivery_otp;
  delete c.delivery_otp_attempts;
  delete c.delivery_otp_locked_until;
  return c;
}

async function resolveSession(env, session) {
  const user = await env.DB.prepare('SELECT id,name,phone,email,status FROM users WHERE id = ?').bind(session.userId).first();
  if (!user || user.status !== 'active') return null;
  const accesses = [];
  const owned = await env.DB.prepare("SELECT id,type,name_ar,name_en,city,status,is_open,phone,logo_url,eta,delivery_fee FROM businesses WHERE owner_user_id = ? AND status <> 'rejected'").bind(user.id).all();
  const ownedIds = new Set();
  for (const b of owned.results || []) {
    ownedIds.add(b.id);
    accesses.push({
      business_id: b.id, business_name_ar: b.name_ar, business_name_en: b.name_en || b.name_ar, business_type: b.type,
      business_city: b.city, business_status: b.status, is_open: b.is_open ? 1 : 0, store_id: null,
      position: 'owner', permissions: ['*'], is_owner: true, member_id: null,
    });
  }
  const mems = await env.DB.prepare(
    "SELECT bm.id AS member_id, bm.business_id, bm.store_id, bm.position, bm.permissions, bm.start_at, bm.end_at, " +
    "b.id, b.type, b.name_ar, b.name_en, b.city, b.status, b.is_open FROM business_members bm JOIN businesses b ON b.id = bm.business_id " +
    "WHERE bm.user_id = ? AND bm.status = 'active' AND b.status <> 'rejected'"
  ).bind(user.id).all();
  const t = now();
  for (const m of mems.results || []) {
    if (ownedIds.has(m.business_id)) continue;
    if (m.end_at && m.end_at < t) continue;
    const position = m.position || 'employee';
    accesses.push({
      business_id: m.business_id, business_name_ar: m.name_ar, business_name_en: m.name_en || m.name_ar, business_type: m.type,
      business_city: m.city, business_status: m.status, is_open: m.is_open ? 1 : 0, store_id: m.store_id || null,
      position, permissions: permsFor(position, m.permissions), is_owner: position === 'owner', member_id: m.member_id,
    });
  }
  return { user, accesses };
}
function accessCovers(access, orderStoreId) {
  if (!access) return false;
  if (access.store_id && access.store_id !== orderStoreId) return false;
  return true;
}
/* Returns { access, error } for an order. A store-scoped staff member only sees
 * their store; if several accesses cover the order, one carrying the permission wins. */
function pickAccess(accesses, orderStoreId, perm) {
  const covering = accesses.filter((a) => a.business_id === orderStoreId && accessCovers(a, orderStoreId));
  if (!covering.length) return { error: 'not_found', status: 404 };
  if (!perm) return { access: covering[0] };
  const ok = covering.find((a) => hasPerm(a, perm));
  if (!ok) return { error: 'forbidden', status: 403 };
  return { access: ok };
}
function pickOrderAccess(accesses, orderStoreId, businessId, perm) {
  const covering = accesses.filter((a) => a.business_id === businessId && (!a.store_id || a.store_id === orderStoreId));
  if (!covering.length) return { error: 'not_found', status: 404 };
  if (!perm) return { access: covering[0] };
  const ok = covering.find((a) => hasPerm(a, perm));
  if (!ok) return { error: 'forbidden', status: 403 };
  return { access: ok };
}
async function businessOfStore(env, storeId) {
  try {
    const st = await env.DB.prepare('SELECT business_id FROM stores WHERE id = ?').bind(storeId).first();
    if (st && st.business_id) return st.business_id;
  } catch (e) {}
  return storeId;
}

async function notifyUser(env, userId, type, titleAr, titleEn, bodyAr, bodyEn, orderId, eventId) {
  if (!userId) return;
  const eid = eventId || (orderId ? (type + ':' + orderId) : (type + ':' + now()));
  try {
    const ex = await env.DB.prepare('SELECT id FROM notifications WHERE event_id = ? AND user_id = ?').bind(eid, userId).first();
    if (ex) return;
  } catch (e) {}
  try {
    await env.DB.prepare('INSERT INTO notifications (id,user_id,type,title_ar,title_en,body_ar,body_en,order_id,channel,status,created_at,event_id,priority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('nt'), userId, type, titleAr || '', titleEn || titleAr || '', bodyAr || '', bodyEn || bodyAr || '', orderId || null, 'inapp', 'sent', now(), eid, 0).run();
  } catch (e) {}
}
async function addOrderEvent(env, orderId, status, note) {
  try {
    await env.DB.prepare('INSERT INTO customer_order_events (id,order_id,status,note,ts) VALUES (?,?,?,?,?)')
      .bind(uid('oe'), orderId, status, note || '', now()).run();
  } catch (e) {}
}

export async function handleMerchantApi(request, env, url, path, method) {
  if (!path.startsWith('/api/merchant')) return null;
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign(corsHeaders(request), {
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    }) });
  }
  const write = !['GET', 'HEAD'].includes(method);
  if (write && !originOk(request)) return jsonOut(request, { error: 'forbidden' }, 403);

  const session = await ID.getIdentitySession(request, env);
  if (!session) return jsonOut(request, { error: 'unauthorized' }, 401);
  const ctx = await resolveSession(env, session);
  if (!ctx) return jsonOut(request, { error: 'unauthorized' }, 401);
  const accesses = ctx.accesses;
  const ok = (d, s) => jsonOut(request, d, s || 200);
  const bad = (e, s) => jsonOut(request, { error: e }, s || 400);

  /* ---------- me ---------- */
  if (method === 'GET' && path === '/api/merchant/me') {
    return ok({
      user: ctx.user,
      businesses: accesses.map((a) => ({
        business_id: a.business_id, name_ar: a.business_name_ar, name_en: a.business_name_en, type: a.business_type,
        city: a.business_city, status: a.business_status, is_open: a.is_open, store_id: a.store_id,
        position: a.position, permissions: a.permissions, is_owner: a.is_owner,
      })),
      positions: POSITION_PERMS,
      permissions: VALID_PERMISSIONS,
    });
  }

  /* ---------- legacy shape: owner stores ---------- */
  if (method === 'GET' && path === '/api/merchant/store') {
    const seen = new Set();
    const stores = [];
    for (const a of accesses) {
      if (seen.has(a.business_id)) continue;
      seen.add(a.business_id);
      stores.push({ id: a.business_id, type: a.business_type, name_ar: a.business_name_ar, name_en: a.business_name_en, city: a.business_city, is_open: a.is_open, status: a.business_status });
    }
    return ok({ stores });
  }

  /* ---------- orders list ---------- */
  if (method === 'GET' && path === '/api/merchant/orders') {
    const bizFilter = str(url.searchParams.get('business_id') || '', 80);
    const storeFilter = str(url.searchParams.get('store_id') || '', 80);
    const status = url.searchParams.get('status') || '';
    const queue = url.searchParams.get('queue') || '';
    let lim = parseInt(url.searchParams.get('limit') || '50', 10); if (!Number.isFinite(lim) || lim < 1) lim = 50; lim = Math.min(100, lim);
    let page = parseInt(url.searchParams.get('page') || '1', 10); if (!Number.isFinite(page) || page < 1) page = 1;

    let scope = accesses;
    if (bizFilter) {
      scope = scope.filter((a) => a.business_id === bizFilter);
      if (!scope.length) return bad('forbidden', 403);
    }
    if (storeFilter) {
      scope = scope.filter((a) => a.store_id === null || a.store_id === storeFilter || a.business_id === storeFilter);
      if (!scope.length) return bad('forbidden', 403);
    }
    if (!scope.length) return ok({ orders: [], total: 0, page, limit: lim });

    const fullBiz = new Set(scope.filter((a) => !a.store_id).map((a) => a.business_id));
    const allowedStores = new Set();
    for (const a of scope) { if (fullBiz.has(a.business_id)) allowedStores.add(a.business_id); else allowedStores.add(a.store_id); }
    if (fullBiz.size) {
      try {
        const fb = [...fullBiz];
        const bph = fb.map(() => '?').join(',');
        const br = await env.DB.prepare('SELECT id FROM stores WHERE business_id IN (' + bph + ')').bind(...fb).all();
        for (const s of br.results || []) allowedStores.add(s.id);
      } catch (e) {}
    }
    const storeIds = [...allowedStores];
    const ph = storeIds.map(() => '?').join(',');
    const where = ['o.store_id IN (' + ph + ')'];
    const binds = storeIds.slice();
    if (status && ORDER_STATUSES.includes(status)) { where.push('o.status = ?'); binds.push(status); }
    else if (queue === 'kitchen') { where.push("o.status IN ('confirmed','preparing')"); }
    else if (queue === 'new') { where.push("o.status = 'pending'"); }
    else if (queue === 'active') { where.push("o.status IN ('pending','confirmed','preparing','out_for_delivery')"); }
    const w = ' WHERE ' + where.join(' AND ');
    const tot = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_orders o' + w).bind(...binds).first();
    const orderBy = queue === 'kitchen' ? 'o.created_at ASC, o.rowid ASC' : 'o.created_at DESC, o.rowid DESC';
    const rows = await env.DB.prepare(
      'SELECT o.*, u.name AS customer_name, u.phone AS customer_phone FROM customer_orders o LEFT JOIN users u ON u.id = o.user_id' + w +
      ' ORDER BY ' + orderBy + ' LIMIT ? OFFSET ?'
    ).bind(...binds, lim, (page - 1) * lim).all();
    return ok({ orders: (rows.results || []).map(sanitizeOrder), total: Number(tot && tot.n) || 0, page, limit: lim });
  }

  /* ---------- order detail / action ---------- */
  const om = path.match(/^\/api\/merchant\/orders\/([^/]+)$/);
  if (method === 'GET' && om) {
    const id = decodeURIComponent(om[1]);
    const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
    if (!o) return bad('not_found', 404);
    const orderBiz = await businessOfStore(env, o.store_id);
    const pa = pickOrderAccess(accesses, o.store_id, orderBiz, 'orders.read');
    if (pa.error) return bad(pa.error, pa.status);
    const items = await env.DB.prepare('SELECT id,name_ar,name_en,qty,unit_price,product_id,note FROM customer_order_items WHERE order_id = ? ORDER BY rowid').bind(id).all();
    const events = await env.DB.prepare('SELECT status,note,ts FROM customer_order_events WHERE order_id = ? ORDER BY ts ASC, rowid ASC').bind(id).all();
    return ok({ order: sanitizeOrder(o), items: items.results || [], events: events.results || [], access: { position: pa.access.position, is_owner: pa.access.is_owner } });
  }
  const oam = path.match(/^\/api\/merchant\/orders\/([^/]+)\/(accept|reject|prepare|out)$/);
  if (method === 'POST' && oam) {
    const id = decodeURIComponent(oam[1]);
    const action = oam[2];
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const o = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
    if (!o) return bad('not_found', 404);
    const orderBiz = await businessOfStore(env, o.store_id);
    const pa = pickOrderAccess(accesses, o.store_id, orderBiz, ACTION_PERM[action]);
    if (pa.error) return bad(pa.error, pa.status);
    if (o.status === 'delivered' || o.status === 'cancelled') return bad('order_locked', 409);
    const next = NEXT[o.status] && NEXT[o.status][action];
    if (!next) return bad('invalid_transition', 400);
    const reason = str(p.reason, 200);
    if (action === 'reject' && reason.length < 2) return bad('reason_required', 400);

    const ts = now();
    let otpGenerated = false;
    let deliveryOtp = null;
    if (next === 'out_for_delivery') {
      try {
        const st = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'delivery_otp_required'").bind().first();
        const required = st ? JSON.parse(st.value) : 0;
        if (Number(required) === 1 && (!o.delivery_otp || o.delivery_otp_verified)) {
          deliveryOtp = String(Math.floor(100000 + Math.random() * 900000));
          otpGenerated = true;
        }
      } catch (e) {}
    }
    await env.DB.prepare(
      "UPDATE customer_orders SET status = ?, rejection_reason = ?, cancel_reason = ?, cancelled_at = ?, delivery_otp = ?, delivery_otp_verified = ?, delivery_otp_attempts = ?, delivery_otp_locked_until = ?, updated_at = ? WHERE id = ?"
    ).bind(
      next,
      action === 'reject' ? reason : o.rejection_reason,
      action === 'reject' ? reason : o.cancel_reason,
      action === 'reject' ? ts : o.cancelled_at,
      deliveryOtp || o.delivery_otp,
      deliveryOtp ? 0 : (o.delivery_otp_verified || 0),
      deliveryOtp ? 0 : (o.delivery_otp_attempts || 0),
      deliveryOtp ? 0 : (o.delivery_otp_locked_until || 0),
      ts, id
    ).run();
    await addOrderEvent(env, id, next, action + (reason ? ': ' + reason : ''));
    if (otpGenerated) await addOrderEvent(env, id, next, 'delivery_otp_generated');
    await ID.identityAudit(env, 'merchant', ctx.user.id, 'merchant_order_' + action, 'order', id, o.status, next, 'merchant');
    const lab = ACT_LABEL[action] || [action, action];
    await notifyUser(env, o.user_id, 'order_' + next, lab[0], lab[1],
      `طلبك #${id}: ${lab[0]}${reason ? ' — ' + reason : ''}.` + (deliveryOtp ? ` رمز التسليم: ${deliveryOtp}` : ''),
      `Your order #${id}: ${lab[1]}${reason ? ' — ' + reason : ''}.` + (deliveryOtp ? ` Delivery code: ${deliveryOtp}` : ''), id);
    if (next === 'out_for_delivery' && o.driver_user_id) {
      await notifyUser(env, o.driver_user_id, 'order_out_for_delivery', 'طلب في الطريق', 'Order out for delivery',
        `الطلب #${id} جاهز للتوصيل من ${o.store_name || ''}.`, `Order #${id} is ready for delivery from ${o.store_name || ''}.`, id);
    }
    const fresh = await env.DB.prepare('SELECT * FROM customer_orders WHERE id = ?').bind(id).first();
    return ok({ ok: true, status: next, order: sanitizeOrder(fresh), delivery_otp_generated: otpGenerated });
  }

  /* ---------- staff (RBAC) ---------- */
  if (method === 'GET' && path === '/api/merchant/staff') {
    const bizId = str(url.searchParams.get('business_id') || '', 80);
    if (!bizId) return bad('business_id_required', 400);
    const pa = pickAccess(accesses, bizId, 'staff.read');
    if (pa.error) return bad(pa.error, pa.status);
    const rows = await env.DB.prepare(
      "SELECT bm.id, bm.business_id, bm.store_id, bm.user_id, bm.position, bm.permissions, bm.status, bm.start_at, bm.end_at, bm.created_at, u.name, u.phone, u.email " +
      "FROM business_members bm LEFT JOIN users u ON u.id = bm.user_id WHERE bm.business_id = ? ORDER BY bm.created_at DESC LIMIT 300"
    ).bind(bizId).all();
    const staff = (rows.results || []).map((m) => Object.assign({}, m, { permissions: permsFor(m.position, m.permissions), is_owner: false }));
    const owner = await env.DB.prepare('SELECT b.owner_user_id, u.name, u.phone, u.email FROM businesses b LEFT JOIN users u ON u.id = b.owner_user_id WHERE b.id = ?').bind(bizId).first();
    if (owner && owner.owner_user_id) staff.unshift({ id: 'owner', business_id: bizId, user_id: owner.owner_user_id, position: 'owner', permissions: ['*'], status: 'active', name: owner.name, phone: owner.phone, email: owner.email, is_owner: true });
    return ok({ staff, positions: ASSIGNABLE_POSITIONS, permissions: VALID_PERMISSIONS });
  }
  if (method === 'POST' && path === '/api/merchant/staff') {
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const bizId = str(p.business_id, 80);
    if (!bizId) return bad('business_id_required', 400);
    const pa = pickAccess(accesses, bizId, 'staff.manage');
    if (pa.error) return bad(pa.error, pa.status);
    const position = str(p.position, 30) || 'employee';
    if (position === 'owner') return bad('cannot_assign_owner', 400);
    if (!ASSIGNABLE_POSITIONS.includes(position)) return bad('bad_position', 400);
    if ((position === 'manager' || position === 'branch_manager') && !pa.access.is_owner) return bad('owner_required', 403);

    let userId = str(p.user_id, 80);
    if (!userId) {
      const phone = str(p.phone, 30), email = str(p.email, 120).toLowerCase();
      let u = null;
      if (phone) u = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
      if (!u && email) u = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
      if (!u) return bad('user_not_found', 404);
      userId = u.id;
    }
    const target = await env.DB.prepare('SELECT id,name,phone,email,status FROM users WHERE id = ?').bind(userId).first();
    if (!target || target.status !== 'active') return bad('user_not_found', 404);
    const biz = await env.DB.prepare('SELECT id, owner_user_id, name_ar, name_en FROM businesses WHERE id = ?').bind(bizId).first();
    if (!biz) return bad('not_found', 404);
    if (biz.owner_user_id === userId) return bad('already_owner', 409);
    const ex = await env.DB.prepare('SELECT id, status FROM business_members WHERE business_id = ? AND user_id = ?').bind(bizId, userId).first();
    if (ex && ex.status === 'active') return bad('already_member', 409);
    let storeId = str(p.store_id, 80) || null;
    if (storeId === bizId) storeId = null;
    if (storeId) {
      const srow = await env.DB.prepare('SELECT id FROM stores WHERE id = ? AND business_id = ?').bind(storeId, bizId).first();
      if (!srow) return bad('bad_store', 400);
    }
    let perms = POSITION_PERMS[position].slice();
    if (Array.isArray(p.permissions)) {
      const clean = [];
      for (const x of p.permissions) {
        if (typeof x !== 'string' || !VALID_PERMISSIONS.includes(x)) return bad('bad_permission', 400);
        if (!clean.includes(x)) clean.push(x);
      }
      perms = clean;
    }
    const id = uid('bm_');
    const ts = now();
    if (ex) {
      await env.DB.prepare("UPDATE business_members SET store_id=?, position=?, permissions=?, status='active', start_at=?, end_at=NULL, granted_by=?, created_at=? WHERE id=?")
        .bind(storeId, position, JSON.stringify(perms), ts, ctx.user.id, ts, ex.id).run();
    } else {
      await env.DB.prepare('INSERT INTO business_members (id,business_id,store_id,user_id,position,permissions,start_at,end_at,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, bizId, storeId, userId, position, JSON.stringify(perms), ts, null, 'active', ctx.user.id, ts).run();
    }
    try { if (typeof ID.ensureRole === 'function') await ID.ensureRole(env, userId, 'EMPLOYEE', 'merchant:' + ctx.user.id); } catch (e) {}
    await ID.identityAudit(env, 'merchant', ctx.user.id, 'staff_added', 'business_member', ex ? ex.id : id, null, JSON.stringify({ business_id: bizId, user_id: userId, position, store_id: storeId, permissions: perms }), 'merchant');
    await notifyUser(env, userId, 'staff_added', 'تمت إضافتك لفريق العمل', 'You were added to a business team',
      'تمت إضافتك كموظف في ' + (biz.name_ar || bizId) + '.', 'You were added as staff for ' + (biz.name_en || bizId) + '.', null);
    return ok({ ok: true, id: ex ? ex.id : id, member: { id: ex ? ex.id : id, business_id: bizId, user_id: userId, position, store_id: storeId, permissions: perms, status: 'active', name: target.name, phone: target.phone, email: target.email } }, 201);
  }
  const sm = path.match(/^\/api\/merchant\/staff\/([^/]+)$/);
  if (sm && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(sm[1]);
    const m = await env.DB.prepare('SELECT * FROM business_members WHERE id = ?').bind(id).first();
    if (!m) return bad('not_found', 404);
    const pa = pickAccess(accesses, m.business_id, 'staff.manage');
    if (pa.error) return bad(pa.error, pa.status);
    const biz = await env.DB.prepare('SELECT id, owner_user_id, name_ar, name_en FROM businesses WHERE id = ?').bind(m.business_id).first();
    if (!biz) return bad('not_found', 404);
    if (m.user_id === biz.owner_user_id || m.position === 'owner') return bad('cannot_modify_owner', 403);
    if ((m.position === 'manager' || m.position === 'branch_manager') && !pa.access.is_owner) return bad('owner_required', 403);
    const ts = now();
    if (method === 'DELETE') {
      await env.DB.prepare("UPDATE business_members SET status = 'ended', end_at = ? WHERE id = ?").bind(ts, id).run();
      await ID.identityAudit(env, 'merchant', ctx.user.id, 'staff_removed', 'business_member', id, m.status, 'ended', 'merchant');
      return ok({ ok: true });
    }
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const position = p.position !== undefined ? str(p.position, 30) : m.position;
    if (position === 'owner') return bad('cannot_assign_owner', 400);
    if (!ASSIGNABLE_POSITIONS.includes(position)) return bad('bad_position', 400);
    if ((position === 'manager' || position === 'branch_manager') && !pa.access.is_owner) return bad('owner_required', 403);
    const status = p.status !== undefined ? str(p.status, 20) : m.status;
    if (!['active', 'suspended', 'ended'].includes(status)) return bad('bad_status', 400);
    let storeId = p.store_id !== undefined ? (str(p.store_id, 80) || null) : (m.store_id || null);
    if (storeId === m.business_id) storeId = null;
    if (storeId) {
      const srow = await env.DB.prepare('SELECT id FROM stores WHERE id = ? AND business_id = ?').bind(storeId, m.business_id).first();
      if (!srow) return bad('bad_store', 400);
    }
    let perms = m.permissions;
    if (Array.isArray(p.permissions)) {
      const clean = [];
      for (const x of p.permissions) {
        if (typeof x !== 'string' || !VALID_PERMISSIONS.includes(x)) return bad('bad_permission', 400);
        if (!clean.includes(x)) clean.push(x);
      }
      perms = JSON.stringify(clean);
    }
    await env.DB.prepare('UPDATE business_members SET store_id=?, position=?, permissions=?, status=?, end_at=? WHERE id=?')
      .bind(storeId, position, perms, status, status === 'ended' ? ts : null, id).run();
    await ID.identityAudit(env, 'merchant', ctx.user.id, 'staff_updated', 'business_member', id, JSON.stringify({ position: m.position, status: m.status }), JSON.stringify({ position, status, store_id: storeId, permissions: perms }), 'merchant');
    return ok({ ok: true });
  }

  /* ---------- products / inventory ---------- */
  if (method === 'GET' && path === '/api/merchant/products') {
    const bizFilter = str(url.searchParams.get('business_id') || '', 80);
    let scope = accesses;
    if (bizFilter) { scope = scope.filter((a) => a.business_id === bizFilter); if (!scope.length) return bad('forbidden', 403); }
    const withPerm = scope.filter((a) => hasPerm(a, 'products.read'));
    if (scope.length && !withPerm.length) return bad('forbidden', 403);
    const fullBiz = new Set(withPerm.filter((a) => !a.store_id).map((a) => a.business_id));
    const ids = [...new Set(withPerm.map((a) => a.business_id))];
    if (!ids.length) return ok({ products: [], low_stock: [] });
    const ph = ids.map(() => '?').join(',');
    const rows = await env.DB.prepare('SELECT * FROM products WHERE business_id IN (' + ph + ') ORDER BY business_id, sort ASC, created_at ASC LIMIT 1000').bind(...ids).all();
    const products = rows.results || [];
    const low = products.filter((p) => p.stock !== null && p.stock !== undefined && Number(p.stock) <= Number(p.low_stock_threshold || 0));
    return ok({ products, low_stock: low, count: products.length });
  }
  const pm = path.match(/^\/api\/merchant\/products\/([^/]+)$/);
  if (pm && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(pm[1]);
    const prod = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!prod) return bad('not_found', 404);
    const access = accesses.find((a) => a.business_id === prod.business_id && accessCovers(a, prod.business_id));
    if (!access) return bad('not_found', 404);
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const sets = []; const binds = [];
    const wantsPrice = ['price', 'name_ar', 'name_en', 'description', 'available'].some((k) => p[k] !== undefined);
    if (wantsPrice && !hasPerm(access, 'products.manage')) return bad('forbidden', 403);
    if (p.price !== undefined) { const v = intIn(p.price, 0, 100000000); if (v === null) return bad('bad_price', 400); sets.push('price = ?'); binds.push(v); }
    if (p.name_ar !== undefined) { const v = str(p.name_ar, 120); if (v.length < 1) return bad('bad_name', 400); sets.push('name_ar = ?'); binds.push(v); }
    if (p.name_en !== undefined) { sets.push('name_en = ?'); binds.push(str(p.name_en, 120)); }
    if (p.description !== undefined) { sets.push('description = ?'); binds.push(str(p.description, 500)); }
    if (p.available !== undefined) { sets.push('available = ?'); binds.push(p.available ? 1 : 0); }
    if (p.stock !== undefined) {
      if (!hasPerm(access, 'inventory.manage') && !hasPerm(access, 'products.manage')) return bad('forbidden', 403);
      if (p.stock === null || p.stock === '') { sets.push('stock = NULL'); }
      else { const v = intIn(p.stock, 0, 1000000); if (v === null) return bad('bad_stock', 400); sets.push('stock = ?'); binds.push(v); }
    }
    if (p.low_stock_threshold !== undefined) {
      if (!hasPerm(access, 'inventory.manage') && !hasPerm(access, 'products.manage')) return bad('forbidden', 403);
      const v = intIn(p.low_stock_threshold, 0, 100000); if (v === null) return bad('bad_threshold', 400);
      sets.push('low_stock_threshold = ?'); binds.push(v);
    }
    if (!sets.length) return bad('nothing_to_update', 400);
    sets.push('updated_at = ?'); binds.push(now()); binds.push(id, prod.business_id);
    await env.DB.prepare('UPDATE products SET ' + sets.join(', ') + ' WHERE id = ? AND business_id = ?').bind(...binds).run();
    await ID.identityAudit(env, 'merchant', ctx.user.id, 'product_updated', 'product', id,
      JSON.stringify({ price: prod.price, available: prod.available, stock: prod.stock, low_stock_threshold: prod.low_stock_threshold }),
      JSON.stringify(p).slice(0, 1000), 'merchant');
    const fresh = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    return ok({ ok: true, product: fresh });
  }

  /* ---------- reports / analytics ---------- */
  if (method === 'GET' && path === '/api/merchant/analytics') {
    const bizFilter = str(url.searchParams.get('business_id') || '', 80);
    let scope = accesses;
    if (bizFilter) { scope = scope.filter((a) => a.business_id === bizFilter); if (!scope.length) return bad('forbidden', 403); }
    const withPerm = scope.filter((a) => hasPerm(a, 'reports.read'));
    if (scope.length && !withPerm.length) return bad('forbidden', 403);
    const ids = [...new Set(withPerm.map((a) => a.business_id))];
    if (!ids.length) return ok({ delivered_orders: 0, gross: 0, commission: 0, courier_share: 0, top_products: [], low_stock: 0 });
    const ph = ids.map(() => '?').join(',');
    const agg = await env.DB.prepare("SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS gross, COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(courier_share),0) AS courier FROM customer_orders WHERE store_id IN (" + ph + ") AND status = 'delivered'").bind(...ids).first();
    const top = await env.DB.prepare(
      "SELECT i.name_ar, i.name_en, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price) AS revenue FROM customer_order_items i JOIN customer_orders o ON o.id = i.order_id " +
      "WHERE o.store_id IN (" + ph + ") AND o.status = 'delivered' GROUP BY i.name_ar, i.name_en ORDER BY qty DESC LIMIT 10"
    ).bind(...ids).all();
    const low = await env.DB.prepare('SELECT COUNT(*) AS n FROM products WHERE business_id IN (' + ph + ') AND stock IS NOT NULL AND stock <= low_stock_threshold').bind(...ids).first();
    return ok({
      delivered_orders: Number(agg && agg.orders) || 0, gross: Number(agg && agg.gross) || 0,
      commission: Number(agg && agg.commission) || 0, courier_share: Number(agg && agg.courier) || 0,
      top_products: top.results || [], low_stock: Number(low && low.n) || 0,
    });
  }

  return bad('not_found', 404);
}
