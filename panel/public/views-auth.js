'use strict';
/* HEETLAK CONTROL — auth views, app shell, routing labels */

function authView() {
  const setup = S.boot === 'setup';
  const f = S.form;
  const feats = [
    ['receipt', L('الطلبات والمدفوعات', 'Orders and payments')],
    ['shield', L('HEETLAK TRUST: البلاغات والنزاعات والتقييمات والموقع', 'HEETLAK TRUST: reports, disputes, ratings and location')],
    ['image', L('مراجعة الأيقونات والأغلفة والوصفات', 'Review icons, covers and prescriptions')],
    ['link', L('سجل تدقيق مركزي موقّع بسلسلة تحقق', 'Central audit log sealed with a hash chain')],
  ];
  const langBtn = `<button type="button" data-act="lang">${S.lang === 'ar' ? 'English' : 'العربية'}</button>`;
  const errBox = S.err ? `<div class="form-err" role="alert">${esc(S.err)}</div>` : '';
  let formHtml = '';
  if (setup) {
    formHtml = `<form class="auth-form" data-form="setup" novalidate>
      <label class="field"><span>${L('الاسم', 'Your name')}</span><input class="input" name="name" data-form-field="name" value="${esc(f.name || '')}" placeholder="${L('اسم المالك', 'Owner name')}" autocomplete="name"></label>
      <label class="field"><span>${L('البريد الإلكتروني', 'Email address')}</span><input class="input" type="email" dir="ltr" style="text-align:start" name="email" data-form-field="email" value="${esc(f.email || '')}" placeholder="owner@haoma.ly" autocomplete="username"></label>
      <label class="field"><span>${L('رقم الهاتف', 'Phone number')}</span><input class="input" type="tel" dir="ltr" style="text-align:start" name="phone" data-form-field="phone" value="${esc(f.phone || '')}" placeholder="09X XXX XXXX" autocomplete="tel"></label>
      <label class="field"><span>${L('كلمة المرور', 'Password')}</span><input class="input" type="password" name="password" data-form-field="password" placeholder="${L('8 أحرف على الأقل', 'At least 8 characters')}" autocomplete="new-password"></label>
      <label class="field"><span>${L('تأكيد كلمة المرور', 'Confirm password')}</span><input class="input" type="password" name="password2" data-form-field="password2" placeholder="••••••••" autocomplete="new-password"></label>
      <label class="switch" style="margin-top:-2px"><input type="checkbox" data-form-field="demo" ${f.demo !== false ? 'checked' : ''}> ${L('تحميل بيانات تجريبية للاستعراض', 'Load demo data for evaluation')}</label>
      ${errBox}
      <button class="btn primary lg" type="submit" ${S.busy ? 'disabled' : ''}>${icon('shield', 18)} ${L('إنشاء حساب المالك وبدء الاستخدام', 'Create owner account and start')}</button>
    </form>
    <p class="auth-note">${icon('lock', 14)} ${L('هذا هو الحساب الوحيد الذي يمكنه الدخول. احفظ كلمة المرور في مكان آمن.', 'This is the only account that can sign in. Keep the password safe.')}</p>`;
  } else {
    formHtml = `<form class="auth-form" data-form="login" novalidate>
      <label class="field"><span>${L('رقم الهاتف أو البريد الإلكتروني', 'Phone number or email')}</span><input class="input" type="text" dir="ltr" style="text-align:start" name="ident" data-form-field="ident" value="${esc(f.ident || '')}" placeholder="${L('أدخل رقم الهاتف أو البريد الإلكتروني', 'Enter phone number or email')}" autocomplete="username"></label>
      <label class="field"><span>${L('كلمة المرور', 'Password')}</span><input class="input" type="password" name="password" data-form-field="password" placeholder="••••••••" autocomplete="current-password"></label>
      ${errBox}
      <button class="btn primary lg" type="submit" ${S.busy ? 'disabled' : ''}>${icon('lock', 18)} ${L('تسجيل الدخول', 'Sign in')}</button>
    </form>
    <p class="auth-note">${icon('shield', 14)} ${L('جلسة آمنة عبر HTTPS — الدخول للمالك فقط.', 'Secure HTTPS session — owner access only.')}</p>`;
  }
  return `<div class="auth">
    <section class="auth-brand">
      <div class="brand-row">${logoSvg(46)}<div><b>HEETLAK</b><span>CONTROL</span></div></div>
      <div class="auth-hero">
        <h2>${L('لوحة التحكم الموحدة لهيتلك', 'The unified Heetlak control panel')}</h2>
        <p>${L('إدارة الطلبات والمدفوعات وثقة التسليم من مكان واحد، على نطاقكم haoma.ly.', 'Manage orders, payments and delivery trust in one place, on your haoma.ly domain.')}</p>
        <ul class="auth-feats">${feats.map((x) => `<li><span class="fic">${icon(x[0], 18)}</span><span>${esc(x[1])}</span></li>`).join('')}</ul>
      </div>
      <div class="auth-foot"><span class="dot"></span><span dir="ltr">admin.haoma.ly</span><span>·</span><span>HEETLAK CONTROL</span></div>
    </section>
    <section class="auth-panel">
      <div class="auth-lang">${langBtn}</div>
      <div class="auth-card">
        <div class="auth-logo-mobile">${logoSvg(40)}<div><b>HEETLAK</b><span>CONTROL</span></div></div>
        <h1>${setup ? L('تهيئة لوحة التحكم', 'Set up the control panel') : L('أهلاً بعودتك', 'Welcome back')}</h1>
        <p class="lead">${setup ? L('أنشئ حساب المالك الأول للوحة التحكم.', 'Create the first owner account for the control panel.') : L('سجّل الدخول لإدارة طلبات هيتلك والثقة والتسليم.', 'Sign in to manage Heetlak orders, trust and delivery.')}</p>
        ${formHtml}
      </div>
    </section>
  </div>`;
}

