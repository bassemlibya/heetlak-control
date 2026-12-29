'use strict';
/* HEETLAK CONTROL — dashboard, orders, order detail, payments */

function timelineHtml(o, s) {
  const ev = [];
  if (s.readyAt) ev.push([s.readyAt, L('جاهز للاستلام', 'Ready for pickup'), null]);
  if (s.assignedAt) ev.push([s.assignedAt, L('قبول المندوب للمهمة', 'Courier accepted'), null]);
  if (s.arrive) ev.push([s.arrive.at, L('وصول المندوب للنشاط', 'Courier arrived'), s.arrive]);
  if (s.pickup) ev.push([s.pickup.at, L('استلام الطلب من النشاط', 'Order picked up'), s.pickup]);
  if (s.delivery) ev.push([s.delivery.at, L('تم التسليم — إغلاق الطلب', 'Delivered — order closed'), s.delivery]);
  if (!ev.length) return `<div class="muted" style="font-size:13px">${L('لم تبدأ مراحل التنفيذ بعد.', 'No delivery steps yet.')}</div>`;
  return `<div class="timeline">${ev.map((e) => `<div class="tl-item done"><span class="tl-dot"></span><div class="tl-body"><div class="tl-title">${esc(e[1])}${e[2] ? `<span class="pill ${e[2].source === 'gps' ? 'ok' : 'warn'}">${e[2].source === 'gps' ? 'GPS' : L('تقديري', 'est.')}</span>` : ''}</div><div class="tl-time num" dir="ltr">${fmtDT(e[0])}</div></div></div>`).join('')}</div>`;
}

function geoLine(label, ev) {
  if (!ev) return '';
  const ind = ev.indicators || [];
  return `<div class="geo-block">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(label)}</b><span class="muted num" dir="ltr" style="font-size:11.5px">${fmtDT(ev.at)}</span></div>
    <div class="muted" style="font-size:12px">${ev.source === 'gps' ? 'GPS' : L('تقديري', 'estimated')}${ev.acc != null ? ` · ±${Math.round(ev.acc)} m` : ''}${ev.dist != null ? ` · ${ev.dist} m` : ''}${ind.length ? '' : ` · ${ev.inRange === false ? L('خارج النطاق', 'out of range') : L('داخل النطاق', 'in range')}`}</div>
    <div class="geo-coords">${ev.lat != null ? (+ev.lat).toFixed(5) + ', ' + (+ev.lng).toFixed(5) : '—'}</div>
    ${ind.length ? flagsHtml(ind) : ''}
  </div>`;
}
function geosHtml(o, s) {
  const html = geoLine(L('وصول المندوب', 'Courier arrival'), s.arrive) + geoLine(L('الاستلام', 'Pickup'), s.pickup) + geoLine(L('التسليم', 'Delivery'), s.delivery);
  return html || `<div class="muted">${L('لا مواقع مسجلة', 'No locations recorded')}</div>`;
}

function ordersTable(rows, opts = {}) {
  if (!rows.length) return `<div class="empty">${icon('receipt', 34)}<span>${L('لا توجد طلبات', 'No orders')}</span></div>`;
  const showActions = !!opts.actions;
  return `<div class="table-wrap"><table class="tbl"><thead><tr>
    <th>${L('الطلب', 'Order')}</th><th>${L('العميل', 'Customer')}</th><th>${L('النشاط', 'Business')}</th><th>${L('المندوب', 'Courier')}</th><th>${L('الإجمالي', 'Total')}</th><th>${L('الحالة', 'Status')}</th><th>${L('الدفع', 'Payment')}</th>${showActions ? '<th></th>' : ''}
  </tr></thead><tbody>${rows.map((o) => {
    const s0 = o.subs[0] || {};
    const st = orderStatus(o);
    const b = biz(s0.bizId);
    const c = acc(o.customerId);
    const ps = paySt(o.ps);
    const search = [o.id, accName(c), c && c.phone, bizName(b), b && b.en, s0.courierId ? accName(courierOf(s0)) : '', payMethod(o.pay), st.text].join(' ').toLowerCase();
    return `<tr class="clickable" data-act="openOrder" data-arg="${esc(o.id)}" data-search="${esc(search)}" tabindex="0">
      <td><b class="num" dir="ltr">#${esc(o.id)}</b><span class="sub num">${fmtDT(o.ts)}</span></td>
      <td>${esc(accName(c))}</td>
      <td><div class="row">${bizTile(s0.bizId, 30)}<span>${esc(bizName(b))}</span></div></td>
      <td>${s0.courierId ? esc(accName(courierOf(s0))) : '<span class="muted">—</span>'}</td>
      <td class="num strong" dir="ltr">${money(o.total)}</td>
      <td><span class="pill ${st.cls}">${esc(st.text)}</span></td>
      <td><span class="pill ${ps.cls}">${esc(ps.text)}</span></td>
      ${showActions ? `<td><div class="cell-actions">${o.rcv === 'pending' ? `<button class="btn sm ok" data-act="verifyReceipt" data-arg="${esc(o.id)}">${L('اعتماد الإيصال', 'Verify receipt')}</button>` : ''}${o.ps === 'paid' ? `<button class="btn sm danger" data-act="refund" data-arg="${esc(o.id)}">${L('استرداد', 'Refund')}</button>` : ''}</div></td>` : ''}
    </tr>`;
  }).join('')}</tbody></table></div>`;
}

