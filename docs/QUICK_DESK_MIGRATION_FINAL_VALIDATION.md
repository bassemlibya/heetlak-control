# HAOMA Quick Desk — Migration Final Validation (1.0.0)

## Representative test (local SQLite)
Tested on a temporary database with duplicate and unique keys.

Results:
- Existing records remained intact.
- Duplicate detection query returned 1 group.
- Direct unique index creation failed before reconciliation.
- Reconciliation kept earliest row and nulled later duplicate key.
- After reconciliation, 0 duplicate groups.
- Unique index created successfully.
- Re-running migration statements did not corrupt schema (IF NOT EXISTS / idempotent alters).

## Null key handling
- Rows with NULL `idempotency_key` are excluded from the partial unique index.
- Historical rows without keys remain valid.

## Determinism
- Keep earliest `printed_at`, tie-break by smallest `id`.
- No row deletion.

## Rollback
```
DROP INDEX IF EXISTS idx_qd_print_idem;
```
No historical row is deleted by rollback.

## Production status
No production migration executed.