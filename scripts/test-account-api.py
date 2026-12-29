import json, urllib.request, http.cookiejar, sys
BASE = 'http://localhost:8798'
ORIGIN = 'https://heetlak.haoma.ly'

def client():
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    def call(method, path, body=None, origin=ORIGIN):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(BASE + path, data=data, method=method)
        req.add_header('content-type', 'application/json')
        if origin:
            req.add_header('Origin', origin)
            req.add_header('Sec-Fetch-Site', 'cross-site')
        try:
            r = op.open(req, timeout=20)
            raw = r.read().decode()
            try: j = json.loads(raw)
            except Exception: j = raw
            return r.status, j, dict(r.headers)
        except urllib.error.HTTPError as e:
            raw = e.read().decode()
            try: j = json.loads(raw)
            except Exception: j = raw
            return e.code, j, dict(e.headers)
    return call, cj

A, cja = client()
B, cjb = client()
ADM, cjA = client()

def show(label, res, keys=None):
    code, j, h = res
    if keys and isinstance(j, dict):
        j = {k: j.get(k) for k in keys}
    print(label, code, json.dumps(j, ensure_ascii=False)[:400])
    return code, j

show('reg A', A('POST', '/api/auth/register', {'phone': '0910000001', 'password': 'TestPass123!', 'name': 'User A'}))
show('reg B', B('POST', '/api/auth/register', {'phone': '0910000002', 'password': 'TestPass123!', 'name': 'User B'}))
show('me A', A('GET', '/api/auth/me'), ['user', 'roles'])
show('profile A', A('GET', '/api/account/profile'))
show('patch profile', A('PATCH', '/api/account/profile', {'name': 'Ahmed A', 'email': 'a@example.com'}))
show('patch bad email', A('PATCH', '/api/account/profile', {'email': 'bad'}))
show('stats empty', A('GET', '/api/account/stats'))
c, j = show('addr add', A('POST', '/api/account/addresses', {'label': 'Home', 'kind': 'home', 'area': 'Hay alandalus', 'street': 'Street 1', 'details': 'Near mosque', 'city': 'tri', 'lat': 32.8872, 'lng': 13.1913, 'is_default': True}))
aid = (j.get('address') or {}).get('id')
show('addr list', A('GET', '/api/account/addresses'))
show('addr B list (empty)', B('GET', '/api/account/addresses'))
show('addr bad coords', A('POST', '/api/account/addresses', {'area': 'x y z', 'lat': 60, 'lng': 13}))
show('addr B patch A (404)', B('PATCH', '/api/account/addresses/' + str(aid), {'label': 'hack'}))
show('addr B delete A (404)', B('DELETE', '/api/account/addresses/' + str(aid)))
c, j = show('addr add 2', A('POST', '/api/account/addresses', {'label': 'Work', 'kind': 'work', 'area': 'Zawiyat', 'street': 'Main', 'details': 'Office 3', 'city': 'tri'}))
aid2 = (j.get('address') or {}).get('id')
show('addr set default', A('PATCH', '/api/account/addresses/' + str(aid2), {'is_default': True}), ['address'])
show('addr delete default', A('DELETE', '/api/account/addresses/' + str(aid2)))
order_body = {'store_id': 'palm', 'store_name': 'Palm Grill', 'store_type': 'rest', 'items': [{'name_ar': 'مشاوي', 'name_en': 'Mixed grill', 'qty': 2, 'unit_price': 38000}], 'payment_method': 'cash', 'address_id': aid, 'city': 'tri', 'delivery_fee': 5000, 'service_fee': 1000, 'total': 82000}
c, j = show('order create', A('POST', '/api/account/orders', order_body))
oid = (j.get('order') or {}).get('id')
show('order create bad total', A('POST', '/api/account/orders', dict(order_body, total=1)))
show('order B cannot read A', B('GET', '/api/account/orders/' + str(oid)))
show('orders list A', A('GET', '/api/account/orders?status=active&q=Palm'), ['total', 'orders'])
show('stats A', A('GET', '/api/account/stats'))
show('reorder A', A('POST', '/api/account/orders/' + str(oid) + '/reorder'))
show('review not delivered', A('POST', '/api/account/reviews', {'order_id': oid, 'target_type': 'store', 'rating': 5}))
show('wallet A', A('GET', '/api/account/wallet'))
show('topup request', A('POST', '/api/account/wallet/topup', {'amount': 50000, 'method': 'bank_transfer'}))
show('wallet after pending (balance 0)', A('GET', '/api/account/wallet'), ['balance', 'totalTransactions'])
show('pay with empty wallet', A('POST', '/api/account/orders', dict(order_body, payment_method='wal')))
show('payment methods', A('GET', '/api/account/payment-methods'))
show('pm add card rejected', A('POST', '/api/account/payment-methods', {'method': 'card'}))
show('pm add cash', A('POST', '/api/account/payment-methods', {'method': 'cash', 'label': 'Cash'}))
c, j = show('ticket create', A('POST', '/api/account/tickets', {'category': 'order_issue', 'order_id': oid, 'subject': 'Late order', 'message': 'My order is late please help'}))
tid = (j.get('ticket') or {}).get('id')
show('ticket B cannot read A', B('GET', '/api/account/tickets/' + str(tid)))
show('ticket list A', A('GET', '/api/account/tickets'), ['total', 'tickets'])
show('ticket B reply to A', B('POST', '/api/account/tickets/' + str(tid) + '/messages', {'message': 'hack'}))
show('ticket A message', A('POST', '/api/account/tickets/' + str(tid) + '/messages', {'message': 'Any update?'}), ['messages'])
show('setup admin', ADM('POST', '/api/setup', {'name': 'Owner', 'email': 'owner2@test.local', 'password': 'AdminPass123!', 'demo': False}))
show('admin login', ADM('POST', '/api/login', {'email': 'owner2@test.local', 'password': 'AdminPass123!'}))
show('admin tickets', ADM('GET', '/api/support/tickets'))
show('admin reply', ADM('POST', '/api/support/tickets/' + str(tid) + '/reply', {'message': 'We are checking with the store.'}))
show('ticket A after reply', A('GET', '/api/account/tickets/' + str(tid)), ['ticket', 'messages'])
show('sessions A', A('GET', '/api/account/sessions'))
show('change pw wrong', A('POST', '/api/account/change-password', {'current_password': 'nope', 'new_password': 'NewPass123!'}))
show('change pw ok', A('POST', '/api/account/change-password', {'current_password': 'TestPass123!', 'new_password': 'NewPass123!'}))
c, j = show('phone request', A('POST', '/api/account/phone/request', {'new_phone': '0910000099'}))
code = j.get('code')
show('phone confirm bad', A('POST', '/api/account/phone/confirm', {'new_phone': '0910000099', 'code': '000000'}))
if code:
    show('phone confirm ok', A('POST', '/api/account/phone/confirm', {'new_phone': '0910000099', 'code': code}), ['user'])
print('IDS', json.dumps({'aid': aid, 'oid': oid, 'tid': tid}))
