# HAOMA Quick Desk — Deployment Guide

## Prerequisites
- Cloudflare account with existing Worker `heetlak-control` and D1 `heetlak-control-prod`.
- `CONVEX_DEPLOY_KEY` not applicable; use Cloudflare API token with D1/Worker permissions.
- Do not deploy without approval.

## Steps
1. Ensure code is on approved branch.
2. Run local tests: `node tests/quickdesk.test.mjs`, `node tests/smartflow.test.mjs`, `node tests/price-engine.test.mjs`, `node tests/merchant-otp.test.mjs`.
3. Run `npm run build`.
4. Inspect migration: `npx wrangler d1 execute heetlak-control-prod --remote --command "SELECT idempotency_key, COUNT(*) c FROM smart_shopper_print_logs WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING c>1;"`.
5. If duplicates exist, reconcile before applying unique index (see rollback guide).
6. Deploy Worker: `npx wrangler deploy --config panel/wrangler.production.toml`.
7. Verify schema migration ran (worker calls `ensureQuickDeskSchema` on startup).
8. Smoke test: register device, heartbeat, list orders, poll events, print.

## Post-deploy
- Confirm `/quickdesk` loads.
- Confirm device registration returns token.
- Confirm no duplicate idempotency keys.