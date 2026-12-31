class PharmacyService:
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

    # Pharmacy prescription flow reuses the existing Smart Shopper pharmacy endpoints.
    def list_smart_orders(self, status=''):
        return self.api.request('GET', '/api/merchant/smart-orders', params={'status': status} if status else {})
    def smart_detail(self, oid): return self.api.request('GET', f'/api/merchant/smart-orders/{oid}')
    def smart_accept(self, oid, prep_time_min=15):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/accept', json={'prep_time_min': prep_time_min})
    def smart_reject(self, oid, reason=''):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/reject', json={'reason': reason})
    def message(self, oid, body):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/message', json={'body': body})
    def review_item(self, oid, item_id, status, actual_qty=None, actual_price=None):
        payload = {'item_id': item_id, 'status': status}
        if actual_qty is not None: payload['actual_qty'] = actual_qty
        if actual_price is not None: payload['actual_price'] = actual_price
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/review-item', json=payload)
    def quote(self, oid, delivery_fee=0, service_fee=0, discount=0):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/quote', json={'delivery_fee': delivery_fee, 'service_fee': service_fee, 'discount': discount})
