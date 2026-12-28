'use strict';
/* HEETLAK CONTROL — HEETLAK TRUST pages: overview, flags, reports, ratings, cases, audit, case detail */

function trustTabs(active) {
  return `<div class="chips">${TRUST_TABS.map(([k, lb, ic]) => `<a class="chip ${active === k ? 'on' : ''}" href="#/trust/${k}">${icon(ic, 15)} ${esc(L(lb[0], lb[1]))}</a>`).join('')}</div>`;
}

function pageTrust(sub, id) {
  if (sub === 'cases' && id) return caseDetail(id);
  const active = TRUST_TABS.some((t) => t[0] === sub) ? sub : 'overview';
  const k = computeStats();
  let body = '';
  if (active === 'flags') body = trustFlags();
  else if (active === 'reports') body = trustReports();
  else if (active === 'ratings') body = trustRatings(k);
  else if (active === 'cases') body = trustCases();
  else if (active === 'audit') body = trustAudit();
  else body = trustOverview(k);
  return `<div class="page-head"><div class="grow"><h2>HEETLAK TRUST</h2><p>${L('إدارة الثقة والتسليم: البلاغات، النزاعات، التقييمات، الموقع والسجل المركزي.', 'Trust and delivery: reports, disputes, ratings, location and the central log.')}</p></div></div>
  ${trustTabs(active)}${body}`;
}

function subReviewRow({ o, s, i }, opts = {}) {
  const st = D();
  const cs = st.trust.cases.filter((c) => c.orderId === o.id && c.sub === i).sort((a, b) => b.openedAt - a.openedAt)[0];
  const r = st.trust.ratings.find((x) => x.orderId === o.id);
  const sst = subStatus(s.st);
  return `<div class="card">
    <div class="row wrap" style="justify-content:space-between"><b><span class="num" dir="ltr">#${esc(o.id)}</span> · ${esc(bizName(biz(s.bizId)))}</b><span class="pill ${sst.cls}">${esc(sst.text)}</span></div>
    <div class="muted" style="font-size:12.5px;margin:6px 0">${L('المندوب', 'Courier')}: ${esc(courierName(s))} · ${L('الإجمالي', 'Total')}: <span class="num">${money(s.subTotal + s.fee)}</span>${s.deliveredAt ? ` · ${L('أُغلق', 'Closed')}: ${fmtDT(s.deliveredAt)}` : ''}</div>
    ${r ? `<div class="row wrap" style="margin-bottom:6px"><span class="muted" style="font-size:12px">${L('تقييم المندوب', 'Courier rating')}</span>${starsHtml(r.stars, 13)}<span class="muted num" style="font-size:12px">${r.stars}/5</span></div>` : ''}
    ${flagsHtml(s.flags)}
    ${opts.extra || ''}
    ${opts.geo ? `<div class="card flat" style="margin-top:10px;padding:12px;background:var(--surface-2)">${geosHtml(o, s)}</div>` : ''}
    <div class="row wrap" style="margin-top:10px">${cs ? `<a class="btn sm primary" href="#/trust/cases/${esc(cs.id)}">${icon('scale', 15)} ${L('فتح ملف النزاع', 'Open dispute file')} · ${esc(caseSt(cs.status).text)}</a>` : `<button class="btn sm outline" data-act="openCase" data-arg="${esc(o.id)}|${i}">${icon('scale', 15)} ${L('فتح مراجعة', 'Open review')}</button>`}<a class="btn sm ghost" href="#/orders/${esc(o.id)}">${icon('receipt', 15)} ${L('تفاصيل الطلب', 'Order details')}</a></div>
  </div>`;
}