function attentionItems() {
  const st = D();
  const items = [];
  st.orders.forEach((o) => o.subs.forEach((s) => {
    const f = s.flags || [];
    const gf = f.filter(isGeoFlag), lf = f.filter((x) => LATE_KEYS.includes(x));
    if (gf.length || lf.length) {
      items.push({
        ts: s.deliveredAt || s.readyAt || o.ts,
        title: L(`طلب #${o.id} · ${bizName(biz(s.bizId))}`, `Order #${o.id} · ${bizName(biz(s.bizId))}`),
        desc: [...gf, ...lf].map((x) => (FLAGS[x] ? L(FLAGS[x][0], FLAGS[x][1]) : x)).join(' · '),
        hash: '#/orders/' + o.id, cls: gf.length ? 'err' : 'warn', ic: gf.length ? 'pin' : 'clock',
      });
    }
  }));
  st.trust.reports.filter((r) => r.status === 'open' || r.status === 'under_review').forEach((r) => items.push({
    ts: r.ts, title: L(`بلاغ: ${reportType(r.type)} · #${r.orderId}`, `Report: ${reportType(r.type)} · #${r.orderId}`),
    desc: L('بانتظار مراجعة الإدارة', 'Waiting for admin review'), hash: '#/trust/reports', cls: 'warn', ic: 'alert',
  }));
  st.trust.cases.filter((c) => c.status !== 'decided').forEach((c) => items.push({
    ts: c.openedAt, title: L(`نزاع #${c.orderId}`, `Dispute #${c.orderId}`),
    desc: c.status === 'appealed' ? L('اعتراض بانتظار المراجعة', 'Appeal pending review') : L('بانتظار قرار الإدارة', 'Waiting for an admin decision'),
    hash: '#/trust/cases/' + c.id, cls: 'err', ic: 'scale',
  }));
  return items.sort((a, b) => b.ts - a.ts);
}

function attentionCard(limit) {
  const items = attentionItems().slice(0, limit || 6);
  if (!items.length) return `<div class="empty">${icon('check', 30)}<span>${L('لا عناصر تحتاج انتباهك الآن', 'Nothing needs your attention now')}</span></div>`;
  return `<div class="list-gap">${items.map((it) => `<a class="row" href="${it.hash}" style="gap:10px;padding:9px 10px;border-radius:12px;background:var(--surface-2);color:inherit">
    <span class="kpi-ic ${it.cls === 'err' ? 'err' : 'warn'}" style="width:34px;height:34px;border-radius:10px">${icon(it.ic, 17)}</span>
    <span style="flex:1;min-width:0"><b style="font-size:13.5px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.title)}</b><span class="muted" style="font-size:12px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.desc)}</span></span>
    <span class="muted num" style="font-size:11px;white-space:nowrap" dir="ltr">${fmtD(it.ts)}</span>
  </a>`).join('')}</div>`;
}

function kpiCard(icName, icCls, value, label, sub) {
  return `<div class="card kpi"><div class="kpi-top"><span class="kpi-ic ${icCls || ''}">${icon(icName, 19)}</span></div><div>
    <div class="kpi-val">${value}</div><div class="kpi-label">${esc(label)}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
  </div></div>`;
}

