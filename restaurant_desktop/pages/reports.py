from PySide6.QtWidgets import QWidget, QVBoxLayout, QLabel

class ReportsPage(QWidget):
    def __init__(self):
        super().__init__()
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel('التقارير'))
        layout.addWidget(QLabel('المبيعات، عدد الطلبات، المكتملة والملغاة، متوسط القيمة، الأصناف الأكثر طلباً.'))