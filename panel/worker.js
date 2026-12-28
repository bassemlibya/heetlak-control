import { COMM_ACTIONS, ensureComm, publicVersion, publicNotifications } from './comm.js';
import * as ID from './identity.js';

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
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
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
    'SELECT s.expires_at, a.id, a.name, a.email, a.role, a.dept FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?'
  ).bind(th).first();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(th).run();
    return null;
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role || 'owner', dept: row.dept || '' };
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
  ]);
  // Backfill comm-related columns on admins (idempotent).
  for (const sql of ['ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT \'owner\'', 'ALTER TABLE admins ADD COLUMN dept TEXT NOT NULL DEFAULT \'\'']) {
    try { await env.DB.prepare(sql).run(); } catch (e) { /* column may already exist */ }
  }
  try { await ID.ensureIdentitySchema(env); } catch (e) { console.error('identity schema err', e && e.message); }
  schemaReady = true;
}
async function countAdmins(env) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first();
  return r ? r.n : 0;
}
async function loadWs(env) {
  const r = await env.DB.prepare('SELECT data, version FROM workspace WHERE id = 1').first();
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

/* ---------- demo workspace ---------- */
function svgImg(c1, c2, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><circle cx="320" cy="146" r="66" fill="rgba(255,255,255,.18)"/><text x="320" y="296" font-family="sans-serif" font-weight="700" font-size="34" fill="#fff" text-anchor="middle">${label}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function buildDemo() {
  const now = Date.now(), MIN = 60000;
  const settings = defaultSettings();
  const accounts = [
    { id: 'u1', name: 'المالك', nm: 'Owner', phone: '0910000001', roles: ['c', 'a'], biz: [] },
    { id: 'u2', name: 'علي (مندوب)', nm: 'Ali (courier)', phone: '0910000002', roles: ['c', 'k'], biz: [] },
    { id: 'u3', name: 'أم سالم', nm: 'Um Salem', phone: '0910000003', roles: ['c', 'h'], biz: ['salem'] },
    { id: 'u4', name: 'مالك النخيل', nm: 'Palm Grill owner', phone: '0910000004', roles: ['c', 'r'], biz: ['palm'] },
    { id: 'u5', name: 'صيدلي الشفاء', nm: 'Shifa pharmacist', phone: '0910000005', roles: ['c', 'p'], biz: ['shifa'] },
    { id: 'u6', name: 'صاحب متجر', nm: 'Store owner', phone: '0910000006', roles: ['c', 'm'], biz: ['green', 'anaqa'] },
    { id: 'u7', name: 'سالم الفيتوري', nm: 'Salem Al-Fituri', phone: '0910000007', roles: ['c'], biz: [] },
    { id: 'u8', name: 'نور الهدى', nm: 'Nour Al-Huda', phone: '0910000008', roles: ['c'], biz: [] },
  ];
  const businesses = [
    { id: 'palm', ty: 'rest', ar: 'مشاوي النخيل', en: 'Palm Grill', city: 'tri', eta: '30–45', open: 1 },
    { id: 'green', ty: 'groc', ar: 'سوق الخضار الأخضر', en: 'Green Market', city: 'tri', eta: '30–45', open: 1 },
    { id: 'shifa', ty: 'phar', ar: 'صيدلية الشفاء', en: 'Al-Shifa Pharmacy', city: 'tri', eta: '20–30', open: 1 },
    { id: 'anaqa', ty: 'ret', ar: 'أناقة', en: 'Anaqa', city: 'ben', eta: '45–60', open: 1 },
    { id: 'salem', ty: 'hb', ar: 'مطبخ أم سالم', en: 'Um Salem Kitchen', city: 'tri', eta: '40–60', open: 0 },
  ];
  const OWNER = { palm: 'u4', green: 'u6', shifa: 'u5', anaqa: 'u6', salem: 'u3' };
  const BIZ = Object.fromEntries(businesses.map((b) => [b.id, b]));
  const trust = { reports: [], ratings: [], cases: [], audit: [] };
  const reviews = { images: [], prescriptions: [], current: {} };
  const evs = [];
  const EV = (ts, type, actor, order, sub, data) => evs.push({ ts: Math.round(ts), type, actor, order: String(order), sub, data });

  const mkGeo = (at, acc, ind = [], dlat = 0.0004, dlng = 0.0003, dist = null) => {
    const bad = ind.includes('out_of_range_customer') || ind.includes('out_of_range_store');
    return { at: Math.round(at), lat: +(32.8872 + dlat).toFixed(6), lng: +(13.1913 + dlng).toFixed(6), acc, source: 'gps', indicators: ind, inRange: bad ? false : true, dist };
  };

  const LINE_SETS = {
    grill: [['مشاوي مشكلة', 'Mixed grill', 2, 18000], ['حمص باللحمة', 'Hummus with meat', 1, 12000], ['كولا 330مل', 'Cola 330ml', 2, 5000]],
    pizza: [['بيتزا مارغريتا كبيرة', 'Margherita pizza large', 1, 15000], ['عصير برتقال طازج', 'Fresh orange juice', 2, 6000]],
    grocery: [['طماطم', 'Tomatoes', 2, 4000], ['بطاطا', 'Potatoes', 2, 3500], ['حليب كامل ١ لتر', 'Full milk 1 L', 4, 3500], ['خبز طازج', 'Fresh bread', 3, 2000]],
    pharmacy: [['باراسيتامول ٥٠٠ مجم', 'Paracetamol 500 mg', 2, 4000], ['فيتامين سي فوار', 'Vitamin C effervescent', 1, 18000], ['كمامات (٥٠)', 'Face masks (50)', 1, 12000]],
    store: [['قميص قطني', 'Cotton shirt', 1, 42000], ['حذاء رياضي', 'Sneakers', 1, 95000]],
    home: [['كعك بالتمر (١٢ قطعة)', 'Date cookies (12 pcs)', 1, 24000], ['مقبلات منزلية', 'Home appetizers', 1, 32000]],
  };
  const AREAS = {
    tri: [['حي الأندلس', 'Andalus district'], ['شارع الجمهورية', 'Jamahiriya St.'], ['زاوية الدهماني', 'Zawiyat Al-Dahmani'], ['أبو سليم', 'Abu Salim']],
    ben: [['الليثي', 'Laithi'], ['الكيش', 'Keesh'], ['البركة', 'Baraka']],
  };
  const ADDR = 'عمارة 12، الطابق 3، قرب الصيدلية';

  function addOrder(sp) {
    const ts = now - sp.ago * MIN;
    const city = sp.city || 'tri';
    const area = AREAS[city] ? AREAS[city][sp.areaIdx || 0] : ['', ''];
    const lines = (LINE_SETS[sp.lines] || LINE_SETS.grill).map(([ar, en, q, price]) => ({ ar, en, q, price }));
    const subTotal = lines.reduce((a, l) => a + l.q * l.price, 0);
    const svc = sp.st >= 0 ? settings.svc : 0;
    const total = subTotal + sp.fee + svc;
    const sub = {
      idx: 0, bizId: sp.biz, bizTy: BIZ[sp.biz].ty, lines, subTotal, fee: sp.fee,
      st: sp.st, courierId: sp.courier || null, ready: sp.ready != null ? sp.ready : sp.st >= 1 ? 1 : 0, flags: [],
      readyAt: null, assignedAt: null, arrive: null, pickup: null, delivery: null, deliveredAt: null, closedAt: null, track: [],
    };
    const t = (m) => ts + m * MIN;
    if (sp.readyMin != null) { sub.readyAt = Math.round(t(sp.readyMin)); EV(sub.readyAt, 'merchant_ready', OWNER[sp.biz], sp.id, 0, { bizId: sp.biz, status: 1, readyAt: sub.readyAt }); }
    if (sp.assignMin != null) { sub.assignedAt = Math.round(t(sp.assignMin)); EV(sub.assignedAt, 'courier_assigned', sp.courier, sp.id, 0, { courierId: sp.courier, bizId: sp.biz, status: 1 }); }
    if (sp.arriveMin != null) {
      const g = mkGeo(t(sp.arriveMin), 16, sp.arriveInd || [], 0.0005, 0.0002);
      sub.arrive = g;
      EV(g.at, 'courier_arrived', sp.courier, sp.id, 0, { courierId: sp.courier, bizId: sp.biz, loc: g, verification: { source: g.source, accuracy: g.acc, inRange: g.inRange, dist: g.dist, indicators: g.indicators } });
    }
    if (sp.pickMin != null) {
      const g = mkGeo(t(sp.pickMin), 14, sp.pickInd || [], 0.0006, 0.0004);
      sub.pickup = g;
      EV(g.at, 'order_picked', sp.courier, sp.id, 0, { courierId: sp.courier, bizId: sp.biz, from: 1, to: 2, loc: g, verification: { source: g.source, accuracy: g.acc, inRange: g.inRange, dist: g.dist, indicators: g.indicators } });
    }
    if (sp.deliverMin != null) {
      const g = mkGeo(t(sp.deliverMin), sp.deliverAcc || 18, sp.deliverInd || [], sp.deliverDlat != null ? sp.deliverDlat : 0.0011, 0.0008, sp.deliverDist || null);
      sub.delivery = g;
      sub.deliveredAt = Math.round(t(sp.deliverMin));
      sub.closedAt = sub.deliveredAt;
      EV(sub.deliveredAt, 'order_delivered', sp.courier, sp.id, 0, { courierId: sp.courier, bizId: sp.biz, from: 2, to: 3, loc: g, verification: { source: g.source, accuracy: g.acc, inRange: g.inRange, dist: g.dist, indicators: g.indicators }, pickupAt: sub.pickup ? sub.pickup.at : null, deliveredAt: sub.deliveredAt });
    }
    if (sp.track) {
      for (let i = 1; i <= sp.track.count; i++) {
        const at = Math.round(t(sp.pickMin) + i * sp.track.step * MIN);
        if (at > now) break;
        const ind = i === 1 && sp.track.ind ? [sp.track.ind] : [];
        const g = mkGeo(at, sp.track.acc || 19, ind, 0.0007 + i * 0.0002, 0.0005 + i * 0.0001);
        sub.track.push({ at: g.at, lat: g.lat, lng: g.lng, acc: g.acc, source: 'gps', indicators: ind });
      }
    }
    const flagSet = new Set(sp.flags || []);
    if (sub.readyAt && sub.pickup && sub.pickup.at - sub.readyAt > settings.trust.waitMin * MIN) flagSet.add('late_pickup');
    if (sp.st === 3 && sub.deliveredAt && sub.deliveredAt - ts > settings.trust.delayMin * MIN) flagSet.add('late_delivery');
    [sub.arrive, sub.pickup, sub.delivery].forEach((ev) => { if (ev) (ev.indicators || []).forEach((k) => flagSet.add(k)); });
    sub.track.forEach((pt) => (pt.indicators || []).forEach((k) => flagSet.add(k)));
    sub.flags = [...flagSet];
    const order = {
      id: sp.id, ts: Math.round(ts), city, area: area[0], address: ADDR, customerId: sp.cid,
      pay: sp.pay || 'cash', ps: sp.ps || 'cod', rcv: sp.rcv != null ? sp.rcv : null, total, subs: [sub],
    };
    orders.push(order);
    EV(ts, 'order_created', sp.cid, sp.id, 0, { total, subs: 1, pay: order.pay, status: 0 });
    return order;
  }
  const specs = [
    { id: '482913', ago: 190, cid: 'u7', biz: 'palm', lines: 'grill', fee: 6000, st: 3, courier: 'u2', readyMin: 8, assignMin: 11, arriveMin: 19, pickMin: 23, deliverMin: 48 },
    { id: '482884', ago: 310, cid: 'u8', biz: 'green', lines: 'grocery', fee: 6500, st: 3, courier: 'u2', pay: 'card', ps: 'paid', readyMin: 6, assignMin: 9, arriveMin: 16, pickMin: 20, deliverMin: 38 },
    { id: '482850', ago: 1560, cid: 'u7', biz: 'palm', lines: 'pizza', fee: 6000, st: 3, courier: 'u2', readyMin: 10, assignMin: 14, arriveMin: 24, pickMin: 30, deliverMin: 78, flags: ['late_delivery'] },
    { id: '482811', ago: 1710, cid: 'u8', biz: 'shifa', lines: 'pharmacy', fee: 4500, st: 3, courier: 'u2', readyMin: 5, assignMin: 8, arriveMin: 13, pickMin: 15, deliverMin: 25 },
    { id: '482760', ago: 3000, cid: 'u7', city: 'ben', areaIdx: 1, biz: 'anaqa', lines: 'store', fee: 9500, st: 3, courier: 'u2', pay: 'card', ps: 'paid', readyMin: 12, assignMin: 16, arriveMin: 24, pickMin: 28, deliverMin: 52, flags: ['low_accuracy'], deliverAcc: 186, deliverInd: ['low_accuracy'] },
    { id: '482735', ago: 3290, cid: 'u7', biz: 'green', lines: 'grocery', fee: 6500, st: 3, courier: 'u2', readyMin: 7, assignMin: 10, arriveMin: 16, pickMin: 20, deliverMin: 44, flags: ['out_of_range_customer', 'gps_jump'], deliverInd: ['out_of_range_customer', 'gps_jump'], deliverAcc: 26, deliverDlat: 0.0075, deliverDlng: 0.004, deliverDist: 640 },
    { id: '482930', ago: 96, cid: 'u8', biz: 'palm', lines: 'grill', fee: 6000, st: 3, courier: 'u2', readyMin: 12, assignMin: 14, arriveMin: 45, pickMin: 56, deliverMin: 86, flags: ['route_deviation'], track: { count: 4, step: 7, ind: 'route_deviation' } },
    { id: '482940', ago: 14, cid: 'u7', biz: 'palm', lines: 'pizza', fee: 6000, st: 2, courier: 'u2', readyMin: 5, assignMin: 7, arriveMin: 10, pickMin: 12, track: { count: 3, step: 1 } },
    { id: '482942', ago: 6, cid: 'u8', biz: 'green', lines: 'grocery', fee: 6500, st: 1, courier: null, readyMin: 4, ready: 1 },
    { id: '482945', ago: 3, cid: 'u7', biz: 'shifa', lines: 'pharmacy', fee: 4500, st: 1, courier: null, ready: 0 },
    { id: '482946', ago: 1, cid: 'u8', city: 'ben', areaIdx: 2, biz: 'anaqa', lines: 'store', fee: 9500, st: 0, courier: null, pay: 'bank', ps: 'receipt', rcv: 'pending', ready: 0 },
    { id: '482938', ago: 42, cid: 'u7', biz: 'salem', lines: 'home', fee: 6000, st: 0, courier: null, ready: 0 },
  ];
  const orders = [];
  for (const sp of specs) addOrder(sp);
  const ordOf = (id) => orders.find((o) => o.id === id);

  // ratings
  const ratingSpecs = [
    ['482913', 'u2', 5, 5, 5, 5, '', 12],
    ['482884', 'u2', 4, 4, 5, 4, 'تغليف ممتاز والتوصيل سريع.', 20],
    ['482850', 'u2', 4, 3, 5, 4, '', 5],
    ['482811', 'u2', 5, 5, 5, 5, 'ممتاز والتزام كامل.', 15],
    ['482760', 'u2', 3, 3, 4, 3, 'وصل متأخرًا قليلًا.', 30],
    ['482735', 'u2', 2, 2, 3, 3, 'المندوب تأخر والموقع غير واضح.', 25],
  ];
  ratingSpecs.forEach(([oid, cid, stars, speed, care, handling, comment, afterMin], i) => {
    const o = ordOf(oid), s = o.subs[0];
    const ts = s.deliveredAt + afterMin * MIN;
    trust.ratings.unshift({ id: 'rt' + (100 + i), orderId: oid, sub: 0, courierId: cid, cust: o.customerId, stars, speed, care, handling, comment, ts });
    EV(ts, 'courier_rating', o.customerId, oid, 0, { courierId: cid, cust: o.customerId, stars, speed, care, handling, hasComment: !!comment });
  });

  // reports
  const reportSpecs = [
    ['rp1', '482913', 'missing', 'نسيت المشروبات الغازية من الطلب.', 'open', 22, 'u7'],
    ['rp2', '482850', 'late', 'وصل الطلب متأخرًا عن الوقت المتوقع.', 'under_review', 410, 'u7'],
    ['rp3', '482760', 'courier', 'المندوب لم يرد على الهاتف أثناء التوصيل.', 'resolved', 1120, 'u7'],
  ];
  reportSpecs.forEach(([id, oid, type, details, status, afterMin, by]) => {
    const o = ordOf(oid);
    const ts = o.subs[0].deliveredAt + afterMin * MIN;
    trust.reports.unshift({ id, orderId: oid, sub: 0, type, details, ts, by, status, updatedAt: status === 'open' ? null : ts + 25 * MIN, updatedBy: status === 'open' ? null : 'المالك' });
    EV(ts, 'problem_report', by, oid, 0, { report: id, type, hasDetails: true, reporter: by });
    if (status !== 'open') EV(ts + 25 * MIN, 'report_status', 'المالك', oid, 0, { report: id, status });
  });

  // cases
  const cA_open = ordOf('482735').subs[0].deliveredAt + 95 * MIN;
  const cA_dec = cA_open + 70 * MIN;
  const cA_app = cA_dec + 180 * MIN;
  const caseA = {
    id: 'k901', orderId: '482735', sub: 0, source: 'admin_review', openedBy: 'المالك', openedAt: cA_open,
    status: 'appealed',
    decision: { outcome: 'hold_courier', note: 'إشارات موقع متكررة (خارج النطاق وقفزة سرعة) — تعليق مؤقت لمستحقات التوصيل لحين البت في الاعتراض.', by: 'المالك', at: cA_dec, seq: 1 },
    decisions: [], appeals: [{ id: 'ap901', by: 'u2', role: 'courier', text: 'الهاتف فقد الـGPS أثناء دخول العمارة. أطلب مراجعة السجل وإلغاء التعليق.', ts: cA_app }],
  };
  caseA.decisions.push(caseA.decision);
  const cB_open = ordOf('482760').subs[0].deliveredAt + 150 * MIN;
  const cB_dec = cB_open + 240 * MIN;
  const caseB = {
    id: 'k902', orderId: '482760', sub: 0, source: 'party_objection', openedBy: 'u7', openedAt: cB_open, status: 'decided',
    decision: { outcome: 'none', note: 'دقة الموقع منخفضة داخل المبنى ولا يوجد دليل على مخالفة. لا عقوبة ولا خصم.', by: 'المالك', at: cB_dec, seq: 1 },
    decisions: [], appeals: [],
  };
  caseB.decisions.push(caseB.decision);
  const cC_open = ordOf('482930').subs[0].deliveredAt + 6 * MIN;
  const caseC = { id: 'k903', orderId: '482930', sub: 0, source: 'admin_review', openedBy: 'المالك', openedAt: cC_open, status: 'open', decision: null, decisions: [], appeals: [] };
  trust.cases = [caseC, caseA, caseB];
  [
    [cA_open, 'case_opened', 'المالك', '482735', 'admin_review', caseA.id],
    [cB_open, 'case_opened', 'u7', '482760', 'party_objection', caseB.id],
    [cC_open, 'case_opened', 'المالك', '482930', 'admin_review', caseC.id],
  ].forEach(([ts, type, actor, oid, source, cid]) => EV(ts, type, actor, oid, 0, { case: cid, source, note: '' }));
  EV(cA_dec, 'admin_decision', 'المالك', '482735', 0, { case: caseA.id, outcome: 'hold_courier', note: caseA.decision.note, round: 1 });
  EV(cB_dec, 'admin_decision', 'المالك', '482760', 0, { case: caseB.id, outcome: 'none', note: caseB.decision.note, round: 1 });
  EV(cA_app, 'party_appeal', 'u2', '482735', 0, { case: caseA.id, role: 'courier', text: caseA.appeals[0].text });

  // reviews (icons / covers / prescriptions)
  reviews.images = [
    { id: 'i1', key: 'logo:palm', kind: 'logo', bizId: 'palm', by: 'u4', byName: 'مالك النخيل', st: 'pending', reason: '', ts: now - 95 * MIN, url: svgImg('#7046C7', '#B7A6E3', 'النخيل') },
    { id: 'i2', key: 'cover:green', kind: 'cover', bizId: 'green', by: 'u6', byName: 'صاحب متجر', st: 'pending', reason: '', ts: now - 140 * MIN, url: svgImg('#13633F', '#7DDBA9', 'الأخضر') },
    { id: 'i3', key: 'logo:salem', kind: 'logo', bizId: 'salem', by: 'u3', byName: 'أم سالم', st: 'ok', reason: '', ts: now - 2900 * MIN, url: svgImg('#A62A3D', '#F29AA8', 'أم سالم') },
    { id: 'i4', key: 'cover:palm', kind: 'cover', bizId: 'palm', by: 'u4', byName: 'مالك النخيل', st: 'ok', reason: '', ts: now - 3100 * MIN, url: svgImg('#7046C7', '#4F2D9E', 'مشاوي النخيل') },
  ];
  reviews.current = { 'logo:salem': reviews.images[2].url, 'cover:palm': reviews.images[3].url };
  reviews.prescriptions = [
    { id: 'rx1', bizId: 'shifa', name: 'وصفة طبية — مضاد حيوي (PDF)', by: 'u7', byName: 'سالم الفيتوري', st: 'pending', reason: '', ts: now - 55 * MIN },
    { id: 'rx2', bizId: 'shifa', name: 'وصفة — فيتامين د ٥٠٠٠', by: 'u8', byName: 'نور الهدى', st: 'ok', reason: '', ts: now - 1800 * MIN },
  ];

  // chain
  evs.sort((a, b) => a.ts - b.ts);
  for (const e of evs) {
    const A = trust.audit;
    const prev = A.length ? A[A.length - 1].hash : 'genesis';
    const entry = { seq: A.length + 1, ts: e.ts, type: e.type, actor: e.actor, order: e.order, sub: e.sub == null ? null : e.sub, data: e.data, prev };
    entry.hash = hstr(JSON.stringify([prev, entry.seq, entry.ts, entry.type, entry.actor, entry.order, entry.sub, entry.data]));
    A.push(entry);
  }

  const comm = { version: { current: '0.6.0', latest: '0.6.0', updateUrl: '', checkedAt: 0 }, messages: [], notifications: [], rules: [], templates: [], signatures: [], broadcasts: [], queue: [], staff: [] };
  return { meta: { demo: true, seededAt: now }, settings, accounts, businesses, orders, trust, reviews, comm };
}

function emptyWorkspace(demo) {
  if (demo) return buildDemo();
    return { meta: { demo: false, seededAt: Date.now() },
    settings: defaultSettings(),
    accounts: [],
    businesses: [],
    orders: [],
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

/* ---------- server-side actions (mirror HEETLAK CONTROL rules) ---------- */
const ACTIONS = {
  verifyReceipt(st, p, admin, env) {
    const o = st.orders.find((x) => x.id === String(p.orderId || ''));
    if (!o) return { error: 'not_found' };
    if (o.rcv !== 'pending') return { error: 'invalid_transition' };
    o.rcv = 'ok';
    addAudit(st, 'receipt_verified', { order: o.id, data: { pay: o.pay, ps: o.ps } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'receipt_verified', payload: { orderId: o.id, deepLink: '#/orders/' + o.id } }, admin, env); } catch (e) {}
    return {};
  },
  refund(st, p, admin, env) {
    const o = st.orders.find((x) => x.id === String(p.orderId || ''));
    if (!o) return { error: 'not_found' };
    if (o.ps !== 'paid') return { error: 'invalid_transition' };
    o.ps = 'refunded';
    addAudit(st, 'order_refunded', { order: o.id, data: { amount: o.total, prevStatus: 'paid' } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'order_refunded', payload: { orderId: o.id, deepLink: '#/orders/' + o.id } }, admin, env); } catch (e) {}
    return {};
  },
  reportStatus(st, p, admin, env) {
    const r = st.trust.reports.find((x) => x.id === String(p.id || ''));
    if (!r) return { error: 'not_found' };
    if (!REPORT_STATUS.includes(p.status)) return { error: 'invalid_status' };
    r.status = p.status;
    r.updatedBy = admin.email;
    r.updatedAt = Date.now();
    addAudit(st, 'report_status', { order: r.orderId, sub: r.sub, data: { report: r.id, status: p.status } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'report_status_changed', payload: { reportId: r.id, orderId: r.orderId, deepLink: '#/trust/reports' } }, admin, env); } catch (e) {}
    return {};
  },
  caseOpen(st, p, admin, env) {
    const o = st.orders.find((x) => x.id === String(p.orderId || ''));
    const sub = +p.sub;
    if (!o || !o.subs[sub]) return { error: 'not_found' };
    const existing = st.trust.cases.filter((c) => c.orderId === o.id && c.sub === sub).sort((a, b) => b.openedAt - a.openedAt)[0];
    if (existing) return { extra: { caseId: existing.id } };
    const c = {
      id: 'k' + Date.now() + String(Math.floor(Math.random() * 90 + 10)), orderId: o.id, sub, source: 'admin_review',
      openedBy: admin.email, openedAt: Date.now(), status: 'open', decision: null, decisions: [], appeals: [],
    };
    st.trust.cases.unshift(c);
    addAudit(st, 'case_opened', { order: o.id, sub, data: { case: c.id, source: c.source, note: '' } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'case_opened', payload: { caseId: c.id, orderId: o.id, deepLink: '#/trust/cases/' + c.id } }, admin, env); } catch (e) {}
    return { extra: { caseId: c.id } };
  },
  caseDecide(st, p, admin, env) {
    const c = st.trust.cases.find((x) => x.id === String(p.id || ''));
    if (!c) return { error: 'not_found' };
    if (!OUTCOMES.includes(p.outcome)) return { error: 'invalid_outcome' };
    const note = typeof p.note === 'string' ? p.note.trim() : '';
    if (note.length < 3) return { error: 'note_required' };
    const d = { outcome: p.outcome, note: note.slice(0, 1000), by: admin.email, at: Date.now(), seq: c.decision ? c.decision.seq + 1 : 1 };
    c.decision = d;
    c.status = 'decided';
    c.decisions = c.decisions || [];
    c.decisions.push(d);
    c.updatedAt = d.at;
    addAudit(st, 'admin_decision', { order: c.orderId, sub: c.sub, data: { case: c.id, outcome: d.outcome, note: d.note, round: d.seq } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'case_decided', payload: { caseId: c.id, orderId: c.orderId, deepLink: '#/trust/cases/' + c.id } }, admin, env); } catch (e) {}
    return {};
  },
  reviewImage(st, p, admin, env) {
    const im = st.reviews.images.find((x) => x.id === String(p.id || ''));
    if (!im) return { error: 'not_found' };
    if (im.st !== 'pending') return { error: 'invalid_transition' };
    const reason = typeof p.reason === 'string' ? p.reason.trim().slice(0, 300) : '';
    if (!p.approve && reason.length < 2) return { error: 'reason_required' };
    im.st = p.approve ? 'ok' : 'no';
    im.reason = reason;
    im.reviewedBy = admin.email;
    im.reviewedAt = Date.now();
    if (p.approve) st.reviews.current[im.key] = im.url;
    addAudit(st, 'image_reviewed', { data: { id: im.id, key: im.key, approve: !!p.approve, reason } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'image_reviewed', payload: { imageId: im.id, deepLink: '#/reviews' } }, admin, env); } catch (e) {}
    return {};
  },
  reviewPrescription(st, p, admin, env) {
    const rx = st.reviews.prescriptions.find((x) => x.id === String(p.id || ''));
    if (!rx) return { error: 'not_found' };
    if (rx.st !== 'pending') return { error: 'invalid_transition' };
    const reason = typeof p.reason === 'string' ? p.reason.trim().slice(0, 300) : '';
    if (!p.approve && reason.length < 2) return { error: 'reason_required' };
    rx.st = p.approve ? 'ok' : 'no';
    rx.reason = reason;
    rx.reviewedBy = admin.email;
    rx.reviewedAt = Date.now();
    addAudit(st, 'prescription_reviewed', { data: { id: rx.id, approve: !!p.approve, reason } }, admin.email);
    try { COMM_ACTIONS.commEmitEvent(st, { event: 'prescription_reviewed', payload: { rxId: rx.id, deepLink: '#/reviews' } }, admin, env); } catch (e) {}
    return {};
  },
  userRole(st, p, admin) {
    const a = st.accounts.find((x) => x.id === String(p.userId || ''));
    if (!a) return { error: 'not_found' };
    if (!ROLE_KEYS.includes(p.role) || p.role === 'c') return { error: 'invalid_role' };
    const has = a.roles.includes(p.role);
    if (p.on && !has) a.roles.push(p.role);
    if (!p.on && has) a.roles = a.roles.filter((r) => r !== p.role);
    addAudit(st, 'user_role_changed', { data: { userId: a.id, role: p.role, on: !!p.on } }, admin.email);
    return {};
  },
  userCreate(st, p, admin) {
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    const nm = typeof p.nm === 'string' ? p.nm.trim() : name;
    const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
    if (name.length < 2 || name.length > 80) return { error: 'name_required' };
    if (phone && !/^[0-9+\-\s]{6,20}$/.test(phone)) return { error: 'bad_phone' };
    const a = { id: 'u' + Date.now().toString(36), name, nm: nm || name, phone, roles: ['c'], biz: [] };
    st.accounts.push(a);
    addAudit(st, 'user_created', { data: { userId: a.id, name } }, admin.email);
    return { extra: { userId: a.id } };
  },
  businessCreate(st, p, admin) {
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    const nm = typeof p.nm === 'string' && p.nm.trim() ? p.nm.trim() : name;
    if (!BIZ_TYPES.includes(p.ty)) return { error: 'bad_request' };
    if (name.length < 2 || name.length > 80) return { error: 'name_required' };
    if (!st.settings.cities[p.city]) return { error: 'bad_request' };
    const owner = st.accounts.find((a) => a.id === p.ownerId);
    if (!owner) return { error: 'not_found' };
    const id = 'b' + Date.now().toString(36) + String(Math.floor(Math.random() * 90 + 10));
    const b = { id, ty: p.ty, ar: name, en: nm, city: p.city, eta: '30–45', open: 1 };
    st.businesses.push(b);
    owner.biz = owner.biz || [];
    owner.biz.push(id);
    const r = BIZ_ROLE[p.ty];
    if (r && !owner.roles.includes(r)) owner.roles.push(r);
    addAudit(st, 'business_created', { data: { bizId: id, ty: p.ty, name, ownerId: owner.id, city: p.city } }, admin.email);
    return { extra: { bizId: id } };
  },
  businessToggle(st, p, admin) {
    const b = st.businesses.find((x) => x.id === String(p.id || ''));
    if (!b) return { error: 'not_found' };
    b.open = b.open ? 0 : 1;
    addAudit(st, 'business_updated', { data: { bizId: b.id, open: b.open } }, admin.email);
    return {};
  },
  settingsUpdate(st, p, admin) {
    const s = p.settings;
    if (!s || typeof s !== 'object') return { error: 'bad_request' };
    const bad = { error: 'bad_request' };
    const mcom = +s.mcom, ccut = +s.ccut, svc = +s.svc;
    if (!numOk(mcom, 0, 100) || !numOk(ccut, 0, 100) || !numOk(svc, 0, 100000)) return bad;
    const trustSrc = s.trust || {};
    const tr = {};
    for (const [k, min, max] of [['rStore', 10, 50000], ['rCust', 10, 50000], ['waitMin', 0, 1440], ['delayMin', 0, 1440], ['speed', 1, 1000], ['accMax', 1, 10000]]) {
      const v = +trustSrc[k];
      if (!numOk(v, min, max)) return bad;
      tr[k] = v;
    }
    const fb = typeof trustSrc.fb === 'string' ? trustSrc.fb.trim() : '';
    if (fb && !/^https?:\/\/[^\s]{4,300}$/i.test(fb)) return bad;
    tr.fb = fb.slice(0, 300);
    const pc = {};
    for (const k of PAY_METHODS) { const v = +(s.pc || {})[k]; if (!numOk(v, 0, 50)) return bad; pc[k] = v; }
    const cities = {};
    if (!s.cities || typeof s.cities !== 'object') return bad;
    for (const [k, c] of Object.entries(st.settings.cities)) {
      const src = s.cities[k];
      if (!src) { cities[k] = c; continue; }
      const base = +src.base, km = +src.km;
      if (!numOk(base, 0, 100000) || !numOk(km, 0, 100000)) return bad;
      const pay = {};
      for (const m of PAY_METHODS) pay[m] = src.pay && src.pay[m] ? 1 : 0;
      cities[k] = { ar: c.ar, en: c.en, on: src.on ? 1 : 0, base, km, pay };
    }
    st.settings = { ...st.settings, mcom, ccut, svc, pc, cities, trust: tr };
    addAudit(st, 'settings_updated', { data: { mcom, ccut, svc } }, admin.email);
    return {};
  },
  dataResetDemo(st, p, admin) {
    const fresh = buildDemo();
    Object.keys(st).forEach((k) => delete st[k]);
    Object.assign(st, fresh);
    addAudit(st, 'data_reset', { data: { mode: 'demo' } }, admin.email);
    return {};
  },
  dataClear(st, p, admin) {
    const fresh = emptyWorkspace(false);
    fresh.settings = st.settings;
    fresh.accounts = st.accounts;
    fresh.businesses = st.businesses;
    fresh.meta.demo = false;
    Object.keys(st).forEach((k) => delete st[k]);
    Object.assign(st, fresh);
    addAudit(st, 'data_reset', { data: { mode: 'clear' } }, admin.email);
    return {};
  },
};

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
  await ensureSchema(env);

  // CORS preflight for identity endpoints (cross-origin web app)
  if (method === 'OPTIONS' && path.startsWith('/api/auth/')) {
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
      const rows = await env.DB.prepare('SELECT id, name, email, role, dept, created_at FROM admins ORDER BY created_at').all();
      return json({ staff: rows.results || [] });
    }
    if (method === 'POST') {
      if (!originOk(request)) return json({ error: 'forbidden' }, 403);
      const parsed = await readBody(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.error === 'too_large' ? 413 : 400);
      const p = parsed.body || {};
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      const email = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
      const password = typeof p.password === 'string' ? p.password : '';
      const role = typeof p.role === 'string' ? p.role : 'agent';
      const dept = typeof p.dept === 'string' ? p.dept : '';
      if (name.length < 2) return json({ error: 'name_required' }, 400);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'bad_email' }, 400);
      if (password.length < 8) return json({ error: 'weak_password' }, 400);
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 100000, hash: 'SHA-256' }, key, 256);
      const hash = b64(bits);
      const id = 's' + Date.now().toString(36);
      try {
        await env.DB.prepare('INSERT INTO admins (id, name, email, pass_hash, salt, fails, locked_until, created_at, role, dept) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)')
          .bind(id, name, email, hash, salt, Date.now(), role, dept).run();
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
    const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
    const password = typeof p.password === 'string' ? p.password : '';
    const tkey = 'login:' + phone;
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
    if (!phone) return json({ error: 'bad_phone' }, 400);
    const r = await ID.sendOtp(env, phone);
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Public: verify OTP
  if (method === 'POST' && path === '/api/auth/verify-phone') {
    const parsed = await readBody(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
    const code = typeof p.code === 'string' ? p.code.trim() : '';
    const r = await ID.verifyOtp(env, phone, code);
    if (r && r.error) return json({ error: r.error }, 400, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
    return json(r, 200, { 'access-control-allow-origin': corsOrigin(request), 'access-control-allow-credentials': 'true', 'vary': 'origin' });
  }
  // Customer session: me
  if (method === 'GET' && path === '/api/auth/me') {
    const session = await ID.getIdentitySession(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401);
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
    return json({ hasAdmin, authed: !!admin, admin });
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
      const password = typeof p.password === 'string' ? p.password : '';
      if (name.length < 2 || name.length > 60) return json({ error: 'name_required' }, 400);
      if (!EMAIL_RE.test(email) || email.length > 120) return json({ error: 'bad_email' }, 400);
      if (password.length < 8 || password.length > 200) return json({ error: 'weak_password' }, 400);
      const { salt, hash } = await makePw(password);
      const id = 'a' + Date.now().toString(36);
      try {
        await env.DB.prepare('INSERT INTO admins (id, name, email, pass_hash, salt, fails, locked_until, created_at, role, dept) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)')
          .bind(id, name, email, hash, salt, Date.now(), 'owner', '').run();
      } catch { return json({ error: 'setup_done' }, 409); }
      const st = emptyWorkspace(p.demo !== false);
      await env.DB.prepare('INSERT INTO workspace (id, data, version, updated_at) VALUES (1, ?, 1, ?)')
        .bind(JSON.stringify(st), Date.now()).run();
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const th = await sha256(token);
      await env.DB.prepare('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(th, id, Date.now(), Date.now() + SESSION_TTL).run();
      return json({ ok: true, admin: { id, name, email } }, 200, { 'set-cookie': makeSessionCookie(request, token, SESSION_TTL / 1000) });
    }

    if (path === '/api/login') {
      const email = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
      const password = typeof p.password === 'string' ? p.password : '';
      const row = await env.DB.prepare('SELECT * FROM admins WHERE email = ?').bind(email).first();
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
      return json({ ok: true, admin: { id: row.id, name: row.name, email: row.email, role: row.role || 'owner', dept: row.dept || '' } }, 200, { 'set-cookie': makeSessionCookie(request, token, SESSION_TTL / 1000) });
    }

    const admin = await getAdmin(request, env);
    if (!admin) return json({ error: 'unauthorized' }, 401);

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
    const ws = await loadWs(env);
    if (!ws) return json({ error: 'not_ready' }, 409);
    return json(panelPayload(ws.state, admin));
  }

  return json({ error: 'not_found' }, 404);
}

/* ---------- static assets ---------- */
async function handleStatic(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const url = new URL(request.url);
  const p = url.pathname;
  const isAsset = /\.[a-z0-9]+$/i.test(p) && p !== '/index.html';
  let res;
  if (p === '/' || !isAsset) {
    res = await env.ASSETS.fetch(new Request(new URL('/', url).toString(), { method: 'GET' }));
  } else {
    res = await env.ASSETS.fetch(request);
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(PAGE_SEC)) out.headers.set(k, v);
  if (!isAsset) out.headers.set('cache-control', 'no-cache');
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
