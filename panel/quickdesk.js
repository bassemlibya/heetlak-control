/* HEETLAK — Quick Desk (Windows cashier assistant) backend integration.
 * Reuses existing Worker + D1 + Smart Shopper orders. No new Worker.
 * Phase 1.1: reliability and security hardening.
 */
'use strict';
import * as ID from './identity.js';
import * as CO from './commerce.js';

const now = () => Date.now();
const uid = (p) => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra || {}),
  });
}
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function readBody(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > 1 * 1024 * 1024) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > 1 * 1024 * 1024) return { error: 'too_large' };
  if (!text) return { body: {} };
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'bad_request' };
    return { body: b };
  } catch (e) { return { error: 'bad_request' }; }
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
function corsJson(request, data, status) { return json(data, status || 200, cors(request)); }
function writeOriginOk(request) {
  const site = (request.headers.get('sec-fetch-site') || '').toLowerCase();
  if (site === 'same-origin') return true;
  if (allowedOrigin(request)) return true;
  if (!request.headers.get('origin')) return true;
  return false;
}
function changesOf(r) { return (r && r.meta && typeof r.meta.changes === 'number') ? r.meta.changes : 0; }

/* ---------- error classification ---------- */
function isSchemaMissingError(e) {
  const msg = String((e && e.message) || e || '');
  return /no such (table|column)/i.test(msg);
}
function isDuplicateColumnError(e) {
  const msg = String((e && e.message) || e || '');
  return /duplicate column/i.test(msg);
}
function logDbError(ctx, e) {
  console.error('quickdesk db error [' + ctx + ']:', (e && e.message) || e);
}

