class RestaurantService:
    def __init__(self, api):
        self.api = api

    def list_orders(self, status=''):
        return self.api.request('GET', '/api/merchant/orders', params={'status': status} if status else {})

    def accept(self, oid): return self.api.request('POST', f'/api/merchant/orders/{oid}/accept', json={})
    def reject(self, oid): return self.api.request('POST', f'/api/merchant/orders/{oid}/reject', json={})
    def prepare(self, oid): return self.api.request('POST', f'/api/merchant/orders/{oid}/prepare', json={})
    def out(self, oid): return self.api.request('POST', f'/api/merchant/orders/{oid}/out', json={})

    def list_products(self): return self.api.request('GET', '/api/merchant/products')
    def update_product(self, pid, **fields): return self.api.request('PATCH', f'/api/merchant/products/{pid}', json=fields)

    def analytics(self, business_id=None):
        params = {'business_id': business_id} if business_id else {}
        return self.api.request('GET', '/api/merchant/analytics', params=params)

    def list_sessions(self): return self.api.request('GET', '/api/auth/sessions')
    def revoke_session(self, sid): return self.api.request('POST', f'/api/auth/sessions/{sid}/revoke', json={})
