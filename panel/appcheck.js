/* HEETLAK — Firebase App Check verification at the edge (Web Crypto, no heavy deps).
 * Verifies the X-Firebase-AppCheck header JWT against Firebase's JWKS.
 * Opt-in: only enforced when env.APP_CHECK_ENFORCE === '1'. Otherwise returns
 * { ok: true, enforced: false } so existing clients keep working.
 *
 * Required env (optional):
 *   APP_CHECK_ENFORCE       — '1' to enforce
 *   FIREBASE_PROJECT_NUMBER — Firebase project number (default 347065359760)
 */
'use strict';

const DEFAULT_PROJECT_NUMBER = '347065359760';
const JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';

let _jwksCache = null;
let _jwksExpiry = 0;

async function fetchJwks() {
  const now = Date.now();
  if (_jwksCache && now < _jwksExpiry) return _jwksCache;
  const res = await fetch(JWKS_URL, { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new Error('jwks_fetch_failed');
  const data = await res.json();
  _jwksCache = data;
  // Cache for 5 minutes.
  _jwksExpiry = now + 5 * 60 * 1000;
  return data;
}

function b64urlDecode(s) {
  let t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function textDecode(bytes) { return new TextDecoder().decode(bytes); }

async function importJwk(jwk) {
  // RS256 public key.
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
}

export async function verifyAppCheck(request, env) {
  const enforced = !!(env && String(env.APP_CHECK_ENFORCE || '') === '1');
  const projectNumber = String((env && env.FIREBASE_PROJECT_NUMBER) || DEFAULT_PROJECT_NUMBER);
  const token = request && request.headers ? request.headers.get('X-Firebase-AppCheck') : null;

  if (!enforced) {
    return { ok: true, enforced: false, payload: null };
  }
  if (!token) {
    return { ok: false, enforced: true, error: 'missing_app_check_token' };
  }

  try {
    const parts = String(token).split('.');
    if (parts.length !== 3) return { ok: false, enforced: true, error: 'bad_token_format' };
    const header = JSON.parse(textDecode(b64urlDecode(parts[0])));
    const payload = JSON.parse(textDecode(b64urlDecode(parts[1])));
    const signature = b64urlDecode(parts[2]);

    if (header.alg !== 'RS256') return { ok: false, enforced: true, error: 'bad_alg' };

    // Claims validation.
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp < now) return { ok: false, enforced: true, error: 'token_expired' };
    if (typeof payload.iat !== 'number' || payload.iat > now + 60) return { ok: false, enforced: true, error: 'bad_iat' };
    const expectedIssuer = 'https://firebaseappcheck.googleapis.com/' + projectNumber;
    if (payload.iss !== expectedIssuer) return { ok: false, enforced: true, error: 'bad_issuer' };
    const expectedAudience = 'projects/' + projectNumber;
    if (payload.aud !== expectedAudience) return { ok: false, enforced: true, error: 'bad_audience' };

    // Signature verification.
    const jwks = await fetchJwks();
    const keys = (jwks && Array.isArray(jwks.keys)) ? jwks.keys : [];
    const jwk = keys.find((k) => k && k.kid === header.kid);
    if (!jwk) return { ok: false, enforced: true, error: 'unknown_key' };

    const key = await importJwk(jwk);
    const signingInput = new TextEncoder().encode(parts[0] + '.' + parts[1]);
    const valid = await crypto.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      key,
      signature,
      signingInput
    );
    if (!valid) return { ok: false, enforced: true, error: 'bad_signature' };

    return { ok: true, enforced: true, payload };
  } catch (e) {
    return { ok: false, enforced: true, error: 'verify_error', detail: String(e && e.message ? e.message : e) };
  }
}

export default { verifyAppCheck, fetchJwks };