function trustOverview(k) {
  const t = D().settings.trust;
  return `<div class="grid g3">
    ${kpiCard('check', 'ok', `${k.delivered}`, L('طلبات مسلّمة', 'Delivered orders'), `${L('في الوقت', 'On time')}: <b>${k.onTimePct}%</b>`)}
    ${kpiCard('clock', k.late ? 'warn' : '', `${k.late}`, L('طلبات متأخرة', 'Late orders'), `${L('حد التأخير', 'Delay limit')}: <b>${t.delayMin}</b> ${L('دقيقة', 'min')}`)}
    ${kpiCard('pin', k.geoFlags ? 'err' : '', `${k.geoFlags}`, L('إشارات موقع/وقت', 'Location/time flags'), `${L('للمراجعة فقط', 'For review only')}`)}
    ${kpiCard('alert', k.openReports ? 'warn' : '', `${k.openReports}`, L('بلاغات مفتوحة', 'Open reports'), `${L('إجمالي البلاغات', 'All reports')}: <b>${D().trust.reports.length}</b>`)}
    ${kpiCard('star', 'warn', k.ratings.length ? k.avg.toFixed(1) + ' / 5' : '—', L('متوسط تقييم المناديب', 'Avg courier rating'), `${k.ratings.length} ${L('تقييم', 'ratings')}`)}
    ${kpiCard('scale', k.openCases ? 'err' : '', `${k.openCases}`, L('نزاعات تحتاج مراجعة', 'Disputes to review'), `${L('إجمالي النزاعات', 'All disputes')}: <b>${D().trust.cases.length}</b>`)}
  </div>
  <div class="card"><div class="card-head"><h3>${L('يحتاج انتباه الإدارة', 'Needs admin attention')}</h3></div>${attentionCard(8)}
    <div class="note" style="margin-top:14px">${icon('shield', 15)}<span>${L('الإشارات للمراجعة فقط. لا تُنشئ عقوبة ولا خصمًا تلقائيًا، وأي تعليق للمستحقات يحتاج قرارًا إداريًا موثقًا.', 'Flags are for review only. They never create a penalty or deduction automatically, and any payout hold needs a documented admin decision.')}</span></div>
  </div>`;
}

function trustFlags() {
  const rows = computeStats().subs.filter(({ s }) => (s.flags || []).some(isGeoFlag));
  return `<div class="page-head" style="margin-top:-4px"><div class="grow"><h2 style="font-size:17px">${L('الموقع والتوقيت', 'Location & time')}</h2><p>${L('اختلاف GPS وحده ليس دليل مخالفة. كل إشارة تحتاج مراجعة بشرية.', 'A GPS difference alone is not proof of a violation. Every flag needs human review.')}</p></div></div>
  <div class="list-gap">${rows.map((x) => subReviewRow(x, { geo: true, extra: (x.s.track || []).length ? `<div class="muted" style="font-size:12px;margin-top:6px">${L('نقاط التتبع', 'Track points')}: <span class="num">${x.s.track.length}</span> · ${L('آخر تحديث', 'last update')} <span class="num" dir="ltr">${fmtDT(x.s.track[x.s.track.length - 1].at)}</span></div>` : '' })).join('') || `<div class="card"><div class="empty">${icon('pin', 32)}<span>${L('لا إشارات موقع', 'No location flags')}</span></div></div>`}</div>`;
}

function reportCard(r) {
  const o = order(r.orderId);
  const u = acc(r.by);
  const st = reportSt(r.status);
  return `<div class="card">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(reportType(r.type))}</b><span class="pill ${st.cls}">${esc(st.text)}</span></div>
    <div class="muted" style="font-size:12.5px;margin-top:4px"><a class="num" href="#/orders/${esc(r.orderId)}" dir="ltr">#${esc(r.orderId)}</a> · ${fmtDT(r.ts)} · ${esc(u ? accName(u) : r.by)}</div>
    ${r.details ? `<p style="margin-top:8px;font-size:14px">${esc(r.details)}</p>` : ''}
    ${r.updatedAt ? `<div class="muted" style="font-size:12px;margin-top:6px">${L('آخر تحديث', 'Last update')}: ${fmtDT(r.updatedAt)}</div>` : ''}
    <div class="chips" style="margin-top:10px">${['under_review', 'resolved', 'rejected'].map((k) => `<button class="chip ${r.status === k ? 'on' : ''}" data-act="reportStatus" data-arg="${esc(r.id)}|${k}">${esc(reportSt(k).text)}</button>`).join('')}</div>
    <div class="row wrap" style="margin-top:10px"><a class="btn sm outline" href="#/orders/${esc(r.orderId)}">${icon('receipt', 15)} ${L('تفاصيل الطلب', 'Order details')}</a>${o ? `<button class="btn sm outline" data-act="openCase" data-arg="${esc(r.orderId)}|${r.sub || 0}">${icon('scale', 15)} ${L('فتح النزاع المرتبط', 'Open related dispute')}</button>` : ''}</div>
  </div>`;
}

