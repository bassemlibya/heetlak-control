import requests


class ApiError(Exception):
    def __init__(self, code, status=None, detail=None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.detail = detail


class ApiClient:
    """Thin shared client for the existing HEETLAK API (cookie session + Bearer)."""

    def __init__(self, base_url, timeout=20):
        self.base_url = base_url.rstrip('/')
        self.timeout = timeout
        self.session = requests.Session()
        self.token = None

    def set_token(self, token):
        self.token = token
        if token:
            self.session.cookies.set('hi_sid', token)

    def clear_token(self):
        self.token = None
        self.session.cookies.clear()

    def request(self, method, path, **kwargs):
        headers = kwargs.pop('headers', {})
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        kwargs.setdefault('timeout', self.timeout)
        try:
            r = self.session.request(method, self.base_url + path, headers=headers, **kwargs)
        except requests.RequestException as e:
            raise ApiError('network', None, str(e))
        try:
            data = r.json()
        except Exception:
            data = None
        if not r.ok:
            code = (data or {}).get('error') or ('http_' + str(r.status))
            raise ApiError(code, r.status, (data or {}).get('detail'))
        return data if data is not None else {}

    def login(self, identifier, password):
        r = self.request('POST', '/api/auth/login', json={'identifier': identifier, 'password': password})
        token = r.get('token') or r.get('session_token') or self.session.cookies.get('hi_sid')
        if token:
            self.set_token(token)
        return r

    def logout(self):
        return self.request('POST', '/api/auth/logout')

    def sessions(self):
        return self.request('GET', '/api/auth/sessions')

    def revoke_session(self, sid):
        return self.request('POST', f'/api/auth/sessions/{sid}/revoke')

    def merchant_me(self):
        return self.request('GET', '/api/merchant/me')

    def merchant_orders(self, status=''):
        params = {'status': status} if status else {}
        return self.request('GET', '/api/merchant/orders', params=params)

    def merchant_products(self):
        return self.request('GET', '/api/merchant/products')

    def merchant_smart_orders(self):
        return self.request('GET', '/api/merchant/smart-orders')

    def merchant_store(self):
        return self.request('GET', '/api/merchant/store')

    def merchant_analytics(self, business_id=None):
        params = {'business_id': business_id} if business_id else {}
        return self.request('GET', '/api/merchant/analytics', params=params)

    def admin_orders(self):
        return self.request('GET', '/api/admin/orders')

    def admin_users(self):
        return self.request('GET', '/api/users')

    def admin_roles(self):
        return self.request('GET', '/api/roles')

    def admin_permissions(self):
        return self.request('GET', '/api/permissions')

    def admin_stores(self):
        return self.request('GET', '/api/admin/stores')

    def admin_drivers(self):
        return self.request('GET', '/api/admin/drivers')

    def admin_audit(self):
        return self.request('GET', '/api/audit')
