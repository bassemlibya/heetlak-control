import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from PySide6.QtWidgets import (
    QApplication, QWidget, QVBoxLayout, QHBoxLayout, QPushButton, QLabel,
    QComboBox, QSpinBox, QTextEdit, QLineEdit,
)
from PySide6.QtCore import Qt

from heetlak_desktop_core.ui.desk import (
    DeskWindow, make_table, fill_table, selected_row, extract_list, error_text,
)
from apps.restaurant.service import RestaurantService

ORDER_COLS = [
    ('الطلب', 'id'), ('العميل', 'customer_name'), ('الحالة', 'status'),
    ('الإجمالي', 'total'), ('الدفع', 'payment_method'),
]


class MainWindow(DeskWindow):
    def __init__(self, api=None, creds=None):
        self.svc = None
        self.orders = []
        self.products = []
        self.sessions = []
        self.analytics = {}
        super().__init__('HEETLAK Restaurant Desk', 'restaurant', api=api, creds=creds)
        self.svc = RestaurantService(self.api)

    def build_tabs(self):
        return [
            ('الرئيسية', self._build_home),
            ('الطلبات', self._build_orders),
            ('المنيو', self._build_menu),
            ('الحساب', self._build_account),
        ]

    def _build_home(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث')
        b.clicked.connect(self.refresh_home)
        row.addWidget(b); row.addStretch()
        lay.addLayout(row)
        self.summary = QLabel('اضغط تحديث لعرض ملخص اليوم')
        lay.addWidget(self.summary)
        self.stats = QTextEdit(); self.stats.setReadOnly(True)
        lay.addWidget(self.stats)

    def refresh_home(self):
        try:
            self.orders = extract_list(self.svc.list_orders(), 'orders')
            try:
                self.analytics = self.svc.analytics() or {}
            except Exception:
                self.analytics = {}
            active = [o for o in self.orders if o.get('status') not in ('delivered', 'cancelled', 'rejected')]
            new = [o for o in self.orders if o.get('status') == 'pending']
            self.summary.setText(f"الطلبات الجديدة: {len(new)} · قيد التنفيذ: {len(active)} · مكتملة: {self.analytics.get('delivered_orders', 0)}")
            self.stats.setPlainText(
                f"إجمالي المبيعات: {self.analytics.get('gross', 0)}\n"
                f"عمولة المنصة: {self.analytics.get('commission', 0)}\n"
                f"نصيب المندوب: {self.analytics.get('courier_share', 0)}"
            )
        except Exception as e:
            self.warn(error_text(e))

    def _build_orders(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث الطلبات')
        b.clicked.connect(self.refresh_orders)
        row.addWidget(b)
        self.f_status = QComboBox()
        self.f_status.addItems(['', 'pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'])
        row.addWidget(QLabel('الحالة')); row.addWidget(self.f_status); row.addStretch()
        lay.addLayout(row)
        self.orders_table = make_table()
        lay.addWidget(self.orders_table)
        row2 = QHBoxLayout()
        for label, action in [('قبول', 'accept'), ('رفض', 'reject'), ('بدء التحضير', 'prepare'), ('جاهز / خروج', 'out')]:
            btn = QPushButton(label)
            btn.clicked.connect(lambda _=False, a=action: self.order_action(a))
            row2.addWidget(btn)
        row2.addStretch()
        lay.addLayout(row2)

    def refresh_orders(self):
        try:
            status = self.f_status.currentText() if hasattr(self, 'f_status') else ''
            self.orders = extract_list(self.svc.list_orders(status), 'orders')
            fill_table(self.orders_table, self.orders, ORDER_COLS)
            self.notify(f'تم تحميل {len(self.orders)} طلب')
        except Exception as e:
            self.warn(error_text(e))

    def order_action(self, action):
        o = selected_row(self.orders_table, self.orders)
        if not o:
            return
        try:
            getattr(self.svc, action)(o['id'])
            self.notify('تم تحديث الطلب')
            self.refresh_orders()
        except Exception as e:
            self.warn(error_text(e))

    def _build_menu(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث المنيو')
        b.clicked.connect(self.refresh_menu)
        row.addWidget(b); row.addStretch()
        lay.addLayout(row)
        self.menu_table = make_table()
        lay.addWidget(self.menu_table)
        row2 = QHBoxLayout()
        self.price = QSpinBox(); self.price.setRange(0, 100000000)
        self.avail = QComboBox(); self.avail.addItems(['1', '0'])
        b_save = QPushButton('حفظ')
        b_save.clicked.connect(self.save_product)
        row2.addWidget(QLabel('السعر')); row2.addWidget(self.price)
        row2.addWidget(QLabel('متاح')); row2.addWidget(self.avail)
        row2.addWidget(b_save); row2.addStretch()
        lay.addLayout(row2)

    def refresh_menu(self):
        try:
            self.products = extract_list(self.svc.list_products(), 'products')
            fill_table(self.menu_table, self.products, [
                ('الصنف', lambda x: x.get('name_ar') or x.get('name_en') or ''),
                ('السعر', 'price'), ('متاح', 'available'), ('المخزون', 'stock'),
            ])
            self.notify(f'تم تحميل {len(self.products)} صنف')
        except Exception as e:
            self.warn(error_text(e))

    def save_product(self):
        p = selected_row(self.menu_table, self.products)
        if not p:
            return
        try:
            self.svc.update_product(p['id'], price=self.price.value(), available=self.avail.currentText() == '1')
            self.refresh_menu()
            self.notify('تم حفظ الصنف')
        except Exception as e:
            self.warn(error_text(e))

    def _build_account(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث الحساب والجلسات')
        b.clicked.connect(self.refresh_account)
        row.addWidget(b)
        b_rev = QPushButton('إنهاء الجلسة المحددة')
        b_rev.clicked.connect(self.revoke_selected)
        row.addWidget(b_rev); row.addStretch()
        lay.addLayout(row)
        self.account_box = QTextEdit(); self.account_box.setReadOnly(True)
        lay.addWidget(self.account_box)
        self.sessions_table = make_table()
        lay.addWidget(self.sessions_table)

    def refresh_account(self):
        try:
            self.account_box.setPlainText(str(self.api.merchant_me()))
            self.sessions = extract_list(self.svc.list_sessions(), 'sessions')
            fill_table(self.sessions_table, self.sessions, [
                ('المعرّف', 'id'), ('الجهاز', 'user_agent'), ('الدور', 'active_role'),
                ('آخر نشاط', 'last_seen_at'),
            ])
        except Exception as e:
            self.warn(error_text(e))

    def revoke_selected(self):
        s = selected_row(self.sessions_table, self.sessions)
        if not s:
            return
        try:
            self.svc.revoke_session(s['id'])
            self.refresh_account()
            self.notify('تم إنهاء الجلسة')
        except Exception as e:
            self.warn(error_text(e))

    def after_login(self):
        if not getattr(self, 'svc', None):
            return
        super().after_login()
        self.refresh_home()


def main():
    app = QApplication(sys.argv)
    app.setLayoutDirection(Qt.RightToLeft)
    w = MainWindow()
    w.show()
    sys.exit(app.exec())


if __name__ == '__main__':
    main()