function trustReports() {
  const all = D().trust.reports;
  const f = S.ui.reportFilter;
  const counts = { all: all.length, open: 0, under_review: 0, resolved: 0, rejected: 0 };
  all.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
  const rows = all.filter((r) => f === 'all' || r.status === f);
  const chip = (key, label) => `<button class="chip ${f === key ? 'on' : ''}" data-act="reportFilter" data-arg="${key}">${esc(label)}<span class="cnt num">${counts[key] || 0}</span></button>`;
  return `<div class="card"><div class="chips" style="margin-bottom:12px">${chip('all', L('الكل', 'All'))}${chip('open', L('مفتوح', 'Open'))}${chip('under_review', L('قيد المراجعة', 'Under review'))}${chip('resolved', L('تم الحل', 'Resolved'))}${chip('rejected', L('مرفوض', 'Rejected'))}</div>
    <div class="list-gap">${rows.map(reportCard).join('') || `<div class="empty">${icon('alert', 32)}<span>${L('لا بلاغات', 'No reports')}</span></div>`}</div>
  </div>`;
}

function trustRatings(k) {
  const ratings = k.ratings;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: ratings.filter((r) => r.stars === n).length }));
  const maxc = Math.max(1, ...dist.map((d) => d.count));
  return `<div class="split">
    <div class="card"><div class="card-head"><h3>${L('متوسط التقييم', 'Average rating')}</h3></div>
      <div class="row" style="gap:16px;align-items:flex-end"><div class="kpi-val" style="font-size:38px">${ratings.length ? k.avg.toFixed(1) : '—'}</div><div style="padding-bottom:6px">${starsHtml(Math.round(k.avg), 18)}<div class="muted" style="font-size:12px">${ratings.length} ${L('تقييم', 'ratings')}</div></div></div>
      <div class="kv" style="margin-top:14px">${dist.map((d) => `<div class="row" style="gap:8px"><span class="muted num" style="width:34px">${d.n} ★</span><div style="height:7px;background:var(--line-2);border-radius:99px;overflow:hidden;flex:1"><div style="height:100%;width:${Math.round((d.count / maxc) * 100)}%;background:var(--pri);border-radius:99px"></div></div><span class="muted num" style="width:22px;text-align:end">${d.count}</span></div>`).join('')}</div>
    </div>
    <div class="card"><div class="card-head"><h3>${L('ملاحظة', 'Note')}</h3></div><p class="muted" style="font-size:13px">${L('التقييم يظهر بعد إغلاق الطلب بالتسليم، وهو اختياري ولا يمنع الإغلاق. التقييم هنا للمندوب فقط.', 'Rating appears after delivery closes the order. It is optional and does not block closing. Ratings here are for the courier only.')}</p></div>
  </div>
  <div class="list-gap">${ratings.map((r) => {
    const o = order(r.orderId);
    const s = o ? o.subs[r.sub || 0] : null;
    const c = acc(r.courierId);
    return `<div class="card"><div class="row wrap" style="justify-content:space-between"><div class="row"><b class="num" dir="ltr">#${esc(r.orderId)}</b>${starsHtml(r.stars, 14)}<b class="num">${r.stars}/5</b></div><span class="muted num" style="font-size:12px" dir="ltr">${fmtDT(r.ts)}</span></div>
      <div class="muted" style="font-size:12.5px;margin-top:5px">${esc(c ? accName(c) : s ? courierName(s) : L('المندوب', 'Courier'))} · ${esc(s ? bizName(biz(s.bizId)) : '')}</div>
      <div class="muted" style="font-size:12px;margin-top:4px">${L('السرعة', 'Speed')}: ${r.speed || '—'} · ${L('التعامل', 'Courtesy')}: ${r.care || '—'} · ${L('المحافظة', 'Care')}: ${r.handling || '—'}</div>
      ${r.comment ? `<p style="font-size:13.5px;margin-top:6px">${esc(r.comment)}</p>` : ''}</div>`;
  }).join('') || `<div class="card"><div class="empty">${icon('star', 32)}<span>${L('لا تقييمات بعد', 'No ratings yet')}</span></div></div>`}</div>`;
}

