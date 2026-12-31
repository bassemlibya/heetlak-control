/* HEETLAK CONTROL — Unified Identity & Multi-Role (worker side, Phase 1) */
'use strict';

import { sendSmsHelper } from './comm.js';
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const now = () => Date.now();
function normalizePhone(raw) {
  let p = String(raw || '').trim().replace(/[\s-]/g, '');
  if (!p) return '';
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('0')) p = p.slice(1);
  if (!p.startsWith('218')) p = '218' + p;
  return p;
}
function isEmail(v) { return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()); }
function strongPw(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return false;
  if (!/[A-Za-z]/.test(pw)) return false;
  if (!/[0-9]/.test(pw)) return false;
  return true;
}

const ROLES = [
  { code: 'CUSTOMER', ar: 'عميل', en: 'Customer' },
  { code: 'MERCHANT', ar: 'تاجر', en: 'Merchant' },
  { code: 'BUSINESS_OWNER', ar: 'مالك النشاط', en: 'Business owner' },
  { code: 'STORE_MANAGER', ar: 'مدير المتجر', en: 'Store manager' },
  { code: 'EMPLOYEE', ar: 'موظف', en: 'Employee' },
  { code: 'DRIVER', ar: 'مندوب', en: 'Driver' },
  { code: 'RESTAURANT_OWNER', ar: 'صاحب مطعم', en: 'Restaurant owner' },
  { code: 'PHARMACY_OWNER', ar: 'صاحب صيدلية', en: 'Pharmacy owner' },
  { code: 'SUPERMARKET_OWNER', ar: 'صاحب سوبرماركت', en: 'Supermarket owner' },
  { code: 'STORE_OWNER', ar: 'صاحب متجر', en: 'Store owner' },
  { code: 'HOME_BUSINESS_OWNER', ar: 'صاحب مشروع منزلي', en: 'Home business owner' },
  { code: 'SUPPORT_AGENT', ar: 'موظف دعم', en: 'Support agent' },
  { code: 'OPERATIONS_MANAGER', ar: 'مدير عمليات', en: 'Operations manager' },
  { code: 'FINANCE_MANAGER', ar: 'مدير مالي', en: 'Finance manager' },
  { code: 'ADMINISTRATOR', ar: 'مسؤول إدارة', en: 'Administrator' },
  { code: 'ADMIN', ar: 'مدير النظام', en: 'Admin' },
  { code: 'SYSTEM_OWNER', ar: 'مالك النظام', en: 'System owner' },
];

const PERMISSIONS = [
  'user.read', 'user.manage', 'role.assign', 'role.revoke',
  'business.read', 'business.manage', 'business.owner.link',
  'store.read', 'store.manage', 'store.member.manage',
  'order.read', 'order.accept', 'order.update', 'order.refund',
  'product.read', 'product.manage', 'price.manage',
  'revenue.read', 'report.read', 'report.manage',
  'employee.invite', 'employee.manage', 'permission.customize',
  'audit.read', 'settings.manage', 'notification.send',
];

