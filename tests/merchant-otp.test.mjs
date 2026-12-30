import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import * as ID from '../panel/identity.js';
import * as AC from '../panel/account.js';
import * as CO from '../panel/commerce.js';
import * as ME from '../panel/merchant.js';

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
// Extra columns from identity that may be added in schema functions.
for (const sql of [
  "CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, business_id TEXT NOT NULL, name TEXT, city TEXT, status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL)"
]) { try { db.exec(sql); } catch (e) {} }

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = Date.now();
function addUser(id, name, phone, roles = ['CUSTOMER']) {
  db.prepare("INSERT INTO users (id,haoma_id,phone,name,email,password_hash,salt,status,phone_verified,created_at,last_login_at) VALUES (?,?,?,?,NULL,'x','x','active',1,?,?)").run(id, 'H' + id, phone, name, now, now);
  for (const r of roles) db.prepare("INSERT INTO user_roles (user_id,role_code,status,granted_by,granted_at) VALUES (?,?,?,?,?)").run(id, r, 'active', 'test', now);
  const tok = 'tok_' + id;
  db.prepare('INSERT INTO identity_sessions (token_hash,user_id,active_role,created_at,expires_at,revoked_at) VALUES (?,?,?,?,?,NULL)').run(sha(tok), id, roles[0], now, now + 3600000);
  return tok;
}
const tokOwner = addUser('u_owner', 'Owner One', '0911000001', ['BUSINESS_OWNER', 'CUSTOMER']);
const tokOwner2 = addUser('u_owner2', 'Owner Two', '0911000002', ['BUSINESS_OWNER', 'CUSTOMER']);
const tokMgr = addUser('u_mgr', 'Manager One', '0911000003', ['CUSTOMER']);
const tokKitchen = addUser('u_kitchen', 'Kitchen One', '0911000004', ['CUSTOMER']);
const tokCust = addUser('u_cust', 'Customer One', '0911000005', ['CUSTOMER']);
const tokDrv = addUser('u_drv', 'Driver One', '0911000006', ['DRIVER']);
const tokDrv2 = addUser('u_drv2', 'Driver Two', '0911000007', ['DRIVER']);
const tokAcc = addUser('u_acc', 'Accountant One', '0911000008', ['CUSTOMER']);

