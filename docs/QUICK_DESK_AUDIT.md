# HEETLAK Quick Desk — Phase 0 Audit Report

## 1. Repository & architecture

- **Web app**: `src/` (source) built to `www/` (Capacitor output); Android project in `android/`.
- **Backend**: `panel/` = Cloudflare Worker (`worker.js`) + D1 + SPA assets. Entrypoint `panel/worker.js`. Mounted modules: `identity.js`, `account.js`, `commerce.js`, `business.js`, `merchant.js`, `liveops.js`, `smart.js`, `smartflow.js`, `price-engine.js`, `comm.js`, `push.js`, `appcheck.js`.
- **Smart Shopper lifecycle** lives in `panel/smartflow.js` (D1 tables: `smart_shopper_orders`, `smart_shopper_items`, `shopping_quotes`, `smart_shopper_print_logs`, `smart_shopper_pickup_records`, `smart_order_events`, `rider_offers`, etc.). Status enum in `ST`.
- **Auth**: identity session cookie `hi_sid` (SHA-256 in `identity_sessions`), roles in `user_roles`. Merchant access resolved via `businesses.owner_user_id` or `business_members`. Permissions: `orders.read/accept/reject/prepare/out`.
- **Notifications**: in-app `notifications` table (`commerce.js` `notify`), Web Push (`push_subscriptions`), FCM tokens (`device_tokens` in migration-deploy only). `smartflow.js` calls `notify()` on transitions.
- **Real-time**: none today. No WebSocket, no SSE endpoint. Clients poll.
- **Device registration**: `device_tokens` table + `registerDevice/unregisterDevice` exist only in `migration-deploy/panel/` (push.js), not in `panel/`. Panel has `push_subscriptions` (web push) and `/api/account/fcm/*`.
- **Thermal printing**: server only records print jobs (`smart_shopper_print_logs`, `POST .../print` with `format`). Actual printing is client-side (browser print). No server-side printer integration.
- **Admin/owner**: `admins` + `sessions` (hc_sid cookie) for HEETLAK CONTROL. Merchant device management UI does not exist yet.

## 2. Reusable components (do not duplicate)

| Capability | Location | Reuse for Quick Desk |
|---|---|---|
| Merchant identity & session | `identity.js` `getIdentitySession`, `activeRoles` | Desktop login via same `hi_sid` cookie or a new device token |
| Merchant/business access | `merchant.js` `resolveSession`, `pickAccess` | Reuse for device scoping to business/store |
| Smart Shopper order list | `smartflow.js` `GET /api/merchant/smart-orders` | Desktop polling/SSE source |
| Order detail + items + quotes + messages + prints + pickup | `GET /api/merchant/smart-orders/:id` | Desktop detail view |
| Accept/reject/estimate/print/picking/quote/ready/handover | `POST .../:id/:action` | Desktop actions |
| Report unavailable item | `review-item` with `status: 'not_found'` | "صنف غير متوفر" action |
| Substitution | `review-item` with `status: 'substitute'` + `smart_shopper_substitutions` | Desktop substitution suggestion |
| Print log | `smart_shopper_print_logs`, `POST .../print` | Record desktop prints (idempotent by `version`) |
| Ready for pickup | `ready` action + `advanceAfterPayment` | Desktop "جاهز للاستلام" |
| Courier handover | `confirm-handover` with pickup code | Desktop handover verification |
| Notifications | `commerce.js` `notify`, `notification_events`, delivery logs | Push new-order events to desktop |
| In-app notification dedup | `event_id` unique | Reuse for desktop event ids |
| Audit hash-chain | `worker.js` `addAudit`, `identity_audit` | Record device actions |
| Price engine | `price-engine.js` | No change needed |

## 3. Missing components

