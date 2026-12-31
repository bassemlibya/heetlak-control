from PySide6.QtWidgets import QWidget, QVBoxLayout, QLabel

class OrdersPage(QWidget):
    def __init__(self):
        super().__init__()
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel('الطلبات'))
        layout.addWidget(QLabel('قائمة الطلبات حسب الحالة مع تفاصيل العميل والأصناف.'))