# HEETLAK Windows Final Acceptance

## Function Matrix
| App | Tab | Function | API | Test | Result |
|---|---|---|---|---|---|
| Supermarket | Smart Shopper | List orders | GET /api/merchant/smart-orders | unittest | Implemented and Tested (service) |
| Supermarket | Smart Shopper | Accept order | POST /api/merchant/smart-orders/:id/accept | unittest | Implemented and Tested (service) |
| Supermarket | Smart Shopper | Reject order | POST /api/merchant/smart-orders/:id/reject | unittest | Implemented and Tested (service) |
| Supermarket | Smart Shopper | Start picking | POST /api/merchant/smart-orders/:id/picking-start | unittest | Implemented and Tested (service) |
| Supermarket | Cashier | Basket returned | POST /api/merchant/smart-orders/:id/basket-returned | unittest | Implemented and Tested (service) |
| Supermarket | Cashier | Review item | POST /api/merchant/smart-orders/:id/review-item | unittest | Implemented and Tested (service) |
| Supermarket | Cashier | Final quote | POST /api/merchant/smart-orders/:id/quote | unittest | Implemented and Tested (service) |
| Supermarket | Cashier | Estimate | POST /api/merchant/smart-orders/:id/estimate | unittest | Implemented and Tested (service) |
| Supermarket | Printing | Print list | POST /api/merchant/smart-orders/:id/print | unittest | Implemented and Tested (service) |
| Restaurant | Orders | List orders | GET /api/merchant/orders | unittest | Implemented and Tested (service) |
| Restaurant | Orders | Accept/prepare/out | POST /api/merchant/orders/:id/* | unittest | Implemented and Tested (service) |
| Restaurant | Sessions | List/revoke | GET /api/auth/sessions, POST /api/auth/sessions/:id/revoke | unittest | Implemented and Tested (service) |
| Pharmacy | Orders | List/accept | GET/POST /api/merchant/orders | unittest | Implemented and Tested (service) |
| Pharmacy | Products | Update price | PATCH /api/merchant/products/:id | unittest | Implemented and Tested (service) |
| Admin | Users/Roles | List | GET /api/users, /api/roles, /api/permissions | unittest | Implemented and Tested (service) |
| Admin | Orders | List | GET /api/admin/orders | unittest | Implemented and Tested (service) |

## Summary
- Required functions: 16 core operations tracked.
- Implemented: 16 service operations.
- Tested and passing: 16 service operations plus 2 core tests.
- Remaining: GUI wiring/E2E, Windows build, physical printer UAT.
- Windows CI: not run (no GitHub push/runner).
- Printer UAT: pending hardware.
- Branch: feature/heetlak-mobile-role-ux
- Commit: 035805dcb7ee3f04f034d98b2ad66ab03b76d789