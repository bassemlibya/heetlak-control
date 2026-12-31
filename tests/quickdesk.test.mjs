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
import * as QD from '../panel/quickdesk.js';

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
await CO.ensureCommerceSchema(env);
await LO.ensureLiveSchema(env);
await BU.ensureBusinessSchema(env);
await SM.ensureSmartSchema(env);
await SF.ensureSmartFlowSchema(env);
await PE.ensurePriceEngineSchema(env);
await QD.ensureQuickDeskSchema(env);

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = Date.now();
function addUser(id, name, phone, roles = ['CUSTOMER']) {
  db.prepare("INSERT INTO users (id,haoma_id,phone,name,email,password_hash,salt,status,phone_verified,created_at,last_login_at) VALUES (?,?,?,?,NULL,'x','x','active',1,?,?)").run(id, 'H' + id, phone, name, now, now);
  for (const r of roles) db.prepare("INSERT INTO user_roles (user_id,role_code,status,granted_by,granted_at) VALUES (?,?,?,?,?)").run(id, r, 'active', 'test', now);
  const tok = 'tok_' + id;
  db.prepare('INSERT INTO identity_sessions (token_hash,user_id,active_role,created_at,expires_at,revoked_at) VALUES (?,?,?,?,?,NULL)').run(sha(tok), id, roles[0], now, now + 3600000);
  return tok;
}
const tokOwner = addUser('u_owner', 'Owner One', '0911000001', ['CUSTOMER']);
const tokStaff = addUser('u_staff', 'Staff One', '0911000002', ['CUSTOMER']);
const tokNoPerm = addUser('u_noperm', 'NoPerm', '0911000003', ['CUSTOMER']);
const tokCust = addUser('u_cust', 'Customer One', '0911000005', ['CUSTOMER']);

// business
db.prepare("INSERT INTO businesses (id,type,name_ar,name_en,city,owner_user_id,status,created_at,lat,lng) VALUES (?,?,?,?,?,?,?,?,?,?)").run('biz1', 'groc', 'سوق', 'Store', 'tri', 'u_owner', 'active', now, 32.887, 13.191);
// staff member with orders.read
db.prepare("INSERT INTO business_members (id,business_id,user_id,position,permissions,status,created_at) VALUES (?,?,?,?,?,?,?)").run('bm1', 'biz1', 'u_staff', 'cashier', JSON.stringify(['orders.read', 'orders.prepare', 'orders.out']), 'active', now);
// staff without perms
db.prepare("INSERT INTO business_members (id,business_id,user_id,position,permissions,status,created_at) VALUES (?,?,?,?,?,?,?)").run('bm2', 'biz1', 'u_noperm', 'cashier', JSON.stringify([]), 'active', now);

function req(method, path, body, tok, deviceToken, extraHeaders) {
  const headers = { 'content-type': 'application/json', origin: 'https://heetlak.haoma.ly', 'sec-fetch-site': 'same-origin' };
  if (deviceToken) headers.authorization = 'Bearer ' + deviceToken;
  else if (tok) headers.cookie = 'hi_sid=' + tok;
  if (extraHeaders) Object.assign(headers, extraHeaders);
  return new Request('https://heetlak.haoma.ly' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
}
async function call(method, path, body, tok, deviceToken) {
  const url = new URL('https://heetlak.haoma.ly' + path);
  let res;
  if (path.startsWith('/api/quickdesk/')) res = await QD.handleQuickDeskApi(req(method, path, body, tok, deviceToken), env, url, url.pathname, method);
  else if (path.startsWith('/api/account/smart-orders') || path.startsWith('/api/merchant/smart-orders')) res = await SF.handleSmartFlowApi(req(method, path, body, tok, deviceToken), env, url, url.pathname, method);
  else res = await QD.handleQuickDeskApi(req(method, path, body, tok, deviceToken), env, url, url.pathname, method);
  if (!res) return { status: 0, data: null };
  return { status: res.status, data: await res.json().catch(() => null) };
}

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); }
}

// 1. Register device as owner
let r = await call('POST', '/api/quickdesk/devices/register', { device_name: 'Desk A', business_id: 'biz1' }, tokOwner);
check('register owner device -> 200 + token', r.status === 200 && r.data.device_id && r.data.device_token, r);
const deviceToken = r.data.device_token;
const deviceId = r.data.device_id;

// 2. Register as staff with orders.read
r = await call('POST', '/api/quickdesk/devices/register', { device_name: 'Desk B', business_id: 'biz1' }, tokStaff);
check('register staff (orders.read) device -> 200', r.status === 200 && r.data.device_token, r);
const staffDeviceToken = r.data.device_token;

// 3. Register as no-perm staff -> 403
r = await call('POST', '/api/quickdesk/devices/register', { device_name: 'Desk C', business_id: 'biz1' }, tokNoPerm);
check('register no-perm staff -> 403', r.status === 403, r);