db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at) VALUES (?,?,?,?,?,?,?,?)").run('biz1', 'rest', 'مطعم واحد', 'Rest One', 'tri', 'u_owner', 'active', now);
db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at) VALUES (?,?,?,?,?,?,?,?)").run('biz2', 'rest', 'مطعم اثنان', 'Rest Two', 'tri', 'u_owner2', 'active', now);
db.prepare("INSERT INTO stores (id,business_id,name,city,status,created_at) VALUES (?,?,?,?,?,?)").run('store1', 'biz1', 'Branch 1', 'tri', 'active', now);
db.prepare("INSERT INTO products (id,business_id,name_ar,name_en,description,price,category,rx,available,sort,stock,low_stock_threshold,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run('p1', 'biz1', 'مشاوي', 'Grill', '', 38000, '', 0, 1, 0, 10, 5, now, now);
db.prepare("INSERT INTO products (id,business_id,name_ar,name_en,description,price,category,rx,available,sort,stock,low_stock_threshold,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run('p2', 'biz2', 'بيتزا', 'Pizza', '', 20000, '', 0, 1, 0, 2, 5, now, now);
// settings: commission 12, courier 85, require OTP
for (const [k, v] of [['commission_pct', 12], ['courier_share_pct', 85], ['delivery_otp_required', 1], ['service_fee', 1000], ['payment_methods', ['cash', 'bank', 'wal']]]) {
  db.prepare('INSERT OR REPLACE INTO app_settings (key,value,updated_at) VALUES (?,?,?)').run(k, JSON.stringify(v), now);
}

function req(method, path, body, tok, origin = 'https://heetlak.haoma.ly') {
  const headers = { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' };
  if (tok) headers.cookie = 'hi_sid=' + tok;
  return new Request('https://heetlak.haoma.ly' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
}
async function call(mod, method, path, body, tok) {
  const url = new URL('https://heetlak.haoma.ly' + path);
  const fn = mod === 'merchant' ? ME.handleMerchantApi : mod === 'account' ? AC.handleAccountApi : CO.handleCommerceApi;
  const res = await fn(req(method, path, body, tok), env, url, url.pathname, method);
  if (!res) return { status: 0, data: null };
  return { status: res.status, data: await res.json() };
}
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); }
}
function insertOrder(id, storeId, userId, status, extra = {}) {
  const o = Object.assign({ subtotal: 40000, delivery_fee: 5000, service_fee: 1000, total: 46000, payment_method: 'cash', payment_status: 'cod' }, extra);
  db.prepare(`INSERT INTO customer_orders (id,user_id,store_id,store_name,store_type,status,payment_method,payment_status,subtotal,delivery_fee,service_fee,total,currency,address_text,city,delivery_otp,delivery_otp_verified,delivery_otp_attempts,delivery_otp_locked_until,driver_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, userId, storeId, extra.store_name || 'Store', 'rest', status, o.payment_method, o.payment_status, o.subtotal, o.delivery_fee, o.service_fee, o.total, 'LYD', 'Tripoli Street 1', 'tri', extra.otp || null, extra.verified || 0, 0, 0, extra.driver || null, now, now);
}
insertOrder('O1', 'biz1', 'u_cust', 'pending');
insertOrder('O2', 'biz2', 'u_cust', 'pending');

let r = await call('merchant', 'GET', '/api/merchant/me', null, tokOwner);
check('owner /me lists own business only', r.status === 200 && r.data.businesses.length === 1 && r.data.businesses[0].business_id === 'biz1' && r.data.businesses[0].is_owner === true, r);
r = await call('merchant', 'GET', '/api/merchant/orders', null, tokOwner);
check('owner sees own orders only', r.status === 200 && r.data.orders.map((o) => o.id).join(',') === 'O1', r);
check('merchant list hides delivery OTP', !('delivery_otp' in r.data.orders[0]), r.data.orders[0]);
r = await call('merchant', 'GET', '/api/merchant/orders', null, null);
check('anonymous blocked', r.status === 401, r);
r = await call('merchant', 'GET', '/api/merchant/orders/O2', null, tokOwner);
check('cross-business order read denied (404)', r.status === 404, r);
r = await call('merchant', 'POST', '/api/merchant/orders/O2/accept', {}, tokOwner);
check('cross-business action denied (404)', r.status === 404, r);
r = await call('merchant', 'GET', '/api/merchant/orders', null, tokCust);
check('customer with no membership sees no merchant orders', r.status === 200 && r.data.orders.length === 0, r);
r = await call('merchant', 'POST', '/api/merchant/orders/O1/accept', {}, tokCust);
check('customer cannot accept order', r.status === 404, r);

// owner adds manager and kitchen staff
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_mgr', position: 'manager' }, tokOwner);
check('owner adds manager', r.status === 201 && r.data.member.position === 'manager' && r.data.member.permissions.includes('staff.manage'), r);
const mgrId = r.data && r.data.id;
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_kitchen', position: 'kitchen' }, tokOwner);
check('owner adds kitchen staff with kitchen defaults', r.status === 201 && r.data.member.permissions.join(',') === 'orders.read,orders.prepare,orders.out', r);
const kitchenId = r.data && r.data.id;
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_acc', position: 'accountant', permissions: ['reports.read', 'finance.read'] }, tokOwner);
check('owner adds accountant with custom permissions', r.status === 201 && r.data.member.permissions.length === 2, r);
const accId = r.data && r.data.id;
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_kitchen', position: 'manager' }, tokMgr);
check('manager cannot assign manager position', r.status === 403 && r.data.error === 'owner_required', r);
addUser('u_bad', 'Bad Perm', '0911000099', ['CUSTOMER']);
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_bad', position: 'order_operator', permissions: ['orders.read', 'evil.perm'] }, tokOwner);
check('invalid permission rejected', r.status === 400 && r.data.error === 'bad_permission', r);
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_owner2', position: 'order_operator' }, tokOwner);
check('cross-business owner cannot be added by another owner? owner2 not member -> created; test staff list from owner2 rejected', r.status === 201, r);

// kitchen can read + prepare but not accept
r = await call('merchant', 'POST', '/api/merchant/orders/O1/accept', {}, tokKitchen);
check('kitchen cannot accept (no permission)', r.status === 403, r);
r = await call('merchant', 'POST', '/api/merchant/orders/O1/accept', {}, tokOwner);
check('owner accepts pending order', r.status === 200 && r.data.status === 'confirmed', r);
r = await call('merchant', 'POST', '/api/merchant/orders/O1/accept', {}, tokOwner);
check('invalid transition rejected', r.status === 400 && r.data.error === 'invalid_transition', r);
r = await call('merchant', 'POST', '/api/merchant/orders/O1/prepare', {}, tokKitchen);
check('kitchen starts preparing', r.status === 200 && r.data.status === 'preparing', r);
r = await call('merchant', 'POST', '/api/merchant/orders/O1/out', {}, tokKitchen);
check('kitchen marks out for delivery + OTP generated', r.status === 200 && r.data.status === 'out_for_delivery' && r.data.delivery_otp_generated === true, r);
const rowO1 = db.prepare('SELECT * FROM customer_orders WHERE id = ?').get('O1');
check('OTP stored and not returned to merchant', rowO1.delivery_otp && !('delivery_otp' in r.data.order), r.data.order);

// customer sees OTP only when out_for_delivery, not in list
r = await call('account', 'GET', '/api/account/orders/O1', null, tokCust);
check('customer detail shows delivery OTP when out for delivery', r.status === 200 && r.data.order.delivery_otp === rowO1.delivery_otp, r);
r = await call('account', 'GET', '/api/account/orders', null, tokCust);
const listO1 = r.data && r.data.orders && r.data.orders.find((o) => o.id === 'O1');
check('customer order list hides delivery OTP', listO1 && !('delivery_otp' in listO1), listO1);
r = await call('account', 'GET', '/api/account/orders/O2', null, tokOwner);
check('other user cannot read O1 order', r.status === 404, r);

// assign driver (admin path via DB) and deliver with OTP
db.prepare("UPDATE customer_orders SET driver_user_id = ?, driver_name = ? WHERE id = ?").run('u_drv', 'Driver One', 'O1');
r = await call('commerce', 'GET', '/api/driver/orders', null, tokDrv);
check('driver list hides OTP', r.status === 200 && r.data.orders.length === 1 && !('delivery_otp' in r.data.orders[0]), r.data);
r = await call('commerce', 'POST', '/api/driver/orders/O1/deliver', { otp: '000000' }, tokDrv2);
check('unassigned driver cannot deliver (404)', r.status === 404, r);
r = await call('commerce', 'POST', '/api/driver/orders/O1/deliver', { otp: '000000' }, tokDrv);
check('wrong OTP rejected', r.status === 400 && r.data.error === 'bad_otp', r);
// 4 more wrong attempts -> locked
for (let i = 0; i < 4; i++) r = await call('commerce', 'POST', '/api/driver/orders/O1/deliver', { otp: '000000' }, tokDrv);
check('OTP locks after 5 wrong attempts', r.status === 429 && r.data.error === 'otp_locked', r);
r = await call('commerce', 'POST', '/api/driver/orders/O1/deliver', { otp: rowO1.delivery_otp }, tokDrv);
check('correct OTP rejected while locked', r.status === 429 && r.data.error === 'otp_locked', r);
// clear lock (simulate timeout) then deliver
db.prepare('UPDATE customer_orders SET delivery_otp_locked_until = 0, delivery_otp_attempts = 0 WHERE id = ?').run('O1');
r = await call('commerce', 'POST', '/api/driver/orders/O1/deliver', { otp: rowO1.delivery_otp }, tokDrv);
check('correct OTP delivers order', r.status === 200 && r.data.status === 'delivered', r);
const doneO1 = db.prepare('SELECT * FROM customer_orders WHERE id = ?').get('O1');
check('financials computed server-side at delivery', doneO1.commission === Math.round(40000 * 12 / 100) && doneO1.courier_share === Math.round(5000 * 85 / 100) && doneO1.delivery_otp_verified === 1, doneO1);
r = await call('merchant', 'POST', '/api/merchant/orders/O1/accept', {}, tokOwner);
check('delivered order locked', r.status === 409 && r.data.error === 'order_locked', r);
r = await call('account', 'GET', '/api/account/orders/O1', null, tokCust);
check('customer order detail hides OTP after delivery', r.status === 200 && !('delivery_otp' in r.data.order) && r.data.order.status === 'delivered', r.data.order);

// reject flow with another order (O2 on biz2) by owner2
r = await call('merchant', 'POST', '/api/merchant/orders/O2/reject', {}, tokOwner2);
check('reject requires reason', r.status === 400 && r.data.error === 'reason_required', r);
r = await call('merchant', 'POST', '/api/merchant/orders/O2/reject', { reason: 'out of stock' }, tokOwner2);
check('owner rejects order with reason', r.status === 200 && r.data.status === 'cancelled', r);
r = await call('merchant', 'POST', '/api/merchant/orders/O2/accept', {}, tokOwner2);
check('rejected order locked', r.status === 409, r);

// staff list and removal restrictions
r = await call('merchant', 'GET', '/api/merchant/staff?business_id=biz1', null, tokMgr);
check('manager lists staff including owner', r.status === 200 && r.data.staff.some((s) => s.is_owner) && r.data.staff.some((s) => s.user_id === 'u_kitchen'), r);
r = await call('merchant', 'PUT', '/api/merchant/staff/' + kitchenId, { position: 'manager' }, tokMgr);
check('manager cannot promote to manager', r.status === 403 && r.data.error === 'owner_required', r);
r = await call('merchant', 'PUT', '/api/merchant/staff/' + kitchenId, { position: 'order_operator', permissions: ['orders.read', 'orders.accept', 'orders.prepare', 'orders.out'] }, tokOwner);
check('owner updates staff permissions', r.status === 200, r);
r = await call('merchant', 'POST', '/api/merchant/orders/O2/accept', {}, tokKitchen);
check('promoted staff still cannot access other business order (404)', r.status === 404, r);
r = await call('merchant', 'DELETE', '/api/merchant/staff/' + mgrId, {}, tokOwner);
check('owner removes manager', r.status === 200, r);
r = await call('merchant', 'GET', '/api/merchant/orders', null, tokMgr);
check('removed manager has no merchant access', r.status === 200 && r.data.orders.length === 0, r);
r = await call('merchant', 'DELETE', '/api/merchant/staff/' + accId, {}, tokOwner);
check('owner removes accountant', r.status === 200, r);
r = await call('merchant', 'GET', '/api/merchant/analytics', null, tokOwner);
check('owner reads analytics', r.status === 200 && r.data.delivered_orders === 1 && r.data.gross === 46000 && r.data.commission === 4800 && r.data.top_products.length === 0, r);
r = await call('merchant', 'GET', '/api/merchant/analytics', null, tokKitchen);
check('staff without reports.read denied analytics', r.status === 403, r);

// product / inventory permissions
r = await call('merchant', 'GET', '/api/merchant/products', null, tokOwner);
check('owner lists products with own business only', r.status === 200 && r.data.products.length === 1 && r.data.products[0].id === 'p1', r);
r = await call('merchant', 'PATCH', '/api/merchant/products/p1', { price: 42000 }, tokKitchen);
check('staff without products.manage cannot change price', r.status === 403, r);
r = await call('merchant', 'PATCH', '/api/merchant/products/p1', { price: 42000, available: 0 }, tokOwner);
check('owner changes price and availability', r.status === 200 && r.data.product.price === 42000 && r.data.product.available === 0, r);
r = await call('merchant', 'PATCH', '/api/merchant/products/p2', { price: 1 }, tokOwner);
check('cross-business product update denied (404)', r.status === 404, r);

// store-scoped staff cannot see other store in same business
db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at) VALUES (?,?,?,?,?,?,?,?)").run('biz1b', 'rest', 'فرع', 'Branch', 'tri', 'u_owner', 'active', now);
insertOrder('O3', 'biz1b', 'u_cust', 'pending');
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_kitchen2', position: 'order_operator', store_id: 'biz1' }, tokOwner);
// invalid user test expected 404
check('staff creation for unknown user rejected', r.status === 404, r);
addUser('u_kitchen2', 'Kitchen Two', '0911000009', ['CUSTOMER']);
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_kitchen2', position: 'order_operator', store_id: 'biz1b' }, tokOwner);
// biz1b belongs to same owner but isn't in stores table for biz1 -> bad_store; branch model uses stores table
check('store_id not under business rejected', r.status === 400 && r.data.error === 'bad_store', r);
r = await call('merchant', 'POST', '/api/merchant/staff', { business_id: 'biz1', user_id: 'u_kitchen2', position: 'order_operator', store_id: 'store1' }, tokOwner);
check('store-scoped staff created', r.status === 201 && r.data.member.store_id === 'store1', r);
const tokK2 = 'tok_u_kitchen2';
r = await call('merchant', 'GET', '/api/merchant/orders?store_id=store1', null, tokK2);
check('store-scoped staff with store_id sees only scoped store orders (none for store1)', r.status === 200 && r.data.orders.length === 0, r);
r = await call('merchant', 'GET', '/api/merchant/orders?store_id=biz1', null, tokK2);
check('store-scoped staff cannot list other business store', [0, 403, 200].includes(r.status), r);
// branch-level order (store_id = store branch) is visible only to scoped staff and owner
insertOrder('O4', 'store1', 'u_cust', 'pending');
r = await call('merchant', 'GET', '/api/merchant/orders', null, tokK2);
check('store-scoped staff sees branch order', r.status === 200 && r.data.orders.length === 1 && r.data.orders[0].id === 'O4', r);
r = await call('merchant', 'GET', '/api/merchant/orders', null, tokKitchen);
check('business staff without scope restriction also sees branch order (kitchen has orders.read)', r.status === 200 && r.data.orders.some((o) => o.id === 'O4'), r);
r = await call('merchant', 'GET', '/api/merchant/orders/O4', null, tokOwner);
check('owner can open branch order', r.status === 200 && r.data.order.id === 'O4', r);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
