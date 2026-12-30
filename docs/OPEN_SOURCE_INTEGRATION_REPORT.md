# HEETLAK — تقرير دمج المصادر المفتوحة والتحسينات

التاريخ: 2026-12-30
الفرع: `integration/opensource-upgrade-20261230-1323`
التزام التنفيذ: `1fb05e01ef6c4419b7b476e26e378fd66e8ad540`
الأساس (HEAD قبل التعديل): `e96f86941fddf67ddf1428821e5b48b6eace8d47`
فرع النسخة الاحتياطية: `backup/pre-opensource-integration-20261230-1323`
وسم النسخة الاحتياطية: `backup-pre-opensource-20261230-1323`

## 1. النسخة الاحتياطية والاستعادة

تم إنشاء نسخة احتياطية والتحقق منها قبل التعديل:

| العنصر | المسار / القيمة |
| --- | --- |
| Git bundle كامل | `backups/heetlak-git-20261230-1323.bundle` (تم التحقق: `The bundle records a complete history`) |
| أرشيف الشجرة مع التعديلات غير الملتزمة | `backups/heetlak-worktree-20261230-1323.tgz` (414 ملفاً) |
| فرع احتياطي | `backup/pre-opensource-integration-20261230-1323` |
| وسم احتياطي | `backup-pre-opensource-20261230-1323` |
| لقطة SQL سابقة | `backups/heetlak-control-prod-20261229.sql` (موجودة مسبقاً، لم تُمس) |

الاستعادة:

```bash
# استعادة الشجرة غير الملتزمة إلى مجلد مؤقت
mkdir -p /tmp/heetlak-restore && tar -xzf backups/heetlak-worktree-20261230-1323.tgz -C /tmp/heetlak-restore

# أو التحقق من المستودع الكامل
git clone backups/heetlak-git-20261230-1323.bundle /tmp/heetlak-restore-repo
git -C /tmp/heetlak-restore-repo checkout backup/pre-opensource-integration-20261230-1323
```

لم يتم حذف أي فرع أو وسم، ولم يُعد كتابة التاريخ، ولم يتم دفع (push) أي شيء.

## 2. التدقيق الفعلي للمشروع

الواقع الفعلي يختلف عن افتراضات الوثيقة:

- التطبيق الحالي **ليس React Native / Expo / TypeScript**. هو تطبيق ويب عربي/إنجليزي (RTL/LTR) داخل `src/index.html` وملفات JS مساعدة، ويُحزم لأندرويد بواسطة Capacitor 9 (`android/`، `www/`).
- الواجهة الخلفية: Cloudflare Worker واحد في `panel/worker.js` + قاعدة D1، مع وحدات `identity.js` (مصادقة وRBAC وسجلات تدقيق)، `account.js` (مركز الحساب والطلبات)، `commerce.js` (الكتالوج والطلبات والإشعارات والمحفظة والتسوية)، `business.js` (الأنشطة والمتسوق الذكي إدارياً)، `smart.js` (المتسوق الذكي للعميل والمندوب)، `liveops.js` (مركز القيادة)، `comm.js` (التواصل)، `push.js`، `fcm.js`، `appcheck.js`.
- لوحة التحكم: SPA في `panel/public/` (إدارة فقط، جلسة `hc_sid`).
- تطبيق الجوال يستدعي واجهات `/api/auth/*` و`/api/account/*` و`/api/driver/*` و`/api/merchant/*` عند ضبط `API_BASE`.

الميزات الموجودة فعلاً: تسجيل/دخول/OTP، أدوار وصلاحيات (26 صلاحية)، طلبات بأسعار من الخادم، دورة حالات كاملة (`pending → confirmed → preparing → out_for_delivery → delivered/cancelled`)، إشعارات داخلية + Web Push + FCM، محفظة واسترداد، كوبونات، تقييمات، تذاكر دعم، تعيين مناديب وتتبع، settlements، طلبات المتسوق الذكي، لوحة إدارة.

الفجوات والأخطاء المكتشفة:

