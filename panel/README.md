# HEETLAK CONTROL — لوحة التحكم

تطبيق ويب مستقل للوحة تحكم هيتلك: Cloudflare Worker + D1 + واجهة SPA بلا خطوة بناء.

## الهوية والروابط

- Freebuff Sites siteId: `3f6c1a52-8b7e-4b1e-9d2a-5c4e7f9a1b20`
- المعاينة: https://heetlak-control-cnz6lh-preview.freebuff.site
- الإنتاج: https://heetlak-control-cnz6lh.freebuff.site
- النطاق المخصص المستهدف: https://admin.haoma.ly
- قاعدة البيانات: D1 باسم `DB` (منفصلة بين المعاينة والإنتاج)
- بيان النشر: `../sites.manifest.json` (entrypoint: `./panel/worker.js`، assets: `./panel/public`، spa: true)

## الملفات

| الملف | الدور |
| --- | --- |
| `worker.js` | الخادم: `/api/status`, `/api/setup`, `/api/login`, `/api/logout`, `/api/panel`, `/api/actions`؛ مخطط D1 تلقائي؛ سجل تدقيق بسلسلة hash؛ ترويسات أمان |
| `commerce.js` | التجارة الحية: الكتالوج، الطلبات بتسعير الخادم، المندوبون، الإشعارات، الإعدادات، `/api/admin/*`، بناء حالة اللوحة من D1 |
| `public/index.html` | هيكل الصفحة وتحميل ملفات JS بالترتيب |
| `public/core.js` | الحالة، الثوابت ar/en، الأيقونات، التنسيق، API، الإشعارات |
| `public/views-auth.js` | شاشة التهيئة/الدخول والهيكل والقائمة |
| `public/views-orders.js` | النظرة العامة، الطلبات، تفاصيل الطلب، المدفوعات |
| `public/views-trust.js` | HEETLAK TRUST: الملخص، الموقع والتوقيت، البلاغات، التقييمات، النزاعات، ملف النزاع، التدقيق |
| `public/views-admin.js` | مراجعة المحتوى، الأنشطة، المستخدمون، الإعدادات |
| `public/app.js` | التوجيه (hash routes)، الإجراءات، الأحداث، التحديث التلقائي |
| `public/app.css` | التصميم (RTL/LTR، داكن/فاتح، استجابة) |
| `public/_headers` | ترويسات أمان لملفات الأصول على Cloudflare |
| `public/assets/fonts/` + `fonts.css` | خطا IBM Plex Sans Arabic وInter محليان |
| `wrangler.toml` | تشغيل محلي فقط |

## التشغيل المحلي

```bash
cd panel
npx wrangler dev --port 8787
```

- الموقع: `http://localhost:8787`
- قاعدة D1 المحلية في `panel/.wrangler/` (خارج Git). لحذف الحالة المحلية: أوقف الخادم ثم `rm -rf .wrangler`.

## النشر

من جذر المشروع، عبر أداة Sites أو لوحة Freebuff Sites، ببيان `sites.manifest.json`:

1. انشر إلى `preview` وتحقق من الرابط.
2. انشر إلى `production`، ثم تأكد أن `published` تساوي `true` (زر Publish).
3. أي تخزين جديد يلزم نشرًا جديدًا ليُربط.

## الأمان

- التهيئة الأول مرة فقط: `/api/setup` يعمل عندما لا يوجد أي مالك.
- كلمات المرور: PBKDF2-SHA256 مع 100000 تكرار وملح عشوائي 16 بايت (حد Cloudflare لـ PBKDF2 هو 100000).
- الجلسة: كوكي `hc_sid` بقيمة عشوائية 256 بت، يُخزَّن SHA-256 منها في D1؛ HttpOnly + SameSite=Strict + Secure على HTTPS، صلاحية 7 أيام.
- قفل الدخول: بعد 5 محاولات فاشلة لمدة 60 ثانية.
- فحص المصدر على POST: يُقبل `Sec-Fetch-Site: same-origin`، وإلا يجب تطابق الـ Origin/host مع الطلب؛ غير ذلك 403.
- كل إجراءات الحالة تُنفَّذ في `POST /api/actions` مع تحقق من الانتقالات، وتضيف حدث تدقيق.
- CSP صارمة في ترويسة الصفحة وفي `_headers`. قد يظهر في console خطأ حجب سكربت تحليلات Cloudflare التلقائي على نطاق `freebuff.site`، وهذا متوقع.

## ملاحظات

- كل بيانات اللوحة حقيقية من D1: طلبات تطبيق العميل، المتاجر، المنتجات، المندوبون، الإشعارات، الإعدادات.
- الأسعار والرسوم والعمولات تُحسب في الخادم؛ الإجماليات المُرسلة من العميل تُتجاهل.
- في نسخة المعاينة يوجد حساب اختبار أُنشئ أثناء فحص النشر؛ نسخة الإنتاج نظيفة وجاهزة لإنشاء حساب المالك الحقيقي أول مرة.

