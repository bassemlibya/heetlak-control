# HAOMA Quick Desk — UAT Checklist (1.0.0)

## Status legend
- [A] Automated test passed
- [B] Browser print dialog opened
- [U] User confirmed printing
- [P] Physical receipt verified
- [M] Manual procedure documented, not yet performed

## A. Device enrollment
- [A] Register device (owner/staff) — automated
- [M] Real device enrollment on cashier PC

## B. Device authentication
- [A] Heartbeat with device token — automated
- [A] Invalid token → 401 — automated

## C. Heartbeat
- [A] Heartbeat returns server_time and pending_events

## D. Real Smart Shopper order reception
- [A] order_created event delivered — automated
- [M] Real order appears on cashier screen

## E. Order details
- [A] Order detail loads items/prints — automated

## F. Event synchronization
- [A] Composite cursor pagination — automated
- [A] ACK — automated

## G. Network disconnection
- [M] Documented: stop network, observe status "غير متصل"

## H. Network recovery
- [M] Documented: restore network, polling resumes, missed events delivered

## I. Thermal printing 58mm
- [B] Browser print dialog (code path)
- [M] Physical 58mm verification

## J. Thermal printing 80mm
- [B] Browser print dialog (code path)
- [M] Physical 80mm verification

## K. Duplicate print retry
- [A] Duplicate idempotency key → already, no increment — automated

## L. Device revocation
- [A] Revoked device → 401 — automated
- [M] Real revocation drill

## M. Unauthorized access rejection
- [A] User session cannot access device endpoints — automated
- [A] Cross-merchant → 404 — automated

## Notes
No physical printer UAT was performed in this environment. Physical verification must be recorded separately.