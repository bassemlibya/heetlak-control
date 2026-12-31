import sys, os, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from apps.supermarket.service import SupermarketService
from apps.restaurant.service import RestaurantService
from apps.pharmacy.service import PharmacyService
from apps.admin.service import AdminService

class FakeApi:
    def __init__(self):
        self.calls = []
    def request(self, method, path, **kwargs):
        self.calls.append((method, path, kwargs))
        return {'ok': True}

class TestSupermarket(unittest.TestCase):
    def test_flow(self):
        api = FakeApi(); s = SupermarketService(api)
        s.list_orders('ACCEPTED'); s.accept('o1'); s.picking_start('o1')
        s.basket_returned('o1'); s.review_item('o1', 'i1', 'found', 1, 100)
        s.quote('o1', 100, 0, 0); s.estimate('o1', 500); s.reject('o1')
        self.assertEqual(api.calls[0][1], '/api/merchant/smart-orders')
        self.assertEqual(api.calls[1][2]['json'], {'prep_time_min': 15})
        self.assertEqual(api.calls[5][1], '/api/merchant/smart-orders/o1/quote')

class TestRestaurant(unittest.TestCase):
    def test_flow(self):
        api = FakeApi(); s = RestaurantService(api)
        s.list_orders(); s.accept('o1'); s.prepare('o1'); s.out('o1')
        s.list_sessions(); s.revoke_session('s1')
        self.assertEqual(api.calls[1][1], '/api/merchant/orders/o1/accept')
        self.assertEqual(api.calls[-1][1], '/api/auth/sessions/s1/revoke')

class TestPharmacy(unittest.TestCase):
    def test_flow(self):
        api = FakeApi(); s = PharmacyService(api)
        s.list_orders(); s.accept('o1'); s.update_product('p1', price=100)
        self.assertEqual(api.calls[-1][0], 'PATCH')

class TestAdmin(unittest.TestCase):
    def test_flow(self):
        api = FakeApi(); s = AdminService(api)
        s.list_users(); s.list_roles(); s.list_permissions(); s.list_orders()
        self.assertEqual(api.calls[2][1], '/api/permissions')

if __name__ == '__main__':
    unittest.main()