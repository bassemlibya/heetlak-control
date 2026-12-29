/* HEETLAK — QA / test account provisioning system.
 * Controlled by env: QA_MODE=1 (test environment), QA_PROVISION_KEY (>=16 chars, sent as x-qa-key header),
 * QA_ENV (label, default "test"), and on production hosts additionally QA_ALLOW_PRODUCTION=1 (explicit approval).
 * Passwords are never stored in D1, logs, reports or source. Only PBKDF2 hashes (existing identity.makePw) are stored.
 */
'use strict';
import * as ID from './identity.js';
import { sendEmail } from './mail.js';
import { pushConfigured } from './push.js';

const now = () => Date.now();
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const uid = () => 'u' + now().toString(36) + Math.random().toString(36).slice(2, 6);

export const QA_ROLE_MAP = {
  REST: { role: 'RESTAURANT_OWNER', type: 'rest', labelAr: 'مطعم', labelEn: 'Restaurant' },
  DRV: { role: 'DRIVER', type: null, labelAr: 'مندوب', labelEn: 'Driver' },
  BIZ_PHAR: { role: 'PHARMACY_OWNER', type: 'phar', labelAr: 'صيدلية', labelEn: 'Pharmacy' },
  BIZ_GROC: { role: 'SUPERMARKET_OWNER', type: 'groc', labelAr: 'سوبرماركت', labelEn: 'Supermarket' },
  BIZ_RET: { role: 'STORE_OWNER', type: 'ret', labelAr: 'متجر', labelEn: 'Store' },
  BIZ_HB: { role: 'HOME_BUSINESS_OWNER', type: 'hb', labelAr: 'متجر منزلي', labelEn: 'Home business' },
};
const BIZ_TYPE_MAP = { phar: QA_ROLE_MAP.BIZ_PHAR, groc: QA_ROLE_MAP.BIZ_GROC, ret: QA_ROLE_MAP.BIZ_RET, hb: QA_ROLE_MAP.BIZ_HB };
const PRIVILEGED_PERMS = ['user.manage', 'role.assign', 'role.revoke', 'settings.manage', 'order.refund', 'permission.customize'];

export async function ensureQaSchema(env) {
  const alters = [
    'ALTER TABLE users ADD COLUMN is_qa INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN qa_code TEXT',
    'ALTER TABLE users ADD COLUMN qa_env TEXT',
    'ALTER TABLE users ADD COLUMN qa_created_at INTEGER',
    'ALTER TABLE businesses ADD COLUMN is_qa INTEGER NOT NULL DEFAULT 0',
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  try {
    await env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS qa_accounts (
        user_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, email TEXT NOT NULL, role TEXT NOT NULL,
        business_type TEXT, business_id TEXT, env TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'provisioned',
        email_status TEXT NOT NULL DEFAULT 'not_attempted', created_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_qa_accounts_code ON qa_accounts(code)'),
    ]);
  } catch (e) { console.error('qa schema err', e && e.message); }
}

export function qaConfigStatus(env) {
  const key = env && env.QA_PROVISION_KEY ? String(env.QA_PROVISION_KEY) : '';
  return {
    qa_mode: !!(env && env.QA_MODE === '1'),
    qa_key_set: key.length >= 16,
    qa_env: (env && env.QA_ENV) || '',
    qa_allow_production: !!(env && env.QA_ALLOW_PRODUCTION === '1'),
    resend_configured: !!(env && env.RESEND_API_KEY),
    resend_from: (env && env.RESEND_FROM) || 'noreply@haoma.ly',
    resala_configured: !!(env && (env.RESALA_API_TOKEN || env.RESALA_TOKEN || env.RESALA_API_KEY)),
    resala_sender: (env && env.RESALA_SENDER) || '',
    firebase_push_configured: pushConfigured(env),
    email_verification: 'codes sent by Resend; no auto-verification',
  };
}

