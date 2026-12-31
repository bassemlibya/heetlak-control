# HEETLAK iOS — Build Readiness

## 1. الحالة الحالية
- **لا يوجد مجلد `ios/` في المستودع.** التطبيق الحالي هو Capacitor Android + ويب، ولم يُضف هدف iOS بعد.
- `capacitor.config.json` يحتوي `appId: ly.heetlak.app` و`appName: هيتلك` و`webDir: www`، وهي صالحة لتوليد مشروع iOS.
- لا يمكن توليد أو بناء iOS من بيئة Linux هنا: يتطلب macOS + Xcode + CocoaPods + حساب Apple.

## 2. خطوات التجهيز على Mac
```bash
npm ci
npx cap add ios
npx cap sync ios
npx cap open ios
```
- في Xcode:
  - Bundle Identifier: `ly.heetlak.app`
  - Deployment Target: حسب أدنى إصدار يدعمه Capacitor 9 (عادة iOS 14+؛ يُقرأ من Podfile الناتج).
  - Signing & Capabilities: Team + Provisioning Profile (تلقائي أو يدوي).
  - أضف `NSLocationWhenInUseUsageDescription` في `Info.plist` (الموقع للتوصيل).
  - إن فُعّلت الصور من الكاميرا: `NSCameraUsageDescription`، وللوصفات: `NSPhotoLibraryUsageDescription`.
  - Push: أضف capability `Push Notifications` و`aps-environment` عند الحاجة لـ APNs.

## 3. البناء والتوزيع
- Simulator: `npx cap run ios` أو من Xcode.
- جهاز حقيقي: يحتاج فريق توقيع وU DIDs/provisioning.
- Archive → Distribute App للحصول على IPA أو رفعه إلى TestFlight/App Store (يتطلب حساب Apple Developer).
- لا تُخزَّن الشهادات أو ملفات `.p12` أو `ExportOptions.plist` في Git.

## 4. الوضع في هذه المرحلة
- **لم يُولَّد Archive/IPA ولم يُختبر Simulator** لعدم توفر Mac/Xcode.
- كود الويب `www/` هو نفسه المستخدم في Android، وقد اجتاز البناء وفحص الواجهة في متصفح فعلي (انظر `docs/HEETLAK_MOBILE_TEST_RESULTS.md`).

## 5. الخلاصة
المصادر جاهزة للنقل إلى Capacitor iOS. الإنشاء والتوقيع والبناء يجب أن تُنفّذ على جهاز Apple؛ لا يجوز اعتبار iOS مبنيّاً قبل ذلك.
