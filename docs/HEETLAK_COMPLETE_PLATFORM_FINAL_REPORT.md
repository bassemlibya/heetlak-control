# HEETLAK | هيتلك — تقرير التسليم النهائي للمنظومة الكاملة

- التاريخ: 2026-12-31
- الفرع: `feature/heetlak-mobile-role-ux`
- آخر Commit أساس: `035805dcb7ee3f04f034d98b2ad66ab03b76d789` ("Add 3-step progress indicator to Smart Shopper customer UI")
- حالة Git: جميع تغييرات هذه المرحلة **غير مُلتزمة (uncommitted)** — 118 ملفاً في `git status`، ولم يتم Push أو Tag أو Release.
- الإنتاج: **لم يُنشر أي شيء، ولم تُعدَّل Cloudflare أو DNS أو Worker أو D1 أو Secrets أو Bindings.** لم تُنشأ Worker/D1 جديدة، ولم تُلمس HAOMA أو HAOMA EDU أو Quick Desk.
- نقطة الاستعادة: `backups/mobile-pre-refactor-20261231/` (نسخة `src-www`, `android/`, bundle للمستودع، و`RESTORE.md`).

---

## 1. مصفوفة الحالة النهائية

| المنتج | المطلوب | الحالة الفعلية | الدليل |
|---|---|---|---|
| Backend (Worker + D1 + API) | API واحدة مستقرة | لم يُعدَّل في هذه المرحلة (حماية الإنتاج). اختبارات المنطق الموجودة ناجحة 4/4 | `tests/{quickdesk,merchant-otp,smartflow,price-engine}.test.mjs` |
| Admin Web (`admin.haoma.ly`) | لوحة تحكم مركزية | الموجود في `panel/public` لم يُهدم؛ الواجهة نُظّفت فقط بمزامنة `customer/index.html` مع تبويبات التطبيق. لم يُختبر على الإنتاج | `panel/public/` |
| Android | APK / AAB | **Debug APK + Release APK + Release AAB مبنية فعلياً** وتوقيع الاختبار المحلي مُتحقق منه. تثبيت على جهاز حقيقي: **لم يُختبر** | `dist/android/`, `docs/HEETLAK_ANDROID_BUILD_READINESS.md` |
| iOS | Archive / IPA | **لم يُبنَ**: لا يوجد `ios/` ولا macOS/Xcode | `docs/HEETLAK_IOS_BUILD_READINESS.md` |
| Supermarket Windows | EXE | الكود والواجهة والخدمة جاهزة ومُختبرة offscreen؛ **EXE غير مبني** (بيئة Linux) | `apps/supermarket/`, CI جاهز |
| Restaurant Windows | EXE | كما أعلاه | `apps/restaurant/` |
| Pharmacy Windows | EXE | كما أعلاه | `apps/pharmacy/` |
| Admin Windows | EXE | كما أعلاه | `apps/admin/` |
| Installer Windows | MSI/Setup | سكربت Inno Setup جاهز + CI جاهز؛ **لم يُبنَ** | `installer/HEETLAK-Desk-Suite.iss`, `.github/workflows/windows-desktop-build.yml` |
| Printing | UAT فعلي | قوالب 58mm/80mm مُختبرة برمجياً؛ **الطباعة الفعلية على طابعة حرارية غير مُختبرة** (لا Windows ولا طابعة) | `tests/test_desktop_printing.py` |
| Testing | تكامل وE2E | اختبارات وحدة وواجهة (offscreen) وبناء وفحص متصفح سابق؛ لا E2E على الإنتاج | انظر القسم 7 |

---

## 2. Backend & Infrastructure

- البنية الحالية محفوظة: Worker `heetlak-control`، D1 `heetlak-control-prod`، API والمصادقة والجلسات والصلاحيات الحالية.
- لم تُجرَ أي تعديلات على Worker أو D1 أو Bindings أو Secrets أو DNS في هذه المرحلة.
- اختبارات المنطق الحالية تعمل وتنجح:
  - `quickdesk.test.mjs` — ناجح
  - `merchant-otp.test.mjs` — ناجح
  - `smartflow.test.mjs` — ناجح
  - `price-engine.test.mjs` — ناجح
- قرارات مؤجلة إلى ما بعد موافقة صريحة (لأنها تمس الإنتاج): تدقيق شامل لجميع نقاط API على بيانات حقيقية، توحيد رسائل الأخطاء على مستوى Worker، ومراجعة أداء الاستعلامات.

