'use strict';
const LS = {
  token: 'qd_device_token',
  deviceId: 'qd_device_id',
  lastPrintKey: (orderId) => 'qd_print_key_' + orderId,
};
function apiBase() {
  try { const v = localStorage.getItem('h_api'); if (v) return v.replace(/\/$/, ''); } catch (e) {}
  return '';
}
async function api(method, path, body, tokenOverride) {
  const url = apiBase() + path;
  const headers = { 'content-type': 'application/json' };
  const tok = tokenOverride !== undefined ? tokenOverride : localStorage.getItem(LS.token);
  if (tok) headers.authorization = 'Bearer ' + tok;
  // cookie session for registration (same origin)
  const opts = { method, headers, credentials: 'include' };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}

const state = {
  tab: 'orders',
  deviceToken: localStorage.getItem(LS.token) || '',
  deviceId: localStorage.getItem(LS.deviceId) || '',
  orders: [],
  selectedOrder: null,
  orderDetails: null,
  eventsCursor: null,
  lastEventTs: 0,
  polling: false,
  printHistory: [],
  lastPrintKeyByOrder: {},
};

function $(id){ return document.getElementById(id); }
function toast(msg, kind) {
  const t = document.createElement('div');
  t.className = 'qd-toast ' + (kind || '');
  t.textContent = msg;
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), 4000);
}
function setConn(ok, text) {
  const dot = $('connDot'); const txt = $('connText');
  if (ok) dot.classList.add('ok'); else dot.classList.remove('ok');
  txt.textContent = text || (ok ? 'متصل' : 'غير متصل');
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.qd-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.qd-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tab));
}

