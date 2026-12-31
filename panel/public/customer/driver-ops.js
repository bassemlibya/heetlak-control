/* ===== HEETLAK — Driver operations (server-backed): availability + delivery OTP =====
 * Loaded after smart-shopper.js. Keeps the existing driver tab and prepends a
 * server-backed delivery section: online/offline status, assigned orders,
 * order progress (from order-timeline.js, adapted from Enatega MIT) and
 * server-verified delivery code. The driver never sees the code in the API.
 */
(function () {
  'use strict';
  var P_ = function () { return typeof API_BASE !== 'undefined' && API_BASE; };
  var ST = {
    pending: ['قيد المراجعة', 'Pending', 'w'],
    confirmed: ['تم القبول', 'Confirmed', 'w'],
    preparing: ['قيد التجهيز', 'Preparing', 'w'],
    out_for_delivery: ['في الطريق', 'Out for delivery', 'w'],
    delivered: ['تم التسليم', 'Delivered', 'ok'],
    cancelled: ['ملغى', 'Cancelled', 'e']
  };
  S.drvOps = S.drvOps || { orders: null, loaded: false, loading: false, enabled: true, err: '', msg: '', msgType: 'ok', busy: null, avail: null, availLoading: false, otp: {} };
  function stLbl(s) {
    var x = ST[s] || [s, s, 'w'];
    return { text: L(x[0], x[1]), cls: x[2] };
  }
  function errMsg(e) {
    var c = (e && (e.code || e.message)) || 'network';
    var M = {
      unauthorized: ['سجّل الدخول كمندوب لعرض مهامك.', 'Sign in as a driver to see your tasks.'],
      forbidden: ['هذا القسم متاح للمناديب المعتمدين فقط.', 'This section is available to approved drivers only.'],
      not_found: ['الطلب غير موجود أو غير مسند إليك.', 'Order not found or not assigned to you.'],
      invalid_transition: ['لا يمكن تسليم الطلب في حالته الحالية.', 'The order cannot be delivered in its current state.'],
      bad_otp: ['رمز التسليم غير صحيح. اطلب الرمز من العميل.', 'Incorrect delivery code. Ask the customer for the code.'],
      otp_locked: ['محاولات كثيرة. حاول بعد 10 دقائق.', 'Too many attempts. Try again in 10 minutes.'],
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
  function timelineHtml(status) {
    if (typeof OrderTimeline === 'undefined' || !OrderTimeline || !OrderTimeline.progress) return '';
    var pr = OrderTimeline.progress(status);
    var dots = pr.steps.map(function (step, i) {
      var on = i <= pr.safeIndex && !pr.cancelled;
      var active = i === pr.safeIndex;
      return '<span style="display:flex;align-items:center;gap:4px;font-size:11px;opacity:' + (on ? '1' : '.45') + ';font-weight:' + (active ? '700' : '400') + '">' +
        '<span class="ib ' + (active ? 't' : 's') + '" style="width:20px;height:20px;border-radius:50%">' + ic(step.icon, 11) + '</span></span>';
    }).join('');
    var lab = pr.cancelled ? L('ملغى', 'Cancelled') : L(pr.steps[pr.safeIndex].ar, pr.steps[pr.safeIndex].en);
    return '<div style="display:flex;align-items:center;gap:6px;margin-top:6px"><div class="row" style="gap:4px;flex:1">' + dots + '</div><span class="muted" style="font-size:11px">' + esc(lab) + '</span></div>';
  }

  function loadAvail() {
    if (!P_() || DB.me === 'u0' || S.drvOps.availLoading) return Promise.resolve();
    S.drvOps.availLoading = true;
    return authFetch('/api/driver/availability', { method: 'GET' }).then(function (r) {
      S.drvOps.avail = r || { status: 'offline', available: false };
    }).catch(function () {
      S.drvOps.avail = null;
    }).then(function () { S.drvOps.availLoading = false; });
  }
  function trackBox(o) {
    var dLat = o.delivery_lat, dLng = o.delivery_lng, sLat = o.store_lat, sLng = o.store_lng;
    return '<div style="margin-top:8px"><div class="muted" style="font-size:12px;margin-bottom:4px">' + esc(L('مسار الطريق إلى العميل', 'Route to the customer')) + '</div>' +
      '<div data-hl-track="driver" data-order="' + esc(o.id) + '" data-dest-lat="' + (dLat != null ? esc(dLat) : '') + '" data-dest-lng="' + (dLng != null ? esc(dLng) : '') + '" data-store-lat="' + (sLat != null ? esc(sLat) : '') + '" data-store-lng="' + (sLng != null ? esc(sLng) : '') + '" style="height:220px;border-radius:14px;overflow:hidden;background:var(--tint);position:relative"></div>' +
      '<div data-hl-info="driver" data-order="' + esc(o.id) + '" style="margin-top:6px"></div></div>';
  }
  function loadOrders(force, quiet) {
    if (!P_() || DB.me === 'u0') return Promise.resolve();
    if (S.drvOps.loading) return Promise.resolve();
    if (S.drvOps.loaded && !force) return Promise.resolve();
    S.drvOps.loading = true;
    return authFetch('/api/driver/orders', { method: 'GET' }).then(function (r) {
      S.drvOps.orders = (r && r.orders) || [];
      S.drvOps.loaded = true; S.drvOps.enabled = true; S.drvOps.err = '';
    }).catch(function (e) {
      var c = (e && (e.code || e.message)) || '';
      if (c === 'forbidden' || c === 'unauthorized') { S.drvOps.enabled = false; S.drvOps.loaded = true; S.drvOps.orders = []; }
      else S.drvOps.err = errMsg(e);
    }).then(function () {
      S.drvOps.loading = false;
      var sig = JSON.stringify(S.drvOps.orders);
      var changed = sig !== S.drvOps.sig; S.drvOps.sig = sig;
      if ((!quiet || changed) && S.role === 'k' && S.s && S.s.n === 'rj') { try { render(); } catch (e) {} }
    });
  }
  function renderOps() {
    var d = S.drvOps;
    var avail = d.avail || { status: 'offline', available: false };
    var online = avail.status === 'available';
    var h = '<div style="margin-bottom:12px">' +
      '<div class="row" style="margin-bottom:8px"><h1 style="font-size:22px;margin:0" class="sp">' + esc(L('توصيلاتي', 'My deliveries')) + '</h1>' +
      '<button class="chip" data-a="doRefresh" aria-label="refresh">' + ic('list', 15) + '</button></div>' +
      '<div class="card" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<span class="muted sp">' + esc(L('حالة الاستقبال', 'Availability')) + '</span>' +
      '<button class="chip ' + (online ? 'on' : '') + '" data-a="doAvail:available">' + ic('check', 14) + ' ' + esc(L('متاح', 'Online')) + '</button>' +
      '<button class="chip ' + (!online ? 'on' : '') + '" data-a="doAvail:offline">' + esc(L('غير متاح', 'Offline')) + '</button></div>' +
      banner(d.msg, d.msgType) + (d.err ? banner(d.err, 'err') : '');
    if (!d.loaded && d.loading) {
      h += '<div class="muted" style="padding:12px">' + esc(L('جاري تحميل التوصيلات…', 'Loading deliveries…')) + '</div>';
    } else if (d.enabled && d.orders && d.orders.length) {
      var rows = d.orders.filter(function (o) { return o.status !== 'cancelled'; }).slice(0, 20);
      if (!rows.length) h += '<div class="muted" style="padding:12px">' + esc(L('لا توصيلات مسندة إليك حالياً.', 'No deliveries assigned to you yet.')) + '</div>';
      rows.forEach(function (o) {
        var lab = stLbl(o.status);
        var out = o.status === 'out_for_delivery';
        var otpVal = d.otp[o.id] || '';
        var busy = d.busy === o.id;
        h += '<div class="card" style="display:flex;flex-direction:column;gap:4px">' +
          '<div class="row"><b class="sp" dir="ltr">#' + esc(o.id) + '</b><span class="bd ' + lab.cls + '">' + esc(lab.text) + '</span></div>' +
          '<div class="muted">' + esc(o.store_name || '') + ' · ' + esc(String(o.total || 0)) + ' ' + esc(L('د.ل', 'LYD')) + '</div>' +
          (o.address_text ? '<div class="muted">' + ic('user', 13) + ' ' + esc(o.address_text) + '</div>' : '') +
          timelineHtml(o.status) +
          (out ? trackBox(o) : '') +
          (out ? '<div class="in" style="margin-top:6px"><input id="doOtp_' + esc(o.id) + '" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="' + esc(L('رمز التسليم من العميل', 'Delivery code from customer')) + '" value="' + esc(otpVal) + '" data-do-otp="' + esc(o.id) + '"></div>' +
            '<button class="btn p" data-a="doDeliver:' + esc(o.id) + '"' + (busy ? ' disabled' : '') + '>' + ic('check', 18) + ' ' + esc(busy ? L('جاري التأكيد…', 'Confirming…') : L('تأكيد التسليم', 'Confirm delivery')) + '</button>' : '') +
          '</div>';
      });
    } else if (d.err) {
      h += '';
    } else {
      h += '<div class="muted" style="padding:12px">' + esc(L('لا توجد توصيلات من الخادم الآن. المهام المحلية تظهر أدناه.', 'No server deliveries right now. Local jobs appear below.')) + '</div>';
    }
    h += '</div>';
    return h;
  }

  var oldRj = V.rj;
  V.rj = function () {
    var html = oldRj ? oldRj() : '';
    if (S.role !== 'k' || !P_() || DB.me === 'u0') return html;
    if (!S.drvOps.loaded && !S.drvOps.loading) loadOrders(false);
    if (S.drvOps.avail === null && !S.drvOps.availLoading) loadAvail();
    if (!S.drvOps.enabled) return html;
    return renderOps() + html;
  };

  X.doRefresh = function () {
    S.drvOps.err = '';
    loadAvail();
    loadOrders(true).then(function () { try { render(); } catch (e) {} });
  };
  X.doAvail = async function (v) {
    if (S.drvOps.busy) return;
    var status = v === 'available' ? 'available' : 'offline';
    S.drvOps.busy = 'avail'; S.drvOps.msg = ''; S.drvOps.err = ''; render();
    try {
      var r = await authFetch('/api/driver/availability', { method: 'POST', body: JSON.stringify({ status: status }) });
      S.drvOps.avail = r || { status: status, available: status === 'available' };
      S.drvOps.msg = status === 'available' ? L('أنت الآن متاح لاستقبال المهام.', 'You are now online for tasks.') : L('أنت الآن غير متاح.', 'You are now offline.');
      S.drvOps.msgType = 'ok';
    } catch (e) {
      S.drvOps.err = errMsg(e); S.drvOps.msgType = 'err';
    }
    S.drvOps.busy = null; render();
  };
  X.doDeliver = async function (id) {
    if (S.drvOps.busy) return;
    var el = document.getElementById('doOtp_' + id);
    var code = ((el && el.value) || S.drvOps.otp[id] || '').replace(/[^0-9]/g, '');
    S.drvOps.msg = ''; S.drvOps.err = '';
    if (!code) { S.drvOps.err = L('أدخل رمز التسليم الذي يظهر لدى العميل.', 'Enter the delivery code shown to the customer.'); render(); return; }
    S.drvOps.busy = id; render();
    try {
      await authFetch('/api/driver/orders/' + encodeURIComponent(id) + '/deliver', { method: 'POST', body: JSON.stringify({ otp: code }) });
      S.drvOps.busy = null;
      delete S.drvOps.otp[id];
      S.drvOps.msg = L('تم تسليم الطلب بنجاح.', 'Order delivered successfully.');
      S.drvOps.msgType = 'ok';
      try { if (typeof playSound === 'function') playSound('order_delivered'); } catch (e) {}
      await loadOrders(true);
      render();
    } catch (e) {
      S.drvOps.busy = null;
      S.drvOps.err = errMsg(e); S.drvOps.msgType = 'err';
      render();
    }
  };

  var appEl = document.getElementById('app');
  if (appEl) {
    appEl.addEventListener('input', function (e) {
      var id = e.target && e.target.dataset && e.target.dataset.doOtp;
      if (id) S.drvOps.otp[id] = e.target.value;
    });
  }

  setInterval(function () {
    if (document.hidden || !P_() || S.role !== 'k' || DB.me === 'u0') return;
    if (!S.s || S.s.n !== 'rj') return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    loadOrders(true, true);
  }, 15000);
})();
