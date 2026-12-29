import json, urllib.request, http.cookiejar, sqlite3
BASE = 'http://localhost:8798'; ORIGIN = 'https://heetlak.haoma.ly'
DBF = '/tmp/wacct/v3/d1/miniflare-D1DatabaseObject/9ba2b04bf514d9facfd57ed57d849e77241a7adc99d1c1545d06688b43d84248.sqlite'
def client():
    cj = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    def call(method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(BASE + path, data=data, method=method)
        req.add_header('content-type', 'application/json'); req.add_header('Origin', ORIGIN); req.add_header('Sec-Fetch-Site', 'cross-site')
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
    print(label, code, json.dumps(j, ensure_ascii=False)[:360]); return code, j
A = client(); A2 = client(); C = client(); D = client()
show('login A', A('POST', '/api/auth/login', {'phone': '0910000099', 'password': 'NewPass123!'}), ['ok'])
show('login A2', A2('POST', '/api/auth/login', {'phone': '0910000099', 'password': 'NewPass123!'}), ['ok'])
OID = 'HLMY7Y27QMWV'
con = sqlite3.connect(DBF, timeout=10)
con.execute("INSERT OR IGNORE INTO customer_wallet_transactions (id,user_id,ref,kind,direction,amount,status,method,description,created_at,updated_at) SELECT 'wtsim1', id, 'TOP-SIM-1', 'topup', 'credit', 100000, 'completed', 'bank_transfer', 'Confirmed top-up', 1, 1 FROM users WHERE phone='0910000099'")
con.commit(); con.close()
show('wallet A credited', A('GET', '/api/account/wallet'), ['balance', 'totalTransactions'])
order_wal = {'store_id': 'green', 'store_name': 'Green Market', 'store_type': 'groc', 'items': [{'name_ar': 'حليب', 'name_en': 'Milk', 'qty': 3, 'unit_price': 3500}], 'payment_method': 'wal', 'address_id': None, 'address_text': 'Hay alandalus, Street 1', 'city': 'tri', 'delivery_fee': 4000, 'service_fee': 1000, 'total': 15500}
c, j = show('order pay wallet', A('POST', '/api/account/orders', order_wal), ['order', 'items'])
wid = (j.get('order') or {}).get('id')
show('wallet after pay', A('GET', '/api/account/wallet'), ['balance', 'totalTransactions'])
show('cancel delivered order (no)', A('POST', '/api/account/orders/' + OID + '/cancel', {'reason': 'x'}))
show('cancel paid order', A('POST', '/api/account/orders/' + str(wid) + '/cancel', {'reason': 'Changed mind'}), ['order'])
show('wallet after cancel (pending refund, balance unchanged)', A('GET', '/api/account/wallet'), ['balance', 'refunds'])
show('orders filter cancelled', A('GET', '/api/account/orders?status=cancelled'), ['total', 'orders'])
show('orders search Green', A('GET', '/api/account/orders?q=Green'), ['total'])
show('orders date filter none', A('GET', '/api/account/orders?from=1&to=2'), ['total'])
show('orders pagination', A('GET', '/api/account/orders?limit=1&page=2'), ['total', 'page', 'limit', 'orders'])
show('A sessions before', A('GET', '/api/account/sessions'), ['sessions'])
show('A revoke others', A('POST', '/api/account/sessions/revoke-others'))
show('A2 profile after revoke (401)', A2('GET', '/api/account/profile'))
show('A profile still ok', A('GET', '/api/account/profile'), ['user'])
show('reg C2', C('POST', '/api/auth/register', {'phone': '0910000004', 'password': 'TestPass123!', 'name': 'User D'}))
show('C2 wrong pw delete', C('POST', '/api/account/delete', {'password': 'bad', 'confirm': 'DELETE'}))
show('C2 no confirm', C('POST', '/api/account/delete', {'password': 'TestPass123!'}))
show('C2 delete ok', C('POST', '/api/account/delete', {'password': 'TestPass123!', 'confirm': 'DELETE'}))
show('C2 profile after delete (401)', C('GET', '/api/account/profile'))
show('C2 login old phone after delete', D('POST', '/api/auth/login', {'phone': '0910000004', 'password': 'TestPass123!'}))
con = sqlite3.connect(DBF, timeout=10)
print('DB deleted user:', con.execute("select phone,name,email,status from users where name='Deleted user'").fetchall())
print('DB A orders:', con.execute("select id,status,payment_status from customer_orders where user_id=(select id from users where phone='0910000099')").fetchall())
print('DB A wallet:', con.execute("select kind,direction,amount,status,order_id from customer_wallet_transactions where user_id=(select id from users where phone='0910000099') order by created_at").fetchall())
print('DB tickets status:', con.execute("select ref,status from support_tickets").fetchall())
print('DB audit actions:', con.execute("select action,count(*) from identity_audit where scope='customer_account' group by action order by action").fetchall())
con.close()
