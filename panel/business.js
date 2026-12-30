/* HEETLAK — Unified Business Management module (admin).
 * Handles businesses, their operational profile, onboarding requests and Smart Shopper orders.
 * Mounted before the commerce router so /api/admin/business/* and /api/admin/smart/* resolve here.
 */
'use strict';
import * as ID from './identity.js';

const now = () => Date.now();
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra || {}),
  });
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
function originOk(request) {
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

export async function ensureBusinessSchema(env) {
  const alters = [
    "ALTER TABLE businesses ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN cover_url TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE businesses ADD COLUMN commission_pct REAL',
    'ALTER TABLE businesses ADD COLUMN daily_capacity INTEGER',
    'ALTER TABLE businesses ADD COLUMN prep_time_min INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE businesses ADD COLUMN orders_open INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE businesses ADD COLUMN verified INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE businesses ADD COLUMN review_note TEXT',
    'ALTER TABLE businesses ADD COLUMN rejection_reason TEXT',
    'ALTER TABLE businesses ADD COLUMN submitted_at INTEGER',
    'ALTER TABLE businesses ADD COLUMN reviewed_at INTEGER',
    "ALTER TABLE businesses ADD COLUMN category TEXT NOT NULL DEFAULT ''",
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS business_service_areas (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '',
      fee INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_biz_areas_business ON business_service_areas(business_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS business_documents (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', note TEXT, created_at INTEGER NOT NULL, reviewed_by TEXT, reviewed_at INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_biz_docs_business ON business_documents(business_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS business_requests (
      id TEXT PRIMARY KEY, type TEXT NOT NULL DEFAULT 'ret', name_ar TEXT NOT NULL, name_en TEXT, phone TEXT,
      city TEXT, description TEXT, owner_name TEXT, owner_user_id TEXT, documents TEXT,
      status TEXT NOT NULL DEFAULT 'pending', review_note TEXT, created_at INTEGER NOT NULL,
      reviewed_at INTEGER, reviewed_by TEXT, business_id TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_biz_req_status ON business_requests(status, created_at)'),
  ]);
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_orders (
      id TEXT PRIMARY KEY, customer_user_id TEXT, customer_name TEXT, customer_phone TEXT,
      list_text TEXT, list_image_url TEXT, city TEXT, area TEXT, address_text TEXT,
      status TEXT NOT NULL DEFAULT 'new', assigned_driver_id TEXT, assigned_driver_name TEXT,
      store_id TEXT, store_name TEXT, note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      merchant_user_id TEXT, store_business_id TEXT, handover_mode TEXT NOT NULL DEFAULT 'pickup',
      budget INTEGER, replacement_policy TEXT NOT NULL DEFAULT 'ask', picking_status TEXT NOT NULL DEFAULT 'none',
      quote_id TEXT, quote_version INTEGER NOT NULL DEFAULT 0, payment_status TEXT NOT NULL DEFAULT 'unpaid',
      handover_status TEXT NOT NULL DEFAULT 'none', print_count INTEGER NOT NULL DEFAULT 0,
      last_printed_at INTEGER, printed_by TEXT, scheduled_pickup_at INTEGER, capacity_slot TEXT,
      cancelled_reason TEXT, refund_status TEXT, dispute_note TEXT,
      delivery_fee INTEGER NOT NULL DEFAULT 0, service_fee INTEGER NOT NULL DEFAULT 0)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_orders_status ON smart_shopper_orders(status, created_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS shopping_quotes (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, driver_user_id TEXT, items TEXT,
      subtotal INTEGER NOT NULL DEFAULT 0, delivery_fee INTEGER NOT NULL DEFAULT 0,
      service_fee INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
      note TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, expires_at INTEGER, approved_at INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_quotes_order ON shopping_quotes(order_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS shopping_receipts (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, quote_id TEXT, final_total INTEGER NOT NULL DEFAULT 0,
      receipt_url TEXT, note TEXT, created_at INTEGER NOT NULL, created_by TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_receipts_order ON shopping_receipts(order_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_items (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, name TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '', replacement_policy TEXT NOT NULL DEFAULT 'ask',
      sort_order INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
      found_qty REAL, actual_qty REAL, actual_price INTEGER, line_total INTEGER,
      substitute_name TEXT, substitute_qty REAL, substitute_price INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_items_order ON smart_shopper_items(order_id, sort_order)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_substitutions (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, item_id TEXT NOT NULL,
      original_name TEXT NOT NULL, substitute_name TEXT NOT NULL,
      original_price INTEGER, substitute_price INTEGER, reason TEXT NOT NULL DEFAULT '',
      approved INTEGER NOT NULL DEFAULT 0, approved_at INTEGER, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_subs_order ON smart_shopper_substitutions(order_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_payment_allocations (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0,
      ref TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_pay_order ON smart_shopper_payment_allocations(order_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_pickup_records (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'pickup',
      qr_code TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '',
      verified_at INTEGER, verified_by TEXT, delivered_at INTEGER, delivered_by TEXT,
      rider_id TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_pickup_order ON smart_shopper_pickup_records(order_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_print_logs (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, printed_by TEXT NOT NULL, printed_at INTEGER NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, format TEXT NOT NULL DEFAULT 'thermal')`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_print_order ON smart_shopper_print_logs(order_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS smart_shopper_audit (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, actor_type TEXT NOT NULL DEFAULT 'system',
      actor_id TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, from_status TEXT, to_status TEXT,
      data TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_audit_order ON smart_shopper_audit(order_id, created_at)'),
  ]);
  // Idempotent alters for pre-existing deployments.
  const smartAlters = [
    "ALTER TABLE smart_shopper_orders ADD COLUMN merchant_user_id TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN store_business_id TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN handover_mode TEXT NOT NULL DEFAULT 'pickup'",
    "ALTER TABLE smart_shopper_orders ADD COLUMN budget INTEGER",
    "ALTER TABLE smart_shopper_orders ADD COLUMN replacement_policy TEXT NOT NULL DEFAULT 'ask'",
    "ALTER TABLE smart_shopper_orders ADD COLUMN picking_status TEXT NOT NULL DEFAULT 'none'",
    "ALTER TABLE smart_shopper_orders ADD COLUMN quote_id TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN quote_version INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_shopper_orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'",
    "ALTER TABLE smart_shopper_orders ADD COLUMN handover_status TEXT NOT NULL DEFAULT 'none'",
    "ALTER TABLE smart_shopper_orders ADD COLUMN print_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_shopper_orders ADD COLUMN last_printed_at INTEGER",
    "ALTER TABLE smart_shopper_orders ADD COLUMN printed_by TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN scheduled_pickup_at INTEGER",
    "ALTER TABLE smart_shopper_orders ADD COLUMN capacity_slot TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN cancelled_reason TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN refund_status TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN dispute_note TEXT",
    "ALTER TABLE smart_shopper_orders ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_shopper_orders ADD COLUMN service_fee INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_shopper_orders ADD COLUMN prep_time_min INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE shopping_quotes ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE shopping_quotes ADD COLUMN expires_at INTEGER",
  ];
  for (const sql of smartAlters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  try { await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_orders_store ON smart_shopper_orders(store_business_id, status)').run(); } catch (e) {}
  try { await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_smart_orders_merchant ON smart_shopper_orders(merchant_user_id, status)').run(); } catch (e) {}
}

async function getAdmin(request, env) {
  const h = request.headers.get('cookie') || '';
  let token = '';
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === 'hc_sid') token = part.slice(i + 1).trim(); }
  if (!token) return null;
  const th = await sha256(token);
  const arow = await env.DB.prepare('SELECT s.expires_at, a.id, a.name, a.email, a.role FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?').bind(th).first();
  if (!arow || arow.expires_at < now()) return null;
  return { id: arow.id, name: arow.name, email: arow.email, role: arow.role || 'owner' };
}

const BIZ_STATUSES = ['pending', 'needs_info', 'active', 'suspended', 'rejected'];
const BIZ_KINDS = ['rest', 'groc', 'phar', 'ret', 'hb'];

export async function handleBusinessApi(request, env, url, path, method) {
  if (!path.startsWith('/api/admin/business/') && !path.startsWith('/api/admin/smart/')) return null;
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  const admin = await getAdmin(request, env);
  if (!admin) return json({ error: 'unauthorized' }, 401);
  const write = !['GET', 'HEAD'].includes(method);
  if (write && !originOk(request)) return json({ error: 'forbidden' }, 403);
  const ok = (d, s) => json(d, s || 200);

  /* ---------- overview + list ---------- */
  if (method === 'GET' && path === '/api/admin/business/overview') {
    const counts = await env.DB.prepare('SELECT status, type, COUNT(*) AS n FROM businesses GROUP BY status, type').all();
    let total = 0, active = 0, pending = 0, needsInfo = 0, suspended = 0, rejected = 0, home = 0;
    for (const r of (counts.results || [])) {
      const n = Number(r.n) || 0; total += n;
      if (r.status === 'active') active += n;
      else if (r.status === 'pending') pending += n;
      else if (r.status === 'needs_info') needsInfo += n;
      else if (r.status === 'suspended') suspended += n;
      else if (r.status === 'rejected') rejected += n;
      if (r.type === 'hb') home += n;
    }
    const reqPending = await env.DB.prepare("SELECT COUNT(*) AS n FROM business_requests WHERE status IN ('pending','needs_info')").first();
    const smartActive = await env.DB.prepare("SELECT COUNT(*) AS n FROM smart_shopper_orders WHERE status NOT IN ('delivered','cancelled')").first();
    return ok({ kpis: { total, active, pending, needs_info: needsInfo, suspended, rejected, home, requests_pending: Number(reqPending && reqPending.n) || 0, smart_active: Number(smartActive && smartActive.n) || 0 } });
  }

  if (method === 'GET' && path === '/api/admin/business/list') {
    const qs = url.searchParams;
    const kind = qs.get('kind') === 'home' ? 'home' : 'store';
    const status = qs.get('status') || '';
    const city = qs.get('city') || '';
    const q = str(qs.get('q') || '', 60);
    const where = []; const binds = [];
    if (kind === 'home') where.push("b.type = 'hb'"); else where.push("b.type <> 'hb'");
    if (status && BIZ_STATUSES.includes(status)) { where.push('b.status = ?'); binds.push(status); }
    if (city) { where.push('b.city = ?'); binds.push(city); }
    if (q) { where.push('(b.name_ar LIKE ? OR b.name_en LIKE ? OR b.phone LIKE ?)'); const like = '%' + q + '%'; binds.push(like, like, like); }
    const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const sql = "SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.business_id = b.id) AS product_count, (SELECT COUNT(*) FROM customer_orders o WHERE o.store_id = b.id) AS order_count, (SELECT COALESCE(SUM(o.total),0) FROM customer_orders o WHERE o.store_id = b.id AND o.status='delivered') AS revenue, (SELECT u.name FROM users u WHERE u.id = b.owner_user_id) AS owner_name, (SELECT u.phone FROM users u WHERE u.id = b.owner_user_id) AS owner_phone, (SELECT u.email FROM users u WHERE u.id = b.owner_user_id) AS owner_email FROM businesses b" + w + ' ORDER BY b.created_at DESC LIMIT 500';
    const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
    return ok({ businesses: rows.results || [] });
  }

  /* ---------- join / onboarding requests ---------- */
  if (method === 'GET' && path === '/api/admin/business/requests') {
    const st = url.searchParams.get('status') || '';
    const where = []; const binds = [];
    if (st && ['pending', 'needs_info', 'approved', 'rejected'].includes(st)) { where.push('status = ?'); binds.push(st); }
    const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const sql = 'SELECT * FROM business_requests' + w + ' ORDER BY created_at DESC LIMIT 300';
    const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
    return ok({ requests: rows.results || [] });
  }
  const reqM = path.match(/^\/api\/admin\/business\/requests\/([^/]+)\/review$/);
  if (reqM && method === 'POST') {
    const id = decodeURIComponent(reqM[1]);
    const parsed = await readBody(request); const p = parsed.body || {};
    const action = str(p.action, 20); const note = str(p.note, 400);
    const req = await env.DB.prepare('SELECT * FROM business_requests WHERE id = ?').bind(id).first();
    if (!req) return ok({ error: 'not_found' }, 404);
    const ts = now();
    if (action === 'approve') {
      const type = BIZ_KINDS.includes(p.business_type) ? p.business_type : (BIZ_KINDS.includes(req.type) ? req.type : 'ret');
      let owner = req.owner_user_id || '';
      if (!owner && req.phone) { const u = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(str(req.phone, 30)).first(); if (u) owner = u.id; }
      const bid = 'b' + ts.toString(36) + Math.random().toString(36).slice(2, 5);
      await env.DB.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at,description,phone,verified,reviewed_at,submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(bid, type, req.name_ar, req.name_en || req.name_ar, req.city || 'tri', owner || null, 'active', ts, req.description || '', req.phone || '', 1, ts, ts).run();
      if (owner) { try { await ID.ensureRole(env, owner, type === 'hb' ? 'HOME_BUSINESS_OWNER' : 'BUSINESS_OWNER', admin.email); } catch (e) {} }
      await env.DB.prepare("UPDATE business_requests SET status='approved', review_note=?, reviewed_at=?, reviewed_by=?, business_id=? WHERE id=?").bind(note, ts, admin.email, bid, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'business_request_approved', 'business_request', id, req.status, 'approved:' + bid, 'business');
      return ok({ ok: true, business_id: bid });
    }
    if (action === 'reject' || action === 'needs_info') {
      const next = action === 'reject' ? 'rejected' : 'needs_info';
      await env.DB.prepare('UPDATE business_requests SET status=?, review_note=?, reviewed_at=?, reviewed_by=? WHERE id=?').bind(next, note, ts, admin.email, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'business_request_' + next, 'business_request', id, req.status, next, 'business');
      return ok({ ok: true });
    }
    return ok({ error: 'bad_action' }, 400);
  }

  /* ---------- business profile ---------- */
  const bizProfM = path.match(/^\/api\/admin\/business\/([^/]+)\/profile$/);
  if (bizProfM && method === 'GET') {
    const id = decodeURIComponent(bizProfM[1]);
    const b = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(id).first();
    if (!b) return ok({ error: 'not_found' }, 404);
    const owner = b.owner_user_id ? await env.DB.prepare('SELECT id,name,phone,email,status,phone_verified,created_at FROM users WHERE id = ?').bind(b.owner_user_id).first() : null;
    const products = await env.DB.prepare('SELECT id,name_ar,name_en,price,available,stock FROM products WHERE business_id = ? ORDER BY sort, created_at DESC LIMIT 200').bind(id).all();
    const orders = await env.DB.prepare('SELECT id,status,total,payment_status,created_at FROM customer_orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 20').bind(id).all();
    const areas = await env.DB.prepare('SELECT * FROM business_service_areas WHERE business_id = ? ORDER BY created_at DESC').bind(id).all();
    const docs = await env.DB.prepare('SELECT id,type,status,url,note,created_at FROM business_documents WHERE business_id = ? ORDER BY created_at DESC LIMIT 50').bind(id).all();
    const staff = await env.DB.prepare('SELECT bm.id, bm.user_id, bm.position, bm.status, u.name, u.phone, u.email FROM business_members bm LEFT JOIN users u ON u.id = bm.user_id WHERE bm.business_id = ? LIMIT 100').bind(id).all();
    const rev = await env.DB.prepare("SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS gross, COALESCE(SUM(commission),0) AS commission FROM customer_orders WHERE store_id = ? AND status='delivered'").bind(id).first();
    const stats = { delivered_orders: Number(rev && rev.orders) || 0, gross: Number(rev && rev.gross) || 0, commission: Number(rev && rev.commission) || 0, rating: Number(b.rating) || 0 };
    return ok({ business: b, owner, products: products.results || [], orders: orders.results || [], service_areas: areas.results || [], documents: docs.results || [], staff: staff.results || [], stats });
  }

  const bizRevM = path.match(/^\/api\/admin\/business\/([^/]+)\/review$/);
  if (bizRevM && method === 'POST') {
    const id = decodeURIComponent(bizRevM[1]);
    const parsed = await readBody(request); const p = parsed.body || {};
    const action = str(p.action, 20); const reason = str(p.reason, 400);
    const b = await env.DB.prepare('SELECT id, status FROM businesses WHERE id = ?').bind(id).first();
    if (!b) return ok({ error: 'not_found' }, 404);
    const map = { approve: 'active', reactivate: 'active', suspend: 'suspended', needs_info: 'needs_info', reject: 'rejected' };
    const next = map[action];
    if (!next && action !== 'approve') return ok({ error: 'bad_action' }, 400);
    const ts = now();
    await env.DB.prepare('UPDATE businesses SET status=?, review_note=?, rejection_reason=?, reviewed_at=?, verified=CASE WHEN ? = ? THEN 1 ELSE verified END WHERE id=?').bind(next, reason || null, action === 'reject' ? reason : null, ts, next, 'active', id).run();
    await ID.identityAudit(env, 'admin', admin.email, 'business_' + action, 'business', id, b.status, next, 'business');
    return ok({ ok: true, status: next });
  }

  const bizOpsM = path.match(/^\/api\/admin\/business\/([^/]+)\/ops$/);
  if (bizOpsM && method === 'POST') {
    const id = decodeURIComponent(bizOpsM[1]);
    const parsed = await readBody(request); const p = parsed.body || {};
    const b = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(id).first();
    if (!b) return ok({ error: 'not_found' }, 404);
    const sets = []; const binds = [];
    if (p.commission_pct !== undefined) { const v = (p.commission_pct === null || p.commission_pct === '') ? null : intIn(p.commission_pct, 0, 100); sets.push('commission_pct = ?'); binds.push(v); }
    if (p.daily_capacity !== undefined) { const v = (p.daily_capacity === null || p.daily_capacity === '') ? null : intIn(p.daily_capacity, 0, 100000); sets.push('daily_capacity = ?'); binds.push(v); }
    if (p.prep_time_min !== undefined) { const v = intIn(p.prep_time_min, 0, 10000); if (v !== null) { sets.push('prep_time_min = ?'); binds.push(v); } }
    if (p.eta !== undefined) { sets.push('eta = ?'); binds.push(str(p.eta, 20)); }
    if (p.delivery_fee !== undefined) { const v = intIn(p.delivery_fee, 0, 1000000); if (v !== null) { sets.push('delivery_fee = ?'); binds.push(v); } }
    if (p.is_open !== undefined) { sets.push('is_open = ?'); binds.push(p.is_open ? 1 : 0); }
    if (p.orders_open !== undefined) { sets.push('orders_open = ?'); binds.push(p.orders_open ? 1 : 0); }
    if (p.description !== undefined) { sets.push('description = ?'); binds.push(str(p.description, 1000)); }
    if (p.cover_url !== undefined) { sets.push('cover_url = ?'); binds.push(str(p.cover_url, 500)); }
    if (p.category !== undefined) { sets.push('category = ?'); binds.push(str(p.category, 60)); }
    if (p.logo_url !== undefined) { sets.push('logo_url = ?'); binds.push(str(p.logo_url, 500)); }
    if (!sets.length) return ok({ error: 'nothing_to_update' }, 400);
    binds.push(id);
    await env.DB.prepare('UPDATE businesses SET ' + sets.join(', ') + ' WHERE id = ?').bind(...binds).run();
    await ID.identityAudit(env, 'admin', admin.email, 'business_ops_updated', 'business', id, JSON.stringify({ commission_pct: b.commission_pct, daily_capacity: b.daily_capacity, prep_time_min: b.prep_time_min, is_open: b.is_open, orders_open: b.orders_open }), JSON.stringify(p).slice(0, 1000), 'business');
    const fresh = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(id).first();
    return ok({ ok: true, business: fresh });
  }

  const saM = path.match(/^\/api\/admin\/business\/([^/]+)\/service-areas$/);
  if (saM && method === 'POST') {
    const bid = decodeURIComponent(saM[1]);
    const parsed = await readBody(request); const p = parsed.body || {};
    const b = await env.DB.prepare('SELECT id FROM businesses WHERE id = ?').bind(bid).first();
    if (!b) return ok({ error: 'not_found' }, 404);
    const id = 'sa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    await env.DB.prepare('INSERT INTO business_service_areas (id,business_id,city,area,fee,created_at) VALUES (?,?,?,?,?,?)').bind(id, bid, str(p.city, 30), str(p.area, 80), intIn(p.fee, 0, 1000000) || 0, now()).run();
    return ok({ ok: true, id });
  }
  const saDelM = path.match(/^\/api\/admin\/business\/service-areas\/([^/]+)$/);
  if (saDelM && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM business_service_areas WHERE id = ?').bind(decodeURIComponent(saDelM[1])).run();
    return ok({ ok: true });
  }

  /* ---------- Smart Shopper ---------- */
  const SMART_STATUSES = ['new', 'assigned', 'quoted', 'approved', 'purchased', 'delivering', 'delivered', 'cancelled', 'disputed'];
  if (method === 'GET' && path === '/api/admin/smart/orders') {
    const st = url.searchParams.get('status') || '';
    const q = str(url.searchParams.get('q') || '', 60);
    const where = []; const binds = [];
    if (st && SMART_STATUSES.includes(st)) { where.push('o.status = ?'); binds.push(st); }
    if (q) { where.push('(o.customer_name LIKE ? OR o.customer_phone LIKE ? OR o.id LIKE ? OR o.list_text LIKE ?)'); const like = '%' + q + '%'; binds.push(like, like, like, like); }
    const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const sql = 'SELECT o.*, (SELECT COUNT(*) FROM shopping_quotes q WHERE q.order_id = o.id) AS quote_count FROM smart_shopper_orders o' + w + ' ORDER BY o.created_at DESC LIMIT 300';
    const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
    const counts = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM smart_shopper_orders GROUP BY status').all();
    return ok({ orders: rows.results || [], counts: counts.results || [] });
  }
  if (method === 'POST' && path === '/api/admin/smart/orders') {
    const parsed = await readBody(request); const p = parsed.body || {};
    const listText = str(p.list_text, 4000);
    if (!listText && !str(p.list_image_url, 500)) return ok({ error: 'list_required' }, 400);
    const id = 'sso_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const ts = now();
    await env.DB.prepare('INSERT INTO smart_shopper_orders (id,customer_name,customer_phone,list_text,list_image_url,city,area,address_text,status,assigned_driver_id,assigned_driver_name,store_id,store_name,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, str(p.customer_name, 80), str(p.customer_phone, 30), listText, str(p.list_image_url, 500), str(p.city, 30), str(p.area, 80), str(p.address_text, 200), 'new', str(p.assigned_driver_id, 80) || null, str(p.assigned_driver_name, 80) || null, str(p.store_id, 80) || null, str(p.store_name, 120) || null, str(p.note, 500), ts, ts).run();
    await ID.identityAudit(env, 'admin', admin.email, 'smart_order_created', 'smart_order', id, null, listText.slice(0, 80), 'business');
    return ok({ ok: true, id });
  }
  const smM = path.match(/^\/api\/admin\/smart\/orders\/([^/]+)$/);
  if (smM && method === 'GET') {
    const id = decodeURIComponent(smM[1]);
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
    if (!o) return ok({ error: 'not_found' }, 404);
    const quotes = await env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? ORDER BY created_at DESC').bind(id).all();
    const receipts = await env.DB.prepare('SELECT * FROM shopping_receipts WHERE order_id = ? ORDER BY created_at DESC').bind(id).all();
    return ok({ order: o, quotes: quotes.results || [], receipts: receipts.results || [] });
  }
  const smActM = path.match(/^\/api\/admin\/smart\/orders\/([^/]+)\/(assign|status|quote|quote-review|receipt|dispute)$/);
  if (smActM && method === 'POST') {
    const id = decodeURIComponent(smActM[1]); const act = smActM[2];
    const parsed = await readBody(request); const p = parsed.body || {};
    const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first();
    if (!o) return ok({ error: 'not_found' }, 404);
    const ts = now();
    if (act === 'assign') {
      const did = str(p.driver_id, 80);
      if (!did) return ok({ error: 'driver_required' }, 400);
      const d = await env.DB.prepare('SELECT id, name, phone FROM users WHERE id = ?').bind(did).first();
      if (!d) return ok({ error: 'driver_not_found' }, 404);
      await env.DB.prepare("UPDATE smart_shopper_orders SET assigned_driver_id=?, assigned_driver_name=?, status=CASE WHEN status='new' THEN 'assigned' ELSE status END, updated_at=? WHERE id=?").bind(d.id, d.name || d.phone || '', ts, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'smart_order_assigned', 'smart_order', id, o.assigned_driver_id || null, d.id, 'business');
      return ok({ ok: true });
    }
    if (act === 'status') {
      const st = str(p.status, 20);
      if (!SMART_STATUSES.includes(st)) return ok({ error: 'bad_status' }, 400);
      await env.DB.prepare('UPDATE smart_shopper_orders SET status=?, note=COALESCE(?, note), updated_at=? WHERE id=?').bind(st, p.note !== undefined ? str(p.note, 500) : null, ts, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'smart_order_status', 'smart_order', id, o.status, st, 'business');
      return ok({ ok: true });
    }
    if (act === 'quote') {
      const items = Array.isArray(p.items) ? p.items : [];
      const subtotal = intIn(p.subtotal, 0, 100000000) || 0;
      const delivery_fee = intIn(p.delivery_fee, 0, 100000000) || 0;
      const service_fee = intIn(p.service_fee, 0, 100000000) || 0;
      const total = intIn(p.total, 0, 100000000) || (subtotal + delivery_fee + service_fee);
      const qid = 'sq_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      await env.DB.prepare('INSERT INTO shopping_quotes (id,order_id,driver_user_id,items,subtotal,delivery_fee,service_fee,total,note,status,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(qid, id, o.assigned_driver_id || null, JSON.stringify(items), subtotal, delivery_fee, service_fee, total, str(p.note, 500), 'pending', ts, ts + 24 * 60 * 60 * 1000).run();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='quoted', updated_at=? WHERE id=?").bind(ts, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'smart_quote_created', 'smart_order', id, o.status, qid, 'business');
      return ok({ ok: true, id: qid });
    }
    if (act === 'quote-review') {
      const qid = str(p.quote_id, 80); const decision = str(p.action, 20);
      const q = await env.DB.prepare('SELECT * FROM shopping_quotes WHERE id = ? AND order_id = ?').bind(qid, id).first();
      if (!q) return ok({ error: 'not_found' }, 404);
      if (decision === 'approve') {
        await env.DB.prepare("UPDATE shopping_quotes SET status='approved', approved_at=? WHERE id=?").bind(ts, qid).run();
        await env.DB.prepare("UPDATE smart_shopper_orders SET status='approved', updated_at=? WHERE id=?").bind(ts, id).run();
        await ID.identityAudit(env, 'admin', admin.email, 'smart_quote_approved', 'smart_order', id, q.status, 'approved', 'business');
      } else {
        await env.DB.prepare("UPDATE shopping_quotes SET status='rejected' WHERE id=?").bind(qid).run();
        await env.DB.prepare("UPDATE smart_shopper_orders SET status='assigned', updated_at=? WHERE id=?").bind(ts, id).run();
        await ID.identityAudit(env, 'admin', admin.email, 'smart_quote_rejected', 'smart_order', id, q.status, 'rejected', 'business');
      }
      return ok({ ok: true });
    }
    if (act === 'receipt') {
      const qid = str(p.quote_id, 80) || null;
      const finalTotal = intIn(p.final_total, 0, 100000000) || 0;
      const rid = 'sr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      await env.DB.prepare('INSERT INTO shopping_receipts (id,order_id,quote_id,final_total,receipt_url,note,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(rid, id, qid, finalTotal, str(p.receipt_url, 500), str(p.note, 500), ts, admin.email).run();
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='purchased', updated_at=? WHERE id=?").bind(ts, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'smart_receipt_recorded', 'smart_order', id, o.status, rid, 'business');
      return ok({ ok: true, id: rid });
    }
    if (act === 'dispute') {
      await env.DB.prepare("UPDATE smart_shopper_orders SET status='disputed', note=?, updated_at=? WHERE id=?").bind(str(p.note, 500), ts, id).run();
      await ID.identityAudit(env, 'admin', admin.email, 'smart_order_disputed', 'smart_order', id, o.status, 'disputed', 'business');
      return ok({ ok: true });
    }
    return ok({ error: 'bad_action' }, 400);
  }

  return ok({ error: 'not_found' }, 404);
}

export default { ensureBusinessSchema, handleBusinessApi };
