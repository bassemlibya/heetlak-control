import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import * as ID from '../panel/identity.js';
import * as AC from '../panel/account.js';
import * as CO from '../panel/commerce.js';
import * as BU from '../panel/business.js';
import * as SM from '../panel/smart.js';
import * as LO from '../panel/liveops.js';
import * as SF from '../panel/smartflow.js';
import * as PE from '../panel/price-engine.js';

const db = new DatabaseSync(':memory:');
class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.sql, args); }
  async first(...args) { const a = args.length ? args : this.args; try { return db.prepare(this.sql).get(...a); } catch (e) { if (/no such table/.test(e.message)) return undefined; throw e; } }
  async all(...args) { const a = args.length ? args : this.args; try { return { results: db.prepare(this.sql).all(...a) }; } catch (e) { if (/no such table/.test(e.message)) return { results: [] }; throw e; } }
  async run(...args) {
    const a = args.length ? args : this.args;
    try { const r = db.prepare(this.sql).run(...a); return { success: true, meta: { changes: Number(r.changes || 0) }, results: [] }; }
    catch (e) { if (/no such table/.test(e.message)) return { success: true, meta: { changes: 0 }, results: [] }; throw e; }
  }
}
const env = { DB: { prepare(sql) { return new Stmt(sql); }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } }, GEMINI_API_KEY: 'test-key' };

await ID.ensureIdentitySchema(env);
await AC.ensureAccountSchema(env);
await CO.ensureCommerceSchema(env);
await CO.ensureCommerceSchema(env);
await LO.ensureLiveSchema(env);
await BU.ensureBusinessSchema(env);
await SM.ensureSmartSchema(env);
await SF.ensureSmartFlowSchema(env);
await PE.ensurePriceEngineSchema(env);

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = Date.now();
function addUser(id, name, phone, roles = ['CUSTOMER']) {
  db.prepare("INSERT INTO users (id,haoma_id,phone,name,email,password_hash,salt,status,phone_verified,created_at,last_login_at) VALUES (?,?,?,?,NULL,'x','x','active',1,?,?)").run(id, 'H' + id, phone, name, now, now);
  for (const r of roles) db.prepare("INSERT INTO user_roles (user_id,role_code,status,granted_by,granted_at) VALUES (?,?,?,?,?)").run(id, r, 'active', 'test', now);
  const tok = 'tok_' + id;
  db.prepare('INSERT INTO identity_sessions (token_hash,user_id,active_role,created_at,expires_at,revoked_at) VALUES (?,?,?,?,?,NULL)').run(sha(tok), id, roles[0], now, now + 3600000);
  return tok;
}
const tokCust = addUser('u_cust', 'Customer One', '0911000005', ['CUSTOMER']);
db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at,lat,lng) VALUES (?,?,?,?,?,?,?,?,?,?)").run('biz1', 'groc', 'سوق', 'Store', 'tri', 'u_cust', 'active', now, 32.887, 13.191);

function mockFetch(handler) {
  global.fetch = async (url, opts) => handler(url, opts);
}

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); }
}

// Case 1: known product in price memory
await PE.addPriceMemory(env, { name_original: 'حليب مانا', name_normalized: 'حليب مانا مبخر', brand: 'mana', size_value: 1, size_unit: 'l', unit: 'l', city: 'tri', price: 3500, source: 'pos', verified: 1, confidence: 0.95 });
const norm1 = { original: 'حليب مانا', normalized_name: 'حليب مانا مبخر', brand: 'mana', size_value: 1, size_unit: 'l', unit: 'l', quantity: 2, category: 'grocery', confidence: 0.9 };
const lp1 = await PE.lookupPrice(env, norm1, 'tri');
check('case1: memory price used', lp1.price_status === 'estimated' && lp1.estimated_unit_price === 3500, lp1);

// Case 2: new product external search via Gemini
mockFetch(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: true, price: 4200, currency: 'LYD', source: 'web_store', source_date: Date.now(), city: 'tri', confidence: 0.7 }) }] } }] }) }));
const norm2 = await PE.normalizeProduct(env, { name: 'زيت ذرة 1.8 لتر', qty: 1, unit: 'l' }, 'tri');
const lp2 = await PE.lookupPrice(env, norm2, 'tri');
check('case2: gemini search price', lp2.price_status === 'estimated' && lp2.estimated_unit_price === 4200 && lp2.source === 'web_store', lp2);

// Case 3: inaccurate Arabic name normalization (Gemini normalize)
mockFetch(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ original: 'حليب', normalized_name: 'حليب مبخر', brand: '', size_value: null, size_unit: '', unit: 'l', quantity: 1, category: 'grocery', confidence: 0.6 }) }] } }] }) }));
const norm3 = await PE.normalizeProduct(env, { name: 'حلييب', qty: 1, unit: 'l' }, 'tri');
check('case3: normalization returns normalized name', norm3.normalized_name === 'حليب مبخر' && norm3.confidence >= 0.5, norm3);

// Case 4: multiple sizes distinct keys
const k4a = PE.buildProductKey({ normalized_name: 'سكر', brand: '', size_value: 1, size_unit: 'kg' });
const k4b = PE.buildProductKey({ normalized_name: 'سكر', brand: '', size_value: 2, size_unit: 'kg' });
check('case4: different sizes different keys', k4a !== k4b, { k4a, k4b });