---

## 3. الأدوار والصلاحيات

- تطبيق الهاتف يقرأ الدور من الخادم عبر `/api/auth/me` و`/api/merchant/me` ويحصر الواجهة حسب الدور:
  - `CUSTOMER` → عميل
  - `RESTAURANT_OWNER`/`RESTAURANT` → مطعم
  - `SUPERMARKET_OWNER`/`STORE_OWNER`/`MERCHANT` → سوبرماركت/متجر
  - `PHARMACY_OWNER` → صيدلية
  - `HOME_BUSINESS_OWNER` → عمل منزلي
  - `DRIVER` → مندوب
  - `ADMIN`/`SYSTEM_OWNER`/`ADMINISTRATOR`/`OPERATIONS_MANAGER`/`FINANCE_MANAGER`/`SUPPORT_AGENT` → إدارة
- لا يمكن للواجهة منح نفسها دوراً: مبدّل الأدوار التجريبي المعطّل أُزيل/حُصر.
- الأدوار الداخلية مثل `SUPPORT/OPS/FINANCE/ADMIN` تُعرض عبر واجهة الإدارة حسب صلاحيات الخادم.

---

## 4. تطبيق الهاتف — التبويبات النهائية

مصدر الحقيقة: `src/mobile-nav.js` (والمُضمَّن في `www/` و`panel/public/customer/`).

| الدور | التبويبات النهائية |
|---|---|
| Customer | الرئيسية · استكشف · طلباتي · حسابي (4) |
| Restaurant | الرئيسية · الطلبات · المنيو · الحساب (4) |
| Supermarket / Store | الطلبات · التجهيز · الحساب (3) |
| Home Business (Store) | الطلبات / المنتجات (يربط بـ`rp` حسب دعم API) · الحساب (3) |
| Pharmacy | الطلبات · المحادثات · الحساب (3) |
| Driver | الرئيسية والخريطة (`dhome`) · مهامي (`rj`) · المحفظة (`re` → `/api/driver/custody`) · حسابي (`me`) (4) |
| Admin | الإدارة · حسابي (2) |

ما أُنجز في واجهة الهاتف (تم التحقق منه سابقاً في هذه المرحلة):
- إعادة هيكلة `src/mobile-nav.js` و`src/mobile-shell.js` لتكون التبويبات مدفوعة بالدور القادم من الخادم.
- شاشات حقيقية مربوطة بـAPI: رئيسية المطعم، التجهيز، المحادثات، المنتجات، رئيسية المندوب، محفظة المندوب، وإبطال الجلسات.
- منع مبدّل الأدوار التجريبي، تحييد شاشة الدفع الوهمية، وإخفاء طلبات التاجر المحلية القديمة.
- إزالة البطاقات/الصفوف الوهمية من `src/index.html` و`panel/public/customer/index.html`.
- RTL عربي كامل، Bottom Navigation، حالات تحميل/خطأ، وعدم تكرار منطق API.
- Smart Shopper: حافظنا على التدفق الحالي ثلاثي الخطوات (المتجر → القائمة → المراجعة)، وواجهة الصيدلية تشمل رفع الوصفة والمحادثة دون استبدال دوائي آلي.

---

## 5. Admin Web Panel

- الموجود في `panel/public` (المُنشر على `admin.haoma.ly` حسب الإعداد الحالي؛ **لم ننشر**).
- الأقسام المتوفرة في الكود الحالي: `#/dashboard`، `#/orders` و`#/orders/:id`، مسارات `#/trust/*` (نظرة عامة، بلاغات، نزاعات وقرارات، سجل تدقيق)، `#/settings`، إضافة إلى واجهات المستخدمين والأنشطة والصلاحيات الموجودة في `views-admin.js` و`app.js`.
- التغيير في هذه المرحلة: حصر التعديل في ملف `panel/public/customer/index.html` لمزامنة واجهة الهاتف (وسوم السكربت، التسميات، `ROLE_MAP`، التبويبات) دون حذف أي قسم إداري.
- لم يتم إجراء تدقيق وظيفي كامل لكل قسم إداري مقابل الإنتاج؛ يوصى باختبار قبول على staging قبل أي نشر.
- الأقسام المطلوبة في المواصفة والموجودة أصلاً: المستخدمون، الأنشطة، الطلبات، المندوبون، المالية/المحافظ، الدعم/النزاعات، النظام/الصلاحيات. لا أقسام إدارية جديدة أُضيفت.

