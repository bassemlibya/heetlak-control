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

export async function sendPushToUser(env, userId, payload) {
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

export default { vapidPublicKey, createVapidJwt, sendPush, sendPushToUser };
