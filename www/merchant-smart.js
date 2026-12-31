/* ===== HEETLAK — Merchant Smart Shopper (server-backed unified workflow) ===== */
(function () {
  'use strict';
  var P_ = function () { return typeof API_BASE !== 'undefined' && API_BASE; };
  S.merchantSmart = S.merchantSmart || { orders: null, loaded: false, loading: false, enabled: true, err: '', msg: '', msgType: 'ok', busy: null, detailId: null, detail: null, detailLoading: false };

  var ST = {
    NEW: ['طلب جديد', 'New order', 'w'], MERCHANT_REVIEW: ['بانتظار المراجعة', 'Awaiting review', 'w'],
    REJECTED: ['مرفوض', 'Rejected', 'e'], ACCEPTED: ['مقبول', 'Accepted', 'ok'],
    ESTIMATED_QUOTE_PENDING: ['سعر تقديري بانتظار العميل', 'Estimate pending', 'w'],
    PREPARING: ['قيد التجهيز', 'Preparing', 'w'], CASHIER_REVIEW: ['مراجعة الكاشير', 'Cashier review', 'w'],
    FINAL_QUOTE_PENDING: ['السعر النهائي بانتظار العميل', 'Final quote pending', 'w'],
    FINAL_QUOTE_APPROVED: ['اعتمد العميل السعر', 'Final quote approved', 'ok'],
    PAYMENT_PENDING: ['بانتظار تأكيد الدفع', 'Payment pending', 'w'],
    PAYMENT_CONFIRMED: ['تم تأكيد الدفع', 'Payment confirmed', 'ok'],
    READY_FOR_PICKUP: ['جاهز للاستلام', 'Ready for pickup', 'ok'],
    RIDER_ASSIGNING: ['بانتظار مندوب', 'Assigning courier', 'w'], RIDER_OFFERED: ['عرض على مندوب', 'Courier offer sent', 'w'],
    RIDER_ASSIGNED: ['تم تعيين مندوب', 'Courier assigned', 'ok'], RIDER_REJECTED: ['إعادة إسناد', 'Reassigning', 'w'],
    RIDER_ARRIVED_AT_STORE: ['المندوب في المتجر', 'Courier at store', 'ok'], PICKED_UP: ['تم الاستلام', 'Picked up', 'ok'],
    ON_THE_WAY: ['في الطريق للعميل', 'On the way', 'ok'], ARRIVED_AT_CUSTOMER: ['المندوب عند العميل', 'Courier arrived', 'ok'],
    DELIVERED: ['تم التوصيل', 'Delivered', 'ok'], COMPLETED: ['مكتمل', 'Completed', 'ok'],
    CANCELLED: ['ملغى', 'Cancelled', 'e'], PAYMENT_FAILED: ['فشل الدفع', 'Payment failed', 'e'],
    REFUND_PENDING: ['بانتظار الاسترداد', 'Refund pending', 'w'], REFUNDED: ['تم الاسترداد', 'Refunded', 'ok']
  };
  function stLbl(s) { var x = ST[s] || [s || '', s || '', 'w']; return { text: L(x[0], x[1]), cls: x[2] }; }
  function unitLbl(u) {
    var map = { piece: ['قطعة', 'Piece'], pack: ['علبة', 'Pack'], box: ['صندوق', 'Box'], carton: ['كرتون', 'Carton'], bag: ['كيس', 'Bag'], bottle: ['قارورة', 'Bottle'], tray: ['طبق', 'Tray'], kg: ['كجم', 'kg'], gram: ['غرام', 'g'], liter: ['لتر', 'L'], other: ['أخرى', 'Other'] };
    var x = map[u] || [u || '', u || ''];
    return L(x[0], x[1]);
  }
  function errMsg(e) {
    var c = (e && (e.code || e.message)) || 'network';
    var M = {
      unauthorized: ['سجّل الدخول كتاجر.', 'Sign in as a merchant.'], forbidden: ['لا صلاحية.', 'No permission.'],
      not_found: ['غير موجود.', 'Not found.'], invalid_transition: ['الحالة تغيرت. حدّث.', 'State changed. Refresh.'],
      bad_code: ['رمز غير صحيح.', 'Bad code.'], reason_required: ['اكتب سبب الرفض.', 'Write a rejection reason.'],
      bad_total: ['أدخل مبلغاً صحيحاً.', 'Enter a valid amount.'], print_not_supported: ['الصيدلية لا تستخدم قائمة التجهيز.', 'Pharmacy does not use a picking list.'],
      network: ['تعذّر الاتصال.', 'Network error.']
    };
    var x = M[c]; return x ? L(x[0], x[1]) : L('تعذّر إتمام العملية', 'Could not complete');
  }
  function loadList(force) {
    if (!P_() || DB.me === 'u0') return Promise.resolve();
    if (S.merchantSmart.loading) return Promise.resolve();
    if (S.merchantSmart.loaded && !force) return Promise.resolve();
    S.merchantSmart.loading = true;
    return authFetch('/api/merchant/smart-orders', { method: 'GET' }).then(function (r) {
      S.merchantSmart.orders = (r && r.orders) || []; S.merchantSmart.loaded = true; S.merchantSmart.enabled = true; S.merchantSmart.err = '';
    }).catch(function (e) {
      var c = (e && (e.code || e.message)) || '';
      if (c === 'forbidden' || c === 'unauthorized') { S.merchantSmart.enabled = false; S.merchantSmart.loaded = true; S.merchantSmart.orders = []; }
      else S.merchantSmart.err = errMsg(e);
    }).then(function () { S.merchantSmart.loading = false; if (S.s && S.s.n === 'rm') { try { render(); } catch (e) {} } });
  }
  function loadDetail(id, force) {
    if (!P_() || !id) return Promise.resolve();
    if (S.merchantSmart.detailLoading) return Promise.resolve();
    if (S.merchantSmart.detail && S.merchantSmart.detail.order && S.merchantSmart.detail.order.id === id && !force) return Promise.resolve();
    S.merchantSmart.detailLoading = true; S.merchantSmart.detail = null;
    return authFetch('/api/merchant/smart-orders/' + encodeURIComponent(id), { method: 'GET' }).then(function (r) {
      S.merchantSmart.detail = r || null;
    }).catch(function (e) { S.merchantSmart.err = errMsg(e); }).then(function () { S.merchantSmart.detailLoading = false; if (S.s && S.s.n === 'rm') { try { render(); } catch (e) {} } });
  }
  function act(id, action, body) {
    if (S.merchantSmart.busy) return Promise.resolve();
    S.merchantSmart.busy = id; S.merchantSmart.msg = ''; S.merchantSmart.err = ''; render();
    return authFetch('/api/merchant/smart-orders/' + encodeURIComponent(id) + '/' + action, { method: 'POST', body: JSON.stringify(body || {}) }).then(function (r) {
      S.merchantSmart.msg = L('تم.', 'Done.'); S.merchantSmart.msgType = 'ok';
      return r;
    }).catch(function (e) { S.merchantSmart.err = errMsg(e); S.merchantSmart.msgType = 'err'; }).then(function (r) {
      S.merchantSmart.busy = null;
      loadDetail(id, true); loadList(true);
      if (S.s && S.s.n === 'rm') { try { render(); } catch (e) {} }
      return r;
    });
  }
  function numVal(id, fallback) {
    var el = document.getElementById(id);
    if (!el || el.value === '') return fallback;
    var n = Number(el.value);
    return Number.isFinite(n) ? Math.round(n) : fallback;
  }

  var oldRm = V.rm;
  V.rm = function () {
    var html = oldRm ? oldRm() : '';
    if (!P_() || DB.me === 'u0' || !['m', 'r', 'p', 'h'].includes(S.role)) return html;
    if (!S.merchantSmart.loaded && !S.merchantSmart.loading) loadList(false);
    if (!S.merchantSmart.enabled) return html;
    var d = S.merchantSmart;
    var h = '<div style="margin-bottom:12px"><div class="row" style="margin-bottom:8px"><h2 style="font-size:18px;margin:0" class="sp">' + esc(L('المتسوق الذكي', 'Smart Shopper')) + '</h2><button class="chip" data-a="msReload">' + esc(L('تحديث', 'Refresh')) + '</button></div>' +
      (d.msg ? '<div class="acmsg ok"><span class="sp">' + esc(d.msg) + '</span></div>' : '') + (d.err ? '<div class="acmsg err"><span class="sp">' + esc(d.err) + '</span></div>' : '');
    if (d.detailId) {
      if (d.detailLoading || !d.detail) { h += '<div class="card"><span class="spn"></span></div>'; }
      else {
        var o = d.detail.order || {}; var its = d.detail.items || []; var qs = d.detail.quotes || []; var msgs = d.detail.messages || [];
        var st = stLbl(o.status);
        var isPh = o.flow === 'pharmacy';
        h += '<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row" style="justify-content:space-between"><b dir="ltr">#' + esc(o.id) + '</b><button class="chip" data-a="msDetailClose">' + esc(L('رجوع', 'Back')) + '</button></div>' +
          '<div><span class="bd ' + st.cls + '">' + esc(st.text) + '</span>' + (isPh ? ' <span class="muted" style="font-size:11px">' + L('صيدلية', 'Pharmacy') + '</span>' : '') + '</div>' +
          '<div class="muted" style="font-size:12px">' + esc(L('العميل', 'Customer')) + ': ' + esc(o.customer_name || '—') + (o.customer_phone ? ' · <bdi dir="ltr">' + esc(o.customer_phone) + '</bdi>' : '') + ' · ' + esc(new Date(o.created_at || Date.now()).toLocaleString()) + '</div>' +
          '<div class="muted" style="font-size:12px">' + esc(o.handover_mode === 'delivery' ? L('توصيل', 'Delivery') : L('استلام من المتجر', 'Store pickup')) + ' · ' + esc(o.address_text || '') + '</div>' +
          (o.note ? '<div class="muted" style="font-size:12px">' + esc(L('ملاحظات عامة', 'General note')) + ': ' + esc(o.note) + '</div>' : '') +
          (o.list_image_url ? '<img src="' + esc(o.list_image_url) + '" alt="" style="max-width:100%;max-height:180px;border-radius:10px;object-fit:contain;background:#fff">' : '') +
          '<div class="muted" style="white-space:pre-wrap;font-size:12px">' + esc(o.list_text || '') + '</div>';

        // items review
        its.forEach(function (it) {
          var stV = (it.status === 'not_found' || it.status === 'substitute') ? it.status : 'found';
          var priceV = (it.actual_price != null ? it.actual_price : '');
          var qtyV = (it.actual_qty != null ? it.actual_qty : it.qty);
          h += '<div class="card" style="padding:8px;display:flex;flex-direction:column;gap:6px">' +
            '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:13px">' + esc(it.name) + '</b><span class="muted" style="font-size:11px">' + esc(it.qty) + ' ' + esc(unitLbl(it.unit)) + '</span></div>' +
            (it.notes ? '<div class="muted" style="font-size:11px">' + esc(it.notes) + '</div>' : '') +
            (it.estimated_unit_price != null ? '<div class="muted" style="font-size:11px;color:var(--acc)">' + L('سعر تقديري','Estimated price') + ': ' + esc(it.estimated_unit_price) + ' · ' + L('الإجمالي التقديري','Estimated total') + ': ' + esc(it.estimated_line_total) + '</div>' : '') +
            (it.image_url ? '<img src="' + esc(it.image_url) + '" alt="" style="max-width:90px;max-height:90px;border-radius:10px;object-fit:cover">' : '') +
            '<div class="row" style="gap:6px;flex-wrap:wrap">' +
              '<select class="f2" data-ms-avail="' + esc(it.id) + '" style="flex:1;min-width:100px">' +
                '<option value="found"' + (stV === 'found' ? ' selected' : '') + '>' + esc(L('متوفر', 'Available')) + '</option>' +
                '<option value="not_found"' + (stV === 'not_found' ? ' selected' : '') + '>' + esc(L('غير متوفر', 'Not found')) + '</option>' +
                '<option value="substitute"' + (stV === 'substitute' ? ' selected' : '') + '>' + esc(L('بديل', 'Substitute')) + '</option>' +
              '</select>' +
              '<input class="num" type="number" min="0" step="1" data-ms-qty="' + esc(it.id) + '" value="' + esc(qtyV) + '" placeholder="' + esc(L('الكمية', 'Qty')) + '" style="width:66px" aria-label="qty">' +
              '<input class="num" type="number" min="0" step="1" data-ms-price="' + esc(it.id) + '" value="' + esc(priceV) + '" placeholder="' + esc(L('السعر', 'Price')) + '" style="width:80px" aria-label="price">' +
            '</div>' +
            (it.status === 'substitute' && it.substitute_name ? '<div class="muted" style="font-size:11px">' + L('البديل', 'Substitute') + ': ' + esc(it.substitute_name) + '</div>' : '') +
            '<div class="row" style="gap:6px"><button class="btn sm" data-a="msItemSave:' + esc(o.id) + ':' + esc(it.id) + '">' + esc(L('حفظ السعر', 'Save price')) + '</button>' +
            (it.line_total != null ? '<span class="muted" style="font-size:11px">' + esc(L('الإجمالي', 'Line total')) + ': ' + esc(it.line_total) + '</span>' : '') + '</div></div>';
        });

        // quotes summary
        var est = qs.filter(function (q) { return q.kind === 'estimated'; })[0];
        var fin = qs.filter(function (q) { return q.kind === 'final'; })[0];
        if (est) h += '<div class="card" style="padding:8px;background:var(--tint);box-shadow:none"><b>' + L('السعر التقديري', 'Estimated total') + ': ' + esc(est.total) + '</b><span class="muted" style="display:block;font-size:11px">' + L('الحالة', 'Status') + ': ' + esc(est.status) + '</span></div>';
        if (fin) h += '<div class="card" style="padding:8px;background:var(--tint);box-shadow:none"><b>' + L('آخر عرض سعر نهائي', 'Latest final quote') + ' v' + esc(fin.version || 1) + ': ' + esc(fin.total) + '</b><span class="muted" style="display:block;font-size:11px">' + L('المجموع الفرعي', 'Subtotal') + ': ' + esc(fin.subtotal) + ' · ' + L('توصيل', 'Delivery') + ': ' + esc(fin.delivery_fee) + ' · ' + L('خدمة', 'Service') + ': ' + esc(fin.service_fee) + ' · ' + L('الحالة', 'Status') + ': ' + esc(fin.status) + '</span></div>';

        // pharmacy chat
        if (isPh) {
          h += '<div class="card" style="display:flex;flex-direction:column;gap:6px"><b style="font-size:13px">' + L('الدردشة الفورية مع العميل', 'Live chat with the customer') + '</b>' +
            (msgs.length ? msgs.map(function (m) { return '<div style="font-size:12px;padding:6px 8px;border-radius:10px;background:' + (m.sender_type === 'merchant' ? 'var(--tint)' : 'var(--surface)') + ';border:1px solid var(--line)"><b>' + esc(m.sender_type === 'merchant' ? L('الصيدلية', 'Pharmacy') : L('العميل', 'Customer')) + ':</b> ' + esc(m.body) + '</div>'; }).join('') : '<div class="muted" style="font-size:12px">' + L('لا رسائل بعد.', 'No messages yet.') + '</div>') +
            '<div class="in"><input id="msChatInput" placeholder="' + esc(L('اكتب توفر العلاج أو البديل أو السعر…', 'Write availability, substitute or price…')) + '"></div>' +
            '<button class="btn sm p" data-a="msMsg:' + esc(o.id) + '">' + L('إرسال', 'Send') + '</button></div>';
        }

        // actions
        var b = function (label, action, cls) { return '<button class="btn sm ' + (cls || '') + '" data-a="msAction:' + esc(o.id) + '|' + action + '">' + esc(label) + '</button>'; };
        var btns = '';
        if (['NEW', 'MERCHANT_REVIEW'].includes(o.status)) {
          btns += b(L('قبول وبدء التجهيز', 'Accept & prepare'), 'accept', 'p') +
            b(L('قبول مبدئي + سعر تقديري', 'Provisional accept + estimate'), 'estimate') +
            b(L('رفض الطلب', 'Reject order'), 'reject', 'd');
        }
        if (o.status === 'ACCEPTED' && !isPh) btns += b(L('بدء التجهيز', 'Start picking'), 'picking-start', 'p');
        if (o.status === 'PREPARING' && !isPh) btns += b(L('إرجاع السلة للمراجعة', 'Basket returned'), 'basket-returned', 'p');
        if (['ACCEPTED', 'PREPARING', 'CASHIER_REVIEW'].includes(o.status) && !isPh) {
          btns += '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':58mm">' + L('طباعة 58mm', 'Print 58mm') + '</button>' +
            '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':80mm">' + L('طباعة 80mm', 'Print 80mm') + '</button>' +
            '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':88mm">' + L('88mm', '88mm') + '</button>' +
            '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':a4">' + L('A4', 'A4') + '</button>';
        }
        if (['CASHIER_REVIEW'].includes(o.status) || (isPh && ['ACCEPTED', 'PREPARING'].includes(o.status))) {
          btns += '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">' +
            '<input class="num" id="msDf" type="number" min="0" step="1" placeholder="' + esc(L('توصيل', 'Delivery')) + '" style="width:88px">' +
            '<input class="num" id="msSf" type="number" min="0" step="1" placeholder="' + esc(L('خدمة', 'Service')) + '" style="width:82px">' +
            '<input class="num" id="msDisc" type="number" min="0" step="1" placeholder="' + esc(L('خصم', 'Discount')) + '" style="width:78px">' +
            '<input class="num" id="msFinalTotal" type="number" min="0" step="1" placeholder="' + esc(L('الإجمالي الفعلي', 'Final total')) + '" style="width:110px">' +
            '<button class="btn sm p" data-a="msQuoteFinal:' + esc(o.id) + '">' + esc(L('إرسال السعر النهائي', 'Send final quote')) + '</button></div>';
        }
        if (o.status === 'PAYMENT_CONFIRMED') btns += b(L('تجهيز للاستلام/الإسناد', 'Mark ready'), 'ready', 'p');
        if (o.status === 'READY_FOR_PICKUP') btns += b(L('تأكيد التسليم للعميل', 'Confirm handover'), 'confirm-handover', 'p');
        if (['NEW', 'MERCHANT_REVIEW'].includes(o.status)) {
          btns += '<div class="row" style="gap:6px;flex-wrap:wrap"><input class="num" id="msEst" type="number" min="1" step="1" placeholder="' + esc(L('الإجمالي التقديري', 'Estimated total')) + '" style="width:140px"></div>';
        }
        if (btns) h += '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' + btns + '</div>';
        h += '</div>';
      }
    } else if (d.orders && d.orders.length) {
      d.orders.slice(0, 60).forEach(function (o) {
        var st = stLbl(o.status);
        h += '<div class="card" style="display:flex;flex-direction:column;gap:4px">' +
          '<div class="row" style="justify-content:space-between"><b dir="ltr">#' + esc(o.id) + '</b><span class="bd ' + st.cls + '">' + esc(st.text) + '</span></div>' +
          '<div class="muted" style="font-size:12px">' + esc((o.customer_name || '') + ' · ' + (o.list_text || '').slice(0, 70)) + '</div>' +
          '<button class="chip" style="align-self:flex-start" data-a="msOpen:' + esc(o.id) + '">' + esc(L('فتح', 'Open')) + '</button></div>';
      });
    } else if (d.loaded) {
      h += '<div class="muted">' + esc(L('لا طلبات.', 'No orders.')) + '</div>';
    } else {
      h += '<div class="muted"><span class="spn"></span></div>';
    }
    h += '</div>';
    return h + html;
  };

  X.msReload = function () { S.merchantSmart.err = ''; S.merchantSmart.loaded = false; loadList(true); };
  X.msOpen = function (v) { S.merchantSmart.detailId = v; S.merchantSmart.detail = null; loadDetail(v, true); };
  X.msDetailClose = function () { S.merchantSmart.detailId = null; S.merchantSmart.detail = null; render(); };

  function qrUrl(text) {
    return 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=' + encodeURIComponent(text);
  }
  function printTemplate(format, o, its) {
    var w = (format === '58mm') ? '58mm' : (format === '80mm') ? '80mm' : (format === '88mm') ? '88mm' : '210mm';
    var css = '@page{margin:4mm}' +
      'body{font-family:"IBM Plex Sans Arabic",Arial,sans-serif;margin:0;padding:6px;width:' + w + ';direction:rtl;font-size:' + (format === 'a4' ? '12px' : '11px') + ';color:#111}' +
      'h1{font-size:15px;text-align:center;margin:2px 0 6px} .c{text-align:center} .muted{color:#555;font-size:10px;text-align:center}' +
      'table{width:100%;border-collapse:collapse;margin-top:6px;table-layout:fixed} th,td{border:1px solid #444;padding:3px;font-size:' + (format === 'a4' ? '11px' : '10px') + ';word-wrap:break-word;vertical-align:top}' +
      '.chk{display:inline-block;width:12px;height:12px;border:1px solid #000} .note{border:1px dashed #777;padding:4px;margin-top:6px;min-height:34px;font-size:10px}' +
      '.qr{text-align:center;margin:6px 0} .qr img{width:110px;height:110px} .row2{display:flex;justify-content:space-between;gap:6px;font-size:10px;margin:2px 0}';
    var rows = (its || []).map(function (it, i) {
      return '<tr><td style="width:18px;text-align:center">' + (i + 1) + '</td><td>' + esc(it.name) + (it.notes ? '<div style="font-size:9px;color:#555">' + esc(it.notes) + '</div>' : '') + '</td><td style="width:38px;text-align:center">' + esc(it.qty) + '</td><td style="width:44px">' + esc(unitLbl(it.unit)) + '</td><td style="width:22px;text-align:center"><span class="chk"></span></td><td style="width:60px"></td></tr>';
    }).join('');
    var qrData = 'HEETLAK|' + o.id + '|' + (o.store_name || '') + '|' + (o.handover_mode || 'pickup');
    return '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>HEETLAK ' + esc(o.id) + '</title><style>' + css + '</style></head><body>' +
      '<h1>' + esc(L('قائمة تجهيز', 'Picking list')) + '</h1>' +
      '<div class="muted">' + esc(L('قائمة تجهيز وليست فاتورة بيع نهائية', 'Picking list — not a final sales invoice')) + '</div>' +
      '<div class="qr"><img src="' + qrUrl(qrData) + '" alt="QR"><div style="font-size:10px" dir="ltr">' + esc(o.id) + '</div></div>' +
      '<div class="row2"><span><b>' + esc(L('المتجر', 'Store')) + ':</b> ' + esc(o.store_name || '') + '</span><span><b>' + esc(L('الطلب', 'Order')) + ':</b> <span dir="ltr">' + esc(o.id) + '</span></span></div>' +
      '<div class="row2"><span><b>' + esc(L('التاريخ', 'Date')) + ':</b> ' + esc(new Date().toLocaleString()) + '</span><span><b>' + esc(L('العميل', 'Customer')) + ':</b> ' + esc(o.customer_name || '') + (o.customer_phone ? ' · ' + esc(o.customer_phone) : '') + '</span></div>' +
      (o.address_text ? '<div class="row2"><span><b>' + esc(L('العنوان', 'Address')) + ':</b> ' + esc(o.address_text) + '</span></div>' : '') +
      (o.note ? '<div class="row2"><span><b>' + esc(L('ملاحظات العميل', 'Customer notes')) + ':</b> ' + esc(o.note) + '</span></div>' : '') +
      '<table><thead><tr><th>#</th><th>' + esc(L('الصنف', 'Item')) + '</th><th>' + esc(L('الكمية', 'Qty')) + '</th><th>' + esc(L('الوحدة', 'Unit')) + '</th><th>' + esc(L('✓', '✓')) + '</th><th>' + esc(L('ناقص/بديل', 'Missing/Substitute')) + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="note">' + esc(L('ملاحظات العامل', 'Worker notes')) + ':</div>' +
      (o.estimated_subtotal ? '<div class="row2"><span><b>' + esc(L('الإجمالي التقديري', 'Estimated subtotal')) + ':</b> ' + esc(o.estimated_subtotal) + ' ' + esc(L('د.ل', 'LYD')) + ' — ' + esc(L('تقديري وليس فاتورة نهائية', 'estimate, not a final invoice')) + '</span></div>' : '') +
      '<div class="note">' + esc(L('مراجعة الكاشير', 'Cashier review')) + ':</div>' +
      '<div class="muted" style="margin-top:6px">' + esc(L('عامل التجهيز يستلم هذه الورقة فقط — الكاشير وحده يحدّث النظام.', 'The picker receives this paper only — the cashier is the only one who updates the system.')) + '</div>' +
      '</body></html>';
  }
  X.msPrint = function (v) {
    var parts = String(v).split(':'); var id = parts[0], format = parts[1] || '80mm';
    var d = S.merchantSmart;
    if (!d.detail || d.detail.order.id !== id) { loadDetail(id, true).then(function () { X.msPrint(id + ':' + format); }); return; }
    var o = d.detail.order || {}; var its = d.detail.items || [];
    act(id, 'print', { format: format }).then(function (r) {
      if (!r) return;
      var wnd = window.open('', '_blank');
      if (!wnd) { S.merchantSmart.err = L('اسمح بالنوافذ المنبثقة للطباعة.', 'Allow pop-ups to print.'); render(); return; }
      wnd.document.open(); wnd.document.write(printTemplate(format, o, its)); wnd.document.close();
      setTimeout(function () { try { wnd.focus(); wnd.print(); } catch (e) {} }, 700);
    });
  };
  X.msAction = function (v) {
    var parts = String(v).split('|'); var id = parts[0], action = parts[1];
    if (action === 'accept') {
      var prep = prompt(L('وقت التجهيز بالدقائق', 'Prep time in minutes'), '20');
      return act(id, 'accept', { prep_time_min: prep ? Math.round(Number(prep)) : undefined });
    }
    if (action === 'reject') {
      var reason = prompt(L('سبب الرفض', 'Rejection reason'));
      if (reason === null) return;
      return act(id, 'reject', { reason: reason || '' });
    }
    if (action === 'estimate') {
      var estEl = document.getElementById('msEst');
      var tot = estEl && estEl.value !== '' ? Math.round(Number(estEl.value)) : 0;
      if (!tot || tot < 1) { S.merchantSmart.err = errMsg({ code: 'bad_total' }); render(); return; }
      return act(id, 'estimate', { total: tot });
    }
    if (action === 'confirm-handover') {
      var code = prompt(L('رمز الاستلام من العميل', 'Pickup code from the customer'));
      if (code === null) return;
      return act(id, 'confirm-handover', { code: code || '' });
    }
    return act(id, action, {});
  };
  X.msEstimate = function (id) {
    var el = document.getElementById('msEst'); var tot = el && el.value !== '' ? Math.round(Number(el.value)) : 0;
    if (!tot || tot < 1) { S.merchantSmart.err = errMsg({ code: 'bad_total' }); render(); return; }
    act(id, 'estimate', { total: tot });
  };
  X.msMsg = function (id) {
    var el = document.getElementById('msChatInput'); var body = el ? el.value : '';
    if (!body.trim()) return;
    act(id, 'message', { body: body.trim() }).then(function () { var e2 = document.getElementById('msChatInput'); if (e2) e2.value = ''; });
  };
  X.msItemSave = function (v) {
    var parts = String(v).split(':'); var oid = parts[0], iid = parts[1];
    var av = document.querySelector('[data-ms-avail="' + iid + '"]');
    var pr = document.querySelector('[data-ms-price="' + iid + '"]');
    var qt = document.querySelector('[data-ms-qty="' + iid + '"]');
    var body = { item_id: iid, status: av ? av.value : 'found' };
    if (pr && pr.value !== '') body.actual_price = Math.round(Number(pr.value) || 0);
    if (qt && qt.value !== '') body.actual_qty = Number(qt.value) || 0;
    act(oid, 'review-item', body);
  };
  X.msQuoteFinal = function (oid) {
    var d = S.merchantSmart;
    var its = (d.detail && d.detail.items) || [];
    var items = its.map(function (it) {
      var av = document.querySelector('[data-ms-avail="' + it.id + '"]');
      var pr = document.querySelector('[data-ms-price="' + it.id + '"]');
      var qt = document.querySelector('[data-ms-qty="' + it.id + '"]');
      var o = { id: it.id };
      if (av) o.status = av.value;
      if (pr && pr.value !== '') o.actual_price = Math.round(Number(pr.value) || 0);
      if (qt && qt.value !== '') o.actual_qty = Number(qt.value) || 0;
      return o;
    });
    var ft = numVal('msFinalTotal', null);
    var body = { items: items, delivery_fee: numVal('msDf', 0), service_fee: numVal('msSf', 0), discount: numVal('msDisc', 0) };
    if (ft != null) body.final_total = ft;
    act(oid, 'quote', body);
  };
  X.msQuote = X.msQuoteFinal;

  setInterval(function () {
    if (document.hidden || !P_() || DB.me === 'u0') return;
    if (!['m', 'r', 'p', 'h'].includes(S.role)) return;
    if (!S.s || S.s.n !== 'rm') return;
    loadList(true);
    if (S.merchantSmart.detailId) loadDetail(S.merchantSmart.detailId, true);
  }, 25000);
})();