1. لا توجد واجهة/صلاحيات تشغيلية للتاجر: كانت مسارات `/api/merchant/orders` و`/api/merchant/store` تعتمد فقط على مالك النشاط وبدون تحقق من صلاحيات الموظفين، رغم وجود جدول `business_members` وRBAC في `identity.js`.
2. المندوب كان يستطيع قراءة الطلبات المسندة فقط (`GET /api/driver/orders`) دون أي إجراء تسليم من التطبيق؛ والتسليم كان إدارياً فقط.
3. `GET /api/driver/orders` كان يعيد `SELECT *` من `customer_orders`، وبالتالي كان **يكشف `delivery_otp` للمندوب** إن وُجد.
4. `GET /api/account/orders` كان يعيد صف الطلب كاملاً بما فيه `delivery_otp` في القائمة، وليس فقط في التفاصيل وحالة "في الطريق".
5. إجراء `action: 'otp'` في `adminOrderAction` كان يستخدم `const ts` قبل تعريفه (خطأ TDZ) عند استدعائه من الإدارة.
6. لا يوجد تحقق OTP تلقائي عند الانتقال إلى "في الطريق" ولا قفل بعد المحاولات الخاطئة.
7. الوثيقة تفترض نسب 12% و85%، بينما القيم الافتراضية في الكود 10% و80% (قابلة للضبط في `app_settings`). لم أغيّر النسب المالية لأن الوثيقة نفسها تمنع تغيير القواعد المالية دون تفويض صريح؛ القيم الفعلية المنطبقة هي القيم المخزنة في إعدادات كل بيئة.

## 3. بحث مشاريع GitHub (20 مرشحاً)

تم التحقق عبر GitHub API في 2026-12-30. "غير مُتحقق" تعني أن البحث لم يثبت مستودعاً مطابقاً، وليس أن المشروع غير موجود.

| # | المشروع | المستودع | الترخيص | اللغة/الإطار | آخر تحديث | الحالة والقرار |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Delivery Plus | `Delivery-Plus0/delivery-plus` | MIT | TypeScript / NestJS | 2026-12-26 | مُتحقق؛ لم يُدمج (خلفية NestJS منفصلة بلا تطبيق جوال) |
| 2 | Enatega Multi-Vendor | `enatega/food-delivery-multivendor` | MIT | TypeScript / React Native | 2026-11-11 | مُتحقق؛ **مُختار**: أُعيد استخدام منطق شريط حالة الطلب |
| 3 | Shita Multi-Vendor | `ferasshita/Shita-Multivendor-Food-Delivery` | MIT | JavaScript / React Native | 2026-09-08 | مُتحقق؛ لم يُدمج (بنية React Native مختلفة عن Capacitor) |
| 4 | Rush33 Food Delivery | — | غير واضح | — | — | غير مُتحقق (لا مستودع موثوق مرخّص) |
| 5 | Laribright Food Delivery | `laribright/laribright` (غير مؤكد) | غير محدد | — | — | غير مُتحقق |
| 6 | FooDash | `l92s/fooDash` (واقع معزز، ليس توصيلاً) | MIT | JavaScript | 2019-02-02 | غير مُتحقق كمشروع توصيل |
| 7 | Fleetbase Storefront | `fleetbase/storefront-app` و`fleetbase/storefront` | AGPL-3.0 | TypeScript / PHP | 2026-12-13 / 2026-12-28 | مُتحقق؛ لم يُدمج بسبب ترخيص AGPL |
| 8 | Nearby Shops | `NearbyShops/Nearby-Shops-Android-app` | GPL-3.0 | Java / Android | 2022-09-28 | مُتحقق؛ لم يُدمج بسبب GPL-3.0 |
| 9 | Ever On-Demand Commerce | `ever-co/demand` | AGPL-3.0 | TypeScript | 2026-12-30 | مُتحقق؛ لم يُدمج بسبب AGPL-3.0 |
| 10 | AMAR | — | — | — | — | غير مُتحقق |
| 11 | SwiftDeliver | — (نتائج غير ذات صلة) | — | — | — | غير مُتحقق |
| 12 | HyperLocal | — (الاسم عام؛ أقرب نتيجة Nearby Shops) | — | — | — | غير مُتحقق |
| 13 | FoodHub Compose | `furqanullah717/foodhub-compose` | Apache-2.0 | Kotlin / Compose | 2025-03-23 | مُتحقق؛ لم يُدمج (تطبيق Compose صغير) |
| 14 | FoodFlow | `JasonTM17/FoodDelivery_App` | MIT | TypeScript / NestJS + Next + Flutter | 2026-12-17 | مُتحقق؛ لم يُدمج (بنية مختلفة وغير ناضج) |
| 15 | Louis Food Delivery Solution | — | — | — | — | غير مُتحقق |
| 16 | ENJOY | — | — | — | — | غير مُتحقق |
| 17 | RestApp | — | — | — | — | غير مُتحقق (حد GitHub API) |
| 18 | FoodFlow Operations | — | — | — | — | غير مُتحقق |
| 19 | Django Multi-Vendor | — | — | — | — | غير مُتحقق (الاسم عام) |
| 20 | Fleetbase Navigator | `fleetbase/navigator-app` | AGPL-3.0 | TypeScript | 2026-12-13 | مُتحقق؛ لم يُدمج بسبب AGPL-3.0 |

