import os

from PySide6.QtCore import Qt
from PySide6.QtWidgets import (
    QHBoxLayout, QLabel, QLineEdit, QMainWindow, QPushButton, QTableWidget,
    QTableWidgetItem, QTabWidget, QVBoxLayout, QWidget, QAbstractItemView,
    QMessageBox, QPlainTextEdit,
)

from heetlak_desktop_core.api.client import ApiClient
from heetlak_desktop_core.credentials import CredentialStore

API_BASE = os.environ.get('HEETLAK_API_BASE', 'https://heetlak.haoma.ly')

ERRORS = {
    'network': 'تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.',
    'unauthorized': 'انتهت الجلسة. سجّل الدخول من جديد.',
    'forbidden': 'ليس لديك صلاحية لهذا الإجراء.',
    'session_limit': 'تم بلوغ الحد الأقصى للجلسات النشطة (3).',
    'not_found': 'العنصر غير موجود.',
    'locked': 'محاولات كثيرة. حاول لاحقاً.',
}

METHOD_LABELS = {
    'GET': 'جلب', 'POST': 'إرسال', 'PATCH': 'تحديث', 'PUT': 'تحديث', 'DELETE': 'حذف',
}


def error_text(err):
    code = getattr(err, 'code', None) or (err.args[0] if getattr(err, 'args', None) else str(err))
    return ERRORS.get(code, f'تعذّر إتمام العملية ({code})')


def extract_list(data, *keys):
    if isinstance(data, list):
        return data
    if not isinstance(data, dict):
        return []
    for k in keys:
        v = data.get(k)
        if isinstance(v, list):
            return v
    return []


def make_table():
    table = QTableWidget()
    table.setSelectionBehavior(QAbstractItemView.SelectRows)
    table.setSelectionMode(QAbstractItemView.SingleSelection)
    table.setEditTriggers(QAbstractItemView.NoEditTriggers)
    table.horizontalHeader().setStretchLastSection(True)
    return table


def fill_table(table, rows, columns):
    """columns: list of (title, key-or-callable)."""
    table.clear()
    table.setColumnCount(len(columns))
    table.setHorizontalHeaderLabels([c[0] for c in columns])
    table.setRowCount(len(rows))
    for r, row in enumerate(rows):
        for c, (_, getter) in enumerate(columns):
            try:
                val = getter(row) if callable(getter) else row.get(getter, '')
            except Exception:
                val = ''
            table.setItem(r, c, QTableWidgetItem('' if val is None else str(val)))
    table.resizeColumnsToContents()


def selected_row(table, rows):
    i = table.currentRow()
    if i is None or i < 0:
        sel = table.selectionModel().selectedRows() if table.selectionModel() else []
        if sel:
            i = sel[0].row()
    if i is None or i < 0 or i >= len(rows):
        return None
    return rows[i]


def info_box(text):
    box = QPlainTextEdit()
    box.setReadOnly(True)
    box.setPlainText(text)
    return box


class DeskWindow(QMainWindow):
    """Shared window: login bar + header + role tabs. Subclasses implement build_tabs()."""

    def __init__(self, title, app_key, api=None, creds=None):
        super().__init__()
        self.setWindowTitle(title)
        self.resize(1200, 760)
        self.setLayoutDirection(Qt.RightToLeft)
        self.api = api if api is not None else ApiClient(API_BASE)
        self.creds = creds if creds is not None else CredentialStore(
            os.path.join(os.path.expanduser('~'), f'.heetlak_{app_key}_token.bin'))
        self.me = None
        self.logged_in = False

        root = QWidget()
        self.setCentralWidget(root)
        outer = QVBoxLayout(root)

        bar = QHBoxLayout()
        self.user_input = QLineEdit()
        self.user_input.setPlaceholderText('رقم الجوال أو البريد')
        self.pass_input = QLineEdit()
        self.pass_input.setPlaceholderText('كلمة المرور')
        self.pass_input.setEchoMode(QLineEdit.Password)
        self.login_btn = QPushButton('تسجيل الدخول')
        self.login_btn.clicked.connect(self.on_login_clicked)
        self.logout_btn = QPushButton('تسجيل الخروج')
        self.logout_btn.clicked.connect(self.logout)
        self.logout_btn.setEnabled(False)
        self.status = QLabel('غير متصل')
        bar.addWidget(QLabel('المستخدم'))
        bar.addWidget(self.user_input)
        bar.addWidget(QLabel('كلمة المرور'))
        bar.addWidget(self.pass_input)
        bar.addWidget(self.login_btn)
        bar.addWidget(self.logout_btn)
        bar.addWidget(self.status)
        outer.addLayout(bar)

        self.tabs = QTabWidget()
        outer.addWidget(self.tabs)
        for name, builder in self.build_tabs():
            page = QWidget()
            builder(page)
            self.tabs.addTab(page, name)

        saved = None
        try:
            saved = self.creds.load()
        except Exception:
            saved = None
        if saved:
            self.api.set_token(saved)
            self.after_login()

    def build_tabs(self):
        return []

    def on_login_clicked(self):
        self.login(self.user_input.text().strip(), self.pass_input.text())

    def login(self, identifier, password):
        if not identifier or not password:
            self.warn('أدخل المستخدم وكلمة المرور.')
            return False
        try:
            r = self.api.login(identifier, password)
        except Exception as e:
            self.warn(error_text(e))
            return False
        token = r.get('token') or r.get('session_token')
        if not token:
            token = getattr(getattr(self.api, 'session', None), 'cookies', {}).get('hi_sid') if hasattr(getattr(self.api, 'session', None), 'cookies') else None
        if token:
            self.api.set_token(token)
            try:
                self.creds.save(token)
            except Exception:
                pass
        self.logged_in = True
        self.logout_btn.setEnabled(True)
        self.status.setText('متصل')
        self.after_login()
        return True

    def after_login(self):
        try:
            self.me = self.api.merchant_me()
            self.logged_in = True
            self.logout_btn.setEnabled(True)
            self.status.setText('متصل')
        except Exception as e:
            self.me = None
            self.status.setText('غير متصل')
            self.warn(error_text(e))

    def logout(self):
        try:
            self.api.logout()
        except Exception:
            pass
        try:
            self.api.clear_token()
        except Exception:
            pass
        try:
            self.creds.clear()
        except Exception:
            pass
        self.me = None
        self.logged_in = False
        self.status.setText('غير متصل')
        self.logout_btn.setEnabled(False)

    def warn(self, text):
        self.status.setText(text)

    def message(self, text):
        try:
            QMessageBox.information(self, 'HEETLAK', text)
        except Exception:
            self.status.setText(text)

    def notify(self, text, ok=True):
        self.status.setText(text)
