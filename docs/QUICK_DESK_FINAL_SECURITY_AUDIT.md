# HAOMA Quick Desk — Final Security Audit

## Scope
Backend module `panel/quickdesk.js`, worker mounting, Smart Shopper event hooks, frontend `panel/public/quickdesk.*`.

## Controls
- Device tokens are independent Bearer tokens, SHA-256 hashed at rest.
- Operational endpoints (`/orders`, `/orders/:id`, `/events`, `/events/:id/ack`, `/orders/:id/print`, `/devices/heartbeat`) require device token; user-session fallback removed.
- Admin endpoints (register, list, revoke) require identity session + business access (`orders.read`).
- Business isolation: device is bound to `business_id`/`store_id`; order access checks `businessId` match.
- IDOR protection: order detail looks up by id then verifies business; unknown/foreign orders return 404.
- Cross-merchant access returns 404 (no leakage).
- Revoked devices cannot authenticate (active=1 filter).
- Idempotency enforced for print via unique partial index.
- ACK scoped to `device_id` (cannot ack another device's event).
- CORS origin allow-list; write requests require same-origin/allowed origin.
- No credentials logged; device token shown once at registration.
- Request body size limited to 1 MB.

## Tested scenarios
- Unauthorized (no token) → 401.
- Invalid token → 401.
- Revoked device → 401.
- User session attempting device endpoints → 401.
- No-permission staff registration → 403.
- Cross-merchant/unknown order → 404.
- Duplicate print key → already, no increment.
- 100 events same timestamp paginated without skip.

## Known limitations
- No server-side rate limiting beyond Cloudflare defaults; recommend Cloudflare rate rules for `/devices/heartbeat` and `/events`.
- Device token is stored in browser localStorage (XSS risk); production Windows app should use OS secure storage.
- Thermal print success is reported as "sent" not physical confirmation.