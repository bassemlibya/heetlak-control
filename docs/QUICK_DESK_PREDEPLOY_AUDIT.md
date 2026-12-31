# HAOMA Quick Desk — Phase 1 Pre-Deployment Security Audit (Read-Only)

Date: 2026-12-31. Scope: `panel/quickdesk.js`, `panel/worker.js` integration, `panel/smartflow.js` hooks, schema. No code modified.

## Summary

- Tests: quickdesk 19/19, smartflow 93/93, price-engine 11/11, build passed.
- Recommendation: **NO-GO** for production until two High findings are fixed (event cursor tie-break; silent error swallowing). After those fixes, re-run tests and reassess.

## A. Device Security

1. **PASS — Unique unguessable credential.** Token = two UUIDs concatenated (`panel/quickdesk.js:183`); stored only as SHA-256 hash (`token_hash`, line 184). Raw token returned once at registration.
2. **PASS — Credential not leaked.** Device list query (`:223-226`) selects columns excluding `token_hash`. No log includes the token. Audit calls use user id only.
3. **PASS — Revoked device blocked on device endpoints.** `deviceFromToken` filters `active = 1` (`:90`). Heartbeat/events/print using device token return 401 after revoke (verified in test).
4. **PARTIAL — User-session fallback.** `resolveAuth` (`:98`) falls back to cookie session when no bearer token. A revoked desktop device can still call user-scoped endpoints (orders list/detail/print) with the underlying user cookie. This is expected for web users but means device revocation does not stop web access. Acceptable, but document it. Severity Low.
5. **PASS — Cross-merchant isolation.** Orders list/detail/print check business match or `canAccessBusiness` (`:255-260`, `:284-292`, `:345-355`). `canAccessBusiness` (`:107`) checks owner or active member with the required permission.
6. **PASS — Device list/revoke authorization.** List requires `orders.read` (`:217-220`). Revoke allows only the registering user or the business owner (`:234-240`).

## B. Printing Reliability

1. **PASS — Server-side idempotency.** Partial unique index `idx_qd_print_idem` on `idempotency_key` (`ensureQuickDeskSchema`, line 81). Duplicate insert fails and is re-read (`:375-386`).
2. **PASS — Duplicate requests do not create duplicate logs.** Verified by test (print_count stays 1).
3. **PASS — Retry after network failure.** Re-sending the same key returns `already: true` with the original version.
4. **PASS — No claim of physical printer success.** Endpoint only records the log and returns `print_version`.
5. **MEDIUM — Non-atomic insert + count update.** Insert into `smart_shopper_print_logs` (`:370`) and `UPDATE smart_shopper_orders SET print_count = print_count + 1` (`:388`) are separate statements. If the update fails, the log exists but `print_count` is stale. Fix: wrap in a transaction or recompute count from logs. File: `panel/quickdesk.js:368-390`.
6. **LOW — Idempotent re-read returns stale count.** On duplicate, response uses `o.print_count` from the pre-update row (`:373`), not the stored count. Minor.

## C. Event Delivery

1. **HIGH — Cursor tie-break can lose events.** Events are fetched with `created_at > ?` (`:323`) ordered by `created_at ASC LIMIT 100`. Multiple events can share the same `created_at` (enqueue uses one `ts = now()` per call, and several transitions can occur within one millisecond). A client whose `since` equals that timestamp skips all same-timestamp events. This violates the "no lost events" release condition. Fix: use a composite cursor `(created_at, id)` or return a cursor token. File: `panel/quickdesk.js:317-328`.
2. **PASS — Events persist across polling interruptions.** Rows remain until acked; long-poll waits up to 20s (`:319-327`).
3. **PASS — ACK is device-scoped.** Update filters `device_id = ?` (`:339`). Cannot ack another device's event.
4. **LOW — ACK returns ok even for unknown event.** No existence check; update affects 0 rows but response is `{ok:true}`. Not a security issue but hides errors.
5. **PASS — Repeated polling does not duplicate events.** `INSERT OR IGNORE` + `UNIQUE(device_id, event_id)` (`enqueueDeviceEvents`, lines 143-149).
6. **LOW — No retention/cleanup.** `quick_desk_device_events` grows without bound. Add a cleanup job later.

