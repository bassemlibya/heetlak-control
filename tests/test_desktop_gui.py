import os
import sys
import unittest

os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


class FakeCreds:
    def __init__(self):
        self.token = None

    def save(self, token):
        self.token = token
        return True

    def load(self):
        return self.token

    def clear(self):
        self.token = None


class FakeApi:
    def __init__(self):
        self.calls = []

    def login(self, identifier, password):
        self.calls.append(('POST', '/api/auth/login', {'identifier': identifier}))
        return {'ok': True}

    def logout(self):
        self.calls.append(('POST', '/api/auth/logout', {}))

    def merchant_me(self):
        return {'businesses': [{'business_id': 'b1', 'name_ar': 'تجربة', 'type': 'groc'}], 'user': {'name': 'Owner'}}

    def sessions(self):
        return {'sessions': [{'id': 's1', 'user_agent': 'Android', 'active_role': 'RESTAURANT_OWNER'}]}

    def revoke_session(self, sid):
        self.calls.append(('POST', f'/api/auth/sessions/{sid}/revoke', {}))

    def request(self, method, path, **kwargs):
        self.calls.append((method, path, kwargs))
        if path == '/api/merchant/smart-orders':
            return {'orders': [{'id': 'S1', 'customer_name': 'Ali', 'status': 'ACCEPTED', 'total': 1000, 'flow': 'pharmacy'}]}
        if path == '/api/merchant/smart-orders/S1':
            return {'order': {'id': 'S1', 'customer_name': 'Ali', 'status': 'ACCEPTED'},
                    'items': [{'id': 'I1', 'name': 'Milk', 'qty': 2, 'status': 'found'}],
                    'messages': [{'sender_type': 'merchant', 'body': 'available'}]}
        if path == '/api/merchant/orders':
            return {'orders': [{'id': 'O1', 'customer_name': 'Sara', 'status': 'pending', 'total': 5000}]}
        if path == '/api/merchant/analytics':
            return {'delivered_orders': 2, 'gross': 8000, 'commission': 400}
        if path == '/api/merchant/products':
            return {'products': [{'id': 'P1', 'name_ar': 'صنف', 'price': 100, 'available': 1}]}
        if path == '/api/auth/sessions':
            return {'sessions': [{'id': 's1', 'user_agent': 'Win', 'active_role': 'RESTAURANT_OWNER'}]}
        if path == '/api/users':
            return {'users': [{'id': 'u1', 'name': 'Ali', 'phone': '0910000001', 'status': 'active'}]}
        if path == '/api/roles':
            return {'roles': [{'code': 'CUSTOMER', 'name_ar': 'عميل', 'name_en': 'Customer'}]}
        if path == '/api/permissions':
            return {'permissions': [{'code': 'order.read', 'description': 'read orders'}]}
        if path == '/api/admin/stores':
            return {'stores': [{'id': 'b1', 'name_ar': 'متجر', 'type': 'groc', 'city': 'tri', 'is_open': 1}]}
        if path == '/api/admin/drivers':
            return {'drivers': [{'id': 'd1'}]}
        if path == '/api/admin/orders':
            return {'orders': [{'id': 'O1', 'store_name': 'Mart', 'status': 'pending', 'total': 5000}]}
        return {'ok': True}


class TestDesktopGUI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from PySide6.QtWidgets import QApplication
        cls.app = QApplication.instance() or QApplication([])

    def test_supermarket_window(self):
        from apps.supermarket.main import MainWindow
        api, creds = FakeApi(), FakeCreds()
        w = MainWindow(api=api, creds=creds)
        w.show()
        self.app.processEvents()
        self.assertEqual([w.tabs.tabText(i) for i in range(w.tabs.count())],
                         ['الطلبات', 'التجهيز والتسعير', 'الطباعة والتسليم', 'الحساب'])
        w.refresh_orders()
        self.assertEqual(w.orders_table.rowCount(), 1)
        w.orders_table.setCurrentCell(0, 0)
        w.open_selected()
        self.assertEqual(w.pick_box.toPlainText(), '')
        w.preview_pick()
        self.assertIn('HEETLAK - PICKING LIST', w.pick_box.toPlainText())
        w.items_table.setCurrentCell(0, 0)
        w.save_item()
        w.send_estimate()
        w.send_quote()
        w.accept_selected()
        w.reject_selected()
        paths = [c[1] for c in api.calls]
        self.assertIn('/api/merchant/smart-orders/S1/review-item', paths)
        self.assertIn('/api/merchant/smart-orders/S1/estimate', paths)
        self.assertIn('/api/merchant/smart-orders/S1/quote', paths)

    def test_restaurant_window(self):
        from apps.restaurant.main import MainWindow
        api = FakeApi()
        w = MainWindow(api=api, creds=FakeCreds())
        w.show()
        self.app.processEvents()
        self.assertEqual(w.tabs.count(), 4)
        w.refresh_home()
        self.assertIn('المبيعات', w.stats.toPlainText())
        w.refresh_orders()
        w.orders_table.setCurrentCell(0, 0)
        w.order_action('accept')
        w.refresh_menu()
        self.assertEqual(w.menu_table.rowCount(), 1)
        w.menu_table.setCurrentCell(0, 0)
        w.save_product()
        w.refresh_account()
        self.assertEqual(w.sessions_table.rowCount(), 1)
        w.sessions_table.setCurrentCell(0, 0)
        w.revoke_selected()
        paths = [c[1] for c in api.calls]
        self.assertIn('/api/merchant/orders/O1/accept', paths)
        self.assertIn('/api/merchant/products/P1', paths)
        self.assertIn('/api/auth/sessions/s1/revoke', paths)

    def test_pharmacy_window(self):
        from apps.pharmacy.main import MainWindow
        api = FakeApi()
        w = MainWindow(api=api, creds=FakeCreds())
        w.show()
        self.app.processEvents()
        self.assertEqual(w.tabs.count(), 4)
        w.refresh_orders()
        w.orders_table.setCurrentCell(0, 0)
        w.open_selected()
        self.assertIn('available', w.chat_box.toPlainText())
        w.msg_input.setText('متوفر')
        w.send_message()
        w.items_table.setCurrentCell(0, 0)
        w.save_item()
        w.refresh_products()
        w.products_table.setCurrentCell(0, 0)
        w.save_product()
        paths = [c[1] for c in api.calls]
        self.assertIn('/api/merchant/smart-orders/S1/message', paths)
        self.assertIn('/api/merchant/smart-orders/S1/review-item', paths)

    def test_admin_window(self):
        from apps.admin.main import MainWindow
        api = FakeApi()
        w = MainWindow(api=api, creds=FakeCreds())
        w.show()
        self.app.processEvents()
        self.assertEqual(w.tabs.count(), 5)
        w.refresh_users(); self.assertEqual(w.users_table.rowCount(), 1)
        w.refresh_stores(); self.assertEqual(w.stores_table.rowCount(), 1)
        w.refresh_orders(); self.assertEqual(w.orders_table.rowCount(), 1)
        w.refresh_permissions()
        self.assertEqual(w.roles_table.rowCount(), 1)
        self.assertEqual(w.perms_table.rowCount(), 1)
        w.refresh_metrics()
        self.assertIn('المستخدمون', w.metrics.text())


if __name__ == '__main__':
    unittest.main()