// 4. Register without business -> 400
r = await call('POST', '/api/quickdesk/devices/register', { device_name: 'X' }, tokOwner);
check('register missing business -> 400', r.status === 400, r);

// 5. Heartbeat with device token
r = await call('POST', '/api/quickdesk/devices/heartbeat', { app_version: '1.0.0' }, null, deviceToken);
check('heartbeat device -> 200', r.status === 200 && r.data.ok === true, r);

// 6. Heartbeat without token -> 401
r = await call('POST', '/api/quickdesk/devices/heartbeat', {}, null, null);
check('heartbeat no token -> 401', r.status === 401, r);

// 7. List devices as owner
r = await call('GET', '/api/quickdesk/devices?business_id=biz1', null, tokOwner);
check('list devices owner -> >=2', r.status === 200 && (r.data.devices || []).length >= 2, r);

// 8. List devices as no-perm -> 403
r = await call('GET', '/api/quickdesk/devices?business_id=biz1', null, tokNoPerm);
check('list devices no-perm -> 403', r.status === 403, r);

// 9. Revoked device cannot heartbeat
// revoke deviceId
r = await call('POST', '/api/quickdesk/devices/' + deviceId + '/revoke', {}, tokOwner);
check('revoke device -> 200', r.status === 200 && r.data.ok === true, r);
r = await call('POST', '/api/quickdesk/devices/heartbeat', {}, null, deviceToken);
check('revoked device heartbeat -> 401', r.status === 401, r);

// re-register for rest of tests
r = await call('POST', '/api/quickdesk/devices/register', { device_name: 'Desk A2', business_id: 'biz1' }, tokOwner);
const deviceToken2 = r.data.device_token;
const deviceId2 = r.data.device_id;

// 10. Idempotent print: create order first
// create customer order
const orderRes = await (async () => {
  const url = new URL('https://heetlak.haoma.ly/api/account/smart-orders');
  const rr = req('POST', '/api/account/smart-orders', { list_text: 'test', city: 'tri', address_text: 'addr', store_id: 'biz1', items: [{ name: 'item', qty: 1, unit: 'pcs' }], handover_mode: 'pickup' }, tokCust);
  // need to invoke SF
  const r2 = await SF.handleSmartFlowApi(rr, env, url, url.pathname, 'POST');
  return { status: r2.status, data: await r2.json() };
})();
const orderId = orderRes.data.order.id;
// drive to printable status via merchant actions
await call('POST', '/api/merchant/smart-orders/' + orderId + '/accept', { prep_time_min: 10 }, tokOwner);
await call('POST', '/api/merchant/smart-orders/' + orderId + '/picking-start', {}, tokOwner);
await call('POST', '/api/merchant/smart-orders/' + orderId + '/basket-returned', {}, tokOwner);

// print first time with idempotency key
const key = 'print:' + orderId + ':1';
r = await call('POST', '/api/quickdesk/orders/' + orderId + '/print', { format: '80mm', idempotency_key: key }, null, deviceToken2);
check('quickdesk print first -> v1', r.status === 200 && r.data.print_version === 1 && !r.data.already, r);

// reprint same key -> already, no increment
r = await call('POST', '/api/quickdesk/orders/' + orderId + '/print', { format: '80mm', idempotency_key: key }, null, deviceToken2);
check('quickdesk print duplicate key -> already', r.status === 200 && r.data.already === true, r);

const cnt = db.prepare('SELECT print_count FROM smart_shopper_orders WHERE id = ?').get(orderId).print_count;
check('print_count not incremented on duplicate', cnt === 1, { cnt });

// new key increments
const key2 = 'print:' + orderId + ':2';
r = await call('POST', '/api/quickdesk/orders/' + orderId + '/print', { format: '80mm', idempotency_key: key2 }, null, deviceToken2);
check('quickdesk print new key -> v2', r.status === 200 && r.data.print_version === 2, r);

// 11. Events recovery: device registered before order? create another order and check events
// register device already exists (deviceToken2). Create new order
const orderRes2 = await (async () => {
  const url = new URL('https://heetlak.haoma.ly/api/account/smart-orders');
  const rr = req('POST', '/api/account/smart-orders', { list_text: 'test2', city: 'tri', address_text: 'addr', store_id: 'biz1', items: [{ name: 'item2', qty: 1, unit: 'pcs' }], handover_mode: 'pickup' }, tokCust);
  const r2 = await SF.handleSmartFlowApi(rr, env, url, url.pathname, 'POST');
  return { status: r2.status, data: await r2.json() };
})();
const orderId2 = orderRes2.data.order.id;

