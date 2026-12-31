/* ===== HEETLAK — Merchant Smart Shopper (server-backed) ===== */
(function () {
  'use strict';
  var P_ = function () { return typeof API_BASE !== 'undefined' && API_BASE; };
  S.merchantSmart = S.merchantSmart || { orders: null, loaded: false, loading: false, enabled: true, err: '', msg: '', msgType: 'ok', busy: null, detailId: null, detail: null, detailLoading: false };

  function unitLbl(u) {
    var map = { piece:['قطعة','Piece'], pack:['علبة','Pack'], box:['صندوق','Box'], carton:['كرتون','Carton'], bag:['كيس','Bag'], bottle:['قارورة','Bottle'], tray:['طبق','Tray'], kg:['كجم','kg'], gram:['غرام','g'], liter:['لتر','L'], other:['أخرى','Other'] };
    var x = map[u] || [u || '', u || ''];
    return L(x[0], x[1]);
  }
  function errMsg(e) {
    var c = (e && (e.code || e.message)) || 'network';
    var M = { unauthorized: ['سجّل الدخول كتاجر.', 'Sign in as a merchant.'], forbidden: ['لا صلاحية.', 'No permission.'], not_found: ['غير موجود.', 'Not found.'], invalid_transition: ['الحالة تغيرت. حدّث.', 'State changed. Refresh.'], bad_code: ['رمز غير صحيح.', 'Bad code.'], network: ['تعذّر الاتصال.', 'Network error.'] };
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

  var oldRm = V.rm;
  V.rm = function () {
    var html = oldRm ? oldRm() : '';
    if (!P_() || DB.me === 'u0' || !['m','r','p','h'].includes(S.role)) return html;
    if (!S.merchantSmart.loaded && !S.merchantSmart.loading) loadList(false);
    if (!S.merchantSmart.enabled) return html;
    var d = S.merchantSmart;
    var h = '<div style="margin-bottom:12px"><div class="row" style="margin-bottom:8px"><h2 style="font-size:18px;margin:0" class="sp">' + esc(L('المتسوق الذكي','Smart Shopper')) + '</h2><button class="chip" data-a="msReload">' + esc(L('تحديث','Refresh')) + '</button></div>' + (d.msg ? '<div class="acmsg ok"><span class="sp">' + esc(d.msg) + '</span></div>' : '') + (d.err ? '<div class="acmsg err"><span class="sp">' + esc(d.err) + '</span></div>' : '');
    if (d.detailId) {
      if (d.detailLoading || !d.detail) { h += '<div class="card"><span class="spn"></span></div>'; }
      else {
        var o = d.detail.order || {}; var its = d.detail.items || []; var qs = d.detail.quotes || [];
        h += '<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row" style="justify-content:space-between"><b>#' + esc(o.id) + '</b><button class="chip" data-a="msDetailClose">' + esc(L('رجوع','Back')) + '</button></div>';
        h += '<div class="muted">' + esc(o.status || '') + '</div>';
        h += '<div style="white-space:pre-wrap">' + esc(o.list_text || '') + '</div>';
        its.forEach(function (it) {
          var stV = (it.status === 'not_found' || it.status === 'substitute') ? it.status : 'found';
          var priceV = (it.actual_price != null ? it.actual_price : '');
          var qtyV = (it.actual_qty != null ? it.actual_qty : it.qty);
          h += '<div class="card" style="padding:8px;display:flex;flex-direction:column;gap:6px">' +
            '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:13px">' + esc(it.name) + '</b><span class="muted" style="font-size:11px">' + esc(it.qty) + ' ' + esc(unitLbl(it.unit)) + '</span></div>' +
            (it.notes ? '<div class="muted" style="font-size:11px">' + esc(it.notes) + '</div>' : '') +
            (it.image_url ? '<img src="' + esc(it.image_url) + '" alt="" style="max-width:90px;max-height:90px;border-radius:10px;object-fit:cover">' : '') +
            '<div class="row" style="gap:6px;flex-wrap:wrap">' +
              '<select class="f2" data-ms-avail="' + esc(it.id) + '" style="flex:1;min-width:100px">' +
                '<option value="found"' + (stV === 'found' ? ' selected' : '') + '>' + esc(L('متوفر','Available')) + '</option>' +
                '<option value="not_found"' + (stV === 'not_found' ? ' selected' : '') + '>' + esc(L('غير متوفر','Not found')) + '</option>' +
                '<option value="substitute"' + (stV === 'substitute' ? ' selected' : '') + '>' + esc(L('بديل','Substitute')) + '</option>' +
              '</select>' +
              '<input class="num" type="number" min="0" step="1" data-ms-qty="' + esc(it.id) + '" value="' + esc(qtyV) + '" placeholder="' + esc(L('الكمية','Qty')) + '" style="width:66px" aria-label="qty">' +
              '<input class="num" type="number" min="0" step="1" data-ms-price="' + esc(it.id) + '" value="' + esc(priceV) + '" placeholder="' + esc(L('السعر','Price')) + '" style="width:78px" aria-label="price">' +
            '</div>' +
            '<div class="row" style="gap:6px">' +
              '<button class="btn sm" data-a="msItemSave:' + esc(o.id) + ':' + esc(it.id) + '">' + esc(L('حفظ المراجعة','Save review')) + '</button>' +
            '</div></div>';
        });
        if (qs.length) { var q0 = qs[0]; h += '<div class="card" style="padding:8px;background:var(--tint);box-shadow:none"><b>' + esc(L('آخر عرض سعر','Latest quote')) + ' v' + esc(q0.version || 1) + '</b><div class="muted" style="font-size:12px">' + esc(L('الإجمالي','Total')) + ': ' + esc(q0.total) + ' · ' + esc(L('الحالة','Status')) + ': ' + esc(q0.status) + '</div></div>'; }
        h += '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' +
          '<button class="btn sm p" data-a="msAct:' + esc(o.id) + '|accept">' + esc(L('قبول','Accept')) + '</button>' +
          '<button class="btn sm d" data-a="msAct:' + esc(o.id) + '|reject">' + esc(L('رفض','Reject')) + '</button>' +
          '<button class="btn sm p" data-a="msQuote:' + esc(o.id) + '">' + esc(L('إصدار عرض السعر','Issue quote')) + '</button>' +
          '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':a4">' + esc(L('طباعة A4','Print A4')) + '</button>' +
          '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':80">' + esc(L('80mm','80mm')) + '</button>' +
          '<button class="btn sm" data-a="msPrint:' + esc(o.id) + ':88">' + esc(L('88mm','88mm')) + '</button>' +
          '<button class="btn sm" data-a="msAct:' + esc(o.id) + '|picking-start">' + esc(L('بدء التجهيز','Start picking')) + '</button>' +
          '<button class="btn sm" data-a="msAct:' + esc(o.id) + '|basket-returned">' + esc(L('إرجاع السلة','Basket returned')) + '</button>' +
          '<button class="btn sm p" data-a="msAct:' + esc(o.id) + '|ready">' + esc(L('جاهز','Ready')) + '</button>' +
          '<button class="btn sm p" data-a="msAct:' + esc(o.id) + '|confirm-handover">' + esc(L('تأكيد تسليم','Confirm handover')) + '</button>' +
          '</div>';
        h += '</div>';
      }
    } else if (d.orders && d.orders.length) {
      d.orders.slice(0, 50).forEach(function (o) {
        var busy = d.busy === o.id;
        h += '<div class="card" style="display:flex;flex-direction:column;gap:4px">' +
          '<div class="row"><b dir="ltr">#' + esc(o.id) + '</b><span class="muted">' + esc(o.status || '') + '</span></div>' +
          '<div class="muted" style="font-size:12px">' + esc((o.list_text || '').slice(0, 80)) + '</div>' +
          '<button class="chip" style="align-self:flex-start" data-a="msOpen:' + esc(o.id) + '"' + (busy ? ' disabled' : '') + '>' + esc(L('فتح','Open')) + '</button>' +
          '</div>';
      });
    } else if (d.loaded) {
      h += '<div class="muted">' + esc(L('لا طلبات.','No orders.')) + '</div>';
    } else {
      h += '<div class="muted"><span class="spn"></span></div>';
    }
    h += '</div>';
    return h + html;
  };

  X.msReload = function () { S.merchantSmart.err = ''; S.merchantSmart.loaded = false; loadList(true); };
  X.msOpen = function (v) { S.merchantSmart.detailId = v; S.merchantSmart.detail = null; loadDetail(v, true); };
  X.msDetailClose = function () { S.merchantSmart.detailId = null; S.merchantSmart.detail = null; render(); };
  function printTemplate(format, o, its) {
    var w = (format === '80') ? '80mm' : (format === '88') ? '88mm' : '210mm';
    var css = 'body{font-family:Arial,sans-serif;margin:0;padding:8px;width:' + w + ';font-size:' + (format === 'a4' ? '12px' : '11px') + ';}' +
      'h1{font-size:14px;text-align:center;margin:4px 0;} .muted{color:#555;font-size:10px;} table{width:100%;border-collapse:collapse;margin-top:6px;} th,td{border:1px solid #999;padding:3px;font-size:10px;} .chk{display:inline-block;width:12px;height:12px;border:1px solid #000;margin:0 2px;} .phrase{margin-top:8px;font-weight:bold;text-align:center;font-size:11px;} .note{border:1px dashed #999;padding:4px;margin-top:6px;min-height:40px;font-size:10px;}';
    var rows = (its || []).map(function (it, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(it.name) + '</td><td>' + esc(it.qty) + '</td><td>' + esc(unitLbl(it.unit)) + '</td><td style="min-width:70px">' + esc(it.notes || '') + '</td><td><span class="chk"></span></td><td style="min-width:60px"></td></tr>';
    }).join('');
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Picking list</title><style>' + css + '</style></head><body>' +
      '<h1>' + esc(L('قائمة تجهيز','Picking list')) + '</h1>' +
      '<div class="muted">' + esc(L('قائمة تجهيز وليست فاتورة مالية','Picking list, not a financial invoice')) + '</div>' +
      '<div><b>' + esc(L('المتجر','Store')) + ':</b> ' + esc(o.store_name || '') + '</div>' +
      '<div><b>' + esc(L('رقم الطلب','Order')) + ':</b> ' + esc(o.id) + '</div>' +
      '<div><b>' + esc(L('التاريخ','Date')) + ':</b> ' + new Date().toLocaleString() + '</div>' +
      (o.customer_name ? '<div><b>' + esc(L('العميل','Customer')) + ':</b> ' + esc(o.customer_name) + '</div>' : '') +
      (o.note ? '<div><b>' + esc(L('تعليمات العميل','Customer notes')) + ':</b> ' + esc(o.note) + '</div>' : '') +
      '<table><thead><tr><th>#</th><th>' + esc(L('الصنف','Item')) + '</th><th>' + esc(L('الكمية','Qty')) + '</th><th>' + esc(L('الوحدة','Unit')) + '</th><th>' + esc(L('ملاحظات','Notes')) + '</th><th>' + esc(L('مربع','Check')) + '</th><th>' + esc(L('ناقص/بديل','Missing/Substitute')) + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="note">' + esc(L('ملاحظات العامل','Worker notes')) + ':</div>' +
      '<div class="note">' + esc(L('مراجعة التاجر','Merchant review')) + ':</div>' +
      '<div class="phrase">' + esc(L('قائمة تجهيز وليست فاتورة مالية','Picking list, not a financial invoice')) + '</div>' +
      '</body></html>';
  }
  X.msPrint = function (v) {
    var parts = String(v).split(':'); var id = parts[0], format = parts[1] || 'a4';
    var d = S.merchantSmart;
    if (!d.detail || d.detail.order.id !== id) { loadDetail(id, true).then(function () { X.msPrint(id + ':' + format); }); return; }
    var o = d.detail.order || {}; var its = d.detail.items || [];
    act(id, 'print', { format: format }).then(function () {
      var wnd = window.open('', '_blank');
      if (!wnd) return;
      wnd.document.write(printTemplate(format, o, its));
      wnd.document.close();
      setTimeout(function () { wnd.print(); }, 300);
    });
  };
  X.msAct = function (v) {
    var parts = String(v).split('|'); var id = parts[0], action = parts[1];
    if (action === 'accept') { var prep = prompt(L('وقت التجهيز بالدقائق','Prep time in minutes'), '30'); act(id, 'accept', { prep_time_min: prep ? Math.round(Number(prep)) : undefined }); return; }
    if (action === 'ready') { act(id, 'ready', { handover_mode: 'pickup' }); return; }
    if (action === 'confirm-handover') { var code = prompt(L('رمز الاستلام','Pickup code')); act(id, 'confirm-handover', { code: code || '' }); return; }
    if (action === 'reject') { var reason = prompt(L('سبب الرفض','Reason')); act(id, 'reject', { reason: reason || '' }); return; }
    if (action === 'print') { act(id, 'print', { format: 'a4' }).then(function () { window.print(); }); return; }
    act(id, action, {});
  };
  X.msReview = function (v) {
    var parts = String(v).split(':'); var oid = parts[0], itemId = parts[1], status = parts[2];
    act(oid, 'review-item', { item_id: itemId, status: status });
  };
  X.msItemSave = function (v) {
    var parts = String(v).split(':'); var oid = parts[0], iid = parts[1];
    var av = document.querySelector('[data-ms-avail="' + iid + '"]');
    var pr = document.querySelector('[data-ms-price="' + iid + '"]');
    var qt = document.querySelector('[data-ms-qty="' + iid + '"]');
    var body = { item_id: iid, status: av ? av.value : 'found' };
    if (pr && pr.value !== '') body.actual_price = Math.round(Number(pr.value) || 0);
    if (qt && qt.value !== '') body.actual_qty = Number(qt.value) || 1;
    act(oid, 'review-item', body);
  };
  X.msQuote = function (oid) {
    var d = S.merchantSmart;
    var its = (d.detail && d.detail.items) || [];
    var items = its.map(function (it) {
      var av = document.querySelector('[data-ms-avail="' + it.id + '"]');
      var pr = document.querySelector('[data-ms-price="' + it.id + '"]');
      var qt = document.querySelector('[data-ms-qty="' + it.id + '"]');
      var o = { id: it.id };
      if (av) o.status = av.value;
      if (pr && pr.value !== '') o.actual_price = Math.round(Number(pr.value) || 0);
      if (qt && qt.value !== '') o.actual_qty = Number(qt.value) || 1;
      return o;
    });
    act(oid, 'quote', { items: items });
  };

  setInterval(function () {
    if (document.hidden || !P_() || DB.me === 'u0') return;
    if (!['m','r','p','h'].includes(S.role)) return;
    if (!S.s || S.s.n !== 'rm') return;
    loadList(true);
  }, 25000);
})();