function pageDashboard() {
  const st = D();
  const k = computeStats();
  const admin = S.admin || {};
  const hour = new Date().getHours();
  const greet = hour < 12 ? L('صباح الخير', 'Good morning') : L('مساء الخير', 'Good evening');
  const days = last7();
  const max = Math.max(1, ...days.map((d) => d.count));
  const recent = st.orders.slice().sort((a, b) => b.ts - a.ts).slice(0, 5);
  const statusKeys = [['new', 'warn', L('جديد', 'New')], ['prep', 'warn', L('قيد التجهيز', 'Preparing')], ['transit', 'info', L('في الطريق', 'On the way')], ['done', 'ok', L('تم التسليم', 'Delivered')]];
  const statusRows = statusKeys.map(([key, cls, label]) => ({ key, cls, label, count: st.orders.filter((o) => orderStatus(o).key === key).length }));
  const totalOrders = Math.max(1, st.orders.length);
  const rev7 = days.reduce((a, d) => a + d.revenue, 0);
  return `<div class="page-head"><div class="grow"><h2>${greet}، ${esc(admin.name || '')}</h2><p>${L('هذه صورة سريعة لحركة الطلبات والثقة والتسليم.', 'A quick picture of orders, trust and delivery.')}</p></div><a class="btn outline" href="#/orders">${icon('receipt', 17)} ${L('كل الطلبات', 'All orders')}</a></div>
  <div class="grid g4">
    ${kpiCard('receipt', '', `${st.orders.length}`, L('إجمالي الطلبات', 'Total orders'), `${L('نشطة', 'Active')}: <b>${k.active}</b> · ${L('مسلّمة', 'Delivered')}: <b>${k.delivered}</b>`)}
    ${kpiCard('card', 'ok', money(k.gmv), L('إجمالي المبيعات (GMV)', 'Gross merchandise value'), `${L('آخر 7 أيام', 'Last 7 days')}: <b>${money(rev7)}</b>`)}
    ${kpiCard('store', 'info', money(k.commission), L('عمولات المنصة', 'Platform commission'), `${L('من الطلبات المسلّمة', 'From delivered orders')}`)}
    ${kpiCard('bike', 'warn', money(k.payouts), L('مستحقات المناديب', 'Courier payouts'), k.held ? `${L('محتجز بقرار إداري', 'Held by admin decision')}: <b>${money(k.held)}</b>` : `${L('لا مبالغ محتجزة', 'No held amounts')}`)}
  </div>
  <div class="grid g4">
    ${kpiCard('check', 'ok', `${k.delivered}`, L('طلبات مسلّمة', 'Delivered orders'), `${L('التسليم في الوقت', 'On-time delivery')}: <b>${k.onTimePct}%</b>`)}
    ${kpiCard('star', 'warn', k.ratings.length ? k.avg.toFixed(1) + ' / 5' : '—', L('متوسط تقييم المناديب', 'Avg courier rating'), `${k.ratings.length} ${L('تقييم', 'ratings')}`)}
    ${kpiCard('alert', k.openReports ? 'err' : 'ok', `${k.openReports}`, L('بلاغات مفتوحة', 'Open reports'), `${L('تحتاج مراجعة', 'Need review')}`)}
    ${kpiCard('scale', k.openCases ? 'err' : 'ok', `${k.openCases}`, L('نزاعات تحتاج قرارًا', 'Disputes awaiting decision'), `${L('طلبات مراجعة محتوى', 'Content reviews')}: <b>${k.pendingReviews}</b>`)}
  </div>
  <div class="split">
    <div class="card">
      <div class="card-head"><h3>${L('الطلبات في آخر 7 أيام', 'Orders in the last 7 days')}</h3><span class="muted">${L('عدد الطلبات يوميًا', 'Orders per day')}</span></div>
      <div class="chart">${days.map((d) => `<div class="bar-col ${d.today ? 'today' : ''}" title="${esc(fmtD(Date.now()) + ' · ' + money(d.revenue))}">
        <span class="bar-val num">${d.count}</span>
        <div class="bar-track"><div class="bar" style="height:${Math.max(4, Math.round((d.count / max) * 100))}%"></div></div>
        <span class="bar-label">${esc(d.today ? L('اليوم', 'Today') : d.label)}</span>
      </div>`).join('')}</div>
      <div class="legend-row"><span><i style="background:var(--pri)"></i>${L('طلبات اليوم', 'Orders')}</span><span><i style="background:#D98C1F"></i>${L('اليوم الحالي', 'Current day')}</span><span>${L('إجمالي الأسبوع', 'Week total')}: <b class="num">${days.reduce((a, d) => a + d.count, 0)}</b></span></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>${L('يحتاج انتباهك', 'Needs your attention')}</h3><span class="spacer"></span><a class="muted" style="font-size:12.5px" href="#/trust/overview">${L('الكل', 'All')}</a></div>
      ${attentionCard(6)}
    </div>
  </div>
  <div class="grid g2">
    <div class="card">
      <div class="card-head"><h3>${L('توزيع حالات الطلبات', 'Order status breakdown')}</h3></div>
      <div class="kv">${statusRows.map((r) => `<div><div class="row" style="justify-content:space-between;font-size:13px"><span><span class="pill ${r.cls}">${esc(r.label)}</span></span><b class="num">${r.count}</b></div><div style="height:6px;background:var(--line-2);border-radius:99px;overflow:hidden;margin-top:6px"><div style="height:100%;width:${Math.round((r.count / totalOrders) * 100)}%;background:var(--pri);border-radius:99px"></div></div></div>`).join('')}</div>
      <div class="note" style="margin-top:14px">${icon('shield', 15)}<span>${L('الإشارات للمراجعة فقط. لا تُنشئ عقوبة أو خصمًا تلقائيًا.', 'Flags are for review only. They never create a penalty or deduction automatically.')}</span></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>${L('أحدث الطلبات', 'Recent orders')}</h3><span class="spacer"></span><a class="muted" style="font-size:12.5px" href="#/orders">${L('عرض الكل', 'View all')}</a></div>
      ${ordersTable(recent)}
    </div>
  </div>`;
}

