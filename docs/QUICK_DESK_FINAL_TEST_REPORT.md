# HAOMA Quick Desk — Final Test Report

## Automated suites
- Quick Desk (`tests/quickdesk.test.mjs`): 28 passed, 0 failed.
- Smartflow (`tests/smartflow.test.mjs`): 93 passed, 0 failed.
- Price Engine (`tests/price-engine.test.mjs`): 11 passed, 0 failed.
- Merchant OTP (`tests/merchant-otp.test.mjs`): 56 passed, 0 failed.
- Production build (`npm run build`): passed.

## Coverage highlights
- Device registration, heartbeat, revocation.
- Device-only authorization and user-session rejection.
- Order list/detail scoping and isolation.
- Composite cursor pagination (>100 same timestamp).
- Event delivery and ACK.
- Atomic idempotent printing and duplicate prevention.
- Retention (acked pruned, unacked preserved).
- Cross-merchant isolation.

## Frontend
- Manual verification required for responsive layout and thermal print dialog (browser-dependent).
- No automated UI tests added.

## Performance
- Deterministic pagination tested with 150 events sharing one timestamp.
- 1000-order dataset and 10 concurrent devices not executed (no live DB); documented as manual procedure.