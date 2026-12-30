import { COMM_ACTIONS, ensureComm, publicVersion, publicNotifications } from './comm.js';
import * as ID from './identity.js';
import * as AC from './account.js';
import * as CO from './commerce.js';
import * as BU from './business.js';
import * as LO from './liveops.js';
import * as SM from './smart.js';
import * as ME from './merchant.js';
import * as APPCHECK from './appcheck.js';
import * as QA from './qa.js';

/* HEETLAK CONTROL — standalone admin web app (Cloudflare Worker + D1).
 * Serves the panel SPA (env.ASSETS) and a JSON API under /api/.
 * Server-side: owner auth (PBKDF2 + HttpOnly session), transitions, central audit log.
 */

const COOKIE = 'hc_sid';
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 256 * 1024;

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hashPw(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return b64(bits);
}
async function makePw(pw) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await hashPw(pw, salt) };
}
function safeEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const SEC = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

/* ---------- Resend email helper ---------- */
const RESEND_FROM_DEFAULT = 'noreply@haoma.ly';
async function sendEmail(env, opts) {
  const key = env && env.RESEND_API_KEY;
  if (!key) return { error: 'resend_not_configured' };
  const to = Array.isArray(opts.to) ? opts.to : [opts.to];
  if (!to.length || !to[0]) return { error: 'bad_to' };
  if (typeof opts.subject !== 'string' || !opts.subject.trim()) return { error: 'bad_subject' };
  const from = (typeof opts.from === 'string' && opts.from.trim()) ? opts.from.trim() : RESEND_FROM_DEFAULT;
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
    if (!r.ok) return { error: 'send_failed', detail: data };
    return { ok: true, id: data.id || null };
  } catch (e) {
    return { error: 'send_failed', detail: String(e && e.message ? e.message : e) };
  }
}
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...SEC, ...extra } });

const PAGE_SEC = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self' 'unsafe-inline' blob:; worker-src 'self' blob:; connect-src 'self' https://tile.openstreetmap.org https://admin.haoma.ly; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

/* ---------- auth helpers ---------- */
function getCookie(request, name) {
  const h = request.headers.get('cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
function makeSessionCookie(request, token, maxAgeSec) {
  const https = new URL(request.url).protocol === 'https:';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${https ? '; Secure' : ''}`;
}
async function getAdmin(request, env) {
  const token = getCookie(request, COOKIE);
  if (!token) return null;
  const th = await sha256(token);
  const row = await env.DB.prepare(
    'SELECT s.expires_at, a.id, a.name, a.email, a.phone, a.role, a.dept FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?'
  ).bind(th).first();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(th).run();
    return null;
  }
  return { id: row.id, name: row.name, email: row.email, phone: row.phone || '', role: row.role || 'owner', dept: row.dept || '' };
}
// Normalize a Libyan number so 09XXXXXXXX, +2189XXXXXXXX and 2189XXXXXXXX match.
function normAdminPhone(v) {
  let d = String(v == null ? '' : v).replace(/[\s-]/g, '');
  if (d.startsWith('+218')) d = '0' + d.slice(4);
  else if (d.startsWith('218') && d.length > 9) d = '0' + d.slice(3);
  return d;
}
function originOk(request) {
  // Browsers attest the request context: same-origin writes are safe to accept.
  const site = request.headers.get('sec-fetch-site');
  if (site === 'same-origin') return true;
  if (site && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (origin) {
    let oh;
    try { oh = new URL(origin).host.toLowerCase(); } catch { return false; }
    // Compare hosts, not schemes: TLS can terminate at a proxy in front of the Worker.
    const hosts = new Set([new URL(request.url).host.toLowerCase()]);
    const hh = request.headers.get('host');
    if (hh) hosts.add(hh.toLowerCase());
    const xf = request.headers.get('x-forwarded-host');
    if (xf) hosts.add(xf.split(',')[0].trim().toLowerCase());
    if (!hosts.has(oh)) return false;
  }
    return true;
}
function corsOrigin(request) {
  // Allow-list origins for cross-origin identity API calls.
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




/* ---------- schema ---------- */
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      pass_hash TEXT NOT NULL, salt TEXT NOT NULL, fails INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner', dept TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      image_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      priority INTEGER NOT NULL DEFAULT 0,
      start_at INTEGER,
      end_at INTEGER,
      city_id TEXT,
      focus_position TEXT NOT NULL DEFAULT 'center',
      created_at INTEGER NOT NULL,
      created_by TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'store', type TEXT NOT NULL DEFAULT 'ret', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_categories_active ON categories(active, sort)`),
  ]);
  // Seed default categories once (idempotent: only when the table is empty).
  try {
    const cc = await env.DB.prepare('SELECT COUNT(*) AS n FROM categories').first();
    if (!cc || !cc.n) {
      const cats = [
        ['rest', 'مطاعم', 'Restaurants', 'fork', 'rest', 10],
        ['cafe', 'مقاهٍ ومخابز', 'Cafés & bakeries', 'fork', 'rest', 20],
        ['phar', 'صيدليات', 'Pharmacies', 'pill', 'phar', 30],
        ['groc', 'سوبرماركت', 'Supermarket', 'bask', 'groc', 40],
        ['ret', 'متاجر متنوعة', 'Retail', 'store', 'ret', 50],
        ['hb', 'أعمال منزلية', 'Home businesses', 'home', 'hb', 60],
      ];
      for (const c of cats) {
        await env.DB.prepare('INSERT OR IGNORE INTO categories (id,name_ar,name_en,icon,type,sort,active,created_at) VALUES (?,?,?,?,?,?,1,?)').bind(c[0], c[1], c[2], c[3], c[4], c[5], Date.now()).run();
      }
    }
  } catch (e) {}
  // Backfill comm-related columns on admins (idempotent).
  for (const sql of ['ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT \'owner\'', 'ALTER TABLE admins ADD COLUMN dept TEXT NOT NULL DEFAULT \'\'', 'ALTER TABLE admins ADD COLUMN phone TEXT']) {
    try { await env.DB.prepare(sql).run(); } catch (e) { /* column may already exist */ }
  }
  try { await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_phone ON admins(phone) WHERE phone IS NOT NULL').run(); } catch (e) {}
  try { await ID.ensureIdentitySchema(env); } catch (e) { console.error('identity schema err', e && e.message); }
  try { await AC.ensureAccountSchema(env); } catch (e) { console.error('account schema err', e && e.message); }
  try { await CO.ensureCommerceSchema(env); } catch (e) { console.error('commerce schema err', e && e.message); }
  try { await LO.ensureLiveSchema(env); } catch (e) { console.error('live schema err', e && e.message); }
  try { await BU.ensureBusinessSchema(env); } catch (e) { console.error('business schema err', e && e.message); }
  try { await SM.ensureSmartSchema(env); } catch (e) { console.error('smart schema err', e && e.message); }
  try { await QA.ensureQaSchema(env); } catch (e) { console.error('qa schema err', e && e.message); }
  schemaReady = true;
}
async function countAdmins(env) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first();
  return r ? r.n : 0;
}
async function loadWs(env) {
  let r = await env.DB.prepare('SELECT data, version FROM workspace WHERE id = 1').first();
  if (!r) {
    try {
      await env.DB.prepare('INSERT OR IGNORE INTO workspace (id, data, version, updated_at) VALUES (1, ?, 1, ?)').bind(JSON.stringify(emptyWorkspace()), Date.now()).run();
      r = await env.DB.prepare('SELECT data, version FROM workspace WHERE id = 1').first();
    } catch (e) { return null; }
  }
  if (!r) return null;
  const st = JSON.parse(r.data);
  try { ensureComm(st); } catch (e) {}
  return { state: st, version: r.version };
}
async function saveWs(env, state, version) {
  await env.DB.prepare('UPDATE workspace SET data = ?, version = ?, updated_at = ? WHERE id = 1')
    .bind(JSON.stringify(state), (version || 0) + 1, Date.now()).run();
}