function pageOrders(sub) {
  if (sub) {
    const o = order(sub);
    if (!o) return `<div>${backLink('#/orders', L('كل الطلبات', 'All orders'))}</div>${notFoundView(L('الطلب غير موجود', 'Order not found'))}`;
    return orderDetail(o);
  }
  const f = S.ui.ordersFilter;
  const all = D().orders.slice().sort((a, b) => b.ts - a.ts);
  const counts = { all: all.length, new: 0, prep: 0, transit: 0, done: 0 };
  all.forEach((o) => counts[orderStatus(o).key]++);
  const rows = all.filter((o) => f === 'all' || orderStatus(o).key === f);
  const chip = (key, label) => `<button class="chip ${f === key ? 'on' : ''}" data-act="ordersFilter" data-arg="${key}">${esc(label)}<span class="cnt num">${counts[key] || 0}</span></button>`;
  return `<div class="page-head"><div class="grow"><h2>${L('الطلبات', 'Orders')}</h2><p>${L('كل الطلبات مع الحالة والدفع والتفاصيل الكاملة.', 'All orders with status, payment and full details.')}</p></div></div>
  <div class="card">
    <div class="toolbar" style="margin-bottom:12px">
      <div class="chips">${chip('all', L('الكل', 'All'))}${chip('new', L('جديد', 'New'))}${chip('prep', L('قيد التجهيز', 'Preparing'))}${chip('transit', L('في الطريق', 'On the way'))}${chip('done', L('تم التسليم', 'Delivered'))}</div>
      <div class="search">${icon('search', 17)}<input type="search" placeholder="${esc(L('ابحث برقم الطلب، العميل، النشاط…', 'Search order, customer, business…'))}" data-table-search aria-label="${esc(L('بحث', 'Search'))}"></div>
    </div>
    ${ordersTable(rows)}
  </div>`;
}

