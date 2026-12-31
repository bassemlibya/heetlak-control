# HEETLAK — Windows Desktop Suite Existing System Audit

## 1. Repository baseline
- Branch: feature/heetlak-mobile-role-ux
- Commit: 035805dcb7ee3f04f034d98b2ad66ab03b76d789
- Quick Desk release commit preserved: 035805dcb7ee3f04f034d98b2ad66ab03b76d789
- Quick Desk status: implemented and tested, not deployed to production.

## 2. Existing automated tests (current run)
- Quick Desk: 28 passed, 0 failed.
- Smartflow: 93 passed, 0 failed.
- Price Engine: 11 passed, 0 failed.
- Merchant OTP: 56 passed, 0 failed.
- Total: 188 passed, 0 failed.

## 3. Backend infrastructure
- Worker: existing Cloudflare Worker under `panel/`.
- Database: existing D1.
- No new Worker or D1 created.
- Auth: identity sessions with cookie/token.
- RBAC: roles and business_members permissions.
- Business isolation enforced on backend.

## 4. Reusable APIs
- `/api/auth/login`, `/api/auth/logout`, `/api/auth/sessions`
- `/api/merchant/me`, `/api/merchant/store`, `/api/merchant/orders`
- `/api/merchant/products`, `/api/merchant/staff`, `/api/merchant/analytics`
- `/api/merchant/smart-orders`
- Quick Desk device, events, orders, print endpoints
- Messaging and notification endpoints

## 5. Existing functionality
Complete/tested:
- Customer app and checkout flow.
- Merchant order management.
- Smart Shopper workflow.
- Gemini price engine.
- Quick Desk device management and printing.
- Merchant staff/permissions.
- Audit and notifications.

Partial:
- Mobile role-specific navigation (documented, not fully migrated).
- Windows desktop (skeleton only).
- Physical printer UAT.

Not present:
- Four standalone Windows desktop apps.
- Shared desktop core library.
- Windows installer files.

## 6. Risks and conflicts
- Quick Desk must not be modified or rebuilt.
- No production deploy or migration without approval.
- Physical printer UAT pending.
- Desktop apps require PySide6 environment not yet installed.

## 7. Do-not-modify list
- Quick Desk 1.0.0 behavior and records.
- HAOMA core services.
- Existing D1 production data.
- Existing Worker bindings.