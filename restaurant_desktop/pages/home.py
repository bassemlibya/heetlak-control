from PySide6.QtWidgets import QWidget, QVBoxLayout, QLabel

class HomePage(QWidget):
    def __init__(self):
        super().__init__()
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel('الرئيسية'))
        layout.addWidget(QLabel('حالة المطعم، الطلبات الجديدة، قيد التحضير، الجاهزة، مبيعات اليوم، التنبيهات'))