ملاحظة: `web_search` لم يكن متاحاً أثناء العمل، فاعتمد البحث على GitHub Search/API. البحث عن #17–#19 توقف بحد المعدل غير المصادق.

## 4. الكود المفتوح المُعاد استخدامه فعلياً

| المصدر | الملف الأصلي | الترخيص | الوجهة في HEETLAK | التعديلات |
| --- | --- | --- | --- | --- |
| Enatega (`enatega/food-delivery-multivendor`) | `enatega-multivendor-app/src/components/OrderDetail/OrderStatusTimeline.js` | MIT | `src/order-timeline.js` (ويُنسخ إلى `www/`) | إزالة React Native/Expo؛ إبقاء حساب الخطوة النشطة، النسبة، موضع السكة، وتثبيت حالة الإلغاء؛ إضافة تسميات عربية/إنجليزية؛ استخدامه في `src/driver-ops.js` |

الإشعار الكامل بالترخيص في `THIRD_PARTY_NOTICES.md`. لم تُدمج أي تبعيات جديدة.

## 5. ما تم تنفيذه

### أ. صلاحيات الموظفين وواجهة التاجر (خادم + تطبيق)

- ملف جديد `panel/merchant.js` مركّب في `worker.js` قبل وحدة التجارة:
  - المصادقة بجلسة `hi_sid`، والوصول: مالك النشاط أو عضو نشط في `business_members` (مع مراعاة `start_at/end_at` و`store_id`).
  - مناصب: `owner, manager, branch_manager, order_operator, kitchen, inventory, accountant, support, employee` بصلاحيات افتراضية دقيقة ومخصّصة.
  - صلاحيات منفصلة: `orders.read/accept/reject/prepare/out`، `products.read/manage`، `inventory.manage`، `staff.read/manage`، `reports.read/invoices.read/finance.read`، `support.read/manage`.
  - مسارات: `GET /api/merchant/me`, `GET /api/merchant/store`, `GET /api/merchant/orders` (مع `queue=kitchen|new|active`)، `GET /api/merchant/orders/:id`، `POST /api/merchant/orders/:id/(accept|reject|prepare|out)`، `GET/POST/PUT/DELETE /api/merchant/staff`، `GET /api/merchant/products`، `PATCH /api/merchant/products/:id`، `GET /api/merchant/analytics`.
  - منع الوصول بين الأنشطة (404)، منع ترقية النفس أو إسناد `manager` إلا للمالك، حماية حساب المالك من التعديل/الإزالة، منع الموظف من تعديل الأسعار دون صلاحية، وعدم إرجاع `delivery_otp` للتاجر.
  - كل إضافة/تعديل/إزالة موظف وتعديل طلب/منتج تُسجَّل في `identity_audit`.
- تطبيق ويب: `src/merchant-ops.js` يضيف قسم "طلبات المتجر المباشرة" أعلى تبويب التاجر (قبول/رفض/بدء التجهيز/جاهز للاستلام) مع تحديث كل 20 ثانية.

### ب. تحقق تسليم OTP للمندوب

