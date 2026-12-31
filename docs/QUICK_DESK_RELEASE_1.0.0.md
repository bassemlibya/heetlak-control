# HAOMA Quick Desk — Release 1.0.0

## Version and commit
- Version: 1.0.0
- Branch: feature/smart-shopper
- Commit: 035805dcb7ee3f04f034d98b2ad66ab03b76d789
- Date: 2026-12-31

## Changed files (Quick Desk scope)
- panel/quickdesk.js
- panel/worker.js
- panel/public/quickdesk.html, quickdesk.css, quickdesk.js
- src/quickdesk.html, quickdesk.css, quickdesk.js
- www/quickdesk.html, quickdesk.css, quickdesk.js
- docs/QUICK_DESK_* (architecture, security, test report, deployment, rollback, user guide, migration validation, security hardening, UAT, release)

## Migration prerequisites
- Inspect duplicate idempotency_key values (read-only).
- Reconcile duplicates by nulling later rows (preserve history).
- Apply partial unique index idx_qd_print_idem.

## Security controls
- Device-token only operational endpoints.
- SHA-256 hashed tokens, active=1 filter.
- Business isolation and IDOR 404.
- Idempotent print.
- No token logging/URL exposure.

## Automated verification
- Quick Desk: 28 passed, 0 failed
- Smartflow: 93 passed, 0 failed
- Price Engine: 11 passed, 0 failed
- Merchant OTP: 56 passed, 0 failed
- Build: passed
- Wrangler dry-run: passed

## Manual hardware verification
- Not performed. See UAT checklist.

## Known limitations
- No distributed rate limiting (use Cloudflare rules).
- Web token in localStorage.
- Print success not physically confirmed.

## Rollback procedure
See docs/QUICK_DESK_ROLLBACK_GUIDE.md.

## Exact deployment commands (for later, not executed)
```
node tests/quickdesk.test.mjs
node tests/smartflow.test.mjs
node tests/price-engine.test.mjs
node tests/merchant-otp.test.mjs
npm run build
npx wrangler deploy --config panel/wrangler.production.toml
```