---

## 6. Windows Desktop Suite (Python + PySide6)

### البنية المشتركة
- `heetlak_desktop_core/` — Shared Core:
  - `api/client.py`: عميل API موحد، يلتقط كوكي `hi_sid` بعد تسجيل الدخول، ودوال الجلسات والتحليلات والتدقيق.
  - `credentials.py`: تخزين رمز الجلسة عبر Windows DPAPI على Windows فقط؛ على غير Windows لا يفعل شيئاً (آمن للاختبار).
  - `printing.py`: `PrinterManager` (Windows `win32print`) + `format_picking_list(order, items, paper)` بقوالب 58mm (32 حرفاً) و80mm (48 حرفاً).
  - `ui/desk.py`: نافذة `DeskWindow` مشتركة (تسجيل دخول، جلسة، RTL، تبويبات، جداول، حالات خطأ).
- التطبيقات الأربعة تستخدم نفس الحسابات والبيانات عبر API الحالية؛ لا قاعدة بيانات طلبات مستقلة، ولا أسرار في المستودع.

### التبويبات النهائية لكل تطبيق
| التطبيق | التبويبات |
|---|---|
| Supermarket Desk | الطلبات · التجهيز والتسعير · الطباعة والتسليم · الحساب (4) |
| Restaurant Desk | الرئيسية والتقارير · الطلبات · المنيو · الحساب (4) |
| Pharmacy Desk | الطلبات والوصفات · المحادثات والأسعار · المنتجات · الحساب (4) |
| Admin Desk | المستخدمون · الأنشطة · الطلبات · الصلاحيات · المؤشرات (5) |

### الوظائف المكتملة (مربوطة بخدمات حقيقية)
- **Supermarket**: قائمة طلبات Smart Shopper، فتح التفاصيل، قبول/رفض/بدء التجهيز، مراجعة الأصناف وحفظها، إرسال التقدير، إرسال السعر النهائي، اعتماد الجاهزية/التسليم، توليد قائمة تجهيز للطباعة 80mm (ومعاينة 58mm).
- **Restaurant**: الرئيسية والتحليلات (`/api/merchant/analytics`)، قبول/رفض/تحضير/جاهز/تسليم الطلبات، إدارة المنيو (إضافة/تعديل/توفر)، الحساب وإبطال الجلسات (حتى 3 جلسات متزامنة مفروضة من الخادم).
- **Pharmacy**: طلبات ووصفات Smart Shopper، تفاصيل الطلب، قبول/رفض، المحادثة مع العميل (`/message`)، مراجعة الأصناف والتوفر والسعر والبدائل اليدوية، تحديث المنتجات، الحساب.
- **Admin**: المستخدمون، الأنشطة (`/api/admin/stores`)، الطلبات (`/api/admin/orders`)، الأدوار والصلاحيات (`/api/roles`, `/api/permissions`)، المؤشرات.

### نتائج الاختبارات
- `tests/test_desktop_core.py` + `test_desktop_services.py`: 6 اختبارات ناجحة (قديم + محدث).
- `tests/test_desktop_printing.py`: 3 اختبارات ناجحة (عرض 58mm/80mm، المحتوى، حالة القائمة الفارغة).
- `tests/test_desktop_gui.py`: 4 اختبارات ناجحة — إنشاء نوافذ التطبيقات الأربعة فعلياً عبر `QT_QPA_PLATFORM=offscreen` مع `FakeApi` والتحقق من أسماء التبويبات، تعبئة الجداول، ومعاينة الطباعة، واستدعاءات الإجراءات (قبول، قبول صنف، رسالة، جلسات، إلخ).
- المجموع: **13/13 ناجح** (شغّلت على Linux مع PySide6 6.7.2 ومكتبات نظام مؤقتة في `/tmp`).
- ملاحظة: الواجهة رُئيت فقط في وضع offscreen (اختبار آلي)، ولم تُراجع بصرياً على Windows.

### اختيار تجريبي مهم
- `selected_row` في `ui/desk.py` يدعم الآن الاختيار عبر `selectionModel` إذا لم يكن `currentRow` مضبوطاً.

