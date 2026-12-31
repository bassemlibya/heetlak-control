# HAOMA Quick Desk — User Guide

## Overview
Quick Desk helps cashiers prepare Smart Shopper orders on Windows or mobile.

## Getting started
1. Open `/quickdesk`.
2. On first use, go to "تفعيل الجهاز".
3. Enter the device token from the merchant administrator, or register a new device (requires admin session).
4. The device connects automatically and shows connection status in the header.

## Orders
- New orders appear automatically via live events.
- Use search and status filter to narrow the list.
- Click an order to view details (items, quantities, notes).

## Printing
- Open an order and press "طباعة الإيصال".
- The receipt is optimized for 58mm/80mm thermal printers.
- Repeated attempts with the same idempotency key do not create duplicate records.
- A successful server request means the print job was recorded; check your printer dialog for physical output.

## Device status
- Shows connection, heartbeat time, pending events.
- Use "قطع الاتصال (محلي)" to clear the token from this device.
- To revoke server-side, ask the administrator to revoke the device.

## Troubleshooting
- 401: token invalid or device revoked; re-activate.
- No orders: check business_id association and that orders exist.
- Printing dialog blocked: allow pop-ups/printing in browser.