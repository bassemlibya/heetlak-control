/* ===== HEETLAK Mobile — final shell: one app, role-driven tabs, server data =====
 * Loaded after all feature modules. It:
 *  - applies the final tab model (src/mobile-nav.js) per role and business type
 *  - loads the signed-in account's business from /api/merchant/me
 *  - adds Home (restaurant + driver), Prep, Chats, Products, Wallet (API-backed)
 *  - removes demo role switching and the payment simulator from reachable UI
 *  - keeps the server as the only source of roles, permissions and orders
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof S === 'undefined' || typeof V === 'undefined' || !window.HEETLAK_NAV) return;
  var NAV = window.HEETLAK_NAV;
  var P_ = function () { return typeof API_BASE !== 'undefined' && API_BASE; };
  var MERCHANT_ROLES = ['m', 'r', 'p', 'h'];
  var SHELL = window.HL_SHELL = {
    merchantMode: false, bizLoaded: false, bizLoading: false, bizErr: '', bizes: [],
    dhome: { loaded: false, loading: false, avail: null, orders: [], smart: null, err: '' },
    wallet: { loaded: false, loading: false, data: null, err: '' },
    rhome: { loaded: false, loading: false, orders: [], analytics: null, smart: [], err: '' },
    prep: { loaded: false, loading: false, orders: [], err: '', busy: null },
    chats: { loaded: false, loading: false, orders: [], err: '' },
    products: { loaded: false, loading: false, list: [], err: '', busy: null },
    sessions: { loaded: false, loading: false, list: [], err: '' }
  };
  function guest() { return typeof DB === 'undefined' || !DB || DB.me === 'u0'; }
  function errTxt(e, fallbackAr, fallbackEn) {
    var c = (e && (e.code || e.message)) || 'network';
    var M = {
      unauthorized: ['انتهت الجلسة. سجّل الدخول من جديد.', 'Session expired. Sign in again.'],
      forbidden: ['ليس لديك صلاحية لهذا الإجراء.', 'You do not have permission for this action.'],
      network: ['تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.', 'Could not reach the server. Check your connection and try again.']
    };
    var x = M[c];
    if (x) return L(x[0], x[1]);
    return L(fallbackAr || 'تعذّر إتمام العملية', fallbackEn || 'Could not complete the action');
  }
  function bannerSafe(text, type) {
    if (!text) return '';
    var ok = type !== 'err';
    return '<div class="acmsg ' + (ok ? 'ok' : 'err') + '">' + ic(ok ? 'check' : 'alert', 18) + '<span class="sp">' + esc(text) + '</span></div>';
  }
  function spinner() { return '<div class="card emptyc"><span class="spn"></span><span class="muted">' + esc(L('جارٍ التحميل…', 'Loading…')) + '</span></div>'; }
  function signInCard() {
    return '<div class="card emptyc"><b>' + esc(L('سجّل دخولك أولاً', 'Sign in first')) + '</b><button class="btn p" data-a="go:login">' + esc(L('تسجيل الدخول', 'Sign in')) + '</button></div>';
  }
  function bizTypeForRole(role) {
    if (role === 'r') return 'rest';
    if (role === 'p') return 'phar';
    if (role === 'h') return 'hb';
    return S.bizType || 'ret';
  }
  function currentBiz() {
    var list = SHELL.bizes || [];
    var id = S.bizId;
    for (var i = 0; i < list.length; i++) if (list[i].business_id === id) return list[i];
    return list[0] || null;
  }
  function bizName(b) { return b ? (S.lang === 'ar' ? (b.name_ar || b.name_en) : (b.name_en || b.name_ar) || '') : ''; }
  function orderStatusLabel(st) {
    var M = {
      pending: ['جديد', 'New'], confirmed: ['تم القبول', 'Confirmed'], preparing: ['قيد التجهيز', 'Preparing'],
      out_for_delivery: ['في الطريق', 'Out for delivery'], delivered: ['تم التسليم', 'Delivered'], cancelled: ['ملغى', 'Cancelled'],
      NEW: ['جديد', 'New'], MERCHANT_REVIEW: ['بانتظار المراجعة', 'In review'], ACCEPTED: ['مقبول', 'Accepted'],
      PREPARING: ['قيد التجهيز', 'Preparing'], CASHIER_REVIEW: ['مراجعة الكاشير', 'Cashier review'],
      PAYMENT_CONFIRMED: ['تم الدفع', 'Paid'], READY_FOR_PICKUP: ['جاهز', 'Ready'], RIDER_OFFERED: ['بانتظار مندوب', 'Courier offer'],
      RIDER_ASSIGNED: ['مع المندوب', 'With courier'], PICKED_UP: ['تم الاستلام', 'Picked up'], DELIVERED: ['تم التسليم', 'Delivered'],
      COMPLETED: ['مكتمل', 'Completed'], CANCELLED: ['ملغى', 'Cancelled'], REJECTED: ['مرفوض', 'Rejected'], EXPIRED: ['منتهي', 'Expired']
    };
    var x = M[st] || [st, st];
    return L(x[0], x[1]);
  }

  /* ---------- business context (server) ---------- */
  function loadBiz(force) {
    if (!P_() || guest() || MERCHANT_ROLES.indexOf(S.role) < 0) return;
    if (SHELL.bizLoading) return;
    if (SHELL.bizLoaded && !force) return;
    SHELL.bizLoading = true; SHELL.bizErr = '';
    authFetch('/api/merchant/me', { method: 'GET' }).then(function (r) {
      var list = (r && r.businesses) || [];
      SHELL.bizes = list;
      var prefer = bizTypeForRole(S.role);
      var pick = null;
      if (S.bizId) for (var i = 0; i < list.length; i++) if (list[i].business_id === S.bizId) pick = list[i];
      if (!pick) for (var j = 0; j < list.length; j++) if (list[j].type === prefer) { pick = list[j]; break; }
      if (!pick) for (var k = 0; k < list.length; k++) if (S.role === 'm' && (list[k].type === 'groc' || list[k].type === 'ret')) { pick = list[k]; break; }
      if (!pick) pick = list[0] || null;
      if (pick) { S.bizId = pick.business_id; S.bizType = pick.type; S.bizName = bizName(pick); }
      SHELL.bizLoaded = true; SHELL.bizLoading = false;
    }).catch(function (e) {
      SHELL.bizLoaded = true; SHELL.bizLoading = false;
      SHELL.bizErr = errTxt(e, 'تعذّر تحميل بيانات النشاط', 'Could not load the business');
    }).then(function () {
      var surf = NAV.surface(S.role, S.bizType);
      if (S.s && NAV.tabForView(S.s.n, S.role, S.bizType) && surf.tabs.length && !validScreen(S.s.n)) S.s = { n: surf.tabs[0].view };
      if (S.s && S.role !== 'c') render();
    });
  }
  function validScreen(n) {
    if (S.role === 'c') return true;
    if (!n) return false;
    var views = NAV.surface(S.role, S.bizType).tabs.map(function (t) { return t.view; });
    if (views.indexOf(n) >= 0) return true;
    return ['rm', 'rp', 'rj', 're', 'me', 'admin', 'rhome', 'rprep', 'rchats', 'dhome', 'crop', 'prep', 'sl'].indexOf(n) >= 0 && typeof V[n] === 'function';
  }
  function ensureScreen() {
    if (S.role === 'c') return;
    if (guest()) return;
    var tabs = NAV.surface(S.role, S.bizType).tabs;
    var cur = S.s && S.s.n;
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].key === cur && tabs[i].view !== cur) { S.s = { n: tabs[i].view }; return; }
    }
    if (!validScreen(cur)) {
      if (tabs[0]) S.s = { n: tabs[0].view };
    }
  }
  function updateMode() {
    SHELL.merchantMode = !!P_() && !guest() && MERCHANT_ROLES.indexOf(S.role) >= 0;
  }

  /* ---------- render hook ---------- */
  var origRender = window.render;
  window.render = function () {
    ensureScreen();
    updateMode();
    try {
      if (P_() && !guest() && MERCHANT_ROLES.indexOf(S.role) >= 0 && !SHELL.bizLoaded && !SHELL.bizLoading) loadBiz(false);
      var n = S.s && S.s.n;
      if (S.role === 'k' && !guest()) {
        if (n === 'dhome' && !SHELL.dhome.loaded && !SHELL.dhome.loading) loadDhome(false);
        if (n === 're' && !SHELL.wallet.loaded && !SHELL.wallet.loading) loadWallet(false);
      }
      if (n === 'rhome' && !SHELL.rhome.loaded && !SHELL.rhome.loading) loadRhome(false);
      if (n === 'rprep' && !SHELL.prep.loaded && !SHELL.prep.loading) loadPrep(false);
      if (n === 'rchats' && !SHELL.chats.loaded && !SHELL.chats.loading) loadChats(false);
      if ((n === 'rp' || n === 'rproducts' || n === 'rmenu') && SHELL.merchantMode && S.bizId && !SHELL.products.loaded && !SHELL.products.loading) loadProducts(false);
      if (n === 'me' && S.role !== 'c' && !guest() && !SHELL.sessions.loaded && !SHELL.sessions.loading) loadSessions(false);
    } catch (e) {}
    return origRender.apply(this, arguments);
  };

  /* ---------- role switch: server roles only ---------- */
  var origRole = X.role;
  X.role = function (v) {
    var a = (typeof Repo !== 'undefined' && Repo.acct) ? Repo.acct() : null;
    if (!a || !a.roles || a.roles.indexOf(v) < 0) return;
    S.bizId = null; SHELL.bizLoaded = false; SHELL.bizErr = '';
    SHELL.rhome.loaded = false; SHELL.prep.loaded = false; SHELL.chats.loaded = false; SHELL.products.loaded = false; SHELL.sessions.loaded = false;
    return origRole.apply(X, arguments);
  };

  /* ---------- generic refresh ---------- */
  X.hlRefresh = function () {
    SHELL.bizLoaded = false; SHELL.rhome.loaded = false; SHELL.prep.loaded = false;
    SHELL.chats.loaded = false; SHELL.products.loaded = false; SHELL.dhome.loaded = false; SHELL.wallet.loaded = false;
    SHELL.sessions.loaded = false;
    if (S.role !== 'c' && !guest() && MERCHANT_ROLES.indexOf(S.role) >= 0) loadBiz(true);
    render();
  };
  X.hlBiz = function (id) {
    var list = SHELL.bizes || [];
    for (var i = 0; i < list.length; i++) if (list[i].business_id === id) {
      S.bizId = id; S.bizType = list[i].type; S.bizName = bizName(list[i]);
      SHELL.products.loaded = false; SHELL.rhome.loaded = false; SHELL.prep.loaded = false; SHELL.chats.loaded = false;
    }
    render();
  };

  /* ---------- restaurant home ---------- */
  function loadRhome(force) {
    if (SHELL.rhome.loading || (SHELL.rhome.loaded && !force)) return;
    SHELL.rhome.loading = true; SHELL.rhome.err = '';
    var q = S.bizId ? '?business_id=' + encodeURIComponent(S.bizId) : '';
    Promise.all([
      authFetch('/api/merchant/orders?queue=active&limit=50' + (S.bizId ? '&business_id=' + encodeURIComponent(S.bizId) : ''), { method: 'GET' }).catch(function () { return null; }),
      authFetch('/api/merchant/analytics' + q, { method: 'GET' }).catch(function () { return null; }),
      authFetch('/api/merchant/smart-orders', { method: 'GET' }).catch(function () { return null; })
    ]).then(function (r) {
      SHELL.rhome.orders = (r[0] && r[0].orders) || [];
      SHELL.rhome.analytics = r[1] || null;
      SHELL.rhome.smart = (r[2] && (r[2].orders || r[2].list)) || [];
      SHELL.rhome.loaded = true; SHELL.rhome.loading = false;
      if (S.role === 'r' && S.s.n === 'rhome') { try { render(); } catch (e) {} }
    });
  }
  function smartList(state) { return (state && state.smart) || []; }
  V.rhome = function () {
    if (guest()) return signInCard();
    var st = SHELL.rhome, biz = currentBiz();
    if (SHELL.bizErr) return '<h1 style="font-size:22px">' + esc(L('الرئيسية', 'Home')) + '</h1>' + bannerSafe(SHELL.bizErr, 'err') + '<button class="btn p" data-a="hlRefresh">' + esc(L('إعادة المحاولة', 'Retry')) + '</button>';
    if (!SHELL.bizLoaded) return '<h1 style="font-size:22px">' + esc(L('الرئيسية', 'Home')) + '</h1>' + spinner();
    if (!biz) return '<h1 style="font-size:22px">' + esc(L('الرئيسية', 'Home')) + '</h1>' + emptyC('store', L('لا يوجد نشاط مرتبط بهذا الحساب', 'No business is linked to this account'), L('تواصل مع الإدارة لربط مطعمك.', 'Contact admin to link your restaurant.'));
    var orders = st.orders || [], smart = smartList(st);
    var nNew = orders.filter(function (o) { return o.status === 'pending'; }).length + smart.filter(function (o) { return ['NEW', 'MERCHANT_REVIEW'].indexOf(o.status) >= 0; }).length;
    var nPrep = orders.filter(function (o) { return o.status === 'confirmed' || o.status === 'preparing'; }).length + smart.filter(function (o) { return ['ACCEPTED', 'PREPARING', 'CASHIER_REVIEW', 'PAYMENT_CONFIRMED'].indexOf(o.status) >= 0; }).length;
    var nReady = smart.filter(function (o) { return o.status === 'READY_FOR_PICKUP'; }).length;
    var an = st.analytics || {};
    var open = biz.is_open === 1 || biz.is_open === true;
    var h = '<div class="row"><h1 class="sp" style="font-size:22px">' + esc(bizName(biz)) + '</h1><button class="chip" data-a="hlRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>' +
      '<div class="card row"><span class="ib ' + (open ? 't-groc' : 't-ret') + '">' + ic('store', 22) + '</span><div class="sp"><b>' + esc(L('حالة المطعم', 'Restaurant status')) + '</b><div class="muted">' + esc(orderStatusLabel(biz.status || '')) + '</div></div><span class="bd ' + (open ? 'ok' : 'e') + '">' + esc(open ? L('مفتوح', 'Open') : L('مغلق', 'Closed')) + '</span></div>';
    if (!st.loaded) return h + spinner();
    h += '<div class="grid4">' +
      '<div class="st"><b>' + nNew + '</b><span>' + esc(L('جديدة', 'New')) + '</span></div>' +
      '<div class="st"><b>' + nPrep + '</b><span>' + esc(L('قيد التحضير', 'Preparing')) + '</span></div>' +
      '<div class="st"><b>' + nReady + '</b><span>' + esc(L('جاهزة', 'Ready')) + '</span></div>' +
      '<div class="st"><b>' + (Number(an.delivered_orders) || 0) + '</b><span>' + esc(L('مكتملة', 'Completed')) + '</span></div></div>';
    h += '<div class="card sum"><div><span>' + esc(L('إجمالي المبيعات', 'Total sales')) + '</span><span>' + m(Number(an.gross) || 0) + '</span></div><div><span>' + esc(L('عمولة المنصة', 'Platform commission')) + '</span><span>' + m(Number(an.commission) || 0) + '</span></div></div>';
    if (nNew) h += '<h2>' + esc(L('طلبات جديدة', 'New orders')) + '</h2>' + '<button class="btn p" data-a="go:rm">' + esc(L('فتح الطلبات', 'Open orders')) + ' · ' + nNew + '</button>';
    else h += '<div class="muted" style="text-align:center">' + esc(L('لا طلبات جديدة الآن.', 'No new orders right now.')) + '</div>';
    return h;
  };

  /* ---------- supermarket prep / pharmacy chats ---------- */
  function fetchSmartOrders() {
    return authFetch('/api/merchant/smart-orders', { method: 'GET' }).then(function (r) { return (r && (r.orders || r.list)) || []; });
  }
  function loadPrep(force) {
    if (SHELL.prep.loading || (SHELL.prep.loaded && !force)) return;
    SHELL.prep.loading = true; SHELL.prep.err = '';
    fetchSmartOrders().then(function (list) {
      SHELL.prep.orders = list.filter(function (o) { return ['ACCEPTED', 'PREPARING', 'CASHIER_REVIEW', 'PAYMENT_CONFIRMED', 'READY_FOR_PICKUP'].indexOf(o.status) >= 0; });
      SHELL.prep.loaded = true; SHELL.prep.loading = false;
      if (S.s && S.s.n === 'rprep') { try { render(); } catch (e) {} }
    }).catch(function (e) {
      SHELL.prep.err = errTxt(e); SHELL.prep.loaded = true; SHELL.prep.loading = false;
      if (S.s && S.s.n === 'rprep') { try { render(); } catch (e) {} }
    });
  }
  V.rprep = function () {
    if (guest()) return signInCard();
    var st = SHELL.prep;
    var h = '<div class="row"><h1 class="sp" style="font-size:22px">' + esc(L('التجهيز', 'Prep')) + '</h1><button class="chip" data-a="hlRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>';
    h += bannerSafe(st.err, 'err');
    if (!st.loaded && st.loading) return h + spinner();
    if (!st.orders.length) return h + emptyC('bag', L('لا طلبات قيد التجهيز', 'No orders in prep'), L('طلبات التسوق الذكي المقبولة تظهر هنا.', 'Accepted Smart Shopper orders appear here.'));
    st.orders.forEach(function (o) {
      h += '<div class="card" style="display:flex;flex-direction:column;gap:6px"><div class="row"><b class="sp" dir="ltr">#' + esc(o.id) + '</b><span class="bd w">' + esc(orderStatusLabel(o.status)) + '</span></div>' +
        '<div class="muted" style="font-size:13px">' + esc((o.customer_name || '') + ' · ' + String(o.list_text || '').slice(0, 80)) + '</div>' +
        '<button class="btn p" data-a="hlOpenSmart:' + esc(o.id) + '">' + esc(L('فتح التجهيز', 'Open prep')) + '</button></div>';
    });
    return h;
  };
  X.hlOpenSmart = function (id) {
    S.s = { n: 'rm' };
    if (typeof X.msOpen === 'function') X.msOpen(id);
    else render();
  };
  function loadChats(force) {
    if (SHELL.chats.loading || (SHELL.chats.loaded && !force)) return;
    SHELL.chats.loading = true; SHELL.chats.err = '';
    fetchSmartOrders().then(function (list) {
      SHELL.chats.orders = list.filter(function (o) { return o.flow === 'pharmacy'; });
      SHELL.chats.loaded = true; SHELL.chats.loading = false;
      if (S.s && S.s.n === 'rchats') { try { render(); } catch (e) {} }
    }).catch(function (e) {
      SHELL.chats.err = errTxt(e); SHELL.chats.loaded = true; SHELL.chats.loading = false;
      if (S.s && S.s.n === 'rchats') { try { render(); } catch (e) {} }
    });
  }
  V.rchats = function () {
    if (guest()) return signInCard();
    var st = SHELL.chats;
    var h = '<div class="row"><h1 class="sp" style="font-size:22px">' + esc(L('المحادثات', 'Chats')) + '</h1><button class="chip" data-a="hlRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>';
    h += bannerSafe(st.err, 'err');
    if (!st.loaded && st.loading) return h + spinner();
    if (!st.orders.length) return h + emptyC('chat', L('لا محادثات بعد', 'No chats yet'), L('طلبات الوصفات الجديدة تظهر هنا.', 'New prescription orders appear here.'));
    st.orders.forEach(function (o) {
      h += '<div class="card" style="display:flex;flex-direction:column;gap:6px"><div class="row"><b class="sp" dir="ltr">#' + esc(o.id) + '</b><span class="bd w">' + esc(orderStatusLabel(o.status)) + '</span></div>' +
        '<div class="muted" style="font-size:13px">' + esc(o.customer_name || '') + ' · ' + esc(String(o.list_text || '').slice(0, 70)) + '</div>' +
        '<button class="btn p" data-a="hlOpenSmart:' + esc(o.id) + '">' + esc(L('فتح المحادثة', 'Open chat')) + '</button></div>';
    });
    return h;
  };

  /* ---------- products (server catalog) ---------- */
  function loadProducts(force) {
    if (SHELL.products.loading || (SHELL.products.loaded && !force)) return;
    SHELL.products.loading = true; SHELL.products.err = '';
    authFetch('/api/merchant/products' + (S.bizId ? '?business_id=' + encodeURIComponent(S.bizId) : ''), { method: 'GET' }).then(function (r) {
      SHELL.products.list = (r && r.products) || [];
      SHELL.products.loaded = true; SHELL.products.loading = false;
      if (S.s && ['rp', 'rmenu', 'rproducts'].indexOf(S.s.n) >= 0) { try { render(); } catch (e) {} }
    }).catch(function (e) {
      SHELL.products.err = errTxt(e); SHELL.products.loaded = true; SHELL.products.loading = false;
      if (S.s && ['rp', 'rmenu', 'rproducts'].indexOf(S.s.n) >= 0) { try { render(); } catch (e) {} }
    });
  }
  var origRp = V.rp;
  V.rp = function () {
    if (!SHELL.merchantMode) return origRp ? origRp() : '';
    if (guest()) return signInCard();
    var st = SHELL.products, biz = currentBiz();
    var h = '<div class="row"><h1 class="sp" style="font-size:22px">' + esc(S.lang === 'ar' ? 'المنيو والمنتجات' : 'Menu & products') + '</h1><button class="chip" data-a="hlRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>';
    if (SHELL.bizErr) return h + bannerSafe(SHELL.bizErr, 'err');
    if (!biz) return h + emptyC('store', L('لا يوجد نشاط مرتبط بهذا الحساب', 'No business is linked to this account'));
    h += '<div class="muted" style="font-size:13px">' + esc(bizName(biz)) + '</div>' + bannerSafe(st.err, 'err');
    if (!st.loaded && st.loading) return h + spinner();
    if (!st.list.length) return h + emptyC('bag', L('لا منتجات بعد', 'No products yet'), L('أضف المنتجات من لوحة الإدارة.', 'Add products from the admin panel.'));
    st.list.forEach(function (p) {
      var on = p.available === 1 || p.available === true;
      var nm2 = S.lang === 'ar' ? (p.name_ar || p.name_en || p.name) : (p.name_en || p.name_ar || p.name);
      h += '<div class="card" style="display:flex;flex-direction:column;gap:6px"><div class="row"><b class="sp">' + esc(nm2 || '') + '</b><span class="bd ' + (on ? 'ok' : 'e') + '">' + esc(on ? L('متاح', 'On') : L('موقوف', 'Off')) + '</span></div>' +
        '<div class="row"><span class="acc" style="font-weight:700">' + m(Number(p.price) || 0) + '</span><span class="sp"></span>' +
        '<button class="chip" data-a="hlProdToggle:' + esc(p.id) + '">' + esc(on ? L('إيقاف', 'Stop') : L('تشغيل', 'Enable')) + '</button></div></div>';
    });
    return h;
  };
  X.hlProdToggle = function (id) {
    if (SHELL.products.busy) return;
    var p = (SHELL.products.list || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    SHELL.products.busy = id; render();
    authFetch('/api/merchant/products/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ available: !(p.available === 1 || p.available === true) }) })
      .then(function () { SHELL.products.busy = null; loadProducts(true); })
      .catch(function (e) { SHELL.products.busy = null; SHELL.products.err = errTxt(e); render(); });
  };

  /* ---------- driver home ---------- */
  function loadDhome(force) {
    if (SHELL.dhome.loading || (SHELL.dhome.loaded && !force)) return;
    SHELL.dhome.loading = true; SHELL.dhome.err = '';
    Promise.all([
      authFetch('/api/driver/availability', { method: 'GET' }).catch(function () { return null; }),
      authFetch('/api/driver/orders', { method: 'GET' }).catch(function () { return null; }),
      authFetch('/api/driver/smart-orders', { method: 'GET' }).catch(function () { return null; })
    ]).then(function (r) {
      SHELL.dhome.avail = r[0] || { status: 'offline', available: false };
      if (typeof S !== 'undefined' && S.drvOps) S.drvOps.avail = SHELL.dhome.avail;
      SHELL.dhome.orders = (r[1] && r[1].orders) || [];
      SHELL.dhome.smart = r[2] || { offers: [], mine: [], custody: { available: 0, held: 0 } };
      SHELL.dhome.loaded = true; SHELL.dhome.loading = false;
      if (S.role === 'k' && S.s.n === 'dhome') { try { render(); } catch (e) {} }
    });
  }
  function dhomeOnline(d) {
    var a = d.avail || {};
    return a.status === 'available' || a.available === true;
  }
  V.dhome = function () {
    if (guest()) return signInCard();
    var d = SHELL.dhome;
    var online = dhomeOnline(d);
    var smart = d.smart || { offers: [], mine: [], custody: { available: 0, held: 0 } };
    var orders = d.orders || [];
    var active = orders.filter(function (o) { return o.status !== 'delivered' && o.status !== 'cancelled'; });
    var mine = (smart.mine || []).filter(function (o) { return ['DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED'].indexOf(o.status) < 0; });
    var h = '<div class="row"><h1 class="sp" style="font-size:22px">' + esc(L('الرئيسية', 'Home')) + '</h1><button class="chip" data-a="hlDrvRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>';
    h += '<div class="card row"><span class="ib ' + (online ? 't-groc' : 't-ret') + '">' + ic('bike', 22) + '</span><div class="sp"><b>' + esc(online ? L('متصل', 'Online') : L('غير متصل', 'Offline')) + '</b><div class="muted">' + esc(L('استقبال المهام', 'Task availability')) + '</div></div>' +
      '<button class="chip ' + (online ? 'on' : '') + '" data-a="hlAvail:available">' + esc(L('متصل', 'Online')) + '</button>' +
      '<button class="chip ' + (!online ? 'on' : '') + '" data-a="hlAvail:offline">' + esc(L('غير متصل', 'Offline')) + '</button></div>';
    if (!d.loaded) return h + spinner();
    h += mapSvg(0, null) + '<div class="muted" style="font-size:12px;text-align:center">' + esc(L('خريطة توضيحية — يتحدّث الموقع مع المهمة النشطة.', 'Schematic map — location updates with the active task.')) + '</div>';
    h += '<div class="grid4" style="grid-template-columns:repeat(3,1fr)"><div class="st"><b>' + (smart.offers || []).length + '</b><span>' + esc(L('عروض متاحة', 'Offers')) + '</span></div><div class="st"><b>' + active.length + '</b><span>' + esc(L('توصيلاتي', 'Deliveries')) + '</span></div><div class="st"><b>' + mine.length + '</b><span>' + esc(L('مهام ذكية', 'Smart tasks')) + '</span></div></div>';
    h += '<button class="btn p" data-a="go:rj">' + ic('bike', 18) + ' ' + esc(L('فتح مهامي', 'Open my jobs')) + '</button>';
    return h;
  };
  X.hlDrvRefresh = function () { SHELL.dhome.loaded = false; SHELL.dhome.loading = false; render(); };
  X.hlAvail = function (v) {
    if (SHELL.dhome.busy) return;
    var status = v === 'available' ? 'available' : 'offline';
    SHELL.dhome.busy = status; render();
    authFetch('/api/driver/availability', { method: 'POST', body: JSON.stringify({ status: status }) }).then(function (r) {
      SHELL.dhome.avail = r || { status: status, available: status === 'available' };
      if (S.drvOps) S.drvOps.avail = SHELL.dhome.avail;
      SHELL.dhome.busy = null; render();
    }).catch(function (e) {
      SHELL.dhome.busy = null; SHELL.dhome.err = errTxt(e); render();
    });
  };

  /* ---------- driver wallet (custody ledger) ---------- */
  function loadWallet(force) {
    if (SHELL.wallet.loading || (SHELL.wallet.loaded && !force)) return;
    SHELL.wallet.loading = true; SHELL.wallet.err = '';
    authFetch('/api/driver/custody', { method: 'GET' }).then(function (r) {
      SHELL.wallet.data = r || { available: 0, held: 0, totals: {}, ledger: [] };
      SHELL.wallet.loaded = true; SHELL.wallet.loading = false;
      if (S.role === 'k' && S.s.n === 're') { try { render(); } catch (e) {} }
    }).catch(function (e) {
      SHELL.wallet.err = errTxt(e); SHELL.wallet.loaded = true; SHELL.wallet.loading = false;
      if (S.role === 'k' && S.s.n === 're') { try { render(); } catch (e) {} }
    });
  }
  var KIND = {
    topup: ['تعبئة عهدة', 'Custody top-up'], collect: ['تحصيل نقدي', 'Cash collected'], merchant_payment: ['دفع للتاجر', 'Merchant payment'],
    settlement: ['تسوية عهدة', 'Custody settlement'], earning: ['عمولة توصيل', 'Delivery earning'], reserve: ['حجز', 'Reserve']
  };
  V.re = function () {
    if (guest()) return signInCard();
    var w = SHELL.wallet;
    var h = '<div class="row"><h1 class="sp" style="font-size:22px">' + esc(L('المحفظة', 'Wallet')) + '</h1><button class="chip" data-a="hlWalletRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>';
    h += bannerSafe(w.err, 'err');
    if (!w.loaded) return h + spinner();
    var d = w.data || { available: 0, held: 0, totals: {}, ledger: [] };
    var t = d.totals || {};
    h += '<div class="hero"><div class="sp"><div style="opacity:.85;font-size:13px">' + esc(L('العهدة المتاحة', 'Available custody')) + '</div><b style="font:700 28px Inter" dir="ltr">' + m(Number(d.available) || 0) + '</b></div>' + ic('wallet', 44) + '</div>';
    h += '<div class="card sum"><div><span>' + esc(L('محتجز', 'Held')) + '</span><span>' + m(Number(d.held) || 0) + '</span></div><div><span>' + esc(L('إجمالي العمولات', 'Total earnings')) + '</span><span>' + m(Number(t.earnings) || 0) + '</span></div><div><span>' + esc(L('التسويات', 'Settlements')) + '</span><span>' + m(Number(t.settlements) || 0) + '</span></div></div>';
    var ledger = d.ledger || [];
    if (!ledger.length) return h + emptyC('wallet', L('لا عمليات في المحفظة بعد', 'No wallet operations yet'));
    h += '<h2 style="font-size:16px">' + esc(L('سجل العمليات', 'Transactions')) + '</h2>';
    ledger.slice(0, 30).forEach(function (x) {
      var k = KIND[x.kind] || [x.kind, x.kind];
      h += '<div class="card row"><span class="sp"><b style="font-size:14px">' + esc(S.lang === 'ar' ? k[0] : k[1]) + '</b><span class="muted" dir="ltr" style="display:block;font-size:11px">' + esc(new Date(x.created_at || Date.now()).toLocaleString()) + '</span></span><b dir="ltr">' + m(Number(x.amount) || 0) + '</b></div>';
    });
    return h;
  };
  X.hlWalletRefresh = function () { SHELL.wallet.loaded = false; SHELL.wallet.loading = false; render(); };

  /* ---------- account: business info, sessions ---------- */
  function loadSessions(force) {
    if (SHELL.sessions.loading || (SHELL.sessions.loaded && !force)) return;
    SHELL.sessions.loading = true;
    authFetch('/api/auth/sessions', { method: 'GET' }).then(function (r) {
      SHELL.sessions.list = (r && r.sessions) || [];
      SHELL.sessions.loaded = true; SHELL.sessions.loading = false;
      if (S.s && S.s.n === 'me') { try { render(); } catch (e) {} }
    }).catch(function () { SHELL.sessions.loaded = true; SHELL.sessions.loading = false; });
  }
  X.hlRevokeSession = function (id) {
    authFetch('/api/auth/sessions/' + encodeURIComponent(id) + '/revoke', { method: 'POST', body: '{}' }).then(function () {
      SHELL.sessions.loaded = false; SHELL.sessions.loading = false; render();
    }).catch(function () {});
  };
  var oldMe = V.me;
  V.me = function () {
    var h = oldMe ? oldMe() : '';
    if (S.role === 'c' || guest()) return h;
    var biz = currentBiz();
    var card = '';
    if (MERCHANT_ROLES.indexOf(S.role) >= 0 && biz) {
      var list = SHELL.bizes || [];
      card += '<div class="card" style="display:flex;flex-direction:column;gap:6px"><b>' + esc(bizName(biz)) + '</b><div class="muted" style="font-size:13px">' + esc(L('نوع النشاط: ', 'Business type: ') + ({ rest: L('مطعم', 'Restaurant'), phar: L('صيدلية', 'Pharmacy'), groc: L('سوبرماركت', 'Supermarket'), ret: L('متجر', 'Store'), hb: L('عمل منزلي', 'Home business') }[biz.type] || biz.type || '')) + '</div>' +
        '<span class="bd ' + ((biz.is_open === 1 || biz.is_open === true) ? 'ok' : 'e') + '" style="align-self:flex-start">' + esc((biz.is_open === 1 || biz.is_open === true) ? L('مفتوح', 'Open') : L('مغلق', 'Closed')) + '</span>' +
        (list.length > 1 ? '<div class="chips" style="flex-wrap:wrap;margin-top:4px">' + list.map(function (b) { return '<button class="chip ' + (b.business_id === biz.business_id ? 'on' : '') + '" data-a="hlBiz:' + esc(b.business_id) + '">' + esc(bizName(b)) + '</button>'; }).join('') + '</div>' : '') + '</div>';
    }
    var ss = SHELL.sessions;
    card += '<div class="card" style="display:flex;flex-direction:column;gap:6px"><b>' + esc(L('الجلسات النشطة', 'Active sessions')) + '</b>';
    if (ss.loaded && ss.list.length) {
      ss.list.slice(0, 6).forEach(function (x) {
        card += '<div class="row" style="gap:8px"><span class="sp muted" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" dir="ltr">' + esc((x.user_agent || 'device').slice(0, 42)) + '</span><button class="chip" data-a="hlRevokeSession:' + esc(x.id) + '">' + esc(L('إنهاء', 'Revoke')) + '</button></div>';
      });
    } else card += '<div class="muted" style="font-size:12px">' + esc(L('تُحمّل الجلسات من الخادم.', 'Sessions load from the server.')) + '</div>';
    card += '</div>';
    return card + h;
  };

  /* ---------- remove demo payment simulator from reachable UI ---------- */
  V.pay = function () {
    var o = S.s && S.s.id ? (typeof myOrds === 'function' ? myOrds().filter(function (x) { return x.id === S.s.id; })[0] : null) : null;
    return head(L('حالة الدفع', 'Payment status'), 'orders') + '<div class="card emptyc"><b>' + esc(L('تُعرض حالة الدفع ضمن تفاصيل الطلب.', 'Payment status is shown in the order details.')) + '</b>' + (o ? '<span class="muted">#' + esc(o.id) + '</span>' : '') + '<button class="btn p" data-a="go:orders">' + esc(L('طلباتي', 'My orders')) + '</button></div>';
  };
  X.ps = function () { return 1; };
  X.demo = function () {};

  /* ---------- start: if already signed in, load business immediately ---------- */
  updateMode();
  if (P_() && !guest() && MERCHANT_ROLES.indexOf(S.role) >= 0) loadBiz(false);
})();
