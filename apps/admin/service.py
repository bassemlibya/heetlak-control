class AdminService:
    def __init__(self, api):
        self.api = api

    def list_users(self): return self.api.request('GET', '/api/users')
    def list_roles(self): return self.api.request('GET', '/api/roles')
    def list_permissions(self): return self.api.request('GET', '/api/permissions')
    def list_orders(self): return self.api.request('GET', '/api/admin/orders')
    def list_stores(self): return self.api.request('GET', '/api/admin/stores')
    def list_drivers(self): return self.api.request('GET', '/api/admin/drivers')
    def list_audit(self): return self.api.request('GET', '/api/audit')