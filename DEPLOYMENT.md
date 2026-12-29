# HEETLAK Production Deployment

## Production
- Worker: `heetlak-control`
- Domains: https://admin.haoma.ly, https://heetlak.haoma.ly
- Database: Cloudflare D1 `heetlak-control-prod` (73debe42-594c-449e-8ea7-2c2ffc4500a9)
- Source: GitHub `bassemlibya/heetlak-control` (branch `main`)

## Deploy
```bash
cd panel
npx wrangler deploy --config wrangler.production.toml
```
Or push to `main` to trigger GitHub Actions.

## Rollback
1. Revert code: `git revert <commit>` and push, or redeploy previous tag `v1.0.0`.
2. Restore database from backup SQL if needed.
3. Re-run smoke tests: `/api/status`, `/api/catalog`.

## Secrets
Set via Wrangler secrets: `RESEND_API_KEY`, `RESALA_API_KEY`, `FIREBASE_SERVICE_ACCOUNT` (Firebase service account JSON for FCM push; see docs/FIREBASE.md).

## Firebase (free tier)

- Push notifications: Cloudflare Worker sends FCM HTTP v1 messages to Android devices registered by the apps. See `docs/FIREBASE.md`.
- Android app: place `google-services.json` in `android/app/` before building. Without it the build still works but push, Analytics and Crashlytics stay off.
- App Distribution: manual GitHub workflow `Firebase App Distribution` (needs `FIREBASE_SERVICE_ACCOUNT` and `FIREBASE_ANDROID_APP_ID` repo secrets).