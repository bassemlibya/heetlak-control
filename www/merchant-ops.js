/* ===== HEETLAK — Merchant operations (server-backed): live order queue =====
 * Loaded after smart-shopper.js / driver-ops.js. Prepends the merchant's real
 * server orders to the merchant tab. Actions call /api/merchant/orders/:id/:action;
 * the server enforces staff permissions and valid transitions.
 */
(function () {
  'use strict';
  var P_ = function () { return typeof API_BASE !== 'undefined' && API_BASE; };
  var ST = {
    pending: ['جديد', 'New', 'w'],
    confirmed: ['تم القبول', 'Confirmed', 'w'],
    preparing: ['قيد التجهيز', 'Preparing', 'w'],
    out_for_delivery: ['في الطريق', 'Out for delivery', 'w'],
    delivered: ['تم التسليم', 'Delivered', 'ok'],
    cancelled: ['ملغى', 'Cancelled', 'e']
  };
  S.merchantOps = S.merchantOps || { orders: null, loaded: false, loading: false, enabled: true, err: '', msg: '', msgType: 'ok', busy: null, fp: '' };
  function stLbl(s) {
    var x = ST[s] || [s, s, 'w'];
    return { text: L(x[0], x[1]), cls: x[2] };
  }
  function errMsg(e) {
    var c = (e && (e.code || e.message)) || 'network';
    var M = {
      unauthorized: ['سجّل الدخول لحساب التاجر لعرض الطلبات.', 'Sign in as a merchant to see orders.'],
      forbidden: ['ليس لديك صلاحية لهذا الإجراء.', 'You do not have permission for this action.'],
      not_found: ['الطلب غير موجود ضمن نشاطك.', 'The order is not in your business.'],
      invalid_transition: ['تغيّرت حالة الطلب. حدّث القائمة.', 'The order state changed. Refresh the list.'],
      order_locked: ['الطلب مغلق ولا يمكن تعديله.', 'The order is closed and cannot be changed.'],
      reason_required: ['سبب الرفض مطلوب.', 'A rejection reason is required.'],
      network: ['تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.', 'Could not reach the server. Check your connection and try again.']
    };
    var x = M[c];
    return x ? L(x[0], x[1]) : L('تعذّر إتمام العملية', 'Could not complete the action');
  }
  function banner(text, type) {
    if (!text) return '';
    var ok = type !== 'err';
    return '<div class="acmsg ' + (ok ? 'ok' : 'err') + '" style="margin-bottom:4px">' + ic(ok ? 'check' : 'alert', 18) + '<span class="sp">' + esc(text) + '</span></div>';
  }
  function loadOrders(force) {
    if (!P_() || DB.me === 'u0') return Promise.resolve();
    if (S.merchantOps.loading) return Promise.resolve();
    if (S.merchantOps.loaded && !force) return Promise.resolve();
    S.merchantOps.loading = true;
    return authFetch('/api/merchant/orders?queue=active&limit=50', { method: 'GET' }).then(function (r) {
      var list = (r && r.orders) || [];
      var fp = list.map(function (o) { return o.id + ':' + o.status; }).join(',');
      var changed = fp !== S.merchantOps.fp;
      S.merchantOps.orders = list; S.merchantOps.fp = fp; S.merchantOps.loaded = true; S.merchantOps.enabled = true; S.merchantOps.err = '';
      S.merchantOps._changed = changed;
    }).catch(function (e) {
      var c = (e && (e.code || e.message)) || '';
      if (c === 'forbidden' || c === 'unauthorized') { S.merchantOps.enabled = false; S.merchantOps.loaded = true; S.merchantOps.orders = []; }
      else S.merchantOps.err = errMsg(e);
    }).then(function () {
      S.merchantOps.loading = false;
      if (['m', 'r', 'p', 'h'].indexOf(S.role) >= 0 && S.s && S.s.n === 'rm') { try { render(); } catch (e) {} }
    });
  }
  function renderOps() {
    var d = S.merchantOps;
    if (!d.enabled) return '';
    var h = '<div style="margin-bottom:12px"><div class="row" style="margin-bottom:8px"><h2 style="font-size:18px;margin:0" class="sp">' + esc(L('طلبات المتجر المباشرة', 'Live store orders')) + '</h2>' +
      '<button class="chip" data-a="moRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>' +
      banner(d.msg, d.msgType) + (d.err ? banner(d.err, 'err') : '');
    if (!d.loaded && d.loading) {
      h += '<div class="muted" style="padding:8px">' + esc(L('جاري تحميل الطلبات…', 'Loading orders…')) + '</div>';
    } else if (d.orders && d.orders.length) {
      d.orders.slice(0, 30).forEach(function (o) {
        var lab = stLbl(o.status);
        var busy = d.busy === o.id;
        var act = '';
        if (o.status === 'pending') {
          act = '<button class="btn p" data-a="moAct:' + esc(o.id) + '|accept"' + (busy ? ' disabled' : '') + '>' + ic('check', 16) + ' ' + esc(L('قبول', 'Accept')) + '</button>' +
            '<button class="btn d" data-a="moAct:' + esc(o.id) + '|reject"' + (busy ? ' disabled' : '') + '>' + esc(L('رفض', 'Reject')) + '</button>';
        } else if (o.status === 'confirmed') {
          act = '<button class="btn p" data-a="moAct:' + esc(o.id) + '|prepare"' + (busy ? ' disabled' : '') + '>' + ic('bag', 16) + ' ' + esc(L('بدء التجهيز', 'Start preparing')) + '</button>';
        } else if (o.status === 'preparing') {
          act = '<button class="btn p" data-a="moAct:' + esc(o.id) + '|out"' + (busy ? ' disabled' : '') + '>' + ic('bike', 16) + ' ' + esc(L('جاهز للاستلام', 'Ready for pickup')) + '</button>';
        } else if (o.status === 'out_for_delivery') {
          act = '<div class="muted">' + ic('bike', 14) + ' ' + esc(L('مع المندوب', 'With the courier')) + '</div>';
        }
        h += '<div class="card" style="display:flex;flex-direction:column;gap:4px">' +
          '<div class="row"><b class="sp" dir="ltr">#' + esc(o.id) + '</b><span class="bd ' + lab.cls + '">' + esc(lab.text) + '</span></div>' +
          '<div class="muted">' + esc(o.customer_name || '') + (o.address_text ? ' · ' + esc(o.address_text) : '') + '</div>' +
          '<div class="muted">' + esc(String(o.total || 0)) + ' ' + esc(L('د.ل', 'LYD')) + ' · ' + esc((o.payment_method || '')) + '</div>' +
          (act ? '<div class="row" style="gap:8px;margin-top:4px">' + act + '</div>' : '') + '</div>';
      });
    } else {
      h += '<div class="muted" style="padding:8px">' + esc(L('لا طلبات مباشرة الآن.', 'No live orders right now.')) + '</div>';
    }
    h += '</div>';
    return h;
  }

  var oldRm = V.rm;
  V.rm = function () {
    var html = oldRm ? oldRm() : '';
    if (['m', 'r', 'p', 'h'].indexOf(S.role) < 0 || !P_() || DB.me === 'u0') return html;
    if (!S.merchantOps.loaded && !S.merchantOps.loading) loadOrders(false);
    if (!S.merchantOps.enabled) return html;
    return renderOps() + html;
  };

  X.moRefresh = function () {
    S.merchantOps.err = '';
    loadOrders(true).then(function () { try { render(); } catch (e) {} });
  };
  X.moAct = async function (v) {
    if (S.merchantOps.busy) return;
    var parts = String(v || '').split('|');
    var id = parts[0], action = parts[1];
    if (!id || ['accept', 'reject', 'prepare', 'out'].indexOf(action) < 0) return;
    S.merchantOps.busy = id; S.merchantOps.msg = ''; S.merchantOps.err = ''; render();
    try {
      var body = action === 'reject' ? { reason: L('رفض من التاجر', 'Rejected by merchant') } : {};
      await authFetch('/api/merchant/orders/' + encodeURIComponent(id) + '/' + action, { method: 'POST', body: JSON.stringify(body) });
      S.merchantOps.busy = null;
      S.merchantOps.msg = L('تم تحديث الطلب.', 'Order updated.');
      S.merchantOps.msgType = 'ok';
      try { if (typeof playSound === 'function') playSound('order_accepted'); } catch (e) {}
      await loadOrders(true);
      render();
    } catch (e) {
      S.merchantOps.busy = null;
      S.merchantOps.err = errMsg(e); S.merchantOps.msgType = 'err';
      render();
    }
  };

  setInterval(function () {
    if (document.hidden || !P_() || DB.me === 'u0') return;
    if (['m', 'r', 'p', 'h'].indexOf(S.role) < 0) return;
    if (!S.s || S.s.n !== 'rm') return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    loadOrders(true);
  }, 20000);
})();