// Case 5: no reliable price -> unavailable
mockFetch(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: false }) }] } }] }) }));
const norm5 = { original: 'منتج نادر', normalized_name: 'منتج نادر', brand: '', size_value: null, size_unit: '', unit: 'piece', quantity: 1, category: 'other', confidence: 0.4 };
// clear cache by direct lookup with no memory
const lp5 = await PE.lookupPrice(env, norm5, 'mis');
check('case5: unavailable when no data', lp5.price_status === 'unavailable' && lp5.estimated_unit_price === null, lp5);

// Case 6: Gemini API failure -> unavailable, no crash
mockFetch(async () => { throw new Error('network down'); });
const norm6 = { original: 'رز', normalized_name: 'رز', brand: '', size_value: 5, size_unit: 'kg', unit: 'kg', quantity: 1, category: 'grocery', confidence: 0.5 };
const lp6 = await PE.lookupPrice(env, norm6, 'tri');
check('case6: gemini failure -> unavailable', lp6.price_status === 'unavailable', lp6);

// Case 7: external source failure -> unavailable (already covered by fetch throw)
check('case7: no invented price', lp6.estimated_unit_price === null && lp6.estimated_line_total === null, lp6);

// Restore fetch for memory-only tests
mockFetch(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) }));

// Case 8 & 9 & 10 & 11 & 12 & 13 via API flow with price memory seeded
// Create order
const r = await (async () => {
  const url = new URL('https://x/api/account/smart-orders');
  const { handleSmartFlowApi } = await import('../panel/smartflow.js');
  const req = new Request('https://heetlak.haoma.ly/api/account/smart-orders', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://heetlak.haoma.ly', 'sec-fetch-site': 'same-origin', cookie: 'hi_sid=' + tokCust }, body: JSON.stringify({ list_text: 'حليب', city: 'tri', address_text: 'شارع 1', store_id: 'biz1', items: [{ name: 'حليب مانا', qty: 2, unit: 'l', brand: 'mana' }], handover_mode: 'pickup' }) });
  return handleSmartFlowApi(req, env, url, url.pathname, 'POST');
})();
const rj = await r.json();
const O = rj.order.id;
check('order created', r.status === 201 || rj.order, rj);

// Case 14: price memory saved after completion (manual)
await PE.addPriceMemory(env, { name_original: 'حليب مانا', name_normalized: 'حليب مانا مبخر', brand: 'mana', size_value: 1, size_unit: 'l', unit: 'l', city: 'tri', price: 3600, source: 'receipt', verified: 1, confidence: 0.99 });
const memRows = await PE.listPriceMemory(env, { city: 'tri' });
check('case14: price memory stored', memRows.length >= 1, memRows);

// Case 15: no fabricated per-item price from total: estimated_subtotal should equal sum of item estimated_line_total
const det = await (async () => {
  const url = new URL('https://heetlak.haoma.ly/api/account/smart-orders/' + O);
  const req = new Request('https://heetlak.haoma.ly/api/account/smart-orders/' + O, { method: 'GET', headers: { cookie: 'hi_sid=' + tokCust, origin: 'https://heetlak.haoma.ly', 'sec-fetch-site': 'same-origin' } });
  const { handleSmartFlowApi } = await import('../panel/smartflow.js');
  return handleSmartFlowApi(req, env, url, url.pathname, 'GET');
})();
const detj = await det.json();
const sumItems = (detj.items || []).reduce((a, b) => a + (Number(b.estimated_line_total) || 0), 0);
check('case15: subtotal equals sum of item estimates', detj.order.estimated_subtotal === sumItems, { subtotal: detj.order.estimated_subtotal, sumItems });

// Admin price memory endpoints
const adminTok = 'hc_tok';
// set up admin session already? Need admins table. Create.
db.exec("CREATE TABLE IF NOT EXISTS admins (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, role TEXT, password_hash TEXT, salt TEXT, created_at INTEGER, expires_at INTEGER)");
try { db.prepare("INSERT INTO admins (id,name,email,role,password_hash,salt,created_at) VALUES ('a1','Admin','admin@test','owner','x','x',?)").run(now); } catch (e) {}
db.exec("CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, admin_id TEXT, expires_at INTEGER, created_at INTEGER)");
db.prepare("INSERT OR IGNORE INTO sessions (token_hash,admin_id,expires_at,created_at) VALUES (?,?,?,?)").run(sha('hc_tok'), 'a1', now + 3600000, now);

const pmRes = await (async () => {
  const url = new URL('https://heetlak.haoma.ly/api/admin/smart/price-memory');
  const req = new Request('https://heetlak.haoma.ly/api/admin/smart/price-memory', { method: 'GET', headers: { cookie: 'hc_sid=hc_tok', origin: 'https://heetlak.haoma.ly', 'sec-fetch-site': 'same-origin' } });
  const { handleSmartFlowApi } = await import('../panel/smartflow.js');
  return handleSmartFlowApi(req, env, url, url.pathname, 'GET');
})();
check('admin price memory list works', pmRes.status === 200 && Array.isArray((await pmRes.clone().json()).items), await pmRes.clone().json());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