function validateAccount(a, idx) {
  const out = { index: idx, code: '', email: '', ok: false, errors: [] };
  if (!a || typeof a !== 'object') { out.errors.push('account_not_object'); return out; }
  const code = typeof a.code === 'string' ? a.code.trim().toUpperCase() : '';
  const email = typeof a.email === 'string' ? a.email.trim().toLowerCase() : '';
  const password = typeof a.password === 'string' ? a.password : '';
  const business_type = typeof a.business_type === 'string' ? a.business_type.trim().toLowerCase() : '';
  out.code = code; out.email = email;
  const m = /^HT-(REST|DRV|BIZ)-(\d{3})$/.exec(code);
  if (!m) out.errors.push('bad_code');
  if (!/^[a-z0-9._-]+@haoma\.ly$/.test(email)) out.errors.push('bad_email_domain');
  if (m && !email.startsWith(code.toLowerCase().replace('ht-', '').replace('-', '') + '@')) {
    // expected rest001@, driver001@, biz001@
    const expected = m[1] === 'REST' ? 'rest' + m[2] : (m[1] === 'DRV' ? 'driver' + m[2] : 'biz' + m[2]);
    if (!email.startsWith(expected + '@')) out.errors.push('email_code_mismatch');
  }
  if (password.length < 12 || password.length > 128) out.errors.push('weak_password');
  else if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) out.errors.push('password_complexity');
  let mapping = null, role = '';
  if (m) {
    if (m[1] === 'REST') { mapping = QA_ROLE_MAP.REST; role = mapping.role; }
    else if (m[1] === 'DRV') { mapping = QA_ROLE_MAP.DRV; role = mapping.role; }
    else {
      if (!['phar', 'groc', 'ret', 'hb'].includes(business_type)) out.errors.push('business_type_required');
      else { mapping = BIZ_TYPE_MAP[business_type]; role = mapping.role; }
    }
  }
  out.role = role;
  out.business_type = mapping && mapping.type ? mapping.type : null;
  out.ok = out.errors.length === 0;
  return out;
}