function caseCard(c) {
  const o = order(c.orderId);
  const s = o && o.subs[c.sub];
  const cs = caseSt(c.status);
  const out = c.decision ? outcomeInfo(c.decision.outcome) : null;
  return `<div class="card">
    <div class="row wrap" style="justify-content:space-between"><b>${L('نزاع', 'Dispute')} <span class="num" dir="ltr">#${esc(c.orderId)}</span></b><span class="pill ${cs.cls}">${esc(cs.text)}</span></div>
    <div class="muted" style="font-size:12.5px;margin:6px 0">${s ? esc(bizName(biz(s.bizId))) + ' · ' + esc(courierName(s)) + ' · ' : ''}${fmtDT(c.openedAt)}</div>
    ${out ? `<div class="row wrap"><span class="pill ${out.cls}">${esc(out.text)}</span>${c.decision.note ? `<span class="muted" style="font-size:12.5px">${esc(c.decision.note)}</span>` : ''}</div>` : `<div class="muted" style="font-size:13px">${L('بانتظار قرار الإدارة. لا توجد عقوبات تلقائية.', 'Waiting for an admin decision. No automatic penalties.')}</div>`}
    <div class="row wrap" style="margin-top:10px"><span class="muted" style="font-size:12px">${L('اعتراضات', 'Objections')}: <span class="num">${(c.appeals || []).length}</span></span><span class="spacer"></span><a class="btn sm primary" href="#/trust/cases/${esc(c.id)}">${L('فتح الملف', 'Open file')} ${icon('chev', 15, 'arrow')}</a></div>
  </div>`;
}

function trustCases() {
  const cases = D().trust.cases.slice().sort((a, b) => b.openedAt - a.openedAt);
  return `<div class="list-gap">${cases.map(caseCard).join('') || `<div class="card"><div class="empty">${icon('scale', 32)}<span>${L('لا نزاعات', 'No disputes')}</span></div></div>`}</div>`;
}

