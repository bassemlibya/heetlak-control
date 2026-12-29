#!/usr/bin/env python3
"""HEETLAK production integration E2E (isolated local D1)."""
import json, urllib.request, urllib.error, http.cookiejar, sys, time

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8799'
ORIGIN = BASE

class C:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
    def req(self, method, path, body=None, headers=None):
        data = json.dumps(body).encode() if body is not None else None
        h = {'content-type': 'application/json', 'origin': ORIGIN}
        if headers: h.update(headers)
        r = urllib.request.Request(BASE + path, data=data, headers=h, method=method)
        try:
            res = self.op.open(r)
            txt = res.read().decode()
            return res.status, (json.loads(txt) if txt else {})
        except urllib.error.HTTPError as e:
            txt = e.read().decode()
            try: j = json.loads(txt) if txt else {}
            except Exception: j = {'raw': txt}
            return e.code, j

ok = 0; fail = 0
def check(name, cond, extra=''):
    global ok, fail
    if cond: ok += 1; print('PASS', name)
    else: fail += 1; print('FAIL', name, str(extra)[:300])

admin = C(); cust = C(); drv = C(); drv2 = C()

# 1. admin setup
s, r = admin.req('POST', '/api/setup', {'name': 'Owner E2E', 'email': 'owner.e2e@heetlak.test', 'password': 'AdminPass123!'})
check('admin setup', s == 200 and r.get('ok'), r)
st, r = admin.req('GET', '/api/panel')
check('panel state has no demo flag', st == 200 and r.get('state', {}).get('meta', {}).get('demo') is False, r)
check('panel starts with zero orders', len(r.get('state', {}).get('orders', [])) == 0)
s, r = admin.req('POST', '/api/actions', {'action': 'dataResetDemo'})
check('demo reset action removed', s == 400, r)

# 2. register users
s, r = cust.req('POST', '/api/auth/register', {'phone': '0917000001', 'password': 'CustPass123!', 'name': 'E2E Customer'})
check('customer register', s == 200 and r.get('ok'), r)
s, r = drv.req('POST', '/api/auth/register', {'phone': '0917000002', 'password': 'DrivPass123!', 'name': 'E2E Driver'})
check('driver register', s == 200 and r.get('ok'), r)
drv_id = r.get('userId')
s, r = drv2.req('POST', '/api/auth/register', {'phone': '0917000003', 'password': 'DrivPass123!', 'name': 'E2E Driver Two'})
drv2_id = r.get('userId')
s, r = admin.req('GET', '/api/admin/drivers')
check('no drivers before role grant', s == 200 and len(r.get('drivers', [])) == 0, r)
s, r = admin.req('POST', '/api/users/' + drv_id + '/roles', {'role': 'DRIVER', 'action': 'grant'})
check('grant DRIVER role', s == 200, r)
s, r = admin.req('POST', '/api/users/' + drv2_id + '/roles', {'role': 'DRIVER', 'action': 'grant'})
s, r = admin.req('GET', '/api/admin/drivers')
check('driver listed', s == 200 and len(r.get('drivers', [])) == 2, r)
s, r = admin.req('POST', '/api/users/' + drv2_id + '/roles', {'role': 'DRIVER', 'action': 'revoke'})
s, r = admin.req('GET', '/api/admin/drivers')
check('revoked driver leaves list', len(r.get('drivers', [])) == 1, r)

# 3. admin creates store + products
s, r = admin.req('POST', '/api/admin/stores', {'type': 'rest', 'name_ar': 'مطعم الاختبار', 'name_en': 'Test Grill', 'city': 'tri', 'owner_user_id': drv_id, 'delivery_fee': 5000, 'eta': '25–35'})
check('admin create store', s == 200 and r.get('id'), r)
store_id = r.get('id')
s, r = admin.req('POST', '/api/admin/products', {'business_id': store_id, 'name_ar': 'مشاوي مشكلة', 'name_en': 'Mixed grill', 'price': 38000})
check('admin create product', s == 201 and r.get('id'), r)
p1 = r.get('id')
s, r = admin.req('POST', '/api/admin/products', {'business_id': store_id, 'name_ar': 'عصير برتقال', 'name_en': 'Orange juice', 'price': 6000})
p2 = r.get('id')
s, r = cust.req('GET', '/api/catalog')
store = next((x for x in r.get('stores', []) if x['id'] == store_id), None)
check('catalog exposes real store + products', bool(store) and len(store['products']) == 2, r)
check('catalog config has server fees', r.get('config', {}).get('service_fee') == 1000)
# admin changes price and closes/reopens store → catalog follows
s, r = admin.req('PUT', '/api/admin/products/' + p2, {'price': 7000})
s, r = cust.req('GET', '/api/catalog')
store = next(x for x in r['stores'] if x['id'] == store_id)
check('price change reflected in catalog', next(p for p in store['products'] if p['id'] == p2)['price'] == 7000)
s, r = admin.req('PUT', '/api/admin/stores/' + store_id, {'is_open': 0})
s, r = cust.req('GET', '/api/catalog')
check('store close reflected in catalog', next(x for x in r['stores'] if x['id'] == store_id)['is_open'] == 0)
s, r = admin.req('PUT', '/api/admin/stores/' + store_id, {'is_open': 1})

