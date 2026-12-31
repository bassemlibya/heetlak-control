# HAOMA Quick Desk — Rollback Guide

## Database migration prerequisites
- Known issue: duplicate non-null `idempotency_key` values block unique index `idx_qd_print_idem`.
- Detection query:
  `SELECT idempotency_key, COUNT(*) c FROM smart_shopper_print_logs WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING c>1;`
- Reconciliation plan: for each duplicate group, keep the earliest `printed_at` row, update others' `idempotency_key` to NULL (preserving history) or append suffix; document changes. Do not delete historical records.

## Rollback steps
1. Revert Worker code to previous version (git revert) and redeploy.
2. Schema tables are additive (`CREATE TABLE IF NOT EXISTS`); leaving them does not harm. Drop only if required and only after backup.
3. Indexes can be dropped: `DROP INDEX IF EXISTS idx_qd_print_idem;` etc.
4. Device tokens remain hashed; no secret leakage on rollback.
5. Frontend files can be removed without backend impact.

## Limitations
- D1 has no transactional rollback across statements; plan changes carefully.
- Retention cleanup is irreversible for acked old events.