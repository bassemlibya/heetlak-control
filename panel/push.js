/* HEETLAK — Web Push helpers (VAPID + aes128gcm payload encryption). */
'use strict';

function b64urlEncodeBytes(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  let t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concat(...arrs) {
  const total = arrs.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrs) { out.set(a, off); off += a.length; }
  return out;
}

function derToRaw(sig) {
  // ECDSA DER -> raw r||s (64 bytes for P-256)
  if (sig.length === 64) return sig;
  let i = 0;
  if (sig[i++] !== 0x30) throw new Error('bad_der');
  const len = sig[i++];
  // skip if high bit
  let seqLen = len;
  if (len & 0x80) { const n = len & 0x7f; seqLen = 0; for (let j = 0; j < n; j++) seqLen = (seqLen << 8) | sig[i++]; }
  if (sig[i++] !== 0x02) throw new Error('bad_der_r');
  let rLen = sig[i++];
  if (rLen & 0x80) { const n = rLen & 0x7f; rLen = 0; for (let j = 0; j < n; j++) rLen = (rLen << 8) | sig[i++]; }
  let r = sig.slice(i, i + rLen); i += rLen;
  if (sig[i++] !== 0x02) throw new Error('bad_der_s');
  let sLen = sig[i++];
  if (sLen & 0x80) { const n = sLen & 0x7f; sLen = 0; for (let j = 0; j < n; j++) sLen = (sLen << 8) | sig[i++]; }
  let s = sig.slice(i, i + sLen);
  // strip leading zero
  while (r.length > 32 && r[0] === 0) r = r.slice(1);
  while (s.length > 32 && s[0] === 0) s = s.slice(1);
  const out = new Uint8Array(64);
  out.set(r, 32 - r.length);
  out.set(s, 64 - s.length);
  return out;
}

async function importVapidPrivateKey(env) {
  const d = env.VAPID_PRIVATE_KEY;
  const pub = env.VAPID_PUBLIC_KEY;
  if (!d || !pub) return null;
  const pubRaw = b64urlDecode(pub);
  // x,y from pub raw (65 bytes)
  const x = pubRaw.slice(1, 33);
  const y = pubRaw.slice(33, 65);
  const jwk = { kty: 'EC', crv: 'P-256', d, x: b64urlEncodeBytes(x), y: b64urlEncodeBytes(y) };
  // ensure d is base64url (it should be)
  jwk.d = String(d).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

export function vapidPublicKey(env) { return env.VAPID_PUBLIC_KEY || null; }

export async function createVapidJwt(env, endpoint) {
  const subject = env.VAPID_SUBJECT || 'mailto:admin@haoma.ly';
  const key = await importVapidPrivateKey(env);
  if (!key) throw new Error('vapid_not_configured');
  const origin = new URL(endpoint).origin;
  const header = { typ: 'JWT', alg: 'ES256' };
  const payload = { aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const encHeader = b64urlEncodeBytes(new TextEncoder().encode(JSON.stringify(header)));
  const encPayload = b64urlEncodeBytes(new TextEncoder().encode(JSON.stringify(payload)));
  const unsigned = encHeader + '.' + encPayload;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  const rawSig = derToRaw(new Uint8Array(sig));
  return unsigned + '.' + b64urlEncodeBytes(rawSig);
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

async function encryptPayload(clientPublicKeyB64, clientAuthB64, plaintext) {
  const clientPubRaw = b64urlDecode(clientPublicKeyB64);
  const authSecret = b64urlDecode(clientAuthB64);
  // server ECDH key
  const serverKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeys.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', clientPubRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []) },
    serverKeys.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  // IKM = shared secret; PRK = HKDF-Extract(auth, IKM)
  const prk = await hkdf(authSecret, sharedSecret, new TextEncoder().encode(''), 32);
  const cek = await hkdf(salt, prk, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, new TextEncoder().encode('Content-Encoding: nonce\0'), 12);
  // encrypt
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, new TextEncoder().encode(plaintext)));
  // build body
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  const idlen = new Uint8Array([serverPubRaw.length]);
  const body = concat(salt, rs, idlen, serverPubRaw, ct);
  return body;
}

export async function sendPush(env, sub, payload) {
  // sub: {endpoint, p256dh, auth}
  if (!env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) return { error: 'vapid_not_configured' };
  const vapidJwt = await createVapidJwt(env, sub.endpoint);
  const vapidPub = env.VAPID_PUBLIC_KEY;
  const body = await encryptPayload(sub.p256dh, sub.auth, JSON.stringify(payload));
  let res;
  try {
    res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        'Authorization': 'vapid t=' + vapidJwt + ', k=' + vapidPub,
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        'Content-Length': String(body.length),
        'TTL': '86400',
        'Urgency': (payload && payload.urgent) ? 'high' : 'normal',
      },
      body,
    });
  } catch (e) {
    return { error: 'network', detail: String(e && e.message ? e.message : e) };
  }
  const text = await res.text().catch(() => '');
  if (res.status === 201 || res.status === 200) return { ok: true };
  if (res.status === 404 || res.status === 410) return { error: 'gone', status: res.status };
  if (res.status === 429) return { error: 'rate_limited', status: res.status };
  return { error: 'push_failed', status: res.status, detail: text.slice(0, 200) };
}