/* ---------- audit ---------- */
function hstr(x) {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
function addAudit(st, type, p, actor) {
  const A = st.trust.audit;
  const prev = A.length ? A[A.length - 1].hash : 'genesis';
  const e = {
    seq: A.length + 1, ts: Date.now(), type, actor,
    order: String((p && p.order) || ''), sub: p && p.sub != null ? +p.sub : null, data: (p && p.data) || {},
    prev,
  };
  e.hash = hstr(JSON.stringify([prev, e.seq, e.ts, e.type, e.actor, e.order, e.sub, e.data]));
  A.push(e);
  if (A.length > 5000) A.splice(0, A.length - 5000);
  return e;
}
function verifyAudit(st) {
  const A = st.trust.audit;
  if (!A.length) return true;
  let prev = A[0].prev, bad = 0;
  for (const e of A) {
    if (e.prev !== prev) bad++;
    const h = hstr(JSON.stringify([prev, e.seq, e.ts, e.type, e.actor, e.order, e.sub, e.data]));
    if (h !== e.hash) bad++;
    prev = e.hash;
  }
  return bad === 0;
}

/* ---------- constants ---------- */
const ROLE_KEYS = ['c', 'k', 'm', 'r', 'p', 'h', 'a'];
const BIZ_TYPES = ['rest', 'groc', 'phar', 'ret', 'hb'];
const BIZ_ROLE = { rest: 'r', groc: 'm', ret: 'm', phar: 'p', hb: 'h' };
const OUTCOMES = ['none', 'warn_courier', 'warn_merchant', 'hold_courier', 'refund_review'];
const REPORT_STATUS = ['under_review', 'resolved', 'rejected'];
const PAY_METHODS = ['cash', 'bank', 'wal', 'card', 'yusr', 'masrafi', 'mobi', 'sahara'];

function defaultSettings() {
  const pay = { cash: 1, bank: 1, wal: 1, card: 1, yusr: 1, masrafi: 1, mobi: 1, sahara: 1 };
  const c = (ar, en, base, km) => ({ ar, en, on: 1, base, km, pay: { ...pay } });
  return {
    cities: {
      tri: c('طرابلس', 'Tripoli', 3000, 700),
      ben: c('بنغازي', 'Benghazi', 3500, 800),
      mis: c('مصراتة', 'Misrata', 3000, 700),
      zaw: c('الزاوية', 'Zawiya', 3000, 700),
      sab: c('سبها', 'Sabha', 4000, 900),
    },
    mcom: 10, ccut: 80, svc: 1000,
    pc: { cash: 0, wal: 0, card: 2.5, bank: 0, yusr: 1.5, masrafi: 1.5, mobi: 1.5, sahara: 1.5 },
    trust: { fb: 'https://www.facebook.com/heetlak', rStore: 300, rCust: 500, waitMin: 20, delayMin: 60, speed: 180, accMax: 100 },
  };
}

/* ---------- legacy workspace (kept only for the comm center module) ---------- */
function emptyWorkspace() {
  return {
    meta: { demo: false, seededAt: Date.now() },
    settings: defaultSettings(),
    accounts: [], businesses: [], orders: [],
    trust: { reports: [], ratings: [], cases: [], audit: [] },
    reviews: { images: [], prescriptions: [], current: {} },
    comm: { version: { current: '0.6.0', latest: '0.6.0', updateUrl: '', checkedAt: 0 }, messages: [], notifications: [], rules: [], templates: [], signatures: [], broadcasts: [], queue: [], staff: [] },
  };
}

/* ---------- validation ---------- */
const isStr = (v, min = 0, max = 200) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const numOk = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function panelPayload(st, admin) {
  return { admin, state: st, auditValid: verifyAudit(st) };
}

/* ---------- server-side actions (comm center only; orders/products/stores use /api/admin/*) ---------- */
const ACTIONS = {};

/* ---------- register comm actions ---------- */
Object.assign(ACTIONS, COMM_ACTIONS);

/* ---------- API ---------- */
async function readBody(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > MAX_BODY) return { error: 'too_large' };
  if (!text) return { body: {} };
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'bad_request' };
    return { body };
  } catch { return { error: 'bad_request' }; }
}

const CAMPAIGN_STATUSES = ['draft', 'active', 'archived'];
const FOCUS_POSITIONS = ['center', 'top', 'bottom', 'left', 'right'];
const CAMPAIGN_CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' };

