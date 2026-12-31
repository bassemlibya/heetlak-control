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
const env = { DB: { prepare(sql) { return new Stmt(sql); }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } } };

await ID.ensureIdentitySchema(env);
await AC.ensureAccountSchema(env);
await CO.ensureCommerceSchema(env);
await CO.ensureCommerceSchema(env); // second pass applies additive columns created in the same run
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
const tokMerch = addUser('u_merch', 'Merchant One', '0911000001', ['CUSTOMER']);
const tokPharm = addUser('u_pharm', 'Pharmacy One', '0911000002', ['CUSTOMER']);
const tokD1 = addUser('d1', 'Driver One', '0911000011', ['DRIVER']);
const tokD2 = addUser('d2', 'Driver Two', '0911000012', ['DRIVER']);
const tokD3 = addUser('d3', 'Driver Three', '0911000013', ['DRIVER']);
// admin tables (worker-owned schema) + admin session
db.exec("CREATE TABLE IF NOT EXISTS admins (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, role TEXT, password_hash TEXT, salt TEXT, created_at INTEGER)");
db.exec("CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, admin_id TEXT, expires_at INTEGER, created_at INTEGER)");
db.prepare("INSERT INTO admins (id,name,email,role,password_hash,salt,created_at) VALUES ('a1','Admin','admin@test','owner','x','x',?)").run(now);
db.prepare("INSERT INTO sessions (token_hash,admin_id,expires_at,created_at) VALUES (?,?,?,?)").run(sha('hc_tok'), 'a1', now + 3600000, now);

db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at,lat,lng) VALUES (?,?,?,?,?,?,?,?,?,?)").run('biz1', 'groc', 'سوق واحد', 'Store One', 'tri', 'u_merch', 'active', now, 32.887, 13.191);
db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at,lat,lng) VALUES (?,?,?,?,?,?,?,?,?,?)").run('biz_ph', 'phar', 'صيدلية', 'Pharmacy', 'tri', 'u_pharm', 'active', now, 32.89, 13.195);
for (const [k, v] of [['courier_share_pct', 80], ['commission_pct', 10], ['payment_methods', ['cash', 'bank', 'wal', 'wallet']], ['service_fee', 0]]) {
  db.prepare('INSERT OR REPLACE INTO app_settings (key,value,updated_at) VALUES (?,?,?)').run(k, JSON.stringify(v), now);
}
function loc(driver, lat, lng) {
  db.prepare('INSERT INTO driver_locations (user_id,lat,lng,speed,heading,accuracy,status,available,updated_at,vehicle) VALUES (?,?,?,?,?,?,?,?,?,?)').run(driver, lat, lng, 0, 0, 5, 'available', 1, now, 'bike');
}
loc('d1', 32.888, 13.192); loc('d2', 32.900, 13.200); loc('d3', 32.910, 13.210);

function req(method, path, body, tok, cookie) {
  const headers = { 'content-type': 'application/json', origin: 'https://heetlak.haoma.ly', 'sec-fetch-site': 'same-origin' };
  if (cookie) headers.cookie = cookie;
  else if (tok) headers.cookie = 'hi_sid=' + tok;
  return new Request('https://heetlak.haoma.ly' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
}
async function call(method, path, body, tok) {
  const url = new URL('https://heetlak.haoma.ly' + path);
  let res;
  if (path.startsWith('/api/admin/smart/')) res = await SF.handleSmartFlowApi(req(method, path, body, null, 'hc_sid=hc_tok'), env, url, url.pathname, method);
  else if (path.startsWith('/api/account/smart-orders')) res = await SF.handleSmartFlowApi(req(method, path, body, tok), env, url, url.pathname, method);
  else if (path.startsWith('/api/driver/custody') || path.startsWith('/api/driver/smart-orders')) res = await SF.handleSmartFlowApi(req(method, path, body, tok), env, url, url.pathname, method);
  else if (path.startsWith('/api/merchant/smart-orders')) res = await SF.handleSmartFlowApi(req(method, path, body, tok), env, url, url.pathname, method);
  else if (path.startsWith('/api/catalog')) res = await CO.handleCommerceApi(req(method, path, body, tok), env, url, url.pathname, method);
  else res = await AC.handleAccountApi(req(method, path, body, tok), env, url, url.pathname, method);
  if (!res) return { status: 0, data: null };
  return { status: res.status, data: await res.json().catch(() => null) };
}
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); }
}
const items = [{ name: 'أرز', qty: 2, unit: 'kg', notes: 'نوع جيد' }, { name: 'حليب', qty: 1, unit: 'liter', notes: '' }];
const baseOrder = (extra = {}) => Object.assign({ list_text: '2 كجم أرز، 1 لتر حليب', category: 'grocery', city: 'tri', address_text: 'شارع النصر، طرابلس', store_id: 'biz1', items, handover_mode: 'delivery', replacement_policy: 'ask' }, extra);