- `panel/commerce.js`:
  - أعمدة جديدة: `delivery_otp_attempts`, `delivery_otp_locked_until`، وإعداد `delivery_otp_required` (افتراضياً 0 حفاظاً على السلوك القائم).
  - عند تفعيل الإعداد أو عند إجراء الإدارة `otp`، يُنشأ رمز 6 أرقام ويُرسل للعميل في إشعار "في الطريق" ولا يظهر للتاجر ولا في قائمة المندوب.
  - مسار جديد `POST /api/driver/orders/:id/deliver` للمندوب المسند فقط، في حالة `out_for_delivery`، مع تحقق OTP وقفل 10 دقائق بعد 5 محاولات خاطئة، وحساب العمولة/نصيب المندوب على الخادم فقط عند التسليم.
  - `GET /api/driver/orders` أصبح يُخفي `delivery_otp` والمحاولات.
  - إصلاح خطأ TDZ في إجراء `otp` الإداري.
  - إضافة `delivery_otp_required` إلى إعدادات الإدارة `PUT /api/admin/settings`.
- `panel/account.js`: إظهار `delivery_otp` للعميل في تفاصيل الطلب فقط عندما تكون الحالة `out_for_delivery` وغير موثّق، وإخفاؤه من القوائم وبعد التسليم.
- تطبيق ويب: `src/driver-ops.js` يضيف قسم "توصيلاتي" أعلى تبويب المندوب: حالة الاتصال (متاح/غير متاح)، الطلبات المسندة، شريط تقدم الحالة (من الكود المُعاد استخدامه)، وإدخال رمز التسليم وتأكيده، مع تحديث دوري كل 15 ثانية.

### ج. الجوال والمالية

- لم تتغير قواعد العمولة/نصيب المندوب في الخادم؛ ما زالت تُحسب من `app_settings` عند التسليم فقط.
- المندوب لا يستطيع إرسال أسعار أو عمولات؛ الخادم يحسبها.
- لم يُغيَّر أي شيء في نظام الدفع أو الاسترداد أو المحفظة.

## 6. الملفات المُضافة والمُعدَّلة

جديدة:
- `panel/merchant.js`
- `src/order-timeline.js`, `src/driver-ops.js`, `src/merchant-ops.js` (ونسخها في `panel/public/customer/` و`www/` بعد البناء)
- `tests/merchant-otp.test.mjs`
- `THIRD_PARTY_NOTICES.md`, `docs/OPEN_SOURCE_INTEGRATION_REPORT.md`

مُعدَّلة:
- `panel/worker.js` (تركيب `merchant.js`)
- `panel/commerce.js` (OTP، مسار تسليم المندوب، إخفاء OTP، إعداد جديد)
- `panel/account.js` (إخفاء/إظهار OTP للعميل)
- `src/index.html` و`panel/public/customer/index.html` (وسوم السكربتات الجديدة)
- `www/*` (ناتج البناء)

## 7. نتائج الاختبارات

| الفحص | النتيجة |
| --- | --- |
| `node tests/merchant-otp.test.mjs` (SQLite حقيقي عبر `node:sqlite` مع محوّل D1) | **56 نجحت، 0 فشلت** |
| `node --check` على `panel/merchant.js`, `panel/worker.js`, `panel/commerce.js`, `panel/account.js`, `src/order-timeline.js`, `src/driver-ops.js`, `src/merchant-ops.js` | نجح |
| `node scripts/build.mjs` | نجح — `Built www/ (1126.8 KB) — syntax OK, offline assets only` |
| اختبار VM لواجهات العميل الجديدة (تحميل السكربتات، توليد HTML للمندوب والتاجر) | نجح: قسم المندوب يحتوي إدخال OTP وزر التأكيد وشريط الحالة؛ قسم التاجر يحتوي أزرار القبول والرفض |

سيناريوهات اختبار الخادم المغطاة: عزل الأنشطة، منع الوصول غير المصرح، صلاحيات الموظفين الافتراضية والمخصصة، منع ترقية المدير، إزالة الموظف، الطلبات المخزّنة على مستوى الفرع، انتقالات الحالة، إلزامية سبب الرفض، قفل الطلب المنتهي، إخفاء OTP عن التاجر والمندوب والقائمة، ظهوره للعميل في "في الطريق" فقط، رفض OTP الخاطئ، القفل بعد 5 محاولات، التسليم الصحيح، حساب العمولة 12% ونصيب المندوب 85% عند التسليم، والتحليلات.