1. **Real-time transport**: no WebSocket/SSE. Need a streaming endpoint or a lightweight polling contract with `since` cursor and event ids.
2. **Desktop device registration in `panel/`**: `device_tokens` table and routes exist only in migration-deploy. Need to port (or unify) into `panel/` and support `platform='windows'`, `app='quickdesk'`.
3. **Device management for merchants**: no endpoint to list/revoke desktop devices per business. Admin device list exists (`/api/admin/devices`) but is admin-only and token-based.
4. **Device-scoped authorization**: merchant session today is user-based. Need a device identity that is bound to a user+business+store and can be revoked independently.
5. **Event inbox/outbox + idempotency for desktop**: notification events have `event_id`, but there is no per-device delivery tracking or ack. Need `quick_desk_device_events` (or reuse `notification_delivery_logs` with `channel='quickdesk'`).
6. **Offline queue contract**: no server-side support for client offline sync beyond standard REST. Need `since`/reconciliation endpoint returning missed events.
7. **Thermal printing**: entirely client-side. Quick Desk (PySide6) will use Windows Print Spooler; server only needs print-log recording (already exists). Templates are client-side.
8. **WebSocket infrastructure**: Cloudflare Workers WebSocket requires Durable Objects for stateful connections. Alternative: SSE via streaming `ReadableStream` with polling DB every N seconds. Decision needed (see risks).
9. **Windows app codebase**: not in this repo. Must be a separate project. This repo only provides backend integration.

## 4. Integration risks

- **Auth for desktop**: backend uses HttpOnly cookie `hi_sid`. A native desktop app can store and send the cookie, but token refresh/expiration (30 days) and CORS must be handled. Cross-origin calls from `file://`/localhost to `https://admin.haoma.ly` need CORS allow-list (already allows localhost/haoma/freebuff origins). Cookie `SameSite` may block cross-site; consider adding a device-token (Bearer) auth path for desktop only.
- **No WebSocket in current Worker**: implementing true WebSocket requires Durable Object binding + wrangler config change (user approval needed). SSE via streaming response is simpler but holds connections open (cost/limits on Cloudflare). Long-polling with `since` cursor is safest and reuses existing infra.
- **D1 as source of truth**: local SQLite on desktop is cache only (per spec). Server status always wins; desktop must reconcile after reconnect.
- **Duplicate print prevention**: `print_count` + `version` already increment; desktop must send `idempotency_key` (event id) and server must ignore duplicate `print` calls for same event. Currently `print` always increments. Need guard.
- **Cross-merchant isolation**: `merchantAccess` and `merchantAccess` in smartflow already scope by business. Desktop must use user session; no new access paths.
- **Permission gating**: `hasPerm` in smartflow uses `permMap` per action. Desktop actions map to same permissions. No new permission codes needed, but device role should restrict to `orders.read/prepare/out` (cashier) not financial.
- **Concurrency (mobile + desktop)**: `setStatus` uses conditional `UPDATE ... WHERE status IN (...)` (optimistic). Desktop actions will get `invalid_transition` 409 if mobile already changed state. Desktop must show "changed by another device" (spec requirement). Already supported.
- **No deploy without approval**: all backend changes must be tested locally with wrangler dev + node tests, then deployed by user.

## 5. Proposed backend changes (minimal, additive)

### 5.1 Schema additions (in `panel/business.js` `ensureBusinessSchema` or new `ensureQuickDeskSchema`)

- `quick_desk_devices`:
  - `id TEXT PRIMARY KEY`, `user_id TEXT NOT NULL`, `business_id TEXT`, `store_id TEXT`,
  - `device_name TEXT`, `platform TEXT NOT NULL DEFAULT 'windows'`, `app TEXT NOT NULL DEFAULT 'quickdesk'`,
  - `token_hash TEXT NOT NULL`, `active INTEGER NOT NULL DEFAULT 1`,
  - `last_seen_at INTEGER`, `created_at INTEGER NOT NULL`, `revoked_at INTEGER`
- `quick_desk_device_events` (delivery tracking):
  - `id TEXT PRIMARY KEY`, `device_id TEXT NOT NULL`, `event_id TEXT NOT NULL` (notification event id),
  - `order_id TEXT`, `type TEXT`, `payload TEXT`, `delivered_at INTEGER`, `acked_at INTEGER`,
  - `UNIQUE(device_id, event_id)`
