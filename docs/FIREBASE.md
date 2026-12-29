# Firebase (free tier) — HEETLAK

HEETLAK keeps Cloudflare Worker + D1 as the source of truth. Firebase is used only for free device services: push notifications, analytics, crash reports and app distribution.

## 1. Push notifications (Cloudflare Messaging — FCM HTTP v1)

Flow: Android app gets an FCM token from the Capacitor PushNotifications plugin → sends it to `POST /api/devices/register` → the Worker stores it in D1 table `device_tokens` → every `notify()` call (new order, status change, courier assigned, payment, refund…) also sends a high-priority FCM push.

### Server (Worker)
1. Firebase console → Project settings → Service accounts → **Generate new private key**. You get a JSON file.
2. Save its content as a Worker secret named `FIREBASE_SERVICE_ACCOUNT` (Project settings → Secrets). Do not commit this file.
3. Optional secret `FIREBASE_PROJECT_ID` if the project id differs from the JSON.
4. Deploy the Worker. Test with `POST /api/admin/push/test` `{ "user_id": "...", "title": "...", "body": "..." }` or the card in `#/settings`.

Endpoints:
- `POST /api/devices/register` (user session) — body `{token, platform: "android", app: "heetlak"}`
- `POST /api/devices/unregister` (user session) — body `{token}`
- `GET /api/admin/devices` — registered devices and whether push is configured
- `POST /api/admin/push/test` — send a test push to one user

### Android app (customer/driver)
1. Firebase console → add Android app with package `ly.heetlak.app` → download `google-services.json` → put it in `android/app/google-services.json`.
2. `npm install` then `npm run sync` (regenerates `android/capacitor.settings.gradle` with `@capacitor/push-notifications`).
3. Build as usual (`npm run apk:debug` or release from Android Studio).

The in-app script in `index.html` asks for notification permission, gets the FCM token and registers it automatically after the user is signed in (the call uses the session cookie).

## 2. Analytics (free, unlimited events)
Adding `google-services.json` plus `firebase-analytics` (already in `android/app/build.gradle`) turns on automatic screen/session tracking in Firebase console. No extra code is required for the default events.

## 3. Crashlytics (free)
The Crashlytics Gradle plugin and SDK are already added and applied when `google-services.json` exists. Crash reports appear in Firebase console → Crashlytics. Release builds need the mapping file upload (enabled by default with the plugin).

## 4. Remote Config (free)
`firebase-config` is included in the Android build. It can be used later for feature flags and force-update banners. Nothing reads it yet.

## 5. App Distribution (free)
Manual workflow `.github/workflows/firebase-distribute.yml` builds the debug APK and uploads it to Firebase App Distribution testers. Add repository secrets:
- `FIREBASE_SERVICE_ACCOUNT` — same service account JSON
- `FIREBASE_ANDROID_APP_ID` — the Android app id from Firebase project settings (looks like `1:123...:android:abc...`)

## 6. What stays on Cloudflare
Auth (identity sessions), orders, wallet, D1 data and the admin panel stay on Cloudflare Worker + D1. Firestore, Firebase Auth and Cloud Functions are not needed and would duplicate the backend; the app only uses Firebase device services.
