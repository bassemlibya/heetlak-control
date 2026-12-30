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

  S.smart = S.smart || { my: null, loaded: false, loading: false, err: '', msg: '', msgType: 'ok', busy: false, cancelAsk: null, addrs: null, addrsLoading: false, addrsLoaded: false, draftLoaded: false, openMenu: null, pasteOpen: false, draftStatus: 'saved', detailId: null, detail: null, detailLoading: false, d: { cat: 'grocery', list: '', store: '', addr: '', note: '', area: '', budget: '', handover: 'pickup', items: [] } };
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

  var UNITS_SS = ['piece','pack','box','carton','kg','gram','liter','other'];
  function unitLabelSS(u) {
    var map = { piece:['قطعة','Piece'], pack:['علبة','Pack'], box:['صندوق','Box'], carton:['كرتون','Carton'], kg:['كجم','kg'], gram:['غرام','g'], liter:['لتر','L'], other:['أخرى','Other'] };
    var x = map[u] || map.other;
    return L(x[0], x[1]);
  }
  function newItemSS() { return { id: 'I' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), name: '', qty: 1, unit: 'piece', notes: '', image: '' }; }
  function draftKeySS() { return 'h_smart_draft_' + (DB.me || 'u0'); }
  function saveDraftSS() {
    try {
      var d = S.smart.d;
      localStorage.setItem(draftKeySS(), JSON.stringify({ cat: d.cat, store: d.store, addr: d.addr, note: d.note, area: d.area, budget: d.budget, handover: d.handover, items: d.items || [] }));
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
    // items table
    var itemsHtml = (d.items || []).map(function (it, idx) {
      var menuOpen = S.smart.openMenu === it.id;
      var thumb = it.image ? '<img src="' + esc(it.image) + '" style="width:52px;height:52px;object-fit:cover;border-radius:12px" alt="">' : '<span class="muted" style="font-size:12px">' + L('لا صورة','No image') + '</span>';
      var menu = menuOpen ? (
        '<div class="card" style="padding:6px;display:flex;flex-direction:column;gap:4px">' +
        '<button class="grow" style="min-height:40px" data-a="ssImgPick:' + esc(it.id) + '">' + L('إرفاق صورة','Attach image') + '</button>' +
        (it.image ? '<button class="grow" style="min-height:40px" data-a="ssImgRemove:' + esc(it.id) + '">' + L('إزالة الصورة','Remove image') + '</button>' : '') +
        '<button class="grow danger" style="min-height:40px" data-a="ssDelItem:' + esc(it.id) + '">' + L('حذف','Delete') + '</button>' +
        '<button class="grow" style="min-height:40px" data-a="ssMenuClose">' + L('إغلاق','Close') + '</button>' +
        '</div>'
      ) : '';
      return '<div class="card ss-item" data-id="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:8px;padding:12px">' +
        '<div class="row" style="gap:8px;align-items:center">' +
          '<div style="display:flex;flex-direction:column;gap:2px">' +
            '<button class="ib s" data-a="ssMove:' + esc(it.id) + ':-1" style="width:26px;height:22px;border-radius:6px;font-size:11px" aria-label="up">▲</button>' +
            '<button class="ib s" data-a="ssMove:' + esc(it.id) + ':1" style="width:26px;height:22px;border-radius:6px;font-size:11px" aria-label="down">▼</button>' +
          '</div>' +
          '<span style="width:26px;height:26px;border-radius:50%;background:var(--tint);color:var(--acc);display:flex;align-items:center;justify-content:center;font:700 12px Inter;flex:none">' + (idx + 1) + '</span>' +
          '<input class="f2" data-item="' + esc(it.id) + '" data-field="name" value="' + esc(it.name || '') + '" placeholder="' + L('اسم الصنف','Product name') + '" style="flex:1;min-width:0" aria-label="name">' +
          '<button class="ib s" data-a="ssMenu:' + esc(it.id) + '" style="width:40px;height:40px" aria-label="actions"><span style="font-size:20px;line-height:1">⋮</span></button>' +
        '</div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' +
          '<input class="num" type="number" step="0.1" min="0.1" data-item="' + esc(it.id) + '" data-field="qty" value="' + esc(it.qty || 1) + '" style="width:84px" aria-label="qty">' +
          '<select class="f2" data-item="' + esc(it.id) + '" data-field="unit" style="flex:1;min-width:120px" aria-label="unit">' +
            UNITS_SS.map(function (u) { return '<option value="' + u + '"' + (it.unit === u ? ' selected' : '') + '>' + unitLabelSS(u) + '</option>'; }).join('') +
          '</select>' +
        '</div>' +
        '<input class="f2" data-item="' + esc(it.id) + '" data-field="notes" value="' + esc(it.notes || '') + '" placeholder="' + L('ملاحظة (اختياري)','Notes (optional)') + '" aria-label="notes">' +
        '<div class="row" style="gap:8px;align-items:center">' + thumb +
          '<input type="file" id="ssi_' + esc(it.id) + '" data-ssi="' + esc(it.id) + '" accept="image/*" style="display:none">' +
        '</div>' +
        menu +
      '</div>';
    }).join('');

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
    var pasteArea = pasteOpen ? (
      '<div class="card" style="display:flex;flex-direction:column;gap:8px">' +
      '<textarea id="ssPaste" placeholder="' + L('الصق عدة أصناف، كل صنف في سطر','Paste multiple items, one per line') + '" style="min-height:80px"></textarea>' +
      '<button class="btn s" data-a="ssPasteSplit">' + L('تقسيم إلى أصناف','Split into items') + '</button>' +
      '</div>'
    ) : '';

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
        var q = qs[0] || null;
        var payTotal = (dd.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
        detailHtml = '<div class="card" style="display:flex;flex-direction:column;gap:8px">' +
          '<div class="row" style="justify-content:space-between"><b>' + L('تفاصيل الطلب','Order details') + ' #' + esc(oo.id) + '</b><button class="chip" data-a="ssDetailClose">' + L('إغلاق','Close') + '</button></div>' +
          '<div class="muted">' + L('الحالة','Status') + ': ' + esc(oo.status || '') + '</div>' +
          '<div style="font-size:14px;white-space:pre-wrap">' + esc(oo.list_text || '') + '</div>' +
          (its.length ? '<div><b>' + L('الأصناف','Items') + '</b>' + its.map(function (it) {
            return '<div class="card" style="padding:6px;margin-top:4px"><div>' + esc(it.name) + ' × ' + (it.actual_qty != null ? it.actual_qty : it.qty) + ' ' + esc(it.unit || '') + '</div>' +
              (it.actual_price != null ? '<div class="muted">' + L('سعر','Price') + ': ' + esc(it.actual_price) + ' · ' + L('الإجمالي','Total') + ': ' + esc(it.line_total) + '</div>' : '') +
              (it.substitute_name ? '<div class="muted">' + L('بديل','Substitute') + ': ' + esc(it.substitute_name) + (it.substitute_price != null ? ' (' + esc(it.substitute_price) + ')' : '') + '</div>' : '') +
              (it.status ? '<div class="muted">' + L('الحالة','Status') + ': ' + esc(it.status) + '</div>' : '') +
            '</div>';
          }).join('') + '</div>' : '') +
          (q ? ('<div class="card" style="padding:8px"><b>' + L('عرض السعر','Quote') + ' v' + esc(q.version) + '</b><div class="muted">' + L('المجموع الفرعي','Subtotal') + ': ' + esc(q.subtotal) + ' · ' + L('توصيل','Delivery') + ': ' + esc(q.delivery_fee) + ' · ' + L('خدمة','Service') + ': ' + esc(q.service_fee) + '</div><div><b>' + L('الإجمالي','Total') + ': ' + esc(q.total) + '</b></div>' +
            (q.expires_at ? '<div class="muted">' + L('صلاحية العرض حتى','Quote expires') + ': ' + new Date(q.expires_at).toLocaleString() + '</div>' : '') +
            (q.status === 'pending' ? '<div class="row" style="gap:8px;margin-top:6px"><button class="btn p" data-a="ssApproveQuote:' + esc(oo.id) + ':' + esc(q.id) + '">' + L('اعتماد عرض السعر','Approve quote') + '</button><button class="btn d" data-a="ssRejectQuote:' + esc(oo.id) + ':' + esc(q.id) + '">' + L('رفض','Reject') + '</button></div>' : '<div class="muted">' + L('الحالة','Status') + ': ' + esc(q.status) + '</div>') +
            '</div>') : '') +
          ((oo.payment_status !== 'paid' && q && q.status === 'approved') ? '<button class="btn p" data-a="ssPay:' + esc(oo.id) + '">' + L('دفع','Pay') + '</button>' : '') +
          (oo.status === 'READY_FOR_HANDOVER' ? '<button class="btn p" data-a="ssConfirmPickup:' + esc(oo.id) + '">' + L('تأكيد الاستلام','Confirm pickup') + '</button>' : '') +
          (dd.pickup ? '<div class="muted">' + L('رمز الاستلام','Pickup code') + ': ' + esc(dd.pickup.code) + '</div>' : '') +
          (payTotal ? '<div class="muted">' + L('المدفوع','Paid') + ': ' + esc(payTotal) + '</div>' : '') +
        '</div>';
      }
    }
    return head(L('المتسوق الذكي', 'Smart shopper'), 'home') +
      detailHtml +
      '<p class="muted">' + L('أنشئ قائمة مشترياتك كفاتورة: أضف الأصناف، الكمية، الوحدة، ملاحظات وصور. يرسل التاجر عرض سعر لاحقاً.', 'Build your shopping list as an invoice: add items, quantity, unit, notes and images. The merchant sends a quote later.') + '</p>' +
      bannerSafe(S.smart.msg, S.smart.msgType) + bannerSafe(S.smart.err, 'err') +
      '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
      '<div class="row" style="justify-content:space-between;align-items:center">' +
        '<b style="font-size:14px">' + L('نوع الطلب', 'Request type') + '</b>' +
        '<span id="ssDraftStatus" class="muted" style="font-size:12px">' + (S.smart.draftStatus === 'saving' ? L('جارٍ الحفظ…','Saving…') : L('تم الحفظ','Saved')) + '</span>' +
      '</div>' +
      chips +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
        '<button class="btn s" style="width:auto;min-height:40px" data-a="ssAddItem">+ ' + L('إضافة صنف جديد','Add new item') + '</button>' +
        '<button class="btn g" style="width:auto;min-height:40px" data-a="ssTogglePaste">' + L('لصق قائمة','Paste list') + '</button>' +
        '<button class="btn g" style="width:auto;min-height:40px" data-a="mic">' + ic('user', 16) + ' ' + L('إدخال صوتي','Voice input') + '</button>' +
      '</div>' +
      pasteArea +
      (itemsHtml || '<div class="card emptyc"><span class="ib s">' + ic('list', 24) + '</span><b>' + L('لا توجد أصناف بعد','No items yet') + '</b><span class="muted">' + L('أضف صنفاً أو الصق قائمة.','Add an item or paste a list.') + '</span></div>') +
      '<b style="font-size:14px;margin-top:4px">' + L('المتجر المفضل (اختياري)','Preferred store (optional)') + '</b>' +
      '<div class="in"><input id="ssStore" value="' + esc(d.store || '') + '" placeholder="' + L('اسم المتجر','Store name') + '" aria-label="store"></div>' +
      '<b style="font-size:14px">' + L('عنوان التوصيل', 'Delivery address') + '</b>' + addrs +
      '<div class="in"><input id="ssAddr" value="' + esc(d.addr || '') + '" placeholder="' + L('الحي، الشارع، معلم قريب', 'Area, street, landmark') + '" aria-label="' + L('عنوان التوصيل', 'Delivery address') + '"></div>' +
      '<div class="in"><input id="ssNote" value="' + esc(d.note || '') + '" placeholder="' + L('تعليمات عامة (اختياري)','General instructions (optional)') + '" aria-label="' + L('تعليمات','Instructions') + '"></div>' +
      '<div class="in"><input id="ssBudget" type="number" step="1" value="' + esc(d.budget || '') + '" placeholder="' + L('الميزانية التقديرية (اختياري)','Estimated budget (optional)') + '" aria-label="budget"></div>' +
      '<div class="chips">' +
        '<button class="chip ' + ((d.handover || 'pickup') === 'pickup' ? 'on' : '') + '" data-a="ssHandover:pickup">' + L('استلام ذاتي','Pickup') + '</button>' +
        '<button class="chip ' + (d.handover === 'delivery' ? 'on' : '') + '" data-a="ssHandover:delivery">' + L('توصيل','Delivery') + '</button>' +
      '</div>' +
      cityChips() +
      '<div class="card sum"><div><span>' + L('عدد الأصناف','Items') + '</span><span>' + (d.items || []).length + '</span></div>' +
        (d.budget ? '<div><span>' + L('الميزانية التقديرية','Estimated budget') + '</span><span>' + esc(d.budget) + '</span></div>' : '') +
        '<div class="muted" style="font-size:12px">' + L('لا تُعرض أسعار قبل إدخال التاجر للأسعار الفعلية.','No prices are shown until the merchant enters actual prices.') + '</div></div>' +
      '<button class="btn p" data-a="ssSubmit" ' + (S.smart.busy ? 'disabled' : '') + '>' + (S.smart.busy ? '<span class="spn"></span>' : ic('list', 20)) + ' ' + L('إرسال قائمة المشتريات','Send shopping list') + '</button>' +
      '<div class="muted" style="font-size:12px">' + ic('shield', 13) + ' ' + L('لا يظهر الطلب لأكثر من مندوب واحد في نفس الوقت.','The request is shown to one driver at a time.') + '</div>' +
      '</div>' +
      '<h2>' + L('طلباتي', 'My requests') + '</h2>' + listHtml;
  };

  X.smartLogin = function () { S.after = 'sl'; S.s = { n: 'login' }; save(); render(); };
  X.ssCat = function (v) { if (!CATS[v]) return; S.smart.d.cat = v; S.smart.err = ''; render(); };
  X.ssAddrPick = function (v) {
    var a = (S.smart.addrs || []).filter(function (x) { return x.id === v; })[0];
    if (!a) return;
    S.smart.d.addr = [a.area, a.street, a.details].filter(Boolean).join(', ');
    if (a.city && CITIES[a.city]) S.city = a.city;
    S.smart.err = '';
    render();
  };
  X.ssOpen = function (v) { S.smart.detailId = v; S.smart.detail = null; loadSmartDetail(v, true); render(); };
  X.ssDetailClose = function () { S.smart.detailId = null; S.smart.detail = null; render(); };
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
    var oid = v;
    // simple full payment using quote total
    var dd = S.smart.detail; if (!dd || !dd.quotes || !dd.quotes.length) return;
    var q = dd.quotes[0];
    S.smart.busy = true; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(oid) + '/payment', { method: 'POST', body: JSON.stringify({ allocations: [{ method: 'cash', amount: q.total }] }) });
      S.smart.msg = L('تم الدفع.','Payment recorded.'); S.smart.msgType = 'ok';
      await loadSmartDetail(oid, true);
    } catch (e) { S.smart.err = errSmart(e); }
    S.smart.busy = false; render();
  };
  X.ssConfirmPickup = async function (v) {
    if (S.smart.busy) return;
    S.smart.busy = true; render();
    try {
      await authFetch('/api/account/smart-orders/' + encodeURIComponent(v) + '/confirm-pickup', { method: 'POST', body: '{}' });
      S.smart.msg = L('تم تأكيد الاستلام.','Pickup confirmed.'); S.smart.msgType = 'ok';
      await loadSmartDetail(v, true);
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
  X.ssPasteSplit = function () {
    var el = document.getElementById('ssPaste');
    var text = el ? el.value : '';
    var lines = text.split(/[\n,]+/).map(function (l) { return l.trim(); }).filter(Boolean);
    lines.forEach(function (l) { var it = newItemSS(); it.name = l; S.smart.d.items.push(it); });
    S.smart.pasteOpen = false;
    saveDraftSS(); render();
  };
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
      var text = items.map(function (it) { return (it.qty || 1) + ' ' + (it.unit || '') + ' ' + (it.name || '').trim(); }).join('، ');
      var payloadItems = items.map(function (it, idx) { return { name: (it.name || '').trim(), qty: parseFloat(it.qty) || 1, unit: it.unit || '', notes: it.notes || '', image_url: it.image || '', replacement_policy: 'ask', sort_order: idx }; });
      await authFetch('/api/account/smart-orders', {
        method: 'POST',
        body: JSON.stringify({
          list_text: text, category: d.cat, city: S.city,
          address_text: (d.addr || '').trim(), store_name: (d.store || '').trim(), note: (d.note || '').trim(),
          items: payloadItems, handover_mode: d.handover || 'pickup', replacement_policy: 'ask',
          budget: d.budget ? parseFloat(d.budget) : null
        })
      });
      S.smart.d = { cat: d.cat, store: '', addr: d.addr, note: '', area: d.area, budget: '', handover: 'pickup', items: [] };
      S.smart.draftLoaded = false;
      try { localStorage.removeItem(draftKeySS()); } catch (e) {}
      S.smart.msg = L('تم إرسال قائمة المشتريات.','Shopping list sent.');
      S.smart.msgType = 'ok';
      S.smart.busy = false;
      try { if (typeof playSound === 'function') playSound('order_accepted'); } catch (e) {}
      await loadMySmart(true);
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
        var lines = txt.split(/[\n,،]+/).map(function (l) { return l.trim(); }).filter(Boolean);
        lines.forEach(function (l) { var it = newItemSS(); it.name = l; S.smart.d.items.push(it); });
        if (lines.length) { saveDraftSS(); render(); }
      };
      rec.onerror = function () { S.smart.err = L('فشل الإدخال الصوتي','Voice input failed'); render(); };
      rec.start();
    } catch (e) { S.smart.err = L('فشل الإدخال الصوتي','Voice input failed'); render(); }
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
      if (t.id === 'ssStore') { S.smart.d.store = t.value; scheduleDraftSS(); }
      if (t.id === 'ssAddr') { S.smart.d.addr = t.value; scheduleDraftSS(); }
      if (t.id === 'ssNote') { S.smart.d.note = t.value; scheduleDraftSS(); }
      if (t.id === 'ssBudget') { S.smart.d.budget = t.value; scheduleDraftSS(); }
    });
    appEl.addEventListener('change', function (e) {
      var t = e.target;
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