// ---------- customer create + merchant accept + picking + review + print + final quote ----------
let r = await call('POST', '/api/account/smart-orders', baseOrder(), tokCust);
check('create order -> 201 NEW', r.status === 201 && r.data.order.status === 'NEW' && r.data.order.flow === 'shopping', r);
const O1 = r.data.order.id;
r = await call('GET', '/api/merchant/smart-orders', null, tokMerch);
check('merchant sees own order', r.status === 200 && r.data.orders.some((o) => o.id === O1), r);
r = await call('GET', '/api/merchant/smart-orders', null, tokD1);
check('non-merchant sees no orders', r.status === 200 && r.data.orders.length === 0, r);
r = await call('GET', '/api/account/smart-orders/' + O1, null, tokD1);
check('other user cannot read customer order', r.status === 404, r);
r = await call('GET', '/api/merchant/smart-orders/' + O1, null, tokMerch);
check('merchant detail -> MERCHANT_REVIEW', r.status === 200 && r.data.order.status === 'MERCHANT_REVIEW' && r.data.items.length === 2, r);
const items1 = r.data.items;
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/accept', { prep_time_min: 20 }, tokMerch);
check('acceptance 1: merchant accepts', r.status === 200 && r.data.status === 'ACCEPTED', r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/picking-start', {}, tokMerch);
check('acceptance 1: picking starts -> PREPARING', r.status === 200 && r.data.status === 'PREPARING', r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/basket-returned', {}, tokMerch);
check('acceptance 5: worker returns paper list -> CASHIER_REVIEW', r.status === 200 && r.data.status === 'CASHIER_REVIEW', r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/print', { format: '80mm' }, tokMerch);
check('acceptance 4: print 80mm logged v1', r.status === 200 && r.data.print_version === 1, r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/print', { format: '80mm' }, tokMerch);
check('acceptance 4: reprint logged v2 + count', r.status === 200 && r.data.print_version === 2 && r.data.print_count === 2, r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/review-item', { item_id: items1[0].id, status: 'found', actual_qty: 2, actual_price: 1500 }, tokMerch);
check('acceptance 6: cashier records price', r.status === 200 && r.data.item.line_total === 3000, r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/review-item', { item_id: items1[1].id, status: 'not_found' }, tokMerch);
check('cashier marks item not found (line 0)', r.status === 200 && r.data.item.line_total === 0, r);
r = await call('POST', '/api/merchant/smart-orders/' + O1 + '/quote', { delivery_fee: 3000, service_fee: 0, discount: 0 }, tokMerch);
check('acceptance 7: final quote -> FINAL_QUOTE_PENDING', r.status === 200 && r.data.total === 6000 && r.data.subtotal === 3000, r);
const q1 = r.data.quote_id;
r = await call('POST', '/api/account/smart-orders/' + O1 + '/payment', { method: 'cash' }, tokCust);
check('payment blocked before customer approves final quote', r.status === 409 && r.data.error === 'final_quote_required', r);
r = await call('POST', '/api/account/smart-orders/' + O1 + '/approve-quote', { quote_id: q1 }, tokCust);
check('acceptance 7: customer approves final quote', r.status === 200 && r.data.status === 'FINAL_QUOTE_APPROVED', r);
r = await call('POST', '/api/account/smart-orders/' + O1 + '/payment', { method: 'cash' }, tokCust);
check('acceptance 8: cash chosen, no eligible custody -> RIDER_ASSIGNING queue', r.status === 200 && r.data.status === 'RIDER_ASSIGNING', r);
r = await call('GET', '/api/account/smart-orders/' + O1 + '/tracking', null, tokCust);
check('tracking before assignment hides driver', r.status === 200 && r.data.driver === null && r.data.store.lat === 32.887, r);

// custody: insufficient blocks dispatch; top-up enables offer
r = await call('POST', '/api/admin/smart/custody/topup', { driver_id: 'd1', amount: 1000 }, null);
check('admin topup custody d1 +1000', r.status === 200 && r.data.balance.available === 1000, r);
r = await call('POST', '/api/admin/smart/dispatch/tick', {}, null);
check('custody below purchase subtotal -> no offer (stays queued)', r.status === 200 && r.data.advanced.every((x) => !x.ok), r);
r = await call('POST', '/api/admin/smart/custody/topup', { driver_id: 'd1', amount: 5000 }, null);
r = await call('POST', '/api/admin/smart/dispatch/tick', {}, null);
check('topup reaches subtotal -> tick offers closest driver d1', r.status === 200 && r.data.advanced.some((x) => x.order_id === O1 && x.driver_id === 'd1'), r);
r = await call('GET', '/api/driver/smart-orders', null, tokD1);
check('d1 sees offer with expiry', r.status === 200 && r.data.offers.length === 1 && r.data.offers[0].id === O1 && r.data.offers[0].expires_at > now, r.data);
r = await call('GET', '/api/driver/smart-orders', null, tokD2);
check('d2 sees no offer (sequential dispatch)', r.status === 200 && r.data.offers.length === 0, r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/offer/reject', {}, tokD2);
check('d2 cannot reject offer not offered to it', r.status === 409 && r.data.error === 'no_offer', r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/offer/accept', {}, tokD1);
check('d1 accepts offer -> RIDER_ASSIGNED', r.status === 200 && r.data.status === 'RIDER_ASSIGNED', r);
r = await call('GET', '/api/driver/custody', null, tokD1);
check('acceptance 8: cash reserve held (available 3000, held 3000)', r.status === 200 && r.data.available === 3000 && r.data.held === 3000, r.data);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/pickup', {}, tokD1);
check('cannot pick up before arriving', r.status === 409, r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/arrive-store', { lat: 32.887, lng: 13.191 }, tokD1);
check('driver arrives at store', r.status === 200 && r.data.status === 'RIDER_ARRIVED_AT_STORE', r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/pickup', {}, tokD1);
check('cash pickup blocked before paying store', r.status === 409 && r.data.error === 'pay_store_required', r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/pay-store', { proof_note: 'receipt 123' }, tokD1);
check('acceptance 8: rider pays store from custody (held released)', r.status === 200 && r.data.paid === 3000, r);
r = await call('GET', '/api/driver/custody', null, tokD1);
check('custody after store payment: available 3000 held 0', r.data.available === 3000 && r.data.held === 0, r.data);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/pickup', { proof_note: 'picked' }, tokD1);
check('driver picks up order', r.status === 200 && r.data.status === 'PICKED_UP', r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/start', {}, tokD1);
check('driver starts delivery -> ON_THE_WAY', r.status === 200 && r.data.status === 'ON_THE_WAY', r);
r = await call('GET', '/api/account/smart-orders/' + O1 + '/tracking', null, tokCust);
check('acceptance 13: customer sees driver on map while active', r.status === 200 && r.data.driver && r.data.driver.lat === 32.888 && r.data.status === 'ON_THE_WAY', r);
r = await call('GET', '/api/account/smart-orders/' + O1 + '/tracking', null, tokD2);
check('other user cannot read tracking', r.status === 404, r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/arrive-customer', {}, tokD1);
check('driver arrives at customer', r.status === 200 && r.data.status === 'ARRIVED_AT_CUSTOMER', r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/deliver', { proof_note: 'handed to customer' }, tokD1);
check('acceptance 8: delivered + cash collected', r.status === 200 && r.data.status === 'DELIVERED', r);
r = await call('GET', '/api/account/smart-orders/' + O1 + '/tracking', null, tokCust);
check('acceptance 14: driver disappears from customer map after delivery', r.status === 200 && r.data.driver === null && r.data.status === 'DELIVERED', r);
r = await call('POST', '/api/driver/smart-orders/' + O1 + '/close', {}, tokD1);
check('acceptance 17: rider closes mission -> COMPLETED', r.status === 200 && r.data.status === 'COMPLETED', r);
r = await call('GET', '/api/driver/custody', null, tokD1);
check('acceptance 17: settlement yields rider earnings 2400 (available 8400, held 0)', r.status === 200 && r.data.available === 8400 && r.data.held === 0 && r.data.totals.earnings === 2400 && r.data.totals.merchant_paid === 3000, r.data);
const rowO1 = db.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').get(O1);
check('cash order marked paid after collection', rowO1.payment_status === 'paid' && rowO1.payment_method === 'cash' && rowO1.rider_earning === 2400, rowO1);
r = await call('GET', '/api/catalog', null, null);
check('acceptance 15: businesses remain visible after mission closes', r.status === 200 && r.data.stores.some((s) => s.id === 'biz1'), r);
r = await call('GET', '/api/driver/smart-orders', null, tokD1);
check('driver becomes available again (mine empty, not busy)', r.status === 200 && r.data.busy === false && r.data.mine.length === 0, r.data);

// ---------- acceptance 2: estimated quote -> customer approval starts preparing ----------
r = await call('POST', '/api/account/smart-orders', baseOrder(), tokCust);
const O2 = r.data.order.id;
r = await call('POST', '/api/merchant/smart-orders/' + O2 + '/estimate', { total: 50000, note: 'تقديري' }, tokMerch);
check('acceptance 2: estimated quote sent -> ESTIMATED_QUOTE_PENDING', r.status === 200 && r.data.status === 'ESTIMATED_QUOTE_PENDING', r);
const estId = r.data.quote_id;
r = await call('POST', '/api/account/smart-orders/' + O2 + '/approve-quote', { quote_id: estId }, tokCust);
check('acceptance 2: customer approves estimate -> PREPARING starts', r.status === 200 && r.data.status === 'PREPARING', r);

// ---------- acceptance 3: reject order ----------
r = await call('POST', '/api/account/smart-orders', baseOrder(), tokCust);
const O3 = r.data.order.id;
r = await call('POST', '/api/merchant/smart-orders/' + O3 + '/reject', { reason: '' }, tokMerch);
check('reject requires reason', r.status === 400 && r.data.error === 'reason_required', r);
r = await call('POST', '/api/merchant/smart-orders/' + O3 + '/reject', { reason: 'المتجر مغلق' }, tokMerch);
check('acceptance 3: merchant rejects -> REJECTED', r.status === 200 && r.data.status === 'REJECTED', r);
r = await call('POST', '/api/merchant/smart-orders/' + O3 + '/accept', {}, tokMerch);
check('rejected order locked', r.status === 409, r);

// ---------- helper to drive a delivery order to RIDER_ASSIGNING paid by wallet ----------
async function makePaidDelivery(payment, opts = {}) {
  let x = await call('POST', '/api/account/smart-orders', baseOrder(opts), tokCust);
  const oid = x.data.order.id;
  const its = (await call('GET', '/api/merchant/smart-orders/' + oid, null, tokMerch)).data.items;
  await call('POST', '/api/merchant/smart-orders/' + oid + '/accept', {}, tokMerch);
  await call('POST', '/api/merchant/smart-orders/' + oid + '/picking-start', {}, tokMerch);
  await call('POST', '/api/merchant/smart-orders/' + oid + '/basket-returned', {}, tokMerch);
  await call('POST', '/api/merchant/smart-orders/' + oid + '/review-item', { item_id: its[0].id, status: 'found', actual_qty: 1, actual_price: 1000 }, tokMerch);
  await call('POST', '/api/merchant/smart-orders/' + oid + '/review-item', { item_id: its[1].id, status: 'found', actual_qty: 1, actual_price: 1000 }, tokMerch);
  const q = await call('POST', '/api/merchant/smart-orders/' + oid + '/quote', { delivery_fee: 2000, service_fee: 0 }, tokMerch);
  await call('POST', '/api/account/smart-orders/' + oid + '/approve-quote', { quote_id: q.data.quote_id }, tokCust);
  const pay = await call('POST', '/api/account/smart-orders/' + oid + '/payment', { method: payment }, tokCust);
  return { oid, pay };
}

// wallet: fund customer wallet
db.prepare('INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,order_id,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('wt_top', 'u_cust', 'TOPUP-1', 'wallet_topup', 'credit', 100000, 'completed', 'bank', null, 'test topup', now, now);
let mk = await makePaidDelivery('wal');
const O4 = mk.oid;
check('acceptance 9: wallet payment confirmed + dispatch started', mk.pay.status === 200 && mk.pay.data.payment_method === 'wal' && ['RIDER_OFFERED', 'RIDER_ASSIGNING'].includes(mk.pay.data.status), mk.pay);
let txCount = db.prepare("SELECT COUNT(*) AS n FROM customer_wallet_transactions WHERE ref = ?").get('SPAY:' + O4).n;
let payAgain = await call('POST', '/api/account/smart-orders/' + O4 + '/payment', { method: 'wal' }, tokCust);
let txCount2 = db.prepare("SELECT COUNT(*) AS n FROM customer_wallet_transactions WHERE ref = ?").get('SPAY:' + O4).n;
check('acceptance 9: duplicate payment prevented (single debit)', payAgain.data.already === true && txCount === 1 && txCount2 === 1, { txCount, txCount2, payAgain: payAgain.data });

// ---------- acceptance 10: driver rejects -> offer moves to next ----------
r = await call('GET', '/api/driver/smart-orders', null, tokD1);
check('O4 offer goes to d1 (free, closest)', r.data.offers.length === 1 && r.data.offers[0].id === O4, r.data);
r = await call('POST', '/api/driver/smart-orders/' + O4 + '/offer/reject', { reason: 'busy' }, tokD1);
check('acceptance 10: reject moves task to next driver (RIDER_OFFERED)', r.status === 200 && r.data.status === 'RIDER_OFFERED', r);
r = await call('GET', '/api/driver/smart-orders', null, tokD1);
check('acceptance 10: rejecting driver not offered again', r.data.offers.every((o) => o.id !== O4), r.data);
r = await call('GET', '/api/driver/smart-orders', null, tokD2);
check('acceptance 10: next driver d2 receives offer', r.data.offers.some((o) => o.id === O4 && o.seq === 2), r.data);
r = await call('POST', '/api/driver/smart-orders/' + O4 + '/offer/accept', {}, tokD2);
check('d2 accepts wallet order (no custody needed)', r.status === 200 && r.data.status === 'RIDER_ASSIGNED', r);
r = await call('GET', '/api/driver/custody', null, tokD2);
check('wallet order reserves no custody for d2', r.data.available === 0 && r.data.held === 0, r.data);
for (const step of ['arrive-store', 'pickup', 'start', 'arrive-customer', 'deliver']) {
  r = await call('POST', '/api/driver/smart-orders/' + O4 + '/' + step, {}, tokD2);
  if (r.status !== 200) break;
}
check('wallet order delivered without store payment', r.status === 200 && r.data.status === 'DELIVERED', r);
r = await call('POST', '/api/driver/smart-orders/' + O4 + '/close', {}, tokD2);
check('wallet order closed -> COMPLETED', r.status === 200 && r.data.status === 'COMPLETED', r);
r = await call('GET', '/api/driver/custody', null, tokD2);
check('wallet order rider earning recorded', r.data.totals.earnings === 1600 && r.data.available === 0, r.data);

// ---------- acceptance 12: busy driver gets no new mission ----------
db.prepare("INSERT INTO customer_orders (id,user_id,store_id,store_name,status,payment_method,payment_status,subtotal,delivery_fee,service_fee,total,currency,address_text,city,driver_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .run('CO_BUSY', 'u_cust', 'biz1', 'Store One', 'out_for_delivery', 'cash', 'cod', 1000, 1000, 0, 2000, 'LYD', 'addr', 'tri', 'd1', now, now);
mk = await makePaidDelivery('wal');
const O5 = mk.oid;
r = await call('GET', '/api/driver/smart-orders', null, tokD1);
check('acceptance 12: busy driver sees no offers', r.data.busy === true && r.data.offers.length === 0, r.data);
const off5 = await call('GET', '/api/driver/smart-orders', null, tokD2);
check('acceptance 12: busy d1 skipped, offer goes to d2', off5.data.offers.some((o) => o.id === O5), off5.data);
r = await call('POST', '/api/driver/smart-orders/' + O5 + '/offer/accept', {}, tokD2);
r = await call('POST', '/api/driver/smart-orders/' + O5 + '/offer/accept', {}, tokD1);
check('busy driver cannot accept an offer directly', r.status === 409 && ['no_offer', 'not_available'].includes(r.data.error), r);

// ---------- acceptance 11: offer timeout -> next driver ----------
mk = await makePaidDelivery('wal');
const O6 = mk.oid;
r = await call('GET', '/api/driver/smart-orders', null, tokD3);
check('offer for O6 reaches d3 (d1 busy, d2 on mission)', r.data.offers.some((o) => o.id === O6), r.data);
db.prepare("UPDATE rider_offers SET expires_at = ? WHERE order_id = ? AND status = 'offered'").run(Date.now() - 1000, O6);
r = await call('GET', '/api/driver/smart-orders', null, tokD3);
check('acceptance 11: expired offer gone for d3', r.status === 200 && r.data.offers.every((o) => o.id !== O6), r.data);
const offRow = db.prepare("SELECT * FROM rider_offers WHERE order_id = ? ORDER BY seq").all(O6);
const stO6 = db.prepare('SELECT status FROM smart_shopper_orders WHERE id = ?').get(O6).status;
check('acceptance 11: timeout expires offer and returns task to queue', offRow[0].status === 'expired' && stO6 === 'RIDER_ASSIGNING', { offRow, stO6 });
// free d1 and d2 missions so a driver becomes available again
db.prepare("UPDATE smart_shopper_orders SET status = 'COMPLETED' WHERE assigned_driver_id IN ('d1','d2') AND status NOT IN ('COMPLETED','CANCELLED')").run();
db.prepare("UPDATE customer_orders SET status = 'delivered' WHERE id = 'CO_BUSY'").run();
r = await call('POST', '/api/admin/smart/dispatch/tick', {}, null);
r = await call('GET', '/api/driver/smart-orders', null, tokD1);
check('acceptance 11: after timeout next driver d1 is offered O6', r.data.offers.some((o) => o.id === O6 && o.seq >= 2), r.data);

// ---------- acceptance 9b: bank transfer pending + admin verification ----------
mk = await makePaidDelivery('bank');
const O7 = mk.oid;
check('bank payment -> PAYMENT_PENDING (not dispatched yet)', mk.pay.status === 200 && mk.pay.data.status === 'PAYMENT_PENDING' && mk.pay.data.pending_verification === true, mk.pay);
r = await call('POST', '/api/merchant/smart-orders/' + O7 + '/ready', {}, tokMerch);
check('bank pending order cannot become ready before verification', r.status === 409, r);
r = await call('POST', '/api/admin/smart/orders/' + O7 + '/verify-payment', {}, null);
check('admin verifies bank payment -> confirmed + dispatch', r.status === 200 && ['RIDER_ASSIGNING', 'RIDER_OFFERED'].includes(r.data.status), r);
const rowO7 = db.prepare('SELECT payment_status FROM smart_shopper_orders WHERE id = ?').get(O7);
check('bank order payment_status paid after verification', rowO7.payment_status === 'paid', rowO7);

// ---------- pickup + cash handover code + acceptances 8b (insufficient custody at accept) ----------
r = await call('POST', '/api/account/smart-orders', baseOrder({ handover_mode: 'pickup' }), tokCust);
const O8 = r.data.order.id;
r = await call('GET', '/api/merchant/smart-orders/' + O8, null, tokMerch);
const its8 = r.data.items;
await call('POST', '/api/merchant/smart-orders/' + O8 + '/accept', {}, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O8 + '/picking-start', {}, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O8 + '/basket-returned', {}, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O8 + '/review-item', { item_id: its8[0].id, status: 'found', actual_qty: 1, actual_price: 5000 }, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O8 + '/review-item', { item_id: its8[1].id, status: 'found', actual_qty: 1, actual_price: 1000 }, tokMerch);
r = await call('POST', '/api/merchant/smart-orders/' + O8 + '/quote', { delivery_fee: 0, service_fee: 0 }, tokMerch);
r = await call('POST', '/api/account/smart-orders/' + O8 + '/approve-quote', { quote_id: r.data.quote_id }, tokCust);
r = await call('POST', '/api/account/smart-orders/' + O8 + '/payment', { method: 'cash' }, tokCust);
check('cash pickup order -> READY_FOR_PICKUP', r.status === 200 && r.data.status === 'READY_FOR_PICKUP', r);
const det8 = await call('GET', '/api/account/smart-orders/' + O8, null, tokCust);
const code8 = det8.data.pickup && det8.data.pickup.code;
check('pickup code generated for customer', !!code8, det8.data.pickup);
r = await call('POST', '/api/merchant/smart-orders/' + O8 + '/confirm-handover', { code: 'WRONG' }, tokMerch);
check('wrong pickup code rejected', r.status === 400 && r.data.error === 'bad_code', r);
r = await call('POST', '/api/merchant/smart-orders/' + O8 + '/confirm-handover', { code: code8 }, tokMerch);
const rowO8 = db.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').get(O8);
check('cash pickup handover completes order and marks paid', r.status === 200 && r.data.status === 'COMPLETED' && rowO8.payment_status === 'paid', { r: r.data, rowO8 });

// insufficient custody at accept: manually offer a cash order to a driver with no custody
r = await call('POST', '/api/account/smart-orders', baseOrder(), tokCust);
const O9 = r.data.order.id;
const it9 = (await call('GET', '/api/merchant/smart-orders/' + O9, null, tokMerch)).data.items;
await call('POST', '/api/merchant/smart-orders/' + O9 + '/accept', {}, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O9 + '/picking-start', {}, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O9 + '/basket-returned', {}, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O9 + '/review-item', { item_id: it9[0].id, status: 'found', actual_qty: 1, actual_price: 10000 }, tokMerch);
await call('POST', '/api/merchant/smart-orders/' + O9 + '/review-item', { item_id: it9[1].id, status: 'found', actual_qty: 1, actual_price: 1000 }, tokMerch);
r = await call('POST', '/api/merchant/smart-orders/' + O9 + '/quote', { delivery_fee: 2000, service_fee: 0 }, tokMerch);
const q9 = r.data.quote_id;
await call('POST', '/api/account/smart-orders/' + O9 + '/approve-quote', { quote_id: q9 }, tokCust);
r = await call('POST', '/api/account/smart-orders/' + O9 + '/payment', { method: 'cash' }, tokCust);
const st9 = db.prepare('SELECT status FROM smart_shopper_orders WHERE id = ?').get(O9).status;
db.prepare("UPDATE smart_shopper_orders SET status = 'RIDER_OFFERED' WHERE id = ?").run(O9);
db.prepare("INSERT INTO rider_offers (id,order_id,driver_user_id,status,seq,offered_at,expires_at) VALUES (?,?,?,?,?,?,?)").run('ro_manual', O9, 'd2', 'offered', 1, Date.now(), Date.now() + 60000);
r = await call('POST', '/api/driver/smart-orders/' + O9 + '/offer/accept', {}, tokD2);
check('cash accept blocked when custody insufficient (offer moves on)', r.status === 409 && r.data.error === 'insufficient_custody', r);
const off9 = db.prepare('SELECT status, reason FROM rider_offers WHERE id = ?').get('ro_manual');
check('insufficient custody offer marked rejected', off9.status === 'rejected' && off9.reason === 'insufficient_custody', off9);

// ---------- acceptance 18: pharmacy independent path ----------
r = await call('POST', '/api/account/smart-orders', { list_text: 'وصفة طبية', list_image_url: 'data:image/jpeg;base64,AAAA', category: 'other', city: 'tri', address_text: 'شارع الجمهورية', store_id: 'biz_ph', items: [{ name: 'دواء ضغط', qty: 1, unit: 'box' }], handover_mode: 'pickup' }, tokCust);
check('pharmacy order created with flow=pharmacy', r.status === 201 && r.data.order.flow === 'pharmacy', r);
const P1 = r.data.order.id;
r = await call('GET', '/api/merchant/smart-orders/' + P1, null, tokPharm);
const pit = r.data.items;
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/accept', {}, tokPharm);
check('pharmacy accepts order', r.status === 200 && r.data.status === 'ACCEPTED', r);
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/print', { format: '80mm' }, tokPharm);
check('acceptance 18: pharmacy does not use picking print', r.status === 400 && r.data.error === 'print_not_supported', r);
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/picking-start', {}, tokPharm);
check('pharmacy skips picking flow', r.status === 409, r);
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/message', { body: 'متوفر، السعر 4.5 د.ل' }, tokPharm);
check('pharmacy sends chat message', r.status === 200, r);
r = await call('POST', '/api/account/smart-orders/' + P1 + '/messages', { body: 'موافق' }, tokCust);
check('customer replies in pharmacy chat', r.status === 200, r);
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/review-item', { item_id: pit[0].id, status: 'found', actual_qty: 1, actual_price: 4500 }, tokPharm);
check('pharmacy sets medicine price', r.status === 200 && r.data.item.line_total === 4500, r);
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/quote', { delivery_fee: 0, service_fee: 0 }, tokPharm);
check('pharmacy final total quote', r.status === 200 && r.data.total === 4500, r);
const pq = r.data.quote_id;
r = await call('GET', '/api/account/smart-orders/' + P1, null, tokCust);
check('customer sees pharmacy chat + final quote', r.data.messages.length === 2 && r.data.final_quote && r.data.final_quote.total === 4500, r.data);
r = await call('POST', '/api/account/smart-orders/' + P1 + '/approve-quote', { quote_id: pq }, tokCust);
check('pharmacy final quote approved', r.status === 200 && r.data.status === 'FINAL_QUOTE_APPROVED', r);
r = await call('POST', '/api/account/smart-orders/' + P1 + '/payment', { method: 'wal' }, tokCust);
check('acceptance 18: pharmacy paid -> READY_FOR_PICKUP', r.status === 200 && r.data.status === 'READY_FOR_PICKUP', r);
const codeP = (await call('GET', '/api/account/smart-orders/' + P1, null, tokCust)).data.pickup.code;
r = await call('POST', '/api/merchant/smart-orders/' + P1 + '/confirm-handover', { code: codeP }, tokPharm);
check('acceptance 18: pharmacy handed over -> COMPLETED', r.status === 200 && r.data.status === 'COMPLETED', r);

// ---------- acceptance 16 (backend part): address book + address_id used on order ----------
r = await call('POST', '/api/account/addresses', { label: 'المنزل', kind: 'home', area: 'النصر', street: 'شارع 1', details: 'بجانب المسجد', city: 'tri', lat: 32.88, lng: 13.18, is_default: true }, tokCust);
check('acceptance 16: saved address created', r.status === 201 && r.data.address && r.data.address.id, r);
const addrId = r.data.address.id;
r = await call('POST', '/api/account/smart-orders', baseOrder({ address_text: '', address_id: addrId }), tokCust);
check('order uses saved address text + coordinates', r.status === 201 && r.data.order.address_text.includes('النصر') && r.data.order.customer_lat === 32.88, r);
r = await call('PATCH', '/api/account/addresses/' + addrId, { is_default: false }, tokCust);
check('acceptance 16: address can be updated/default toggled', r.status === 200 && r.data.address.is_default === 0, r);

// ---------- transition guards & admin override ----------
r = await call('POST', '/api/account/smart-orders/' + O2 + '/cancel', {}, tokCust);
check('cancel allowed in PREPARING before payment', r.status === 200 && r.data.status === 'CANCELLED', r);
const lastOrder = (await call('POST', '/api/account/smart-orders', baseOrder(), tokCust)).data.order.id;
r = await call('POST', '/api/admin/smart/orders/' + lastOrder + '/status', { status: 'BOGUS' }, null);
check('admin cannot set unknown status', r.status === 400, r);
r = await call('GET', '/api/admin/smart/orders', null, null);
check('admin smart list works with auth', r.status === 200 && r.data.orders.length > 0 && Array.isArray(r.data.counts), r);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