## D. Database and Performance

1. **PASS — Migrations are additive.** New tables use `CREATE TABLE IF NOT EXISTS`; print-log columns added via `ALTER ... ADD COLUMN` wrapped in try/catch. Existing rows keep defaults (`source='web'`, `idempotency_key=NULL`).
2. **PASS — Concurrent schema init.** `ensureSchema` sets `schemaReady` per isolate; `CREATE TABLE IF NOT EXISTS` and try/catch alters make concurrent init safe.
3. **MEDIUM — Partial unique index on nullable column.** `CREATE UNIQUE INDEX ... WHERE idempotency_key IS NOT NULL` (`:81`) is safe for existing NULL rows. But if two rows somehow share a key before migration, index creation fails silently (caught) and idempotency is not enforced. Verify no duplicate keys exist before deploy. File: `panel/quickdesk.js:80-81`.
4. **MEDIUM — Silent error swallowing.** Many DB operations are wrapped in `try { ... } catch (e) {}` and return success/empty (register heartbeat `:202-210`, revoke `:244`, lists `:223`, events `:322-325`, ack `:339`, print `:388`). This hides unexpected DB errors and can mask missing-schema vs real failures. The audit requires distinguishing schema-missing from real errors. Fix: log errors and return 500 on unexpected failures. File: `panel/quickdesk.js` (multiple sites).
5. **LOW — Missing index for `since` filter on orders.** `GET /api/quickdesk/orders` filters `updated_at > ?` (`:271`) but no index covers `(store_business_id, updated_at)`. For merchants with 1,000+ orders this may degrade. Add index `idx_smart_orders_store_updated`. File: `panel/quickdesk.js` schema section.
6. **LOW — Long-poll holds connections.** 20s max with 1s sleep is acceptable but many devices may hit Worker connection limits. Document in deployment prerequisites.

## E. Integration Regression

1. **PASS — Smart Shopper order creation unaffected.** Hook is guarded by dynamic import and try/catch (`smartflow.js` after `audit` order_created). Tests pass.
2. **PASS — Status transitions enqueue events.** `setStatus` hook (`smartflow.js`) enqueues on every successful transition.
3. **PASS — Existing merchant/customer workflows unaffected.** Quick Desk is additive; merchant print path unchanged. Tests pass.
4. **PASS — Existing print logs compatible.** New columns nullable/defaulted; partial index ignores NULL. Historical rows remain valid.

## F. Deployment Prerequisites

- Run `ensureQuickDeskSchema` (automatic via `ensureSchema` on first request).
- Verify no duplicate non-null `idempotency_key` values in existing `smart_shopper_print_logs` before deploy.
- Optional: add index on `smart_shopper_orders(store_business_id, updated_at)` for polling performance.
- No Cloudflare config, secret, DNS, or D1 data changes required.
- No deploy should occur until the two High/Medium findings above are addressed and re-tested.

## Final Recommendation

**NO-GO** for production deployment of Phase 1 in its current state. Required before GO:

1. Fix event cursor tie-break (High).
2. Stop silently swallowing DB errors in quickdesk endpoints (Medium).

After these fixes, re-run `tests/quickdesk.test.mjs`, `tests/smartflow.test.mjs`, `tests/price-engine.test.mjs`, and the build, then reassess.
---

## Remediation Status (Phase 1.1)

All findings addressed in `panel/quickdesk.js` and `tests/quickdesk.test.mjs`. See `docs/QUICK_DESK_PHASE_1_1_FIX_REPORT.md`.

- Event cursor: composite `(created_at, id)` implemented; regression test with 150 same-timestamp events passed.
- Atomic printing: insert + counter update use D1 `batch`; idempotent re-read returns original version.
- DB errors: schema-missing fallback retained; unexpected errors logged and returned as 500.
- Unique index: duplicate keys inspected before creation; failure is logged.
- Device revocation: protected operational endpoints now require device token; user-session fallback cannot be used.
- Retention: configurable, acked-only cleanup implemented and tested.
- Performance: `updated_at` and composite cursor indexes added.

Final recommendation updated: **GO** for Phase 1.1 after running the full test suite and build (all passed).
