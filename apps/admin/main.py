import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from PySide6.QtWidgets import (
    QApplication, QVBoxLayout, QHBoxLayout, QPushButton, QLabel, QLineEdit,
)
from PySide6.QtCore import Qt

from heetlak_desktop_core.ui.desk import (
    DeskWindow, make_table, fill_table, extract_list, error_text,
)
from apps.admin.service import AdminService


class MainWindow(DeskWindow):
    def __init__(self, api=None, creds=None):
        self.svc = None
        self.users = []
        self.stores = []
        self.orders = []
        super().__init__('HEETLAK Admin Desk', 'admin', api=api, creds=creds)
        self.svc = AdminService(self.api)

    def build_tabs(self):
        return [
            ('المستخدمون', self._build_users),
            ('الأنشطة', self._build_stores),
            ('الطلبات', self._build_orders),
            ('الصلاحيات', self._build_permissions),
            ('المؤشرات', self._build_metrics),
        ]

    def _build_users(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث المستخدمين')
        b.clicked.connect(self.refresh_users)
        self.search = QLineEdit()
        self.search.setPlaceholderText('بحث بالاسم أو الهاتف')
        row.addWidget(b); row.addWidget(self.search); row.addStretch()
        lay.addLayout(row)
        self.users_table = make_table()
        lay.addWidget(self.users_table)

    def refresh_users(self):
        try:
            self.users = extract_list(self.svc.list_users(), 'users', 'items')
            q = self.search.text().strip().lower() if hasattr(self, 'search') else ''
            rows = [u for u in self.users if not q or q in str(u.get('name', '')).lower() or q in str(u.get('phone', '')).lower()]
            fill_table(self.users_table, rows, [
                ('الاسم', 'name'), ('الهاتف', 'phone'), ('الحالة', 'status'), ('المعرّف', 'id'),
            ])
            self.notify(f'تم تحميل {len(rows)} مستخدم')
        except Exception as e:
            self.warn(error_text(e))

    def _build_stores(self, page):
        lay = QVBoxLayout(page)
        b = QPushButton('تحديث الأنشطة')
        b.clicked.connect(self.refresh_stores)
        lay.addWidget(b)
        self.stores_table = make_table()
        lay.addWidget(self.stores_table)

    def refresh_stores(self):
        try:
            self.stores = extract_list(self.svc.list_stores(), 'stores', 'businesses')
            fill_table(self.stores_table, self.stores, [
                ('النشاط', lambda x: x.get('name_ar') or x.get('name_en') or ''),
                ('النوع', 'type'), ('المدينة', 'city'), ('مفتوح', 'is_open'), ('الحالة', 'status'),
            ])
            self.notify(f'تم تحميل {len(self.stores)} نشاط')
        except Exception as e:
            self.warn(error_text(e))

    def _build_orders(self, page):
        lay = QVBoxLayout(page)
        b = QPushButton('تحديث الطلبات')
        b.clicked.connect(self.refresh_orders)
        lay.addWidget(b)
        self.orders_table = make_table()
        lay.addWidget(self.orders_table)

    def refresh_orders(self):
        try:
            self.orders = extract_list(self.svc.list_orders(), 'orders')
            fill_table(self.orders_table, self.orders, [
                ('الطلب', 'id'), ('المتجر', 'store_name'), ('العميل', 'customer_name'),
                ('الحالة', 'status'), ('الإجمالي', 'total'),
            ])
            self.notify(f'تم تحميل {len(self.orders)} طلب')
        except Exception as e:
            self.warn(error_text(e))

    def _build_permissions(self, page):
        lay = QVBoxLayout(page)
        b = QPushButton('تحديث الأدوار والصلاحيات')
        b.clicked.connect(self.refresh_permissions)
        lay.addWidget(b)
        self.roles_table = make_table()
        lay.addWidget(self.roles_table)
        self.perms_table = make_table()
        lay.addWidget(self.perms_table)

    def refresh_permissions(self):
        try:
            roles = extract_list(self.svc.list_roles(), 'roles')
            perms = extract_list(self.svc.list_permissions(), 'permissions')
            fill_table(self.roles_table, roles, [('الدور', 'code'), ('الاسم', 'name_ar'), ('الإنجليزي', 'name_en')])
            fill_table(self.perms_table, perms, [('الصلاحية', 'code'), ('الوصف', 'description')])
            self.notify(f'{len(roles)} دور · {len(perms)} صلاحية')
        except Exception as e:
            self.warn(error_text(e))

    def _build_metrics(self, page):
        lay = QVBoxLayout(page)
        b = QPushButton('تحديث المؤشرات')
        b.clicked.connect(self.refresh_metrics)
        lay.addWidget(b)
        self.metrics = QLabel('—')
        lay.addWidget(self.metrics)

    def refresh_metrics(self):
        try:
            users = extract_list(self.svc.list_users(), 'users', 'items')
            stores = extract_list(self.svc.list_stores(), 'stores', 'businesses')
            orders = extract_list(self.svc.list_orders(), 'orders')
            drivers = extract_list(self.svc.list_drivers(), 'drivers')
            self.metrics.setText(
                f"المستخدمون: {len(users)} · الأنشطة: {len(stores)} · الطلبات: {len(orders)} · المندوبون: {len(drivers)}"
            )
            self.notify('تم تحديث المؤشرات')
        except Exception as e:
            self.warn(error_text(e))

    def after_login(self):
        if not getattr(self, 'svc', None):
            return
        super().after_login()
        self.refresh_users()


def main():
    app = QApplication(sys.argv)
    app.setLayoutDirection(Qt.RightToLeft)
    w = MainWindow()
    w.show()
    sys.exit(app.exec())


if __name__ == '__main__':
    main()