function subCard(o, s, i) {
  const st = D();
  const rating = st.trust.ratings.find((r) => r.orderId === o.id && (r.sub === i || r.sub == null));
  const cases = st.trust.cases.filter((c) => c.orderId === o.id && c.sub === i);
  const sst = subStatus(s.st);
  const bt = BIZ_TYPES[s.bizTy] || ['', s.bizTy || ''];
  return `<div class="card flat" style="background:var(--surface-2)">
    <div class="row wrap" style="justify-content:space-between;margin-bottom:10px">
      <div class="row">${bizTile(s.bizId, 38)}<div><b>${esc(bizName(biz(s.bizId)))}</b><div class="muted" style="font-size:12px">${esc(L(bt[0], bt[1]))}</div></div></div>
      <span class="pill ${sst.cls}">${esc(sst.text)}</span>
    </div>
    <div class="kv">
      ${s.lines.map((l) => `<div class="kv-row"><span>${esc(L(l.ar, l.en))} <span class="num">×${l.q}</span></span><span class="num">${money(l.q * l.price)}</span></div>`).join('')}
      <div class="kv-row"><span>${L('قيمة الأصناف', 'Items')}</span><span class="num">${money(s.subTotal)}</span></div>
      <div class="kv-row"><span>${L('رسوم التوصيل', 'Delivery fee')}</span><span class="num">${money(s.fee)}</span></div>
      <div class="kv-row"><span>${L('حصة المندوب', 'Courier share')} (${st.settings.ccut}%)</span><span class="num">${money(Math.round((s.fee * st.settings.ccut) / 100))}</span></div>
    </div>
    <div class="muted" style="font-size:12.5px;margin:12px 0 6px"><b>${L('المندوب', 'Courier')}:</b> ${esc(courierName(s))}</div>
    ${flagsHtml(s.flags)}
    ${(s.arrive || s.pickup || s.delivery) ? `<div class="card flat" style="margin-top:10px;padding:12px"><div class="tl-title" style="margin-bottom:8px">${L('تسلسل الأحداث', 'Event timeline')}</div>${timelineHtml(o, s)}</div>` : ''}
    ${(s.arrive || s.pickup || s.delivery) ? `<div class="card flat" style="margin-top:10px;padding:12px"><div class="tl-title" style="margin-bottom:6px">${L('المواقع ودقة GPS', 'Locations and GPS accuracy')}</div>${geosHtml(o, s)}${(s.track || []).length ? `<div class="muted" style="font-size:12px;margin-top:8px">${L('نقاط التتبع', 'Track points')}: <span class="num">${s.track.length}</span> · ${L('آخر تحديث', 'last update')} <span class="num" dir="ltr">${fmtDT(s.track[s.track.length - 1].at)}</span></div>` : ''}</div>` : ''}
    ${rating ? `<div class="card flat" style="margin-top:10px;padding:12px"><div class="row wrap"><b style="font-size:13px">${L('تقييم العميل للمندوب', 'Customer rating of courier')}</b>${starsHtml(rating.stars)}<span class="muted num">${rating.stars}/5</span></div><div class="muted" style="font-size:12px;margin-top:4px">${L('السرعة', 'Speed')} ${rating.speed || '—'} · ${L('التعامل', 'Courtesy')} ${rating.care || '—'} · ${L('المحافظة', 'Care')} ${rating.handling || '—'}</div>${rating.comment ? `<p style="font-size:13px;margin-top:6px">${esc(rating.comment)}</p>` : ''}</div>` : ''}
    <div class="row wrap" style="margin-top:12px">${cases.length ? cases.map((c) => `<a class="btn sm outline" href="#/trust/cases/${esc(c.id)}">${icon('scale', 15)} ${L('ملف النزاع', 'Dispute file')} · ${esc(caseSt(c.status).text)}</a>`).join('') : `<button class="btn sm outline" data-act="openCase" data-arg="${esc(o.id)}|${i}">${icon('scale', 15)} ${L('فتح مراجعة / نزاع', 'Open review / dispute')}</button>`}</div>
  </div>`;
}

