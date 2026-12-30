# HEETLAK CONTROL — Deployment

## Production (Freebuff Sites)
- Site: `heetlak-control` (siteId `3f6c1a52-8b7e-4b1e-9d2a-5c4e7f9a1b20`)
- Preview: https://heetlak-control-cnz6lh-preview.freebuff.site
- Production: https://heetlak-control-cnz6lh.freebuff.site
- Manifest: `sites.manifest.json` (entrypoint `./panel/worker.js`, assets `./panel/public`)
- Database: D1 binding `DB` (separate for preview and production)

Deploy from the project root with the Sites tool: deploy to preview, check it, then deploy to production and publish.

## Cloudflare Workers (manual)
```bash
cd panel
npx wrangler deploy --config wrangler.production.toml
```
This path uses the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` GitHub secrets. The workflow runs only by manual dispatch.

## Rollback
1. Revert the commit on `main` and push, or redeploy the previous Freebuff Sites deployment.
2. Restore the database from backup SQL if needed (not part of normal deploys).

## Secrets
Set in Sites → Secrets / Wrangler secrets: `RESEND_API_KEY`, `RESALA_API_KEY`, `MIGRATION_TOKEN`.
