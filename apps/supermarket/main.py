import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from PySide6.QtWidgets import (
    QApplication, QWidget, QVBoxLayout, QHBoxLayout, QPushButton, QLabel,
    QLineEdit, QComboBox, QSpinBox, QTextEdit,
)
from PySide6.QtCore import Qt

from heetlak_desktop_core.ui.desk import (
    DeskWindow, make_table, fill_table, selected_row, extract_list, error_text,
)
from heetlak_desktop_core.printing import PrinterManager, format_picking_list
from apps.supermarket.service import SupermarketService

ORDER_COLS = [
    ('الطلب', 'id'), ('العميل', 'customer_name'), ('الحالة', 'status'),
    ('الإجمالي', 'total'), ('الاستلام', 'handover_mode'),
]


class MainWindow(DeskWindow):
    def __init__(self, api=None, creds=None):
        self.svc = None
        self.orders = []
        self.detail = None
        self.detail_id = None
        self.printer = PrinterManager()
        super().__init__('HEETLAK Supermarket Desk', 'supermarket', api=api, creds=creds)
        self.svc = SupermarketService(self.api)

    def build_tabs(self):
        return [
            ('الطلبات', self._build_orders),
            ('التجهيز والتسعير', self._build_prep),
            ('الطباعة والتسليم', self._build_print),
            ('الحساب', self._build_account),
        ]

    # ---------- orders ----------
    def _build_orders(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        btn = QPushButton('تحديث الطلبات')
        btn.clicked.connect(self.refresh_orders)
        row.addWidget(btn)
        self.order_filter = QComboBox()
        self.order_filter.addItems(['', 'NEW', 'MERCHANT_REVIEW', 'ACCEPTED', 'PREPARING', 'CASHIER_REVIEW', 'PAYMENT_CONFIRMED', 'READY_FOR_PICKUP'])
        row.addWidget(QLabel('الحالة'))
        row.addWidget(self.order_filter)
        row.addStretch()
        lay.addLayout(row)
        self.orders_table = make_table()
        lay.addWidget(self.orders_table)
        row2 = QHBoxLayout()
        b_acc = QPushButton('قبول')
        b_acc.clicked.connect(self.accept_selected)
        b_rej = QPushButton('رفض')
        b_rej.clicked.connect(self.reject_selected)
        b_open = QPushButton('فتح للتجهيز')
        b_open.clicked.connect(self.open_selected)
        row2.addWidget(b_acc); row2.addWidget(b_rej); row2.addWidget(b_open)
        lay.addLayout(row2)

    def refresh_orders(self):
        try:
            data = self.svc.list_orders(self.order_filter.currentText() if hasattr(self, 'order_filter') else '')
            self.orders = extract_list(data, 'orders', 'smart_orders')
            fill_table(self.orders_table, self.orders, ORDER_COLS)
            self.notify(f'تم تحميل {len(self.orders)} طلب')
        except Exception as e:
            self.warn(error_text(e))

    def _selected_order(self):
        return selected_row(self.orders_table, self.orders)

    def accept_selected(self):
        o = self._selected_order()
        if not o:
            return
        try:
            self.svc.accept(o['id'], 15)
            self.notify('تم قبول الطلب')
            self.refresh_orders()
        except Exception as e:
            self.warn(error_text(e))

    def reject_selected(self):
        o = self._selected_order()
        if not o:
            return
        try:
            self.svc.reject(o['id'], 'رفض من المتجر')
            self.notify('تم رفض الطلب')
            self.refresh_orders()
        except Exception as e:
            self.warn(error_text(e))

    def open_selected(self):
        o = self._selected_order()
        if not o:
            return
        self.detail_id = o['id']
        try:
            self.detail = self.svc.detail(o['id'])
            self.render_detail()
            self.tabs.setCurrentIndex(1)
        except Exception as e:
            self.warn(error_text(e))

    # ---------- prep / pricing ----------
    def _build_prep(self, page):
        lay = QVBoxLayout(page)
        self.detail_label = QLabel('اختر طلباً من تبويب الطلبات')
        lay.addWidget(self.detail_label)
        row = QHBoxLayout()
        b_pick = QPushButton('بدء التجهيز')
        b_pick.clicked.connect(lambda: self.order_action('picking_start'))
        b_back = QPushButton('إرجاع السلة للمراجعة')
        b_back.clicked.connect(lambda: self.order_action('basket_returned'))
        row.addWidget(b_pick); row.addWidget(b_back); row.addStretch()
        lay.addLayout(row)

        self.items_table = make_table()
        lay.addWidget(self.items_table)

        row2 = QHBoxLayout()
        self.item_status = QComboBox()
        self.item_status.addItems(['found', 'not_found', 'substitute'])
        self.item_qty = QSpinBox(); self.item_qty.setRange(0, 9999); self.item_qty.setValue(1)
        self.item_price = QSpinBox(); self.item_price.setRange(0, 100000000); self.item_price.setValue(0)
        b_save = QPushButton('حفظ مراجعة الصنف')
        b_save.clicked.connect(self.save_item)
        row2.addWidget(QLabel('الحالة')); row2.addWidget(self.item_status)
        row2.addWidget(QLabel('الكمية')); row2.addWidget(self.item_qty)
        row2.addWidget(QLabel('السعر')); row2.addWidget(self.item_price)
        row2.addWidget(b_save); row2.addStretch()
        lay.addLayout(row2)

        row3 = QHBoxLayout()
        self.est_total = QSpinBox(); self.est_total.setRange(0, 100000000)
        b_est = QPushButton('إرسال السعر التقديري')
        b_est.clicked.connect(self.send_estimate)
        row3.addWidget(QLabel('إجمالي تقديري')); row3.addWidget(self.est_total); row3.addWidget(b_est)
        row3.addStretch()
        lay.addLayout(row3)

        row4 = QHBoxLayout()
        self.q_delivery = QSpinBox(); self.q_delivery.setRange(0, 100000000)
        self.q_service = QSpinBox(); self.q_service.setRange(0, 100000000)
        self.q_discount = QSpinBox(); self.q_discount.setRange(0, 100000000)
        b_quote = QPushButton('إرسال السعر النهائي')
        b_quote.clicked.connect(self.send_quote)
        row4.addWidget(QLabel('توصيل')); row4.addWidget(self.q_delivery)
        row4.addWidget(QLabel('خدمة')); row4.addWidget(self.q_service)
        row4.addWidget(QLabel('خصم')); row4.addWidget(self.q_discount)
        row4.addWidget(b_quote); row4.addStretch()
        lay.addLayout(row4)

    def render_detail(self):
        if not self.detail:
            return
        order = self.detail.get('order', self.detail) if isinstance(self.detail, dict) else {}
        items = extract_list(self.detail, 'items')
        self.detail_label.setText(f"#{order.get('id', self.detail_id)} · {order.get('customer_name', '')} · {order.get('status', '')}")
        fill_table(self.items_table, items, [
            ('الصنف', lambda x: x.get('name') or x.get('name_ar') or ''),
            ('الكمية', 'qty'), ('الحالة', 'status'),
            ('الكمية الفعلية', 'actual_qty'), ('السعر الفعلي', 'actual_price'),
        ])
        self._detail_items = items

    def order_action(self, name):
        if not self.detail_id:
            return
        try:
            getattr(self.svc, name)(self.detail_id)
            self.detail = self.svc.detail(self.detail_id)
            self.render_detail()
            self.notify('تم تحديث الطلب')
        except Exception as e:
            self.warn(error_text(e))

    def save_item(self):
        if not self.detail_id:
            return
        item = selected_row(self.items_table, getattr(self, '_detail_items', []))
        if not item:
            return
        try:
            self.svc.review_item(self.detail_id, item['id'], self.item_status.currentText(), self.item_qty.value(), self.item_price.value())
            self.detail = self.svc.detail(self.detail_id)
            self.render_detail()
            self.notify('تم حفظ الصنف')
        except Exception as e:
            self.warn(error_text(e))

    def send_estimate(self):
        if not self.detail_id:
            return
        try:
            self.svc.estimate(self.detail_id, self.est_total.value())
            self.notify('تم إرسال السعر التقديري')
        except Exception as e:
            self.warn(error_text(e))

    def send_quote(self):
        if not self.detail_id:
            return
        try:
            self.svc.quote(self.detail_id, self.q_delivery.value(), self.q_service.value(), self.q_discount.value())
            self.notify('تم إرسال السعر النهائي')
        except Exception as e:
            self.warn(error_text(e))

    # ---------- print / handover ----------
    def _build_print(self, page):
        lay = QVBoxLayout(page)
        row = QHBoxLayout()
        b_preview = QPushButton('معاينة قائمة 80mm')
        b_preview.clicked.connect(self.preview_pick)
        b_print = QPushButton('طباعة 80mm')
        b_print.clicked.connect(self.print_pick)
        b_ready = QPushButton('جاهز للاستلام')
        b_ready.clicked.connect(lambda: self.order_action('ready'))
        b_hand = QPushButton('تأكيد التسليم')
        b_hand.clicked.connect(lambda: self.order_action('confirm_handover'))
        for b in (b_preview, b_print, b_ready, b_hand):
            row.addWidget(b)
        row.addStretch()
        lay.addLayout(row)
        self.pick_box = QTextEdit()
        self.pick_box.setReadOnly(True)
        lay.addWidget(self.pick_box)
        self.printer_label = QLabel('الطابعات: ' + (', '.join(self.printer.list_printers()) or 'غير متوفرة على هذا الجهاز'))
        lay.addWidget(self.printer_label)

    def _pick_text(self):
        if not self.detail:
            return ''
        order = self.detail.get('order', self.detail) if isinstance(self.detail, dict) else {}
        items = extract_list(self.detail, 'items')
        return format_picking_list(order, items, '80mm')

    def preview_pick(self):
        self.pick_box.setPlainText(self._pick_text() or 'افتح طلباً من تبويب الطلبات أولاً')

    def print_pick(self):
        if not self.detail_id or not self.detail:
            self.warn('افتح طلباً أولاً')
            return
        try:
            self.svc.print_list(self.detail_id, '80mm')
        except Exception as e:
            self.warn(error_text(e))
            return
        text = self._pick_text()
        self.pick_box.setPlainText(text)
        printers = self.printer.list_printers()
        if not printers:
            self.warn('لا توجد طابعة متاحة — تم إرسال أمر الطباعة للخادم وعرض المعاينة فقط')
            return
        ok, detail = self.printer.print_text(printers[0], text)
        self.notify('تمت الطباعة' if ok else f'فشلت الطباعة: {detail}')

    # ---------- account ----------
    def _build_account(self, page):
        lay = QVBoxLayout(page)
        b = QPushButton('تحديث بيانات الحساب')
        b.clicked.connect(self.refresh_account)
        lay.addWidget(b)
        self.account_box = QTextEdit()
        self.account_box.setReadOnly(True)
        lay.addWidget(self.account_box)

    def refresh_account(self):
        try:
            me = self.api.merchant_me()
            self.account_box.setPlainText(str(me))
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
