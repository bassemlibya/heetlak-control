/* ===== HEETLAK live storefront — server catalog, server-priced orders, server OTP ===== */
(function () {
  'use strict';
  var S_ = S;
  S.live = { loaded: false, loading: false, err: '', cfg: null, addrs: null, addrsLoading: false };
  S.liveAddrId = S.liveAddrId || null;
  S.notifs = { list: null, unread: 0, loading: false };
  var P_ = function () { return API_BASE; };
  function msgL(text, type) { S.acct.msg = text; S.acct.msgType = type || 'ok'; S.acct.msgT = Date.now() + 5000; }
  var E = {
    insufficient_balance: ['رصيد المحفظة غير كافٍ.', 'Not enough wallet balance.'],
    store_closed: ['المتجر مغلق حالياً. اختر متجراً آخر.', 'This store is closed now. Choose another store.'],
    store_not_found: ['المتجر غير متاح.', 'The store is not available.'],
    product_unavailable: ['أحد الأصناف غير متاح حالياً. حدّث السلة.', 'An item is no longer available. Update your cart.'],
    payment_method_disabled: ['طريقة الدفع غير متاحة.', 'This payment method is not available.'],
    address_required: ['أضف عنوان توصيل أولاً.', 'Add a delivery address first.'],
    bad_address: ['عنوان التوصيل غير صالح.', 'The delivery address is not valid.'],
    items_required: ['السلة فارغة.', 'Your cart is empty.']
  };
  function eTxt(code) { var x = E[code]; return x ? L(x[0], x[1]) : (L('تعذّر إتمام العملية', 'Could not complete the action') + (code ? ' (' + code + ')' : '')); }

  /* ---------- catalog (single source of truth: /api/catalog) ---------- */
  var CAT_IC = { rest: 'fork', groc: 'bask', phar: 'pill', ret: 'store', hb: 'bask' };
  function applyCatalog(stores, cfg) {
    M.length = 0; Object.keys(ITEM).forEach(function (k) { delete ITEM[k]; }); Object.keys(MER).forEach(function (k) { delete MER[k]; });
    (stores || []).forEach(function (s) {
      var it = (s.products || []).map(function (p) {
        return { id: p.id, ar: p.name_ar, en: p.name_en || p.name_ar, p: p.price, rx: p.rx ? 1 : 0, mid: s.id, off: p.available ? 0 : 1 };
      });
      var m = { id: s.id, ty: s.type, ar: s.name_ar, en: s.name_en || s.name_ar, ic: s.icon || CAT_IC[s.type] || 'store', eta: s.eta || '30–45', fee: s.delivery_fee || 0, r: s.rating ? String(s.rating) : '—', open: s.is_open, city: s.city, it: it };
      M.push(m); MER[s.id] = m; it.forEach(function (x) { ITEM[x.id] = x; });
    });
    // Drop cart entries that no longer exist in the live catalog.
    Object.keys(S.cart || {}).forEach(function (id) { if (!ITEM[id]) delete S.cart[id]; });
    S.live.cfg = cfg || { service_fee: 0, payment_methods: ['cash'], cities: {} };
    S.live.loaded = true; S.live.loading = false; S.live.err = '';
  }
  function loadCatalog(force) {
    if (S.live.loading) return; if (S.live.loaded && !force) return;
    if (!P_()) { S.live.loading = false; S.live.err = 'network'; return; }
    S.live.loading = true;
    fetch(P_() + '/api/catalog', { cache: 'no-store', headers: { 'content-type': 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error('http_' + r.status); return r.json(); })
      .then(function (j) { applyCatalog(j.stores || [], j.config || null); if (['home', 'explore', 'cart', 'cats'].indexOf(S.s.n) >= 0) render(); })
      .catch(function () { S.live.loading = false; S.live.err = 'network'; if (['home', 'explore', 'cart'].indexOf(S.s.n) >= 0) render(); });
  }
  function cfgFee(m) {
    var c = (S.live.cfg && S.live.cfg.cities || {})[S.city] || {};
    return m.fee || c.base || 0;
  }
  function cfgSvc() { return (S.live.cfg && +S.live.cfg.service_fee) || 0; }
  function loadState() {
    if (S.live.err) return '<div class="card emptyc"><b>' + L('تعذّر تحميل المتاجر', 'Could not load the stores') + '</b><span class="muted">' + L('تحقق من الاتصال ثم أعد المحاولة.', 'Check your connection and try again.') + '</span><button class="btn p" data-a="liveReload">' + L('إعادة المحاولة', 'Retry') + '</button></div>';
    return '<div class="card emptyc"><span class="spn"></span><span class="muted">' + L('جارٍ تحميل المتاجر…', 'Loading stores…') + '</span></div>';
  }
  X.liveReload = function () { S.live.err = ''; S.live.loaded = false; S.live.loading = false; loadCatalog(true); render(); };

  /* ---------- storefront views ---------- */
  var CATS_OLD = V.home;
  V.home = function () {
    if (S.role !== 'c') return CATS_OLD();
    if (!S.live.loaded) { loadCatalog(); return '<div class="row"><span>' + mark(44) + '</span><b class="sp acc" style="font-size:20px">' + t('brand') + '</b></div>' + loadState(); }
    var list = M.filter(function (x) { return S.f === 'all' || x.ty === S.f; });
    var live = M.filter(function (x) { return x.open; });
    return '<div class="row"><span>' + mark(44) + '</span><div class="sp"><div class="muted">' + t('hello') + '</div><b class="row" style="gap:4px">' + ic('pin', 16) + t('brand') + '</b></div><button class="ib s" data-a="go:cart" aria-label="' + t('cart') + '">' + ic('bag', 22) + '</button></div>' +
      '<label class="in">' + ic('search', 20) + '<input id="q" placeholder="' + t('search') + '" aria-label="' + t('search') + '"></label>' +
      '<div class="chips">' + ['all', 'rest', 'groc', 'phar', 'ret', 'hb'].map(function (k) { return '<button class="chip ' + (S.f === k ? 'on' : '') + '" data-a="f:' + k + '">' + t(k) + '</button>'; }).join('') + '</div>' +
      '<div class="hero"><div class="sp"><b style="font-size:19px;line-height:1.4">' + L('متاجر حقيقية، أسعار حقيقية', 'Real stores, real prices') + '</b><div style="font-size:13px;opacity:.9;margin-top:4px">' + L('كل الأسعار والطلبات محفوظة على خادم HEETLAK', 'All prices and orders are kept on the HEETLAK server') + '</div></div>' + ic('bike', 44) + '</div>' +
      '<h2>' + L('المتاجر المتاحة', 'Available stores') + '</h2>' +
      '<div id="list" style="display:flex;flex-direction:column;gap:12px">' + (list.map(function (x) { return mcardLive(x); }).join('') || emptyC('search', L('لا متاجر في هذا التصنيف', 'No stores in this category'), L('جرّب تصنيفاً آخر.', 'Try another category.'))) + '</div>' +
      (live.length ? '' : '<div class="muted" style="text-align:center">' + L('لا توجد متاجر مفتوحة حالياً.', 'No stores are open right now.') + '</div>');
  };
  function mcardLive(x) {
    var dis = !x.open;
    return '<button class="card row" style="text-align:start;width:100%;' + (dis ? 'opacity:.6' : '') + '" data-a="open:' + x.id + '" data-n="' + esc((x.ar + ' ' + x.en + ' ' + x.it.map(function (i) { return i.ar + ' ' + i.en; }).join(' ')).toLowerCase()) + '">' +
      '<span class="ib t-' + esc(x.ty) + '" style="width:44px;height:44px">' + ic(x.ic, 22) + '</span><span class="sp"><b>' + esc(nm(x)) + '</b><span class="muted" style="display:block">' + t(x.ty) + (x.open ? '' : ' · ' + L('مغلق', 'Closed')) + '</span><span class="muted row" style="gap:10px;margin-top:2px"><span class="row" style="gap:3px">' + ic('clock', 13) + '<bdi dir="ltr">' + esc(x.eta) + '</bdi> ' + t('min') + '</span><span class="row" style="gap:3px">' + ic('bike', 13) + m(cfgFee(x)) + '</span></span></span></button>';
  }
  V.explore = function () {
    if (S.role !== 'c') return V.home();
    if (!S.live.loaded) { loadCatalog(); return '<h1 style="font-size:26px">' + L('استكشف', 'Explore') + '</h1>' + loadState(); }
    var list = M.filter(function (x) { return (S.f === 'all' || x.ty === S.f) && x.open; });
    return '<h1 style="font-size:26px">' + L('استكشف', 'Explore') + '</h1><label class="in">' + ic('search', 20) + '<input id="q" placeholder="' + t('search') + '" aria-label="' + t('search') + '"></label><div class="chips">' + ['all', 'rest', 'groc', 'phar', 'ret', 'hb'].map(function (k) { return '<button class="chip ' + (S.f === k ? 'on' : '') + '" data-a="f:' + k + '">' + t(k) + '</button>'; }).join('') + '</div><div id="list" style="display:flex;flex-direction:column;gap:12px">' + (list.map(mcardLive).join('') || emptyC('search', L('لا نتائج', 'No results'), L('جرّب تصنيفاً آخر.', 'Try another category.'))) + '</div>';
  };
  V.merchant = function () {
    var x = MER[S.s.id];
    if (!x) return head(L('المتجر', 'Store'), 'home') + loadState();
    if (!x.open) return head(nm(x), 'home') + '<div class="card emptyc"><b>' + L('المتجر مغلق حالياً', 'This store is closed now') + '</b><span class="muted">' + L('جرّب متجراً آخر.', 'Try another store.') + '</span></div>';
    return head(nm(x), 'home') + '<div class="row"><span class="ib t-' + esc(x.ty) + '">' + ic(x.ic, 22) + '</span><div class="muted"><span class="row" style="gap:10px"><span><bdi dir="ltr">' + esc(x.eta) + '</bdi> ' + t('min') + '</span><span>' + m(cfgFee(x)) + '</span></span></div></div><h2>' + t('menu') + '</h2>' +
      (x.it.map(function (i) { return '<div class="card row"><div class="sp"><b>' + esc(nm(i)) + '</b> ' + (i.rx ? '<span class="bd e">' + t('rx') + '</span>' : '') + '<div class="acc" style="font-weight:700">' + m(i.p) + '</div></div>' + ctl2(i.id) + '</div>'; }).join('') || '<div class="muted" style="text-align:center">' + L('لا أصناف متاحة حالياً.', 'No items available now.') + '</div>') +
      (x.it.some(function (i) { return i.rx; }) ? '<div class="muted" style="font-size:12px">' + t('rxn') + '</div>' : '');
  };
  function groupsLive() {
    var g = {};
    Object.keys(S.cart || {}).forEach(function (id) { var i = ITEM[id]; if (!i) return; var q = S.cart[id] || 0; if (q <= 0) return; (g[i.mid] = g[i.mid] || { m: MER[i.mid], l: [], items: 0 }).l.push({ i: i, q: q }); g[i.mid].items += i.p * q; });
    return Object.keys(g).map(function (k) { return g[k]; }).filter(function (x) { return x.m; });
  }
  function liveTotals() {
    var gs = groupsLive(), items = 0, dl = 0;
    gs.forEach(function (x) { items += x.items; dl += cfgFee(x.m); });
    var sv = gs.length ? cfgSvc() * gs.length : 0;
    return { gs: gs, items: items, dl: dl, sv: sv, total: items + dl + sv };
  }
  V.cart = function () {
    var T = liveTotals();
    if (!T.gs.length) return '<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center"><span class="ib s" style="width:80px;height:80px;border-radius:50%">' + ic('bag', 34) + '</span><h2>' + t('empty') + '</h2><p class="muted">' + t('emptyd') + '</p><button class="btn p" style="width:auto" data-a="go:home">' + t('browse') + '</button></div>';
    return '<h1 style="font-size:22px">' + t('cart') + '</h1>' + T.gs.map(function (x) {
      return '<div class="card"><div class="row" style="margin-bottom:6px"><span class="ib t-' + esc(x.m.ty) + '" style="width:36px;height:36px;border-radius:12px">' + ic(x.m.ic, 18) + '</span><b class="sp">' + esc(nm(x.m)) + '</b><span class="muted">' + m(cfgFee(x.m)) + '</span></div>' +
        x.l.map(function (y) { return '<div class="row" style="padding:8px 0"><div class="sp"><b style="font-size:14px">' + esc(nm(y.i)) + '</b>' + (y.i.rx ? ' <span class="bd e">' + t('rx') + '</span>' : '') + '<div class="muted">' + m(y.i.p * y.q) + '</div></div>' + ctl2(y.i.id) + '</div>'; }).join('') + '</div>';
    }).join('') +
      '<div class="card sum"><div><span>' + t('sub') + '</span><span>' + m(T.items) + '</span></div><div><span>' + t('dlv') + '</span><span>' + m(T.dl) + '</span></div><div><span>' + t('svc') + '</span><span>' + m(T.sv) + '</span></div><div class="tt"><span>' + t('total') + '</span><span>' + m(T.total) + '</span></div></div>' +
      '<div class="muted" style="font-size:12px">' + L('يُحسب كل متجر كطلب منفصل. تُأكَّد الأسعار والرسوم في الخادم قبل حفظ الطلب.', 'Each store is a separate order. Prices and fees are confirmed by the server before the order is saved.') + '</div>' +
      '<button class="btn p" data-a="go:checkout">' + t('checkout') + ' · ' + m(T.total) + '</button>';
  };
  X.liveAddr = function (v) { S.liveAddrId = v; render(); };
  function loadAddrs(force) {
    if (S.live.addrsLoading || (S.live.addrs && !force)) return;
    if (DB.me === 'u0' || !P_()) { S.live.addrs = []; return; }
    S.live.addrsLoading = true;
    authFetch('/api/account/addresses', { method: 'GET' }).then(function (r) {
      S.live.addrs = (r && r.addresses) || [];
      var cur = S.live.addrs.find(function (a) { return a.id === S.liveAddrId; });
      if (!cur) { var d = S.live.addrs.find(function (a) { return a.is_default; }) || S.live.addrs[0]; S.liveAddrId = d ? d.id : null; }
    }).catch(function () { S.live.addrs = S.live.addrs || []; }).then(function () { S.live.addrsLoading = false; if (S.s.n === 'checkout') render(); });
  }
  V.checkout = function () {
    var T = liveTotals();
    if (!T.gs.length) return '<h1 style="font-size:22px">' + t('checkout') + '</h1><div class="muted" style="text-align:center">' + t('empty') + '</div><button class="btn p" data-a="go:home">' + t('browse') + '</button>';
    if (DB.me === 'u0') return head(t('checkout'), 'cart') + '<div class="card emptyc"><b>' + L('سجّل دخولك لإتمام الطلب', 'Sign in to place your order') + '</b><span class="muted">' + L('يُحفظ الطلب في حسابك ويتابعه فريق HEETLAK.', 'The order is saved to your account and tracked by the HEETLAK team.') + '</span><button class="btn p" data-a="go:login">' + L('تسجيل الدخول', 'Sign in') + '</button></div>';
    loadAddrs();
    var methods = (S.live.cfg && S.live.cfg.payment_methods) || ['cash'];
    if (methods.indexOf(S.pay) < 0) S.pay = methods[0];
    var LBL = { cash: L('نقداً عند الاستلام', 'Cash on delivery'), bank: L('تحويل مصرفي', 'Bank transfer'), wal: L('من المحفظة', 'HEETLAK wallet') };
    var opts = methods.map(function (k) { return '<button class="card row" style="width:100%;text-align:start;border:2px solid ' + (S.pay === k ? 'var(--pri)' : 'transparent') + '" data-a="pay:' + k + '"><b class="sp" style="font-size:15px">' + (LBL[k] || k) + '</b>' + (S.pay === k ? ic('check', 20) : '') + '</button>'; }).join('');
    var ad = S.live.addrs;
    var adHtml = ad === null ? '<div class="card emptyc"><span class="spn"></span></div>' : ad.length ? ad.map(function (a) {
      var t2 = [a.area, a.street, a.details].filter(Boolean).join(', ');
      return '<button class="card row" style="width:100%;text-align:start;border:2px solid ' + (S.liveAddrId === a.id ? 'var(--pri)' : 'transparent') + '" data-a="liveAddr:' + esc(a.id) + '"><span class="ib s">' + ic('pin', 20) + '</span><span class="sp"><b style="font-size:15px">' + esc(a.label || '') + '</b><span class="muted" style="display:block">' + esc(t2) + (CITIES[a.city] ? ' · ' + CITIES[a.city][S.lang === 'ar' ? 0 : 1] : '') + '</span></span>' + (S.liveAddrId === a.id ? ic('check', 20) : '') + '</button>';
    }).join('') : '<div class="card emptyc"><b>' + L('لا عنوان توصيل محفوظ', 'No saved delivery address') + '</b><span class="muted">' + L('أضف عنواناً من حسابك ثم أعد المحاولة.', 'Add an address in your account, then try again.') + '</span><button class="btn g" data-a="go:addresses">' + L('إدارة العناوين', 'Manage addresses') + '</button></div>';
    var busy = !!(S.busy && S.busy.place);
    return head(t('checkout'), 'cart') + '<p class="muted">' + L('طلباتك', 'Your orders') + '</p>' +
      T.gs.map(function (x) { return '<div class="card" style="display:flex;flex-direction:column;gap:4px">' + x.l.map(function (y) { return '<div class="row"><span class="sp" style="font-size:14px">' + esc(nm(y.i)) + ' × ' + y.q + '</span><b style="font-size:13px">' + m(y.i.p * y.q) + '</b></div>'; }).join('') + '<div class="muted" style="font-size:12px">' + esc(nm(x.m)) + ' · ' + t('dlv') + ' ' + m(cfgFee(x.m)) + ' · ' + t('svc') + ' ' + m(cfgSvc()) + '</div></div>'; }).join('') +
      '<p class="muted">' + t('addr') + '</p>' + adHtml + '<p class="muted">' + t('pay') + '</p>' + opts +
      (S.pay === 'wal' ? '<div class="muted" style="font-size:12px">' + L('يُخصم المبلغ من رصيد محفظتك ويُرفض الطلب إن كان الرصيد غير كافٍ.', 'The amount is deducted from your wallet balance; the order is rejected if the balance is not enough.') + '</div>' : '') +
      '<div class="card sum"><div><span>' + t('sub') + '</span><span>' + m(T.items) + '</span></div><div><span>' + t('dlv') + '</span><span>' + m(T.dl) + '</span></div><div><span>' + t('svc') + '</span><span>' + m(T.sv) + '</span></div><div class="tt"><span>' + t('total') + '</span><span>' + m(T.total) + '</span></div></div>' +
      '<button class="btn p" data-a="place" ' + (busy || !S.liveAddrId ? 'disabled' : '') + '>' + (busy ? '<span class="spn"></span>' : '') + t('place') + ' · ' + m(T.total) + '</button>';
  };
  V.done = function () { S.s = { n: 'orders' }; return V.orders(); };

  /* ---------- place order on the server (prices, fees and totals come from D1) ---------- */
  X.place = async function () {
    if (S.busy && S.busy.place) return;
    if (DB.me === 'u0') { S.after = 'checkout'; S.s = { n: 'login' }; save(); render(); return; }
    var T = liveTotals(); if (!T.gs.length) return;
    if (!S.liveAddrId) { msgL(eTxt('address_required'), 'err'); render(); return; }
    var pay = ['cash', 'bank', 'wal'].indexOf(S.pay) >= 0 ? S.pay : 'cash';
    S.busy = S.busy || {}; S.busy.place = 1; S.acct.msg = ''; render();
    var groupId = 'G' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    var ids = [];
    try {
      for (var k = 0; k < T.gs.length; k++) {
        var x = T.gs[k];
        var items = x.l.map(function (y) { return { product_id: y.i.id, qty: Math.max(1, Math.round(y.q)) }; });
        var r = await authFetch('/api/account/orders', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'ord-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '-' + x.m.id }, body: JSON.stringify({ store_id: x.m.id, items: items, payment_method: pay, address_id: S.liveAddrId, group_id: groupId }) });
        if (r && r.order && r.order.id) ids.push(r.order.id);
      }
      S.cart = {}; save();
      if (typeof A === 'function') { } // account data is refreshed below via the public account actions
      S.acct.orders.loaded = false; S.acct.orders.list = null; S.acct.orders.page = 1;
      S.acct.order = null;
      // refresh stats and wallet lazily
      authFetch('/api/account/stats', { method: 'GET' }).then(function (s) { if (s && s.total != null) S.acct.stats = s; }).catch(function () {});
      S.busy && delete S.busy.place;
      msgL(L('تم إنشاء الطلب وحفظه على الخادم.', 'Order created and saved on the server.'), 'ok');
      if (ids.length) { S.s = { n: 'aorder', id: ids[0] }; S.acct.order = await authFetch('/api/account/orders/' + encodeURIComponent(ids[0]), { method: 'GET' }).catch(function () { return null; }); }
      else S.s = { n: 'orders' };
      playSound('order_accepted');
    } catch (e) {
      if (S.busy) delete S.busy.place;
      msgL(eTxt((e && (e.code || e.message)) || 'network'), 'err');
    }
    render();
  };
  // keep the cart badge in sync with live catalog prices
  var _groups = groups; // original helper is still used by some legacy paths

  /* ---------- server OTP for sign-up ---------- */
  X.rgs = function (v) {
    if (v === 'fg') { S.s = { n: 'login' }; S.lg = { err: L('لاستعادة كلمة المرور تواصل مع الدعم عبر التطبيق أو لوحة الإدارة.', 'To reset your password, contact support in the app or the control panel.') }; render(); return; }
    S.rg = newRg('reg'); S.fv = {}; S.rg.notice = ''; S.s = { n: 'reg' }; render();
  };
  X.rgre = function () {
    var R = S.rg; if (!R || R.tries > 5) return;
    if (!P_()) { R.err = L('لا يوجد اتصال بالخادم.', 'No server connection.'); render(); return; }
    R.t = 30; R.err = ''; R.notice = L('جارٍ إرسال الرمز…', 'Sending the code…'); render();
    authFetch('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ phone: R.phone }) }).then(function () {
      R.notice = L('أرسلنا رمزاً مكوناً من 6 أرقام عبر رسالة نصية.', 'We sent a 6-digit code by SMS.'); render();
      var iv = setInterval(function () { R.t = Math.max(0, R.t - 1); if (R.t <= 0) clearInterval(iv); }, 1000);
    }).catch(function (e) { R.notice = ''; R.err = L('تعذّر إرسال الرمز. تحقق من الرقم وحاول لاحقاً.', 'Could not send the code. Check the number and try later.'); render(); });
  };
  X.rgn = function () {
    var R = S.rg; if (!R || R.busy) return; var F = S.fv || {}; R.err = '';
    if (R.i === 0) {
      var p = normPh(F.ph); if (!phOk(p)) { R.err = L('أدخل رقماً ليبياً صحيحاً (مثال 0912345678)', 'Enter a valid Libyan number (e.g. 0912345678)'); render(); return; }
      R.phone = p; R.i = 1; R.t = 0; [0, 1, 2, 3, 4, 5].forEach(function (k) { delete F['o' + k]; }); save(); X.rgre(); render(); return;
    }
    if (R.i === 1) {
      var c = [0, 1, 2, 3, 4, 5].map(function (k) { return F['o' + k] || ''; }).join('');
      if (c.length < 6) { R.err = L('أدخل الرمز كاملاً (6 أرقام)', 'Enter the full 6-digit code'); render(); return; }
      R.busy = 1; render();
      authFetch('/api/auth/verify-phone', { method: 'POST', body: JSON.stringify({ phone: R.phone, code: c }) }).then(function () {
        R.busy = 0; R.i = 2; R.err = ''; delete R.notice; [0, 1, 2, 3, 4, 5].forEach(function (k) { delete F['o' + k]; }); render();
      }).catch(function (e) { R.busy = 0; R.tries = (R.tries || 0) + 1; [0, 1, 2, 3, 4, 5].forEach(function (k) { delete F['o' + k]; }); R.err = (e && e.message === 'code_expired') ? L('انتهت صلاحية الرمز. أعد الإرسال.', 'The code expired. Send it again.') : L('الرمز غير صحيح', 'Incorrect code'); render(); });
      return;
    }
    var n = (F.nm || '').trim();
    if (n.length < 2) { R.err = L('أدخل اسمك', 'Enter your name'); render(); return; }
    if ((F.p1 || '').length < 8 || pwScore(F.p1 || '') < 2) { R.err = L('كلمة المرور ضعيفة: 8 أحرف على الأقل مع حروف وأرقام', 'Weak password: 8+ characters with letters and numbers'); render(); return; }
    if (F.p1 !== F.p2) { R.err = L('كلمتا المرور غير متطابقتين', 'Passwords do not match'); render(); return; }
    if (!R.terms) { R.err = L('يلزم الموافقة على الشروط', 'You need to accept the terms'); render(); return; }
    if (!P_()) { R.err = L('لا يوجد اتصال بالخادم.', 'No server connection.'); render(); return; }
    R.busy = 1; render();
    authFetch('/api/auth/register', { method: 'POST', body: JSON.stringify({ phone: R.phone, password: F.p1, name: n }) }).then(async function () {
      R.busy = 0; await Repo.syncMe(); S.role = 'c'; S.city = R.city; R.done = true; S.fv = {}; save(); render();
    }).catch(function (e) {
      R.busy = 0; var m2 = (e && e.message) || '';
      R.err = m2 === 'phone_taken' ? L('الرقم مسجّل مسبقاً. سجّل دخولك.', 'This number is already registered. Sign in.') : m2 === 'weak_password' ? L('كلمة المرور ضعيفة.', 'Weak password.') : L('تعذّر إنشاء الحساب. حاول مرة أخرى.', 'Could not create the account. Try again.'); render();
    });
  };
  // The 6-digit OTP needs 6 inputs; rebuild the register step-1 view for 6 digits.
  var V_reg_old = V.reg;
  V.reg = function () {
    var h = V_reg_old();
    if (S.rg && S.rg.i === 1 && h.indexOf('data-pfo="0"') >= 0) {
      // replace 4-digit OTP row with 6 boxes
      h = h.replace(/<div class="otp">[\s\S]*?<\/div>/, '<div class="otp">' + [0, 1, 2, 3, 4, 5].map(function (k) { return '<input id="po' + k + '" class="po" data-pfo="' + k + '" inputmode="numeric" maxlength="1" value="' + esc((S.fv || {})['o' + k] || '') + '" aria-label="' + L('رقم', 'Digit') + ' ' + (k + 1) + '">'; }).join('') + '</div>');
      if (S.rg.notice) h = h.replace('<div class="er" role="alert"></div>', '<div class="er" role="alert"></div><div class="muted">' + esc(S.rg.notice) + '</div>');
    }
    return h;
  };
  // Re-apply the 6-digit input behaviour for the extra two boxes.
  APP.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.dataset || t.dataset.pfo === undefined) return;
    var pf = S.pf; if (pf) return; // payment OTP handled by legacy code
    var R = S.rg; if (!R) return;
    t.value = String(t.value || '').replace(/\D/g, '').slice(-1);
    var k = +String(t.id).slice(2), F = S.fv || {};
    F['o' + k] = t.value;
    var nx = document.getElementById('po' + (k + 1)); if (t.value && nx) nx.focus();
    if (k === 5 && t.value) { var c = [0, 1, 2, 3, 4, 5].map(function (i) { return F['o' + i] || ''; }).join(''); if (/^\d{6}$/.test(c)) X.rgn(); }
  });

  /* ---------- notifications ---------- */
  function loadNotifs() {
    if (S.notifs.loading || !P_() || DB.me === 'u0') return;
    S.notifs.loading = true;
    authFetch('/api/account/notifications?limit=30', { method: 'GET' }).then(function (r) {
      var list = (r && r.notifications) || [];
      var seen = S.notifSeen || (S.notifSeen = {});
      var soundMap = { new_order:'new_order', order_accepted:'order_accepted', order_preparing:'order_preparing', driver_assigned:'driver_assigned', driver_nearby:'driver_nearby', order_picked_up:'order_picked_up', order_delivered:'order_delivered', payment_success:'payment_success', payment_failed:'payment_failed', new_message:'new_message', urgent_alert:'urgent_alert' };
      list.forEach(function (n) {
        if (n.read_at) return;
        if (seen[n.id]) return;
        seen[n.id] = 1;
        var key = soundMap[n.type] || 'general_notification';
        if (typeof playSound === 'function') playSound(key);
      });
      try { localStorage.setItem('h_notifSeen', JSON.stringify(seen)); } catch (e) {}
      S.notifs.list = list; S.notifs.unread = (r && r.unread) || 0;
      if (S.s.n === 'notifs') render();
    }).catch(function () { S.notifs.list = S.notifs.list || []; }).then(function () { S.notifs.loading = false; });
  }
  V.notifs = function () {
    if (DB.me === 'u0') return '<h1 style="font-size:22px">' + L('الإشعارات', 'Notifications') + '</h1><div class="card emptyc"><b>' + L('سجّل دخولك لعرض إشعاراتك', 'Sign in to see your notifications') + '</b><button class="btn p" data-a="go:login">' + L('تسجيل الدخول', 'Sign in') + '</button></div>';
    loadNotifs();
    var list = S.notifs.list;
    if (!list) return '<h1 style="font-size:22px">' + L('الإشعارات', 'Notifications') + '</h1><div class="card emptyc"><span class="spn"></span></div>';
    return '<div class="row"><h1 class="sp" style="font-size:22px">' + L('الإشعارات', 'Notifications') + '</h1>' + (S.notifs.unread ? '<button class="chip on" data-a="liveReadAll">' + L('تعليم الكل كمقروء', 'Mark all read') + '</button>' : '') + '</div>' +
      (list.map(function (n) {
        var unread = !n.read_at;
        return '<button class="card row" style="width:100%;text-align:start;' + (unread ? 'border:1.5px solid var(--pri)' : '') + '" data-a="liveNotif:' + esc(n.id) + '"><span class="ib s" style="width:36px;height:36px;border-radius:12px">' + ic('alert', 18) + '</span><span class="sp"><b style="font-size:14px">' + esc(L(n.title_ar, n.title_en || n.title_ar)) + '</b><span class="muted" style="display:block;font-size:12px">' + esc(L(n.body_ar, n.body_en || n.body_ar)) + '</span><span class="muted" style="display:block;font-size:11px;direction:ltr;text-align:start">' + new Date(n.created_at).toLocaleString() + '</span></span></button>';
      }).join('') || emptyC('alert', L('لا إشعارات بعد', 'No notifications yet'), L('ستظهر هنا تحديثات طلباتك والدعم والمدفوعات.', 'Order, support and payment updates will appear here.')));
  };
  X.liveNotif = function (id) {
    authFetch('/api/account/notifications/' + encodeURIComponent(id) + '/read', { method: 'POST', body: '{}' }).then(function () {
      var n = (S.notifs.list || []).find(function (x) { return x.id === id; });
      if (n && !n.read_at) { n.read_at = Date.now(); S.notifs.unread = Math.max(0, (S.notifs.unread || 0) - 1); }
      if (n && n.order_id) { S.s = { n: 'aorder', id: n.order_id }; S.acct.order = null; render(); authFetch('/api/account/orders/' + encodeURIComponent(n.order_id), { method: 'GET' }).then(function (o) { S.acct.order = o; render(); }).catch(function () {}); return; }
      render();
    }).catch(function () {});
  };
  X.liveReadAll = function () {
    authFetch('/api/account/notifications/read-all', { method: 'POST', body: '{}' }).then(function () {
      (S.notifs.list || []).forEach(function (n) { n.read_at = n.read_at || Date.now(); }); S.notifs.unread = 0; render();
    }).catch(function () {});
  };
  // Add a notifications row to the account screen.
  var _meOld = V.me;
  V.me = function () {
    var h = _meOld();
    if (S.role !== 'c') return h;
    var anchor = "row('chat', L('الدعم والمساعدة', 'Support & help')";
    if (h.indexOf(anchor) >= 0) {
      loadNotifs();
      var badge = S.notifs.unread ? '<span class="bd w">' + S.notifs.unread + '</span>' : '';
      h = h.replace(anchor, "row('alert', L('الإشعارات', 'Notifications'), L('تحديثات الطلبات والدفع والدعم', 'Order, payment and support updates'), 'go:notifs', '" + badge + "'), " + anchor);
    }
    return h;
  };

  /* ---------- keep the account session/customer role in sync; periodic refresh ---------- */
  var _sync = Repo.syncMe;
  Repo.syncMe = async function () {
    try { await _sync(); } catch (e) {}
    /* keep the role chosen by syncMe; do not force customer */
  };
  setInterval(function () {
    if (document.hidden || !P_()) return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    if (S.s.n === 'aorder' && S.s.id && DB.me !== 'u0') {
      authFetch('/api/account/orders/' + encodeURIComponent(S.s.id), { method: 'GET' }).then(function (o) {
        if (o && o.order && S.s.n === 'aorder' && S.s.id === o.order.id) {
          var prev = S.acct.order && S.acct.order.order ? S.acct.order.order.status : null;
          S.acct.order = o;
          if (prev && prev !== o.order.status) { msgL(L('تحدّثت حالة الطلب: ', 'Order status updated: ') + L(({ pending: 'بانتظار القبول', confirmed: 'تم القبول', preparing: 'قيد التجهيز', out_for_delivery: 'في الطريق', delivered: 'تم التسليم', cancelled: 'ملغاة' }[o.order.status] || o.order.status), o.order.status), 'ok'); }
          render();
        }
      }).catch(function () {});
    } else if (DB.me !== 'u0') {
      loadNotifs();
    }
  }, 15000);

  /* ---------- service worker + web push ---------- */
  var _swReg = null;
  function _urlBase64ToUint8Array(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const bin = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js', { scope: './' }).then(function (reg) { _swReg = reg; }).catch(function () {});
  }
  X.enablePush = async function () {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      try { alert(L('المتصفح لا يدعم الإشعارات الفورية.', 'This browser does not support push notifications.')); } catch (e) {}
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm !== 'granted') { try { alert(L('لم يتم منح إذن الإشعارات.', 'Notification permission not granted.')); } catch (e) {} return; }
    try {
      if (!_swReg) _swReg = await navigator.serviceWorker.ready;
      const r = await authFetch('/api/account/push/vapid-public-key', { method: 'GET' });
      const pub = r && r.publicKey;
      if (!pub) { try { alert(L('Push غير مُعدّ على الخادم.', 'Push is not configured on server.')); } catch (e) {} return; }
      const sub = await _swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _urlBase64ToUint8Array(pub) });
      const j = sub.toJSON();
      await authFetch('/api/account/push/subscribe', { method: 'POST', body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys }) });
      try { alert(L('تم تفعيل الإشعارات الفورية.', 'Push notifications enabled.')); } catch (e) {}
    } catch (e) {
      console.error('enablePush err', e && e.message);
      try { alert(L('تعذّر تفعيل الإشعارات الفورية.', 'Could not enable push notifications.')); } catch (e2) {}
    }
  };
  X.disablePush = async function () {
    try {
      if (_swReg) {
        const sub = await _swReg.pushManager.getSubscription();
        if (sub) { await authFetch('/api/account/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }); await sub.unsubscribe(); }
      } else {
        await authFetch('/api/account/push/unsubscribe', { method: 'POST', body: '{}' });
      }
    } catch (e) {}
  };
  // register SW after load
  setTimeout(registerSW, 1000);

  // Start loading the live catalog right away.
  S.live.addrs = null;
  loadCatalog(true);
})();
