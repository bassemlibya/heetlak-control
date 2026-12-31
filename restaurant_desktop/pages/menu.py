from PySide6.QtWidgets import QWidget, QVBoxLayout, QLabel

class MenuPage(QWidget):
    def __init__(self):
        super().__init__()
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel('المنيو'))
        layout.addWidget(QLabel('الأقسام، الأصناف، الصور، الأسعار، الأحجام والإضافات.'))