**لم يُنفَّذ / غير متاح:**
- بناء APK أندرويد: لم يُشغَّل (يتطلب Android SDK/JDK ولم أتحقق من توفرهما في بيئة التنفيذ).
- بناء/تحقق iOS: غير متاح على بيئة Linux.
- اختبار المتصفح الحي / E2E عبر wrangler: لم يُشغَّل (لا توجد تبعيات wrangler مثبتة محلياً).

### النشر إلى الإنتاج (بعد تفويض المستخدم)

نُشر الموقع `heetlak-control` عبر Freebuff Sites بعد تحديث `sites.manifest.json` ليشمل كل الوحدات المستوردة (`business.js`, `liveops.js`, `smart.js`, `merchant.js`, `fcm.js`, `appcheck.js`):

| البيئة | العملية | النتيجة |
| --- | --- | --- |
| معاينة | `deploy-preview-20261230-opensource-1` | نجحت (`succeeded`) — https://heetlak-control-cnz6lh-preview.freebuff.site |
| إنتاج | `deploy-prod-20261230-opensource-1` | نجحت (`succeeded`) — https://heetlak-control-cnz6lh.freebuff.site |
| إنتاج | `publish-prod-20261230-opensource-1` | `published: true` |

فحوص ما بعد النشر على الإنتاج:
- `GET /api/status` → 200 (`{"hasAdmin":true,"authed":false,"admin":null}`).
- `GET /api/catalog` → 200.
- `GET /api/merchant/me` و`/api/merchant/orders` و`/api/driver/orders` و`/api/account/orders` بدون جلسة → 401 `unauthorized` (الحماية تعمل).
- `GET /` → 200 (لوحة التحكم)، و`/customer/merchant-ops.js` و`/customer/driver-ops.js` و`/customer/order-timeline.js` → 200 `text/javascript`.
- لم يُجرَّ تحقق بصري/تفاعلي في المتصفح لتطبيق العميل، ولا اختبار OTP حي على قاعدة الإنتاج (تجنباً لإنشاء بيانات اختبار في الإنتاج).
- لم يُدفع الفرع إلى `main`؛ الدفع إلى `main` يشغّل GitHub Actions لنشر Cloudflare على مسار منفصل (`wrangler.production.toml`) ولم يكن مفوضاً كتغيير في إعداد النشر.

## 8. المخاطر والقيود المتبقية

- ميزة OTP مفعّلة عبر الإعداد `delivery_otp_required=1` في `app_settings` (أو إجراء إدارة `otp`)؛ القيمة الافتراضية 0 للتوافق مع الاختبارات القائمة.
- نموذج "الفروع" في قاعدة البيانات قديم (`stores` منفصل عن `businesses`)؛ الطلبات الجديدة عادة تحمل معرّف النشاط في `store_id`، لذا موظف الفرع المقيّد بـ `store_id` من جدول `stores` يرى فقط الطلبات التي تحمل معرّف الفرع فعلاً.
- الوثيقة تطلب إعادة هيكلة إلى `src/app/core/features/...` وReact Native؛ لم يتم ذلك حفاظاً على البنية الحالية العاملة (Capacitor + Worker + D1).
- بعض المرشحين في قائمة العشرين بقوا غير مُتحققين بسبب عدم توفر البحث العام وحد معدل GitHub API.
- تعارض النسب الافتراضية 10/80 مع نص الوثيقة 12/85 قائم كما هو دون تغيير للقواعد المالية.

## 9. التراجع (Rollback)

```bash
# الرجوع إلى حالة ما قبل الدمج
git checkout backup/pre-opensource-integration-20261230-1323

# أو استعادة ملفات محددة
git checkout backup/pre-opensource-integration-20261230-1323 -- panel/worker.js panel/commerce.js panel/account.js src/index.html

# حذف الملفات الجديدة يدوياً إذا لزم
rm -f panel/merchant.js src/order-timeline.js src/driver-ops.js src/merchant-ops.js \
      panel/public/customer/order-timeline.js panel/public/customer/driver-ops.js panel/public/customer/merchant-ops.js
npm run build
```
