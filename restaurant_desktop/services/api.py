import requests

class ApiClient:
    def __init__(self, base_url):
        self.base_url = base_url.rstrip('/')
        self.session = requests.Session()
        self.token = None

    def set_token(self, token):
        self.token = token
        if token:
            self.session.cookies.set('hi_sid', token, domain='heetlak.haoma.ly')

    def request(self, method, path, **kwargs):
        url = self.base_url + path
        r = self.session.request(method, url, timeout=20, **kwargs)
        return r

    def login(self, identifier, password):
        return self.request('POST', '/api/auth/login', json={'identifier': identifier, 'password': password})

    def logout(self):
        return self.request('POST', '/api/auth/logout')

    def sessions(self):
        return self.request('GET', '/api/auth/sessions')

    def revoke_session(self, session_id):
        return self.request('POST', f'/api/auth/sessions/{session_id}/revoke')

    def merchant_me(self):
        return self.request('GET', '/api/merchant/me')

    def merchant_orders(self, status=''):
        params = {'status': status} if status else {}
        return self.request('GET', '/api/merchant/orders', params=params)

    def merchant_products(self):
        return self.request('GET', '/api/merchant/products')