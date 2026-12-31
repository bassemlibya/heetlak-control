# HAOMA Quick Desk — Final Architecture

## Overview
HAOMA Quick Desk is a cashier preparation assistant that reuses the existing HEETLAK / HAOMA backend (Cloudflare Worker + D1). No new Worker or infrastructure was created.

## Components
- Backend module: `panel/quickdesk.js` mounted in `panel/worker.js`.
- Smart Shopper integration: `panel/smartflow.js` emits device events on order creation and status changes.
- Frontend: `panel/public/quickdesk.html`, `quickdesk.css`, `quickdesk.js` (Arabic-first RTL).
- Database: D1 tables `quick_desk_devices`, `quick_desk_device_events`, plus columns on `smart_shopper_print_logs`.

## Data flow
1. Merchant admin registers a device (user session) → receives device token (shown once).
2. Device stores token locally and uses it as Bearer for all operational calls.
3. Smart Shopper order creation emits `order_created` event to active devices for that business/store.
4. Status changes emit `status_changed` events.
5. Device long-polls `/api/quickdesk/events` with composite cursor `(created_at, id)`.
6. Device fetches order details via `/api/quickdesk/orders/:id`.
7. Printing calls `/api/quickdesk/orders/:id/print` with idempotency key; server records atomically.

## Event cursor
Composite cursor string format: `created_at:id`. Pagination query uses `created_at > ? OR (created_at = ? AND id > ?)` ordered by `created_at ASC, id ASC`. Limit max 500 (default 100).

## Device authorization
- Operational endpoints require `Authorization: Bearer <device_token>`.
- Token is SHA-256 hashed at rest (`token_hash`).
- No user-session fallback for operational endpoints.
- Revoked devices (`active=0`) cannot authenticate.

## Printing
- Idempotent by `idempotency_key` (partial unique index).
- Atomic batch: insert print log + update order print_count.
- Duplicate keys return `already: true` without incrementing.

## Retention
- `pruneDeviceEvents` deletes only acked events older than retention (default 30 days, env `QUICKDESK_EVENT_RETENTION_MS`).
- Runs best-effort before event polling.

## Frontend routes
- `/quickdesk` or `/quickdesk.html` — cashier UI.
- Tabs: Orders, Details, Print, Device, Register.