'use strict';
/* HEETLAK CONTROL — Finance & Support views */

function pageFinance() {
  const st = D();
  const stats = computeStats();
  const orders = st.orders || [];
  const delivered = orders.filter((o) => orderStatus(o).key === 'done');
  const active = orders.filter((o) => orderStatus(o).key !== 'done');
  const refunded = orders.filter((o) => o.ps === 'refunded');
  const refundedTotal = refunded.reduce((a, o) => a + (o.total || 0), 0);
  const byMethod = {};
  orders.forEach((o) => { const k = o.pay || 'cash'; byMethod[k] = (byMethod[k] || 0) + (o.total || 0); });
  const byCity = {};
  orders.forEach((o) => {
    (o.subs || []).forEach((s) => {
      const b = biz(s.bizId); if (!b) return;
      byCity[b.city] = (byCity[b.city] || 0) + (s.subTotal || 0);
    });
  });
  const byBiz = {};
  orders.forEach((o) => {
    (o.subs || []).forEach((s) => {
      if (s.st !== 3) return;
      byBiz[s.bizId] = (byBiz[s.bizId] || 0) + (s.subTotal || 0);
    });
  });
  const topBiz = Object.entries(byBiz).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const days = last7();
  const maxRev = Math.max(1, ...days.map((d) => d.revenue));
  return `<div class="page-head"><div class="grow"><h2>${L('المالية', 'Finance')}</h2><p>${L('الإيرادات، العمولات، مستحقات المندوبين، التسويات والاستردادات.', 'Revenue, commissions, courier payouts, settlements and refunds.')}</p></div></div>
  <div class="grid g4" style="margin-bottom:14px">
    <div class="card"><div class="muted" style="font-size:12px">${L('القيمة الإجمالية (GMV)', 'Gross merchandise value')}</div><div class="num" style="font-size:22px;font-weight:700">${money(stats.gmv)}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('عمولة المنصة', 'Platform commission')}</div><div class="num" style="font-size:22px;font-weight:700">${money(stats.commission)}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('مستحقات المندوبين', 'Courier payouts')}</div><div class="num" style="font-size:22px;font-weight:700">${money(stats.payouts)}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('معلّق (hold)', 'Held payouts')}</div><div class="num" style="font-size:22px;font-weight:700">${money(stats.held)}</div></div>
  </div>
  <div class="grid g4" style="margin-bottom:14px">
    <div class="card"><div class="muted" style="font-size:12px">${L('طلبات مسلّمة', 'Delivered orders')}</div><div class="num" style="font-size:22px;font-weight:700">${delivered.length}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('طلبات نشطة', 'Active orders')}</div><div class="num" style="font-size:22px;font-weight:700">${active.length}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('استردادات', 'Refunds')}</div><div class="num" style="font-size:22px;font-weight:700">${refunded.length} · ${money(refundedTotal)}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('متوسط التقييم', 'Average rating')}</div><div class="num" style="font-size:22px;font-weight:700">${stats.avg ? stats.avg.toFixed(2) : '—'}</div></div>
  </div>
  <div class="grid g2">
    <div class="card">
      <div class="card-head"><h3>${L('الإيرادات (آخر 7 أيام)', 'Revenue (last 7 days)')}</h3></div>
      <div class="chart">${days.map((d) => `<div class="bar ${d.today ? 'today' : ''}" style="height:${Math.max(4, Math.round((d.revenue / maxRev) * 100))}%"><span class="tip">${money(d.revenue)}</span></div>`).join('')}</div>
      <div class="chart-labels">${days.map((d) => `<span class="${d.today ? 'today' : ''}">${esc(d.label)}</span>`).join('')}</div>
    </div>
    <div class="card">
      <div class="card-head"><h3>${L('حسب طريقة الدفع', 'By payment method')}</h3></div>
      ${Object.keys(byMethod).length ? Object.entries(byMethod).map(([k, v]) => `<div class="kv-row"><span>${esc(payMethod(k))}</span><span class="num">${money(v)}</span></div>`).join('') : `<div class="empty">${L('لا بيانات', 'No data')}</div>`}
    </div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card">
      <div class="card-head"><h3>${L('حسب المدينة', 'By city')}</h3></div>
      ${Object.keys(byCity).length ? Object.entries(byCity).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="kv-row"><span>${esc(cityName(k))}</span><span class="num">${money(v)}</span></div>`).join('') : `<div class="empty">${L('لا بيانات', 'No data')}</div>`}
    </div>
    <div class="card">
      <div class="card-head"><h3>${L('أفضل الأنشطة (مبيعات مسلّمة)', 'Top businesses (delivered sales)')}</h3></div>
      ${topBiz.length ? topBiz.map(([id, v]) => `<div class="kv-row"><span>${esc(bizName(biz(id)))}</span><span class="num">${money(v)}</span></div>`).join('') : `<div class="empty">${L('لا بيانات', 'No data')}</div>`}
    </div>
  </div>`;
}

function pageSupport() {
  const st = D();
  const reports = (st.trust && st.trust.reports) ? st.trust.reports : [];
  const cases = (st.trust && st.trust.cases) ? st.trust.cases : [];
  const openReports = reports.filter((r) => r.status === 'open' || r.status === 'under_review');
  const openCases = cases.filter((c) => c.status !== 'decided');
  const rRows = openReports.map((r) => `<div class="card" style="display:flex;flex-direction:column;gap:8px">
    <div class="row wrap" style="justify-content:space-between">
      <div><b>#${esc(r.id)}</b> <span class="muted" style="font-size:12px">${esc(reportType(r.type))}${r.orderId ? ' · #' + esc(r.orderId) : ''}</span></div>
      <span class="pill ${reportSt(r.status).cls}">${esc(reportSt(r.status).text)}</span>
    </div>
    <div class="muted" style="font-size:12px">${esc(r.note || '')}</div>
    <div class="row wrap">
      <button class="btn sm outline" data-act="reportStatus" data-arg="${esc(r.id)}|under_review">${L('قيد المراجعة', 'Under review')}</button>
      <button class="btn sm ok" data-act="reportStatus" data-arg="${esc(r.id)}|resolved">${L('تم الحل', 'Resolved')}</button>
      <button class="btn sm danger" data-act="reportStatus" data-arg="${esc(r.id)}|rejected">${L('رفض', 'Reject')}</button>
      ${r.orderId ? `<button class="btn sm outline" data-act="openCase" data-arg="${esc(r.orderId)}|0">${L('فتح نزاع', 'Open dispute')}</button>` : ''}
    </div>
  </div>`).join('');
  const cRows = openCases.map((c) => `<div class="card" style="display:flex;flex-direction:column;gap:8px">
    <div class="row wrap" style="justify-content:space-between">
      <div><b>#${esc(c.id)}</b> <span class="muted" style="font-size:12px">${c.orderId ? 'طلب #' + esc(c.orderId) : ''}</span></div>
      <span class="pill ${caseSt(c.status).cls}">${esc(caseSt(c.status).text)}</span>
    </div>
    <div class="muted" style="font-size:12px">${esc(c.note || '')}</div>
    <div><button class="btn sm primary" data-act="openCase" data-arg="${esc(c.orderId)}|${esc(c.sub)}">${L('فتح', 'Open')}</button></div>
  </div>`).join('');
  return `<div class="page-head"><div class="grow"><h2>${L('الدعم', 'Support')}</h2><p>${L('البلاغات والنزاعات وحالات العملاء.', 'Reports, disputes and customer cases.')}</p></div></div>
  <div class="grid g3" style="margin-bottom:14px">
    <div class="card"><div class="muted" style="font-size:12px">${L('بلاغات مفتوحة', 'Open reports')}</div><div class="num" style="font-size:22px;font-weight:700">${openReports.length}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('نزاعات مفتوحة', 'Open disputes')}</div><div class="num" style="font-size:22px;font-weight:700">${openCases.length}</div></div>
    <div class="card"><div class="muted" style="font-size:12px">${L('إجمالي البلاغات', 'Total reports')}</div><div class="num" style="font-size:22px;font-weight:700">${reports.length}</div></div>
  </div>
  <div class="section-title">${L('البلاغات', 'Reports')} <span class="muted num">${openReports.length}</span></div>
  <div class="grid g2">${rRows || `<div class="card"><div class="empty">${L('لا بلاغات مفتوحة', 'No open reports')}</div></div>`}</div>
  <div class="section-title" style="margin-top:14px">${L('النزاعات', 'Disputes')} <span class="muted num">${openCases.length}</span></div>
  <div class="grid g2">${cRows || `<div class="card"><div class="empty">${L('لا نزاعات مفتوحة', 'No open disputes')}</div></div>`}</div>`;
}

window.pageFinance = pageFinance;
window.pageSupport = pageSupport;