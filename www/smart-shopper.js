/* ===== HEETLAK — Smart Shopper (server-backed): customer requests + exclusive driver pool =====
 * Customer writes a list (groceries / cleaning / any request) and sends it.
 * Drivers see available requests. Opening a request locks it on the server so it
 * disappears for every other driver. Rejecting releases it immediately to another driver.
 */
(function () {
  'use strict';
  var P_ = function () { return typeof API_BASE !== 'undefined' && API_BASE; };
  var CATS = {
    grocery: ['مواد غذائية', 'Groceries'],
    cleaning: ['مواد تنظيف', 'Cleaning supplies'],
    other: ['طلبات أخرى', 'Other requests']
  };
  var CAT_IC = { grocery: 'bask', cleaning: 'list', other: 'bag' };
  var ST_LBL = {
    NEW: ['بانتظار المتجر', 'Waiting for the store', 'w'],
    MERCHANT_REVIEW: ['قيد مراجعة المتجر', 'Store reviewing', 'w'],
    REJECTED: ['مرفوض من المتجر', 'Rejected by the store', 'e'],
    ACCEPTED: ['قبل المتجر الطلب', 'Store accepted', 'ok'],
    ESTIMATED_QUOTE_PENDING: ['سعر تقديري بانتظار موافقتك', 'Estimated price pending', 'w'],
    PREPARING: ['قيد التجهيز', 'Preparing', 'w'],
    CASHIER_REVIEW: ['مراجعة الكاشير', 'Cashier review', 'w'],
    FINAL_QUOTE_PENDING: ['السعر النهائي بانتظار موافقتك', 'Final price pending', 'w'],
    FINAL_QUOTE_APPROVED: ['تم اعتماد السعر النهائي', 'Final price approved', 'ok'],
    PAYMENT_PENDING: ['بانتظار تأكيد الدفع', 'Payment pending confirmation', 'w'],
    PAYMENT_CONFIRMED: ['تم تأكيد الدفع', 'Payment confirmed', 'ok'],
    READY_FOR_PICKUP: ['جاهز للاستلام', 'Ready for pickup', 'ok'],
    RIDER_ASSIGNING: ['جارٍ تعيين مندوب', 'Assigning a courier', 'w'],
    RIDER_OFFERED: ['عرض المهمة على مندوب', 'Courier offer sent', 'w'],
    RIDER_ASSIGNED: ['تم تعيين المندوب', 'Courier assigned', 'ok'],
    RIDER_REJECTED: ['المندوب رفض — جارٍ الإسناد', 'Courier declined — reassigning', 'w'],
    RIDER_ARRIVED_AT_STORE: ['المندوب وصل المتجر', 'Courier at the store', 'ok'],
    PICKED_UP: ['المندوب استلم الطلب', 'Order picked up', 'ok'],
    ON_THE_WAY: ['المندوب في الطريق إليك', 'Courier on the way', 'ok'],
    ARRIVED_AT_CUSTOMER: ['المندوب وصل إليك', 'Courier arrived', 'ok'],
    DELIVERED: ['تم التوصيل', 'Delivered', 'ok'],
    COMPLETED: ['مكتمل', 'Completed', 'ok'],
    CANCELLED: ['ملغى', 'Cancelled', 'e'],
    PAYMENT_FAILED: ['فشل الدفع', 'Payment failed', 'e'],
    REFUND_PENDING: ['بانتظار استرداد المبلغ', 'Refund pending', 'w'],
    REFUNDED: ['تم استرداد المبلغ', 'Refunded', 'ok'],
    new: ['بانتظار مندوب', 'Waiting for a driver', 'w'],
    assigned: ['قبل المندوب الطلب', 'Driver accepted', 'ok'],
    quoted: ['عرض السعر جاهز', 'Quote ready', 'w'],
    approved: ['تمت الموافقة', 'Approved', 'ok'],
    purchased: ['تم الشراء', 'Purchased', 'w'],
    delivering: ['في الطريق إليك', 'Out for delivery', 'w'],
    delivered: ['تم التسليم', 'Delivered', 'ok'],
    cancelled: ['ملغى', 'Cancelled', 'e'],
    disputed: ['قيد المراجعة', 'Under review', 'e']
  };
  function stLbl(s) {
    var x = ST_LBL[s] || [s, s, 'w'];
    return { text: L(x[0], x[1]), cls: x[2] };
  }
  function catLbl(c) {
    var x = CATS[c] || CATS.other;
    return L(x[0], x[1]);
  }
  function catIc(c) { return CAT_IC[c] || 'bag'; }
  function errSmart(e) {
    var c = (e && (e.code || e.message)) || 'network';
    var M = {
      unauthorized: ['انتهت الجلسة. سجّل الدخول من جديد.', 'Session expired. Sign in again.'],
      forbidden: ['هذا الإجراء متاح للمناديب المعتمدين فقط.', 'This action is available to approved drivers only.'],
      network: ['تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.', 'Could not reach the server. Check your connection and try again.'],
      list_required: ['اكتب قائمة الطلبات أولاً.', 'Write your shopping list first.'],
      address_required: ['أدخل عنوان التوصيل.', 'Enter the delivery address.'],
      bad_address: ['عنوان التوصيل غير صالح.', 'The delivery address is not valid.'],
      too_many_active: ['لديك عدد كبير من الطلبات النشطة. أكمل طلباً أو ألغِ طلباً أولاً.', 'You have too many active requests. Complete or cancel one first.'],
      already_claimed: ['سبق مندوب آخر وفتح هذا الطلب.', 'Another driver already opened this request.'],
      not_available: ['لم يعد هذا الطلب متاحاً.', 'This request is no longer available.'],
      not_yours: ['انتهت مدة فتح الطلب. حدّث القائمة.', 'Your hold on this request ended. Refresh the list.'],
      not_found: ['الطلب غير موجود.', 'Request not found.'],
      cancel_not_allowed: ['لا يمكن إلغاء الطلب في حالته الحالية.', 'The request cannot be cancelled in its current state.'],
      insufficient_balance: ['رصيد المحفظة غير كافٍ.', 'Wallet balance is not enough.'],
      payment_method_disabled: ['طريقة الدفع غير مفعّلة.', 'Payment method is disabled.'],
      final_quote_required: ['اعتمد السعر النهائي أولاً.', 'Approve the final quote first.'],
      quote_not_pending: ['تغير عرض السعر. حدّث الطلب.', 'The quote changed. Refresh the order.'],
      insufficient_custody: ['عهدة المندوب غير كافية لهذا الطلب النقدي.', 'Courier cash custody is not enough for this cash order.'],
      driver_busy: ['لديك مهمة نشطة. أكملها أولاً.', 'You have an active mission. Finish it first.'],
      offer_expired: ['انتهت مهلة العرض.', 'The offer expired.'],
      no_offer: ['لا يوجد عرض مهمة لك الآن.', 'No mission offer for you now.'],
      pay_store_required: ['سجّل الدفع للمتجر أولاً.', 'Record the store payment first.'],
      not_supported_for_pharmacy: ['الصيدلية لا تستخدم قائمة التجهيز الورقية.', 'Pharmacy does not use a paper picking list.'],
      chat_not_supported: ['الدردشة متاحة لطلبات الصيدلية فقط.', 'Chat is available for pharmacy orders only.']
    };
    var x = M[c];
    return x ? L(x[0], x[1]) : (L('تعذّر إتمام العملية', 'Could not complete the action') + (c ? ' (' + c + ')' : ''));
  }
  function ago(ts) {
    var mnt = Math.max(0, Math.floor((Date.now() - (ts || Date.now())) / 60000));
    if (mnt < 1) return L('الآن', 'now');
    if (mnt < 60) return mnt + ' ' + L('دقيقة', 'min');
    var h = Math.floor(mnt / 60);
    if (h < 24) return h + ' ' + L('ساعة', 'h');
    return Math.floor(h / 24) + ' ' + L('يوم', 'd');
  }
  function bannerSafe(text, type) {
    if (!text) return '';
    var ok = type !== 'err';
    return '<div class="acmsg ' + (ok ? 'ok' : 'err') + '" style="margin-bottom:4px">' + ic(ok ? 'check' : 'alert', 18) + '<span class="sp">' + esc(text) + '</span></div>';
  }

  S.smart = S.smart || { my: null, loaded: false, loading: false, err: '', msg: '', msgType: 'ok', busy: false, cancelAsk: null, addrs: null, addrsLoading: false, addrsLoaded: false, draftLoaded: false, openMenu: null, pasteOpen: false, pasteText: '', pastePreview: null, draftStatus: 'saved', detailId: null, detail: null, detailLoading: false, stores: null, storesLoading: false, storesLoaded: false, storeModal: false, mode: 'wizard', step: 1, viewOrderId: null, d: { cat: 'grocery', list: '', store: '', storeId: '', addr: '', addressId: '', note: '', area: '', budget: '', handover: 'pickup', replacement: 'ask', schedule: 'asap', items: [] } };
  S.smartDrv = S.smartDrv || { data: null, loaded: false, loading: false, err: '', msg: '', msgType: 'ok', detail: null, fp: '', busy: null, hbAt: 0 };

  /* ===================== CUSTOMER ===================== */
  function loadMySmart(force) {
    if (!P_() || DB.me === 'u0') return Promise.resolve();
    if (S.smart.loading) return Promise.resolve();
    if (S.smart.loaded && !force) return Promise.resolve();
    S.smart.loading = true;
    return authFetch('/api/account/smart-orders', { method: 'GET' }).then(function (r) {
      S.smart.my = (r && r.orders) || [];
      S.smart.loaded = true; S.smart.err = '';
    }).catch(function (e) {
      if (!S.smart.my) S.smart.err = errSmart(e);
    }).then(function () {
      S.smart.loading = false;
      if (S.s === undefined || (S.s.n === 'sl' && S.role === 'c')) { try { render(); } catch (e) {} }
    });
  }
  function loadSmartDetail(id, force) {
    if (!P_() || DB.me === 'u0' || !id) return Promise.resolve();
    if (S.smart.detailLoading) return Promise.resolve();
    if (S.smart.detail && S.smart.detail.order && S.smart.detail.order.id === id && !force) return Promise.resolve();
    S.smart.detailLoading = true; S.smart.detail = null;
    return authFetch('/api/account/smart-orders/' + encodeURIComponent(id), { method: 'GET' }).then(function (r) {
      S.smart.detail = r || null; S.smart.err = '';
    }).catch(function (e) { S.smart.err = errSmart(e); S.smart.detail = null; }).then(function () {
      S.smart.detailLoading = false; if (S.s && S.s.n === 'sl') { try { render(); } catch (e) {} }
    });
  }
  function loadSmartAddrs() {
    if (!P_() || DB.me === 'u0' || S.smart.addrs || S.smart.addrsLoading || S.smart.addrsLoaded) return;
    S.smart.addrsLoading = true;
    authFetch('/api/account/addresses', { method: 'GET' }).then(function (r) {
      S.smart.addrs = (r && r.addresses) || [];
      S.smart.addrsLoaded = true;
      var d = S.smart.d;
      if (!(d.addr || '').trim() && S.smart.addrs.length) {
        var def = S.smart.addrs.filter(function (a) { return a.is_default; })[0] || S.smart.addrs[0];
        if (def) {
          d.addr = [def.area, def.street, def.details].filter(Boolean).join(', ');
          if (def.city && CITIES[def.city]) S.city = def.city;
        }
      }
    }).catch(function () { S.smart.addrs = []; S.smart.addrsLoaded = true; }).then(function () {
      S.smart.addrsLoading = false;
      if (S.s && S.s.n === 'sl') { try { render(); } catch (e) {} }
    });
  }

  function autoCitySS() {
    try {
      if (S.city && typeof CITIES !== 'undefined' && CITIES[S.city]) return;
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(function (pos) {
        try {
          var lat = pos.coords.latitude, lng = pos.coords.longitude;
          var best = null, bestD = Infinity;
          var cg = (typeof CITYG !== 'undefined') ? CITYG : null;
          if (cg) {
            Object.keys(cg).forEach(function (k) {
              var c = cg[k]; if (!c) return;
              var d = (c[0] - lat) * (c[0] - lat) + (c[1] - lng) * (c[1] - lng);
              if (d < bestD) { bestD = d; best = k; }
            });
          }
          if (best) { S.city = best; try { save(); } catch (e) {} try { render(); } catch (e) {} }
        } catch (e) {}
      }, function () {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    } catch (e) {}
  }
  function loadSmartStores() {
    if (!P_() || S.smart.storesLoaded || S.smart.storesLoading) return;
    S.smart.storesLoading = true;
    fetch(P_() + '/api/catalog', { cache: 'no-store', headers: { 'content-type': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : { stores: [] }; })
      .then(function (j) { S.smart.stores = (j && j.stores) || []; })
      .catch(function () { S.smart.stores = []; })
      .then(function () {
        S.smart.storesLoading = false;
        S.smart.storesLoaded = true;
        try { render(); } catch (e) {}
      });
  }
  function ssStage(oo) {
    var s = (oo && oo.status) || '';
    if (['CANCELLED', 'REJECTED', 'REFUND_PENDING', 'REFUNDED'].indexOf(s) >= 0) return -1;
    if (['COMPLETED','DELIVERED','READY_FOR_PICKUP','READY_FOR_HANDOVER','RIDER_ASSIGNING','RIDER_OFFERED','RIDER_ASSIGNED','RIDER_REJECTED','RIDER_ARRIVED_AT_STORE','PICKED_UP','ON_THE_WAY','ARRIVED_AT_CUSTOMER'].indexOf(s) >= 0) return 5;
    if (['FINAL_QUOTE_APPROVED','PAYMENT_PENDING','PAYMENT_CONFIRMED','PAYMENT_FAILED','AWAITING_CUSTOMER_APPROVAL','AWAITING_PAYMENT','APPROVED'].indexOf(s) >= 0) return 4;
    if (['FINAL_QUOTE_PENDING','QUOTE_READY','QUOTED'].indexOf(s) >= 0) return 3;
    if (['PREPARING','CASHIER_REVIEW','ESTIMATED_QUOTE_PENDING','ACCEPTED','SHOPPING_IN_PROGRESS','BASKET_RETURNED','MERCHANT_REVIEWING','PICKING_LIST_PRINTED','assigned','PURCHASED'].indexOf(s) >= 0) return 2;
    if (['NEW','MERCHANT_REVIEW','new'].indexOf(s) >= 0) return 1;
    return 0;
  }
  function ssTimelineHtml(oo) {
    var steps = [
      L('إعداد قائمة المشتريات','Build the shopping list'),
      L('استلام المتجر للطلب','Store receives the order'),
      L('تجميع الأصناف ومراجعتها','Pick and review items'),
      L('إصدار عرض السعر','Issue the quote'),
      L('موافقة العميل والدفع','Customer approval and payment'),
      L('التسليم أو الاستلام الذاتي','Delivery or store pickup')
    ];
    var cur = ssStage(oo);
    var active = cur < 0 ? 0 : cur;
    var rows = steps.map(function (label, i) {
      var done = cur >= 0 && i < cur;
      var now = cur >= 0 && i === cur;
      var color = done ? 'var(--ok,#159b72)' : (now ? 'var(--acc)' : '#cfcfdc');
      var ring = now ? 'box-shadow:0 0 0 4px var(--tint);' : '';
      return '<div class="row" style="gap:10px;padding:7px 0;font-size:12px;' + (done || now ? 'color:var(--ink);font-weight:700' : 'color:var(--muted)') + '">' +
        '<span style="width:9px;height:9px;border-radius:50%;background:' + color + ';flex:none;' + ring + '"></span>' +
        '<span class="sp">' + label + '</span>' +
        (now ? '<span class="muted" style="font-size:10px">' + L('الآن','now') + '</span>' : '') + '</div>';
    }).join('');
    return '<div style="margin:8px 0 2px">' +
      (cur < 0 ? '<div class="muted" style="color:var(--err,#d84d60);font-size:12px">' + L('تم إلغاء الطلب','Order cancelled') + '</div>' :
      '<div class="row" style="gap:10px;margin-bottom:6px"><div style="flex:1;height:6px;border-radius:10px;background:var(--line,#ececf2);overflow:hidden"><div style="height:100%;width:' + Math.round((active + 1) / 6 * 100) + '%;background:var(--acc);border-radius:10px"></div></div><span class="muted" style="font-size:10px;white-space:nowrap">' + (active + 1) + ' / 6</span></div>') +
      '<div class="timeline">' + rows + '</div></div>';
  }

  var UNITS_SS = ['piece','pack','box','carton','bag','bottle','tray','kg','gram','liter','other'];
  function unitLabelSS(u) {
    var map = { piece:['قطعة','Piece'], pack:['علبة','Pack'], box:['صندوق','Box'], carton:['كرتون','Carton'], bag:['كيس','Bag'], bottle:['قارورة','Bottle'], tray:['طبق','Tray'], kg:['كجم','kg'], gram:['غرام','g'], liter:['لتر','L'], other:['أخرى','Other'] };
    var x = map[u] || map.other;
    return L(x[0], x[1]);
  }
  function newItemSS() { return { id: 'I' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), name: '', qty: 1, unit: 'piece', notes: '', image: '' }; }
  function draftKeySS() { return 'h_smart_draft_' + (DB.me || 'u0'); }
  function saveDraftSS() {
    try {
      var d = S.smart.d;
      localStorage.setItem(draftKeySS(), JSON.stringify({ cat: d.cat, store: d.store, storeId: d.storeId || '', addr: d.addr, note: d.note, area: d.area, budget: d.budget, handover: d.handover, replacement: d.replacement || 'ask', schedule: d.schedule || 'asap', items: d.items || [] }));
    } catch (e) {}
    S.smart.draftStatus = 'saved';
    var el = document.getElementById('ssDraftStatus'); if (el) el.textContent = L('تم الحفظ','Saved');
  }
  function loadDraftSS() {
    try {
      var raw = localStorage.getItem(draftKeySS());
      if (!raw) return;
      var j = JSON.parse(raw);
      var d = S.smart.d;
      if (j.cat) d.cat = j.cat;
      if (j.store != null) d.store = j.store;
      if (j.addr != null) d.addr = j.addr;
      if (j.note != null) d.note = j.note;
      if (j.area != null) d.area = j.area;
      if (j.budget != null) d.budget = j.budget;
      if (j.handover) d.handover = j.handover;
      if (j.replacement) d.replacement = j.replacement;
      if (j.schedule) d.schedule = j.schedule;
      if (j.storeId != null) d.storeId = j.storeId;
      if (Array.isArray(j.items)) d.items = j.items;
    } catch (e) {}
  }
  var draftTimerSS = null;
  function scheduleDraftSS() {
    S.smart.draftStatus = 'saving';
    var el = document.getElementById('ssDraftStatus'); if (el) el.textContent = L('جارٍ الحفظ…','Saving…');
    if (draftTimerSS) clearTimeout(draftTimerSS);
    draftTimerSS = setTimeout(function () { saveDraftSS(); }, 600);
  }
  function compressImageSS(file, cb) {
    var reader = new FileReader();
    reader.onload = function (e) {
      var img = new Image();
      img.onload = function () {
        var max = 720;
        var w = img.width, h = img.height;
        if (w > max || h > max) { var r = Math.min(max / w, max / h); w = Math.round(w * r); h = Math.round(h * r); }
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try { cb(null, canvas.toDataURL('image/jpeg', 0.72)); } catch (e) { cb('compress_failed'); }
      };
      img.onerror = function () { cb('bad_image'); };
      img.src = e.target.result;
    };
    reader.onerror = function () { cb('read_error'); };
    reader.readAsDataURL(file);
  }

  var slOld = V.sl;
  V.sl = function () {
    if (S.role !== 'c' || !P_()) return slOld ? slOld() : '';
    if (DB.me === 'u0') {
      return head(L('المتسوق الذكي', 'Smart shopper'), 'home') + '<div class="card emptyc"><span class="ib s">' + ic('list', 28) + '</span><b>' + L('سجّل دخولك لإرسال قائمة تسوق', 'Sign in to send a shopping list') + '</b><span class="muted">' + L('اطلب مواد غذائية أو مواد تنظيف أو أي طلبات، ويجهّزها لك مندوب.', 'Ask for groceries, cleaning supplies or any items, and a courier shops for you.') + '</span><button class="btn p" style="width:auto" data-a="smartLogin">' + L('تسجيل الدخول', 'Sign in') + '</button></div>';
    }
    if (!S.smart.draftLoaded) { if (!Array.isArray(S.smart.d.items)) S.smart.d.items = []; loadDraftSS(); S.smart.draftLoaded = true; }
    if (!Array.isArray(S.smart.d.items)) S.smart.d.items = [];
    loadMySmart(false);
    autoCitySS();
    loadSmartAddrs();
    var d = S.smart.d;
    var chips = '<div class="chips">' + Object.keys(CATS).map(function (k) {
      return '<button class="chip ' + (d.cat === k ? 'on' : '') + '" data-a="ssCat:' + k + '">' + ic(catIc(k), 15) + ' ' + catLbl(k) + '</button>';
    }).join('') + '</div>';
    var addrs = '';
    if (S.smart.addrs && S.smart.addrs.length) {
      addrs = '<div class="chips" style="flex-wrap:wrap">' + S.smart.addrs.slice(0, 6).map(function (a) {
        return '<button class="chip" data-a="ssAddrPick:' + esc(a.id) + '">' + ic('pin', 14) + ' ' + esc(a.label || a.area || L('عنوان', 'Address')) + '</button>';
      }).join('') + '</div>';
    }
    // items table (one line per item: name, qty, unit, note)
    var itemsRows = (d.items || []).map(function (it, idx) {
      var menuOpen = S.smart.openMenu === it.id;
      var thumbSm = it.image ? '<img src="' + esc(it.image) + '" style="width:18px;height:18px;object-fit:cover;border-radius:5px;flex:none" alt="">' : '';
      var menuActs = [
        [it.image ? L('إزالة الصورة','Remove image') : L('إرفاق صورة','Attach image'), it.image ? 'ssImgRemove:' : 'ssImgPick:', '']
      ];
      if (it.image) menuActs.push([L('تغيير الصورة','Change image'), 'ssImgPick:', '']);
      menuActs.push([L('نقل لأعلى','Move up'), 'ssMove:', ':-1']);
      menuActs.push([L('نقل لأسفل','Move down'), 'ssMove:', ':1']);
      menuActs.push([L('حذف الصنف','Delete item'), 'ssDelItem:', '']);
      var menuRow = function (label, act, suffix, danger) {
        return '<button type="button" class="row" style="width:100%;text-align:start;background:none;border:0;border-top:1px solid var(--line);padding:13px 4px;font-size:14px;' + (danger ? 'color:#c0392b;' : 'color:var(--txt);') + '" data-a="' + act + esc(it.id) + suffix + '">' + label + '</button>';
      };
      var menu = menuOpen ? (
        '<div style="position:fixed;inset:0;background:#15152888;z-index:80;display:flex;align-items:flex-end;justify-content:center" data-a="ssMenuClose">' +
        '<div class="card" style="max-width:440px;width:100%;border-radius:18px 18px 0 0;padding:14px 14px calc(14px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:10px" onclick="event.stopPropagation()">' +
          '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:15px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(it.name || L('خيارات الصنف','Item options')) + '</b><button class="chip" data-a="ssMenuClose">' + L('تم','Done') + '</button></div>' +
          '<div class="in"><input id="ssNote_' + esc(it.id) + '" data-item="' + esc(it.id) + '" data-field="notes" value="' + esc(it.notes || '') + '" placeholder="' + L('ملاحظة (اختياري)','Note (optional)') + '" style="height:42px;width:100%;font-size:13px" aria-label="notes"></div>' +
          '<div style="display:flex;flex-direction:column">' + menuActs.map(function (a) { return menuRow(a[0], a[1], a[2], a[1] === 'ssDelItem:'); }).join('') + '</div>' +
        '</div></div>'
      ) : '';
      return '<div class="ss-item" data-id="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:4px;padding:8px 0;border-bottom:1px solid var(--line-2)">' +
        '<div style="display:grid;grid-template-columns:22px minmax(0,1.6fr) 88px minmax(0,0.9fr) 28px;gap:4px;align-items:center">' +
          '<span style="width:22px;height:22px;border-radius:50%;background:var(--tint);color:var(--acc);display:flex;align-items:center;justify-content:center;font:700 10px Inter;flex:none">' + (idx + 1) + '</span>' +
          '<div style="display:flex;align-items:center;gap:4px;min-width:0">' + thumbSm +
            '<input class="f2" data-item="' + esc(it.id) + '" data-field="name" value="' + esc(it.name || '') + '" placeholder="' + L('اسم الصنف','Product name') + '" style="flex:1;min-width:0;height:34px;padding:0 6px;font-size:12px" aria-label="name">' +
          '</div>' +
          '<div style="display:flex;align-items:center;border:1px solid var(--line);border-radius:8px;height:34px;overflow:hidden">' +
            '<button type="button" data-a="ssQtyDelta:' + esc(it.id) + ':-1" style="width:22px;height:100%;border:0;background:var(--surface);color:var(--acc);font-weight:bold;font-size:14px;padding:0">−</button>' +
            '<input class="num" type="number" step="0.1" min="0.1" data-item="' + esc(it.id) + '" data-field="qty" value="' + esc(it.qty || 1) + '" style="width:32px;border:0;text-align:center;background:transparent;font-size:11px;padding:0" aria-label="qty">' +
            '<button type="button" data-a="ssQtyDelta:' + esc(it.id) + ':1" style="width:22px;height:100%;border:0;background:var(--surface);color:var(--acc);font-weight:bold;font-size:14px;padding:0">+</button>' +
          '</div>' +
          '<select class="f2" data-item="' + esc(it.id) + '" data-field="unit" style="height:34px;min-width:0;padding:0 2px;font-size:11px" aria-label="unit">' +
            UNITS_SS.map(function (u) { return '<option value="' + u + '"' + (it.unit === u ? ' selected' : '') + '>' + unitLabelSS(u) + '</option>'; }).join('') +
          '</select>' +
          '<button class="ib s" data-a="ssMenu:' + esc(it.id) + '" style="position:relative;width:28px;height:28px;padding:0" aria-label="actions"><span style="font-size:16px;line-height:1">⋮</span>' + (it.notes ? '<span style="position:absolute;top:1px;inset-inline-end:1px;width:7px;height:7px;border-radius:50%;background:var(--acc)"></span>' : '') + '</button>' +
        '</div>' +
        '<input type="file" id="ssi_' + esc(it.id) + '" data-ssi="' + esc(it.id) + '" accept="image/*" style="display:none">' +
        menu +
      '</div>';
    }).join('');
    var itemsHtml = itemsRows ? ('<div><div style="display:grid;grid-template-columns:22px minmax(0,1.6fr) 88px minmax(0,0.9fr) 28px;gap:4px;align-items:center;padding:0 0 6px;border-bottom:1px solid var(--line);color:var(--muted);font-size:10px"><span>#</span><span>' + L('اسم الصنف','Item name') + '</span><span style="text-align:center">' + L('الكمية','Qty') + '</span><span>' + L('النوع','Unit') + '</span><span></span></div>' + itemsRows + '</div>') : '';

    var rows = S.smart.my;
    var listHtml;
    if (rows === null) listHtml = '<div class="card emptyc"><span class="spn"></span><span class="muted">' + L('جارٍ تحميل طلباتك…', 'Loading your requests…') + '</span></div>';
    else if (!rows.length) listHtml = emptyC('list', L('لا طلبات تسوق ذكي بعد', 'No smart shopping requests yet'), L('أرسل قائمتك الأولى وسيظهر الطلب للمناديب.', 'Send your first list and drivers will see it.'));
    else listHtml = rows.map(function (o) {
      var st = stLbl(o.status);
      var stTxt = o.status === 'new' && o.claimed ? L('مندوب يتصفح طلبك', 'A driver is viewing your request') : st.text;
      var canCancel = ['new', 'assigned'].indexOf(o.status) >= 0;
      return '<div class="card" style="display:flex;flex-direction:column;gap:8px">' +
        '<div class="row"><span class="ib t-ret" style="width:36px;height:36px;border-radius:12px">' + ic(catIc(o.category), 18) + '</span><span class="sp" style="min-width:0"><b style="font-size:14px">' + esc(catLbl(o.category)) + ' · <bdi dir="ltr">#' + esc(o.id) + '</bdi></b><span class="muted" style="display:block;font-size:12px">' + ago(o.created_at) + (o.city && CITIES[o.city] ? ' · ' + esc(CITIES[o.city][S.lang === 'ar' ? 0 : 1]) : '') + '</span></span><span class="bd ' + st.cls + '">' + esc(stTxt) + '</span></div>' +
        '<button class="chip" style="align-self:flex-start" data-a="ssOpen:' + esc(o.id) + '">' + L('فتح الطلب','Open request') + '</button>' +
        '<div style="font-size:14px;white-space:pre-wrap;word-break:break-word">' + esc(o.list_text) + '</div>' +
        (o.store_name ? '<div class="muted" style="font-size:12px">' + ic('store', 13) + ' ' + esc(o.store_name) + '</div>' : '') +
        (o.assigned_driver_name ? '<div class="muted" style="font-size:12px">' + ic('bike', 13) + ' ' + esc(o.assigned_driver_name) + '</div>' : '') +
        (canCancel ? (S.smart.cancelAsk === o.id
          ? '<div class="row"><button class="btn d" style="min-height:42px" data-a="ssCancel:' + esc(o.id) + '">' + L('تأكيد الإلغاء', 'Confirm cancel') + '</button><button class="btn g" style="min-height:42px" data-a="ssCancelNo">' + L('رجوع', 'Back') + '</button></div>'
          : '<button class="chip" style="align-self:flex-start" data-a="ssCancel:' + esc(o.id) + '">' + L('إلغاء الطلب', 'Cancel request') + '</button>') : '') +
        '</div>';
    }).join('');

    var pasteOpen = !!S.smart.pasteOpen;
    var pastePreview = S.smart.pastePreview;
    var pasteArea = '';
    if (pasteOpen && pastePreview && pastePreview.items && pastePreview.items.length) {
      var pvRows = pastePreview.items.map(function (it, idx) {
        return '<div style="display:grid;grid-template-columns:20px minmax(0,1.5fr) 34px 52px minmax(0,1fr);gap:4px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:12px">' +
          '<span class="muted" style="font-size:11px">' + (idx + 1) + '</span>' +
          '<b style="font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(it.name) + '">' + esc(it.name) + '</b>' +
          '<span dir="ltr" style="text-align:center;font-weight:700">' + esc(it.qty) + '</span>' +
          '<span class="muted" style="font-size:11px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(unitLabelSS(it.unit)) + '</span>' +
          '<span class="muted" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px" title="' + esc(it.notes || '') + '">' + esc(it.notes || '—') + '</span>' +
        '</div>';
      }).join('');
      pasteArea = '<div class="card" style="display:flex;flex-direction:column;gap:8px;padding:12px">' +
        '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:14px">' + ic('list', 16) + ' ' + L('معاينة قائمة المشتريات','Shopping list preview') + '</b><span class="bd ok" style="font-size:11px">' + pastePreview.items.length + ' ' + L('صنف','items') + '</span></div>' +
        '<div style="display:grid;grid-template-columns:20px minmax(0,1.5fr) 34px 52px minmax(0,1fr);gap:4px;align-items:center;padding:0 0 6px;color:var(--muted);font-size:10px"><span>#</span><span>' + L('الصنف','Item') + '</span><span style="text-align:center">' + L('الكمية','Qty') + '</span><span>' + L('الوحدة','Unit') + '</span><span>' + L('ملاحظة','Note') + '</span></div>' +
        pvRows +
        (pastePreview.note ? '<div class="muted" style="font-size:11px;line-height:1.6;border-top:1px dashed var(--line);padding-top:6px">' + ic('list', 13) + ' ' + L('ملاحظات عامة:','General note:') + ' ' + esc(pastePreview.note) + '</div>' : '') +
        '<div class="row" style="gap:8px;margin-top:4px"><button class="btn p sp" style="min-height:42px" data-a="ssPasteApply">' + ic('check', 18) + ' ' + L('إضافة إلى القائمة','Add to list') + '</button><button class="btn g" style="width:auto;min-height:42px" data-a="ssPasteBack">' + L('تعديل','Edit') + '</button></div>' +
      '</div>';
    } else if (pasteOpen) {
      pasteArea = '<div class="card" style="display:flex;flex-direction:column;gap:8px">' +
        '<textarea id="ssPaste" placeholder="' + L('الصق قائمة مشترياتك هنا… نتعرف على الأصناف والكميات والملاحظات تلقائياً','Paste your shopping list here… items, quantities and notes are detected automatically') + '" style="min-height:110px">' + esc(S.smart.pasteText || '') + '</textarea>' +
        '<button class="btn s" data-a="ssPasteSplit">' + ic('list', 18) + ' ' + L('تحليل القائمة','Analyze list') + '</button>' +
        '<div class="muted" style="font-size:11px;line-height:1.6">' + L('مثال: أرز - 2 كيس، خبز - 3 أكياس، جبن - نص كيلو','Example: Rice - 2 bags, Bread - 3 bags, Cheese - half kg') + '</div>' +
      '</div>';
    }

    // detail view
    var detailHtml = '';
    if (S.smart.detailId) {
      if (S.smart.detailLoading || !S.smart.detail) {
        detailHtml = '<div class="card"><span class="spn"></span> ' + L('جارٍ تحميل التفاصيل…','Loading details…') + '</div>';
      } else {
        var dd = S.smart.detail;
        var oo = dd.order || {};
        var its = dd.items || [];
        var qs = dd.quotes || [];
        var payTotal = (dd.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
        var estQ = dd.estimate_quote || qs.filter(function (x) { return x.kind === 'estimated'; })[0] || null;
        var finQ = dd.final_quote || qs.filter(function (x) { return x.kind === 'final'; })[0] || null;
        var stx = stLbl(oo.status);
        var diffHtml = '';
        if (estQ && finQ) {
          var dv = (Number(finQ.total) || 0) - (Number(estQ.total) || 0);
          diffHtml = '<div class="muted" style="font-size:12px">' + L('السعر التقديري','Estimated') + ': ' + esc(estQ.total) + ' · ' + L('الفرق عن التقديري','Difference from estimate') + ': <b style="color:' + (dv > 0 ? '#c0392b' : (dv < 0 ? '#159b72' : 'inherit')) + '">' + (dv > 0 ? '+' : '') + esc(dv) + '</b></div>';
        }
        var quoteHtml = '';
        if (estQ) quoteHtml += '<div class="card" style="padding:8px"><b>' + L('السعر التقديري','Estimated quote') + ': ' + esc(estQ.total) + '</b>' +
          (estQ.status === 'pending' && oo.status === 'ESTIMATED_QUOTE_PENDING' ? '<div class="row" style="gap:8px;margin-top:6px"><button class="btn p" data-a="ssApproveQuote:' + esc(oo.id) + ':' + esc(estQ.id) + '">' + L('موافقة وبدء التجهيز','Approve & start preparing') + '</button><button class="btn d" data-a="ssRejectQuote:' + esc(oo.id) + ':' + esc(estQ.id) + '">' + L('رفض','Reject') + '</button></div>' : '<div class="muted">' + L('الحالة','Status') + ': ' + esc(estQ.status) + '</div>') + '</div>';
        if (finQ) {
          quoteHtml += '<div class="card" style="padding:8px"><b>' + L('عرض السعر النهائي','Final quote') + ' v' + esc(finQ.version || 1) + ' · ' + L('الإجمالي','Total') + ': ' + esc(finQ.total) + '</b>' +
            '<div class="muted" style="font-size:12px">' + L('المجموع الفرعي','Subtotal') + ': ' + esc(finQ.subtotal) + ' · ' + L('توصيل','Delivery') + ': ' + esc(finQ.delivery_fee) + ' · ' + L('خدمة','Service') + ': ' + esc(finQ.service_fee) + (Number(finQ.discount) ? ' · ' + L('خصم','Discount') + ': ' + esc(finQ.discount) : '') + '</div>' + diffHtml +
            (finQ.status === 'pending' && oo.status === 'FINAL_QUOTE_PENDING' ? '<div class="row" style="gap:8px;margin-top:6px"><button class="btn p" data-a="ssApproveQuote:' + esc(oo.id) + ':' + esc(finQ.id) + '">' + L('اعتماد السعر النهائي','Approve final quote') + '</button><button class="btn d" data-a="ssRejectQuote:' + esc(oo.id) + ':' + esc(finQ.id) + '">' + L('رفض','Reject') + '</button></div>' : '<div class="muted">' + L('الحالة','Status') + ': ' + esc(finQ.status) + '</div>') + '</div>';
        }
        var payHtml = '';
        if (oo.status === 'FINAL_QUOTE_APPROVED' || oo.status === 'PAYMENT_FAILED') {
          var totalDue = finQ ? finQ.total : oo.total;
          payHtml = '<div class="card" style="padding:8px"><b>' + L('اختر طريقة الدفع','Choose payment method') + ' (' + esc(totalDue) + ')</b><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' +
            '<button class="btn sm p" data-a="ssPay:' + esc(oo.id) + '|cash">' + L('نقداً عند التسليم','Cash on delivery') + '</button>' +
            '<button class="btn sm" data-a="ssPay:' + esc(oo.id) + '|wal">' + L('المحفظة','Wallet') + '</button>' +
            '<button class="btn sm" data-a="ssPay:' + esc(oo.id) + '|bank">' + L('تحويل مصرفي','Bank transfer') + '</button></div></div>';
        }
        if (oo.status === 'PAYMENT_PENDING') payHtml = '<div class="muted" style="font-size:12px">' + L('بانتظار تأكيد الإدارة للدفع المصرفي.','Waiting for admin to confirm the bank payment.') + '</div>';
        var trackHtml = '';
        if (['RIDER_ASSIGNED', 'RIDER_ARRIVED_AT_STORE', 'PICKED_UP', 'ON_THE_WAY', 'ARRIVED_AT_CUSTOMER'].indexOf(oo.status) >= 0) {
          trackHtml = '<div><b style="font-size:13px">' + L('تتبع المندوب مباشرة','Live courier tracking') + '</b>' +
            (oo.assigned_driver_name ? '<div class="muted" style="font-size:12px">' + ic('bike', 13) + ' ' + esc(oo.assigned_driver_name) + '</div>' : '') +
            '<div data-hl-track="smart" data-order="' + esc(oo.id) + '" style="height:230px;border-radius:14px;overflow:hidden;background:var(--tint);position:relative"></div>' +
            '<div data-hl-info="smart" data-order="' + esc(oo.id) + '" style="margin-top:4px"></div></div>';
        }
        var chatHtml = '';
        if (oo.flow === 'pharmacy') {
          var ms = dd.messages || [];
          chatHtml = '<div class="card" style="padding:8px;display:flex;flex-direction:column;gap:6px"><b style="font-size:13px">' + L('الدردشة مع الصيدلية','Chat with the pharmacy') + '</b>' +
            (ms.length ? ms.map(function (m) { return '<div style="font-size:12px;padding:6px 8px;border-radius:10px;border:1px solid var(--line);background:' + (m.sender_type === 'customer' ? 'var(--tint)' : 'var(--surface)') + '"><b>' + esc(m.sender_type === 'customer' ? L('أنت','You') : L('الصيدلية','Pharmacy')) + ':</b> ' + esc(m.body) + '</div>'; }).join('') : '<div class="muted" style="font-size:12px">' + L('لا رسائل بعد.','No messages yet.') + '</div>') +
            '<div class="in"><input id="ssChatInput" placeholder="' + esc(L('اكتب رسالتك للصيدلية…','Write a message to the pharmacy…')) + '"></div>' +
            '<button class="btn sm p" data-a="ssMsg:' + esc(oo.id) + '">' + L('إرسال','Send') + '</button></div>';
        }
        var pickupHtml = '';
        if (oo.status === 'READY_FOR_PICKUP' && dd.pickup) {
          pickupHtml = '<div class="card" style="padding:8px;background:var(--tint);box-shadow:none"><b>' + L('رمز الاستلام','Pickup code') + ': <bdi dir="ltr" style="font-size:18px;letter-spacing:2px">' + esc(dd.pickup.code) + '</bdi></b>' +
            (oo.handover_mode !== 'delivery' ? '<div style="margin-top:6px"><button class="btn sm p" data-a="ssConfirmPickup:' + esc(oo.id) + '">' + L('تأكيد الاستلام من المتجر','Confirm store pickup') + '</button></div>' : '') + '</div>';
        }
        detailHtml = '<div class="card" style="display:flex;flex-direction:column;gap:8px">' +
          '<div class="row" style="justify-content:space-between"><b>' + L('تفاصيل الطلب','Order details') + ' #' + esc(oo.id) + '</b><button class="chip" data-a="ssDetailClose">' + L('إغلاق','Close') + '</button></div>' +
          '<div><span class="bd ' + stx.cls + '">' + esc(stx.text) + '</span>' + (oo.flow === 'pharmacy' ? ' <span class="muted" style="font-size:11px">' + L('صيدلية','Pharmacy') + '</span>' : '') + '</div>' +
          ssTimelineHtml(oo) +
          (oo.flow === 'pharmacy' ? '<div class="muted" style="font-size:12px">' + L('وصفة/فاتورة مرفقة','Prescription/invoice attached') + '</div>' : '<div style="font-size:14px;white-space:pre-wrap">' + esc(oo.list_text || '') + '</div>') +
          (oo.list_image_url ? '<img src="' + esc(oo.list_image_url) + '" alt="" style="max-width:100%;max-height:180px;border-radius:10px;object-fit:contain;background:#fff">' : '') +
          (its.length ? '<div><b>' + L('الأصناف','Items') + '</b>' + its.map(function (it) {
            return '<div class="card" style="padding:6px;margin-top:4px"><div>' + esc(it.name) + ' × ' + (it.actual_qty != null ? it.actual_qty : it.qty) + ' ' + esc(it.unit || '') + '</div>' +
              (it.notes ? '<div class="muted" style="font-size:11px">' + esc(it.notes) + '</div>' : '') +
              (it.actual_price != null ? '<div class="muted">' + L('سعر','Price') + ': ' + esc(it.actual_price) + ' · ' + L('الإجمالي','Total') + ': ' + esc(it.line_total) + '</div>' : '') +
              (it.estimated_unit_price != null ? '<div class="muted" style="font-size:11px;color:var(--acc)">' + L('سعر تقديري','Estimated price') + ': ' + esc(it.estimated_unit_price) + ' · ' + L('الإجمالي التقديري','Estimated total') + ': ' + esc(it.estimated_line_total) + (it.price_status && it.price_status !== 'estimated' ? ' (' + esc(it.price_status) + ')' : '') + '</div>' : (it.price_status === 'unavailable' ? '<div class="muted" style="font-size:11px;color:#c0392b">' + L('السعر التقديري غير متاح','Estimated price unavailable') + '</div>' : (it.price_status === 'needs_clarification' ? '<div class="muted" style="font-size:11px;color:#c0392b">' + L('يحتاج توضيح','Needs clarification') + '</div>' : ''))) +
              (it.resolution_status === 'needs_clarification' ? '<div class="muted" style="font-size:11px;color:#c0392b;margin-top:4px">' + esc(it.clarification_question || '') + '</div><div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><button class="chip" data-a="ssClarify:' + esc(oo.id) + ':' + esc(it.id) + '">' + L('إجابة','Answer') + '</button></div>' : '') +
              (it.status === 'not_found' ? '<div class="muted" style="color:#c0392b">' + L('غير متوفر','Not available') + '</div>' : '') +
              (it.substitute_name ? '<div class="muted">' + L('بديل','Substitute') + ': ' + esc(it.substitute_name) + (it.substitute_price != null ? ' (' + esc(it.substitute_price) + ')' : '') + '</div>' : '') +
              '</div>';
          }).join('') + '</div>' : '') +
          (oo.estimated_subtotal ? '<div class="muted" style="font-size:12px;margin:4px 0">' + L('الإجمالي التقديري','Estimated subtotal') + ': ' + esc(oo.estimated_subtotal) + ' — ' + L('الأسعار تقديرية وليست فاتورة نهائية','Prices are estimates, not a final invoice') + '</div>' : '') +
          quoteHtml + payHtml + pickupHtml + trackHtml + chatHtml +
          (payTotal ? '<div class="muted">' + L('المدفوع','Paid') + ': ' + esc(payTotal) + '</div>' : '') +
        '</div>';
      }
    }
    var d2 = S.smart.d;
    var storeName = (d2.store || '').trim();
    var selStore = (S.smart.stores || []).filter(function (x) { return x.id === d2.storeId; })[0];
    if (!storeName && selStore) storeName = (S.lang === 'ar' ? (selStore.name_ar || selStore.name_en) : (selStore.name_en || selStore.name_ar)) || '';
    var storeMeta = selStore
      ? (CITIES[selStore.city] ? CITIES[selStore.city][S.lang === 'ar' ? 0 : 1] : (selStore.city || ''))
      : L('اختر المتجر الذي تريد التسوق منه','Choose the store you want to shop from');
    var comp = 0;
    if ((d2.items || []).length) comp++;
    if (storeName) comp++;
    if ((d2.addr || '').trim()) comp++;
    if (d2.handover) comp++;
    if (d2.replacement) comp++;
    if ((d2.note || '').trim() || (d2.budget || '')) comp++;
    var compPct = Math.round(comp / 6 * 100);
    var storesHtml = '';
    if (S.smart.storeModal) {
      var stList = S.smart.stores || [];
      var storeRows = stList.slice(0, 40).map(function (s) {
        var nmS = S.lang === 'ar' ? (s.name_ar || s.name_en) : (s.name_en || s.name_ar);
        var cityNm = CITIES[s.city] ? CITIES[s.city][S.lang === 'ar' ? 0 : 1] : (s.city || '');
        return '<button class="card row" style="width:100%;text-align:start" data-a="ssStorePick:' + esc(s.id) + '" data-store-row="1" data-store-name="' + esc((nmS || '') + ' ' + (cityNm || '')) + '">' +
          '<span class="ib s" style="width:40px;height:40px;border-radius:12px">' + ic('store', 18) + '</span>' +
          '<span class="sp" style="min-width:0"><b>' + esc(nmS || '') + '</b>' +
          '<span class="muted" style="display:block;font-size:12px">' + esc(cityNm) + (s.is_open ? '' : ' · ' + L('مغلق','Closed')) + '</span></span></button>';
      }).join('');
      storesHtml = '<div style="position:fixed;inset:0;background:#15152888;z-index:80;display:flex;align-items:center;justify-content:center;padding:16px" data-a="ssStoreClose">' +
        '<div class="card" style="max-width:420px;width:100%;max-height:82vh;overflow:auto;display:flex;flex-direction:column;gap:8px" onclick="event.stopPropagation()">' +
          '<div class="row" style="justify-content:space-between;align-items:center"><b>' + L('اختر متجراً','Choose a store') + '</b><button class="chip" data-a="ssStoreClose">' + L('إغلاق','Close') + '</button></div>' +
          '<div class="in"><input id="ssStore" data-ss="store" value="' + esc(d2.store || '') + '" placeholder="' + L('بحث سريع عن متجر…','Quick search for a store…') + '"></div>' +
          '<div style="max-height:300px;overflow:auto;display:flex;flex-direction:column;gap:6px" id="ssStoreList">' + (storeRows || '<div class="muted">' + L('جارٍ تحميل المتاجر…','Loading stores…') + '</div>') + '</div>' +
          '<button class="btn s" data-a="ssStoreClose">' + L('استخدام الاسم المكتوب','Use typed name') + '</button>' +
        '</div></div>';
    }
    var replOpts = [
      ['ask', L('أطلب موافقتي أولاً','Ask me first'), L('لا يتم استبدال أي صنف دون الرجوع إليك','No item is substituted without asking you')],
      ['similar', L('بديل مماثل بنفس السعر أو أقل','Similar item at same or lower price'), L('يسمح بالبدائل المناسبة ضمن هذا الشرط','Allows suitable substitutes under this rule')],
      ['remove', L('لا أريد بدائل','No substitutes'), L('احذف الصنف غير المتوفر من العرض','Remove unavailable items from the quote')]
    ];
    var replHtml = '<div class="card" style="display:flex;flex-direction:column;padding:4px 14px">' + replOpts.map(function (o, i) {
      var on = (d2.replacement || 'ask') === o[0];
      return '<button class="row" style="width:100%;text-align:start;background:none;border:0;padding:11px 0;gap:10px;' + (i ? 'border-top:1px solid var(--line);' : '') + '" data-a="ssReplacement:' + o[0] + '">' +
        '<span style="width:18px;height:18px;border-radius:50%;border:2px solid ' + (on ? 'var(--acc)' : '#cfcfdc') + ';display:grid;place-items:center;flex:none">' + (on ? '<span style="width:9px;height:9px;border-radius:50%;background:var(--acc);display:block"></span>' : '') + '</span>' +
        '<span class="sp"><b style="font-size:13px">' + o[1] + '</b><span class="muted" style="display:block;font-size:11px;margin-top:3px">' + o[2] + '</span></span></button>';
    }).join('') + '</div>';
    var handoverHtml = '<div class="card" style="display:flex;flex-direction:column;padding:4px 14px">' +
      [['delivery', '🚴 ' + L('توصيل إلى عنواني','Deliver to my address'), L('استلام الطلب عبر مندوب هيتلك','Receive the order via a HEETLAK courier')],
       ['pickup', '🏬 ' + L('استلام ذاتي من المتجر','Pick up from the store'), L('تستلم مشترياتك بعد تجهيزها','Collect your items after they are ready')]].map(function (o, i) {
        var on = (d2.handover || 'pickup') === o[0];
        return '<button class="row" style="width:100%;text-align:start;background:none;border:0;padding:11px 0;gap:10px;' + (i ? 'border-top:1px solid var(--line);' : '') + '" data-a="ssHandover:' + o[0] + '">' +
          '<span style="width:18px;height:18px;border-radius:50%;border:2px solid ' + (on ? 'var(--acc)' : '#cfcfdc') + ';display:grid;place-items:center;flex:none">' + (on ? '<span style="width:9px;height:9px;border-radius:50%;background:var(--acc);display:block"></span>' : '') + '</span>' +
          '<span class="sp"><b style="font-size:13px">' + o[1] + '</b><span class="muted" style="display:block;font-size:11px;margin-top:3px">' + o[2] + '</span></span></button>';
      }).join('') + '</div>';
    var schedVal = d2.schedule || 'asap';
    var setupHtml =
      '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
        '<div class="row" style="justify-content:space-between;align-items:center">' +
          '<b style="font-size:14px">' + L('نوع الطلب','Request type') + '</b>' +
          '<span id="ssDraftStatus" class="muted" style="font-size:12px">' + (S.smart.draftStatus === 'saving' ? L('جارٍ الحفظ…','Saving…') : L('تم الحفظ','Saved')) + '</span>' +
        '</div>' +
        chips +
        '<b style="font-size:14px">' + L('طريقة الاستلام','Handover method') + '</b>' +
        handoverHtml +
        '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:14px">' + L('المتجر المختار','Selected store') + '</b><button class="chip" data-a="ssStoreOpen">' + L('تغيير المتجر','Change store') + '</button></div>' +
        '<div class="card row" style="gap:10px;box-shadow:none;background:var(--tint)"><span class="ib s" style="width:42px;height:42px">' + ic('store', 20) + '</span><span class="sp" style="min-width:0"><b style="font-size:13px">' + esc(storeName || L('اختر المتجر','Choose a store')) + '</b><span class="muted" style="display:block;font-size:11px;margin-top:3px">' + esc(storeMeta) + '</span></span></div>' +
        '<b style="font-size:14px">' + ((d2.handover === 'delivery') ? L('عنوان التوصيل','Delivery address') : L('العنوان / للتواصل','Address / contact')) + '</b>' + addrs +
        '<div class="in"><input id="ssAddr" data-ss="addr" value="' + esc(d2.addr || '') + '" placeholder="' + L('الحي، الشارع، معلم قريب', 'Area, street, landmark') + '" aria-label="' + L('عنوان التوصيل', 'Delivery address') + '"></div>' +
        '<div class="card" style="box-shadow:none;background:var(--tint);font-size:12px;line-height:1.7">' + L('اكتب قائمة مشترياتك، ودع المتجر يجهّزها لك. راجع الأصناف والسعر قبل تأكيد الطلب.','Write your shopping list, and let the store prepare it. Review the items and price before you confirm.') + '</div>' +
        '<div class="row" style="gap:8px;margin-top:6px"><button class="btn p sp" data-a="ssNext">' + L('التالي: قائمة المشتريات','Next: shopping list') + ' ' + ic('chev', 16) + '</button></div>' +
      '</div>';
    var listHtml2 =
      '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
        '<b style="font-size:14px">' + L('قائمة مشترياتك','Your shopping list') + '</b>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' +
          '<button class="btn s" style="width:auto;min-height:40px" data-a="ssAddItem">+ ' + L('إضافة صنف','Add item') + '</button>' +
          '<button class="btn g" style="width:auto;min-height:40px" data-a="ssTogglePaste">' + L('لصق قائمة','Paste list') + '</button>' +
          '<button class="btn g" style="width:auto;min-height:40px" data-a="mic">' + ic('user', 16) + ' ' + L('إدخال صوتي','Voice input') + '</button>' +
          '<button class="btn g" style="width:auto;min-height:40px" data-a="ssTipImages">' + L('صور الأصناف','Item images') + '</button>' +
        '</div>' +
        pasteArea +
        (itemsHtml || '<div class="card emptyc"><span class="ib s">' + ic('list', 24) + '</span><b>' + L('لا توجد أصناف بعد','No items yet') + '</b><span class="muted">' + L('أضف صنفاً أو الصق قائمة.','Add an item or paste a list.') + '</span></div>') +
        '<b style="font-size:14px;margin-top:4px">' + L('تفضيلات الاستبدال','Substitution preferences') + '</b>' +
        replHtml +
        '<div class="row" style="gap:10px;align-items:flex-end">' +
          '<div style="flex:1;min-width:0"><div class="muted" style="font-size:11px;margin-bottom:5px">' + L('الميزانية التقديرية (د.ل)','Estimated budget (LYD)') + '</div><div class="in"><input id="ssBudget" data-ss="budget" type="number" step="1" value="' + esc(d2.budget || '') + '" placeholder="' + L('اختياري','Optional') + '"></div></div>' +
          '<div style="flex:1;min-width:0"><div class="muted" style="font-size:11px;margin-bottom:5px">' + L('وقت التجهيز','Preparation time') + '</div><select class="f2" id="ssSchedule" data-ss="schedule">' +
            '<option value="asap"' + (schedVal === 'asap' ? ' selected' : '') + '>' + L('في أقرب وقت','As soon as possible') + '</option>' +
            '<option value="1h"' + (schedVal === '1h' ? ' selected' : '') + '>' + L('خلال ساعة','Within an hour') + '</option>' +
            '<option value="later"' + (schedVal === 'later' ? ' selected' : '') + '>' + L('موعد لاحق','Later') + '</option>' +
          '</select></div>' +
        '</div>' +
        '<b style="font-size:14px">' + L('ملاحظات عامة','General notes') + '</b>' +
        '<div class="in"><input id="ssNote" data-ss="note" value="' + esc(d2.note || '') + '" placeholder="' + L('أي تعليمات إضافية للمتجر...','Any extra instructions for the store...') + '"></div>' +
        '<div class="card" style="background:var(--tint);box-shadow:none;font-size:12px;line-height:1.8">' + L('لن يتم احتساب أي أسعار الآن. سيجهّز المتجر قائمتك، ثم يرسل لك عرض السعر الفعلي لمراجعته والموافقة عليه.','No prices are added now. The store prepares your list, then sends the actual quote for you to review and approve.') + '</div>' +
        '<div class="card sum"><div><span>' + L('عدد الأصناف','Items') + '</span><span>' + (d2.items || []).length + '</span></div>' +
          (d2.budget ? '<div><span>' + L('الميزانية التقديرية','Estimated budget') + '</span><span>' + esc(d2.budget) + '</span></div>' : '') +
          '<div class="muted" style="font-size:12px">' + L('لا تُعرض أسعار قبل إدخال التاجر للأسعار الفعلية.','No prices are shown until the merchant enters actual prices.') + '</div></div>' +
        '<div class="row" style="gap:8px"><button class="btn g" style="width:auto;min-height:42px" data-a="ssPrev">' + ic('chev', 16) + ' ' + L('رجوع','Back') + '</button><button class="btn p sp" data-a="ssSubmit" ' + (S.smart.busy ? 'disabled' : '') + '>' + (S.smart.busy ? '<span class="spn"></span>' : ic('list', 20)) + ' ' + L('إرسال قائمة المشتريات','Send shopping list') + '</button></div>' +
        '<div class="muted" style="font-size:12px">' + ic('shield', 13) + ' ' + L('لا يظهر الطلب لأكثر من مندوب واحد في نفس الوقت.','The request is shown to one driver at a time.') + '</div>' +
      '</div>';

    // auto-select latest active order for the review screen
    if (S.smart.step === 3 && !S.smart.viewOrderId && rows && rows.length) {
      var _act = null;
      for (var _ri = 0; _ri < rows.length; _ri++) { if (['COMPLETED','CANCELLED','REFUNDED','DELIVERED'].indexOf(rows[_ri].status) < 0) { _act = rows[_ri]; break; } }
      if (!_act) _act = rows[0];
      if (_act) { S.smart.viewOrderId = _act.id; S.smart.detailId = _act.id; }
    }
    if (S.smart.step === 3 && S.smart.viewOrderId && !S.smart.detailId) S.smart.detailId = S.smart.viewOrderId;
    if (S.smart.detailId && (!S.smart.detail || (S.smart.detail.order && S.smart.detail.order.id !== S.smart.detailId))) loadSmartDetail(S.smart.detailId, true);

    var reviewHtml = '';
    if (S.smart.step === 3) {
      var ordersListHtml = (typeof listHtml !== 'undefined') ? listHtml : '';
      if (S.smart.detailId && S.smart.detail && S.smart.detail.order) {
        reviewHtml = detailHtml + '<div style="margin-top:10px"><b style="font-size:13px">' + L('طلباتك','Your requests') + '</b></div>' + ordersListHtml + '<div class="row" style="gap:8px;margin-top:8px"><button class="btn g" style="width:auto;min-height:42px" data-a="ssNewOrder">' + L('طلب جديد','New order') + '</button><button class="btn g" style="width:auto;min-height:42px" data-a="ssGoStep:1">' + L('الرئيسية','Home') + '</button></div>';
      } else if (rows && rows.length) {
        reviewHtml = '<div style="margin-bottom:8px"><b style="font-size:13px">' + L('طلباتك','Your requests') + '</b></div>' + ordersListHtml + '<div class="row" style="gap:8px;margin-top:8px"><button class="btn g" style="width:auto;min-height:42px" data-a="ssNewOrder">' + L('طلب جديد','New order') + '</button><button class="btn g" style="width:auto;min-height:42px" data-a="ssGoStep:1">' + L('الرئيسية','Home') + '</button></div>';
      } else {
        reviewHtml = '<div class="card"><span class="spn"></span> ' + L('جارٍ تحميل التفاصيل…','Loading details…') + '</div>' + '<div class="row" style="gap:8px;margin-top:8px"><button class="btn g" style="width:auto;min-height:42px" data-a="ssNewOrder">' + L('طلب جديد','New order') + '</button><button class="btn g" style="width:auto;min-height:42px" data-a="ssGoStep:1">' + L('الرئيسية','Home') + '</button></div>';
      }
    }

    var step = S.smart.step || 1;
    var stepBar = '<div class="card" style="padding:8px;margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:6px;font-size:11px;margin-bottom:6px"><span style="font-weight:' + (step>=1?'700':'400') + ';color:' + (step>=1?'var(--acc)':'var(--muted)') + '">' + L('1. إعداد التسوق','1. Setup') + '</span><span style="font-weight:' + (step>=2?'700':'400') + ';color:' + (step>=2?'var(--acc)':'var(--muted)') + '">' + L('2. قائمة المشتريات','2. Shopping list') + '</span><span style="font-weight:' + (step>=3?'700':'400') + ';color:' + (step>=3?'var(--acc)':'var(--muted)') + '">' + L('3. المراجعة والموافقة','3. Review & approval') + '</span></div><div style="height:6px;border-radius:999px;background:var(--line);overflow:hidden"><div style="height:100%;width:' + (step===1?33:(step===2?66:100)) + '%;background:var(--acc);transition:width .25s"></div></div></div>';
    var screenContent = step === 1 ? setupHtml : (step === 2 ? listHtml2 : reviewHtml);
    return head(L('المتسوق الذكي', 'Smart shopper'), 'home') +
      stepBar +
      storesHtml +
      bannerSafe(S.smart.msg, S.smart.msgType) + bannerSafe(S.smart.err, 'err') +
      screenContent;
  };

  X.smartLogin = function () { S.after = 'sl'; S.s = { n: 'login' }; save(); render(); };
  X.ssCat = function (v) { if (!CATS[v]) return; S.smart.d.cat = v; S.smart.err = ''; render(); };
  X.ssStoreOpen = function () { S.smart.storeModal = true; loadSmartStores(); render(); };
  X.ssStoreClose = function () { S.smart.storeModal = false; render(); };
  X.ssNext = function () { if ((S.smart.step || 1) < 3) { S.smart.step = (S.smart.step || 1) + 1; render(); } };
  X.ssPrev = function () { if ((S.smart.step || 1) > 1) { S.smart.step = (S.smart.step || 1) - 1; render(); } };
  X.ssGoStep = function (v) { var n = parseInt(v, 10); if (isNaN(n)) return; S.smart.step = Math.max(1, Math.min(3, n)); render(); };
  X.ssNewOrder = function () {
    S.smart.d = { cat: S.smart.d.cat || 'grocery', store: '', storeId: '', addr: S.smart.d.addr || '', addressId: S.smart.d.addressId || '', note: '', area: S.smart.d.area || '', budget: '', handover: 'pickup', replacement: 'ask', schedule: 'asap', items: [] };
    S.smart.draftLoaded = false;
    try { localStorage.removeItem(draftKeySS()); } catch (e) {}
    S.smart.step = 1;
    S.smart.viewOrderId = null;
    S.smart.detailId = null;
    S.smart.detail = null;
    S.smart.msg = ''; S.smart.err = '';
    render();
  };
  X.ssStorePick = function (v) {
    var s = (S.smart.stores || []).filter(function (x) { return x.id === v; })[0];
    if (!s) return;
    S.smart.d.storeId = s.id;
    S.smart.d.store = (S.lang === 'ar' ? (s.name_ar || s.name_en) : (s.name_en || s.name_ar)) || '';
    S.smart.storeModal = false; saveDraftSS(); render();
  };
  X.ssReplacement = function (v) { if (['ask','similar','remove'].indexOf(v) < 0) return; S.smart.d.replacement = v; saveDraftSS(); render(); };
  X.ssQtyDelta = function (v) {
    var parts = String(v).split(':'); var dir = parseInt(parts.pop(), 10) || 0;
    var id = parts.join(':');
    var it = (S.smart.d.items || []).filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    it.qty = Math.max(0.1, Math.round(((parseFloat(it.qty) || 1) + dir) * 10) / 10);
    saveDraftSS(); render();
  };
  X.ssTipImages = function () { S.smart.msg = L('أضف صنفاً ثم اختر ⋮ لإرفاق صورة.','Add an item, then choose ⋮ to attach an image.'); S.smart.msgType = 'ok'; render(); };
  X.ssAddrPick = function (v) {
    var a = (S.smart.addrs || []).filter(function (x) { return x.id === v; })[0];
    if (!a) return;
    S.smart.d.addr = [a.area, a.street, a.details].filter(Boolean).join(', ');
    S.smart.d.addressId = a.id;
    if (a.city && CITIES[a.city]) S.city = a.city;
    S.smart.err = '';
    render();
  };
  X.ssOpen = function (v) { S.smart.detailId = v; S.smart.viewOrderId = v; S.smart.step = 3; S.smart.detail = null; loadSmartDetail(v, true); render(); };
  X.ssDetailClose = function () { S.smart.detailId = null; S.smart.detail = null; render(); };
  X.ssClarify = async function (v) {
    var parts = String(v).split(':'); var oid = parts[0], iid = parts[1];
    if (S.smart.busy) return;
    var ans = prompt(L('أدخل الإجابة','Enter your answer'));
    if (ans === null) return;
    S.smart.busy = true; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(oid) + '/items/' + encodeURIComponent(iid) + '/clarify', { method: 'POST', body: JSON.stringify({ answer: ans }) });
      S.smart.msg = L('تم تحديث التقدير.','Estimate updated.'); S.smart.msgType = 'ok';
      await loadSmartDetail(oid, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssApproveQuote = async function (v) {
    var parts = String(v).split(':'); var oid = parts[0], qid = parts[1];
    if (S.smart.busy) return;
    S.smart.busy = true; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(oid) + '/approve-quote', { method: 'POST', body: JSON.stringify({ quote_id: qid }) });
      S.smart.msg = L('تم اعتماد عرض السعر.','Quote approved.'); S.smart.msgType = 'ok';
      await loadSmartDetail(oid, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssRejectQuote = async function (v) {
    var parts = String(v).split(':'); var oid = parts[0], qid = parts[1];
    if (S.smart.busy) return;
    S.smart.busy = true; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(oid) + '/reject-quote', { method: 'POST', body: JSON.stringify({ quote_id: qid }) });
      S.smart.msg = L('تم رفض عرض السعر.','Quote rejected.'); S.smart.msgType = 'ok';
      await loadSmartDetail(oid, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssPay = async function (v) {
    if (S.smart.busy) return;
    var parts = String(v).split('|'); var oid = parts[0], method = parts[1] || 'cash';
    S.smart.busy = true; S.smart.err = ''; S.smart.msg = ''; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(oid) + '/payment', { method: 'POST', body: JSON.stringify({ method: method }) });
      S.smart.msg = method === 'bank' ? L('تم تسجيل الدفعة. بانتظار تأكيد الإدارة.', 'Payment recorded. Waiting for admin confirmation.') : L('تم الدفع.', 'Payment confirmed.');
      S.smart.msgType = 'ok';
      await loadSmartDetail(oid, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssConfirmPickup = async function (v) {
    if (S.smart.busy) return;
    S.smart.busy = true; render();
    try {
      var code = (S.smart.detail && S.smart.detail.pickup && S.smart.detail.pickup.code) || '';
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(v) + '/confirm-pickup', { method: 'POST', body: JSON.stringify({ code: code }) });
      S.smart.msg = L('تم تأكيد الاستلام.','Pickup confirmed.'); S.smart.msgType = 'ok';
      await loadSmartDetail(v, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssMsg = async function (id) {
    if (S.smart.busy) return;
    var el = document.getElementById('ssChatInput'); var body = el ? el.value : '';
    if (!body.trim()) return;
    S.smart.busy = true; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(id) + '/message', { method: 'POST', body: JSON.stringify({ body: body.trim() }) });
      if (el) el.value = '';
      await loadSmartDetail(id, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssCancelNo = function () { S.smart.cancelAsk = null; };
  X.ssCancel = async function (v) {
    if (S.smart.cancelAsk !== v) { S.smart.cancelAsk = v; return; }
    if (S.smart.busy) return;
    S.smart.busy = true; S.smart.msg = ''; S.smart.err = ''; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(v) + '/cancel', { method: 'POST', body: '{}' });
      S.smart.cancelAsk = null;
      S.smart.msg = L('تم إلغاء طلب التسوق الذكي.', 'Smart shopping request cancelled.');
      S.smart.msgType = 'ok';
      S.smart.busy = false;
      await loadMySmart(true);
    } catch (e) {
      S.smart.busy = false; S.smart.err = errSmart(e); render();
    }
  };
  X.ssAddItem = function () { S.smart.d.items.push(newItemSS()); scheduleDraftSS(); render(); setTimeout(function(){ var el = document.querySelector('.ss-item:last-child input[data-field="name"]'); if (el) el.focus(); }, 50); };
  X.ssDelItem = function (v) { if (!confirm(L('حذف هذا الصنف؟','Delete this item?'))) return; S.smart.d.items = (S.smart.d.items || []).filter(function (x) { return x.id !== v; }); S.smart.openMenu = null; saveDraftSS(); render(); };
  X.ssMenu = function (v) { S.smart.openMenu = (S.smart.openMenu === v) ? null : v; render(); };
  X.ssMenuClose = function () { S.smart.openMenu = null; render(); };
  X.ssMove = function (v) {
    var parts = String(v).split(':');
    var dir = parts.pop();
    var id = parts.join(':');
    var items = S.smart.d.items || [];
    var idx = items.findIndex ? items.findIndex(function (x) { return x.id === id; }) : -1;
    if (idx < 0) return;
    var nidx = idx + (dir === '-1' || dir === '-1' ? -1 : 1);
    if (nidx < 0 || nidx >= items.length) return;
    var tmp = items[idx]; items[idx] = items[nidx]; items[nidx] = tmp;
    saveDraftSS(); render();
  };
  X.ssImgPick = function (v) { var inp = document.getElementById('ssi_' + v); if (inp) inp.click(); };
  X.ssImgRemove = function (v) { var it = (S.smart.d.items || []).filter(function (x) { return x.id === v; })[0]; if (it) it.image = ''; saveDraftSS(); render(); };
  X.ssHandover = function (v) { S.smart.d.handover = v; render(); };
  X.ssTogglePaste = function () { S.smart.pasteOpen = !S.smart.pasteOpen; render(); };
  function smartPreviewSS(text) {
    var res = (typeof window.HeetlakSmartParse === 'function') ? window.HeetlakSmartParse(text) : null;
    if (!res || !res.items || !res.items.length) {
      S.smart.err = L('لم نتعرف على أي صنف. اكتب كل صنف في سطر مثل: أرز - 2 كيس','No items found. Write one item per line, like: Rice - 2 bags');
      S.smart.msg = '';
      S.smart.pasteText = text;
      render();
      return;
    }
    S.smart.err = '';
    S.smart.pasteText = text;
    S.smart.pastePreview = res;
    render();
  }
  X.ssPasteSplit = function () {
    var el = document.getElementById('ssPaste');
    var text = el ? el.value : (S.smart.pasteText || '');
    smartPreviewSS(text);
  };
  X.ssPasteApply = function () {
    var pv = S.smart.pastePreview;
    if (!pv || !pv.items || !pv.items.length) return;
    pv.items.forEach(function (x) {
      var it = newItemSS();
      it.name = x.name; it.qty = x.qty; it.unit = x.unit; it.notes = x.notes || '';
      S.smart.d.items.push(it);
    });
    if (pv.note) {
      var ex = (S.smart.d.note || '').trim();
      S.smart.d.note = ex ? (ex + ' · ' + pv.note) : pv.note;
    }
    S.smart.msg = L('تمت إضافة ' + pv.items.length + ' صنف إلى القائمة.','Added ' + pv.items.length + ' items to your list.');
    S.smart.msgType = 'ok';
    S.smart.pasteOpen = false; S.smart.pastePreview = null; S.smart.pasteText = '';
    saveDraftSS(); render();
  };
  X.ssPasteBack = function () { S.smart.pastePreview = null; render(); };
  X.ssSubmit = async function () {
    if (S.smart.busy) return;
    var d = S.smart.d;
    var storeEl = document.getElementById('ssStore'); if (storeEl) d.store = storeEl.value;
    var addrEl = document.getElementById('ssAddr'); if (addrEl) d.addr = addrEl.value;
    var noteEl = document.getElementById('ssNote'); if (noteEl) d.note = noteEl.value;
    var budEl = document.getElementById('ssBudget'); if (budEl) d.budget = budEl.value;
    var items = d.items || [];
    if (!items.length) { S.smart.err = L('أضف صنفاً واحداً على الأقل','Add at least one item'); render(); return; }
    for (var i = 0; i < items.length; i++) { if (!(items[i].name || '').trim()) { S.smart.err = L('اسم الصنف مطلوب','Item name is required'); render(); return; } }
    if ((d.addr || '').trim().length < 3) { S.smart.err = errSmart({ code: 'address_required' }); render(); return; }
    S.smart.busy = true; S.smart.err = ''; S.smart.msg = ''; render();
    try {
      var text = items.map(function (it) { return (it.qty || 1) + ' ' + (it.unit || '') + ' ' + (it.name || '').trim() + (it.notes ? ' (' + it.notes + ')' : ''); }).join('، ');
      var rep = ['ask','similar','remove'].indexOf(d.replacement) >= 0 ? d.replacement : 'ask';
      var sched = d.schedule || 'asap';
      var schedAt = sched === '1h' ? Date.now() + 3600000 : (sched === 'later' ? Date.now() + 3 * 3600000 : null);
      var payloadItems = items.map(function (it, idx) { return { name: (it.name || '').trim(), qty: parseFloat(it.qty) || 1, unit: it.unit || '', notes: it.notes || '', image_url: it.image || '', replacement_policy: rep, sort_order: idx }; });
      var res = await authFetch('/api/account/smart-orders', {
        method: 'POST',
        body: JSON.stringify({
          list_text: text, category: d.cat, city: S.city,
          address_text: (d.addr || '').trim(), address_id: d.addressId || '', store_name: (d.store || '').trim(), store_id: d.storeId || '', note: (d.note || '').trim(),
          items: payloadItems, handover_mode: d.handover || 'pickup', replacement_policy: rep,
          scheduled_pickup_at: schedAt,
          budget: d.budget ? parseFloat(d.budget) : null
        })
      });
      S.smart.d = { cat: d.cat, store: '', storeId: '', addr: d.addr, addressId: d.addressId || '', note: '', area: d.area, budget: '', handover: 'pickup', replacement: 'ask', schedule: 'asap', items: [] };
      S.smart.draftLoaded = false;
      try { localStorage.removeItem(draftKeySS()); } catch (e) {}
      S.smart.msg = L('تم إرسال قائمة المشتريات.','Shopping list sent.');
      S.smart.msgType = 'ok';
      S.smart.busy = false;
      try { if (typeof playSound === 'function') playSound('order_accepted'); } catch (e) {}
      await loadMySmart(true);
      S.smart.step = 3;
      S.smart.viewOrderId = (res && res.order && res.order.id) || null;
      S.smart.detailId = S.smart.viewOrderId;
      if (S.smart.viewOrderId) loadSmartDetail(S.smart.viewOrderId, true);
      render();
    } catch (e) {
      S.smart.busy = false; S.smart.err = errSmart(e); render();
    }
  };
  X.mic = function () {
    try {
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { S.smart.err = L('الإدخال الصوتي غير مدعوم','Voice input not supported'); render(); return; }
      var rec = new SR();
      rec.lang = S.lang === 'ar' ? 'ar-LY' : 'en-US';
      rec.interimResults = false;
      rec.onresult = function (e) {
        var txt = '';
        for (var i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript + ' ';
        var res = (typeof window.HeetlakSmartParse === 'function') ? window.HeetlakSmartParse(txt) : null;
        if (res && res.items && res.items.length) {
          res.items.forEach(function (x) {
            var it = newItemSS();
            it.name = x.name; it.qty = x.qty; it.unit = x.unit; it.notes = x.notes || '';
            S.smart.d.items.push(it);
          });
          if (res.note) {
            var ex = (S.smart.d.note || '').trim();
            S.smart.d.note = ex ? (ex + ' · ' + res.note) : res.note;
          }
          saveDraftSS(); render();
        } else {
          var lines = txt.split(/[\n,،]+/).map(function (l) { return l.trim(); }).filter(Boolean);
          lines.forEach(function (l) { var it = newItemSS(); it.name = l; S.smart.d.items.push(it); });
          if (lines.length) { saveDraftSS(); render(); }
        }
      };
      rec.onerror = function () { S.smart.err = L('فشل الإدخال الصوتي','Voice input failed'); render(); };
      rec.start();
    } catch (e) { S.smart.err = L('فشل الإدخال الصوتي','Voice input failed'); render(); }
  };

  /* ===================== DRIVER ===================== */
  function drvFp(data) {
    return JSON.stringify([
      (data.offers || []).map(function (x) { return [x.id, x.expires_at]; }),
      (data.mine || []).map(function (x) { return [x.id, x.status, x.updated_at, x.assigned_driver_id]; })
    ]);
  }
  function loadDriverSmart(force) {
    if (!P_() || S.role !== 'k' || DB.me === 'u0') return Promise.resolve();
    if (S.smartDrv.loading) return Promise.resolve();
    if (S.smartDrv.loaded && !force) return Promise.resolve();
    S.smartDrv.loading = true;
    return authFetch('/api/driver/smart-orders', { method: 'GET' }).then(function (r) {
      var data = { offers: (r && r.offers) || [], mine: (r && r.mine) || [], busy: !!(r && r.busy), custody: (r && r.custody) || { available: 0, held: 0 }, claim_ttl: (r && r.claim_ttl_sec) || 60 };
      var fp = drvFp(data);
      var changed = fp !== S.smartDrv.fp;
      S.smartDrv.data = data; S.smartDrv.fp = fp;
      S.smartDrv.loaded = true; S.smartDrv.err = '';
      S.smartDrv.loading = false;
      if (S.s && S.s.n === 'rj' && S.role === 'k') {
        if (changed && !S.smartDrv.detail) { try { render(); } catch (e) {} }
        else if (!changed && !S.smartDrv.renderedOnce) { S.smartDrv.renderedOnce = true; try { render(); } catch (e) {} }
      }
    }).catch(function (e) {
      S.smartDrv.loading = false;
      S.smartDrv.loaded = true;
      S.smartDrv.err = errSmart(e);
      if (S.s && S.s.n === 'rj' && S.role === 'k') { try { render(); } catch (e2) {} }
    });
  }

  function driverDetailHtml(o) {
    var st = stLbl(o.status);
    return '<div class="card" style="display:flex;flex-direction:column;gap:10px;border:2px solid var(--pri)">' +
      '<div class="row"><button class="back ib s" data-a="ssBack" aria-label="' + L('رجوع', 'Back') + '">' + ic('chev') + '</button><span class="ib t-ret" style="width:36px;height:36px;border-radius:12px">' + ic(catIc(o.category), 18) + '</span><span class="sp" style="min-width:0"><b style="font-size:15px">' + esc(catLbl(o.category)) + ' · <bdi dir="ltr">#' + esc(o.id) + '</bdi></b><span class="muted" style="display:block;font-size:12px">' + ago(o.created_at) + '</span></span><span class="bd ' + st.cls + '">' + esc(st.text) + '</span></div>' +
      '<div><b style="font-size:13px">' + L('قائمة الطلبات', 'Shopping list') + '</b><div style="font-size:15px;white-space:pre-wrap;word-break:break-word;margin-top:4px">' + esc(o.list_text) + '</div></div>' +
      (o.store_name ? '<div class="muted" style="font-size:13px">' + ic('store', 14) + ' ' + L('المتجر المفضل', 'Preferred store') + ': <b>' + esc(o.store_name) + '</b></div>' : '') +
      '<div class="muted" style="font-size:13px">' + ic('pin', 14) + ' ' + esc(o.address_text || '') + (o.city && CITIES[o.city] ? ' · ' + esc(CITIES[o.city][S.lang === 'ar' ? 0 : 1]) : '') + (o.area ? ' · ' + esc(o.area) : '') + '</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><span class="muted" style="font-size:13px">' + ic('user', 14) + ' ' + esc(o.customer_name || '—') + '</span>' + (o.customer_phone ? '<a class="chip" href="tel:' + esc(o.customer_phone) + '" dir="ltr">' + ic('user', 14) + ' ' + esc(o.customer_phone) + '</a>' : '') + '</div>' +
      (o.note ? '<div class="card" style="background:var(--tint);box-shadow:none;font-size:13px">' + L('ملاحظة العميل', 'Customer note') + ': ' + esc(o.note) + '</div>' : '') +
      '<div class="muted" style="font-size:12px">' + ic('shield', 13) + ' ' + L('هذا الطلب ظاهر لك فقط الآن. عند رفضه سيختفي عنك ويُتاح فوراً لمندوب آخر.', 'This request is visible only to you now. If you reject it, it leaves your list and is available immediately to another driver.') + '</div>' +
      '<div class="row" style="gap:8px"><button class="btn p sp" data-a="ssAccept:' + esc(o.id) + '" ' + (S.smartDrv.busy ? 'disabled' : '') + '>' + L('قبول الطلب', 'Accept request') + '</button><button class="btn d sp" data-a="ssReject:' + esc(o.id) + '" ' + (S.smartDrv.busy ? 'disabled' : '') + '>' + L('رفض', 'Reject') + '</button></div>' +
      '</div>';
  }

  function driverSmartHtml() {
    var D = S.smartDrv;
    var h = '<div class="row"><span class="ib s">' + ic('bike', 22) + '</span><div class="sp"><h1 style="font-size:22px">' + L('مهمات المتسوق الذكي', 'Smart shopper missions') + '</h1><span class="muted">' + L('العروض (30-60 ث) · مهمة واحدة نشطة', 'Offers (30-60 s) · one active mission') + '</span></div><button class="ib s" data-a="ssDrvRefresh" aria-label="' + L('تحديث', 'Refresh') + '">' + ic('refresh', 20) + '</button></div>';
    h += bannerSafe(D.msg, D.msgType) + bannerSafe(D.err, 'err');
    if (DB.me === 'u0') return h + '<div class="card emptyc"><b>' + L('سجّل دخولك كمندوب', 'Sign in as a driver') + '</b><button class="btn p" style="width:auto" data-a="go:login">' + L('تسجيل الدخول', 'Sign in') + '</button></div>';
    if (!D.loaded && D.loading) return h + '<div class="card emptyc"><span class="spn"></span><span class="muted">' + L('جارٍ التحميل…', 'Loading…') + '</span></div>';
    var data = D.data || { offers: [], mine: [], busy: false, custody: { available: 0, held: 0 } };
    var cust = data.custody || { available: 0, held: 0 };
    h += '<div class="card" style="padding:8px;display:flex;gap:12px;justify-content:space-between;align-items:center"><div><b>' + L('العهدة (نقداً)', 'Cash custody') + '</b><div class="muted" style="font-size:12px">' + L('متاح', 'Available') + ': ' + esc(cust.available) + ' · ' + L('محجوز', 'Held') + ': ' + esc(cust.held) + (data.busy ? ' · ' + L('لديك مهمة نشطة', 'Active mission') : '') + '</div></div></div>';
    var offers = data.offers || [];
    if (offers.length) {
      h += '<h2>' + L('عروض معلقة', 'Pending offers') + '</h2>';
      h += offers.map(function (o) {
        var left = o.expires_at ? Math.max(0, Math.round((new Date(o.expires_at).getTime() - Date.now()) / 1000)) : 0;
        var pay = o.payment_method === 'cash' ? L('نقداً', 'Cash') : (o.payment_method === 'wal' ? L('محفظة', 'Wallet') : L('بنك', 'Bank'));
        return '<div class="card" style="display:flex;flex-direction:column;gap:6px;border:2px solid var(--pri)">' +
          '<div class="row"><b class="sp" style="font-size:14px">#' + esc(o.id) + ' · ' + esc(o.store_name || '') + '</b><span class="bd w">' + L('متبقي', 'Left') + ': ' + left + 's</span></div>' +
          '<div class="muted" style="font-size:12px">' + L('التسليم', 'Handover') + ': ' + esc(o.handover_mode === 'delivery' ? L('توصيل', 'Delivery') : L('استلام', 'Pickup')) + ' · ' + L('الدفع', 'Payment') + ': ' + pay + ' · ' + L('الإجمالي', 'Total') + ': ' + esc(o.total) + '</div>' +
          '<div class="muted" style="font-size:12px">' + esc(o.address_text || '') + '</div>' +
          (o.list_text ? '<div style="font-size:13px;white-space:pre-wrap">' + esc((o.list_text || '').slice(0, 200)) + '</div>' : '') +
          '<div class="row" style="gap:8px"><button class="btn p sp" data-a="ssOfferAccept:' + esc(o.id) + '" ' + (D.busy ? 'disabled' : '') + '>' + L('قبول', 'Accept') + '</button><button class="btn d sp" data-a="ssOfferReject:' + esc(o.id) + '" ' + (D.busy ? 'disabled' : '') + '>' + L('رفض', 'Reject') + '</button></div>' +
        '</div>';
      }).join('');
    }
    var mine = data.mine || [];
    var active = mine.filter(function (x) { return ['RIDER_ASSIGNED','RIDER_ARRIVED_AT_STORE','PICKED_UP','ON_THE_WAY','ARRIVED_AT_CUSTOMER'].indexOf(x.status) >= 0; });
    if (active.length) {
      h += '<h2>' + L('مهمتي النشطة', 'Active mission') + '</h2>';
      h += active.map(function (o) {
        var st = stLbl(o.status);
        var next = '';
        if (o.status === 'RIDER_ASSIGNED') next = '<button class="btn sm p" data-a="ssStep:' + esc(o.id) + '|arrive-store">' + L('وصلت المتجر', 'Arrived at store') + '</button>' +
          '<button class="btn sm" data-a="ssStep:' + esc(o.id) + '|pay-store">' + L('دفع للمتجر', 'Pay store') + '</button>';
        if (o.status === 'RIDER_ARRIVED_AT_STORE') next = '<button class="btn sm p" data-a="ssStep:' + esc(o.id) + '|pickup">' + L('استلام الطلب', 'Pick up order') + '</button>';
        if (o.status === 'PICKED_UP' || o.status === 'ON_THE_WAY') {
          if (o.handover_mode === 'delivery') next = '<button class="btn sm" data-a="ssStep:' + esc(o.id) + '|arrive-customer">' + L('وصلت للعميل', 'Arrived at customer') + '</button>' +
            '<button class="btn sm p" data-a="ssStep:' + esc(o.id) + '|deliver">' + L('تم التسليم', 'Delivered') + '</button>';
          else next = '<button class="btn sm p" data-a="ssStep:' + esc(o.id) + '|deliver">' + L('تأكيد التسليم', 'Confirm delivery') + '</button>';
        }
        if (o.status === 'ARRIVED_AT_CUSTOMER') next = '<button class="btn sm p" data-a="ssStep:' + esc(o.id) + '|deliver">' + L('تأكيد التسليم', 'Confirm delivery') + '</button>';
        return '<div class="card" style="display:flex;flex-direction:column;gap:6px;border:2px solid var(--pri)">' +
          '<div class="row"><b class="sp" style="font-size:14px">#' + esc(o.id) + '</b><span class="bd ' + st.cls + '">' + esc(st.text) + '</span></div>' +
          '<div class="muted" style="font-size:12px">' + esc(o.store_name || '') + ' · ' + esc(o.address_text || '') + '</div>' +
          (o.customer_phone ? '<a class="muted" style="font-size:12px" href="tel:' + esc(o.customer_phone) + '" dir="ltr">' + esc(o.customer_name || '') + ' · ' + esc(o.customer_phone) + '</a>' : '') +
          '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">' + next + '</div>' +
        '</div>';
      }).join('');
    }
    var done = mine.filter(function (x) { return ['DELIVERED','COMPLETED'].indexOf(x.status) >= 0; });
    if (done.length) {
      h += '<h2>' + L('مكتملة', 'Completed') + '</h2>' + done.slice(0, 5).map(function (o) {
        return '<div class="card" style="opacity:.7"><b>#' + esc(o.id) + '</b> <span class="muted">' + esc(stLbl(o.status).text) + '</span></div>';
      }).join('');
    }
    if (!offers.length && !mine.length) h += emptyC('bike', L('لا توجد مهام الآن', 'No missions now'), L('ستظهر العروض هنا تلقائياً.', 'Offers will appear here automatically.'));
    return h;
  }

  X.ssOfferAccept = async function (id) {
    if (S.smartDrv.busy) return;
    S.smartDrv.busy = id; render();
    try {
      await authFetch('/api/driver/smart-orders/' + encodeURIComponent(id) + '/offer/accept', { method: 'POST', body: '{}' });
      S.smartDrv.msg = L('تم قبول المهمة.', 'Mission accepted.'); S.smartDrv.msgType = 'ok';
      S.smartDrv.loaded = false; await loadDriverSmart(true);
    } catch (e) { S.smartDrv.err = errSmart(e); }
    S.smartDrv.busy = null; render();
  };
  X.ssOfferReject = async function (id) {
    if (S.smartDrv.busy) return;
    S.smartDrv.busy = id; render();
    try {
      await authFetch('/api/driver/smart-orders/' + encodeURIComponent(id) + '/offer/reject', { method: 'POST', body: JSON.stringify({ reason: 'rejected' }) });
      S.smartDrv.msg = L('تم رفض العرض.', 'Offer rejected.'); S.smartDrv.msgType = 'ok';
      S.smartDrv.loaded = false; await loadDriverSmart(true);
    } catch (e) { S.smartDrv.err = errSmart(e); }
    S.smartDrv.busy = null; render();
  };
  X.ssStep = async function (v) {
    var parts = String(v).split('|'); var id = parts[0], act = parts[1];
    if (S.smartDrv.busy) return;
    var body = {};
    if (act === 'pay-store') { var p = prompt(L('رقم إثبات الدفع للمتجر', 'Store payment proof number')); if (p === null) return; body.proof_note = p || ''; }
    if (act === 'pickup' || act === 'deliver' || act === 'arrive-customer' || act === 'arrive-store') { var p2 = prompt(L('ملاحظة (اختياري)', 'Note (optional)')); if (p2 === null) p2 = ''; body.proof_note = p2; }
    S.smartDrv.busy = id; render();
    try {
      await authFetch('/api/driver/smart-orders/' + encodeURIComponent(id) + '/act', { method: 'POST', body: JSON.stringify({ action: act, ...body }) });
      S.smartDrv.msg = L('تم.', 'Done.'); S.smartDrv.msgType = 'ok';
      S.smartDrv.loaded = false; await loadDriverSmart(true);
    } catch (e) { S.smartDrv.err = errSmart(e); }
    S.smartDrv.busy = null; render();
  };

  var rjOld = V.rj;
  V.rj = function () {
    if (S.role !== 'k' || !P_()) return rjOld ? rjOld() : '';
    var legacy = '';
    try { legacy = rjOld ? rjOld() : ''; } catch (e) { legacy = ''; }
    return legacy;
  };

  X.ssDrvRefresh = function () { S.smartDrv.msg = ''; S.smartDrv.err = ''; loadDriverSmart(true); };
  X.ssResume = function (v) {
    var it = ((S.smartDrv.data && S.smartDrv.data.mine) || []).filter(function (x) { return x.id === v; })[0];
    if (it) { S.smartDrv.detail = it; S.smartDrv.hbAt = Date.now(); render(); }
  };
  X.ssOpen = async function (v) {
    if (S.smartDrv.busy) return;
    S.smartDrv.busy = v; S.smartDrv.msg = ''; S.smartDrv.err = ''; render();
    try {
      var r = await authFetch('/api/driver/smart-orders/' + encodeURIComponent(v) + '/open', { method: 'POST', body: '{}' });
      S.smartDrv.busy = null;
      S.smartDrv.detail = (r && r.order) || null;
      S.smartDrv.hbAt = Date.now();
      S.smartDrv.loaded = false;
      loadDriverSmart(true);
      render();
    } catch (e) {
      S.smartDrv.busy = null;
      S.smartDrv.err = errSmart(e);
      S.smartDrv.msgType = 'err';
      loadDriverSmart(true);
      render();
    }
  };
  X.ssBack = function () {
    var id = S.smartDrv.detail && S.smartDrv.detail.id;
    S.smartDrv.detail = null; render();
    if (id) {
      authFetch('/api/driver/smart-orders/' + encodeURIComponent(id) + '/close', { method: 'POST', body: '{}' }).catch(function () {}).then(function () { S.smartDrv.loaded = false; loadDriverSmart(true); });
    }
  };
  X.ssReject = async function (v) {
    if (S.smartDrv.busy) return;
    S.smartDrv.busy = v; S.smartDrv.msg = ''; S.smartDrv.err = ''; render();
    try {
      await authFetch('/api/driver/smart-orders/' + encodeURIComponent(v) + '/reject', { method: 'POST', body: '{}' });
      S.smartDrv.busy = null;
      S.smartDrv.detail = null;
      S.smartDrv.msg = L('تم رفض الطلب — اختفى عنك وأُتيح فوراً لمندوب آخر.', 'Request rejected — removed from your list and available now to another driver.');
      S.smartDrv.msgType = 'ok';
      S.smartDrv.loaded = false;
      await loadDriverSmart(true);
      render();
    } catch (e) {
      S.smartDrv.busy = null; S.smartDrv.err = errSmart(e); S.smartDrv.msgType = 'err'; render();
    }
  };
  X.ssAccept = async function (v) {
    if (S.smartDrv.busy) return;
    S.smartDrv.busy = v; S.smartDrv.msg = ''; S.smartDrv.err = ''; render();
    try {
      await authFetch('/api/driver/smart-orders/' + encodeURIComponent(v) + '/accept', { method: 'POST', body: '{}' });
      S.smartDrv.busy = null;
      S.smartDrv.detail = null;
      S.smartDrv.msg = L('تم قبول الطلب — أصبح ضمن طلباتك الحالية.', 'Request accepted — it is now in your current requests.');
      S.smartDrv.msgType = 'ok';
      try { if (typeof playSound === 'function') playSound('order_accepted'); } catch (e) {}
      S.smartDrv.loaded = false;
      await loadDriverSmart(true);
      render();
    } catch (e) {
      S.smartDrv.busy = null; S.smartDrv.err = errSmart(e); S.smartDrv.msgType = 'err'; render();
    }
  };

  /* Keep form drafts when the app re-renders. */
  var appEl = document.getElementById('app');
  if (appEl) {
    appEl.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.dataset) return;
      var k = t.dataset.ss;
      if (k) { S.smart.d[k] = t.value; scheduleDraftSS(); return; }
      var itemId = t.dataset.item;
      var field = t.dataset.field;
      if (itemId && field) {
        var it = (S.smart.d.items || []).filter(function (x) { return x.id === itemId; })[0];
        if (it) {
          if (field === 'qty') it.qty = t.value;
          else if (field === 'unit') it.unit = t.value;
          else it[field] = t.value;
          scheduleDraftSS();
        }
      }
      // simple fields
      if (t.id === 'ssPaste') { S.smart.pasteText = t.value; return; }
      if (t.id === 'ssStore') { S.smart.d.store = t.value; scheduleDraftSS();
        var q = (t.value || '').trim().toLowerCase();
        document.querySelectorAll('[data-store-row]').forEach(function (row) {
          var nm = (row.getAttribute('data-store-name') || '').toLowerCase();
          row.style.display = (!q || nm.indexOf(q) >= 0) ? '' : 'none';
        });
      }
      if (t.id === 'ssAddr') { S.smart.d.addr = t.value; scheduleDraftSS(); }
      if (t.id === 'ssNote') { S.smart.d.note = t.value; scheduleDraftSS(); }
      if (t.id === 'ssBudget') { S.smart.d.budget = t.value; scheduleDraftSS(); }
    });
    appEl.addEventListener('paste', function (e) {
      var t = e.target;
      if (!t || t.id !== 'ssPaste') return;
      setTimeout(function () {
        var el = document.getElementById('ssPaste');
        if (!el) return;
        var text = el.value || '';
        S.smart.pasteText = text;
        if (!text.trim()) return;
        if (typeof window.HeetlakSmartParse !== 'function') return;
        var res = window.HeetlakSmartParse(text);
        if (res && res.items && res.items.length) {
          S.smart.err = '';
          S.smart.pastePreview = res;
          render();
        }
      }, 30);
    });
    appEl.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.dataset && t.dataset.ss) { S.smart.d[t.dataset.ss] = t.value; scheduleDraftSS(); }
      if (t && t.dataset && t.dataset.ssi) {
        var file = t.files && t.files[0];
        var id = t.dataset.ssi;
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { S.smart.err = L('الصورة كبيرة جداً','Image too large'); render(); t.value = ''; return; }
        compressImageSS(file, function (err, dataUrl) {
          if (err) { S.smart.err = L('فشل معالجة الصورة','Image processing failed'); render(); return; }
          var it = (S.smart.d.items || []).filter(function (x) { return x.id === id; })[0];
          if (it) { it.image = dataUrl; S.smart.err = ''; saveDraftSS(); render(); }
        });
        t.value = '';
      }
    });
    appEl.addEventListener('dragstart', function (e) {
      var row = e.target && e.target.closest ? e.target.closest('.ss-item') : null;
      if (row && row.dataset && row.dataset.id) { try { e.dataTransfer.setData('text/plain', row.dataset.id); } catch (err) {} }
    });
    appEl.addEventListener('dragover', function (e) {
      var row = e.target && e.target.closest ? e.target.closest('.ss-item') : null;
      if (row) e.preventDefault();
    });
    appEl.addEventListener('drop', function (e) {
      var row = e.target && e.target.closest ? e.target.closest('.ss-item') : null;
      if (!row || !row.dataset || !row.dataset.id) return;
      e.preventDefault();
      var fromId = '';
      try { fromId = e.dataTransfer.getData('text/plain'); } catch (err) {}
      var toId = row.dataset.id;
      if (!fromId || fromId === toId) return;
      var items = S.smart.d.items || [];
      var fi = items.findIndex(function (x) { return x.id === fromId; });
      var ti = items.findIndex(function (x) { return x.id === toId; });
      if (fi < 0 || ti < 0) return;
      var moved = items.splice(fi, 1)[0];
      items.splice(ti, 0, moved);
      saveDraftSS(); render();
    });
  }

  /* Add Smart Shopper entry to the live server-backed customer home. */
  var homeOld = V.home;
  V.home = function () {
    var h = homeOld();
    if (S.role === 'c' && P_() && typeof h === 'string' && h.indexOf('data-a="go:sl"') < 0) {
      var card = '<button class="card row" style="width:100%;text-align:start" data-a="go:sl"><span class="ib s">' + ic('list') + '</span><span class="sp"><b>' + L('المتسوق الذكي', 'Smart shopper') + '</b><span class="muted" style="display:block">' + L('اكتب قائمتك: مواد غذائية، تنظيف، أو أي طلب', 'Write your list: groceries, cleaning, or any request') + '</span></span><span class="fwd">' + ic('chev', 18) + '</span></button>';
      if (h.indexOf('<h2>') >= 0) h = h.replace('<h2>', card + '<h2>');
      else if (h.indexOf('<div class="hero">') >= 0) h = h.replace('<div class="hero">', card + '<div class="hero">');
    }
    return h;
  };
  /* Keep explore entry for customers as well. */
  var exOld = V.explore;
  if (typeof exOld === 'function') {
    V.explore = function () {
      var h = exOld();
      if (S.role === 'c' && P_() && typeof h === 'string' && h.indexOf('data-a="go:sl"') < 0 && h.indexOf('<h2>') >= 0) {
        h = h.replace('<h2>', '<button class="card row" style="width:100%;text-align:start" data-a="go:sl"><span class="ib s">' + ic('list') + '</span><span class="sp"><b>' + L('المتسوق الذكي', 'Smart shopper') + '</b></span><span class="fwd">' + ic('chev', 18) + '</span></button><h2>');
      }
      return h;
    };
  }

  /* Poll smart missions for drivers. */
  setInterval(function () {
    if (document.hidden || !P_() || S.role !== 'k' || DB.me === 'u0' || S.s.n !== 'rj') return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    loadDriverSmart(true);
  }, 8000);

  /* Poll customer smart orders list while on the smart shopper screen. */
  setInterval(function () {
    if (document.hidden || !P_() || S.role !== 'c' || DB.me === 'u0' || S.s.n !== 'sl') return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    loadMySmart(true);
  }, 10000);
})();