### EXE / Installer
- **لم يُبنَ أي EXE أو Installer** في هذه البيئة (Linux، PyInstaller لا يُنتج EXE لـWindows من Linux، ولا Wine).
- جهّزنا:
  - `scripts/build_windows_desktop.bat`: يثبّت المتطلبات، يشغّل اختبارات سطح المكتب، يبني أربعة ملفات EXE مستقلة (`--onefile --windowed`) في `dist\windows`.
  - `installer/HEETLAK-Desk-Suite.iss`: مثبّت Inno Setup 6 موحد للتطبيقات الأربعة (اختصارات قائمة ابدأ + سطح المكتب اختيارياً، دعم العربية/الإنجليزية).
  - `.github/workflows/windows-desktop-build.yml`: يدوي `workflow_dispatch` على `windows-latest` يبني EXE + Setup ويرفعهما كـArtifacts.
- هذه الملفات **غير مُتحقق منها بالتشغيل** لعدم توفر Windows/GitHub runner.

---

## 7. نتائج الاختبارات المجمّعة

| الاختبار | الأمر | النتيجة |
|---|---|---|
| بناء الويب + فحص الصياغة | `npm run build` | ناجح — `www/` 1314.5 KB، syntax OK |
| تنقل الهاتف | `node --test tests/mobile-nav.test.mjs` | 9/9 ناجح |
| Quick Desk | `node --test tests/quickdesk.test.mjs` | 1/1 ناجح |
| Merchant OTP | `node --test tests/merchant-otp.test.mjs` | 1/1 ناجح |
| Smart Flow | `node --test tests/smartflow.test.mjs` | 1/1 ناجح |
| Price Engine | `node --test tests/price-engine.test.mjs` | 1/1 ناجح |
| سطح المكتب (Core/Services/Printing/GUI) | `python3 -m unittest tests.test_desktop_core tests.test_desktop_services tests.test_desktop_printing tests.test_desktop_gui` | 13/13 ناجح (offscreen) |
| فحص متصفح لواجهات الأدوار | Playwright مع اعتراض API (سابق في هذه المرحلة) | نجح للزائر، المطعم، السوبرماركت، الصيدلية، المندوب؛ تبويبات صحيحة ولا نصوص وهمية |
| Gradle (بعد sync) | `npx cap sync android` ثم `./gradlew assembleDebug assembleRelease bundleRelease --no-daemon` | ناجح (1m 33s، 280 مهمة؛ البناء الأول Debug 4m 2s وRelease 4m 49s وAAB 56s) |
| توقيع APK | `scripts/sign_android_release.sh` + `apksigner verify` | ناجح (V3، شهادة اختبار محلية) |
| توقيع AAB | `jarsigner` ضمن السكربت | ناجح (self-signed، للاختبار المحلي فقط) |
| فحص الحزمة | `aapt2 dump badging` | `ly.heetlak.app`، 0.6.0 (6)، targetSdk 37، الاسم «هيتلك» |

اختبارات لم تُجرَ: E2E على API حقيقية/إنتاج، تثبيت APK على جهاز، تثبيت EXE/Setup على Windows، طباعة فعلية، بناء iOS.

---

## 8. نتائج Android (APK / AAB)

- بيئة البناء: JDK 21 محمول + Android SDK مؤقت في `/tmp` (غير دائم)، `npm ci` من lockfile، Gradle 9.8.2.
- النواتج في `dist/android/`:
  - `heetlak-0.6.0-debug.apk` — 8.0 MB — موقّع بمفتاح debug.
  - `heetlak-0.6.0-release.apk` — 4.4 MB — موقّع بمفتاح اختبار محلي (ليس مفتاح التوزيع).
  - `heetlak-0.6.0-release.aab` — 4.8 MB — موقّع `jarsigner` بمفتاح اختبار محلي.
  - `heetlak-0.6.0-release-unsigned.apk` — 4.3 MB — غير موقّع.
- **تنبيه**: مفتاح الاختبار في `/tmp` فقط وليس ضمن Git؛ يجب إنشاء keystore خاص بالمالك قبل النشر على Google Play، ثم إعادة تشغيل `scripts/sign_android_release.sh`.
- **لم يُختبر التثبيت** على جهاز Android حقيقي أو محاكي.

---

## 9. نتائج iOS (Archive / IPA)

- **لم يُنفَّذ أي بناء**: لا يوجد مجلد `ios/`، ولا macOS/Xcode/Provisioning.
- الجهوزية موثقة في `docs/HEETLAK_IOS_BUILD_READINESS.md` مع خطوات `cap add ios` و`Info.plist` والتوقيع.
- كود الويب `www/` المشترك اجتاز البناء والاختبار، لكن هذا لا يُعد بناء iOS.

---

## 10. حالة الطابعات