# 4. customer address + order (server prices)
s, r = cust.req('POST', '/api/account/addresses', {'label': 'Home', 'kind': 'home', 'area': 'Andalus', 'street': 'Street 1', 'city': 'tri', 'is_default': 1})
check('customer add address', s == 201 and r.get('address', {}).get('id'), r)
addr_id = r['address']['id']
body = {'store_id': store_id, 'items': [{'product_id': p1, 'qty': 2}, {'product_id': p2, 'qty': 1}], 'payment_method': 'cash', 'address_id': addr_id, 'total': 1, 'subtotal': 1}
s, r = cust.req('POST', '/api/account/orders', body, {'idempotency-key': 'e2e-ord-1'})
check('order created 201', s == 201 and r.get('order', {}).get('id'), r)
oid = r['order']['id']
# 2*38000 + 1*7000 = 83000; delivery 5000; service 1000 → 89000 (client-sent total ignored)
check('server-priced totals', r['order']['subtotal'] == 83000 and r['order']['delivery_fee'] == 5000 and r['order']['service_fee'] == 1000 and r['order']['total'] == 89000, r['order'])
check('order status pending', r['order']['status'] == 'pending')
s, r2 = cust.req('POST', '/api/account/orders', body, {'idempotency-key': 'e2e-ord-1'})
check('idempotency returns same order', s == 200 and r2['order']['id'] == oid, r2)
s, r = cust.req('POST', '/api/account/orders', {'store_id': store_id, 'items': [{'product_id': p1, 'qty': 1}], 'payment_method': 'cash', 'address_id': addr_id})
check('second order created', s == 201, r)
oid2 = r['order']['id']
s, r = cust.req('POST', '/api/account/wallet/topup', {'amount': 5000, 'method': 'bank_transfer'})
check('topup stays pending', s == 201 and r['transaction']['status'] == 'pending', r)

# 5. isolation: other user cannot see or cancel the order
s, r = drv.req('GET', '/api/account/orders/' + oid)
check('other user cannot read order', s == 404, r)
s, r = drv.req('POST', '/api/account/orders/' + oid + '/cancel', {'reason': 'x'})
check('other user cannot cancel order', s == 404, r)
s, r = cust.req('POST', '/api/account/orders/' + oid + '/cancel', {'reason': 'x'})
check('owner can cancel while pending', s == 200 and r['order']['status'] == 'cancelled', r)
# customer creates third order for the delivery cycle
s, r = cust.req('POST', '/api/account/orders', {'store_id': store_id, 'items': [{'product_id': p1, 'qty': 1}], 'payment_method': 'cash', 'address_id': addr_id})
check('third order created', s == 201, r)
oid3 = r['order']['id']
# admin rejects order 2
s, r = admin.req('POST', '/api/admin/orders/' + oid2 + '/status', {'action': 'reject'})
check('reject needs reason', s == 400, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid2 + '/status', {'action': 'reject', 'reason': 'الصنف غير متوفر'})
check('admin rejects order', s == 200 and r.get('status') == 'cancelled', r)