export async function sendWebPushToUser(env, userId, payload) {
  // fetch subscriptions
  let rows = [];
  try {
    const r = await env.DB.prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? AND revoked_at IS NULL').bind(userId).all();
    rows = r.results || [];
  } catch (e) { return { error: 'db_error' }; }
  const results = [];
  for (const s of rows) {
    const r = await sendPush(env, s, payload);
    results.push({ id: s.id, ...r });
    if (r && (r.error === 'gone')) {
      try { await env.DB.prepare('UPDATE push_subscriptions SET revoked_at = ? WHERE id = ?').bind(Date.now(), s.id).run(); } catch (e) {}
    }
  }
  return { results };
}

export default { vapidPublicKey, createVapidJwt, sendPush, sendWebPushToUser, parseServiceAccount, pushConfigured, ensurePushSchema, registerDevice, unregisterDevice, sendPushToUser };


/* ---- FCM device push (restored from production) ---- */
/* HEETLAK — Firebase Cloud Messaging (FCM HTTP v1) push notifications.
 * Uses only the free Firebase tier. No SDK on the server: a Google service account
 * signs a short-lived OAuth2 token, then messages go to the FCM v1 API.
 *
 * Required secret on the Worker: FIREBASE_SERVICE_ACCOUNT
 *   = the full JSON of a Firebase service account key (Project settings → Service accounts → Generate new private key).
 * Optional: FIREBASE_PROJECT_ID (defaults to project_id inside the service account).
 */
'use strict';

const enc = new TextEncoder();
const now = () => Date.now();
const uid = (p) => (p || '') + now().toString(36) + Math.random().toString(36).slice(2, 7);
let cachedToken = { key: '', value: '', exp: 0 };

const b64url = (bytes) => {
  let s = '';
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

export function parseServiceAccount(env) {
  const raw = env && env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const sa = typeof raw === 'string' ? JSON.parse(raw.trim()) : raw;
    if (!sa || !sa.client_email || !sa.private_key || !sa.project_id) return null;
    return sa;
  } catch (e) { return null; }
}

export function pushConfigured(env) { return !!parseServiceAccount(env); }

export async function ensurePushSchema(env) {
  try {
    await env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS device_tokens (
        token TEXT PRIMARY KEY, user_id TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'android',
        app TEXT NOT NULL DEFAULT 'heetlak', device TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id, active)'),
    ]);
  } catch (e) { console.error('push schema err', e && e.message); }
}

export async function registerDevice(env, userId, body) {
  const b = body || {};
  const token = typeof b.token === 'string' ? b.token.trim() : '';
  if (token.length < 20 || token.length > 4096) return { error: 'bad_token' };
  const platform = ['android', 'ios', 'web'].includes(b.platform) ? b.platform : 'android';
  const app = (typeof b.app === 'string' && b.app.trim() ? b.app.trim() : 'heetlak').slice(0, 40);
  const device = (typeof b.device === 'string' ? b.device.trim() : '').slice(0, 200);
  const ts = now();
  try {
    await env.DB.prepare(`INSERT INTO device_tokens (token,user_id,platform,app,device,active,created_at,updated_at)
      VALUES (?,?,?,?,?,1,?,?) ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id, platform=excluded.platform,
      app=excluded.app, device=excluded.device, active=1, updated_at=excluded.updated_at`)
      .bind(token, userId, platform, app, device, ts, ts).run();
  } catch (e) { return { error: 'register_failed' }; }
  return { ok: true, platform, app };
}