function auditEvent(e) {
  const lb = AUDIT_LABELS[e.type] || [e.type, e.type];
  const actor = e.actor === 'system' ? L('النظام', 'System') : acc(e.actor) ? accName(acc(e.actor)) : e.actor;
  const v = e.data && e.data.verification;
  return `<div class="card flat" style="background:var(--surface-2);display:flex;flex-direction:column;gap:5px">
    <div class="row wrap" style="justify-content:space-between"><b style="font-size:13.5px">${esc(L(lb[0], lb[1]))}</b><span class="muted num" style="font-size:11.5px" dir="ltr">${fmtDT(e.ts)}</span></div>
    <div class="muted" style="font-size:12px">${L('الطلب', 'Order')}: ${e.order ? `<a class="num" href="#/orders/${esc(e.order)}" dir="ltr">#${esc(e.order)}</a>` : '—'} · ${L('المنفذ', 'Actor')}: ${esc(actor)}${e.sub != null ? ' · #' + (e.sub + 1) : ''}</div>
    ${v ? `<div class="row wrap" style="gap:6px"><span class="pill ${v.source === 'gps' ? (v.inRange === false ? 'err' : 'ok') : 'warn'}">${v.source === 'gps' ? (v.accuracy != null ? '±' + v.accuracy + ' m' : 'GPS') : L('تقديري', 'estimated')}${v.inRange === false ? ' · ' + L('خارج النطاق', 'out of range') : ''}${v.dist != null ? ' · ' + v.dist + ' m' : ''}</span>${(v.indicators || []).map((k) => (FLAGS[k] ? `<span class="pill ${FLAGS[k][2]}">${esc(L(FLAGS[k][0], FLAGS[k][1]))}</span>` : '')).join('')}</div>` : ''}
    <details><summary class="muted" style="font-size:11px;cursor:pointer" dir="ltr">${esc(e.hash)} · seq ${e.seq}</summary><pre style="white-space:pre-wrap;word-break:break-word;font-size:11px;direction:ltr;text-align:left;margin:6px 0 0;font-family:'Inter',monospace">${esc(JSON.stringify(e.data, null, 1))}</pre></details>
  </div>`;
}

function trustAudit() {
  const st = D();
  const group = S.ui.auditType || 'all';
  const allow = AUDIT_GROUPS[group];
  const all = st.trust.audit.slice().reverse();
  const rows = allow ? all.filter((e) => allow.includes(e.type)) : all;
  const limit = S.ui.auditLimit || 60;
  const shown = rows.slice(0, limit);
  return `<div class="card">
    <div class="row wrap" style="justify-content:space-between;margin-bottom:12px">
      <div class="banner ${S.auditValid ? 'ok' : 'err'}" style="flex:1;min-width:220px">${icon(S.auditValid ? 'check' : 'alert', 19)}<span>${S.auditValid ? L('سجل التدقيق سليم وسلسلة التحقق متطابقة', 'Audit log is intact and the hash chain matches') : L('تحذير: سلسلة سجل التدقيق غير متطابقة', 'Warning: audit chain mismatch')} · <span class="num">${st.trust.audit.length}</span> ${L('حدث', 'events')}</span></div>
      <select class="input" style="max-width:220px" data-ui="auditType" aria-label="${esc(L('تصفية الأحداث', 'Filter events'))}">
        ${[['all', L('كل الأحداث', 'All events')], ['delivery', L('التسليم والطلبات', 'Delivery & orders')], ['reports', L('البلاغات', 'Reports')], ['cases', L('النزاعات والقرارات', 'Disputes & decisions')], ['admin', L('إجراءات الإدارة', 'Admin actions')]].map(([k, lb]) => `<option value="${k}" ${group === k ? 'selected' : ''}>${esc(lb)}</option>`).join('')}
      </select>
    </div>
    <div class="list-gap">${shown.map(auditEvent).join('') || `<div class="empty">${icon('link', 32)}<span>${L('لا أحداث في هذا التصنيف', 'No events in this filter')}</span></div>`}</div>
    ${rows.length > limit ? `<button class="btn outline" style="margin-top:12px;width:100%" data-act="auditMore">${L('عرض المزيد', 'Show more')} (<span class="num">${rows.length - limit}</span>)</button>` : ''}
  </div>
  <div class="note">${icon('shield', 15)}<span>${L('السجل للقراءة فقط: لا توجد واجهة لحذف الأحداث أو تعديلها. كل إجراء إداري يضيف حدثًا جديدًا مرتبطًا ببصمة الحدث السابق.', 'The log is read-only: there is no UI to delete or edit events. Every admin action adds a new event linked to the previous hash.')}</span></div>`;
}

function caseDetail(id) {
  const st = D();
  const c = st.trust.cases.find((x) => x.id === id);
  const back = `<div>${backLink('#/trust/cases', L('النزاعات', 'Disputes'))}</div>`;
  if (!c) return `${back}${notFoundView(L('النزاع غير موجود', 'Dispute not found'))}`;
  const o = order(c.orderId);
  const s = o && o.subs[c.sub];
  if (!o || !s) return `${back}${notFoundView(L('الطلب غير موجود', 'Order not found'))}`;
  if (S.ui.caseFor !== c.id) { S.ui.caseFor = c.id; S.ui.caseOutcome = c.decision ? c.decision.outcome : 'none'; S.ui.caseNote = c.decision ? c.decision.note : ''; S.ui.caseErr = ''; }
  const cs = caseSt(c.status);
  const r = st.trust.ratings.find((x) => x.orderId === o.id);
  const rep = st.trust.reports.filter((x) => x.orderId === o.id && x.sub === c.sub);
  const appeals = (c.appeals || []).slice().reverse();
  const decisions = (c.decisions || []).slice().reverse();
  const auditRel = st.trust.audit.filter((e) => e.order === o.id && (e.sub === c.sub || e.sub == null)).slice(-10).reverse();
  const dec = c.decision;
  return `${back}
  <div class="page-head"><div class="grow"><h2>${L('نزاع / مراجعة', 'Dispute / review')} <span class="num" dir="ltr">#${esc(o.id)}</span></h2><p>${esc(bizName(biz(s.bizId)))} · ${L('المندوب', 'Courier')}: ${esc(courierName(s))} · ${L('الإجمالي', 'Total')}: <span class="num">${money(s.subTotal + s.fee)}</span></p></div><div class="chips"><span class="pill ${cs.cls}">${esc(cs.text)}</span>${s.st === 3 ? `<span class="pill ok">${L('أُغلق بالتسليم', 'Closed on delivery')} · ${fmtDT(s.deliveredAt)}</span>` : ''}</div></div>
  <div class="split">
    <div class="stack">
      <div class="card"><div class="card-head"><h3>${L('ملخص التسليم', 'Delivery summary')}</h3></div>${flagsHtml(s.flags)}
        <div class="row wrap" style="margin-top:8px"><a class="btn sm ghost" href="#/orders/${esc(o.id)}">${icon('receipt', 15)} ${L('تفاصيل الطلب كاملة', 'Full order details')}</a></div>
        <div class="tl-title" style="margin:12px 0 8px">${L('تسلسل الأحداث', 'Event timeline')}</div>${timelineHtml(o, s)}
        <div class="tl-title" style="margin:12px 0 4px">${L('المواقع ودقة GPS', 'Locations and GPS accuracy')}</div>${geosHtml(o, s)}
        ${r ? `<div style="margin-top:12px"><b class="muted" style="font-size:12px">${L('تقييم العميل للمندوب', 'Customer rating of courier')}</b><div class="row wrap" style="margin-top:5px">${starsHtml(r.stars)}<span class="muted num">${r.stars}/5</span></div>${r.comment ? `<p class="muted" style="font-size:13px;margin-top:4px">${esc(r.comment)}</p>` : ''}</div>` : ''}
        ${rep.length ? `<div style="margin-top:12px"><b class="muted" style="font-size:12px">${L('البلاغات المرتبطة', 'Related reports')}</b>${rep.map((x) => `<div class="muted" style="font-size:13px;margin-top:5px">${esc(reportType(x.type))} · ${fmtDT(x.ts)} · ${esc(reportSt(x.status).text)}${x.details ? `<div style="color:var(--text)">${esc(x.details)}</div>` : ''}</div>`).join('')}</div>` : ''}
      </div>
      <div class="card"><div class="card-head"><h3>${L('قرار الإدارة', 'Admin decision')}</h3>${dec ? `<span class="pill ${outcomeInfo(dec.outcome).cls}">${esc(outcomeInfo(dec.outcome).text)}</span>` : ''}</div>
        ${dec ? `<div class="note" style="margin-bottom:12px">${icon('info', 15)}<span>${L('القرار الحالي', 'Current decision')}: ${esc(dec.note)}<br><span class="muted" style="font-size:11.5px">${esc(dec.by || '')} · ${fmtDT(dec.at)} · #${dec.seq || 1}</span></span></div>` : ''}
        <div class="muted" style="font-size:12.5px;margin-bottom:8px">${L('القرار يحتاج ملاحظة موثقة. لا خصم تلقائي، ولكل طرف حق الاعتراض. عند إعادة النظر يُسجَّل قرار جديد دون حذف السابق.', 'A decision needs a written note. No automatic deduction, and every party may object. A revision records a new decision without deleting the old one.')}</div>
        <div class="chips" style="margin-bottom:10px">${OUTCOMES.map(([k, lb]) => `<button class="chip ${S.ui.caseOutcome === k ? 'on' : ''}" data-act="pickOutcome" data-arg="${k}">${esc(L(lb[0], lb[1]))}</button>`).join('')}</div>
        <label class="field"><span>${L('سبب القرار والملاحظات', 'Decision reason and notes')}</span><textarea class="input" data-case-note placeholder="${esc(L('اشرح سبب القرار…', 'Explain the decision…'))}" aria-label="${esc(L('ملاحظات القرار', 'Decision notes'))}">${esc(S.ui.caseNote || '')}</textarea></label>
        ${S.ui.caseErr ? `<div class="form-err" style="margin-top:8px" role="alert">${esc(S.ui.caseErr)}</div>` : ''}
        <button class="btn primary" style="margin-top:10px;width:100%" data-act="decideCase" data-arg="${esc(c.id)}">${icon('check', 17)} ${dec ? L('تسجيل قرار جديد', 'Record new decision') : L('تسجيل القرار', 'Record decision')}</button>
      </div>
      ${decisions.length > 1 ? `<div class="card"><div class="card-head"><h3>${L('سجل القرارات', 'Decision history')}</h3></div><div class="list-gap">${decisions.map((d) => `<div class="row wrap" style="justify-content:space-between"><span><span class="pill ${outcomeInfo(d.outcome).cls}">${esc(outcomeInfo(d.outcome).text)}</span><span class="muted" style="display:block;font-size:12.5px;margin-top:4px">${esc(d.note)}</span></span><span class="muted num" style="font-size:11.5px" dir="ltr">#${d.seq} · ${fmtDT(d.at)}</span></div>`).join('')}</div></div>` : ''}
    </div>
    <div class="stack">
      <div class="card"><div class="card-head"><h3>${L('الاعتراضات', 'Objections')}</h3><span class="muted num">${appeals.length}</span></div>
        ${appeals.length ? `<div class="list-gap">${appeals.map((a) => {
          const au = acc(a.by);
          return `<div class="card flat" style="background:var(--surface-2);padding:12px"><div class="row wrap" style="justify-content:space-between"><b style="font-size:13px">${esc(a.role === 'courier' ? L('المندوب', 'Courier') : a.role === 'merchant' ? L('النشاط', 'Merchant') : L('العميل', 'Customer'))}${au ? ' · ' + esc(accName(au)) : ''}</b><span class="muted num" style="font-size:11px" dir="ltr">${fmtDT(a.ts)}</span></div><p style="font-size:13.5px;margin-top:6px">${esc(a.text)}</p></div>`;
        }).join('')}</div>` : `<div class="muted" style="font-size:13px">${L('لا اعتراضات على هذا الملف.', 'No objections on this file.')}</div>`}
        <div class="note" style="margin-top:12px">${icon('shield', 15)}<span>${L('الاعتراض متاح لكل طرف من تطبيقه: العميل والمندوب والنشاط.', 'Objections are submitted by each party from their app: customer, courier and merchant.')}</span></div>
      </div>
      <div class="card"><div class="card-head"><h3>${L('آخر الأحداث في السجل', 'Latest audit events')}</h3></div>
        <div class="list-gap">${auditRel.map((e) => { const lb = AUDIT_LABELS[e.type] || [e.type, e.type]; return `<div style="font-size:12px;color:var(--muted)"><b style="color:var(--text)">${esc(L(lb[0], lb[1]))}</b> · ${esc(e.actor)} · <span class="num" dir="ltr">${fmtDT(e.ts)}</span> · <span class="mono" dir="ltr">${esc(e.hash)}</span></div>`; }).join('') || `<div class="muted" style="font-size:13px">—</div>`}</div>
      </div>
    </div>
  </div>`;
}