const ROLE_PERMS = {
  CUSTOMER: ['order.read'],
  MERCHANT: ['business.read', 'store.read', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read'],
  BUSINESS_OWNER: ['business.read', 'business.manage', 'store.read', 'store.manage', 'store.member.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read', 'employee.invite', 'employee.manage', 'permission.customize'],
  STORE_MANAGER: ['store.read', 'store.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read', 'employee.manage'],
  EMPLOYEE: ['order.read', 'product.read'],
  DRIVER: ['order.read', 'order.update'],
  ADMIN: ['user.read', 'user.manage', 'role.assign', 'role.revoke', 'business.read', 'store.read', 'order.read', 'order.refund', 'report.read', 'report.manage', 'audit.read', 'notification.send'],
  ADMINISTRATOR: ['user.read', 'user.manage', 'role.assign', 'role.revoke', 'business.read', 'store.read', 'order.read', 'order.refund', 'report.read', 'report.manage', 'audit.read', 'notification.send'],
  RESTAURANT_OWNER: ['business.read', 'business.manage', 'store.read', 'store.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read'],
  PHARMACY_OWNER: ['business.read', 'business.manage', 'store.read', 'store.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read'],
  SUPERMARKET_OWNER: ['business.read', 'business.manage', 'store.read', 'store.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read'],
  STORE_OWNER: ['business.read', 'business.manage', 'store.read', 'store.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read'],
  HOME_BUSINESS_OWNER: ['business.read', 'business.manage', 'store.read', 'store.manage', 'order.read', 'order.accept', 'order.update', 'product.read', 'product.manage', 'price.manage', 'revenue.read'],
  SUPPORT_AGENT: ['user.read', 'order.read', 'report.read', 'audit.read'],
  OPERATIONS_MANAGER: ['user.read', 'business.read', 'store.read', 'order.read', 'order.update', 'report.read', 'report.manage', 'audit.read'],
  FINANCE_MANAGER: ['user.read', 'order.read', 'revenue.read', 'report.read', 'report.manage', 'audit.read'],
  SYSTEM_OWNER: PERMISSIONS.slice(),
};

async function ensureIdentitySchema(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, haoma_id TEXT NOT NULL UNIQUE, phone TEXT UNIQUE,
      name TEXT NOT NULL, email TEXT, password_hash TEXT NOT NULL, salt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active', phone_verified INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, last_login_at INTEGER)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT NOT NULL, role_code TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
      granted_by TEXT, granted_at INTEGER NOT NULL, suspended_at INTEGER, suspend_reason TEXT,
      PRIMARY KEY (user_id, role_code))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS roles (code TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT, description TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS permissions (code TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS role_permissions (role_code TEXT NOT NULL, permission_code TEXT NOT NULL, PRIMARY KEY (role_code, permission_code))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_permissions (user_id TEXT NOT NULL, permission_code TEXT NOT NULL, allow INTEGER NOT NULL, PRIMARY KEY (user_id, permission_code))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS businesses (id TEXT PRIMARY KEY, type TEXT, name_ar TEXT, name_en TEXT, city TEXT, owner_user_id TEXT, status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, business_id TEXT NOT NULL, name TEXT, city TEXT, status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS business_members (id TEXT PRIMARY KEY, business_id TEXT NOT NULL, store_id TEXT, user_id TEXT NOT NULL, position TEXT, permissions TEXT, start_at INTEGER, end_at INTEGER, status TEXT NOT NULL DEFAULT 'active', granted_by TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS invitations (id TEXT PRIMARY KEY, type TEXT, target TEXT, role_code TEXT, business_id TEXT, store_id TEXT, token TEXT, status TEXT NOT NULL DEFAULT 'pending', expires_at INTEGER, created_by TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS role_assignments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, role_code TEXT NOT NULL, action TEXT NOT NULL, actor TEXT, reason TEXT, ts INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS identity_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, active_role TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS otp_codes (id TEXT PRIMARY KEY, phone TEXT NOT NULL, code TEXT NOT NULL, code_hash TEXT, purpose TEXT NOT NULL DEFAULT 'registration', attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS identity_audit (id TEXT PRIMARY KEY, actor_type TEXT, actor_id TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, old_value TEXT, new_value TEXT, scope TEXT, ts INTEGER NOT NULL, prev_hash TEXT, hash TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS identity_throttle (key TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)`),
    // Performance indexes for common identity queries (idempotent).
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_code, status)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_identity_sessions_user ON identity_sessions(user_id)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_identity_audit_ts ON identity_audit(ts)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_role_assignments_user ON role_assignments(user_id, ts)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_business_members_user ON business_members(user_id)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_business_members_biz ON business_members(business_id)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_stores_business ON stores(business_id)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_businesses_owner ON businesses(owner_user_id)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_invitations_target ON invitations(target, status)`),
  ]);
  // Session device columns (idempotent; used by the customer account center).
  for (const sql of ['ALTER TABLE identity_sessions ADD COLUMN user_agent TEXT', 'ALTER TABLE identity_sessions ADD COLUMN last_seen_at INTEGER']) {
    try { await env.DB.prepare(sql).run(); } catch (e) {}
  }
  for (const sql of [
    'ALTER TABLE otp_codes ADD COLUMN code_hash TEXT',
    'ALTER TABLE otp_codes ADD COLUMN purpose TEXT NOT NULL DEFAULT \'registration\'',
    'ALTER TABLE otp_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0',
  ]) {
    try { await env.DB.prepare(sql).run(); } catch (e) {}
  }
  // seed roles
  for (const r of ROLES) {
    try { await env.DB.prepare('INSERT OR IGNORE INTO roles (code,name_ar,name_en,description) VALUES (?,?,?,?)').bind(r.code, r.ar, r.en, '').run(); } catch (e) {}
  }
  // seed permissions
  for (const p of PERMISSIONS) {
    try { await env.DB.prepare('INSERT OR IGNORE INTO permissions (code,name_ar,name_en) VALUES (?,?,?)').bind(p, p, p).run(); } catch (e) {}
  }
  // seed role_permissions
  for (const [role, perms] of Object.entries(ROLE_PERMS)) {
    for (const perm of perms) {
      try { await env.DB.prepare('INSERT OR IGNORE INTO role_permissions (role_code,permission_code) VALUES (?,?)').bind(role, perm).run(); } catch (e) {}
    }
  }
}

function haomaId() {
  const b = crypto.getRandomValues(new Uint8Array(4));
  return 'H' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function getIdentitySession(request, env) {
  const token = getCookie(request, 'hi_sid');
  if (!token) return null;
  const th = await sha256(token);
  const row = await env.DB.prepare('SELECT s.expires_at, s.revoked_at, s.active_role, u.id, u.haoma_id, u.phone, u.name, u.email, u.status FROM identity_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').bind(th).first();
  if (!row) return null;
  if (row.revoked_at) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare('DELETE FROM identity_sessions WHERE token_hash = ?').bind(th).run();
    return null;
  }
  if (row.status !== 'active') return null;
  return { token, tokenHash: th, userId: row.id, haomaId: row.haoma_id, phone: row.phone, name: row.name, email: row.email, activeRole: row.active_role || 'CUSTOMER' };
}

function getCookie(request, name) {
  const h = request.headers.get('cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
function makeSessionCookie(request, token, maxAgeSec, name, sameSite) {
  const https = new URL(request.url).protocol === 'https:';
  // Browsers reject SameSite=None without Secure, so fall back to Lax on plain http (local dev).
  const ss = sameSite === 'None' && !https ? 'Lax' : (sameSite || 'Strict');
  return `${name}=${token}; Path=/; HttpOnly; SameSite=${ss}; Max-Age=${maxAgeSec}${https ? '; Secure' : ''}`;
}

const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;

async function userRoles(env, userId) {
  const rows = await env.DB.prepare('SELECT role_code, status FROM user_roles WHERE user_id = ?').bind(userId).all();
  return (rows.results || []).map((r) => ({ code: r.role_code, status: r.status }));
}
async function activeRoles(env, userId) {
  const rs = await userRoles(env, userId);
  return rs.filter((r) => r.status === 'active').map((r) => r.code);
}
async function userPermissions(env, userId, roles) {
  const set = new Set();
  for (const rc of roles) {
    const rows = await env.DB.prepare('SELECT permission_code FROM role_permissions WHERE role_code = ?').bind(rc).all();
    for (const r of (rows.results || [])) set.add(r.permission_code);
  }
  // exceptions
  const ex = await env.DB.prepare('SELECT permission_code, allow FROM user_permissions WHERE user_id = ?').bind(userId).all();
  for (const r of (ex.results || [])) {
    if (r.allow) set.add(r.permission_code); else set.delete(r.permission_code);
  }
  return [...set];
}
function hasPermission(perms, code) {
  return Array.isArray(perms) && (perms.includes(code) || perms.includes('*'));
}

async function identityAudit(env, actorType, actorId, action, targetType, targetId, oldVal, newVal, scope) {
  try {
    const last = await env.DB.prepare('SELECT hash FROM identity_audit ORDER BY ts DESC LIMIT 1').first();
    const prev = (last && last.hash) ? last.hash : 'genesis';
    const ts = now();
    const id = 'ia' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const payload = JSON.stringify([prev, id, ts, action, actorType, actorId, targetType, targetId, oldVal, newVal, scope]);
    // simple hash
    let h = 2166136261;
    for (let i = 0; i < payload.length; i++) { h ^= payload.charCodeAt(i); h = Math.imul(h, 16777619); }
    const hash = (h >>> 0).toString(16).padStart(8, '0');
    await env.DB.prepare('INSERT INTO identity_audit (id,actor_type,actor_id,action,target_type,target_id,old_value,new_value,scope,ts,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, actorType || '', actorId || '', action, targetType || '', targetId || '', oldVal || null, newVal || null, scope || '', ts, prev, hash).run();
  } catch (e) { console.error('identity_audit err', e && e.message); }
}

async function ensureDefaultRole(env, userId, actor) {
  try {
    await env.DB.prepare('INSERT OR IGNORE INTO user_roles (user_id,role_code,status,granted_by,granted_at) VALUES (?,?,?,?,?)').bind(userId, 'CUSTOMER', 'active', actor || 'system', now()).run();
    await env.DB.prepare('INSERT INTO role_assignments (id,user_id,role_code,action,actor,reason,ts) VALUES (?,?,?,?,?,?,?)').bind(uid(), userId, 'CUSTOMER', 'grant', actor || 'system', 'default', now()).run();
  } catch (e) {}
}

async function register(env, body) {
  const phoneRaw = typeof body.phone === 'string' ? body.phone.trim() : '';
  const phone = normalizePhone(phoneRaw);
  const password = typeof body.password === 'string' ? body.password : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!phone || !/^218[0-9]{9,10}$/.test(phone)) return { error: 'bad_phone' };
  if (!strongPw(password)) return { error: 'weak_password' };
  if (name.length < 2) return { error: 'name_required' };
  const email = typeof body.email === 'string' && body.email.trim() ? body.email.trim().toLowerCase() : null;
  if (!email) return { error: 'email_required' };
  if (!isEmail(email)) return { error: 'bad_email' };
  // check existing phone
  const ex = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (ex) return { error: 'phone_taken' };
  if (email) {
    const exE = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (exE) return { error: 'email_taken' };
  }
  const { salt, hash } = await makePw(password);
  const id = uid();
  const hid = haomaId();
  try {
    await env.DB.prepare('INSERT INTO users (id,haoma_id,phone,name,email,password_hash,salt,status,phone_verified,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(id, hid, phone, name, email, hash, salt, 'active', 0, now()).run();
  } catch (e) { return { error: 'register_failed', detail: String(e && e.message) }; }
  await ensureDefaultRole(env, id, 'self');
  await identityAudit(env, 'user', id, 'user_registered', 'user', id, null, JSON.stringify({ phone, name, haomaId: hid }), '');
  return { ok: true, userId: id, haomaId: hid };
}

function phoneCandidates(raw) {
  const set = new Set();
  const add = (v) => { v = String(v || '').trim().replace(/[\s-]/g, ''); if (v) set.add(v); };
  add(raw);
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  add(digits);
  add(normalizePhone(raw));
  // leading-zero / country-code variants for legacy stored phones
  if (digits) {
    if (digits.startsWith('0')) add(digits.slice(1));
    else add('0' + digits);
    if (digits.startsWith('218')) { add(digits.slice(3)); add('0' + digits.slice(3)); }
    else { add('218' + digits.replace(/^0/, '')); add('0' + digits.replace(/^218/, '')); }
  }
  // also try the form without a leading country code but with leading 0
  const noCc = digits.replace(/^218/, '');
  if (noCc) { add(noCc); if (!noCc.startsWith('0')) add('0' + noCc); }
  return [...set];
}

async function login(env, identifier, password) {
  let row = null;
  const id = String(identifier || '').trim();
  if (isEmail(id)) {
    row = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(id.toLowerCase()).first();
  } else {
    for (const cand of phoneCandidates(id)) {
      row = await env.DB.prepare('SELECT * FROM users WHERE phone = ?').bind(cand).first();
      if (row) break;
    }
  }
  if (!row) return { error: 'bad_credentials' };
  if (row.status !== 'active') return { error: 'account_suspended' };
  const hash = await hashPw(password, row.salt);
  if (!safeEq(hash, row.password_hash)) return { error: 'bad_credentials' };
  await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), row.id).run();
  return { ok: true, user: row };
}

async function forgotPassword(env, identifier) {
  const id = String(identifier || '').trim();
  let u = null;
  if (isEmail(id)) {
    u = await env.DB.prepare('SELECT id, status, phone, email FROM users WHERE email = ?').bind(id.toLowerCase()).first();
  } else {
    for (const cand of phoneCandidates(id)) {
      u = await env.DB.prepare('SELECT id, status, phone, email FROM users WHERE phone = ?').bind(cand).first();
      if (u) break;
    }
  }
  // Do not reveal existence: return ok either way, but only send if the account exists and is active.
  if (!u || u.status !== 'active') return { ok: true };
  // OTP key: phone if available, otherwise the email (for email-only accounts).
  let key = '';
  if (u.phone) key = normalizePhone(u.phone);
  else if (u.email) key = String(u.email).trim().toLowerCase();
  if (!key) return { ok: true };
  const recipient = (u.email && isEmail(u.email)) ? String(u.email).trim().toLowerCase() : (isEmail(id) ? id.toLowerCase() : '');
  const r = await sendOtp(env, key, 'password_reset', recipient);
  if (r && r.error) return r;
  return { ok: true };
}

async function resetPassword(env, identifier, code, newPassword) {
  const id = String(identifier || '').trim();
  if (!strongPw(newPassword)) return { error: 'weak_password' };
  let row = null;
  if (isEmail(id)) {
    row = await env.DB.prepare('SELECT id, salt, phone, email FROM users WHERE email = ?').bind(id.toLowerCase()).first();
  } else {
    for (const cand of phoneCandidates(id)) {
      row = await env.DB.prepare('SELECT id, salt, phone, email FROM users WHERE phone = ?').bind(cand).first();
      if (row) break;
    }
  }
  if (!row) return { error: 'not_found' };
  // OTP key: phone if available, otherwise the email (for email-only accounts).
  let key = '';
  if (row.phone) key = normalizePhone(row.phone);
  else if (row.email) key = String(row.email).trim().toLowerCase();
  if (!key) return { error: 'bad_phone' };
  // If a code is provided, verify it (single-use). Otherwise require a recently-used password_reset OTP.
  if (code) {
    const vr = await verifyOtp(env, key, code, 'password_reset');
    if (vr && vr.error) return vr;
  } else {
    const recent = await env.DB.prepare('SELECT id FROM otp_codes WHERE phone = ? AND purpose = ? AND used = 1 AND created_at > ? ORDER BY created_at DESC LIMIT 1').bind(key, 'password_reset', now() - 10 * 60 * 1000).first();
    if (!recent) return { error: 'not_verified' };
  }
  const { salt, hash } = await makePw(newPassword);
  await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, row.id).run();
  await revokeSessions(env, row.id);
  await identityAudit(env, 'user', row.id, 'password_reset', 'user', row.id, null, null, '');
  return { ok: true };
}

async function changePassword(env, session, currentPassword, newPassword) {
  if (!session) return { error: 'unauthorized' };
  if (!strongPw(newPassword)) return { error: 'weak_password' };
  const row = await env.DB.prepare('SELECT id, password_hash, salt FROM users WHERE id = ?').bind(session.userId).first();
  if (!row) return { error: 'not_found' };
  const curHash = await hashPw(currentPassword, row.salt);
  if (!safeEq(curHash, row.password_hash)) return { error: 'bad_credentials' };
  const { salt, hash } = await makePw(newPassword);
  await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, row.id).run();
  // revoke other sessions
  try { await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND token_hash <> ?').bind(now(), row.id, session.tokenHash).run(); } catch (e) {}
  await identityAudit(env, 'user', row.id, 'password_changed', 'user', row.id, null, null, '');
  return { ok: true };
}

async function isRestaurantOperator(env, userId) {
  try {
    const roles = await activeRoles(env, userId);
    return Array.isArray(roles) && roles.includes('RESTAURANT_OWNER');
  } catch (e) { return false; }
}

async function createSession(env, request, userId, activeRole) {
  // Restaurant operators are limited to 3 concurrent active sessions.
  if (await isRestaurantOperator(env, userId)) {
    try {
      const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM identity_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(userId, now()).first();
      if (Number(c && c.n) >= 3) return null;
    } catch (e) {}
  }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const th = await sha256(token);
  let ua = '';
  try { ua = String((request && request.headers && request.headers.get('user-agent')) || '').slice(0, 200); } catch (e) {}
  try {
    await env.DB.prepare('INSERT INTO identity_sessions (token_hash,user_id,active_role,created_at,expires_at,user_agent,last_seen_at) VALUES (?,?,?,?,?,?,?)')
      .bind(th, userId, activeRole || 'CUSTOMER', now(), now() + SESSION_TTL, ua, now()).run();
  } catch (e) {
    await env.DB.prepare('INSERT INTO identity_sessions (token_hash,user_id,active_role,created_at,expires_at) VALUES (?,?,?,?,?)')
      .bind(th, userId, activeRole || 'CUSTOMER', now(), now() + SESSION_TTL).run();
  }
  return token;
}

async function listSessions(env, userId) {
  try {
    const r = await env.DB.prepare('SELECT token_hash, user_agent, created_at, last_seen_at, expires_at, active_role FROM identity_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC').bind(userId, now()).all();
    return (r.results || []).map((x) => ({ id: x.token_hash, user_agent: x.user_agent || '', created_at: x.created_at, last_seen_at: x.last_seen_at, expires_at: x.expires_at, active_role: x.active_role || 'CUSTOMER' }));
  } catch (e) { return []; }
}

async function revokeSession(env, userId, sessionId) {
  try {
    await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND token_hash = ?').bind(now(), userId, sessionId).run();
    return { ok: true };
  } catch (e) { return { error: 'server_error' }; }
}

function toIntlPhone(phone) {
  let p = String(phone || '').replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = p.slice(1);
  if (!p.startsWith('218')) p = '218' + p;
  return p;
}

async function sendEmailHelper(env, opts) {
  const key = env && env.RESEND_API_KEY;
  if (!key) return { error: 'resend_not_configured' };
  const to = Array.isArray(opts.to) ? opts.to : [opts.to];
  if (!to.length || !to[0]) return { error: 'bad_to' };
  if (typeof opts.subject !== 'string' || !opts.subject.trim()) return { error: 'bad_subject' };
  const from = (typeof opts.from === 'string' && opts.from.trim()) ? opts.from.trim() : 'heetlak@haoma.ly';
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

async function sendOtp(env, phone, purpose, email) {
  purpose = (typeof purpose === 'string' && purpose.trim()) ? purpose.trim() : 'registration';
  const p = isEmail(phone) ? String(phone).trim().toLowerCase() : normalizePhone(phone);
  if (!p) return { error: 'bad_phone' };
  // resend cooldown: 60s between sends for same phone+purpose
  try {
    const last = await env.DB.prepare('SELECT created_at FROM otp_codes WHERE phone = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1').bind(p, purpose).first();
    if (last && (now() - Number(last.created_at) < 60 * 1000)) {
      return { error: 'cooldown', retry: Math.ceil((60 * 1000 - (now() - Number(last.created_at))) / 1000) };
    }
  } catch (e) {}
  const id = uid();
  const token = env && (env.RESALA_API_TOKEN || env.RESALA_TOKEN || env.RESALA_API_KEY);
  let code = null;
  let delivered = false;
  let channel = null;
  let smsErr = null;
  let emailErr = null;
  // 1) Try SMS first.
  if (token) {
    try {
      const testMode = env && (env.RESALA_TEST === '1' || env.RESALA_TEST === 'true');
      const sender = (env && env.RESALA_SENDER) ? String(env.RESALA_SENDER).trim() : 'Resala';
      let url = 'https://dev.resala.ly/api/v1/pins?len=4&service_name=' + encodeURIComponent('HEETLAK');
      if (sender) url += '&sender=' + encodeURIComponent(sender);
      if (testMode) url += '&test';
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: toIntlPhone(p) }),
      });
      const data = await r.json().catch(() => ({}));
      const hasErr = data && (data.error || data.type === 'InsufficientCredit' || data.type === 'error' || data.success === false);
      if (r.ok && data && data.pin && !hasErr) { code = String(data.pin); delivered = true; channel = 'sms'; }
      else { smsErr = (data && (data.type || data.error || data.message || data.detail)) || (!r.ok ? ('http_' + r.status) : 'sms_failed'); }
      // Log for diagnostics (visible in worker logs).
      try { console.log('Resala SMS result:', JSON.stringify({ ok: r.ok, status: r.status, data })); } catch (e) {}
    } catch (e) { smsErr = String(e && e.message ? e.message : e); }
  }
  // 2) Fallback: send code by email if SMS did not deliver.
  if (!delivered) {
    code = String(1000 + Math.floor(Math.random() * 9000));
    // resolve recipient email
    let recipient = (typeof email === 'string' && email.trim()) ? email.trim().toLowerCase() : '';
    if (!recipient || !isEmail(recipient)) {
      try {
        const u = await env.DB.prepare('SELECT email FROM users WHERE phone = ?').bind(p).first();
        if (u && u.email) recipient = String(u.email).trim().toLowerCase();
      } catch (e) {}
    }
    if (recipient && isEmail(recipient)) {
      const r = await sendEmailHelper(env, {
        from: 'heetlak@haoma.ly',
        to: recipient,
        subject: 'HEETLAK verification code',
        text: 'Your verification code is: ' + code + '\nIt expires in 10 minutes.',
      });
      if (r && r.ok) { delivered = true; channel = 'email'; }
      else { emailErr = (r && (r.detail || r.error)) || 'email_failed'; }
    }
  }
  if (!code) return { error: 'sms_send_failed', detail: 'no_code' };
  // If nothing delivered and no debug mode, fail.
  if (!delivered && !(env && env.DEBUG_OTP === '1')) {
    if (!token && !env.RESEND_API_KEY) {
      // no providers configured; still store code (dev)
    } else {
      return { error: 'otp_delivery_failed', detail: { sms: smsErr, email: emailErr } };
    }
  }
  const codeHash = await sha256(code);
  await env.DB.prepare('INSERT INTO otp_codes (id,phone,code,code_hash,purpose,expires_at,used,attempts,created_at) VALUES (?,?,?,?,?,?,0,0,?)')
    .bind(id, p, '', codeHash, purpose, now() + 10 * 60 * 1000, now()).run();
  if (env && env.DEBUG_OTP === '1') return { ok: true, id, code, channel };
  return { ok: true, id, channel };
}

async function verifyOtp(env, phone, code, purpose) {
  purpose = (typeof purpose === 'string' && purpose.trim()) ? purpose.trim() : 'registration';
  const p = isEmail(phone) ? String(phone).trim().toLowerCase() : normalizePhone(phone);
  const c = String(code || '').trim();
  if (!p || !c) return { error: 'bad_code' };
  const codeHash = await sha256(c);
  // find latest unused otp for phone+purpose
  const row = await env.DB.prepare('SELECT * FROM otp_codes WHERE phone = ? AND purpose = ? AND used = 0 ORDER BY created_at DESC LIMIT 1').bind(p, purpose).first();
   if (!row) return { error: 'bad_code' };
   if (row.expires_at < now()) {
     await env.DB.prepare('UPDATE otp_codes SET used = 1 WHERE id = ? AND used = 0').bind(row.id).run();
     return { error: 'code_expired' };
   }
   if ((row.attempts || 0) >= 5) {
     await env.DB.prepare('UPDATE otp_codes SET used = 1 WHERE id = ? AND used = 0').bind(row.id).run();
     return { error: 'too_many_attempts' };
   }
   // compare hash (support legacy plaintext rows)
   const storedHash = row.code_hash || (row.code ? await sha256(row.code) : '');
   // constant-time compare via safeEq on hex strings
   if (!safeEq(storedHash, codeHash)) {
     await env.DB.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ? AND used = 0').bind(row.id).run();
     return { error: 'bad_code' };
   }
   // Atomic consume: prevents concurrent replay (second caller gets 0 changes).
   const consume = await env.DB.prepare('UPDATE otp_codes SET used = 1 WHERE id = ? AND used = 0').bind(row.id).run();
   const changed = (consume && consume.meta && typeof consume.meta.changes === 'number') ? consume.meta.changes : 1;
   if (!changed) return { error: 'bad_code' };
   if (purpose === 'registration' || purpose === 'verify_phone') {
    await env.DB.prepare('UPDATE users SET phone_verified = 1 WHERE phone = ?').bind(p).run();
  }
  return { ok: true };
}

async function me(env, session) {
  const roles = await activeRoles(env, session.userId);
  const perms = await userPermissions(env, session.userId, roles);
  const full = await env.DB.prepare('SELECT id,haoma_id,phone,name,email,status,phone_verified,created_at,last_login_at FROM users WHERE id = ?').bind(session.userId).first();
  return { user: full, roles, permissions: perms, activeRole: session.activeRole };
}

async function switchRole(env, session, roleCode) {
  const roles = await activeRoles(env, session.userId);
  if (!roles.includes(roleCode)) return { error: 'role_not_assigned' };
  await env.DB.prepare('UPDATE identity_sessions SET active_role = ? WHERE token_hash = ?').bind(roleCode, session.tokenHash).run();
  session.activeRole = roleCode;
  await identityAudit(env, 'user', session.userId, 'role_switched', 'user', session.userId, null, roleCode, '');
  return { ok: true, activeRole: roleCode };
}

async function listUsers(env, opts) {
  const o = opts || {};
  const q = o.search ? String(o.search).trim() : '';
  const role = o.role ? String(o.role).trim().toUpperCase() : '';
  const status = o.status ? String(o.status).trim() : '';
  const SORTS = { created_at: 'created_at', last_login_at: 'last_login_at', name: 'name', phone: 'phone', haoma_id: 'haoma_id' };
  const sortCol = SORTS[o.sort] || 'created_at';
  const dir = String(o.order || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  let limit = parseInt(o.limit, 10);
  if (!Number.isFinite(limit) || limit <= 0) limit = 20;
  limit = Math.min(100, limit);
  let offset = parseInt(o.offset, 10);
  if (!Number.isFinite(offset) || offset < 0) offset = 0;

  const where = [];
  const binds = [];
  if (q) {
    where.push('(phone LIKE ? OR name LIKE ? OR haoma_id LIKE ? OR email LIKE ?)');
    const like = '%' + q + '%';
    binds.push(like, like, like, like);
  }
  if (status) { where.push('status = ?'); binds.push(status); }
  if (role) {
    where.push("EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = users.id AND ur.role_code = ? AND ur.status = 'active')");
    binds.push(role);
  }
  const w = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const countSql = 'SELECT COUNT(*) AS c FROM users' + w;
  const totalRow = binds.length ? await env.DB.prepare(countSql).bind(...binds).first() : await env.DB.prepare(countSql).first();
  const total = totalRow ? Number(totalRow.c) || 0 : 0;

  const pageSql = 'SELECT id,haoma_id,phone,name,email,status,phone_verified,created_at,last_login_at FROM users' + w +
    ' ORDER BY ' + sortCol + ' ' + dir + ', id ' + dir + ' LIMIT ? OFFSET ?';
  const pageRows = binds.length
    ? await env.DB.prepare(pageSql).bind(...binds, limit, offset).all()
    : await env.DB.prepare(pageSql).bind(limit, offset).all();
  const users = pageRows.results || [];

  // Batch-fetch active roles for the page (avoids N+1 queries).
  if (users.length) {
    const placeholders = users.map(() => '?').join(',');
    const roleRows = await env.DB.prepare(
      'SELECT user_id, role_code FROM user_roles WHERE status = ? AND user_id IN (' + placeholders + ')'
    ).bind('active', ...users.map((u) => u.id)).all();
    const byUser = {};
    for (const r of (roleRows.results || [])) {
      (byUser[r.user_id] = byUser[r.user_id] || []).push(r.role_code);
    }
    for (const u of users) u.roles = byUser[u.id] || [];
  }

  return { users, total, limit, offset };
}

async function getUser(env, userId) {
  const u = await env.DB.prepare('SELECT id,haoma_id,phone,name,email,status,phone_verified,created_at,last_login_at FROM users WHERE id = ?').bind(userId).first();
  if (!u) return null;
  const roles = await userRoles(env, u.id);
  const perms = await userPermissions(env, u.id, roles.filter((r) => r.status === 'active').map((r) => r.code));
  const memberships = await env.DB.prepare('SELECT * FROM business_members WHERE user_id = ?').bind(u.id).all();
  return { user: u, roles, permissions: perms, memberships: memberships.results || [] };
}

async function setUserRole(env, actor, userId, roleCode, action, reason) {
  // action: grant | revoke | suspend | resume
  const u = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first();
  if (!u) return { error: 'not_found' };
  if (!ROLES.find((r) => r.code === roleCode)) return { error: 'invalid_role' };
  if (roleCode === 'CUSTOMER' && (action === 'revoke')) return { error: 'cannot_revoke_customer' };
  const existing = await env.DB.prepare('SELECT status FROM user_roles WHERE user_id = ? AND role_code = ?').bind(userId, roleCode).first();
  if (action === 'grant') {
    if (existing) {
      if (existing.status === 'active') return { extra: { dedup: true } };
      await env.DB.prepare('UPDATE user_roles SET status = ?, granted_by = ?, granted_at = ?, suspended_at = NULL, suspend_reason = NULL WHERE user_id = ? AND role_code = ?').bind('active', actor, now(), userId, roleCode).run();
    } else {
      await env.DB.prepare('INSERT INTO user_roles (user_id,role_code,status,granted_by,granted_at) VALUES (?,?,?,?,?)').bind(userId, roleCode, 'active', actor, now()).run();
    }
    await env.DB.prepare('INSERT INTO role_assignments (id,user_id,role_code,action,actor,reason,ts) VALUES (?,?,?,?,?,?,?)').bind(uid(), userId, roleCode, 'grant', actor, reason || '', now()).run();
    await identityAudit(env, 'admin', actor, 'role_granted', 'user', userId, existing ? existing.status : null, roleCode, '');
  } else if (action === 'revoke') {
    if (!existing) return { error: 'not_assigned' };
    await env.DB.prepare('DELETE FROM user_roles WHERE user_id = ? AND role_code = ?').bind(userId, roleCode).run();
    await env.DB.prepare('INSERT INTO role_assignments (id,user_id,role_code,action,actor,reason,ts) VALUES (?,?,?,?,?,?,?)').bind(uid(), userId, roleCode, 'revoke', actor, reason || '', now()).run();
    await identityAudit(env, 'admin', actor, 'role_revoked', 'user', userId, roleCode, null, '');
  } else if (action === 'suspend') {
    if (!existing) return { error: 'not_assigned' };
    await env.DB.prepare('UPDATE user_roles SET status = ?, suspended_at = ?, suspend_reason = ? WHERE user_id = ? AND role_code = ?').bind('suspended', now(), reason || '', userId, roleCode).run();
    await env.DB.prepare('INSERT INTO role_assignments (id,user_id,role_code,action,actor,reason,ts) VALUES (?,?,?,?,?,?,?)').bind(uid(), userId, roleCode, 'suspend', actor, reason || '', now()).run();
    await identityAudit(env, 'admin', actor, 'role_suspended', 'user', userId, roleCode, 'suspended', '');
  } else if (action === 'resume') {
    if (!existing) return { error: 'not_assigned' };
    await env.DB.prepare('UPDATE user_roles SET status = ?, suspended_at = NULL, suspend_reason = NULL WHERE user_id = ? AND role_code = ?').bind('active', userId, roleCode).run();
    await env.DB.prepare('INSERT INTO role_assignments (id,user_id,role_code,action,actor,reason,ts) VALUES (?,?,?,?,?,?,?)').bind(uid(), userId, roleCode, 'resume', actor, reason || '', now()).run();
    await identityAudit(env, 'admin', actor, 'role_resumed', 'user', userId, 'suspended', roleCode, '');
  } else {
    return { error: 'bad_action' };
  }
  // if active role suspended/revoked, switch to CUSTOMER
  return { ok: true };
}

async function revokeSessions(env, userId) {
  await env.DB.prepare('UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ?').bind(now(), userId).run();
}

async function ensureRole(env, userId, roleCode, actor) {
  try {
    const ex = await env.DB.prepare('SELECT status FROM user_roles WHERE user_id = ? AND role_code = ?').bind(userId, roleCode).first();
    if (ex) {
      if (ex.status !== 'active') await env.DB.prepare('UPDATE user_roles SET status = ?, granted_by = ?, granted_at = ?, suspended_at = NULL, suspend_reason = NULL WHERE user_id = ? AND role_code = ?').bind('active', actor || 'system', now(), userId, roleCode).run();
    } else {
      await env.DB.prepare('INSERT INTO user_roles (user_id,role_code,status,granted_by,granted_at) VALUES (?,?,?,?,?)').bind(userId, roleCode, 'active', actor || 'system', now()).run();
      await env.DB.prepare('INSERT INTO role_assignments (id,user_id,role_code,action,actor,reason,ts) VALUES (?,?,?,?,?,?,?)').bind(uid(), userId, roleCode, 'grant', actor || 'system', 'auto', now()).run();
    }
  } catch (e) {}
}

async function listBusinesses(env, opts) {
  const search = (opts && opts.search) ? String(opts.search).trim() : '';
  let sql = 'SELECT * FROM businesses';
  const binds = [];
  if (search) { sql += ' WHERE name_ar LIKE ? OR name_en LIKE ? OR city LIKE ? OR type LIKE ?'; const like = '%' + search + '%'; binds.push(like, like, like, like); }
  sql += ' ORDER BY created_at DESC LIMIT 500';
  const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
  return rows.results || [];
}
async function getBusiness(env, id) {
  const b = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(id).first();
  if (!b) return null;
  const stores = await env.DB.prepare('SELECT * FROM stores WHERE business_id = ?').bind(id).all();
  const members = await env.DB.prepare('SELECT * FROM business_members WHERE business_id = ?').bind(id).all();
  return { business: b, stores: stores.results || [], members: members.results || [] };
}
async function createBusiness(env, body, actor) {
  const type = typeof body.type === 'string' ? body.type.trim() : '';
  const name_ar = typeof body.name_ar === 'string' ? body.name_ar.trim() : '';
  const name_en = typeof body.name_en === 'string' ? body.name_en.trim() : name_ar;
  const city = typeof body.city === 'string' ? body.city.trim() : '';
  const owner_user_id = typeof body.owner_user_id === 'string' ? body.owner_user_id.trim() : '';
  if (!type || name_ar.length < 2) return { error: 'bad_request' };
  if (!owner_user_id) return { error: 'owner_required' };
  const owner = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(owner_user_id).first();
  if (!owner) return { error: 'owner_not_found' };
  const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  await env.DB.prepare('INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, type, name_ar, name_en, city, owner_user_id, 'active', now()).run();
  await ensureRole(env, owner_user_id, 'BUSINESS_OWNER', actor);
  // owner membership
  const mid = uid();
  await env.DB.prepare('INSERT INTO business_members (id,business_id,store_id,user_id,position,permissions,start_at,end_at,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(mid, id, null, owner_user_id, 'owner', JSON.stringify(['*']), now(), null, 'active', actor || 'system', now()).run();
  await identityAudit(env, 'admin', actor || 'system', 'business_created', 'business', id, null, JSON.stringify({ type, name_ar, owner_user_id }), '');
  return { ok: true, id };
}
async function updateBusiness(env, id, body, actor) {
  const b = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(id).first();
  if (!b) return { error: 'not_found' };
  const name_ar = typeof body.name_ar === 'string' ? body.name_ar.trim() : b.name_ar;
  const name_en = typeof body.name_en === 'string' ? body.name_en.trim() : b.name_en;
  const city = typeof body.city === 'string' ? body.city.trim() : b.city;
  const type = typeof body.type === 'string' ? body.type.trim() : b.type;
  const status = typeof body.status === 'string' ? body.status.trim() : b.status;
  if (!['active', 'suspended', 'pending'].includes(status)) return { error: 'bad_status' };
  // optional owner reassignment
  const newOwner = (typeof body.owner_user_id === 'string') ? body.owner_user_id.trim() : '';
  let owner_user_id = b.owner_user_id;
  if (newOwner && newOwner !== b.owner_user_id) {
    const owner = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(newOwner).first();
    if (!owner) return { error: 'owner_not_found' };
    owner_user_id = newOwner;
    await ensureRole(env, newOwner, 'BUSINESS_OWNER', actor);
    // owner membership (if not exists)
    const existing = await env.DB.prepare('SELECT id FROM business_members WHERE business_id = ? AND user_id = ?').bind(id, newOwner).first();
    if (!existing) {
      const mid = uid();
      await env.DB.prepare('INSERT INTO business_members (id,business_id,store_id,user_id,position,permissions,start_at,end_at,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(mid, id, null, newOwner, 'owner', JSON.stringify(['*']), now(), null, 'active', actor || 'system', now()).run();
    }
  }
  await env.DB.prepare('UPDATE businesses SET type=?,name_ar=?,name_en=?,city=?,status=?,owner_user_id=? WHERE id=?').bind(type, name_ar, name_en, city, status, owner_user_id, id).run();
  await identityAudit(env, 'admin', actor || 'system', 'business_updated', 'business', id, JSON.stringify({ status: b.status, owner_user_id: b.owner_user_id }), JSON.stringify({ status, owner_user_id }), '');
  return { ok: true };
}

async function listStores(env, businessId) {
  if (businessId) {
    const rows = await env.DB.prepare('SELECT * FROM stores WHERE business_id = ? ORDER BY created_at DESC').bind(businessId).all();
    return rows.results || [];
  }
  const rows = await env.DB.prepare('SELECT * FROM stores ORDER BY created_at DESC LIMIT 500').all();
  return rows.results || [];
}
async function createStore(env, body, actor) {
  const business_id = typeof body.business_id === 'string' ? body.business_id.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const city = typeof body.city === 'string' ? body.city.trim() : '';
  const manager_user_id = typeof body.manager_user_id === 'string' ? body.manager_user_id.trim() : null;
  if (!business_id || name.length < 2) return { error: 'bad_request' };
  const b = await env.DB.prepare('SELECT id FROM businesses WHERE id = ?').bind(business_id).first();
  if (!b) return { error: 'business_not_found' };
  const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  await env.DB.prepare('INSERT INTO stores (id,business_id,name,city,status,created_at) VALUES (?,?,?,?,?,?)').bind(id, business_id, name, city, 'active', now()).run();
  if (manager_user_id) {
    await ensureRole(env, manager_user_id, 'STORE_MANAGER', actor);
    const mid = uid();
    await env.DB.prepare('INSERT INTO business_members (id,business_id,store_id,user_id,position,permissions,start_at,end_at,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(mid, business_id, id, manager_user_id, 'store_manager', JSON.stringify(['store.read', 'store.manage']), now(), null, 'active', actor || 'system', now()).run();
  }
  await identityAudit(env, 'admin', actor || 'system', 'store_created', 'store', id, null, JSON.stringify({ business_id, name }), '');
  return { ok: true, id };
}
async function updateStore(env, id, body, actor) {
  const s = await env.DB.prepare('SELECT * FROM stores WHERE id = ?').bind(id).first();
  if (!s) return { error: 'not_found' };
  const name = typeof body.name === 'string' ? body.name.trim() : s.name;
  const city = typeof body.city === 'string' ? body.city.trim() : s.city;
  const status = typeof body.status === 'string' ? body.status.trim() : s.status;
  if (!['active', 'suspended'].includes(status)) return { error: 'bad_status' };
  await env.DB.prepare('UPDATE stores SET name=?,city=?,status=? WHERE id=?').bind(name, city, status, id).run();
  await identityAudit(env, 'admin', actor || 'system', 'store_updated', 'store', id, JSON.stringify({ status: s.status }), JSON.stringify({ status }), '');
  return { ok: true };
}

async function listMembers(env, opts) {
  const businessId = opts && opts.businessId ? String(opts.businessId) : '';
  const storeId = opts && opts.storeId ? String(opts.storeId) : '';
  let sql = 'SELECT * FROM business_members';
  const binds = [];
  const where = [];
  if (businessId) { where.push('business_id = ?'); binds.push(businessId); }
  if (storeId) { where.push('store_id = ?'); binds.push(storeId); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY created_at DESC LIMIT 500';
  const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
  return rows.results || [];
}
async function addMember(env, body, actor) {
  const business_id = typeof body.business_id === 'string' ? body.business_id.trim() : '';
  const store_id = typeof body.store_id === 'string' ? body.store_id.trim() : null;
  const user_id = typeof body.user_id === 'string' ? body.user_id.trim() : '';
  const position = typeof body.position === 'string' ? body.position.trim() : 'employee';
  const permissions = Array.isArray(body.permissions) ? body.permissions : [];
  if (!business_id || !user_id) return { error: 'bad_request' };
  const b = await env.DB.prepare('SELECT id FROM businesses WHERE id = ?').bind(business_id).first();
  if (!b) return { error: 'business_not_found' };
  const u = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(user_id).first();
  if (!u) return { error: 'user_not_found' };
  const id = uid();
  await env.DB.prepare('INSERT INTO business_members (id,business_id,store_id,user_id,position,permissions,start_at,end_at,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, business_id, store_id || null, user_id, position, JSON.stringify(permissions), now(), null, 'active', actor || 'system', now()).run();
  // grant EMPLOYEE role if not present
  await ensureRole(env, user_id, 'EMPLOYEE', actor);
  await identityAudit(env, 'admin', actor || 'system', 'member_added', 'business_member', id, null, JSON.stringify({ business_id, store_id, user_id, position }), '');
  return { ok: true, id };
}
async function updateMember(env, id, body, actor) {
  const m = await env.DB.prepare('SELECT * FROM business_members WHERE id = ?').bind(id).first();
  if (!m) return { error: 'not_found' };
  const position = typeof body.position === 'string' ? body.position.trim() : m.position;
  const status = typeof body.status === 'string' ? body.status.trim() : m.status;
  if (!['active', 'suspended', 'ended'].includes(status)) return { error: 'bad_status' };
  const permissions = Array.isArray(body.permissions) ? JSON.stringify(body.permissions) : m.permissions;
  const end_at = status === 'ended' ? now() : m.end_at;
  await env.DB.prepare('UPDATE business_members SET position=?,permissions=?,status=?,end_at=? WHERE id=?').bind(position, permissions, status, end_at, id).run();
  await identityAudit(env, 'admin', actor || 'system', 'member_updated', 'business_member', id, JSON.stringify({ status: m.status }), JSON.stringify({ status }), '');
  return { ok: true };
}
async function removeMember(env, id, actor) {
  const m = await env.DB.prepare('SELECT * FROM business_members WHERE id = ?').bind(id).first();
  if (!m) return { error: 'not_found' };
  await env.DB.prepare('UPDATE business_members SET status = ?, end_at = ? WHERE id = ?').bind('ended', now(), id).run();
  await identityAudit(env, 'admin', actor || 'system', 'member_removed', 'business_member', id, null, null, '');
  return { ok: true };
}

async function createInvitation(env, body, actor) {
  const type = typeof body.type === 'string' ? body.type.trim() : 'membership';
  const target = typeof body.target === 'string' ? body.target.trim() : '';
  const role_code = typeof body.role_code === 'string' ? body.role_code.trim().toUpperCase() : '';
  const business_id = typeof body.business_id === 'string' ? body.business_id.trim() : '';
  const store_id = typeof body.store_id === 'string' ? body.store_id.trim() : '';
  const expires_hours = typeof body.expires_hours === 'number' ? body.expires_hours : 72;
  if (!target) return { error: 'target_required' };
  // prevent duplicate active invitations
  const dup = await env.DB.prepare('SELECT id FROM invitations WHERE target = ? AND business_id = ? AND status = ?').bind(target, business_id, 'pending').first();
  if (dup) return { error: 'duplicate_invitation' };
  const token = hex(crypto.getRandomValues(new Uint8Array(16)));
  const id = 'inv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  await env.DB.prepare('INSERT INTO invitations (id,type,target,role_code,business_id,store_id,token,status,expires_at,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, type, target, role_code, business_id || null, store_id || null, token, 'pending', now() + expires_hours * 3600 * 1000, actor || 'system', now()).run();
  await identityAudit(env, 'admin', actor || 'system', 'invitation_created', 'invitation', id, null, JSON.stringify({ target, role_code, business_id }), '');
  return { ok: true, id, token };
}
async function listInvitations(env, opts) {
  const status = opts && opts.status ? String(opts.status) : '';
  let sql = 'SELECT * FROM invitations';
  const binds = [];
  if (status) { sql += ' WHERE status = ?'; binds.push(status); }
  sql += ' ORDER BY created_at DESC LIMIT 500';
  const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
  return rows.results || [];
}
async function findUserByTarget(env, target) {
  // target can be phone or haoma_id
  const byPhone = await env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(target).first();
  if (byPhone) return byPhone.id;
  const byHaoma = await env.DB.prepare('SELECT id FROM users WHERE haoma_id = ?').bind(target).first();
  if (byHaoma) return byHaoma.id;
  return null;
}
async function acceptInvitation(env, invitationId, userId) {
  const inv = await env.DB.prepare('SELECT * FROM invitations WHERE id = ?').bind(invitationId).first();
  if (!inv) return { error: 'not_found' };
  if (inv.status !== 'pending') return { error: 'not_pending' };
  if (inv.expires_at < now()) { await env.DB.prepare('UPDATE invitations SET status = ? WHERE id = ?').bind('expired', invitationId).run(); return { error: 'expired' }; }
  // verify recipient matches
  const recipientId = await findUserByTarget(env, inv.target);
  if (!recipientId || recipientId !== userId) return { error: 'recipient_mismatch' };
  // grant role if provided
  if (inv.role_code) await ensureRole(env, userId, inv.role_code, 'invitation');
  // add membership if business provided
  if (inv.business_id) {
    const mid = uid();
    await env.DB.prepare('INSERT INTO business_members (id,business_id,store_id,user_id,position,permissions,start_at,end_at,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(mid, inv.business_id, inv.store_id || null, userId, inv.role_code || 'employee', JSON.stringify([]), now(), null, 'active', 'invitation', now()).run();
  }
  await env.DB.prepare('UPDATE invitations SET status = ? WHERE id = ?').bind('accepted', invitationId).run();
  await identityAudit(env, 'user', userId, 'invitation_accepted', 'invitation', invitationId, null, null, '');
  return { ok: true };
}
async function rejectInvitation(env, invitationId, userId) {
  const inv = await env.DB.prepare('SELECT * FROM invitations WHERE id = ?').bind(invitationId).first();
  if (!inv) return { error: 'not_found' };
  if (inv.status !== 'pending') return { error: 'not_pending' };
  const recipientId = await findUserByTarget(env, inv.target);
  if (!recipientId || recipientId !== userId) return { error: 'recipient_mismatch' };
  await env.DB.prepare('UPDATE invitations SET status = ? WHERE id = ?').bind('rejected', invitationId).run();
  await identityAudit(env, 'user', userId, 'invitation_rejected', 'invitation', invitationId, null, null, '');
  return { ok: true };
}

async function listAudit(env, opts) {
  const limit = (opts && opts.limit) ? Math.min(+opts.limit, 500) : 200;
  const rows = await env.DB.prepare('SELECT * FROM identity_audit ORDER BY ts DESC LIMIT ?').bind(limit).all();
  return rows.results || [];
}
async function myBusinesses(env, userId) {
  const rows = await env.DB.prepare('SELECT * FROM businesses WHERE owner_user_id = ?').bind(userId).all();
  const owned = rows.results || [];
  const memRows = await env.DB.prepare('SELECT business_id FROM business_members WHERE user_id = ? AND status = ?').bind(userId, 'active').all();
  const ids = [...new Set((memRows.results || []).map((r) => r.business_id).filter(Boolean))];
  const extra = [];
  for (const bid of ids) {
    if (owned.find((b) => b.id === bid)) continue;
    const b = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(bid).first();
    if (b) extra.push(b);
  }
  return owned.concat(extra);
}

async function throttleCheck(env, key) {
  try {
    const row = await env.DB.prepare('SELECT fails, locked_until FROM identity_throttle WHERE key = ?').bind(key).first();
    if (!row) return { ok: true };
    const t = now();
    if (row.locked_until && row.locked_until > t) return { error: 'locked', retry: Math.ceil((row.locked_until - t) / 1000) };
    return { ok: true, fails: row.fails || 0 };
  } catch (e) { return { ok: true }; }
}
async function throttleFail(env, key, maxFails, windowMs) {
  const t = now();
  try {
    const row = await env.DB.prepare('SELECT fails, locked_until, updated_at FROM identity_throttle WHERE key = ?').bind(key).first();
    let fails = 1;
    if (row) {
      const expired = row.updated_at && (t - row.updated_at > windowMs);
      const activeLock = row.locked_until && row.locked_until > t;
      fails = (expired && !activeLock) ? 1 : (row.fails || 0) + 1;
    }
    const lockedUntil = fails >= maxFails ? t + windowMs : 0;
    if (row) await env.DB.prepare('UPDATE identity_throttle SET fails = ?, locked_until = ?, updated_at = ? WHERE key = ?').bind(fails, lockedUntil, t, key).run();
    else await env.DB.prepare('INSERT INTO identity_throttle (key, fails, locked_until, updated_at) VALUES (?,?,?,?)').bind(key, fails, lockedUntil, t).run();
    return { fails, locked: lockedUntil > t, retry: lockedUntil > t ? Math.ceil(windowMs / 1000) : 0 };
  } catch (e) { return { fails: 1, locked: false, retry: 0 }; }
}
async function throttleClear(env, key) {
  try { await env.DB.prepare('DELETE FROM identity_throttle WHERE key = ?').bind(key).run(); } catch (e) {}
}

export {
  hashPw, makePw, safeEq,
  ROLES, PERMISSIONS, ROLE_PERMS, throttleCheck, throttleFail, throttleClear,
  ensureIdentitySchema, getIdentitySession, createSession, makeSessionCookie, getCookie,
  register, login, sendOtp, verifyOtp, me, switchRole, listUsers, getUser, setUserRole,
  revokeSessions, revokeSession, listSessions, activeRoles, userPermissions, hasPermission, identityAudit, haomaId,
  ensureRole, listBusinesses, getBusiness, createBusiness, updateBusiness,
  listStores, createStore, updateStore,
  listMembers, addMember, updateMember, removeMember,
  createInvitation, listInvitations, acceptInvitation, rejectInvitation,
  listAudit, myBusinesses,
  forgotPassword, resetPassword, changePassword, normalizePhone, isEmail,
};
export default { ensureIdentitySchema };