export async function unregisterDevice(env, userId, body) {
  const token = body && typeof body.token === 'string' ? body.token.trim() : '';
  if (!token) return { error: 'bad_token' };
  try { await env.DB.prepare('UPDATE device_tokens SET active = 0, updated_at = ? WHERE token = ? AND user_id = ?').bind(now(), token, userId).run(); } catch (e) {}
  return { ok: true };
}

async function getAccessToken(sa) {
  const key = sa.client_email + '|' + sa.project_id;
  if (cachedToken.key === key && cachedToken.exp > now() + 60000) return cachedToken.value;
  const iat = Math.floor(now() / 1000);
  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64url(enc.encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat, exp: iat + 3500,
  })));
  const pemBody = String(sa.private_key).replace(/\\n/g, '\n').replace(/-----BEGIN PRIVATE KEY-----/, '').replace(/-----END PRIVATE KEY-----/, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, enc.encode(header + '.' + claim));
  const assertion = header + '.' + claim + '.' + b64url(sig);
  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(assertion),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw new Error('fcm_token_failed: ' + (data.error_description || data.error || r.status));
  cachedToken = { key, value: data.access_token, exp: now() + (Number(data.expires_in) || 3500) * 1000 };
  return data.access_token;
}

async function sendOne(accessToken, projectId, token, title, body, data) {
  const payload = {
    message: {
      token,
      notification: { title: String(title || 'هيتلك').slice(0, 160), body: String(body || '').slice(0, 600) },
      data: Object.fromEntries(Object.entries(data || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [String(k), String(v)])),
      android: { priority: 'high', notification: { sound: 'default', default_vibrate_timings: true } },
    },
  };
  const r = await fetch('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(projectId) + '/messages:send', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const out = await r.json().catch(() => ({}));
  if (r.ok) return { ok: true, name: out.name || '' };
  const errCode = out && out.error && out.error.status || ('http_' + r.status);
  return { ok: false, code: errCode, detail: out && out.error ? out.error.message : '', status: r.status };
}

/* Send a push to all active devices of one user. Never throws.
 * Returns {ok:true, sent, failed} or {skipped:'not_configured'|'no_devices'} or {error}. */
export async function sendPushToUser(env, userId, msg) {
  try {
    const sa = parseServiceAccount(env);
    if (!sa) return { skipped: 'not_configured' };
    if (!userId) return { skipped: 'no_user' };
    const projectId = env.FIREBASE_PROJECT_ID || sa.project_id;
    const rows = await env.DB.prepare('SELECT token FROM device_tokens WHERE user_id = ? AND active = 1 LIMIT 50').bind(userId).all();
    const tokens = (rows.results || []).map((r) => r.token);
    if (!tokens.length) return { skipped: 'no_devices' };
    const accessToken = await getAccessToken(sa);
    let sent = 0, failed = 0;
    for (const token of tokens) {
      const res = await sendOne(accessToken, projectId, token, msg.title, msg.body, msg.data);
      if (res.ok) sent++;
      else {
        failed++;
        if (res.status === 404 || res.code === 'NOT_FOUND' || res.code === 'UNREGISTERED' || /unregistered|not a valid/i.test(res.detail || '')) {
          try { await env.DB.prepare('UPDATE device_tokens SET active = 0, updated_at = ? WHERE token = ?').bind(now(), token).run(); } catch (e) {}
        }
      }
    }
    return { ok: true, sent, failed, total: tokens.length };
  } catch (e) {
    console.error('push err', e && e.message ? e.message : String(e));
    return { error: 'push_failed', detail: String(e && e.message ? e.message : e) };
  }
}
