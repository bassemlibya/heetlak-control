from PySide6.QtWidgets import QWidget, QVBoxLayout, QLabel

class SettingsPage(QWidget):
    def __init__(self):
        super().__init__()
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel('الإعدادات'))
        layout.addWidget(QLabel('بيانات المطعم، ساعات العمل، الإشعارات، الجلسات والأجهزة، تسجيل الخروج.'))