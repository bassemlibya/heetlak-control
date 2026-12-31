from PySide6.QtWidgets import QMainWindow, QWidget, QHBoxLayout, QListWidget, QStackedWidget, QLabel, QVBoxLayout
from PySide6.QtCore import Qt
from pages.home import HomePage
from pages.orders import OrdersPage
from pages.menu import MenuPage
from pages.reports import ReportsPage
from pages.settings import SettingsPage

class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle('HEETLAK Restaurant Desktop')
        self.resize(1100, 720)
        central = QWidget()
        self.setCentralWidget(central)
        layout = QHBoxLayout(central)
        layout.setContentsMargins(0,0,0,0)

        self.sidebar = QListWidget()
        self.sidebar.setFixedWidth(220)
        self.sidebar.addItems(['الرئيسية','الطلبات','المنيو','التقارير','الإعدادات'])
        layout.addWidget(self.sidebar)

        self.stack = QStackedWidget()
        self.stack.addWidget(HomePage())
        self.stack.addWidget(OrdersPage())
        self.stack.addWidget(MenuPage())
        self.stack.addWidget(ReportsPage())
        self.stack.addWidget(SettingsPage())
        layout.addWidget(self.stack, 1)

        self.sidebar.currentRowChanged.connect(self.stack.setCurrentIndex)