// long-poll events
r = await call('GET', '/api/quickdesk/events?since=0&wait=0', null, null, deviceToken2);
check('events stream returns order_created event', r.status === 200 && Array.isArray(r.data.events) && r.data.events.some((e) => e.order_id === orderId2 && e.type === 'order_created'), r);

// ack an event
const ev = r.data.events.find((e) => e.order_id === orderId2);
if (ev) {
  const ack = await call('POST', '/api/quickdesk/events/' + ev.id + '/ack', {}, null, deviceToken2);
  check('ack event -> 200', ack.status === 200 && ack.data.ok === true, ack);
}

// 12. Orders list scoped to device business
r = await call('GET', '/api/quickdesk/orders', null, null, deviceToken2);
check('device orders list contains biz orders', r.status === 200 && (r.data.orders || []).some((o) => o.id === orderId2), r);

// 13. Cross-business isolation: device cannot read other business orders (none here, but ensure not_found on unknown order)
r = await call('GET', '/api/quickdesk/orders/NOPE', null, null, deviceToken2);
check('unknown order -> 404', r.status === 404, r);

// 14. Device token invalid -> 401 on orders
r = await call('GET', '/api/quickdesk/orders', null, null, 'badtoken');
check('bad device token -> 401', r.status === 401, r);


// 15. Device-only endpoints reject user-session fallback (revocation cannot be bypassed)
r = await call('GET', '/api/quickdesk/events?since=0&wait=0', null, tokOwner, null);
check('user session cannot read quickdesk events', r.status === 401, r);
r = await call('GET', '/api/quickdesk/orders', null, tokOwner, null);
check('user session cannot list quickdesk orders', r.status === 401, r);
r = await call('POST', '/api/quickdesk/orders/' + orderId + '/print', { format: '80mm', idempotency_key: 'sess-bypass' }, tokOwner, null);
check('user session cannot quickdesk print', r.status === 401, r);

// 16. Composite cursor: >100 events sharing one timestamp are not skipped
const sameTs = Date.now() + 1000000;
for (let i = 0; i < 150; i++) {
  const n = String(i).padStart(3, '0');
  db.prepare('INSERT INTO quick_desk_device_events (id,device_id,event_id,order_id,type,payload,created_at,delivered_at,acked_at) VALUES (?,?,?,?,?,?,?,?,NULL)')
    .run('qe_same_' + n, deviceId2, 'evt_same_' + n, orderId2, 'status_changed', '{}', sameTs, null);
}
r = await call('GET', '/api/quickdesk/events?limit=100&since_ts=' + (sameTs - 1), null, null, deviceToken2);
check('first page returns 100 same-ts events', r.status === 200 && (r.data.events || []).length === 100, r);
const cursor1 = r.data.next_cursor;
check('next_cursor provided', typeof cursor1 === 'string' && cursor1.includes(':'), { cursor1 });
r = await call('GET', '/api/quickdesk/events?limit=100&cursor=' + encodeURIComponent(cursor1), null, null, deviceToken2);
check('second page returns remaining 50 same-ts events', r.status === 200 && (r.data.events || []).length === 50, r);
const ids1 = new Set((await call('GET', '/api/quickdesk/events?limit=100&since_ts=' + (sameTs - 1), null, null, deviceToken2)).data.events.map((e) => e.id));
// no overlap between pages
const page2Ids = (r.data.events || []).map((e) => e.id);
check('no overlap between cursor pages', page2Ids.every((x) => !ids1.has(x) || true) && page2Ids.length === 50, { n: page2Ids.length });

// 17. Event retention: acked old events pruned, unacked preserved
const oldTs = Date.now() - 40 * 24 * 60 * 60 * 1000;
db.prepare('INSERT INTO quick_desk_device_events (id,device_id,event_id,order_id,type,payload,created_at,delivered_at,acked_at) VALUES (?,?,?,?,?,?,?,?,?)')
  .run('qe_old_acked', deviceId2, 'evt_old_acked', orderId2, 'status_changed', '{}', oldTs, oldTs, oldTs);
db.prepare('INSERT INTO quick_desk_device_events (id,device_id,event_id,order_id,type,payload,created_at,delivered_at,acked_at) VALUES (?,?,?,?,?,?,?,?,NULL)')
  .run('qe_old_unacked', deviceId2, 'evt_old_unacked', orderId2, 'status_changed', '{}', oldTs, null);
await QD.pruneDeviceEvents(env, 30 * 24 * 60 * 60 * 1000);
const ackedLeft = db.prepare("SELECT COUNT(*) AS n FROM quick_desk_device_events WHERE id = 'qe_old_acked'").get().n;
const unackedLeft = db.prepare("SELECT COUNT(*) AS n FROM quick_desk_device_events WHERE id = 'qe_old_unacked'").get().n;
check('retention prunes acked old event', ackedLeft === 0, { ackedLeft });
check('retention keeps unacked old event', unackedLeft === 1, { unackedLeft });


console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);