function bootErrorView() {
  return `<div class="boot-splash"><div class="auth-card" style="text-align:center">
    <div class="kpi-ic err" style="margin:0 auto 12px;width:48px;height:48px;border-radius:14px">${icon('alert', 24)}</div>
    <h1>${L('تعذر فتح اللوحة', 'Cannot open the panel')}</h1>
    <p class="muted" style="margin:8px 0 18px">${esc(S.err || L('خطأ غير معروف', 'Unknown error'))}</p>
    <button class="btn primary" data-act="retryBoot">${L('إعادة المحاولة', 'Retry')}</button>
  </div></div>`;
}

function pageMeta() {
  const r = S.route;
  if (r.page === 'dashboard') return [L('نظرة عامة', 'Overview'), L('ملخص أداء هيتلك والثقة والتسليم', 'Heetlak performance, trust and delivery')];
  if (r.page === 'orders') return r.sub ? [L(`الطلب #${r.sub}`, `Order #${r.sub}`), L('تفاصيل الطلب وتوثيق التسليم', 'Order details and delivery record')] : [L('الطلبات', 'Orders'), L('كل الطلبات والحالات والمدفوعات', 'All orders, statuses and payments')];
  if (r.page === 'payments') return [L('المدفوعات', 'Payments'), L('الإيصالات والاسترداد', 'Receipts and refunds')];
  if (r.page === 'paycenter') return [L('مركز الدفع', 'Payment center'), L('طرق الدفع وإعداداتها', 'Payment methods and settings')];
  if (r.page === 'livemap') return [L('HEETLAK LIVE', 'HEETLAK LIVE'), L('مركز العمليات الجغرافي والقيادة في الوقت الفعلي', 'Real-time operations & geolocation command center')];
  if (r.page === 'dispatch') return [L('مركز الإرسال', 'Dispatch center'), L('الخريطة، طابور الطلبات، إسناد المناديب، والاستثناءات', 'Map, order queue, courier assignment and exceptions')];
  if (r.page === 'performance') return [L('أداء المناديب', 'Courier performance'), L('الإنتاجية والالتزام بالوقت والمستحقات', 'Productivity, on-time rate and earnings')];
  if (r.page === 'settlements') return [L('التسويات المالية', 'Financial settlements'), L('مستحقات المتاجر والمناديب وصافي المنصة', 'Merchant and courier payouts and platform net')];
  if (r.page === 'merchants') return [L('عمليات المتاجر', 'Merchant operations'), L('الحالة وسرعة القبول والتجهيز والإلغاءات', 'Status, acceptance and preparation speed, cancellations')];
  if (r.page === 'trust') {
    const map = {
      overview: ['ملخص الثقة', 'Trust overview'], flags: ['الموقع والتوقيت', 'Location & time'], reports: ['البلاغات', 'Reports'],
      ratings: ['التقييمات', 'Ratings'], audit: ['سجل التدقيق', 'Audit log'],
      cases: [r.id ? 'نزاع / مراجعة' : 'النزاعات', r.id ? 'Dispute / review' : 'Disputes'],
    };
    const m = map[r.sub] || map.overview;
    return [L(m[0], m[1]), 'HEETLAK TRUST'];
  }
  if (r.page === 'reviews') return [L('مراجعة المحتوى', 'Content review'), L('الأيقونات والأغلفة والوصفات', 'Icons, covers and prescriptions')];
  if (r.page === 'businesses') return [L('إدارة الأنشطة التجارية', 'Business management'), L('المتاجر والأعمال المنزلية والمتسوق الذكي وطلبات الانضمام', 'Stores, home businesses, Smart Shopper and join requests')];
  if (r.page === 'products') return [L('المنتجات', 'Products'), L('إضافة وتعديل منتجات المتاجر والأسعار والمخزون', 'Add, edit, price and stock products')];
  if (r.page === 'users') return [L('المستخدمون والأدوار', 'Users & roles'), L('الحسابات وصلاحياتها', 'Accounts and permissions')];
  if (r.page === 'settings') return [L('الإعدادات', 'Settings'), L('العمولات والتوصيل وHEETLAK TRUST', 'Commission, delivery and HEETLAK TRUST')];
  if (r.page === 'campaigns') return [L('الحملات', 'Campaigns'), L('صورة Header الشاشة الرئيسية', 'Home header image')];
  if (r.page === 'comm') return [L('مركز المراسلات', 'Communication center'), L('البريد والإشعارات والقواعد', 'Email, notifications and rules')];
  if (r.page === 'mail') return [L('HAOMA MAIL', 'HAOMA MAIL'), L('البريد المؤسسي (Cloudflare + Resend)', 'Corporate email (Cloudflare + Resend)')];
  return [L('نظرة عامة', 'Overview'), ''];
}