document.querySelectorAll('.qd-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

// Registration / activation
$('btnActivate').addEventListener('click', () => {
  const tok = $('devTokenInput').value.trim();
  if (!tok) { toast('أدخل رمز الجهاز', 'err'); return; }
  localStorage.setItem(LS.token, tok);
  state.deviceToken = tok;
  toast('تم حفظ رمز الجهاز', 'ok');
  refreshStatus();
  loadOrders();
  startPolling();
});
$('btnClearDevice').addEventListener('click', () => {
  localStorage.removeItem(LS.token);
  localStorage.removeItem(LS.deviceId);
  state.deviceToken = '';
  state.deviceId = '';
  setConn(false, 'غير متصل');
  toast('تم مسح التفعيل', 'ok');
});
$('btnRegister').addEventListener('click', async () => {
  const biz = $('regBiz').value.trim();
  if (!biz) { toast('business_id مطلوب', 'err'); return; }
  const body = {
    business_id: biz,
    store_id: $('regStore').value.trim() || undefined,
    device_name: $('regName').value.trim() || 'Quick Desk',
    platform: $('regPlatform').value,
  };
  const r = await api('POST', '/api/quickdesk/devices/register', body);
  if (r.status === 200 && r.data.device_token) {
    localStorage.setItem(LS.token, r.data.device_token);
    localStorage.setItem(LS.deviceId, r.data.device_id);
    state.deviceToken = r.data.device_token;
    state.deviceId = r.data.device_id;
    $('regResult').textContent = 'تم التسجيل. device_id=' + r.data.device_id + '\nاحفظ رمز الجهاز في مكان آمن.';
    toast('تم تسجيل الجهاز', 'ok');
    refreshStatus();
    loadOrders();
    startPolling();
  } else {
    $('regResult').textContent = 'فشل: ' + (r.data && r.data.error || r.status);
    toast('فشل التسجيل', 'err');
  }
});

async function heartbeat() {
  if (!state.deviceToken) return { ok: false };
  const r = await api('POST', '/api/quickdesk/devices/heartbeat', { app_version: '1.0.0' });
  if (r.status === 200) {
    setConn(true, 'متصل — أحداث معلّقة: ' + (r.data.pending_events || 0));
    return r.data;
  }
  setConn(false, 'غير متصل (' + r.status + ')');
  return null;
}

async function refreshStatus() {
  const el = $('deviceStatus');
  const tok = state.deviceToken;
  const did = state.deviceId || (localStorage.getItem(LS.deviceId) || '');
  const hb = await heartbeat();
  el.innerHTML = `
    <div class="line"><b>Device ID:</b> ${esc(did || '—')}</div>
    <div class="line"><b>Token:</b> ${tok ? 'محفوظ' : 'غير موجود'}</div>
    <div class="line"><b>الحالة:</b> ${hb ? 'متصل' : 'غير متصل'}</div>
    <div class="line"><b>Server time:</b> ${hb ? new Date(hb.server_time).toLocaleString('ar') : '—'}</div>
    <div class="line"><b> pending events:</b> ${hb ? hb.pending_events : '—'}</div>
  `;
}
$('btnHeartbeat').addEventListener('click', refreshStatus);
$('btnRevokeSelf').addEventListener('click', () => {
  localStorage.removeItem(LS.token);
  localStorage.removeItem(LS.deviceId);
  state.deviceToken = '';
  state.deviceId = '';
  setConn(false, 'تم قطع الاتصال');
  toast('تم قطع الاتصال (محلي)', 'ok');
});

function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

async function loadOrders() {
  if (!state.deviceToken) { $('ordersEmpty').textContent = 'فعّل الجهاز أولاً.'; return; }
  const status = $('statusFilter').value;
  let path = '/api/quickdesk/orders';
  const qs = [];
  if (status) qs.push('status=' + encodeURIComponent(status));
  if (qs.length) path += '?' + qs.join('&');
  const r = await api('GET', path);
  if (r.status !== 200) { toast('فشل تحميل الطلبات: ' + r.status, 'err'); return; }
  state.orders = r.data.orders || [];
  renderOrders();
}
function renderOrders() {
  const q = ($('orderSearch').value || '').toLowerCase();
  const list = $('ordersList');
  const filtered = state.orders.filter(o => {
    const hay = (o.id + ' ' + (o.customer_name || '') + ' ' + (o.customer_phone || '')).toLowerCase();
    return !q || hay.includes(q);
  });
  if (!filtered.length) { $('ordersEmpty').style.display = ''; list.innerHTML = ''; return; }
  $('ordersEmpty').style.display = 'none';
  list.innerHTML = filtered.map(o => `
    <div class="qd-item" data-order="${esc(o.id)}">
      <div class="row">
        <div><b>#${esc(o.id)}</b> <span class="qd-badge">${esc(o.status || '—')}</span></div>
        <div class="qd-muted">${esc(formatDate(o.created_at))}</div>
      </div>
      <div class="row">
        <div>${esc(o.customer_name || 'عميل')}</div>
        <div>العناصر: ${esc(o.items_count || countItems(o))} · الكمية: ${esc(o.total_qty || '—')}</div>
      </div>
      <div class="row">
        <div class="qd-muted">${esc(o.store_id || o.store_business_id || '')}</div>
        <div class="qd-muted">آخر تحديث: ${esc(formatDate(o.updated_at))}</div>
      </div>
    </div>
  `).join('');
  list.querySelectorAll('.qd-item').forEach(el => {
    el.addEventListener('click', () => openOrder(el.dataset.order));
  });
}
function countItems(o){ return o.items_count || (o.items ? o.items.length : 0); }
function formatDate(ts){ if(!ts) return '—'; try { return new Date(Number(ts)).toLocaleString('ar'); } catch(e){ return ts; } }

$('btnRefreshOrders').addEventListener('click', loadOrders);
$('statusFilter').addEventListener('change', loadOrders);
$('orderSearch').addEventListener('input', renderOrders);

async function openOrder(id) {
  if (!state.deviceToken) return;
  const r = await api('GET', '/api/quickdesk/orders/' + encodeURIComponent(id));
  if (r.status !== 200) { toast('فشل تحميل الطلب: ' + r.status, 'err'); return; }
  state.orderDetails = r.data;
  state.selectedOrder = id;
  renderDetails();
  switchTab('details');
  // update print history
  state.printHistory = r.data.prints || [];
  renderPrintHistory();
}
function renderDetails() {
  const d = state.orderDetails;
  if (!d) { $('detailsEmpty').style.display = ''; $('detailsContent').hidden = true; return; }
  const o = d.order || {};
  const items = d.items || [];
  const prints = d.prints || [];
  state.printHistory = prints;
  let html = '';
  html += `<h3>طلب #${esc(o.id)}</h3>`;
  html += `<div class="line"><b>الحالة:</b> ${esc(o.status)}</div>`;
  html += `<div class="line"><b>العميل:</b> ${esc(o.customer_name || '—')}</div>`;
  html += `<div class="line"><b>الهاتف:</b> ${esc(o.customer_phone || '—')}</div>`;
  html += `<div class="line"><b>المتجر:</b> ${esc(o.store_id || o.store_business_id || '—')}</div>`;
  html += `<div class="line"><b>تاريخ الإنشاء:</b> ${esc(formatDate(o.created_at))}</div>`;
  html += `<div class="line"><b>آخر تحديث:</b> ${esc(formatDate(o.updated_at))}</div>`;
  if (o.notes || o.customer_notes) html += `<div class="line"><b>ملاحظات:</b> ${esc(o.notes || o.customer_notes)}</div>`;
  html += `<h3 style="margin-top:12px">العناصر</h3>`;
  html += `<table class="qd-table"><thead><tr><th>المنتج</th><th>الكمية</th><th>الوحدة</th><th>ملاحظات</th></tr></thead><tbody>`;
  for (const it of items) {
    html += `<tr><td>${esc(it.name)}</td><td>${esc(it.qty)}</td><td>${esc(it.unit || '')}</td><td>${esc(it.notes || it.replacement_policy || '')}</td></tr>`;
  }
  html += `</tbody></table>`;
  if (d.quotes && d.quotes.length) {
    html += `<h3 style="margin-top:12px">عروض/أسعار</h3>`;
    for (const q of d.quotes) html += `<div class="line">${esc(JSON.stringify(q))}</div>`;
  }
  if (d.messages && d.messages.length) {
    html += `<h3 style="margin-top:12px">الرسائل</h3>`;
    for (const m of d.messages) html += `<div class="line">${esc(m.text || m.body || JSON.stringify(m))}</div>`;
  }
  html += `<div class="qd-actions" style="margin-top:12px">
    <button id="btnPrintNow" class="qd-btn primary">طباعة الإيصال</button>
    <button id="btnRefreshDetail" class="qd-btn">تحديث</button>
  </div>`;
  $('detailsEmpty').style.display = 'none';
  $('detailsContent').hidden = false;
  $('detailsContent').innerHTML = html;
  const btn = $('btnPrintNow');
  if (btn) btn.addEventListener('click', () => doPrint(o.id));
  const br = $('btnRefreshDetail');
  if (br) br.addEventListener('click', () => openOrder(o.id));
}

// Printing
async function doPrint(orderId) {
  const key = state.lastPrintKeyByOrder[orderId] || ('qd:' + (state.deviceId || 'dev') + ':' + orderId + ':' + Date.now());
  state.lastPrintKeyByOrder[orderId] = key;
  localStorage.setItem(LS.lastPrintKey(orderId), key);
  const r = await api('POST', '/api/quickdesk/orders/' + encodeURIComponent(orderId) + '/print', { format: '80mm', idempotency_key: key });
  if (r.status !== 200) { toast('فشل تسجيل الطباعة: ' + r.status, 'err'); return; }
  const already = r.data.already;
  toast(already ? 'تم تسجيل هذا الإيصال سابقاً (idempotent)' : 'تم تسجيل أمر الطباعة v' + r.data.print_version + ' — تحقق من الطابعة', 'ok');
  // Build receipt
  buildReceipt(orderId);
  // Trigger browser print
  try { window.print(); } catch (e) { toast('تعذر فتح مربع الطباعة', 'err'); }
  // refresh details/history
  openOrder(orderId);
}
function buildReceipt(orderId) {
  const d = state.orderDetails;
  if (!d) return;
  const o = d.order || {};
  const items = d.items || [];
  const el = $('receiptTpl');
  let html = '';
  html += `<div class="center"><h1>HAOMA / HEETLAK</h1></div>`;
  html += `<div class="center">Quick Desk — إيصال تحضير</div>`;
  html += `<div class="center">${esc(formatDate(o.created_at))}</div>`;
  html += `<hr>`;
  html += `<div>رقم الطلب: ${esc(o.id)}</div>`;
  html += `<div>العميل: ${esc(o.customer_name || '—')}</div>`;
  html += `<div>المتجر: ${esc(o.store_id || o.store_business_id || '—')}</div>`;
  html += `<hr>`;
  html += `<table><tbody>`;
  for (const it of items) {
    html += `<tr><td>${esc(it.name)}</td><td style="text-align:left">${esc(it.qty)} ${esc(it.unit || '')}</td></tr>`;
  }
  html += `</tbody></table>`;
  html += `<hr>`;
  html += `<div class="total">الكمية الإجمالية: ${esc(o.total_qty || items.reduce((a,b)=>a+(Number(b.qty)||0),0))}</div>`;
  html += `<div class="center" style="margin-top:8px">شكراً لاستخدامكم HAOMA</div>`;
  el.innerHTML = html;
}
function renderPrintHistory() {
  const el = $('printHistory');
  const prints = state.printHistory || [];
  if (!prints.length) { el.innerHTML = '<div class="qd-empty">لا توجد عمليات طباعة.</div>'; return; }
  el.innerHTML = prints.map(p => `
    <div class="qd-item">
      <div class="row"><div><b>v${esc(p.version)}</b> ${esc(p.format || '')}</div><div class="qd-muted">${esc(formatDate(p.printed_at))}</div></div>
      <div class="row"><div class="qd-muted">بواسطة: ${esc(p.printed_by || '—')}</div><div class="qd-muted">مصدر: ${esc(p.source || '—')}</div></div>
    </div>
  `).join('');
}

// Events / long polling
async function pollEvents() {
  if (state.polling) return;
  state.polling = true;
  while (state.deviceToken) {
    try {
      const params = ['wait=1', 'limit=100'];
      if (state.eventsCursor) params.push('cursor=' + encodeURIComponent(state.eventsCursor));
      else if (state.lastEventTs) params.push('since=' + state.lastEventTs);
      const r = await api('GET', '/api/quickdesk/events?' + params.join('&'));
      if (r.status === 200) {
        setConn(true, 'متصل');
        const evs = r.data.events || [];
        if (evs.length) {
          for (const ev of evs) {
            handleEvent(ev);
            // ack
            try { await api('POST', '/api/quickdesk/events/' + encodeURIComponent(ev.id) + '/ack', {}); } catch (e) {}
          }
          const last = evs[evs.length - 1];
          state.eventsCursor = (r.data.next_cursor || r.data.cursor) || (last.created_at + ':' + last.id);
          state.lastEventTs = last.created_at;
        } else {
          if (r.data.next_cursor || r.data.cursor) state.eventsCursor = r.data.next_cursor || r.data.cursor;
        }
        if (r.data.has_more) continue;
      } else if (r.status === 401) {
        setConn(false, 'غير مصرح (401)');
        await sleep(5000);
      } else {
        setConn(false, 'خطأ ' + r.status);
        await sleep(3000);
      }
    } catch (e) {
      setConn(false, 'خطأ شبكة');
      await sleep(3000);
    }
    await sleep(500);
  }
  state.polling = false;
}
function sleep(ms){ return new Promise(res => setTimeout(res, ms)); }
function handleEvent(ev) {
  if (ev.type === 'order_created') {
    toast('طلب جديد: ' + (ev.order_id || ''), 'ok');
    loadOrders();
    if (Notification && Notification.permission === 'granted') {
      try { new Notification('HAOMA Quick Desk', { body: 'طلب جديد ' + (ev.order_id || '') }); } catch (e) {}
    }
  } else if (ev.type === 'status_changed') {
    toast('تحديث حالة: ' + (ev.order_id || '') + ' → ' + (ev.payload && ev.payload.status), 'ok');
    loadOrders();
    if (state.selectedOrder === ev.order_id) openOrder(ev.order_id);
  } else {
    // generic
    loadOrders();
  }
}
function startPolling() {
  if (!state.deviceToken) return;
  if (!state.polling) pollEvents();
  // request notification permission
  if (window.Notification && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

// init
function init() {
  state.deviceToken = localStorage.getItem(LS.token) || '';
  state.deviceId = localStorage.getItem(LS.deviceId) || '';
  // restore print keys
  // load orders if token
  if (state.deviceToken) {
    setConn(true, 'متصل');
    loadOrders();
    refreshStatus();
    startPolling();
  } else {
    setConn(false, 'غير متصل');
    switchTab('register');
  }
}
init();

// periodic heartbeat
setInterval(() => { if (state.deviceToken) heartbeat(); }, 30000);