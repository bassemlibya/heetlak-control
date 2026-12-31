import os
import ctypes


class CredentialStore:
    """Stores the session token with Windows DPAPI.

    On other systems it does nothing and never writes secrets to disk.
    """

    def __init__(self, path):
        self.path = path

    @property
    def supported(self):
        return os.name == 'nt'

    def save(self, token):
        if not self.supported or not token:
            return False
        from ctypes import wintypes

        class DATA_BLOB(ctypes.Structure):
            _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_char))]

        data = token.encode('utf-8')
        buf = ctypes.create_string_buffer(data)
        in_blob = DATA_BLOB(len(data), buf)
        out_blob = DATA_BLOB()
        if ctypes.windll.crypt32.CryptProtectData(ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)):
            encrypted = ctypes.string_at(out_blob.pbData, out_blob.cbData)
            ctypes.windll.kernel32.LocalFree(out_blob.pbData)
            try:
                with open(self.path, 'wb') as f:
                    f.write(encrypted)
                return True
            except OSError:
                return False
        return False

    def load(self):
        if not self.supported or not os.path.exists(self.path):
            return None
        from ctypes import wintypes

        class DATA_BLOB(ctypes.Structure):
            _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_char))]

        try:
            with open(self.path, 'rb') as f:
                encrypted = f.read()
        except OSError:
            return None
        in_buf = ctypes.create_string_buffer(encrypted)
        in_blob = DATA_BLOB(len(encrypted), in_buf)
        out_blob = DATA_BLOB()
        if ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)):
            data = ctypes.string_at(out_blob.pbData, out_blob.cbData)
            ctypes.windll.kernel32.LocalFree(out_blob.pbData)
            try:
                return data.decode('utf-8')
            except UnicodeDecodeError:
                return None
        return None

    def clear(self):
        try:
            if self.supported and os.path.exists(self.path):
                os.remove(self.path)
        except OSError:
            pass