function pageBody() {
  const r = S.route;
  if (r.page === 'orders') return pageOrders(r.sub);
  if (r.page === 'payments') return pagePayments();
  if (r.page === 'paycenter') return pagePaymentCenter();
  if (r.page === 'livemap') return pageLiveMap();
  if (r.page === 'dispatch') return pageDispatch();
  if (r.page === 'performance') return pagePerformance();
  if (r.page === 'settlements') return pageSettlements();
  if (r.page === 'merchants') return pageMerchants();
  if (r.page === 'trust') return pageTrust(r.sub || 'overview', r.id);
  if (r.page === 'reviews') return pageReviews();
  if (r.page === 'businesses') return pageBusinesses();
  if (r.page === 'products') return pageProducts();
  if (r.page === 'users') return pageUsers();
  if (r.page === 'settings') return pageSettings();
  if (r.page === 'campaigns') return pageCampaigns();
  if (r.page === 'comm') return pageComm();
  if (r.page === 'mail') { S.ui.commTab = S.ui.commTab || 'mailboxes'; loadCommMailboxes(); return pageComm(); }
  return pageDashboard();
}

function shell() {
  const meta = pageMeta();
  const stats = computeStats();
  const r = S.route;
  const active = r.page === 'trust' ? 'trust/' + (r.sub || 'overview') : r.page;
  const nav = [
    { label: L('الرئيسية', 'Main'), items: [{ key: 'dashboard', hash: '#/dashboard', ic: 'grid', label: L('نظرة عامة', 'Overview') }] },
    {
      label: L('العمليات', 'Operations'),
      items: [
        { key: 'dispatch', hash: '#/dispatch', ic: 'pin', label: L('مركز الإرسال', 'Dispatch center') },
        { key: 'orders', hash: '#/orders', ic: 'receipt', label: L('الطلبات', 'Orders'), badge: stats.active, bcls: '' },
        { key: 'performance', hash: '#/performance', ic: 'bike', label: L('أداء المناديب', 'Courier performance') },
        { key: 'settlements', hash: '#/settlements', ic: 'card', label: L('التسويات المالية', 'Financial settlements') },
        { key: 'merchants', hash: '#/merchants', ic: 'store', label: L('عمليات المتاجر', 'Merchant operations') },
        { key: 'payments', hash: '#/payments', ic: 'card', label: L('المدفوعات', 'Payments') },
        { key: 'paycenter', hash: '#/paycenter', ic: 'card', label: L('مركز الدفع', 'Payment center') },
        { key: 'livemap', hash: '#/livemap', ic: 'pin', label: L('HEETLAK LIVE', 'HEETLAK LIVE') },
      ],
    },
    {
      label: 'HEETLAK TRUST',
      items: [
        { key: 'trust/overview', hash: '#/trust/overview', ic: 'shield', label: L('ملخص الثقة', 'Trust overview') },
        { key: 'trust/flags', hash: '#/trust/flags', ic: 'pin', label: L('الموقع والتوقيت', 'Location & time'), badge: stats.geoFlags, bcls: '' },
        { key: 'trust/reports', hash: '#/trust/reports', ic: 'alert', label: L('البلاغات', 'Reports'), badge: stats.openReports, bcls: 'warn' },
        { key: 'trust/cases', hash: '#/trust/cases', ic: 'scale', label: L('النزاعات', 'Disputes'), badge: stats.openCases, bcls: 'err' },
        { key: 'trust/ratings', hash: '#/trust/ratings', ic: 'star', label: L('التقييمات', 'Ratings') },
        { key: 'trust/audit', hash: '#/trust/audit', ic: 'link', label: L('سجل التدقيق', 'Audit log') },
      ],
    },
    {
      label: L('الإدارة', 'Management'),
      items: [
        { key: 'reviews', hash: '#/reviews', ic: 'image', label: L('مراجعة المحتوى', 'Content review'), badge: stats.pendingReviews, bcls: 'warn' },
        { key: 'businesses', hash: '#/businesses', ic: 'store', label: L('إدارة الأنشطة', 'Business management') },
        { key: 'products', hash: '#/products', ic: 'bag', label: L('المنتجات', 'Products') },
        { key: 'users', hash: '#/users', ic: 'users', label: L('المستخدمون', 'Users') },
        { key: 'settings', hash: '#/settings', ic: 'gear', label: L('الإعدادات', 'Settings') },
        { key: 'campaigns', hash: '#/campaigns', ic: 'image', label: L('الحملات', 'Campaigns') },
        { key: 'comm', hash: '#/comm', ic: 'mail', label: L('مركز المراسلات', 'Communication') },
        { key: 'mail', hash: '#/mail', ic: 'mail', label: L('HAOMA MAIL', 'HAOMA MAIL') },
      ],
    },
  ];
  const groups = S.ui.groups || {};
  const navHtml = nav.map((g) => {
    const col = !!groups[g.label];
    const hasActive = g.items.some((it) => it.key === active);
    const open = !col || hasActive;
    return `<div class="nav-group ${open ? '' : 'collapsed'}"><button type="button" class="nav-label nav-toggle" data-act="toggleGroup" data-arg="${esc(g.label)}" aria-expanded="${open ? 'true' : 'false'}"><span>${esc(g.label)}</span>${icon('chev', 14, 'nav-chev' + (open ? ' down' : ''))}</button><div class="nav-items">${g.items.map((it) => `<a class="nav-item ${active === it.key ? 'active' : ''}" href="${it.hash}">${icon(it.ic, 18)}<span>${esc(it.label)}</span>${it.badge > 0 ? `<span class="badge ${it.bcls || ''} num">${it.badge}</span>` : ''}</a>`).join('')}</div></div>`;
  }).join('');
  const admin = S.admin || { name: 'Admin', email: '' };
  const initial = (admin.name || 'A').trim().charAt(0).toUpperCase();
  const demo = D().meta && D().meta.demo;
  const themeIcon = S.theme === 'dark' ? 'sun' : 'moon';
  const notifs = [];
  D().trust.reports.filter((x) => x.status === 'open' || x.status === 'under_review').slice(0, 5).forEach((x) => notifs.push({ ic: 'alert', cls: 'warn', text: L('بلاغ مفتوح', 'Open report') + ' · ' + reportType(x.type) + (x.orderId ? ' · #' + x.orderId : ''), hash: '#/trust/reports' }));
  D().trust.cases.filter((x) => x.status !== 'decided').slice(0, 5).forEach((x) => notifs.push({ ic: 'scale', cls: 'err', text: L('نزاع قيد المراجعة', 'Dispute pending') + (x.orderId ? ' · #' + x.orderId : ''), hash: '#/trust/cases' + (x.id ? '/' + x.id : '') }));
  const pendImg = D().reviews.images.filter((x) => x.st === 'pending').length;
  const pendRx = D().reviews.prescriptions.filter((x) => x.st === 'pending').length;
  if (pendImg) notifs.push({ ic: 'image', cls: 'warn', text: L(pendImg + ' صورة بانتظار المراجعة', pendImg + ' image(s) pending review'), hash: '#/reviews' });
  if (pendRx) notifs.push({ ic: 'pill', cls: 'warn', text: L(pendRx + ' وصفة بانتظار المراجعة', pendRx + ' prescription(s) pending review'), hash: '#/reviews' });
  if (stats.late) notifs.push({ ic: 'clock', cls: 'warn', text: L(stats.late + ' طلب متأخر', stats.late + ' late item(s)'), hash: '#/orders' });
  if (stats.geoFlags) notifs.push({ ic: 'pin', cls: 'warn', text: L(stats.geoFlags + ' إشارة موقع', stats.geoFlags + ' location flag(s)'), hash: '#/trust/flags' });
  const notifCount = notifs.length;
  return `<div class="app">
    <aside class="sidebar" aria-label="${esc(L('القائمة الرئيسية', 'Main navigation'))}">
      <div class="brand">${logoSvg(38)}<div class="brand-name"><b>HEETLAK</b><span>CONTROL</span></div><span class="brand-domain">haoma.ly</span></div>
      <nav class="nav">${navHtml}</nav>
      <div class="sidebar-foot">
        <div class="admin-card"><span class="avatar">${esc(initial)}</span><div style="min-width:0"><b>${esc(admin.name || '')}</b><span>${esc(admin.email || '')}</span></div></div>
        <button class="btn" data-act="logout">${icon('logout', 17)} ${L('تسجيل الخروج', 'Sign out')}</button>
      </div>
    </aside>
    <div class="scrim" data-act="menuClose"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn only-mobile" data-act="menuOpen" aria-label="${esc(L('القائمة', 'Menu'))}">${icon('menu', 21)}</button>
        <div class="tb-title"><h1>${esc(meta[0])}</h1><p>${esc(meta[1])}</p></div>
        <div class="tb-actions">
          ${demo ? `<span class="pill warn only-desktop">${L('بيانات تجريبية', 'Demo data')}</span>` : ''}
          <div class="gs" id="gsWrap">
            <div class="gs-input">${icon('search', 16)}<input id="gsInput" type="search" placeholder="${esc(L('بحث شامل…', 'Global search…'))}" value="${esc(S.ui.searchQ || '')}" data-gs-input autocomplete="off" aria-label="${esc(L('بحث شامل', 'Global search'))}"></div>
            <div class="gs-results" id="gsResults" ${S.ui.searchOpen && (S.ui.searchQ || '').trim().length >= 2 ? '' : 'hidden'}>${(S.ui.searchQ || '').trim().length >= 2 ? gsResultsHtml(S.ui.searchQ) : ''}</div>
          </div>
          <div class="menu-wrap">
            <button class="icon-btn" data-act="toggleNotif" aria-label="${esc(L('الإشعارات', 'Notifications'))}" title="${esc(L('الإشعارات', 'Notifications'))}">${icon('bell', 18)}${notifCount > 0 ? `<span class="dot-badge num">${notifCount}</span>` : ''}</button>
            ${S.ui.notifOpen ? `<div class="menu-panel notif-panel"><div class="menu-head">${L('مركز الإشعارات', 'Notifications')} <span class="muted num">${notifCount}</span></div>${notifs.length ? notifs.map((n) => `<a class="menu-item" href="${n.hash}"><span class="mi-ic ${n.cls}">${icon(n.ic, 15)}</span><span>${esc(n.text)}</span></a>`).join('') : `<div class="menu-empty">${L('لا إشعارات تشغيلية', 'No operational alerts')}</div>`}</div>` : ''}
          </div>
          <button class="icon-btn" data-act="refresh" aria-label="${esc(L('تحديث', 'Refresh'))}" title="${esc(L('تحديث البيانات', 'Refresh data'))}">${icon('refresh', 18)}</button>
          <button class="btn sm only-desktop" data-act="lang" aria-label="${esc(L('تغيير اللغة', 'Change language'))}">${S.lang === 'ar' ? 'EN' : 'عربي'}</button>
          <button class="icon-btn only-desktop" data-act="theme" aria-label="${esc(L('الوضع الداكن', 'Dark mode'))}" title="${esc(L('تبديل المظهر', 'Toggle theme'))}">${icon(themeIcon, 18)}</button>
          <div class="menu-wrap">
            <button class="profile-btn" data-act="toggleProfile" aria-label="${esc(L('الملف الشخصي', 'Profile'))}"><span class="avatar">${esc(initial)}</span><span class="profile-name only-desktop">${esc(admin.name || '')}</span>${icon('chev', 14, 'flip-ltr')}</button>
            ${S.ui.profileOpen ? `<div class="menu-panel profile-panel"><div class="menu-head"><b>${esc(admin.name || '')}</b><span class="muted" dir="ltr">${esc(admin.email || '')}</span></div><a class="menu-item" href="#/settings">${icon('gear', 15)} ${esc(L('الإعدادات', 'Settings'))}</a><button class="menu-item" data-act="lang">${icon('info', 15)} ${S.lang === 'ar' ? 'English' : 'العربية'}</button><button class="menu-item" data-act="theme">${icon(themeIcon, 15)} ${L('تبديل المظهر', 'Toggle theme')}</button><button class="menu-item danger" data-act="logout">${icon('logout', 15)} ${esc(L('تسجيل الخروج', 'Sign out'))}</button></div>` : ''}
          </div>
          <button class="icon-btn only-mobile" data-act="logout" aria-label="${esc(L('تسجيل الخروج', 'Sign out'))}">${icon('logout', 18)}</button>
        </div>
      </header>
      <main class="content">${pageBody()}</main>
    </div>
  </div>`;
}

function notFoundView(msg) {
  return `<div class="card"><div class="empty">${icon('search', 34)}<span>${esc(msg || L('العنصر غير موجود', 'Item not found'))}</span><a class="btn sm outline" href="#/dashboard">${L('العودة للنظرة العامة', 'Back to overview')}</a></div></div>`;
}
function backLink(hash, label) {
  return `<a class="btn sm ghost" href="${hash}" style="padding-inline-start:6px">${icon('chev', 17, 'arrow flip-ltr')} ${esc(label)}</a>`;
}
