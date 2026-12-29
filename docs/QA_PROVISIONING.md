# HEETLAK QA Account Provisioning

Controlled provisioning of the 15 QA test identities (`HT-REST-001..005`, `HT-DRV-001..005`, `HT-BIZ-001..005`) on the existing Cloudflare Worker + D1. No new Worker or Firebase project is created.

## Safety controls

- Disabled by default: requires `QA_MODE=1` on the testing Worker.
- Requires admin panel session **and** header `x-qa-key` matching `QA_PROVISION_KEY` (16+ chars).
- Refuses production hosts (`*.haoma.ly`, or `ENVIRONMENT=production`) unless `QA_ALLOW_PRODUCTION=1` is set explicitly. Do not set it without written approval.
- Rejects any account that already exists by email, QA code, synthetic phone (`QA-<code>`), or `qa_accounts` row. Existing accounts are never overwritten.
- Passwords are supplied only at runtime, hashed with the existing `identity.makePw` (PBKDF2-SHA256, 100k iterations, random salt). Plaintext passwords are never stored in D1, source, logs, reports or frontend bundles.
- QA accounts are marked `users.is_qa=1`, `users.qa_code`, `users.qa_env`, live in `qa_accounts`, have name `QA <code>`, synthetic non-dialable phone `QA-<code>`, and their businesses are named `QA ...` with `businesses.is_qa=1` and a test description.
- Email is never auto-verified (`email_verified=0`); OTP is never bypassed.

## Roles and categories

| Code prefix | RBAC role | Business type |
|---|---|---|
| `HT-REST-*` | `RESTAURANT_OWNER` (+ `BUSINESS_OWNER` via business) | `rest` |
| `HT-DRV-*` | `DRIVER` | — |
| `HT-BIZ-*` (`business_type: phar`) | `PHARMACY_OWNER` | `phar` (صيدلية) |
| `HT-BIZ-*` (`business_type: groc`) | `SUPERMARKET_OWNER` | `groc` (سوبرماركت / مواد غذائية) |
| `HT-BIZ-*` (`business_type: ret`) | `STORE_OWNER` | `ret` (إلكترونيات) |
| `HT-BIZ-*` (`business_type: hb`) | `HOME_BUSINESS_OWNER` | `hb` (متجر منزلي) |

All accounts also get `CUSTOMER` as the default role. Login accepts `email` (or phone) at `POST /api/auth/login`.

## Endpoints (admin session + `x-qa-key`)

- `POST /api/admin/qa/provision` — body `{ accounts: [{code,email,password,business_type?,name?,business_name?,city?}], dry_run?, send_email? }`
- `GET /api/admin/qa/accounts` — provisioned QA accounts (no hashes/passwords) + config status
- `POST /api/admin/qa/selftest` — real DB checks per account: status/is_qa, roles, permissions (expected vs actual, privileged-permission isolation), business ownership/type, session create→validate→logout→invalid, device token counts per platform; optional `send_test_email: true`, `send_test_push: true`. Never creates orders or financial transactions.

## Password recovery (new, real email flow)

- `POST /api/auth/forgot-password { email }` — sends a 6-digit code by Resend (15 min TTL, max 3 per 15 min per user, throttled per email). Only `sha256(email:code)` is stored in `password_resets`.
- `POST /api/auth/reset-password { email, code, password }` — verifies hash, expiry and attempt limit (5), updates password via `makePw`, revokes all sessions for the user, writes an identity audit entry.

## Required environment on the testing Worker

| Name | Purpose |
|---|---|
| `QA_MODE=1` | Enable QA endpoints |
| `QA_PROVISION_KEY` | 16+ char shared key for `x-qa-key` |
| `QA_ENV` | e.g. `test` |
| `RESEND_API_KEY`, `RESEND_FROM` | Email delivery (domain `haoma.ly` must be verified in Resend) |
| `RESALA_API_API_KEY` / `RESALA_API_TOKEN` | SMS OTP (for OTP test with a real test phone) |
| `FIREBASE_SERVICE_ACCOUNT` | FCM push; plus `google-services.json` in each Android app and APNs key for iOS |

## Run

```
QA_BASE_URL=https://<test-worker-url> ADMIN_EMAIL=<admin> ADMIN_PASSWORD=<admin pw> \
QA_PROVISION_KEY=<key> QA_ACCOUNTS_FILE=/secure/qa-accounts.json \
node scripts/qa-provision.mjs --dry-run

# after reviewing the dry run:
... node scripts/qa-provision.mjs --selftest --send-test-email
```

Keep the matrix file outside the repository (and out of git). Never commit passwords.