- `format_picking_list` ينتج قائمة تجهيز عربية/إنجليزية بعرض 80mm (48 حرفاً) و58mm (32 حرفاً)، واختباراته ناجحة (لا سطر يتجاوز العرض).
- توليد قائمة التجهيز من طلب Smart Shopper ومعاينتها في Supermarket Desk يعملان في اختبار offscreen.
- `PrinterManager` يستخدم `win32print` على Windows فقط؛ غير متاح هنا.
- **UAT الطباعة الفعلية على طابعة حرارية 80mm غير مُنفَّذ** (لا طابعة ولا Windows). المطلوب من المالك: تثبيت EXE على Windows، توصيل الطابعة، طباعة طلب Smart Shopper حقيقي، والتأكد من المحاذاة العربية.

---

## 11. الأخطاء والنواقص المتبقية

1. **iOS**: يحتاج Mac/Xcode وتوقيع Apple — لم يُبنَ.
2. **Windows EXE/Installer**: يحتاج تشغيل `.github/workflows/windows-desktop-build.yml` على GitHub (يتطلب Push/إذن) أو جهاز Windows — لم يُبنَ ولم يُختبر التثبيت.
3. **اختبار التثبيت Android**: لم يُثبَّت APK على جهاز/محاكي.
4. **مفتاح توقيع Android الحقيقي**: غير موجود؛ يجب إنشاؤه من المالك.
5. **UAT طابعة حرارية**: غير مُنفَّذ.
6. **اختبار الإنتاج**: لم يُجرَ أي اختبار على API/قاعدة الإنتاج (ممنوع في هذه المرحلة)؛ اختبارات الواجهة جرت باستجابات محاكاة وبفحص متصفح سابق.
7. **مزامنة أصول Android**: أُجري `npx cap sync android` ثم إعادة بناء Debug/Release/AAB (1m 33s، 280 مهمة)، وتم التحقق من أن APK يحتوي `assets/public/mobile-shell.js` و`mobile-nav.js` المطابقين لـ`www/`. يجب تكرار `npm run sync` بعد أي تعديل لاحق على `www/`.
8. **Admin panel**: يحتاج جولة قبول على staging لكل قسم (مستخدمون/أنشطة/طلبات/مندوبون/مالية/دعم/نظام)؛ لم يُعدّل منطق الإدارة في هذه المرحلة.
9. **ملفات الاختبار/السكربتات القديمة**: بعض سكربتات `scripts/test-*.py` وملفات `docs/HEETLAK_WINDOWS_PHASE2_*` قديمة/غير محدثة؛ لم تُحذف حفاظاً على عدم كسر اعتماديات محتملة.

---

## 12. Git

- الفرع: `feature/heetlak-mobile-role-ux`
- الأساس: `035805dcb7ee3f04f034d98b2ad66ab03b76d789`
- التغييرات: غير مُلتزمة (118 ملفاً معدّلاً/جديداً/محذوفاً في شجرة العمل)، **لم يتم Commit أو Push أو Tag أو Release**.
- ملفات جديدة بارزة: `docs/HEETLAK_COMPLETE_PLATFORM_FINAL_REPORT.md` (هذا التقرير)، `tests/test_desktop_gui.py`, `tests/test_desktop_printing.py`, `scripts/sign_android_release.sh`, `installer/HEETLAK-Desk-Suite.iss`, `dist/android/*`, وتحديث `scripts/build_windows_desktop.bat` و`.github/workflows/windows-desktop-build.yml` و`docs/HEETLAK_ANDROID_BUILD_READINESS.md` وتطبيقات/خدمات Windows.

## 13. الخلاصة

- **جاهز ومُتحقق منه فعلياً**: كود الهاتف (بناء، اختبارات، فحص أدوار)، اختبارات Backend المنطقية، كود سطح المكتب المشترك والتطبيقات الأربعة (13 اختباراً بما فيها واجهة offscreen)، بناء Android Debug/Release APK/AAB وتوقيعهما محلياً والتحقق من الحزم، سكربتات CI والتثبيت.
- **جاهز لكن غير مُنفَّذ هنا**: EXE/Setup لWindows (CI/Windows مطلوب)، تثبيت Android على جهاز، UAT الطابعة، اختبار staging.
- **غير ممكن في هذه البيئة**: iOS Archive/IPA (Mac مطلوب).
- لم يُنشر إلى Production ولم تُغيَّر بنيته؛ النشر قرار مستقل يحتاج موافقة صريحة.
