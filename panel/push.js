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

export default { ensurePushSchema, registerDevice, unregisterDevice, sendPushToUser, pushConfigured };
