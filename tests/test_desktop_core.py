import sys, os, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from heetlak_desktop_core.api.client import ApiClient, ApiError

class TestDesktopCore(unittest.TestCase):
    def test_client_init(self):
        c = ApiClient('https://example.com/')
        self.assertEqual(c.base_url, 'https://example.com')

    def test_api_error(self):
        e = ApiError('x', 400, 'd')
        self.assertEqual(e.code, 'x')
        self.assertEqual(e.status, 400)

if __name__ == '__main__':
    unittest.main()