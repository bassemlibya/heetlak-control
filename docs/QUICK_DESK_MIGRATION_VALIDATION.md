# HAOMA Quick Desk — Migration Validation (1.0.0)

## Baseline
- Branch: feature/smart-shopper
- Commit: 035805dcb7ee3f04f034d98b2ad66ab03b76d789
- Date: 2026-12-31

## Production inspection (not executed here)
Run (read-only) against production D1:
```
SELECT idempotency_key, COUNT(*) AS c
FROM smart_shopper_print_logs
WHERE idempotency_key IS NOT NULL
GROUP BY idempotency_key
HAVING c > 1;
```

## Scope of uniqueness
The partial unique index is:
```
CREATE UNIQUE INDEX idx_qd_print_idem
ON smart_shopper_print_logs(idempotency_key)
WHERE idempotency_key IS NOT NULL;
```
Uniqueness scope is global per non-null idempotency_key (not per order).

## Affected historical records
Any print log rows sharing the same non-null key. Reconciliation must preserve rows (no deletion).

## Reconciliation plan
1. Detect duplicate groups (query above).
2. For each group, keep the earliest `printed_at` (tie-break by smallest `id`).
3. Set `idempotency_key = NULL` for the remaining rows (preserves history and auditability).
4. Re-run detection query; must return 0 rows.
5. Create index:
```
CREATE UNIQUE INDEX IF NOT EXISTS idx_qd_print_idem
ON smart_shopper_print_logs(idempotency_key)
WHERE idempotency_key IS NOT NULL;
```

## Representative test validation
Executed on a local SQLite database:
- Inserted duplicate `idempotency_key='key1'` (2 rows) + unique key.
- Detection query returned 1 duplicate group.
- Direct index creation failed: `UNIQUE constraint failed`.
- After reconciliation (nulling later duplicates), index created successfully.
- Final index exists: yes.

## Rollback
- Drop index if needed: `DROP INDEX IF EXISTS idx_qd_print_idem;`
- Re-populate keys only from audit trail if required.
- No historical rows are deleted by this procedure.

## Known limitations
- Production data not inspected in this environment.
- Reconciliation is manual and must be reviewed before execution.