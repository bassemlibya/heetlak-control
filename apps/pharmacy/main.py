import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from PySide6.QtWidgets import (
    QApplication, QVBoxLayout, QHBoxLayout, QPushButton, QLabel,
    QComboBox, QSpinBox, QTextEdit, QLineEdit,
)
from PySide6.QtCore import Qt

from heetlak_desktop_core.ui.desk import (
    DeskWindow, make_table, fill_table, selected_row, extract_list, error_text,
)
from apps.pharmacy.service import PharmacyService


class MainWindow(DeskWindow):
    def __init__(self, api=None, creds=None):
        self.svc = None
        self.orders = []
        self.products = []
        self.detail = None
        self.detail_id = None
        super().__init__('HEETLAK Pharmacy Desk', 'pharmacy', api=api, creds=creds)
        self.svc = PharmacyService(self.api)

    def build_tabs(self):
        return [
            ('الطلبات والوصفات', self._build_orders),
            ('المحادثات', self._build_chats),
            ('التوفر والأسعار', self._build_products),
            ('الحساب', self._build_account),
        ]

    # ---------- orders ----------
    def _build_orders(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث')
        b.clicked.connect(self.refresh_orders)
        row.addWidget(b); row.addStretch()
        lay.addLayout(row)
        self.orders_table = make_table()
        lay.addWidget(self.orders_table)
        row2 = QHBoxLayout()
        for label, action in [('قبول', 'accept_selected'), ('رفض', 'reject_selected'), ('فتح المحادثة', 'open_selected')]:
            btn = QPushButton(label)
            btn.clicked.connect(getattr(self, action))
            row2.addWidget(btn)
        row2.addStretch()
        lay.addLayout(row2)

    def refresh_orders(self):
        try:
            data = self.svc.list_smart_orders()
            all_orders = extract_list(data, 'orders', 'smart_orders')
            self.orders = [o for o in all_orders if o.get('flow') == 'pharmacy'] if any('flow' in o for o in all_orders) else all_orders
            fill_table(self.orders_table, self.orders, [
                ('الطلب', 'id'), ('العميل', 'customer_name'), ('الحالة', 'status'), ('النص', 'list_text'),
            ])
            self.notify(f'تم تحميل {len(self.orders)} طلب')
        except Exception as e:
            self.warn(error_text(e))

    def _selected(self):
        return selected_row(self.orders_table, self.orders)

    def accept_selected(self):
        o = self._selected()
        if not o:
            return
        try:
            self.svc.smart_accept(o['id'], 15)
            self.refresh_orders()
            self.notify('تم قبول الطلب')
        except Exception as e:
            self.warn(error_text(e))

    def reject_selected(self):
        o = self._selected()
        if not o:
            return
        try:
            self.svc.smart_reject(o['id'], 'رفض من الصيدلية')
            self.refresh_orders()
            self.notify('تم رفض الطلب')
        except Exception as e:
            self.warn(error_text(e))

    def open_selected(self):
        o = self._selected()
        if not o:
            return
        self.detail_id = o['id']
        try:
            self.detail = self.svc.smart_detail(o['id'])
            self.render_chat()
            self.tabs.setCurrentIndex(1)
        except Exception as e:
            self.warn(error_text(e))

    # ---------- chats ----------
    def _build_chats(self, page):
        lay = QVBoxLayout(page)
        self.chat_label = QLabel('اختر طلباً من تبويب الطلبات لفتح المحادثة')
        lay.addWidget(self.chat_label)
        self.chat_box = QTextEdit(); self.chat_box.setReadOnly(True)
        lay.addWidget(self.chat_box)
        row = QHBoxLayout()
        self.msg_input = QLineEdit()
        self.msg_input.setPlaceholderText('اكتب التوفر أو السعر أو البديل اليدوي')
        b = QPushButton('إرسال')
        b.clicked.connect(self.send_message)
        row.addWidget(self.msg_input); row.addWidget(b)
        lay.addLayout(row)
        row2 = QHBoxLayout()
        self.item_avail = QComboBox(); self.item_avail.addItems(['found', 'not_found', 'substitute'])
        self.item_price = QSpinBox(); self.item_price.setRange(0, 100000000)
        b_save = QPushButton('حفظ التوفر والسعر للصنف المحدد')
        b_save.clicked.connect(self.save_item)
        row2.addWidget(QLabel('التوفر')); row2.addWidget(self.item_avail)
        row2.addWidget(QLabel('السعر')); row2.addWidget(self.item_price)
        row2.addWidget(b_save); row2.addStretch()
        lay.addLayout(row2)
        self.items_table = make_table()
        lay.addWidget(self.items_table)

    def render_chat(self):
        if not self.detail:
            return
        order = self.detail.get('order', self.detail) if isinstance(self.detail, dict) else {}
        msgs = extract_list(self.detail, 'messages')
        items = extract_list(self.detail, 'items')
        self.chat_label.setText(f"#{order.get('id', self.detail_id)} · {order.get('customer_name', '')} · {order.get('status', '')}")
        self.chat_box.setPlainText('\n'.join(
            f"{m.get('sender_type', '')}: {m.get('body', '')}" for m in msgs
        ) or 'لا رسائل بعد')
        fill_table(self.items_table, items, [
            ('الصنف', lambda x: x.get('name') or x.get('name_ar') or ''),
            ('الكمية', 'qty'), ('التوفر', 'status'), ('السعر', 'actual_price'),
        ])
        self._items = items

    def send_message(self):
        if not self.detail_id or not self.msg_input.text().strip():
            return
        try:
            self.svc.message(self.detail_id, self.msg_input.text().strip())
            self.msg_input.clear()
            self.detail = self.svc.smart_detail(self.detail_id)
            self.render_chat()
            self.notify('تم إرسال الرسالة')
        except Exception as e:
            self.warn(error_text(e))

    def save_item(self):
        if not self.detail_id:
            return
        item = selected_row(self.items_table, getattr(self, '_items', []))
        if not item:
            return
        try:
            self.svc.review_item(self.detail_id, item['id'], self.item_avail.currentText(), None, self.item_price.value())
            self.detail = self.svc.smart_detail(self.detail_id)
            self.render_chat()
            self.notify('تم حفظ التوفر والسعر')
        except Exception as e:
            self.warn(error_text(e))

    # ---------- products ----------
    def _build_products(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b = QPushButton('تحديث الأصناف')
        b.clicked.connect(self.refresh_products)
        row.addWidget(b); row.addStretch()
        lay.addLayout(row)
        self.products_table = make_table()
        lay.addWidget(self.products_table)
        row2 = QHBoxLayout()
        self.price = QSpinBox(); self.price.setRange(0, 100000000)
        self.avail = QComboBox(); self.avail.addItems(['1', '0'])
        b_save = QPushButton('حفظ')
        b_save.clicked.connect(self.save_product)
        row2.addWidget(QLabel('السعر')); row2.addWidget(self.price)
        row2.addWidget(QLabel('متاح')); row2.addWidget(self.avail)
        row2.addWidget(b_save); row2.addStretch()
        lay.addLayout(row2)

    def refresh_products(self):
        try:
            self.products = extract_list(self.svc.list_products(), 'products')
            fill_table(self.products_table, self.products, [
                ('الصنف', lambda x: x.get('name_ar') or x.get('name_en') or ''),
                ('السعر', 'price'), ('متاح', 'available'),
            ])
            self.notify(f'تم تحميل {len(self.products)} صنف')
        except Exception as e:
            self.warn(error_text(e))

    def save_product(self):
        p = selected_row(self.products_table, self.products)
        if not p:
            return
        try:
            self.svc.update_product(p['id'], price=self.price.value(), available=self.avail.currentText() == '1')
            self.refresh_products()
            self.notify('تم حفظ الصنف')
        except Exception as e:
            self.warn(error_text(e))

    # ---------- account ----------
    def _build_account(self, page):
        lay = QVBoxLayout(page)
        b = QPushButton('تحديث بيانات الحساب')
        b.clicked.connect(self.refresh_account)
        lay.addWidget(b)
        self.account_box = QTextEdit(); self.account_box.setReadOnly(True)
        lay.addWidget(self.account_box)

    def refresh_account(self):
        try:
            self.account_box.setPlainText(str(self.api.merchant_me()))
        except Exception as e:
            self.warn(error_text(e))

    def after_login(self):
        if not getattr(self, 'svc', None):
            return
        super().after_login()
        self.refresh_orders()


def main():
    app = QApplication(sys.argv)
    app.setLayoutDirection(Qt.RightToLeft)
    w = MainWindow()
    w.show()
    sys.exit(app.exec())


if __name__ == '__main__':
    main()