# 6. admin sees real orders, changes status through the full cycle
s, r = admin.req('GET', '/api/admin/orders?limit=10')
check('admin orders list contains real orders', s == 200 and r.get('total') == 3, r.get('total'))
s, r = admin.req('GET', '/api/admin/orders?status=pending')
check('admin order filter by status', r.get('total') == 1 and r['orders'][0]['id'] == oid3, r)
s, r = admin.req('GET', '/api/admin/orders/' + oid3)
check('admin order detail', s == 200 and len(r.get('items', [])) == 1 and r['order']['total'] == 44000, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/status', {'action': 'deliver'})
check('cannot skip statuses', s == 400, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/assign', {'driver_id': drv_id})
check('cannot assign before confirm', s == 400, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/status', {'action': 'accept'})
check('accept', s == 200 and r.get('status') == 'confirmed', r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/status', {'action': 'prepare'})
check('prepare', s == 200 and r.get('status') == 'preparing', r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/assign', {'driver_id': drv2_id})
check('assign revoked driver rejected', s == 400, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/assign', {'driver_id': drv_id})
check('assign driver', s == 200 and r.get('driver', {}).get('id') == drv_id, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/status', {'action': 'out'})
check('out for delivery', s == 200 and r.get('status') == 'out_for_delivery', r)
s, r = cust.req('GET', '/api/account/orders/' + oid3)
check('customer sees driver + status live', r['order']['status'] == 'out_for_delivery' and r['order']['driver_name'] == 'E2E Driver', r)
s, r = cust.req('POST', '/api/account/orders/' + oid3 + '/cancel', {'reason': 'x'})
check('customer cannot cancel out_for_delivery', s in (400, 409), r)
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/status', {'action': 'deliver'})
check('deliver', s == 200 and r.get('status') == 'delivered', r)
s, r = cust.req('GET', '/api/account/orders/' + oid3)
o = r['order']
check('delivered order shows commission + courier share', o['status'] == 'delivered' and o['commission'] == 3800 and o['courier_share'] == 4000, o)
check('order timeline stored', len(r.get('events', [])) >= 5, r.get('events'))
s, r = admin.req('POST', '/api/admin/orders/' + oid3 + '/status', {'action': 'cancel'})
check('delivered order is locked', s == 400, r)

# 7. notifications
s, r = cust.req('GET', '/api/account/notifications?limit=30')
kinds = [n['type'] for n in r.get('notifications', [])]
check('customer notifications for lifecycle', all(k in kinds for k in ['order_created', 'order_confirmed', 'order_preparing', 'driver_assigned', 'order_out_for_delivery', 'order_delivered']), kinds)
nid = r['notifications'][0]['id']
s, r = cust.req('POST', '/api/account/notifications/' + nid + '/read', {})
check('mark notification read', s == 200, r)
s, r = drv.req('GET', '/api/account/notifications')
check('driver got assignment + completion notifications', any(n['type'] == 'new_delivery' for n in r.get('notifications', [])) and any(n['type'] == 'delivery_completed' for n in r.get('notifications', [])), r)
s, r = admin.req('GET', '/api/admin/notifications')
check('admin notifications log', s == 200 and len(r.get('notifications', [])) >= 6, len(r.get('notifications', [])))

# 8. review + support ticket
s, r = cust.req('POST', '/api/account/reviews', {'order_id': oid3, 'target_type': 'store', 'rating': 5, 'comment': 'ممتاز'})
check('review after delivery', s == 201 and r['review']['status'] == 'approved', r)
s, r = cust.req('POST', '/api/account/reviews', {'order_id': oid3, 'target_type': 'courier', 'rating': 4, 'comment': ''})
check('courier review', s == 201, r)
s, r = cust.req('POST', '/api/account/tickets', {'category': 'order_issue', 'subject': 'مشكلة اختبار', 'message': 'تفاصيل المشكلة للاختبار', 'order_id': oid3})
check('support ticket created', s == 201, r)
tid = r['ticket']['id']
s, r = admin.req('GET', '/api/support/tickets')
check('admin sees ticket', s == 200 and r.get('total') == 1, r)
s, r = admin.req('POST', '/api/support/tickets/' + tid + '/reply', {'message': 'تم الرد من الدعم'})
check('admin replies ticket', s == 200, r)
s, r = cust.req('GET', '/api/account/tickets/' + tid)
check('customer sees reply', len(r.get('messages', [])) == 2 and r['ticket']['status'] == 'answered', r)

# 9. wallet payment: refund flow
s, r = admin.req('PUT', '/api/admin/settings', {'payment_methods': ['cash', 'bank', 'wal'], 'commission_pct': 12})
check('admin settings update', s == 200 and r['settings']['commission_pct'] == 12, r)
s, r = cust.req('POST', '/api/account/orders', {'store_id': store_id, 'items': [{'product_id': p1, 'qty': 1}], 'payment_method': 'wal', 'address_id': addr_id})
check('wallet order rejected with zero balance', s == 400 and r.get('error') == 'insufficient_balance', r)
# pay a bank order, admin verifies payment, then refunds to wallet
s, r = cust.req('POST', '/api/account/orders', {'store_id': store_id, 'items': [{'product_id': p2, 'qty': 1}], 'payment_method': 'bank', 'address_id': addr_id})
oid4 = r['order']['id']
check('bank order pending review', r['order']['payment_status'] == 'pending_review', r['order'])
s, r = admin.req('POST', '/api/admin/orders/' + oid4 + '/verify-payment', {})
check('admin verifies payment', s == 200, r)
s, r = admin.req('POST', '/api/admin/orders/' + oid4 + '/refund', {})
check('admin refunds to wallet', s == 200, r)
s, r = cust.req('GET', '/api/account/wallet')
check('wallet credited with completed refund only', r.get('balance') == 13000, r)
s, r = cust.req('POST', '/api/account/orders', {'store_id': store_id, 'items': [{'product_id': p2, 'qty': 1}], 'payment_method': 'wal', 'address_id': addr_id})
check('wallet order paid from balance', s == 201 and r['order']['payment_status'] == 'paid', r)

# 10. audit trail + product management
s, r = admin.req('GET', '/api/audit?limit=100')
acts = [e['action'] for e in r.get('entries', [])]
check('admin actions audited', all(a in acts for a in ['order_accept', 'order_deliver', 'order_driver_assigned', 'product_created', 'order_refunded', 'settings_updated']), sorted(set(acts)))
s, r = admin.req('DELETE', '/api/admin/products/' + p2)
s, r = cust.req('GET', '/api/catalog')
store = next(x for x in r['stores'] if x['id'] == store_id)
check('disabled product leaves catalog', all(p['id'] != p2 for p in store['products']))
s, r = cust.req('POST', '/api/account/orders', {'store_id': store_id, 'items': [{'product_id': p2, 'qty': 1}], 'payment_method': 'cash', 'address_id': addr_id})
check('ordering disabled product rejected', s == 400 and r.get('error') == 'product_unavailable', r)

print('\nRESULT', ok, 'passed,', fail, 'failed')
sys.exit(1 if fail else 0)
