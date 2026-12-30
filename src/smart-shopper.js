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
      cancel_not_allowed: ['لا يمكن إلغاء الطلب في حالته الحالية.', 'The request cannot be cancelled in its current state.']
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

  S.smart = S.smart || { my: null, loaded: false, loading: false, err: '', msg: '', msgType: 'ok', busy: false, cancelAsk: null, addrs: null, addrsLoading: false, addrsLoaded: false, d: { cat: 'grocery', list: '', store: '', addr: '', note: '', area: '' } };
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
  function syncSmartDraft() {
    var d = S.smart.d;
    var el = document.getElementById('sl'); if (el) d.list = el.value;
    el = document.getElementById('ss'); if (el) d.store = el.value;
    el = document.getElementById('ssAddr'); if (el) d.addr = el.value;
    el = document.getElementById('ssNote'); if (el) d.note = el.value;
  }

  var slOld = V.sl;
  V.sl = function () {
    if (S.role !== 'c' || !P_()) return slOld ? slOld() : '';
    if (DB.me === 'u0') {
      return head(L('المتسوق الذكي', 'Smart shopper'), 'home') + '<div class="card emptyc"><span class="ib s">' + ic('list', 28) + '</span><b>' + L('سجّل دخولك لإرسال قائمة تسوق', 'Sign in to send a shopping list') + '</b><span class="muted">' + L('اطلب مواد غذائية أو مواد تنظيف أو أي طلبات، ويجهّزها لك مندوب.', 'Ask for groceries, cleaning supplies or any items, and a courier shops for you.') + '</span><button class="btn p" style="width:auto" data-a="smartLogin">' + L('تسجيل الدخول', 'Sign in') + '</button></div>';
    }
    loadMySmart(false);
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
        '<div style="font-size:14px;white-space:pre-wrap;word-break:break-word">' + esc(o.list_text) + '</div>' +
        (o.store_name ? '<div class="muted" style="font-size:12px">' + ic('store', 13) + ' ' + esc(o.store_name) + '</div>' : '') +
        (o.assigned_driver_name ? '<div class="muted" style="font-size:12px">' + ic('bike', 13) + ' ' + esc(o.assigned_driver_name) + '</div>' : '') +
        (canCancel ? (S.smart.cancelAsk === o.id
          ? '<div class="row"><button class="btn d" style="min-height:42px" data-a="ssCancel:' + esc(o.id) + '">' + L('تأكيد الإلغاء', 'Confirm cancel') + '</button><button class="btn g" style="min-height:42px" data-a="ssCancelNo">' + L('رجوع', 'Back') + '</button></div>'
          : '<button class="chip" style="align-self:flex-start" data-a="ssCancel:' + esc(o.id) + '">' + L('إلغاء الطلب', 'Cancel request') + '</button>') : '') +
        '</div>';
    }).join('');

    return head(L('المتسوق الذكي', 'Smart shopper'), 'home') +
      '<p class="muted">' + L('اكتب قائمتك: مواد غذائية، مواد تنظيف، أو أي طلبات. يظهر الطلب للمناديب، وعند فتحه من مندوب يختفي عن الباقين حفاظاً على الخصوصية.', 'Write your list: groceries, cleaning supplies or any requests. Drivers see it; when one driver opens it, it disappears for the others for privacy.') + '</p>' +
      bannerSafe(S.smart.msg, S.smart.msgType) + bannerSafe(S.smart.err, 'err') +
      '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
      '<b style="font-size:14px">' + L('نوع الطلب', 'Request type') + '</b>' + chips +
      '<textarea id="sl" data-ss="list" placeholder="' + L('مثال: ٢ كجم طماطم، حليب، خبز، سائل تنظيف…', 'e.g. 2 kg tomatoes, milk, bread, cleaning liquid…') + '" aria-label="' + L('قائمة الطلبات', 'Shopping list') + '">' + esc(d.list) + '</textarea>' +
      '<button class="btn s" data-a="mic">' + ic('user', 20) + L('إدخال صوتي', 'Voice input') + '</button>' +
      '<div class="in"><input id="ss" data-ss="store" value="' + esc(d.store) + '" placeholder="' + L('المتجر المفضل (اختياري)', 'Preferred store (optional)') + '" aria-label="' + L('المتجر المفضل', 'Preferred store') + '"></div>' +
      '<b style="font-size:14px">' + L('عنوان التوصيل', 'Delivery address') + '</b>' + addrs +
      '<div class="in"><input id="ssAddr" data-ss="addr" value="' + esc(d.addr) + '" placeholder="' + L('الحي، الشارع، معلم قريب', 'Area, street, landmark') + '" aria-label="' + L('عنوان التوصيل', 'Delivery address') + '"></div>' +
      '<div class="in"><input id="ssNote" data-ss="note" value="' + esc(d.note) + '" placeholder="' + L('ملاحظة للمندوب (اختياري)', 'Note for the driver (optional)') + '" aria-label="' + L('ملاحظة', 'Note') + '"></div>' +
      cityChips() +
      '<button class="btn p" data-a="slsend" ' + (S.smart.busy ? 'disabled' : '') + '>' + (S.smart.busy ? '<span class="spn"></span>' : ic('list', 20)) + L('إرسال الطلب إلى المناديب', 'Send request to drivers') + '</button>' +
      '<div class="muted" style="font-size:12px">' + ic('shield', 13) + ' ' + L('لا يظهر الطلب لأكثر من مندوب واحد في نفس الوقت. لا نكشف رقمك أو عنوانك قبل أن يفتح المندوب الطلب.', 'The request is shown to one driver at a time. Your phone and address are hidden until a driver opens it.') + '</div>' +
      '</div>' +
      '<h2>' + L('طلباتي', 'My requests') + '</h2>' + listHtml;
  };

  X.smartLogin = function () { S.after = 'sl'; S.s = { n: 'login' }; save(); render(); };
  X.ssCat = function (v) { if (!CATS[v]) return; syncSmartDraft(); S.smart.d.cat = v; S.smart.err = ''; };
  X.ssAddrPick = function (v) {
    syncSmartDraft();
    var a = (S.smart.addrs || []).filter(function (x) { return x.id === v; })[0];
    if (!a) return;
    S.smart.d.addr = [a.area, a.street, a.details].filter(Boolean).join(', ');
    if (a.city && CITIES[a.city]) S.city = a.city;
    S.smart.err = '';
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
  X.slsend = async function () {
    if (S.smart.busy) return;
    syncSmartDraft();
    var d = S.smart.d;
    var text = (d.list || '').trim();
    if (text.length < 2) { S.smart.err = errSmart({ code: 'list_required' }); S.smart.msg = ''; render(); return; }
    if ((d.addr || '').trim().length < 3) { S.smart.err = errSmart({ code: 'address_required' }); S.smart.msg = ''; render(); return; }
    S.smart.busy = true; S.smart.msg = ''; S.smart.err = ''; render();
    try {
      var items = text.split(/[\n,]+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) { return { name: l, qty: 1, unit: '', replacement_policy: 'ask' }; });
      await authFetch('/api/account/smart-orders', {
        method: 'POST',
        body: JSON.stringify({
          list_text: text, category: d.cat, city: S.city,
          address_text: (d.addr || '').trim(), store_name: (d.store || '').trim(), note: (d.note || '').trim(),
          items: items, handover_mode: 'pickup', replacement_policy: 'ask'
        })
      });
      S.smart.d = { cat: d.cat, list: '', store: '', addr: d.addr, note: '', area: '' };
      S.smart.msg = L('تم إرسال الطلب. سيظهر للمناديب المتاحين، وعند فتحه من مندوب يختفي عن الباقين.', 'Request sent. Available drivers will see it; once a driver opens it, it disappears for the others.');
      S.smart.msgType = 'ok';
      S.smart.busy = false;
      try { if (typeof playSound === 'function') playSound('order_accepted'); } catch (e) {}
      await loadMySmart(true);
    } catch (e) {
      S.smart.busy = false; S.smart.err = errSmart(e); render();
    }
  };

  /* ===================== DRIVER ===================== */
  function drvFp(data) {
    return JSON.stringify([
      (data.available || []).map(function (x) { return [x.id, x.updated_at || x.created_at]; }),
      (data.mine || []).map(function (x) { return [x.id, x.status, x.updated_at, x.claim_expires_at || null]; })
    ]);
  }
  function loadDriverSmart(force) {
    if (!P_() || S.role !== 'k' || DB.me === 'u0') return Promise.resolve();
    if (S.smartDrv.loading) return Promise.resolve();
    if (S.smartDrv.loaded && !force) return Promise.resolve();
    S.smartDrv.loading = true;
    return authFetch('/api/driver/smart-orders', { method: 'GET' }).then(function (r) {
      var data = { available: (r && r.available) || [], mine: (r && r.mine) || [], claim_ttl: (r && r.claim_ttl_sec) || 90 };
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
    var h = '<div class="row"><span class="ib s">' + ic('list', 22) + '</span><div class="sp"><h1 style="font-size:22px">' + L('المتسوق الذكي', 'Smart shopper') + '</h1><span class="muted">' + L('طلبات تسوق من العملاء — يظهر الطلب لمندوب واحد فقط', 'Customer shopping requests — shown to one driver at a time') + '</span></div><button class="ib s" data-a="ssDrvRefresh" aria-label="' + L('تحديث', 'Refresh') + '">' + ic('refresh', 20) + '</button></div>';
    h += bannerSafe(D.msg, D.msgType) + bannerSafe(D.err, 'err');
    if (DB.me === 'u0') return h + '<div class="card emptyc"><b>' + L('سجّل دخولك كمندوب', 'Sign in as a driver') + '</b><span class="muted">' + L('تظهر الطلبات المتاحة للمناديب المعتمدين.', 'Available requests appear to approved drivers.') + '</span><button class="btn p" style="width:auto" data-a="go:login">' + L('تسجيل الدخول', 'Sign in') + '</button></div>';
    if (D.detail && D.detail.id) {
      return h + driverDetailHtml(D.detail);
    }
    if (!D.loaded && D.loading) return h + '<div class="card emptyc"><span class="spn"></span><span class="muted">' + L('جارٍ تحميل الطلبات…', 'Loading requests…') + '</span></div>';
    var data = D.data || { available: [], mine: [] };
    var avail = data.available || [];
    var mine = (data.mine || []).filter(function (x) { return x.status !== 'new' || !x.claim_expires_at || true; });
    h += '<h2>' + L('طلبات متاحة', 'Available requests') + '</h2>';
    if (!avail.length) h += emptyC('list', L('لا طلبات تسوق ذكي متاحة الآن', 'No smart shopping requests available now'), L('سيظهر الطلب هنا فور إرساله من العميل. عند فتحه من مندوب آخر يختفي من قائمتك.', 'A request appears here as soon as a customer sends it. When another driver opens it, it disappears from your list.'));
    else h += avail.map(function (o) {
      return '<div class="card" style="display:flex;flex-direction:column;gap:8px">' +
        '<div class="row"><span class="ib t-ret" style="width:36px;height:36px;border-radius:12px">' + ic(catIc(o.category), 18) + '</span><span class="sp" style="min-width:0"><b style="font-size:14px">' + esc(catLbl(o.category)) + '</b><span class="muted" style="display:block;font-size:12px">' + ic('pin', 12) + ' ' + esc((CITIES[o.city] ? CITIES[o.city][S.lang === 'ar' ? 0 : 1] : (o.city || '')) + (o.area ? ' · ' + o.area : '')) + ' · ' + ago(o.created_at) + '</span></span></div>' +
        '<div style="font-size:14px;white-space:pre-wrap;word-break:break-word">' + esc(o.list_text) + '</div>' +
        (o.store_name ? '<div class="muted" style="font-size:12px">' + ic('store', 13) + ' ' + esc(o.store_name) + '</div>' : '') +
        '<button class="btn p" data-a="ssOpen:' + esc(o.id) + '" ' + (D.busy === o.id ? 'disabled' : '') + '>' + (D.busy === o.id ? '<span class="spn"></span>' : ic('list', 18)) + L('فتح الطلب', 'Open request') + '</button>' +
        '</div>';
    }).join('');
    var assigned = (data.mine || []).filter(function (x) { return x.status !== 'new'; });
    if (assigned.length) {
      h += '<h2>' + L('طلباتي الحالية', 'My current requests') + '</h2>' + assigned.map(function (o) {
        var st = stLbl(o.status);
        return '<div class="card" style="display:flex;flex-direction:column;gap:6px">' +
          '<div class="row"><b class="sp" style="font-size:14px">' + esc(catLbl(o.category)) + ' · <bdi dir="ltr">#' + esc(o.id) + '</bdi></b><span class="bd ' + st.cls + '">' + esc(st.text) + '</span></div>' +
          '<div class="muted" style="font-size:13px;white-space:pre-wrap">' + esc(o.list_text) + '</div>' +
          '<div class="muted" style="font-size:12px">' + ic('pin', 13) + ' ' + esc(o.address_text || '') + '</div>' +
          (o.customer_phone ? '<a class="muted" style="font-size:12px" href="tel:' + esc(o.customer_phone) + '" dir="ltr">' + ic('user', 13) + ' ' + esc(o.customer_name || '') + ' · ' + esc(o.customer_phone) + '</a>' : '') +
          '</div>';
      }).join('');
    }
    return h;
  }

  var rjOld = V.rj;
  V.rj = function () {
    if (S.role !== 'k' || !P_()) return rjOld ? rjOld() : '';
    if (!S.smartDrv.loaded && !S.smartDrv.loading) loadDriverSmart(false);
    var legacy = '';
    try { legacy = rjOld ? rjOld() : ''; } catch (e) { legacy = ''; }
    return driverSmartHtml() + legacy;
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
      var k = e.target && e.target.dataset && e.target.dataset.ss;
      if (k) S.smart.d[k] = e.target.value;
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

  /* Poll available smart orders for drivers; heartbeat the open request. */
  setInterval(function () {
    if (document.hidden || !P_() || S.role !== 'k' || DB.me === 'u0') return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    if (S.s.n !== 'rj') return;
    var d = S.smartDrv.detail;
    if (d && d.id && d.status === 'new') {
      if (Date.now() - (S.smartDrv.hbAt || 0) >= 20000) {
        S.smartDrv.hbAt = Date.now();
        authFetch('/api/driver/smart-orders/' + encodeURIComponent(d.id) + '/open', { method: 'POST', body: '{}' }).then(function (r) {
          if (r && r.order && S.smartDrv.detail && S.smartDrv.detail.id === d.id) S.smartDrv.detail = r.order;
        }).catch(function () {
          S.smartDrv.detail = null; S.smartDrv.err = L('انتهت مدة فتح الطلب. حدّث القائمة.', 'Your hold on this request ended. Refresh the list.'); S.smartDrv.msgType = 'err';
          S.smartDrv.loaded = false; loadDriverSmart(true); render();
        });
      }
      return;
    }
    loadDriverSmart(false);
  }, 8000);

  /* Poll customer smart orders list while on the smart shopper screen. */
  setInterval(function () {
    if (document.hidden || !P_() || S.role !== 'c' || DB.me === 'u0' || S.s.n !== 'sl') return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    loadMySmart(true);
  }, 10000);
})();
