/* HEETLAK — Firebase Cloud Messaging (FCM) HTTP v1 sender.
 * Uses a Google Service Account stored in Cloudflare secret FCM_SERVICE_ACCOUNT
 * (the full JSON string). Mints an OAuth 2.0 access token via an RS256 JWT,
 * caches it per isolate, and POSTs to messages:send. No SDK dependency.
 *
 * Required env (Cloudflare Secrets):
 *   FCM_SERVICE_ACCOUNT  — full service-account JSON (client_email, private_key, project_id)
 * Optional:
 *   FCM_PROJECT_ID       — override project id (defaults to service account project_id)
 */
'use strict';

function b64urlEncodeBytes(bytes) {
  let s = btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlEncodeText(text) { return b64urlEncodeBytes(new TextEncoder().encode(text)); }

async function importPrivateKey(pem) {
  const cleaned = String(pem || '').replace(/-----BEGIN PRIVATE KEY-----/g, '').replace(/-----END PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const bin = atob(cleaned);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return crypto.subtle.importKey('pkcs8', bytes.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

let _cachedToken = null;
let _cachedExpiry = 0;

async function getAccessToken(env) {
  if (!env || !env.FCM_SERVICE_ACCOUNT) return null;
  const now = Math.floor(Date.now() / 1000);
  if (_cachedToken && now < _cachedExpiry - 60) return _cachedToken;
  let sa;
  try { sa = JSON.parse(env.FCM_SERVICE_ACCOUNT); } catch (e) { return null; }
  if (!sa || !sa.client_email || !sa.private_key) return null;
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const unsigned = b64urlEncodeText(JSON.stringify(header)) + '.' + b64urlEncodeText(JSON.stringify(claim));
  let key;
  try { key = await importPrivateKey(sa.private_key); } catch (e) { return null; }
  const sig = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  const jwt = unsigned + '.' + b64urlEncodeBytes(new Uint8Array(sig));
  let res;
  try {
    res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + encodeURIComponent(jwt),
    });
  } catch (e) { return null; }
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data || !data.access_token) return null;
  _cachedToken = data.access_token;
  _cachedExpiry = now + (Number(data.expires_in) || 3600);
  return _cachedToken;
}

export function fcmConfigured(env) {
  return !!(env && env.FCM_SERVICE_ACCOUNT);
}

export async function sendFcm(env, token, message) {
  // message: { notification: {title, body, image}, data: {...}, android?, apns?, webpush? }
  if (!env || !env.FCM_SERVICE_ACCOUNT) return { error: 'fcm_not_configured' };
  if (!token) return { error: 'no_token' };
  const projectId = (env.FCM_PROJECT_ID || '').trim() || (function () { try { return JSON.parse(env.FCM_SERVICE_ACCOUNT).project_id; } catch (e) { return ''; } })();
  if (!projectId) return { error: 'no_project_id' };
  const accessToken = await getAccessToken(env);
  if (!accessToken) return { error: 'token_exchange_failed' };
  const body = { message: Object.assign({ token: String(token) }, message || {}) };
  let res;
  try {
    res = await fetch('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(projectId) + '/messages:send', {
      method: 'POST',
      headers: { 'authorization': 'Bearer ' + accessToken, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) { return { error: 'network', detail: String(e && e.message ? e.message : e) }; }
  const text = await res.text().catch(() => '');
  if (res.ok) return { ok: true };
  // FCM returns UNREGISTERED for invalid tokens.
  if (res.status === 404 || res.status === 410 || /UNREGISTERED/i.test(text)) return { error: 'unregistered', status: res.status, detail: text.slice(0, 200) };
  if (res.status === 429) return { error: 'rate_limited', status: res.status };
  return { error: 'fcm_failed', status: res.status, detail: text.slice(0, 200) };
}

export async function sendFcmToTokens(env, tokens, message) {
  const out = [];
  for (const t of (tokens || [])) {
    const r = await sendFcm(env, t, message);
    out.push({ token: t, ...r });
  }
  return out;
}

export async function sendFcmToUser(env, userId, message) {
  // Fetch FCM tokens for this user from D1.
  let rows = [];
  try {
    const r = await env.DB.prepare('SELECT token FROM fcm_tokens WHERE user_id = ?').bind(userId).all();
    rows = r.results || [];
  } catch (e) { return { error: 'db_error' }; }
  const tokens = rows.map((r) => r.token).filter(Boolean);
  const results = await sendFcmToTokens(env, tokens, message);
  // Remove unregistered tokens.
  for (let i = 0; i < results.length; i++) {
    if (results[i] && results[i].error === 'unregistered') {
      try { await env.DB.prepare('DELETE FROM fcm_tokens WHERE user_id = ? AND token = ?').bind(userId, tokens[i]).run(); } catch (e) {}
    }
  }
  return { results };
}

export default { fcmConfigured, getAccessToken, sendFcm, sendFcmToTokens, sendFcmToUser };