async function handleCampaigns(request, env, url, path, method) {
  await ensureSchema(env);
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CAMPAIGN_CORS });

  // Public read: active campaign for a city (no auth)
  if (method === 'GET' && path === '/api/campaigns/active') {
    const city = (url.searchParams.get('city') || '').trim() || null;
    const now = Date.now();
    let sql = "SELECT * FROM campaigns WHERE status='active' AND (start_at IS NULL OR start_at <= ?) AND (end_at IS NULL OR end_at >= ?)";
    const binds = [now, now];
    if (city) { sql += " AND (city_id IS NULL OR city_id = ?)"; binds.push(city); }
    sql += " ORDER BY priority DESC, created_at DESC LIMIT 1";
    const row = await env.DB.prepare(sql).bind(...binds).first();
    const res = json({ campaign: row || null }, 200, CAMPAIGN_CORS);
    res.headers.set('cache-control', 'public, max-age=60');
    return res;
  }

  // Admin auth required below
  const admin = await getAdmin(request, env);
  if (!admin) return json({ error: 'unauthorized' }, 401);

  // List
  if (method === 'GET' && path === '/api/campaigns') {
    const rows = await env.DB.prepare("SELECT * FROM campaigns ORDER BY created_at DESC").all();
    return json({ campaigns: rows.results || [] });
  }

  // Create
  if (method === 'POST' && path === '/api/campaigns') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body || {};
    const title = typeof p.title === 'string' ? p.title.trim() : '';
    if (title.length < 2 || title.length > 80) return json({ error: 'bad_title' }, 400);
    const img = typeof p.image === 'string' ? p.image : '';
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(img)) return json({ error: 'bad_image_type' }, 400);
    if (img.length > 280000) return json({ error: 'image_too_large' }, 400);
    const priority = (typeof p.priority === 'number' && Number.isFinite(p.priority)) ? Math.max(0, Math.min(100, Math.round(p.priority))) : 0;
    const startAt = (p.start_at === null || p.start_at === undefined || p.start_at === '') ? null : (Number.isFinite(+p.start_at) ? +p.start_at : null);
    const endAt = (p.end_at === null || p.end_at === undefined || p.end_at === '') ? null : (Number.isFinite(+p.end_at) ? +p.end_at : null);
    if (startAt !== null && endAt !== null && endAt <= startAt) return json({ error: 'bad_schedule' }, 400);
    const cityId = (p.city_id === null || p.city_id === undefined || p.city_id === '' || p.city_id === 'all') ? null : String(p.city_id);
    const focus = FOCUS_POSITIONS.includes(p.focus_position) ? p.focus_position : 'center';
    const status = CAMPAIGN_STATUSES.includes(p.status) ? p.status : 'draft';
    const id = 'cmp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await env.DB.prepare("INSERT INTO campaigns (id,title,image_url,status,priority,start_at,end_at,city_id,focus_position,created_at,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, title, img, status, priority, startAt, endAt, cityId, focus, Date.now(), admin.email).run();
    addAudit ? null : null;
    return json({ ok: true, id });
  }

  // Update (title, priority, schedule, city, focus, status)
  const m = path.match(/^\/api\/campaigns\/([^/]+)$/);
  if (m && method === 'PUT') {
    const id = decodeURIComponent(m[1]);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body || {};
    const row = await env.DB.prepare("SELECT * FROM campaigns WHERE id=?").bind(id).first();
    if (!row) return json({ error: 'not_found' }, 404);
    const title = (typeof p.title === 'string' && p.title.trim().length >= 2) ? p.title.trim() : row.title;
    const priority = (typeof p.priority === 'number' && Number.isFinite(p.priority)) ? Math.max(0, Math.min(100, Math.round(p.priority))) : row.priority;
    const startAt = (p.start_at === undefined) ? row.start_at : ((p.start_at === null || p.start_at === '') ? null : (Number.isFinite(+p.start_at) ? +p.start_at : row.start_at));
    const endAt = (p.end_at === undefined) ? row.end_at : ((p.end_at === null || p.end_at === '') ? null : (Number.isFinite(+p.end_at) ? +p.end_at : row.end_at));
    if (startAt !== null && endAt !== null && endAt <= startAt) return json({ error: 'bad_schedule' }, 400);
    const cityId = (p.city_id === undefined) ? row.city_id : ((p.city_id === null || p.city_id === '' || p.city_id === 'all') ? null : String(p.city_id));
    const focus = (p.focus_position === undefined) ? row.focus_position : (FOCUS_POSITIONS.includes(p.focus_position) ? p.focus_position : row.focus_position);
    const status = (p.status === undefined) ? row.status : (CAMPAIGN_STATUSES.includes(p.status) ? p.status : row.status);
    let img = row.image_url;
    if (typeof p.image === 'string' && p.image.length) {
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(p.image)) return json({ error: 'bad_image_type' }, 400);
      if (p.image.length > 280000) return json({ error: 'image_too_large' }, 400);
      img = p.image;
    }
    await env.DB.prepare("UPDATE campaigns SET title=?, image_url=?, status=?, priority=?, start_at=?, end_at=?, city_id=?, focus_position=? WHERE id=?")
      .bind(title, img, status, priority, startAt, endAt, cityId, focus, id).run();
    return json({ ok: true });
  }

  // Status toggle (activate/deactivate/archive) via POST .../status
  const ms = path.match(/^\/api\/campaigns\/([^/]+)\/status$/);
  if (ms && method === 'POST') {
    const id = decodeURIComponent(ms[1]);
    const parsed = await readBody(request);
    const p = (parsed.body) || {};
    const status = CAMPAIGN_STATUSES.includes(p.status) ? p.status : null;
    if (!status) return json({ error: 'bad_status' }, 400);
    const row = await env.DB.prepare("SELECT id FROM campaigns WHERE id=?").bind(id).first();
    if (!row) return json({ error: 'not_found' }, 404);
    await env.DB.prepare("UPDATE campaigns SET status=? WHERE id=?").bind(status, id).run();
    return json({ ok: true });
  }

  // Delete
  if (m && method === 'DELETE') {
    const id = decodeURIComponent(m[1]);
    await env.DB.prepare("DELETE FROM campaigns WHERE id=?").bind(id).run();
    return json({ ok: true });
  }

  return json({ error: 'not_found' }, 404);
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();
  // Optional App Check verification (opt-in via env.APP_CHECK_ENFORCE='1').
  try {
    const ac = await APPCHECK.verifyAppCheck(request, env);
    if (ac && ac.enforced && !ac.ok) {
      return json({ error: 'app_check_failed', detail: ac.error }, 401);
    }
  } catch (e) {}
  await ensureSchema(env);


  // HEETLAK LIVE command center API (live state, alerts, zones, history, smart dispatch).
  try {
    const liveRes = await LO.handleLiveOpsApi(request, env, url, path, method);
    if (liveRes) return liveRes;
  } catch (e) {
    console.error('live ops api err', e && e.message);
    return json({ error: 'server_error' }, 500);
  }

  // Smart Shopper customer/driver API (exclusive driver pool, privacy).
  try {
    const smartRes = await SM.handleSmartApi(request, env, url, path, method);
    if (smartRes) return smartRes;
  } catch (e) {
    console.error('smart api err', e && e.message);
    return json({ error: 'server_error' }, 500);
  }

  // Merchant operations API (server-enforced RBAC + order workflow).
  try {
    const merRes = await ME.handleMerchantApi(request, env, url, path, method);
    if (merRes) return merRes;
  } catch (e) {
    console.error('merchant api err', e && e.message);
    return json({ error: 'server_error' }, 500);
  }

  // Unified business management (stores, home businesses, onboarding, Smart Shopper).
  try {
    const bizRes = await BU.handleBusinessApi(request, env, url, path, method);
    if (bizRes) return bizRes;
  } catch (e) {
    console.error('business api err', e && e.message);
    return json({ error: 'server_error' }, 500);
  }

  // Commerce core: catalog, server-priced orders, notifications, admin orders/stores/products/drivers.
  try {
    const commRes = await CO.handleCommerceApi(request, env, url, path, method);
    if (commRes) return commRes;
  } catch (e) {
    console.error('commerce api err', e && e.message);
    return json({ error: 'server_error' }, 500);
  }

  // Customer Account Center API (same Worker + D1 as identity).
  try {
    const acctRes = await AC.handleAccountApi(request, env, url, path, method);
    if (acctRes) return acctRes;
  } catch (e) {
    console.error('account api err', e && e.message);
    return json({ error: 'server_error' }, 500);
  }

  // CORS preflight for identity and public categories endpoints (cross-origin web app)
  if (method === 'OPTIONS' && (path.startsWith('/api/auth/') || path.startsWith('/api/categories'))) {
    const origin = corsOrigin(request);
    return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
      'vary': 'origin',
    } });
  }

  // Public: active categories for the customer app
  if (method === 'GET' && path === '/api/categories') {
    const rows = await env.DB.prepare('SELECT id,name_ar,name_en,icon,type,sort FROM categories WHERE active = 1 ORDER BY sort ASC, id ASC').all();
    return json({ categories: rows.results || [] }, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Admin: categories management
  if (method === 'GET' && path === '/api/categories/all') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const rows = await env.DB.prepare('SELECT id,name_ar,name_en,icon,type,sort,active FROM categories ORDER BY sort ASC, id ASC').all();
    return json({ categories: rows.results || [] });
  }
  if (method === 'POST' && path === '/api/categories') {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const id = typeof p.id === 'string' ? p.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
    const name_ar = typeof p.name_ar === 'string' ? p.name_ar.trim() : '';
    const name_en = typeof p.name_en === 'string' && p.name_en.trim() ? p.name_en.trim() : name_ar;
    const icon = typeof p.icon === 'string' && p.icon.trim() ? p.icon.trim() : 'store';
    const type = typeof p.type === 'string' && p.type.trim() ? p.type.trim() : 'ret';
    const sort = Number.isFinite(+p.sort) ? +p.sort : 0;
    if (!id || name_ar.length < 2) return json({ error: 'bad_request' }, 400);
    try {
      await env.DB.prepare('INSERT INTO categories (id,name_ar,name_en,icon,type,sort,active,created_at) VALUES (?,?,?,?,?,?,1,?)').bind(id, name_ar, name_en, icon, type, sort, Date.now()).run();
    } catch (e) { return json({ error: 'exists' }, 409); }
    return json({ ok: true, id });
  }
  const catm = path.match(/^\/api\/categories\/([^/]+)$/);
  if (catm && (method === 'PUT' || method === 'DELETE')) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const id = decodeURIComponent(catm[1]);
    const cur = await env.DB.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first();
    if (!cur) return json({ error: 'not_found' }, 404);
    if (method === 'DELETE') {
      await env.DB.prepare('UPDATE categories SET active = 0 WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const name_ar = typeof p.name_ar === 'string' ? p.name_ar.trim() : cur.name_ar;
    const name_en = typeof p.name_en === 'string' ? p.name_en.trim() : cur.name_en;
    const icon = typeof p.icon === 'string' ? p.icon.trim() : cur.icon;
    const type = typeof p.type === 'string' ? p.type.trim() : cur.type;
    const sort = Number.isFinite(+p.sort) ? +p.sort : cur.sort;
    const active = (p.active === 0 || p.active === 1) ? p.active : cur.active;
    await env.DB.prepare('UPDATE categories SET name_ar=?,name_en=?,icon=?,type=?,sort=?,active=? WHERE id=?').bind(name_ar, name_en, icon, type, sort, active, id).run();
    return json({ ok: true });
  }

  // Early public endpoint: inbound email webhook (no auth)
  if (method === 'POST' && path === '/api/comm/inbound/email') {
    const secret = env.COMM_WEBHOOK_SECRET || '';
    if (secret) {
      const h = request.headers.get('x-comm-secret') || '';
      if (h !== secret) return json({ error: 'forbidden' }, 403);
    }
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body || {};
    const ws = await loadWs(env);
    if (!ws) return json({ error: 'not_ready' }, 409);
    ensureComm(ws.state);
    const { COMM_ACTIONS } = await import('./comm.js');
    const r = COMM_ACTIONS.commReceiveMessage(ws.state, {
      from: { type: 'email', id: p.from || '', name: p.fromName || p.from || '', phone: '', email: p.from || '' },
      subject: p.subject, body: p.text || p.html || '', category: p.category || 'general',
      orderId: p.orderId, threadId: p.threadId, idempotencyKey: p.idempotencyKey || p.messageId,
    }, null);
    if (r && r.error) return json({ error: r.error }, 400);
    await saveWs(env, ws.state, ws.version);
    return json({ ok: true, ...(r && r.extra ? r.extra : {}) });
  }

  // Comm Center endpoints (early, so POSTs are not swallowed by the auth-required POST block)
  if (method === 'GET' && path === '/api/comm/version') {
    const ws = await loadWs(env);
    if (!ws) return json({ version: { current: '0.6.0', latest: '0.6.0', updateUrl: '', checkedAt: 0 } });
    ensureComm(ws.state);
    return json({ version: ws.state.comm.version });
  }
  if (method === 'GET' && path === '/api/comm/notifications') {
    const ws = await loadWs(env);
    if (!ws) return json({ notifications: [] });
    ensureComm(ws.state);
    const role = (url.searchParams.get('role') || '').trim();
    const { publicNotifications } = await import('./comm.js');
    return json({ notifications: publicNotifications(ws.state, role) });
  }
  if (method === 'POST' && path === '/api/comm/process') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner') return json({ error: 'forbidden' }, 403);
    const ws = await loadWs(env);
    if (!ws) return json({ error: 'not_ready' }, 409);
    ensureComm(ws.state);
    const { COMM_ACTIONS } = await import('./comm.js');
    await COMM_ACTIONS.commProcessQueue(ws.state, {}, admin, env);
    await saveWs(env, ws.state, ws.version);
    return json({ ok: true });
  }
  if (path === '/api/comm/mailboxes') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (method === 'GET') {
      const ws = await loadWs(env);
      if (!ws) return json({ error: 'not_ready' }, 409);
      ensureComm(ws.state);
      return json({ mailboxes: ws.state.comm.mailboxes || [] });
    }
  }
  if (path === '/api/comm/staff') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner') return json({ error: 'forbidden' }, 403);
    if (method === 'GET') {
      const rows = await env.DB.prepare('SELECT id, name, email, phone, role, dept, created_at FROM admins ORDER BY created_at').all();
      return json({ staff: rows.results || [] });
    }
    if (method === 'POST') {
      if (!originOk(request)) return json({ error: 'forbidden' }, 403);
      const parsed = await readBody(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
      const p = parsed.body || {};
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      const email = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
      const phone = normAdminPhone(p.phone);
      const password = typeof p.password === 'string' ? p.password : '';
      const role = typeof p.role === 'string' ? p.role : 'agent';
      const dept = typeof p.dept === 'string' ? p.dept : '';
      if (name.length < 2) return json({ error: 'name_required' }, 400);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'bad_email' }, 400);
      if (phone && !/^[0-9+]{6,20}$/.test(phone)) return json({ error: 'bad_phone' }, 400);
      if (password.length < 8) return json({ error: 'weak_password' }, 400);
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 100000, hash: 'SHA-256' }, key, 256);
      const hash = b64(bits);
      const id = 's' + Date.now().toString(36);
      try {
        await env.DB.prepare('INSERT INTO admins (id, name, email, phone, pass_hash, salt, fails, locked_until, created_at, role, dept) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)')
          .bind(id, name, email, phone || null, hash, salt, Date.now(), role, dept).run();
      } catch (e) { return json({ error: 'email_taken' }, 409); }
      return json({ ok: true, id });
    }
  }
  const dm = path.match(/^\/api\/comm\/staff\/([^/]+)$/);
  if (dm && method === 'DELETE') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner') return json({ error: 'forbidden' }, 403);
    const id = decodeURIComponent(dm[1]);
    const row = await env.DB.prepare('SELECT role FROM admins WHERE id = ?').bind(id).first();
    if (!row) return json({ error: 'not_found' }, 404);
    if (row.role === 'owner') return json({ error: 'cannot_delete_owner' }, 400);
    await env.DB.prepare('DELETE FROM sessions WHERE admin_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM admins WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }

  if (path.startsWith('/api/campaigns')) {
    return await handleCampaigns(request, env, url, path, method);
  }

  /* ---------- Unified Identity endpoints ---------- */
  // Public: customer registration
  if (method === 'POST' && path === '/api/auth/register') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body || {};
    const r = await ID.register(env, p);
    if (r && r.error) return json({ error: r.error, detail: r.detail }, 400);
    // create session
    const token = await ID.createSession(env, request, r.userId, 'CUSTOMER');
    return json({ ok: true, userId: r.userId, haomaId: r.haomaId }, 200, { 'set-cookie': ID.makeSessionCookie(request, token, 30*24*60*60, 'hi_sid', 'None'), 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Public: customer login
  if (method === 'POST' && path === '/api/auth/login') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body || {};
    const phone = (typeof p.phone === 'string' && p.phone.trim()) ? p.phone.trim() : (typeof p.email === 'string' ? p.email.trim() : (typeof p.identifier === 'string' ? p.identifier.trim() : ''));
    const password = typeof p.password === 'string' ? p.password : '';
    const isEm = ID.isEmail ? ID.isEmail(phone) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(phone);
    const tkey = 'login:' + (isEm ? phone.toLowerCase() : (ID.normalizePhone ? ID.normalizePhone(phone) : phone));
    const tc = await ID.throttleCheck(env, tkey);
    if (tc && tc.error === 'locked') return json({ error: 'locked', retry: tc.retry }, 429, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    const r = await ID.login(env, phone, password);
    if (r && r.error) {
      const tf = await ID.throttleFail(env, tkey, 5, 10 * 60 * 1000);
      return json({ error: tf.locked ? 'locked' : r.error, retry: tf.retry || undefined }, tf.locked ? 429 : 401, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    }
    await ID.throttleClear(env, tkey);
    const roles = await ID.activeRoles(env, r.user.id);
    const activeRole = roles.includes('SYSTEM_OWNER') ? 'SYSTEM_OWNER' : roles.find((x) => x !== 'CUSTOMER') || 'CUSTOMER';
    const token = await ID.createSession(env, request, r.user.id, activeRole);
    return json({ ok: true, user: { id: r.user.id, haomaId: r.user.haoma_id, phone: r.user.phone, name: r.user.name } }, 200, { 'set-cookie': ID.makeSessionCookie(request, token, 30*24*60*60, 'hi_sid', 'None'), 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Public: send OTP
  if (method === 'POST' && path === '/api/auth/send-otp') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
    const email = typeof p.email === 'string' ? p.email.trim() : '';
    const purpose = typeof p.purpose === 'string' ? p.purpose.trim() : 'registration';
    const identifier = phone || email;
    if (!identifier) return json({ error: 'bad_phone' }, 400);
    const tc = await ID.throttleCheck(env, 'otp:' + identifier + ':' + purpose);
    if (tc && tc.error === 'locked') return json({ error: 'locked', retry: tc.retry }, 429, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    const tf = await ID.throttleFail(env, 'otp:' + identifier + ':' + purpose, 6, 10 * 60 * 1000);
    if (tf.locked) return json({ error: 'locked', retry: tf.retry }, 429, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    const r = await ID.sendOtp(env, identifier, purpose, email);
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Public: verify OTP
  if (method === 'POST' && path === '/api/auth/verify-phone') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
    const email = typeof p.email === 'string' ? p.email.trim() : '';
    const code = typeof p.code === 'string' ? p.code.trim() : '';
    const purpose = typeof p.purpose === 'string' ? p.purpose.trim() : 'registration';
    const identifier = phone || email;
    const r = await ID.verifyOtp(env, identifier, code, purpose);
    if (r && r.error) return json({ error: r.error }, 400, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Public: forgot password (send OTP)
  if (method === 'POST' && path === '/api/auth/forgot-password') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const identifier = (typeof p.phone === 'string' && p.phone.trim()) ? p.phone.trim() : (typeof p.email === 'string' ? p.email.trim() : (typeof p.identifier === 'string' ? p.identifier.trim() : ''));
    if (!identifier) return json({ error: 'bad_phone' }, 400);
    const r = await ID.forgotPassword(env, identifier);
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Public: reset password with OTP
  if (method === 'POST' && path === '/api/auth/reset-password') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
    const email = typeof p.email === 'string' ? p.email.trim() : '';
    const code = typeof p.code === 'string' ? p.code.trim() : '';
    const newPassword = typeof p.newPassword === 'string' ? p.newPassword : (typeof p.password === 'string' ? p.password : '');
    const identifier = phone || email;
    const r = await ID.resetPassword(env, identifier, code, newPassword);
    if (r && r.error) return json({ error: r.error }, 400, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Authenticated: change password
  if (method === 'POST' && path === '/api/auth/change-password') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const currentPassword = typeof p.currentPassword === 'string' ? p.currentPassword : (typeof p.oldPassword === 'string' ? p.oldPassword : '');
    const newPassword = typeof p.newPassword === 'string' ? p.newPassword : (typeof p.password === 'string' ? p.password : '');
    const r = await ID.changePassword(env, session, currentPassword, newPassword);
    if (r && r.error) return json({ error: r.error }, 400, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Customer session: me
  if (method === 'GET' && path === '/api/auth/me') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    const r = await ID.me(env, session);
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Customer session: switch role
  if (method === 'POST' && path === '/api/auth/switch-role') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const role = typeof p.role === 'string' ? p.role.trim().toUpperCase() : '';
    const r = await ID.switchRole(env, session, role);
    if (r && r.error) return json({ error: r.error }, 400, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Customer session: logout
  if (method === 'POST' && path === '/api/auth/logout') {
    const session = await ID.getIdentitySession(request, env);
    if (session) {
      await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE token_hash = ?').bind(Date.now(), session.tokenHash).run();
      try { await env.DB.prepare('UPDATE push_subscriptions SET revoked_at = ? WHERE user_id = ?').bind(Date.now(), session.userId).run(); } catch (e) {}
    }
    return json({ ok: true }, 200, { 'set-cookie': ID.makeSessionCookie(request, '', 0, 'hi_sid', 'None'), 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }

  // Admin-gated: list users
  if (method === 'GET' && path === '/api/users') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const qs = (new URL(request.url)).searchParams;
    const r = await ID.listUsers(env, {
      search: qs.get('search') || '',
      role: qs.get('role') || '',
      status: qs.get('status') || '',
      sort: qs.get('sort') || 'created_at',
      order: qs.get('order') || 'desc',
      limit: qs.get('limit') || 20,
      offset: qs.get('offset') || 0,
    });
    return json(r);
  }
  // Admin-gated: get user
  const um = path.match(/^\/api\/users\/([^/]+)$/);
  if (method === 'GET' && um) {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const u = await ID.getUser(env, decodeURIComponent(um[1]));
    if (!u) return json({ error: 'not_found' }, 404);
    return json(u);
  }
  // Admin-gated: set user role
  const urm = path.match(/^\/api\/users\/([^/]+)\/roles$/);
  if (method === 'POST' && urm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const role = typeof p.role === 'string' ? p.role.trim().toUpperCase() : '';
    const action = typeof p.action === 'string' ? p.action.trim() : 'grant';
    const reason = typeof p.reason === 'string' ? p.reason : '';
    const r = await ID.setUserRole(env, admin.email, decodeURIComponent(urm[1]), role, action, reason);
    if (r && r.error) return json({ error: r.error }, 400);
    // if revoking/suspending a role, revoke sessions so access stops
    if (action === 'revoke' || action === 'suspend') {
      await ID.revokeSessions(env, decodeURIComponent(urm[1]));
    }
    return json({ ok: true, ...(r && r.extra ? r.extra : {}) });
  }
  // Admin-gated: roles list
  if (method === 'GET' && path === '/api/roles') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const rows = await env.DB.prepare('SELECT * FROM roles ORDER BY code').all();
    return json({ roles: rows.results || [] });
  }
  if (method === 'GET' && path === '/api/permissions') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const rows = await env.DB.prepare('SELECT * FROM permissions ORDER BY code').all();
    return json({ permissions: rows.results || [] });
  }
  const rpm = path.match(/^\/api\/roles\/([^/]+)\/permissions$/);
  if (method === 'GET' && rpm) {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const code = decodeURIComponent(rpm[1]);
    const rows = await env.DB.prepare('SELECT permission_code FROM role_permissions WHERE role_code = ?').bind(code).all();
    return json({ role: code, permissions: (rows.results || []).map((r) => r.permission_code) });
  }
  if (method === 'PUT' && rpm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const code = decodeURIComponent(rpm[1]);
    const perms = Array.isArray(p.permissions) ? p.permissions : [];
    await env.DB.prepare('DELETE FROM role_permissions WHERE role_code = ?').bind(code).run();
    for (const perm of perms) {
      try { await env.DB.prepare('INSERT INTO role_permissions (role_code,permission_code) VALUES (?,?)').bind(code, perm).run(); } catch (e) {}
    }
    await ID.identityAudit(env, 'admin', admin.email, 'role_permissions_updated', 'role', code, null, JSON.stringify(perms), '');
    return json({ ok: true });
  }

  // Identity businesses/stores/members/invitations/audit
  if (method === 'GET' && path === '/api/businesses') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const search = (new URL(request.url)).searchParams.get('search') || '';
    const businesses = await ID.listBusinesses(env, { search });
    return json({ businesses });
  }
  const bm = path.match(/^\/api\/businesses\/([^/]+)$/);
  if (method === 'GET' && bm) {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const r = await ID.getBusiness(env, decodeURIComponent(bm[1]));
    if (!r) return json({ error: 'not_found' }, 404);
    return json(r);
  }
  if (method === 'POST' && path === '/api/businesses') {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const r = await ID.createBusiness(env, parsed.body || {}, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true, id: r.id });
  }
  if (method === 'PUT' && bm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const r = await ID.updateBusiness(env, decodeURIComponent(bm[1]), parsed.body || {}, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true });
  }
  const bsm = path.match(/^\/api\/businesses\/([^/]+)\/stores$/);
  if (method === 'GET' && bsm) {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const stores = await ID.listStores(env, decodeURIComponent(bsm[1]));
    return json({ stores });
  }
  if (method === 'POST' && bsm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const body = { ...(parsed.body || {}), business_id: decodeURIComponent(bsm[1]) };
    const r = await ID.createStore(env, body, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true, id: r.id });
  }
  const bmm = path.match(/^\/api\/businesses\/([^/]+)\/members$/);
  if (method === 'GET' && bmm) {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const members = await ID.listMembers(env, { businessId: decodeURIComponent(bmm[1]) });
    return json({ members });
  }
  if (method === 'POST' && bmm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const body = { ...(parsed.body || {}), business_id: decodeURIComponent(bmm[1]) };
    const r = await ID.addMember(env, body, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true, id: r.id });
  }
  const storem = path.match(/^\/api\/stores\/([^/]+)$/);
  if (method === 'PUT' && storem) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const r = await ID.updateStore(env, decodeURIComponent(storem[1]), parsed.body || {}, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true });
  }
  const memm = path.match(/^\/api\/members\/([^/]+)$/);
  if (method === 'PUT' && memm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const r = await ID.updateMember(env, decodeURIComponent(memm[1]), parsed.body || {}, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true });
  }
  if (method === 'DELETE' && memm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const r = await ID.removeMember(env, decodeURIComponent(memm[1]), admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true });
  }
  // invitations
  if (method === 'POST' && path === '/api/invitations') {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (admin.role !== 'owner' && admin.role !== 'admin') return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const r = await ID.createInvitation(env, parsed.body || {}, admin.email);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true, id: r.id, token: r.token });
  }
  if (method === 'GET' && path === '/api/invitations') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const status = (new URL(request.url)).searchParams.get('status') || '';
    const invs = await ID.listInvitations(env, { status });
    return json({ invitations: invs });
  }
  const invm = path.match(/^\/api\/invitations\/([^/]+)\/accept$/);
  if (method === 'POST' && invm) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401);
    const r = await ID.acceptInvitation(env, decodeURIComponent(invm[1]), session.userId);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true });
  }
  const invr = path.match(/^\/api\/invitations\/([^/]+)\/reject$/);
  if (method === 'POST' && invr) {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401);
    const r = await ID.rejectInvitation(env, decodeURIComponent(invr[1]), session.userId);
    if (r && r.error) return json({ error: r.error }, 400);
    return json({ ok: true });
  }
  // user-facing: my businesses
  if (method === 'GET' && path === '/api/me/businesses') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401);
    const businesses = await ID.myBusinesses(env, session.userId);
    return json({ businesses });
  }
  // audit log
  if (method === 'GET' && path === '/api/audit') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const limit = +(new URL(request.url).searchParams.get('limit') || 200);
    const entries = await ID.listAudit(env, { limit });
    return json({ entries });
  }
  if (method === 'GET' && path === '/api/status') {
    const hasAdmin = (await countAdmins(env)) > 0;
    const admin = hasAdmin ? await getAdmin(request, env) : null;
    return json({ hasAdmin, authed: !!admin, admin, version: env.GIT_SHA || '' });
  }

  if (method === 'POST') {
    if (!originOk(request)) return json({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
    const p = parsed.body;

    if (path === '/api/setup') {
      if ((await countAdmins(env)) > 0) return json({ error: 'setup_done' }, 409);
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      const email = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
      const phone = normAdminPhone(p.phone);
      const password = typeof p.password === 'string' ? p.password : '';
      if (name.length < 2 || name.length > 60) return json({ error: 'name_required' }, 400);
      if (!EMAIL_RE.test(email) || email.length > 120) return json({ error: 'bad_email' }, 400);
      if (!phone || !/^[0-9+]{6,20}$/.test(phone)) return json({ error: 'bad_phone' }, 400);
      if (password.length < 8 || password.length > 200) return json({ error: 'weak_password' }, 400);
      const { salt, hash } = await makePw(password);
      const id = 'a' + Date.now().toString(36);
      try {
        await env.DB.prepare('INSERT INTO admins (id, name, email, phone, pass_hash, salt, fails, locked_until, created_at, role, dept) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)')
          .bind(id, name, email, phone, hash, salt, Date.now(), 'owner', '').run();
      } catch { return json({ error: 'setup_done' }, 409); }
      const st = emptyWorkspace();
      await env.DB.prepare('INSERT INTO workspace (id, data, version, updated_at) VALUES (1, ?, 1, ?)')
        .bind(JSON.stringify(st), Date.now()).run();
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const th = await sha256(token);
      await env.DB.prepare('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(th, id, Date.now(), Date.now() + SESSION_TTL).run();
      return json({ ok: true, admin: { id, name, email, phone } }, 200, { 'set-cookie': makeSessionCookie(request, token, SESSION_TTL / 1000) });
    }

    if (path === '/api/login') {
      const identRaw = typeof p.ident === 'string' && p.ident.trim() ? p.ident.trim()
        : (typeof p.email === 'string' && p.email.trim() ? p.email.trim()
          : (typeof p.phone === 'string' ? p.phone.trim() : ''));
      const password = typeof p.password === 'string' ? p.password : '';
      const byEmail = identRaw.includes('@');
      const row = byEmail
        ? await env.DB.prepare('SELECT * FROM admins WHERE email = ?').bind(identRaw.toLowerCase()).first()
        : await env.DB.prepare('SELECT * FROM admins WHERE phone = ?').bind(normAdminPhone(identRaw)).first();
      if (!row) return json({ error: 'bad_credentials' }, 401);
      const nowMs = Date.now();
      if (row.locked_until && row.locked_until > nowMs) {
        return json({ error: 'locked', retry: Math.ceil((row.locked_until - nowMs) / 1000) }, 429);
      }
      const hash = await hashPw(password, row.salt);
      if (!safeEq(hash, row.pass_hash)) {
        const fails = (row.fails || 0) + 1;
        if (fails >= 5) {
          await env.DB.prepare('UPDATE admins SET fails = 0, locked_until = ? WHERE id = ?').bind(nowMs + 60000, row.id).run();
          return json({ error: 'locked', retry: 60 }, 429);
        }
        await env.DB.prepare('UPDATE admins SET fails = ? WHERE id = ?').bind(fails, row.id).run();
        return json({ error: 'bad_credentials' }, 401);
      }
      await env.DB.prepare('UPDATE admins SET fails = 0, locked_until = 0 WHERE id = ?').bind(row.id).run();
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const th = await sha256(token);
      await env.DB.prepare('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(th, row.id, nowMs, nowMs + SESSION_TTL).run();
      return json({ ok: true, admin: { id: row.id, name: row.name, email: row.email, phone: row.phone || '', role: row.role || 'owner', dept: row.dept || '' } }, 200, { 'set-cookie': makeSessionCookie(request, token, SESSION_TTL / 1000) });
    }

    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);

    if (path === '/api/change-phone') {
      const phone = normAdminPhone(p.phone);
      const currentPassword = typeof p.currentPassword === 'string' ? p.currentPassword : '';
      if (!phone || !/^[0-9+]{6,20}$/.test(phone)) return json({ error: 'bad_phone' }, 400);
      const row = await env.DB.prepare('SELECT * FROM admins WHERE id = ?').bind(admin.id).first();
      if (!row) return json({ error: 'not_found' }, 404);
      const hash = await hashPw(currentPassword, row.salt);
      if (!safeEq(hash, row.pass_hash)) return json({ error: 'bad_credentials' }, 401);
      const dup = await env.DB.prepare('SELECT id FROM admins WHERE phone = ? AND id <> ?').bind(phone, admin.id).first();
      if (dup) return json({ error: 'phone_taken' }, 409);
      await env.DB.prepare('UPDATE admins SET phone = ? WHERE id = ?').bind(phone, admin.id).run();
      return json({ ok: true, phone });
    }

    if (path === '/api/change-password') {
      const currentPassword = typeof p.currentPassword === 'string' ? p.currentPassword : '';
      const newPassword = typeof p.newPassword === 'string' ? p.newPassword : '';
      if (newPassword.length < 8 || newPassword.length > 200) return json({ error: 'weak_password' }, 400);
      const row = await env.DB.prepare('SELECT * FROM admins WHERE id = ?').bind(admin.id).first();
      if (!row) return json({ error: 'not_found' }, 404);
      const hash = await hashPw(currentPassword, row.salt);
      if (!safeEq(hash, row.pass_hash)) return json({ error: 'bad_credentials' }, 401);
      const { salt, hash: newHash } = await makePw(newPassword);
      await env.DB.prepare('UPDATE admins SET pass_hash = ?, salt = ?, fails = 0, locked_until = 0 WHERE id = ?').bind(newHash, salt, admin.id).run();
      return json({ ok: true });
    }

    if (path === '/api/logout') {
      const token = getCookie(request, COOKIE);
      if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
      return json({ ok: true }, 200, { 'set-cookie': makeSessionCookie(request, '', 0) });
    }

    if (path === '/api/actions') {
      const type = typeof p.action === 'string' ? p.action : '';
      const fn = Object.prototype.hasOwnProperty.call(ACTIONS, type) ? ACTIONS[type] : null;
      if (!fn) return json({ error: 'bad_request' }, 400);
      const ws = await loadWs(env);
      if (!ws) return json({ error: 'not_ready' }, 409);
      const res = (await fn(ws.state, p, admin, env)) || {};
      if (res.error) return json({ error: res.error, ...(res.extra || {}) }, 400);
      await saveWs(env, ws.state, ws.version);
      return json({ ok: true, ...(res.extra || {}), ...panelPayload(ws.state, admin) });
    }

    /* ---------- QA provisioning (test environment only; see panel/qa.js) ---------- */
    if (path.startsWith('/api/admin/qa/')) {
      if (method === 'POST' && !originOk(request)) return json({ error: 'forbidden' }, 403);
      if (env.QA_MODE !== '1') return json({ error: 'qa_disabled', detail: 'QA_MODE is not set to 1 on this Worker' }, 403);
      const key = env.QA_PROVISION_KEY ? String(env.QA_PROVISION_KEY) : '';
      if (key.length < 16) return json({ error: 'qa_key_missing', detail: 'QA_PROVISION_KEY (16+ chars) is not set' }, 403);
      if (!safeEq(request.headers.get('x-qa-key') || '', key)) return json({ error: 'forbidden' }, 403);
      const host = new URL(request.url).hostname.toLowerCase();
      const looksProd = env.ENVIRONMENT === 'production' || host === 'haoma.ly' || host.endsWith('.haoma.ly');
      if (looksProd && env.QA_ALLOW_PRODUCTION !== '1') return json({ error: 'qa_production_blocked', detail: 'This looks like production. Set QA_ALLOW_PRODUCTION=1 only after explicit approval.' }, 403);
      if (path === '/api/admin/qa/accounts' && method === 'GET') return json(await QA.listQaAccounts(env));
      if (method === 'POST' && path === '/api/admin/qa/provision') {
        const parsed = await readBody(request);
        if (parsed.error) return json({ error: parsed.error }, 400);
        const r = await QA.provisionAccounts(env, admin, parsed.body || {});
        if (r && r.error) return json({ error: r.error }, 400);
        return json(r);
      }
      if (method === 'POST' && path === '/api/admin/qa/selftest') {
        const parsed = await readBody(request);
        if (parsed.error) return json({ error: parsed.error }, 400);
        return json(await QA.qaSelfTest(env, admin, parsed.body || {}));
      }
      return json({ error: 'not_found' }, 404);
    }

    if (path === '/api/email') {
      const to = (typeof p.to === 'string') ? p.to.trim() : (Array.isArray(p.to) ? p.to : '');
      const subject = typeof p.subject === 'string' ? p.subject : '';
      const html = typeof p.html === 'string' ? p.html : '';
      const text = typeof p.text === 'string' ? p.text : '';
      const from = typeof p.from === 'string' ? p.from : '';
      const res = await sendEmail(env, { to, subject, html, text, from });
      if (res.error) return json({ error: res.error, detail: res.detail }, res.error === 'resend_not_configured' ? 503 : 400);
      return json({ ok: true, id: res.id });
    }

    return json({ error: 'not_found' }, 404);
  }

  if (method === 'GET' && path === '/api/panel') {
    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const state = await CO.buildPanelState(env, admin);
    return json({ admin, state, auditValid: true });
  }

  return json({ error: 'not_found' }, 404);
}

/* ---------- static assets ---------- */
async function handleStatic(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const url = new URL(request.url);
  const host = (url.hostname || '').toLowerCase();
  const isCustomerHost = host.startsWith('heetlak.');
  let p = url.pathname;
  let customer = isCustomerHost;
  if (customer) {
    if (!p.startsWith('/customer')) p = '/customer' + (p === '/' ? '/' : p);
  } else if (p === '/customer' || p.startsWith('/customer/')) {
    // /customer/ on admin.haoma.ly must serve the customer app, not the admin document.
    customer = true;
  }
  const prefix = customer ? '/customer' : '';
  const isAsset = /\.[a-z0-9]+$/i.test(p) && !p.endsWith('/index.html');
  let res;
  if (p === prefix + '/' || p === prefix || !isAsset) {
    // Fetch the HTML document explicitly; automatic index.html serving is disabled.
    const doc = (customer ? '/customer' : '') + '/index.html';
    res = await env.ASSETS.fetch(new Request(new URL(doc, url).toString(), { method: 'GET' }));
  } else {
    res = await env.ASSETS.fetch(new Request(new URL(p, url).toString(), { method: 'GET' }));
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(PAGE_SEC)) out.headers.set(k, v);
  // Pages must never be cached at the edge: the same Worker serves both
  // admin.haoma.ly and heetlak.haoma.ly from different HTML documents.
  if (!isAsset) {
    out.headers.set('cache-control', 'no-store, max-age=0');
    out.headers.delete('etag');
    out.headers.delete('last-modified');
  }
  return out;
}

export default {
  async fetch(request, env) {
    try {
      if (!env.DB) return json({ error: 'db_not_bound' }, 503);
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) return await handleApi(request, env);
      if (env.ASSETS) return await handleStatic(request, env);
      return new Response('Not found', { status: 404 });
    } catch (err) {
      console.error('heetlak-control error:', err && err.message ? err.message : String(err));
      return json({ error: 'server_error' }, 500);
    }
  },
  async email(message, env, ctx) {
    try {
      if (!env.DB) return;
      await ensureSchema(env);
      const ws = await loadWs(env);
      if (!ws) return;
      ensureComm(ws.state);
      const { COMM_ACTIONS } = await import('./comm.js');
      const headers = (message && message.headers) ? message.headers : new Headers();
      const subject = (typeof headers.get === 'function') ? (headers.get('subject') || '') : '';
      const from = (message && message.from) ? String(message.from) : '';
      const to = (message && message.to) ? String(message.to) : '';
      let body = '';
      try { body = await new Response(message.raw).text(); } catch (e) { body = ''; }
      const text = String(body || '').replace(/<[^>]*>/g, '').slice(0, 20000);
      const r = COMM_ACTIONS.commReceiveMessage(ws.state, {
        from: { type: 'email', id: from, name: from, phone: '', email: from },
        subject: subject || '(no subject)',
        body: text || body || '(empty)',
        category: 'general',
        mailbox: String(to || '').toLowerCase(),
        idempotencyKey: (typeof headers.get === 'function') ? (headers.get('message-id') || '') : '',
      }, null);
      if (r && r.error) return;
      await saveWs(env, ws.state, ws.version);
    } catch (e) {
      console.error('email handler error:', e && e.message ? e.message : String(e));
    }
  },
};