- Optional: `quick_desk_print_jobs` (or reuse `smart_shopper_print_logs` with `source='quickdesk'` column). Simpler: add `source TEXT DEFAULT 'web'` to `smart_shopper_print_logs`.

### 5.2 Endpoints (new module `panel/quickdesk.js`, mounted in `worker.js`)

Auth: reuse `ID.getIdentitySession` for user session, plus device token for desktop. For Phase 1, use user session cookie (desktop stores cookie). Device registration creates a device row bound to user.

- `POST /api/quickdesk/devices/register` — register a desktop device (name, platform, business_id). Returns device_id + device_token (random, stored hashed). Requires user session with merchant/business access.
- `POST /api/quickdesk/devices/heartbeat` — update last_seen_at, return pending event count.
- `GET /api/quickdesk/devices` (admin/owner) — list devices for a business.
- `POST /api/quickdesk/devices/:id/revoke` — revoke (admin/owner or self).
- `GET /api/quickdesk/orders?since=&status=` — list smart orders for the device's business/store (reuse smartflow query), plus `server_time` cursor.
- `GET /api/quickdesk/orders/:id` — detail (reuse smartflow detail).
- `GET /api/quickdesk/events?since=` — event stream (new/updated orders since cursor). Returns `{ events: [{id, type, order_id, ts, payload}], server_time }`. Desktop polls every few seconds or uses long-poll. This is the real-time substitute.
- `POST /api/quickdesk/events/:id/ack` — mark delivered/acked.
- `POST /api/quickdesk/orders/:id/print` — reuse `.../print` but add idempotency guard using event id.
- `POST /api/quickdesk/orders/:id/unavailable` — reuse `review-item` status `not_found`.
- `POST /api/quickdesk/orders/:id/substitute` — reuse `review-item` status `substitute`.
- `POST /api/quickdesk/orders/:id/ready` — reuse `ready`.
- `POST /api/quickdesk/orders/:id/handover` — reuse `confirm-handover`.

All actions reuse existing smartflow functions; quickdesk module only adds device scoping + event delivery + idempotency.

### 5.3 Event generation

When a smart order is created or transitions, smartflow already calls `notify(env, userId, ...)`. Add a parallel `quickdeskNotify(env, businessId/storeId, orderId, type, eventId)` that inserts rows into `quick_desk_device_events` for all active devices of that business/store. This is the push mechanism (desktop polls `/events`).

### 5.4 CORS & auth

- Add `quickdesk` origin handling (localhost, haoma, freebuff) — already in `corsOrigin`.
- For desktop, prefer device token in `Authorization: Bearer <token>` header (new auth path in quickdesk module) instead of cookie, to avoid SameSite/CORS cookie issues. Validate by hashing token and looking up `quick_desk_devices`.

### 5.5 Migration / deploy

- Add `ensureQuickDeskSchema` call in `worker.js` `ensureSchema`.
- Port `device_tokens`/push registration into `panel/` only if mobile FCM is needed for desktop; desktop uses events polling + optional web push. FCM not required for Windows.
- Update `sites.manifest.json` not needed (same worker).

## 6. Implementation phases (mapped)

- **Phase 0** (this report): audit. ✅
- **Phase 1 — Core backend**: schema + device register/heartbeat/revoke + events polling + idempotent print. Files: new `panel/quickdesk.js`, edit `worker.js`, `business.js`/`smartflow.js` (event hooks). Tests: extend `tests/smartflow.test.mjs` pattern for quickdesk.
- **Phase 2 — Notifications/events**: event generation on order transitions, ack, reconciliation. 
- **Phase 3 — Order operations**: desktop-facing wrappers already covered by reuse; document API contract for Windows app.
- **Phase 4 — Thermal printing**: client-side (PySide6); server only print logs. No backend change beyond source tracking.
- **Phase 5 — Mobile sync**: no change; both use same backend state + optimistic concurrency.
- **Phase 6 — Security/recovery**: device revocation, token hashing, cross-merchant tests, offline reconciliation endpoint.
- **Phase 7 — Release**: Windows installer is separate project; backend deploy by user.

