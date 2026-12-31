# HEETLAK — Restaurant Unified Implementation (1.0)

## 1. نظرة عامة
تم البدء بتنفيذ منظومة تشغيل المطاعم داخل HEETLAK:

- حساب واحد لمسؤول المطعم.
- لا يوجد دور كاشير أو موظف مطبخ.
- حد أقصى 3 جلسات نشطة لكل حساب مسؤول مطعم.
- واجهة telefon (mobile) موجودة ضمن تطبيق HEETLAK atual.
- برنامج Windows Desktop (Python + PySide6) كهيكل أولي.
- الخادم هو المصدر النهائي للبيانات.

## 2. التغييرات الخلفية (Backend)
- `panel/identity.js`: إضافة `isRestaurantOperator`, `listSessions`, `revokeSession`.
- `createSession`: رفض إنشاء جلسة رابعة لمسؤول المطعم (إرجاع null).
- `panel/worker.js`: معالجة `session_limit` عند تسجيل الدخول.
- نقاط نهاية جلسات:
  - GET `/api/auth/sessions`
  - POST `/api/auth/sessions/:id/revoke`

## 3. Windows Desktop (Python)
مجلد `restaurant_desktop/`:
- `main.py`
- `requirements.txt`
- `config/settings.py`
- `services/api.py`
- `ui/main_window.py`
- `pages/` (Home, Orders, Menu, Reports, Settings)

هذا هيكل أولي. يتطلب تثبيت PySide6 وربط الواجهات بالخادم.

## 4. الاختبارات
- Merchant OTP: 56 passed, 0 failed.
- Quick Desk: 28 passed, 0 failed.
- Build/worker dry-run: passed earlier.

## 5. القيود
- لا تنشر إلى Production.
- لا تغيّر D1 production.
- لا تغيّر DNS/Cloudflare.
- لا تعدل HAOMA Quick Desk 1.0.0.

## 6. المتبقي
- إكمال واجهة mobile restaurant (5 تبويبات).
- ربط Desktop بالخادم (تسجيل دخول، جلسات، طلبات، منيو، تقارير).
- اختبار 3 جلسات متزامنة.
- بناء EXE/MSI.
- اختبارات E2E.