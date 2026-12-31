class SupermarketService:
    def __init__(self, api):
        self.api = api

    def list_orders(self, status=''):
        return self.api.request('GET', '/api/merchant/smart-orders', params={'status': status} if status else {})

    def detail(self, oid):
        return self.api.request('GET', f'/api/merchant/smart-orders/{oid}')

    def accept(self, oid, prep_time_min=15):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/accept', json={'prep_time_min': prep_time_min})

    def reject(self, oid, reason=''):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/reject', json={'reason': reason})

    def picking_start(self, oid):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/picking-start', json={})

    def basket_returned(self, oid):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/basket-returned', json={})

    def print_list(self, oid, fmt='80mm'):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/print', json={'format': fmt})

    def ready(self, oid):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/ready', json={})

    def confirm_handover(self, oid):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/confirm-handover', json={})

    def review_item(self, oid, item_id, status, actual_qty=None, actual_price=None):
        body = {'item_id': item_id, 'status': status}
        if actual_qty is not None: body['actual_qty'] = actual_qty
        if actual_price is not None: body['actual_price'] = actual_price
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/review-item', json=body)

    def quote(self, oid, delivery_fee=0, service_fee=0, discount=0, final_total=None):
        body = {'delivery_fee': delivery_fee, 'service_fee': service_fee, 'discount': discount}
        if final_total is not None: body['final_total'] = final_total
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/quote', json=body)

    def estimate(self, oid, total, note=''):
        return self.api.request('POST', f'/api/merchant/smart-orders/{oid}/estimate', json={'total': total, 'note': note})

    def list_products(self):
        return self.api.request('GET', '/api/merchant/products')

    def update_product(self, pid, **fields):
        return self.api.request('PATCH', f'/api/merchant/products/{pid}', json=fields)