## 7. Testing plan

- Unit: device register/revoke, event dedup (`UNIQUE(device_id, event_id)`), cursor pagination, idempotent print.
- Integration: create smart order → device receives event → ack; mobile+desktop both see same state; concurrent actions return 409; offline reconnect returns missed events.
- Security: cross-merchant device cannot read another business's orders; revoked device returns 401; replayed event id not duplicated.
- Hardware: Windows 10/11 + 58mm/80mm thermal printer (client-side, outside this repo).

## 8. What will NOT change

- No new Worker or service; reuse existing `heetlak-control` Worker + D1.
- No duplicate order system; reuse `smart_shopper_orders`.
- No changes to production DNS/Cloudflare config without approval.
- No automatic deploy; user deploys via wrangler.
- Windows app (PySide6) is a separate repository; this repo only adds backend integration.

## 9. Open decisions for user

1. Real-time transport: long-polling (recommended, zero infra change) vs SSE vs WebSocket (needs Durable Object + config approval).
2. Auth for desktop: device bearer token (recommended) vs cookie.
3. Should device registration be restricted to business owners only, or any merchant staff with `orders.read`?
4. Print idempotency: should repeated `print` for same event be blocked server-side or just logged?

---
*Phase 0 complete. No production code modified. Awaiting approval to start Phase 1.*

---

## Phase 1 — Implementation results

### Decisions applied
- Transport: long-polling (`/api/quickdesk/events?wait=1`, 20s max).
- Auth: device bearer token (SHA-256 hashed in DB, raw returned once).
- Registration: owner or staff with `orders.read`.
- Print idempotency: server-side guard by `idempotency_key` (unique index).

### Files modified / added
- `panel/quickdesk.js` (new): schema, device register/heartbeat/revoke/list, device-scoped orders/detail, events stream + ack, idempotent print, event enqueue helper.
- `panel/worker.js`: import QD, `ensureQuickDeskSchema` in `ensureSchema`, mount `handleQuickDeskApi`.
- `panel/smartflow.js`: dynamic import of quickdesk to enqueue `order_created` and `status_changed` events (additive, guarded).
- `tests/quickdesk.test.mjs` (new): 19 checks.

### Schema additions
- `quick_desk_devices` (id, user_id, business_id, store_id, device_name, platform, app, token_hash, active, last_seen_at, app_version, created_at, revoked_at).
- `quick_desk_device_events` (id, device_id, event_id, order_id, type, payload, created_at, delivered_at, acked_at, UNIQUE(device_id,event_id)).
- `smart_shopper_print_logs` + columns `source`, `idempotency_key` (+ partial unique index).

### Endpoints added
- `POST /api/quickdesk/devices/register`
- `POST /api/quickdesk/devices/heartbeat`
- `GET /api/quickdesk/devices`
- `POST /api/quickdesk/devices/:id/revoke`
- `GET /api/quickdesk/orders`, `GET /api/quickdesk/orders/:id`
- `GET /api/quickdesk/events`, `POST /api/quickdesk/events/:id/ack`
- `POST /api/quickdesk/orders/:id/print` (idempotent)

### Tests
- `tests/quickdesk.test.mjs`: 19 passed.
- `tests/smartflow.test.mjs`: 93 passed (no regression).
- `tests/price-engine.test.mjs`: 11 passed.
- `npm run build`: passed.

### Notes / limits
- Other order actions (accept/reject/estimate/ready/handover/message) reuse existing `/api/merchant/smart-orders/:id/:action`; desktop should call those with user session or device token is not yet wired for them. Phase 2/3 will add device-scoped wrappers if needed.
- No Cloudflare changes, no deploy performed. User must deploy via wrangler.
- Event generation is best-effort and guarded; if quickdesk schema/table missing, no-op.