/* ---------- schema ---------- */
export async function ensureQuickDeskSchema(env) {
  try {
    await env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS quick_desk_devices (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, business_id TEXT, store_id TEXT,
        device_name TEXT, platform TEXT NOT NULL DEFAULT 'windows', app TEXT NOT NULL DEFAULT 'quickdesk',
        token_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
        last_seen_at INTEGER, app_version TEXT, created_at INTEGER NOT NULL, revoked_at INTEGER)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_qd_devices_user ON quick_desk_devices(user_id, active)'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_qd_devices_biz ON quick_desk_devices(business_id, active)'),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS quick_desk_device_events (
        id TEXT PRIMARY KEY, device_id TEXT NOT NULL, event_id TEXT NOT NULL,
        order_id TEXT, type TEXT, payload TEXT, created_at INTEGER NOT NULL,
        delivered_at INTEGER, acked_at INTEGER,
        UNIQUE(device_id, event_id))`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_qd_events_device ON quick_desk_device_events(device_id, created_at)'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_qd_events_device_cursor ON quick_desk_device_events(device_id, created_at, id)'),
    ]);
  } catch (e) {
    if (!isSchemaMissingError(e)) logDbError('ensure_base_schema', e);
  }
  // alter print logs (idempotent)
  for (const sql of [
    "ALTER TABLE smart_shopper_print_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'web'",
    "ALTER TABLE smart_shopper_print_logs ADD COLUMN idempotency_key TEXT",
  ]) {
    try { await env.DB.prepare(sql).run(); }
    catch (e) { if (!isDuplicateColumnError(e) && !isSchemaMissingError(e)) logDbError('alter_print_logs', e); }
  }
  // Inspect duplicate idempotency keys before creating the unique index.
  let dupRows = [];
  try {
    const r = await env.DB.prepare("SELECT idempotency_key, COUNT(*) AS c FROM smart_shopper_print_logs WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING c > 1").all();
    dupRows = r.results || [];
  } catch (e) {
    if (!isSchemaMissingError(e)) logDbError('duplicate_key_check', e);
  }
  if (dupRows.length) {
    console.error('quickdesk migration: duplicate idempotency keys found', JSON.stringify(dupRows).slice(0, 500));
  } else {
    try {
      await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_qd_print_idem ON smart_shopper_print_logs(idempotency_key) WHERE idempotency_key IS NOT NULL').run();
    } catch (e) {
      if (!isSchemaMissingError(e)) logDbError('create_unique_print_index', e);
    }
  }
  // performance indexes
  for (const sql of [
    'CREATE INDEX IF NOT EXISTS idx_smart_orders_store_updated ON smart_shopper_orders(store_business_id, updated_at)',
    'CREATE INDEX IF NOT EXISTS idx_smart_orders_storeid_updated ON smart_shopper_orders(store_id, updated_at)',
  ]) {
    try { await env.DB.prepare(sql).run(); }
    catch (e) { if (!isSchemaMissingError(e)) logDbError('create_perf_index', e); }
  }
}

/* ---------- auth ---------- */
async function deviceFromToken(env, request) {
  const auth = request.headers.get('authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const token = m[1].trim();
  if (!token) return null;
  const hash = await sha256(token);
  try {
    const row = await env.DB.prepare('SELECT * FROM quick_desk_devices WHERE token_hash = ? AND active = 1').bind(hash).first();
    return row || null;
  } catch (e) {
    if (!isSchemaMissingError(e)) logDbError('device_from_token', e);
    return null;
  }
}

async function resolveAuth(request, env) {
  // Device-token only for operational endpoints (no user-session fallback).
  const dev = await deviceFromToken(env, request);
  if (dev && dev.active === 1) return { type: 'device', device: dev, userId: dev.user_id, businessId: dev.business_id, storeId: dev.store_id };
  return null;
}

async function canAccessBusiness(env, userId, businessId, perm) {
  if (!businessId) return null;
  try {
    const b = await env.DB.prepare('SELECT id, owner_user_id FROM businesses WHERE id = ?').bind(businessId).first();
    if (!b) return null;
    if (b.owner_user_id === userId) return { isOwner: true, businessId };
    const m = await env.DB.prepare("SELECT * FROM business_members WHERE business_id = ? AND user_id = ? AND status = 'active'").bind(businessId, userId).first();
    if (!m) return null;
    let perms = [];
    try { perms = JSON.parse(m.permissions || '[]'); } catch (e) {}
    const has = perm ? (perms.includes(perm) || perms.includes('*')) : true;
    if (!has) return null;
    return { isOwner: false, businessId, perms };
  } catch (e) {
    if (!isSchemaMissingError(e)) logDbError('can_access_business', e);
    return null;
  }
}

function userBusinessIds(env, userId) {
  return (async () => {
    const ids = new Set();
    try {
      const owned = await env.DB.prepare('SELECT id FROM businesses WHERE owner_user_id = ?').bind(userId).all();
      for (const r of (owned.results || [])) ids.add(r.id);
      const member = await env.DB.prepare("SELECT business_id, store_id FROM business_members WHERE user_id = ? AND status = 'active'").bind(userId).all();
      for (const r of (member.results || [])) { if (r.business_id) ids.add(r.business_id); if (r.store_id) ids.add(r.store_id); }
    } catch (e) {
      if (!isSchemaMissingError(e)) logDbError('user_business_ids', e);
    }
    return [...ids];
  })();
}

/* ---------- event enqueue ---------- */
export async function enqueueDeviceEvents(env, businessId, storeId, orderId, type, eventId, payload) {
  if (!businessId || !eventId) return;
  try {
    let sql = 'SELECT id FROM quick_desk_devices WHERE business_id = ? AND active = 1';
    const binds = [businessId];
    if (storeId) { sql += ' AND (store_id IS NULL OR store_id = ?)'; binds.push(storeId); }
    const devices = await env.DB.prepare(sql).bind(...binds).all();
    const ts = now();
    for (const d of (devices.results || [])) {
      try {
        await env.DB.prepare('INSERT OR IGNORE INTO quick_desk_device_events (id,device_id,event_id,order_id,type,payload,created_at) VALUES (?,?,?,?,?,?,?)')
          .bind('qe_' + uid(''), d.id, eventId, orderId || null, type || null, JSON.stringify(payload || {}), ts).run();
      } catch (e) {
        if (!isSchemaMissingError(e)) logDbError('enqueue_event', e);
      }
    }
  } catch (e) {
    if (!isSchemaMissingError(e)) logDbError('enqueue_events_query', e);
  }
}

/* ---------- retention ---------- */
function retentionMsFrom(env) {
  const n = Number(env && env.QUICKDESK_EVENT_RETENTION_MS);
  return Number.isFinite(n) && n > 0 ? n : 30 * 24 * 60 * 60 * 1000;
}
export async function pruneDeviceEvents(env, retentionMs) {
  const ms = Number.isFinite(retentionMs) && retentionMs > 0 ? retentionMs : retentionMsFrom(env);
  const cutoff = now() - ms;
  try {
    await env.DB.prepare('DELETE FROM quick_desk_device_events WHERE acked_at IS NOT NULL AND created_at < ?').bind(cutoff).run();
  } catch (e) {
    if (!isSchemaMissingError(e)) logDbError('prune_events', e);
  }
}
export const cleanupDeviceEvents = pruneDeviceEvents;

/* ---------- cursor parsing ---------- */
function parseEventCursor(url) {
  const cursorRaw = url.searchParams.get('cursor') || url.searchParams.get('next_cursor') || url.searchParams.get('after') || url.searchParams.get('since_cursor');
  if (cursorRaw) {
    try {
      const j = JSON.parse(cursorRaw);
      if (j && (j.created_at !== undefined || j.ts !== undefined || j.timestamp !== undefined)) {
        const ts = Number(j.created_at !== undefined ? j.created_at : (j.ts !== undefined ? j.ts : j.timestamp));
        if (Number.isFinite(ts)) {
          return { ts, id: j.id || j.event_id || j.last_id || null };
        }
      }
    } catch (e) {}
    const idx = cursorRaw.indexOf(':');
    if (idx > 0) {
      const ts = Number(cursorRaw.slice(0, idx));
      const id = cursorRaw.slice(idx + 1);
      if (Number.isFinite(ts)) return { ts, id: id || null };
    }
  }
  const tsKeys = ['since_ts', 'since_created_at', 'cursor_ts', 'cursor_created_at', 'created_at'];
  const idKeys = ['since_id', 'cursor_id', 'after_id', 'last_id', 'id'];
  let tsVal = null;
  for (const k of tsKeys) {
    const v = url.searchParams.get(k);
    if (v !== null) { tsVal = v; break; }
  }
  let idVal = null;
  for (const k of idKeys) {
    const v = url.searchParams.get(k);
    if (v !== null) { idVal = v; break; }
  }
  if (tsVal !== null) {
    const ts = Number(tsVal);
    if (Number.isFinite(ts)) return { ts, id: idVal };
  }
  const since = url.searchParams.get('since');
  const sinceId = url.searchParams.get('since_id') || url.searchParams.get('cursor_id') || url.searchParams.get('after_id');
  if (since !== null && since !== undefined) {
    if (String(since).includes(':')) {
      const idx2 = String(since).indexOf(':');
      const ts = Number(String(since).slice(0, idx2));
      const id = String(since).slice(idx2 + 1);
      if (Number.isFinite(ts)) return { ts, id: id || sinceId };
    }
    if (sinceId !== null) {
      const ts = Number(since);
      if (Number.isFinite(ts)) return { ts, id: sinceId };
    }
  }
  return null;
}

/* ---------- router ---------- */
export async function handleQuickDeskApi(request, env, url, path, method) {
  if (!path.startsWith('/api/quickdesk/')) return null;
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign(cors(request), {
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization',
      'access-control-max-age': '86400',
    }) });
  }
  const write = !['GET', 'HEAD'].includes(method);
  if (write && !writeOriginOk(request)) return corsJson(request, { error: 'forbidden' }, 403);

  const ok = (d, s) => corsJson(request, d, s || 200);
  const bad = (e, s) => corsJson(request, { error: e }, s || 400);

  /* ---------- register ---------- */
  if (method === 'POST' && path === '/api/quickdesk/devices/register') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return bad('unauthorized', 401);
    const parsed = await readBody(request);
    if (parsed.error) return bad(parsed.error, 400);
    const p = parsed.body || {};
    const businessId = str(p.business_id, 80);
    if (!businessId) return bad('business_required', 400);
    const access = await canAccessBusiness(env, session.userId, businessId, 'orders.read');
    if (!access) return bad('forbidden', 403);
    const deviceName = str(p.device_name, 120) || 'Quick Desk';
    const platform = str(p.platform, 40) || 'windows';
    const app = str(p.app, 40) || 'quickdesk';
    const storeId = str(p.store_id, 80) || null;
    const token = (crypto.randomUUID ? crypto.randomUUID() : uid('tok_')) + (crypto.randomUUID ? crypto.randomUUID() : uid('tok_'));
    const tokenHash = await sha256(token);
    const id = 'qd_' + uid('');
    const ts = now();
    try {
      await env.DB.prepare('INSERT INTO quick_desk_devices (id,user_id,business_id,store_id,device_name,platform,app,token_hash,active,last_seen_at,app_version,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, session.userId, businessId, storeId, deviceName, platform, app, tokenHash, 1, ts, str(p.app_version, 40) || null, ts).run();
    } catch (e) {
      if (!isSchemaMissingError(e)) logDbError('register_device', e);
      return bad('register_failed', 500);
    }
    return ok({ device_id: id, device_token: token });
  }

  /* ---------- heartbeat ---------- */
  if (method === 'POST' && path === '/api/quickdesk/devices/heartbeat') {
    const auth = await resolveAuth(request, env);
    if (!auth || auth.type !== 'device') return bad('unauthorized', 401);
    const parsed = await readBody(request);
    const p = (parsed.body) || {};
    const ts = now();
    try {
      await env.DB.prepare('UPDATE quick_desk_devices SET last_seen_at = ?, app_version = COALESCE(?, app_version) WHERE id = ?')
        .bind(ts, str(p.app_version, 40) || null, auth.device.id).run();
    } catch (e) {
      if (isSchemaMissingError(e)) { /* fallback */ }
      else { logDbError('heartbeat_update', e); return bad('server_error', 500); }
    }
    let pending = 0;
    try {
      const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM quick_desk_device_events WHERE device_id = ? AND acked_at IS NULL').bind(auth.device.id).first();
      pending = Number(r && r.n) || 0;
    } catch (e) {
      if (isSchemaMissingError(e)) pending = 0;
      else { logDbError('heartbeat_pending', e); return bad('server_error', 500); }
    }
    return ok({ ok: true, server_time: ts, pending_events: pending });
  }

  /* ---------- list devices ---------- */
  if (method === 'GET' && path === '/api/quickdesk/devices') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return bad('unauthorized', 401);
    const businessId = str(url.searchParams.get('business_id') || '', 80);
    if (!businessId) return bad('business_required', 400);
    const access = await canAccessBusiness(env, session.userId, businessId, 'orders.read');
    if (!access) return bad('forbidden', 403);
    let rows = [];
    try {
      const r = await env.DB.prepare('SELECT id,user_id,business_id,store_id,device_name,platform,app,active,last_seen_at,app_version,created_at,revoked_at FROM quick_desk_devices WHERE business_id = ? ORDER BY created_at DESC').bind(businessId).all();
      rows = r.results || [];
    } catch (e) {
      if (isSchemaMissingError(e)) rows = [];
      else { logDbError('list_devices', e); return bad('server_error', 500); }
    }
    return ok({ devices: rows });
  }

  /* ---------- revoke device ---------- */
  const revM = path.match(/^\/api\/quickdesk\/devices\/([^/]+)\/revoke$/);
  if (revM && method === 'POST') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return bad('unauthorized', 401);
    const id = decodeURIComponent(revM[1]);
    let dev = null;
    try { dev = await env.DB.prepare('SELECT * FROM quick_desk_devices WHERE id = ?').bind(id).first(); }
    catch (e) {
      if (isSchemaMissingError(e)) dev = null;
      else { logDbError('revoke_lookup', e); return bad('server_error', 500); }
    }
    if (!dev) return bad('not_found', 404);
    const isOwner = dev.user_id === session.userId;
    const access = await canAccessBusiness(env, session.userId, dev.business_id, 'orders.read');
    const isBizOwner = access && access.isOwner;
    if (!isOwner && !isBizOwner) return bad('forbidden', 403);
    const ts = now();
    try { await env.DB.prepare('UPDATE quick_desk_devices SET active = 0, revoked_at = ? WHERE id = ?').bind(ts, id).run(); }
    catch (e) {
      if (isSchemaMissingError(e)) { /* fallback */ }
      else { logDbError('revoke_update', e); return bad('server_error', 500); }
    }
    return ok({ ok: true });
  }

  /* ---------- orders list (device-scoped) ---------- */
  if (method === 'GET' && path === '/api/quickdesk/orders') {
    const auth = await resolveAuth(request, env);
    if (!auth || auth.type !== 'device') return bad('unauthorized', 401);
    let ids = auth.businessId ? [auth.businessId] : [];
    if (!ids.length) return ok({ orders: [], server_time: now() });
    const statusF = url.searchParams.get('status') || '';
    const ph = ids.map(() => '?').join(',');
    let sql = 'SELECT * FROM smart_shopper_orders WHERE (store_business_id IN (' + ph + ') OR store_id IN (' + ph + '))';
    const binds = [...ids, ...ids];
    if (statusF) { sql += ' AND status = ?'; binds.push(statusF); }
    const since = Number(url.searchParams.get('since') || 0);
    if (since > 0) { sql += ' AND updated_at > ?'; binds.push(since); }
    sql += ' ORDER BY created_at DESC LIMIT 200';
    let rows = [];
    try {
      const r = await env.DB.prepare(sql).bind(...binds).all();
      rows = r.results || [];
    } catch (e) {
      if (isSchemaMissingError(e)) rows = [];
      else { logDbError('orders_list', e); return bad('server_error', 500); }
    }
    return ok({ orders: rows, server_time: now() });
  }

  /* ---------- order detail (device-scoped) ---------- */
  const ordDetail = path.match(/^\/api\/quickdesk\/orders\/([^/]+)$/);
  if (ordDetail && method === 'GET') {
    const auth = await resolveAuth(request, env);
    if (!auth || auth.type !== 'device') return bad('unauthorized', 401);
    const id = decodeURIComponent(ordDetail[1]);
    let o = null;
    try { o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first(); }
    catch (e) {
      if (isSchemaMissingError(e)) o = null;
      else { logDbError('order_detail_lookup', e); return bad('server_error', 500); }
    }
    if (!o) return bad('not_found', 404);
    const bizId = o.store_business_id || o.store_id;
    if (auth.businessId && bizId && auth.businessId !== bizId) return bad('not_found', 404);
    let items = [], quotes = [], messages = [], payments = [], prints = [], pickup = null, offers = [];
    try {
      const [it, qu, ms, pa, pr, pk, of] = await Promise.all([
        env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(id).all(),
        env.DB.prepare('SELECT * FROM shopping_quotes WHERE order_id = ? ORDER BY created_at DESC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_order_messages WHERE order_id = ? ORDER BY created_at ASC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_payment_allocations WHERE order_id = ?').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_print_logs WHERE order_id = ? ORDER BY printed_at DESC').bind(id).all(),
        env.DB.prepare('SELECT * FROM smart_shopper_pickup_records WHERE order_id = ?').bind(id).first(),
        env.DB.prepare('SELECT * FROM rider_offers WHERE order_id = ? ORDER BY seq ASC').bind(id).all(),
      ]);
      items = it.results || []; quotes = qu.results || []; messages = ms.results || []; payments = pa.results || []; prints = pr.results || []; pickup = pk || null; offers = of.results || [];
    } catch (e) {
      if (!isSchemaMissingError(e)) logDbError('order_detail_related', e);
    }
    return ok({ order: o, items, quotes, messages, payments, prints, pickup, offers });
  }

  /* ---------- events stream (long-poll, composite cursor) ---------- */
  if (method === 'GET' && path === '/api/quickdesk/events') {
    const auth = await resolveAuth(request, env);
    if (!auth || auth.type !== 'device') return bad('unauthorized', 401);
    // best-effort retention cleanup
    try { await pruneDeviceEvents(env); } catch (e) { if (!isSchemaMissingError(e)) logDbError('retention_cleanup', e); }
    const cursor = parseEventCursor(url);
    const legacySince = Number(url.searchParams.get('since') || 0);
    const limitParam = Number(url.searchParams.get('limit') || 100);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : 100;
    const wait = url.searchParams.get('wait') === '1' || url.searchParams.get('wait') === 'true';
    const deadline = now() + (wait ? 20000 : 0);
    let events = [];
    while (true) {
      let dbErr = null;
      try {
        let sql = 'SELECT * FROM quick_desk_device_events WHERE device_id = ?';
        const binds = [auth.device.id];
        if (cursor && cursor.ts !== null && cursor.ts !== undefined && Number.isFinite(cursor.ts)) {
          if (cursor.id) {
            sql += ' AND (created_at > ? OR (created_at = ? AND id > ?))';
            binds.push(cursor.ts, cursor.ts, cursor.id);
          } else {
            sql += ' AND created_at > ?';
            binds.push(cursor.ts);
          }
        } else if (legacySince > 0) {
          sql += ' AND created_at > ?';
          binds.push(legacySince);
        }
        sql += ' ORDER BY created_at ASC, id ASC LIMIT ?';
        binds.push(limit);
        const r = await env.DB.prepare(sql).bind(...binds).all();
        events = r.results || [];
      } catch (e) {
        if (isSchemaMissingError(e)) events = [];
        else { dbErr = e; }
      }
      if (dbErr) { logDbError('events_query', dbErr); return bad('server_error', 500); }
      if (events.length > 0 || !wait || now() >= deadline) break;
      await new Promise((res) => setTimeout(res, 1000));
    }
    const last = events.length ? events[events.length - 1] : null;
    const nextCursor = last ? (last.created_at + ':' + last.id) : null;
    return ok({ events, server_time: now(), next_cursor: nextCursor, cursor: nextCursor, has_more: events.length === limit });
  }

  /* ---------- ack ---------- */
  const ackM = path.match(/^\/api\/quickdesk\/events\/([^/]+)\/ack$/);
  if (ackM && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth || auth.type !== 'device') return bad('unauthorized', 401);
    const id = decodeURIComponent(ackM[1]);
    let exists = null;
    try { exists = await env.DB.prepare('SELECT id FROM quick_desk_device_events WHERE id = ? AND device_id = ?').bind(id, auth.device.id).first(); }
    catch (e) {
      if (isSchemaMissingError(e)) exists = null;
      else { logDbError('ack_lookup', e); return bad('server_error', 500); }
    }
    if (!exists) return bad('not_found', 404);
    const ts = now();
    try {
      await env.DB.prepare('UPDATE quick_desk_device_events SET acked_at = ?, delivered_at = COALESCE(delivered_at, ?) WHERE id = ? AND device_id = ?').bind(ts, ts, id, auth.device.id).run();
    } catch (e) {
      if (isSchemaMissingError(e)) { /* fallback */ }
      else { logDbError('ack_update', e); return bad('server_error', 500); }
    }
    return ok({ ok: true });
  }

  /* ---------- idempotent print (device-scoped) ---------- */
  const printM = path.match(/^\/api\/quickdesk\/orders\/([^/]+)\/print$/);
  if (printM && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth || auth.type !== 'device') return bad('unauthorized', 401);
    const id = decodeURIComponent(printM[1]);
    let o = null;
    try { o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(id).first(); }
    catch (e) {
      if (isSchemaMissingError(e)) o = null;
      else { logDbError('print_order_lookup', e); return bad('server_error', 500); }
    }
    if (!o) return bad('not_found', 404);
    const bizId = o.store_business_id || o.store_id;
    if (auth.businessId && bizId && auth.businessId !== bizId) return bad('not_found', 404);

    const parsed = await readBody(request);
    const p = (parsed.body) || {};
    const format = str(p.format, 20) || '80mm';
    const idem = str(p.idempotency_key, 120);
    const ts = now();
    const userId = auth.userId;

    if (idem) {
      let ex = null;
      try { ex = await env.DB.prepare('SELECT * FROM smart_shopper_print_logs WHERE idempotency_key = ?').bind(idem).first(); }
      catch (e) {
        if (isSchemaMissingError(e)) ex = null;
        else { logDbError('print_idem_lookup', e); return bad('server_error', 500); }
      }
      if (ex) {
        return ok({ ok: true, print_version: ex.version, print_count: ex.version, already: true });
      }
    }

    const printVersion = (o.print_count || 0) + 1;
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO smart_shopper_print_logs (id,order_id,printed_by,printed_at,version,format,source,idempotency_key) VALUES (?,?,?,?,?,?,?,?)')
          .bind(uid('spl'), id, userId, ts, printVersion, format, 'quickdesk', idem || null),
        env.DB.prepare('UPDATE smart_shopper_orders SET print_count = print_count + 1, last_printed_at = ?, printed_by = ?, updated_at = ? WHERE id = ?')
          .bind(ts, userId, ts, id),
      ]);
    } catch (e) {
      if (idem) {
        let ex = null;
        try { ex = await env.DB.prepare('SELECT * FROM smart_shopper_print_logs WHERE idempotency_key = ?').bind(idem).first(); }
        catch (e2) { if (!isSchemaMissingError(e2)) logDbError('print_idem_recheck', e2); }
        if (ex) {
          return ok({ ok: true, print_version: ex.version, print_count: ex.version, already: true });
        }
      }
      if (!isSchemaMissingError(e)) logDbError('print_batch', e);
      return bad('print_failed', 500);
    }
    try { await ID.identityAudit(env, 'quickdesk', userId, 'printed', 'smart_order', id, o.status, o.status, 'quickdesk'); } catch (e) { logDbError('print_audit', e); }
    return ok({ ok: true, print_version: printVersion, print_count: printVersion });
  }

  return bad('not_found', 404);
}