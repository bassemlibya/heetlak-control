import json, urllib.request, http.cookiejar, sqlite3, glob, os
BASE = 'http://localhost:8798'
ORIGIN = 'https://heetlak.haoma.ly'
DBF = '/tmp/wacct/v3/d1/miniflare-D1DatabaseObject/9ba2b04bf514d9facfd57ed57d849e77241a7adc99d1c1545d06688b43d84248.sqlite'

def client():
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    def call(method, path, body=None, origin=ORIGIN):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(BASE + path, data=data, method=method)
        req.add_header('content-type', 'application/json')
        if origin:
            req.add_header('Origin', origin); req.add_header('Sec-Fetch-Site', 'cross-site')
        try:
            r = op.open(req, timeout=20); raw = r.read().decode()
            try: j = json.loads(raw)
            except Exception: j = raw
            return r.status, j
        except urllib.error.HTTPError as e:
            raw = e.read().decode()
            try: j = json.loads(raw)
            except Exception: j = raw
            return e.code, j
    return call

def show(label, res, keys=None):
    code, j = res
    if keys and isinstance(j, dict): j = {k: j.get(k) for k in keys}
    print(label, code, json.dumps(j, ensure_ascii=False)[:360])
    return code, j

A = client(); B = client(); A2 = client(); C = client()
show('login A', A('POST', '/api/auth/login', {'phone': '0910000099', 'password': 'NewPass123!'}), ['ok'])
show('login B', B('POST', '/api/auth/login', {'phone': '0910000002', 'password': 'TestPass123!'}), ['ok'])
show('login A2', A2('POST', '/api/auth/login', {'phone': '0910000099', 'password': 'NewPass123!'}), ['ok'])
show('reg C', C('POST', '/api/auth/register', {'phone': '0910000003', 'password': 'TestPass123!', 'name': 'User C'}))
OID = 'HLMY7Y27QMWV'; TID = 'tkmy7y287we139v'
show('B cancel A order', B('POST', '/api/account/orders/' + OID + '/cancel', {'reason': 'x'}))
# mark delivered directly in the local D1 (simulating merchant/driver completion)
con = sqlite3.connect(DBF, timeout=10)
con.execute("UPDATE customer_orders SET status='delivered', driver_name='Ali', driver_phone='0911111111', updated_at=created_at+1000 WHERE id=?", (OID,))
con.commit(); con.close()
show('A order detail after delivered', A('GET', '/api/account/orders/' + OID), ['order', 'items', 'events'])
show('stats A after delivered', A('GET', '/api/account/stats'))
c, j = show('review store', A('POST', '/api/account/reviews', {'order_id': OID, 'target_type': 'store', 'rating': 5, 'comment': 'Great food'}), ['review'])
rid_store = (j.get('review') or {}).get('id')
show('review duplicate', A('POST', '/api/account/reviews', {'order_id': OID, 'target_type': 'store', 'rating': 4}))
c, j = show('review courier low', A('POST', '/api/account/reviews', {'order_id': OID, 'target_type': 'courier', 'rating': 2, 'comment': 'Late'}), ['review'])
rid_cour = (j.get('review') or {}).get('id')
show('review B on A order', B('POST', '/api/account/reviews', {'order_id': OID, 'target_type': 'store', 'rating': 5}))
show('reviews list A', A('GET', '/api/account/reviews'), ['total', 'reviews'])
show('review edit courier', A('PATCH', '/api/account/reviews/' + str(rid_cour), {'rating': 3, 'comment': 'Okay'}), ['review'])
# wallet: simulate a completed top-up confirmation in the ledger (provider/admin side)
con = sqlite3.connect(DBF, timeout=10)
con.execute("INSERT INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,description,created_at,updated_at) SELECT 'wtsim1', user_id, 'TOP-SIM-1', 'topup', 'credit', 100000, 'completed', 'bank_transfer', 'Confirmed top-up', 1, 1 FROM users WHERE phone='0910000099'")
con.commit(); con.close()
show('wallet A credited', A('GET', '/api/account/wallet'), ['balance', 'totalTransactions'])
order_wal = {'store_id': 'green', 'store_name': 'Green Market', 'store_type': 'groc', 'items': [{'name_ar': 'حليب', 'name_en': 'Milk', 'qty': 3, 'unit_price': 3500}], 'payment_method': 'wal', 'address_id': None, 'address_text': 'Hay alandalus, Street 1', 'city': 'tri', 'delivery_fee': 4000, 'service_fee': 1000, 'total': 15500}
c, j = show('order pay wallet', A('POST', '/api/account/orders', order_wal), ['order'])
wid = (j.get('order') or {}).get('id')
show('wallet after pay', A('GET', '/api/account/wallet'), ['balance', 'totalTransactions'])
show('cancel delivered order (no)', A('POST', '/api/account/orders/' + OID + '/cancel', {'reason': 'x'}))
c, j = show('cancel paid order', A('POST', '/api/account/orders/' + str(wid) + '/cancel', {'reason': 'Changed mind'}), ['order'])
show('wallet after cancel (pending refund, balance unchanged)', A('GET', '/api/account/wallet'), ['balance', 'refunds'])
show('orders filter cancelled', A('GET', '/api/account/orders?status=cancelled'), ['total'])
show('orders search', A('GET', '/api/account/orders?q=Green'), ['total'])
show('orders date filter none', A('GET', '/api/account/orders?from=1&to=2'), ['total'])
# sessions
show('A2 profile before revoke', A2('GET', '/api/account/profile'), ['user'])
show('A sessions', A('GET', '/api/account/sessions'))
show('A revoke others', A('POST', '/api/account/sessions/revoke-others'))
show('A2 profile after revoke (401)', A2('GET', '/api/account/profile'))
show('A profile still ok', A('GET', '/api/account/profile'), ['user'])
# delete account C
show('C wrong pw delete', C('POST', '/api/account/delete', {'password': 'bad', 'confirm': 'DELETE'}))
show('C no confirm', C('POST', '/api/account/delete', {'password': 'TestPass123!'}))
show('C delete ok', C('POST', '/api/account/delete', {'password': 'TestPass123!', 'confirm': 'DELETE'}))
show('C profile after delete (401)', C('GET', '/api/account/profile'))
D = client()
show('C login old phone after delete', D('POST', '/api/auth/login', {'phone': '0910000003', 'password': 'TestPass123!'}))
con = sqlite3.connect(DBF, timeout=10)
print('DB C row:', con.execute("select phone,name,email,status from users where name in ('Deleted user','User C')").fetchall())
print('DB A orders:', con.execute("select id,status,payment_status from customer_orders where user_id=(select id from users where phone='0910000099')").fetchall())
print('DB wallet:', con.execute("select kind,direction,amount,status,order_id from customer_wallet_transactions where user_id=(select id from users where phone='0910000099') order by created_at").fetchall())
con.close()