function orderDetail(o) {
  const st = D();
  const customer = acc(o.customerId);
  const ost = orderStatus(o);
  const ps = paySt(o.ps);
  const items = o.subs.reduce((a, s) => a + s.subTotal, 0);
  const fees = o.subs.reduce((a, s) => a + s.fee, 0);
  const svc = o.total - items - fees;
  const reports = st.trust.reports.filter((r) => r.orderId === o.id);
  const cases = st.trust.cases.filter((c) => c.orderId === o.id);
  return `<div>${backLink('#/orders', L('كل الطلبات', 'All orders'))}</div>
  <div class="page-head"><div class="grow"><h2>${L('الطلب', 'Order')} <span class="num" dir="ltr">#${esc(o.id)}</span></h2><p>${fmtDT(o.ts)} · ${esc(cityName(o.city))}${o.area ? ' · ' + esc(o.area) : ''}</p></div><div class="chips"><span class="pill ${ost.cls}">${esc(ost.text)}</span>${pill(ps.cls, ps.text)}${o.rcv === 'pending' ? pill('warn', L('إيصال بانتظار الاعتماد', 'Receipt awaiting approval')) : ''}</div></div>
  <div class="split">
    <div class="stack">
      ${o.subs.map((s, i) => subCard(o, s, i)).join('')}
      ${reports.length ? `<div class="card"><div class="card-head"><h3>${L('البلاغات المرتبطة', 'Related reports')}</h3><a class="spacer"></a><a class="muted" style="font-size:12.5px" href="#/trust/reports">${L('إدارة البلاغات', 'Manage reports')}</a></div><div class="list-gap">${reports.map((r) => `<div class="row wrap" style="justify-content:space-between"><span><b>${esc(reportType(r.type))}</b>${r.details ? `<span class="muted" style="display:block;font-size:12.5px">${esc(r.details)}</span>` : ''}</span><span class="pill ${reportSt(r.status).cls}">${esc(reportSt(r.status).text)}</span></div>`).join('')}</div></div>` : ''}
      ${cases.length ? `<div class="card"><div class="card-head"><h3>${L('النزاعات المرتبطة', 'Related disputes')}</h3></div><div class="list-gap">${cases.map((c) => `<a class="row wrap" href="#/trust/cases/${esc(c.id)}" style="justify-content:space-between;color:inherit"><span><b>${L('نزاع', 'Dispute')} <span class="num" dir="ltr">#${esc(c.orderId)}</span></b>${c.decision ? `<span class="muted" style="display:block;font-size:12.5px">${esc(outcomeInfo(c.decision.outcome).text)}</span>` : `<span class="muted" style="display:block;font-size:12.5px">${L('بانتظار القرار', 'Waiting for decision')}</span>`}</span><span class="pill ${caseSt(c.status).cls}">${esc(caseSt(c.status).text)}</span></a>`).join('')}</div></div>` : ''}
    </div>
    <div class="stack">
      <div class="card"><div class="card-head"><h3>${L('العميل والموقع', 'Customer and location')}</h3></div><div class="kv">
        <div class="kv-row"><span>${L('العميل', 'Customer')}</span><span>${esc(accName(customer))}</span></div>
        <div class="kv-row"><span>${L('الهاتف', 'Phone')}</span><span class="num" dir="ltr">${esc(customer && customer.phone ? customer.phone : '—')}</span></div>
        <div class="kv-row"><span>${L('المدينة', 'City')}</span><span>${esc(cityName(o.city))}</span></div>
        <div class="kv-row"><span>${L('المنطقة', 'Area')}</span><span>${esc(o.area || '—')}</span></div>
        <div class="kv-row"><span>${L('العنوان', 'Address')}</span><span>${esc(o.address || '—')}</span></div>
      </div></div>
      <div class="card"><div class="card-head"><h3>${L('الدفع', 'Payment')}</h3></div><div class="kv">
        <div class="kv-row"><span>${L('الطريقة', 'Method')}</span><span>${esc(payMethod(o.pay))}</span></div>
        <div class="kv-row"><span>${L('الحالة', 'Status')}</span><span class="pill ${ps.cls}">${esc(ps.text)}</span></div>
        <div class="kv-row"><span>${L('قيمة الأصناف', 'Items')}</span><span class="num">${money(items)}</span></div>
        <div class="kv-row"><span>${L('التوصيل', 'Delivery')}</span><span class="num">${money(fees)}</span></div>
        ${svc ? `<div class="kv-row"><span>${L('رسوم الخدمة', 'Service fee')}</span><span class="num">${money(svc)}</span></div>` : ''}
        <div class="kv-row total"><span>${L('الإجمالي', 'Total')}</span><span class="num">${money(o.total)}</span></div>
      </div>
      ${o.rcv === 'pending' ? `<button class="btn primary" style="width:100%;margin-top:12px" data-act="verifyReceipt" data-arg="${esc(o.id)}">${icon('check', 17)} ${L('اعتماد إيصال التحويل', 'Verify transfer receipt')}</button>` : ''}
      ${o.ps === 'paid' ? `<button class="btn danger" style="width:100%;margin-top:12px" data-act="refund" data-arg="${esc(o.id)}">${icon('card', 17)} ${L('استرداد المبلغ', 'Refund payment')}</button>` : ''}
      ${o.ps === 'refunded' ? `<div class="note" style="margin-top:12px">${icon('info', 15)}<span>${L('تم استرداد مبلغ هذا الطلب.', 'This order was refunded.')}</span></div>` : ''}
      </div>
      <div class="card"><div class="card-head"><h3>HEETLAK TRUST</h3></div>
        <p class="muted" style="font-size:12.5px">${L('إشارات الموقع والتوقيت للمراجعة فقط، ولا تُنشئ عقوبة تلقائية. أي قرار إداري يحتاج ملاحظة موثقة ويُسجَّل في السجل المركزي.', 'Location and timing flags are for review only and never create automatic penalties. Any admin decision needs a written note and is recorded in the central log.')}</p>
        <a class="btn outline" style="width:100%;margin-top:10px" href="#/trust/audit">${icon('link', 16)} ${L('عرض سجل التدقيق', 'View audit log')}</a>
      </div>
    </div>
  </div>`;
}