## هوية موحدة (Unified Identity) — Phase 1

جداول D1: `users`, `user_roles`, `roles`, `permissions`, `role_permissions`, `user_permissions`, `businesses`, `stores`, `business_members`, `invitations`, `role_assignments`, `identity_sessions`, `otp_codes`, `identity_audit`. الأدوار (8) والصلاحيات (26) تُزرع تلقائياً.

واجهات:
- `POST /api/auth/register` {phone,password,name,email?} → إنشاء حساب (CUSTOMER تلقائياً) + جلسة `hi_sid`
- `POST /api/auth/login` {phone,password}
- `POST /api/auth/logout`
- `POST /api/auth/send-otp` {phone} / `POST /api/auth/verify-phone` {phone,code}
- `GET /api/auth/me` → user + roles + permissions + activeRole
- `POST /api/auth/switch-role` {role}
- `GET /api/users?search=` / `GET /api/users/:id` (admin)
- `POST /api/users/:id/roles` {role,action:grant|revoke|suspend|resume,reason} (admin; revoke/suspend يبطل الجلسات)
- `GET /api/roles`, `GET /api/permissions`, `GET /api/roles/:code/permissions`, `PUT /api/roles/:code/permissions` (owner)
- `GET /api/businesses?search=`, `GET /api/businesses/:id`, `POST /api/businesses`, `PUT /api/businesses/:id` (admin)
- `GET /api/businesses/:id/stores`, `POST /api/businesses/:id/stores`, `PUT /api/stores/:id`
- `GET /api/businesses/:id/members`, `POST /api/businesses/:id/members`, `PUT /api/members/:id`, `DELETE /api/members/:id`
- `POST /api/invitations`, `GET /api/invitations?status=`, `POST /api/invitations/:id/accept`, `POST /api/invitations/:id/reject`
- `GET /api/me/businesses` (user session)
- `GET /api/audit?limit=` (admin)

الملف: `identity.js`.

## Communication Center (HAOMA MAIL)

- Route: `#/comm` (Communication) and `#/mail` (HAOMA MAIL corporate email).
- Inbound email: `POST /api/comm/inbound/email` (optional `x-comm-secret`).
- Cloudflare Email Routing: 8 addresses (admin, management, finance, legal, support, careers, sales, info) @haoma.ly route to the Worker's `email` handler, which stores messages in the workspace (tagged by mailbox).
- Outbound email: Resend (`RESEND_API_KEY`), from address defaults to `noreply@haoma.ly`; set `RESEND_FROM` to override.
- SMS: Resala (`RESALA_API_KEY` with admin/own scope). Requires a token with send permission.
- Mailboxes managed via `#/mail` (add/toggle/delete) stored in workspace JSON.
- Audit: all comm actions recorded in the trust audit hash-chain.

## Email events (Resend)

- `mail.js` sends bilingual (Arabic/English) customer emails through Resend (`RESEND_API_KEY`, optional `RESEND_FROM`, default `noreply@haoma.ly`).
- Events: `welcome`, `order_created`, `order_confirmed`, `order_preparing`, `order_out_for_delivery`, `order_delivered`, `order_cancelled`, `driver_assigned`, `payment_confirmed`, `payment_refunded`.
- Emails go to the customer's saved address only. If the customer has no email, or Resend is not configured, the order flow continues normally.
- Toggle via `PUT /api/admin/settings` with `email_events: { enabled: true, events: { order_created: false, ... } }`. All events are on by default.

## Live operations (SendOS-style)

Reference study only (no code copied; licenses differ, see project notes). Built on the existing Worker + D1, no backend replacement.

- `#/dispatch` — map-first Dispatch Center: live map (couriers, stores, orders, selected route), KPI strip, exception chips, dispatch queue with lifecycle actions, auto-assign, ranked manual candidates, courier capacity rail. Polls every 5s.
- `#/performance` — courier performance: availability, current load, delivered, on-time %, avg delivery time, cancel %, payouts, COD collected (1/7/14/30 days).
- `#/settlements` — financial settlements from delivered orders: merchant payouts, courier payouts (share, COD collected, net), platform net, pending review, refunds.
- `#/merchants` — merchant operations: open state, coordinates gap, active orders, delivered revenue, cancel/reject rate, avg acceptance and preparation minutes.

Endpoints (all require admin session `hc_sid`):
- `GET /api/admin/dispatch/board`
- `GET /api/admin/dispatch/candidates?order_id=`
- `POST /api/admin/orders/:id/auto-assign` (proximity tier + workload fairness; falls back to least loaded online courier)
- `GET /api/admin/exceptions`
- `GET /api/admin/drivers/performance?days=`
- `GET /api/admin/settlements?days=`
- `GET /api/admin/merchants/ops?days=`

Auto-assign logs `order_auto_assigned` in the identity audit log and uses the existing assignment flow (notifications + email).
