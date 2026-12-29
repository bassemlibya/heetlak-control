#!/usr/bin/env node
/* HEETLAK QA provisioning runner.
 * Reads the QA account matrix (with passwords) from QA_ACCOUNTS_FILE or stdin; never writes it to disk.
 * Required env: QA_BASE_URL (testing Worker URL), ADMIN_EMAIL, ADMIN_PASSWORD, QA_PROVISION_KEY.
 * Usage:
 *   QA_ACCOUNTS_FILE=/secure/path/qa-accounts.json node scripts/qa-provision.mjs [--dry-run] [--selftest] [--send-test-email] [--send-test-push]
 * Matrix JSON: { "accounts": [ { "code":"HT-REST-001", "email":"rest001@haoma.ly", "password":"...", "business_type":null } ] }
 * For HT-BIZ-* pass business_type: phar | groc | ret | hb.
 */
import fs from 'node:fs';

const args = new Set(process.argv.slice(2));
const base = (process.env.QA_BASE_URL || '').replace(/\/$/, '');
const adminEmail = process.env.ADMIN_EMAIL || '';
const adminPassword = process.env.ADMIN_PASSWORD || '';
const qaKey = process.env.QA_PROVISION_KEY || '';
if (!base || !adminEmail || !adminPassword || qaKey.length < 16) {
  console.error('Missing env: QA_BASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, QA_PROVISION_KEY (16+ chars)');
  process.exit(2);
}
const raw = process.env.QA_ACCOUNTS_FILE ? fs.readFileSync(process.env.QA_ACCOUNTS_FILE, 'utf8') : fs.readFileSync(0, 'utf8');
let matrix;
try { matrix = JSON.parse(raw); } catch (e) { console.error('Account matrix is not valid JSON'); process.exit(2); }
if (!matrix || !Array.isArray(matrix.accounts)) { console.error('Matrix must be {"accounts":[...]}'); process.exit(2); }

function redact(obj) {
  return JSON.parse(JSON.stringify(obj, (k, v) => (/password|hash|salt/i.test(k) ? undefined : v)));
}

const loginRes = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: adminEmail, password: adminPassword }) });
if (!loginRes.ok) { console.error('Admin login failed:', loginRes.status); process.exit(1); }
const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
if (!cookie) { console.error('No admin session cookie returned'); process.exit(1); }

async function call(path, body) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie, 'x-qa-key': qaKey }, body: JSON.stringify(body || {}) });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}

const prov = await call('/api/admin/qa/provision', { accounts: matrix.accounts, dry_run: args.has('--dry-run'), send_email: !args.has('--no-email') });
console.log(JSON.stringify(redact({ step: 'provision', status: prov.status, data: prov.data }), null, 2));
if (prov.status !== 200) process.exit(1);
if (args.has('--dry-run')) process.exit(0);

if (args.has('--selftest')) {
  const st = await call('/api/admin/qa/selftest', { send_test_email: args.has('--send-test-email'), send_test_push: args.has('--send-test-push') });
  const out = redact({ step: 'selftest', status: st.status, data: st.data });
  console.log(JSON.stringify(out, null, 2));
  if (st.status !== 200) process.exit(1);
}