function pagePaymentCenter() {
  const st = D();
  const methods = Array.isArray(st.settings.payment_methods) ? st.settings.payment_methods : ['cash','bank','wallet'];
  const all = ['cash','bank','wallet'];
  return `<div class="page-head"><div class="grow"><h2>${L('مركز الدفع', 'Payment center')}</h2><p>${L('إدارة طرق الدفع المفعلة', 'Manage enabled payment methods')}</p></div></div>
  <div class="card"><div class="card-head"><h3>${L('طرق الدفع', 'Payment methods')}</h3></div>
  <div class="list-gap">${all.map((m)=>`<div class="row wrap" style="justify-content:space-between"><span>${esc(m)}</span><button class="btn sm ${methods.includes(m)?'ok':'outline'}" data-act="togglePayMethod" data-arg="${esc(m)}">${methods.includes(m)?L('مفعل','Enabled'):L('معطل','Disabled')}</button></div>`).join('')}</div></div>`;
}

function pagePayments() {
  const st = D();
  const paid = st.orders.filter((o) => o.ps === 'paid');
  const refunded = st.orders.filter((o) => o.ps === 'refunded');
  const pendingRc = st.orders.filter((o) => o.rcv === 'pending');
  const sum = (list) => list.reduce((a, o) => a + o.total, 0);
  return `<div class="page-head"><div class="grow"><h2>${L('المدفوعات', 'Payments')}</h2><p>${L('اعتماد إيصالات التحويل وتسجيل الاسترداد.', 'Verify transfer receipts and issue refunds.')}</p></div></div>
  <div class="grid g3">
    ${kpiCard('card', 'ok', money(sum(paid)), L('مدفوعات مؤكدة', 'Confirmed payments'), `${paid.length} ${L('طلب', 'orders')}`)}
    ${kpiCard('alert', pendingRc.length ? 'warn' : '', `${pendingRc.length}`, L('إيصالات بانتظار الاعتماد', 'Receipts awaiting approval'), pendingRc.length ? money(sum(pendingRc)) : L('لا إيصالات معلّقة', 'None pending'))}
    ${kpiCard('refresh', '', money(sum(refunded)), L('مبالغ مستردة', 'Refunded amounts'), `${refunded.length} ${L('طلب', 'orders')}`)}
  </div>
  <div class="card">
    <div class="card-head"><h3>${L('سجل مدفوعات الطلبات', 'Order payments')}</h3><span class="muted">${L('اضغط على أي طلب لعرض تفاصيله', 'Select an order for full details')}</span></div>
    ${ordersTable(st.orders.slice().sort((a, b) => b.ts - a.ts), { actions: true })}
  </div>`;
}