export async function provisionAccounts(env, admin, body) {
  const accounts = Array.isArray(body && body.accounts) ? body.accounts : null;
  if (!accounts || !accounts.length) return { error: 'accounts_required' };
  if (accounts.length > 50) return { error: 'too_many_accounts' };
  const dry = !!(body && body.dry_run);
  const sendVerification = !(body && body.send_email === false);
  const envLabel = (env.QA_ENV && String(env.QA_ENV).trim()) || 'test';
  const isProd = env.QA_ALLOW_PRODUCTION === '1';
  const validated = accounts.map((a, i) => validateAccount(a, i));
  const seenCode = {}, seenEmail = {};
  for (const v of validated) {
    if (v.code) { if (seenCode[v.code] || seenEmail[v.email]) v.ok = false, v.errors.push('duplicate_in_request'); seenCode[v.code] = 1; }
    if (v.email) seenEmail[v.email] = 1;
  }
  const results = [];
  for (let i = 0; i < validated.length; i++) {
    const v = validated[i]; const src = accounts[i] || {};
    const row = { code: v.code, email: v.email, role: v.role || null, business_type: v.business_type || null, env: envLabel, status: 'rejected', errors: v.errors };
    if (!v.ok) { results.push(row); continue; }
    // Never overwrite an existing account: reject on code, email or synthetic phone.
    const dupEmail = await env.DB.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(v.email).first();
    const dupCode = await env.DB.prepare('SELECT id FROM users WHERE qa_code = ?').bind(v.code).first();
    const dupPhone = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind('QA-' + v.code).first();
    const dupQa = await env.DB.prepare('SELECT user_id FROM qa_accounts WHERE code = ? OR email = ?').bind(v.code, v.email).first();
    if (dupEmail || dupCode || dupPhone || dupQa) { row.errors.push('account_exists'); results.push(row); continue; }
    if (dry) { row.status = 'would_create'; results.push(row); continue; }
    // Hash with the existing production implementation (PBKDF2-SHA256, 100k, random salt).
    const { salt, hash } = await ID.makePw(String(src.password));
    const id = uid(); const hid = ID.haomaId();
    const name = (typeof src.name === 'string' && src.name.trim()) ? src.name.trim().slice(0, 80) : ('QA ' + v.code);
    const phone = 'QA-' + v.code;
    try {
      await env.DB.prepare('INSERT INTO users (id,haoma_id,phone,name,email,password_hash,salt,status,phone_verified,email_verified,is_qa,qa_code,qa_env,qa_created_at,created_at) VALUES (?,?,?,?,?,?,?,?,0,0,1,?,?,?,?)')
        .bind(id, hid, phone, name, v.email, hash, salt, 'active', v.code, envLabel + (isProd ? ':prod-approved' : ''), now(), now()).run();
    } catch (e) { row.errors.push('insert_failed'); results.push(row); continue; }
    try { await ID.ensureRole(env, id, 'CUSTOMER', admin.email); } catch (e) {}
    const rr = await ID.setUserRole(env, admin.email, id, v.role, 'grant', 'QA provisioning ' + v.code);
    let businessId = null;
    if (v.business_type) {
      const label = v.business_type === 'rest' ? QA_ROLE_MAP.REST : BIZ_TYPE_MAP[v.business_type];
      const suffix = v.code.split('-')[2];
      const b = await ID.createBusiness(env, {
        type: v.business_type,
        name_ar: (typeof src.business_name === 'string' && src.business_name.trim()) ? src.business_name.trim().slice(0, 80) : ('QA ' + (label ? label.labelAr : 'نشاط') + ' ' + suffix),
        name_en: (typeof src.business_name_en === 'string' && src.business_name_en.trim()) ? src.business_name_en.trim().slice(0, 80) : ('QA ' + (label ? label.labelEn : 'Business') + ' ' + suffix),
        city: (typeof src.city === 'string' && src.city.trim()) ? src.city.trim() : 'tri',
        owner_user_id: id,
      }, admin.email);
      if (b && b.id) {
        businessId = b.id;
        try { await env.DB.prepare("UPDATE businesses SET is_qa = 1, description = 'QA test business — not a real store' WHERE id = ?").bind(b.id).run(); } catch (e) {}
      }
    }
    let emailStatus = 'not_attempted';
    if (sendVerification) {
      try {
        const res = await sendEmail(env, { to: v.email, subject: 'هيتلك · تم إنشاء حساب اختبار QA', html: qaEmailHtml(v), text: 'HEETLAK QA test account ' + v.code + ' was created. This is a QA identity, not a real customer.' });
        emailStatus = res && res.ok ? 'sent' : ((res && res.error) || 'failed');
      } catch (e) { emailStatus = 'failed'; }
    }
    try {
      await env.DB.prepare('INSERT INTO qa_accounts (user_id,code,email,role,business_type,business_id,env,status,email_status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, v.code, v.email, v.role, v.business_type, businessId, envLabel, 'provisioned', emailStatus, admin.email, now(), now()).run();
    } catch (e) {}
    await ID.identityAudit(env, 'admin', admin.email, 'qa_account_provisioned', 'user', id, null, JSON.stringify({ code: v.code, role: v.role, email: v.email, env: envLabel, business_id: businessId, email_status: emailStatus }), 'qa');
    row.status = 'provisioned'; row.user_id = id; row.business_id = businessId; row.haoma_id = hid; row.email_status = emailStatus; row.errors = [];
    results.push(row);
  }
  return { ok: true, dry_run: dry, env: envLabel, count: results.length, provisioned: results.filter((r) => r.status === 'provisioned').length, results };
}

function qaEmailHtml(v) {
  return `<!doctype html><html lang="ar" dir="rtl"><body style="font-family:Tahoma,Arial,sans-serif;background:#f4f5f7;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:24px;border:1px solid #e5e7eb"><h2 style="margin:0 0 12px">هيتلك · حساب اختبار QA</h2><p style="line-height:1.8">تم إنشاء حساب اختبار للمعرف <b dir="ltr">${String(v.code)}</b> على البريد <b dir="ltr">${String(v.email)}</b>.</p><p style="line-height:1.8;color:#475569">HEETLAK QA test identity ${String(v.code)}. This account is for testing only and is not a real customer.</p><p style="font-size:12px;color:#64748b">لا تحتوي هذه الرسالة على كلمة المرور. · This message never contains your password.</p></div></body></html>`;
}

export async function listQaAccounts(env) {
  let rows = { results: [] };
  try {
    rows = await env.DB.prepare('SELECT q.user_id, q.code, q.email, q.role, q.business_type, q.business_id, q.env, q.status, q.email_status, q.created_at, q.updated_at, u.name, u.haoma_id, u.status AS user_status, u.email_verified, u.last_login_at FROM qa_accounts q LEFT JOIN users u ON u.id = q.user_id ORDER BY q.code ASC').all();
  } catch (e) {}
  const accounts = rows.results || [];
  return { accounts, total: accounts.length, config: qaConfigStatus(env) };
}

export async function qaSelfTest(env, admin, body) {
  const opts = body || {};
  const envLabel = (env.QA_ENV && String(env.QA_ENV).trim()) || 'test';
  const { accounts } = await listQaAccounts(env);
  const config = qaConfigStatus(env);
  const results = [];
  for (const a of accounts) {
    const r = { code: a.code, user_id: a.user_id, email: a.email, role: a.role, env: a.env, checks: {} };
    const u = await env.DB.prepare('SELECT id, status, is_qa, qa_code, email, email_verified, phone_verified FROM users WHERE id = ?').bind(a.user_id).first();
    r.checks.account = { ok: !!(u && u.status === 'active' && u.is_qa === 1), user_status: u ? u.status : 'missing', is_qa: !!(u && u.is_qa), email_verified: !!(u && u.email_verified), phone_verified: !!(u && u.phone_verified) };
    const roles = await ID.activeRoles(env, a.user_id);
    r.checks.roles = { active: roles, expected_primary: a.role, primary_ok: roles.includes(a.role), has_customer: roles.includes('CUSTOMER') };
    const perms = await ID.userPermissions(env, a.user_id, roles);
    const expected = new Set();
    for (const rc of roles) for (const p of (ID.ROLE_PERMS[rc] || [])) expected.add(p);
    const missing = [...expected].filter((p) => !perms.includes(p));
    const unexpected = perms.filter((p) => !expected.has(p));
    const privileged = perms.filter((p) => PRIVILEGED_PERMS.includes(p));
    r.checks.permissions = { count: perms.length, missing, unexpected, privileged, ok: missing.length === 0 && unexpected.length === 0 && (a.role === 'DRIVER' || a.role === 'RESTAURANT_OWNER' || privileged.length === 0) };
    if (a.business_type) {
      const b = await env.DB.prepare('SELECT id, type, name_ar, owner_user_id, status, is_qa FROM businesses WHERE id = ?').bind(a.business_id || '').first();
      r.checks.business = { ok: !!(b && b.owner_user_id === a.user_id && b.type === a.business_type), business_id: b ? b.id : null, type: b ? b.type : null, is_qa: !!(b && b.is_qa) };
    }
    // Real session lifecycle: create, validate, revoke (logout), confirm invalid.
    try {
      const token = await ID.createSession(env, new Request('https://qa.local/api/auth/me', { headers: { 'user-agent': 'heetlak-qa-selftest' } }), a.user_id, a.role);
      const req = new Request('https://qa.local/api/auth/me', { headers: { cookie: 'hi_sid=' + token } });
      const s1 = await ID.getIdentitySession(req, env);
      const th = await sha256(token);
      await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE token_hash = ?').bind(now(), th).run();
      const s2 = await ID.getIdentitySession(req, env);
      r.checks.session = { created: true, valid_before_logout: !!(s1 && s1.userId === a.user_id), valid_after_logout: !!s2, ok: !!(s1 && s1.userId === a.user_id && !s2) };
    } catch (e) { r.checks.session = { ok: false, error: 'session_test_failed' }; }
    try {
      const dr = await env.DB.prepare('SELECT platform, COUNT(*) AS n FROM device_tokens WHERE user_id = ? AND active = 1 GROUP BY platform').bind(a.user_id).all();
      const by = { android: 0, ios: 0, web: 0 };
      for (const x of (dr.results || [])) by[x.platform] = Number(x.n) || 0;
      r.checks.fcm_devices = by;
    } catch (e) { r.checks.fcm_devices = { android: 0, ios: 0, web: 0 }; }
    if (opts.send_test_push && pushConfigured(env)) {
      try {
        const { sendPushToUser } = await import('./push.js');
        r.checks.fcm_push = await sendPushToUser(env, a.user_id, { title: 'هيتلك QA', body: 'إشعار اختبار · QA test push', data: { type: 'qa_test' } });
      } catch (e) { r.checks.fcm_push = { error: 'push_failed' }; }
    }
    if (opts.send_test_email) {
      try {
        const res = await sendEmail(env, { to: a.email, subject: 'هيتلك QA · اختبار البريد', text: 'HEETLAK QA email delivery test for ' + a.code + '.', html: qaEmailHtml({ code: a.code, email: a.email }) });
        r.checks.email = res && res.ok ? { ok: true, provider_id: res.id || null } : { ok: false, error: (res && res.error) || 'failed' };
      } catch (e) { r.checks.email = { ok: false, error: 'send_failed' }; }
    }
    const checks = r.checks;
    r.passed = !!(checks.account.ok && checks.roles.primary_ok && checks.roles.has_customer && checks.permissions.ok && checks.session.ok && (!a.business_type || (checks.business && checks.business.ok)));
    results.push(r);
  }
  const missingConfig = [];
  if (!config.qa_mode) missingConfig.push('QA_MODE=1 (QA provisioning and self-test are disabled on this Worker)');
  if (!config.qa_key_set) missingConfig.push('QA_PROVISION_KEY (16+ characters, sent as x-qa-key)');
  if (!config.qa_env) missingConfig.push('QA_ENV (test environment label)');
  if (!config.resend_configured) missingConfig.push('RESEND_API_KEY (outbound email from haoma.ly; domain haoma.ly must be verified in Resend)');
  if (!config.resala_configured) missingConfig.push('RESALA_API_KEY / RESALA_API_TOKEN (SMS OTP via Resala)');
  if (!config.firebase_push_configured) missingConfig.push('FIREBASE_SERVICE_ACCOUNT (FCM push; plus google-services.json in each Android app and APNs key for iOS)');
  const report = {
    generated_at: now(), generated_by: admin ? admin.email : '', environment: envLabel,
    production_worker: env.ENVIRONMENT === 'production' || env.QA_ALLOW_PRODUCTION === '1',
    config, missing_configuration: missingConfig,
    accounts: results, summary: { total: results.length, passed: results.filter((r) => r.passed).length, failed: results.filter((r) => !r.passed).length },
    not_tested: {
      email_delivery: opts.send_test_email ? 'see checks.email per account' : 'not_run: pass send_test_email=true to send real test emails (needs RESEND_API_KEY and verified haoma.ly domain)',
      otp_sms: 'not_run: needs a real test phone number and RESALA_API_KEY; OTP is never bypassed',
      password_recovery: opts.send_test_email ? 'request reset via POST /api/auth/forgot-password for a QA account and complete it with the emailed code' : 'not_run: email delivery is required to receive the reset code',
      fcm_push: opts.send_test_push ? 'see checks.fcm_push per account' : 'not_run: pass send_test_push=true; needs FIREBASE_SERVICE_ACCOUNT and a registered device token per platform',
      fcm_ios: 'not_run: needs an iOS build with APNs key configured in Firebase; no iOS device is reachable from this Worker',
      order_lifecycle: 'not_run: this self-test never creates orders or financial transactions; run lifecycle tests only in an approved test environment with QA customer credentials',
    },
  };
  await ID.identityAudit(env, 'admin', admin ? admin.email : '', 'qa_selftest_run', 'qa', envLabel, null, JSON.stringify(report.summary), 'qa');
  return report;
}

export default { ensureQaSchema, qaConfigStatus, provisionAccounts, listQaAccounts, qaSelfTest };
