# HAOMA Quick Desk — Security Final Review (1.0.0)

## Read-only code inspection
- Device-token only for operational endpoints; no user-session fallback.
- Token stored as SHA-256 hash; raw token returned once at registration.
- Revoked device (`active=0`) rejected with 401.
- Invalid token rejected with 401.
- Cross-business access returns 404 for orders.
- Print idempotency enforced by key + partial unique index.
- No token logging or URL placement found.
- localStorage token cleared on activation clear and local revoke button.

## Automated tests
Covered by `tests/quickdesk.test.mjs` (28 passed).

## Network/retry scenarios
- Device disconnect: heartbeat fails, UI shows disconnected.
- Worker timeout/reconnect: polling resumes.
- Duplicate event delivery: unique (device_id, event_id) guard.
- Interrupted print request: retry uses same idempotency key; no duplicate print row.

## Limitations
- Distributed rate limiting not implemented (no shared store).
- Browser localStorage is not OS-level secure storage.
- Windows Credential Manager remains a future requirement for desktop client.
- Token revocation in UI is local; server revocation requires owner action.