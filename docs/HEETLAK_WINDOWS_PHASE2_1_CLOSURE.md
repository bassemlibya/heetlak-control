# HEETLAK Windows Phase 2.1 Closure

## Feature matrix
| App | Tab | Operation | API | Status |
|---|---|---|---|---|
| Supermarket | Smart Shopper | Load orders | /api/merchant/smart-orders | Implemented (basic) |
| Restaurant | Orders | Load orders | /api/merchant/orders | Implemented (basic) |
| Pharmacy | Orders | Load orders | /api/merchant/orders | Implemented (basic) |
| Admin | Dashboard | Load merchant info | /api/merchant/me | Implemented (basic) |

## Tests
- Quick Desk: 28 passed, 0 failed.
- Merchant OTP: 56 passed, 0 failed.
- Desktop E2E: not run (no Windows/PySide6 environment).

## Build
- PyInstaller scripts: to be added in CI.
- EXE/MSI: not produced in this environment.

## Known gaps
- Full tab logic not complete.
- Physical printer UAT pending.
- Windows runtime not verified.