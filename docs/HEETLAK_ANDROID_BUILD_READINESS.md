# HEETLAK Android — Build Readiness

## 1. الحالة
- المشروع: Capacitor 9.2.1 في `android/`.
- معرّف التطبيق: `ly.heetlak.app` (namespace + applicationId).
- الإصدار: `versionCode 6` / `versionName "0.6.0"`.
- SDK: `minSdk 26`, `compileSdk 37`, `targetSdk 37`.
- Gradle wrapper: `9.8.2-all`، AGP `9.4.1`.
- `capacitor.config.json`: `webDir: www`، خلفية `#191724`، `allowMixedContent: false`، `webContentsDebuggingEnabled: false`.
- Manifest: `INTERNET`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `supportsRtl="true"`.

## 2. ما أُنجز فعلياً (2026-12-31)
تم تثبيت بيئة بناء مؤقتة في `/tmp` (JDK 21 + Android SDK: `platform-tools`, `platforms;android-37.0`, `build-tools;37.0.0`) بعد `npm ci`، ثم نُفّذ البناء الفعلي:

| البناء | الأمر | النتيجة |
|---|---|---|
| Debug APK | `./gradlew assembleDebug --no-daemon` | ناجح (`BUILD SUCCESSFUL in 4m 2s`)، 118 مهمة |
| Release APK (غير موقّع) | `./gradlew assembleRelease --no-daemon` | ناجح (`BUILD SUCCESSFUL in 4m 49s`) |
| Release AAB (غير موقّع) | `./gradlew bundleRelease --no-daemon` | ناجح (`BUILD SUCCESSFUL in 56s`) |

الملفات الناتجة (منسوخة إلى `dist/android/`):
- `heetlak-0.6.0-debug.apk` — 8.0 MB، موقّع بمفتاح debug من SDK.
- `heetlak-0.6.0-release.apk` — 4.4 MB، موقّع بمفتاح اختبار محلي (ليس مفتاح التوزيع).
- `heetlak-0.6.0-release-unsigned.apk` — 4.3 MB، غير موقّع.
- `heetlak-0.6.0-release.aab` — 4.8 MB، موقّع jarsigner بمفتاح اختبار محلي.
- بعد `npx cap sync android` أُعيد البناء والتحقق من أن الحزمة تحتوي `assets/public/mobile-shell.js` و`mobile-nav.js` المطابقين لـ`www/`.

فحوص تمت على الحزمة:
- `aapt2 dump badging`: `package name='ly.heetlak.app' versionCode='6' versionName='0.6.0'`, `targetSdkVersion:'37'`, `application-label:'هيتلك'`.
- `apksigner verify --print-certs`: توقيع V3 سليم (شهادة الاختبار المحلي، SHA-256 `0e86b21d...`).

## 3. التوقيع
- `android/app/build.gradle` لا يحتوي `signingConfig` تلقائي بعد؛ التوقيع يتم بأداة `apksigner` عبر `scripts/sign_android_release.sh`.
- السكربت يقرأ من متغيرات البيئة فقط: `HEETLAK_KEYSTORE_PATH`, `HEETLAK_KEYSTORE_PASSWORD`, `HEETLAK_KEY_ALIAS`, `HEETLAK_KEY_PASSWORD` (و`ANDROID_HOME`).
- مفتاح الاختبار المستخدم محفوظ في `/tmp` فقط وليس ضمن المستودع؛ **قبل التوزيع يجب إنشاء keystore خاص بالمالك والاحتفاظ به خارج Git** ثم إعادة التوقيع.
- سكربت التوقيع مُختبر على APK (نجح التحقق) وعلى AAB عبر `jarsigner` (يُشغَّل ضمن السكربت؛ نتيجة AAB الموقّع محلياً: انظر التقرير النهائي).

## 4. ما لم يُنجز
- **اختبار التثبيت والتشغيل على جهاز Android حقيقي**: لا جهاز/محاكي في هذه البيئة (`adb devices` غير متاح).
- اختبار Release APK الموقّع محلياً على جهاز.
- إعداد FCM (غير موجود `google-services.json`؛ الإشعارات المعتمدة حالياً داخل التطبيق/المتصفح).

## 5. خطوات إعادة البناء على جهاز مهيأ
```bash
npm ci
npm run sync            # build www + cap sync android
npm run apk:debug       # Debug APK
npm run apk:release     # Release APK (unsigned)
(cd android && ./gradlew bundleRelease)
export HEETLAK_KEYSTORE_PATH=... HEETLAK_KEYSTORE_PASSWORD=... HEETLAK_KEY_ALIAS=... HEETLAK_KEY_PASSWORD=... ANDROID_HOME=...
bash scripts/sign_android_release.sh
```

## 6. الخلاصة
Android: **Debug APK وRelease APK/AAB مبنية فعلياً**، توقيع release محلي مُتحقق منه؛ يتبقى التوقيع بمفتاح المالك واختبار التثبيت على جهاز حقيقي.
