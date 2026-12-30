# HEETLAK CONTROL — لوحة التحكم والخادم

هذا المستودع مخصص للوحة تحكم هيتلك وواجهة الخادم فقط:
Cloudflare Worker واحد (`panel/worker.js`) + قاعدة D1 + واجهة الإدارة (`panel/public/`).
تطبيق العميل/المندوب/التاجر وبناء أندرويد في مستودع منفصل: https://github.com/bassemlibya/heetlak-app

## البنية

| المسار | الدور |
| --- | --- |
| `panel/` | Worker والوحدات (`identity.js`, `account.js`, `commerce.js`, `merchant.js`, `business.js`, `liveops.js`, `smart.js`, `comm.js`, `push.js`, `fcm.js`, `appcheck.js`) وواجهة الإدارة |
| `panel/public/` | أصول لوحة الإدارة وواجهة العميل المخدومة من نفس الـ Worker (`/customer/`) |
| `sites.manifest.json` | بيان النشر على Freebuff Sites |
| `panel/wrangler.production.toml` / `wrangler.staging.toml` | إعدادات Cloudflare Workers (D1) |
| `tests/merchant-otp.test.mjs` | اختبارات الخادم (SQLite عبر `node:sqlite`) |
| `docs/OPEN_SOURCE_INTEGRATION_REPORT.md` | تقرير الدمج والتشغيل |

## النشر

- الإنتاج الحالي عبر Freebuff Sites: الموقع `heetlak-control` (المعاينة والإنتاج). انشر من `sites.manifest.json`.
- نشر Cloudflare Workers عبر GitHub Actions يدوي فقط (`workflow_dispatch`) بعد ضبط `CLOUDFLARE_API_TOKEN` و`CLOUDFLARE_ACCOUNT_ID`.

التفاصيل في `panel/README.md` و`DEPLOYMENT.md`.
