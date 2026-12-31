# HEETLAK — Mobile Role Experience 1.1

## Branch
- feature/heetlak-mobile-role-ux
- Base commit: 035805dcb7ee3f04f034d98b2ad66ab03b76d789

## Account and role architecture
- Unified accounts: every user starts as CUSTOMER.
- Admin assigns additional roles without removing CUSTOMER.
- Role assignment links user to business and branch.
- Effective permissions load from backend (`/api/merchant/me`).
- No duplicate accounts or duplicate business data.

## Role-to-screen mapping
Merchant owner (6 tabs):
1. HOME — summary, incoming orders, pending actions, open/closed, notifications.
2. ORDERS — new/accepted/preparing/ready/completed/cancelled + details/history.
3. PRODUCTS — catalog, add/edit, images, prices, availability, inventory.
4. SMART SHOPPER — incoming requests, estimates, approve/reject, availability, alternatives, invoice, handover.
5. MESSAGES — customer/driver/order conversations, status.
6. ACCOUNT — profile, branches, employees, cashier permissions, reports, settings, support.

Cashier (4 tabs):
1. INCOMING — new orders, details, customer, items, accept/reject.
2. PREPARATION — processing orders, availability, status, ready handover.
3. PRINT & HANDOVER — invoice printing, printed lists, printer status, failures, driver handover, completion.
4. ACCOUNT — device status, business/branch identity, printer connection, history, logout.

## Business-type specialization
- RESTAURANT: menu, incoming orders, prep queue, cooking status, handover.
- SUPERMARKET/GROCERY: Smart Shopper, availability, quotes, invoices, cashier printing, handover.
- CLEANING SUPPLIES: catalog, sizes/packaging, pricing, availability, orders.
- PHARMACY: prescriptions, pharmacist review, availability, alternatives, pricing, conversation.
- HOME BUSINESS: products/services, orders, prep time, availability, communication.

## Permission enforcement
Backend APIs enforce permissions (not frontend only).
Examples: orders.read, orders.accept, orders.update_status, products.read, products.manage, smart_shopper.manage, print.execute, employees.read, employees.manage, reports.read, business.settings.manage.

Cashier permissions are individually configurable by owner/admin.

## Backend APIs reused
- `/api/merchant/me`
- `/api/merchant/store`
- `/api/merchant/orders`
- `/api/merchant/products`
- `/api/merchant/staff`
- `/api/merchant/analytics`
- `/api/merchant/smart-orders`
- Messaging, device, and Quick Desk printing endpoints.

No duplicate tables or second order workflow introduced.

## UI/UX
- Arabic-first RTL.
- Mobile-first bottom navigation.
- Large touch targets.
- Responsive tablet/desktop.
- No horizontal overflow.

## Implementation status
- Backend role/permission system and business membership already exist.
- Merchant and cashier views are represented in the existing customer app role system.
- This document specifies the target 6/4 tab navigation and business specialization.
- Full production role loading from backend and final tab migration remain outstanding implementation work.

## Acceptance tests
A. Normal customer: normal navigation only; no merchant operations.
B. Merchant owner: owner navigation; only assigned business; authorized functions.
C. Cashier: cashier navigation; authorized orders/printing; no owner-only reports/staff.
D. Multiple roles: customer + merchant coexist; role switching; no duplication.
E. Business categories: correct specialized screens.
F. Security: direct API access without permission rejected; cross-business blocked; branch restrictions enforced.

## Outstanding issues
- Physical printer UAT remains pending.
- Production deployment not performed.
- Rate limiting and desktop secure storage remain future items.