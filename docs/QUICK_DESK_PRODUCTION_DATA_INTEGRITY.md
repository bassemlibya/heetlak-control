# HAOMA Quick Desk — Production Data Integrity (1.0.0)

## Status
- Wrangler authentication: NOT AVAILABLE in this environment.
- Production D1 inspection: NOT PERFORMED.
- No production records were read, updated, deleted, or migrated.

## Read-only command set for authorized operator
```
# 1. Confirm identity
npx wrangler whoami

# 2. List D1 databases and identify production DB
npx wrangler d1 list

# 3. Inspect print log schema
npx wrangler d1 execute <DB_NAME> --remote --command \
"SELECT sql FROM sqlite_master WHERE type='table' AND name='smart_shopper_print_logs';"

# 4. Inspect indexes
npx wrangler d1 execute <DB_NAME> --remote --command \
"SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='smart_shopper_print_logs';"

# 5. Count records
npx wrangler d1 execute <DB_NAME> --remote --command \
"SELECT COUNT(*) AS total, COUNT(idempotency_key) AS non_null_keys FROM smart_shopper_print_logs;"

# 6. Duplicate non-null keys
npx wrangler d1 execute <DB_NAME> --remote --command \
"SELECT idempotency_key, COUNT(*) AS c FROM smart_shopper_print_logs WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING c > 1;"

# 7. Affected records
npx wrangler d1 execute <DB_NAME> --remote --command \
"SELECT id, order_id, printed_by, printed_at, idempotency_key FROM smart_shopper_print_logs WHERE idempotency_key IN (SELECT idempotency_key FROM smart_shopper_print_logs WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING COUNT(*) > 1) ORDER BY idempotency_key, printed_at, id;"
```

## Reconciliation plan (approval required)
For each duplicate group:
- Keep the earliest `printed_at` (tie-break by smallest `id`).
- Set `idempotency_key = NULL` for later rows (preserve history).
- Re-run duplicate query; must return 0 groups.
- Create index:
```
CREATE UNIQUE INDEX IF NOT EXISTS idx_qd_print_idem
ON smart_shopper_print_logs(idempotency_key)
WHERE idempotency_key IS NOT NULL;
```

## Findings
- Total records inspected: 0 (no access).
- Duplicate groups: unknown.
- Affected records: unknown.
- Existing index status: unknown.

No production mutation performed.