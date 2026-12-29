'use strict';
/* HEETLAK CONTROL — reviews, businesses, users, settings */

function reviewSt(st) {
  return st === 'ok' ? { cls: 'ok', text: L('معتمدة', 'Approved') } : st === 'no' ? { cls: 'err', text: L('مرفوضة', 'Rejected') } : { cls: 'warn', text: L('بانتظار المراجعة', 'Pending review') };
}
function imgKindLabel(im) {
  const b = biz(im.bizId);
  const key = String(im.key || '');
  const kind = key.startsWith('logo:') ? L('أيقونة النشاط', 'Business icon') : key.startsWith('cover:') ? L('غلاف النشاط', 'Business cover') : L('صورة صنف', 'Item photo');
  return kind + (b ? ' · ' + bizName(b) : '');
}
function reviewImageCard(im) {
  const rs = reviewSt(im.st);
  const reason = S.ui.reason['img:' + im.id] || '';
  const cur = D().reviews.current[im.key];
  return `<div class="card" style="display:flex;flex-direction:column;gap:10px">
    <img class="rev-img" src="${esc(im.url)}" alt="${esc(imgKindLabel(im))}">
    <div class="row wrap" style="justify-content:space-between"><b style="font-size:14px">${esc(imgKindLabel(im))}</b><span class="pill ${rs.cls}">${esc(rs.text)}</span></div>
    <div class="muted" style="font-size:12px">${L('مقدّمة من', 'Submitted by')}: ${esc(im.byName || accName(acc(im.by)))} · ${fmtDT(im.ts)}${cur ? ` · ${L('الصورة الحالية تبقى ظاهرة حتى الاعتماد', 'Current image stays visible until approval')}` : ''}</div>
    ${im.st === 'pending' ? `<label class="field"><span>${L('سبب الرفض (مطلوب عند الرفض)', 'Rejection reason (required to reject)')}</span><input class="input" data-reason="img:${esc(im.id)}" value="${esc(reason)}" placeholder="${esc(L('مثال: الصورة غير واضحة', 'e.g. image is blurry'))}"></label>
      <div class="row wrap"><button class="btn sm ok" data-act="reviewImage" data-arg="${esc(im.id)}" data-approve="1">${icon('check', 15)} ${L('اعتماد', 'Approve')}</button><button class="btn sm danger" data-act="reviewImage" data-arg="${esc(im.id)}" data-approve="0">${icon('x', 15)} ${L('رفض', 'Reject')}</button></div>`
      : `${im.reason ? `<div class="note err" style="font-size:12.5px">${esc(L('سبب الرفض', 'Rejection reason'))}: ${esc(im.reason)}</div>` : ''}${im.reviewedBy ? `<div class="muted" style="font-size:11.5px">${esc(im.reviewedBy)} · ${fmtDT(im.reviewedAt)}</div>` : ''}`}
  </div>`;
}
function rxCard(rx) {
  const rs = reviewSt(rx.st);
  const reason = S.ui.reason['rx:' + rx.id] || '';
  return `<div class="card" style="display:flex;flex-direction:column;gap:8px">
    <div class="row wrap" style="justify-content:space-between"><div class="row"><span class="b-ic phar" style="width:36px;height:36px;border-radius:10px">${icon('pill', 18)}</span><div><b style="font-size:13.5px">${esc(rx.name)}</b><div class="muted" style="font-size:12px">${esc(bizName(biz(rx.bizId))) || '—'} · ${esc(rx.byName || accName(acc(rx.by)))} · ${fmtDT(rx.ts)}</div></div></div><span class="pill ${rs.cls}">${esc(rs.text)}</span></div>
    ${rx.st === 'pending' ? `<label class="field"><span>${L('سبب الرفض (مطلوب عند الرفض)', 'Rejection reason (required to reject)')}</span><input class="input" data-reason="rx:${esc(rx.id)}" value="${esc(reason)}" placeholder="${esc(L('مثال: الوصفة منتهية', 'e.g. prescription expired'))}"></label>
      <div class="row wrap"><button class="btn sm ok" data-act="reviewRx" data-arg="${esc(rx.id)}" data-approve="1">${icon('check', 15)} ${L('اعتماد', 'Approve')}</button><button class="btn sm danger" data-act="reviewRx" data-arg="${esc(rx.id)}" data-approve="0">${icon('x', 15)} ${L('رفض', 'Reject')}</button></div>`
      : `${rx.reason ? `<div class="note err" style="font-size:12.5px">${esc(L('سبب الرفض', 'Rejection reason'))}: ${esc(rx.reason)}</div>` : ''}`}
  </div>`;
}

function pageReviews() {
  const st = D();
  const imgs = st.reviews.images, rxs = st.reviews.prescriptions;
  const pendI = imgs.filter((i) => i.st === 'pending'), doneI = imgs.filter((i) => i.st !== 'pending');
  const pendR = rxs.filter((x) => x.st === 'pending'), doneR = rxs.filter((x) => x.st !== 'pending');
  const done = doneI.map(reviewImageCard).join('') + doneR.map(rxCard).join('');
  return `<div class="page-head"><div class="grow"><h2>${L('مراجعة المحتوى', 'Content review')}</h2><p>${L('اعتماد أو رفض أيقونات وأغلفة الأنشطة والوصفات الطبية. الصورة الحالية تبقى ظاهرة حتى اعتماد البديل.', 'Approve or reject business icons, covers and prescriptions. The current image stays visible until a replacement is approved.')}</p></div></div>
  <div class="section-title">${icon('image', 17)} ${L('صور بانتظار المراجعة', 'Images awaiting review')} <span class="muted num">${pendI.length}</span></div>
  <div class="grid g2">${pendI.map(reviewImageCard).join('') || `<div class="card"><div class="empty">${icon('check', 30)}<span>${L('لا صور بانتظار المراجعة', 'No images waiting for review')}</span></div></div>`}</div>
  <div class="section-title">${icon('pill', 17)} ${L('وصفات بانتظار المراجعة', 'Prescriptions awaiting review')} <span class="muted num">${pendR.length}</span></div>
  <div class="grid g2">${pendR.map(rxCard).join('') || `<div class="card"><div class="empty">${icon('check', 30)}<span>${L('لا وصفات بانتظار المراجعة', 'No prescriptions waiting for review')}</span></div></div>`}</div>
  <div class="section-title">${L('سجل المراجعة', 'Review history')} <span class="muted num">${doneI.length + doneR.length}</span></div>
  ${done ? `<div class="grid g2">${done}</div>` : `<div class="card"><div class="empty">${icon('image', 30)}<span>${L('لا عناصر مراجعة سابقة', 'No reviewed items yet')}</span></div></div>`}
  <div class="note">${icon('info', 15)}<span>${L('مراجعة الصور هنا للإدارة فقط. رفع الصور والوصفات يتم من تطبيق العميل والتاجر، ثم يظهر الطلب في هذه القائمة.', 'Review is admin-only. Customers and merchants upload images and prescriptions in the app; requests then appear in this list.')}</span></div>`;
}

function pageBusinesses() {
  const st = D();
  const f = S.form;
  const rows = st.businesses.map((b) => {
    const bOrders = st.orders.filter((o) => o.subs.some((s) => s.bizId === b.id));
    const sales = bOrders.reduce((a, o) => a + o.subs.filter((s) => s.bizId === b.id && s.st === 3).reduce((x, s) => x + s.subTotal, 0), 0);
    const owner = st.accounts.find((a) => (a.biz || []).includes(b.id));
    const bt = BIZ_TYPES[b.ty] || ['', b.ty || ''];
    return `<div class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="row">${bizTile(b.id, 46)}<div style="flex:1;min-width:0"><b style="display:block">${esc(bizName(b))}</b><span class="muted" style="font-size:12px">${esc(L(bt[0], bt[1]))} · ${esc(cityName(b.city))}</span></div><span class="pill ${b.open ? 'ok' : 'err'}">${b.open ? L('مفتوح', 'Open') : L('مغلق', 'Closed')}</span></div>
      <div class="kv">
        <div class="kv-row"><span>${L('المالك', 'Owner')}</span><span>${esc(owner ? accName(owner) : '—')}</span></div>
        <div class="kv-row"><span>${L('الطلبات', 'Orders')}</span><span class="num">${bOrders.length}</span></div>
        <div class="kv-row"><span>${L('مبيعات مسلّمة', 'Delivered sales')}</span><span class="num">${money(sales)}</span></div>
      </div>
      <button class="btn sm ${b.open ? 'outline' : 'primary'}" data-act="bizToggle" data-arg="${esc(b.id)}">${icon(b.open ? 'lock' : 'check', 15)} ${b.open ? L('إغلاق مؤقتًا', 'Close temporarily') : L('إعادة فتح النشاط', 'Reopen business')}</button>
    </div>`;
  }).join('');
  const ty = f.bizTy || 'rest';
  const ownerId = f.bizOwner || ((st.accounts.find((a) => a.id !== 'u0') || {}).id || '');
  const city = f.bizCity || Object.keys(st.settings.cities)[0];
  return `<div class="page-head"><div class="grow"><h2>${L('الأنشطة', 'Businesses')}</h2><p>${L('المتاجر والمطاعم والصيدليات والعمل المنزلي المرتبطة بحسابات المستخدمين.', 'Stores, restaurants, pharmacies and home businesses linked to user accounts.')}</p></div></div>
  <div class="grid g2">${rows || `<div class="card"><div class="empty">${icon('store', 32)}<span>${L('لا أنشطة بعد', 'No businesses yet')}</span></div></div>`}</div>
  <form class="card" data-form="biz" style="display:flex;flex-direction:column;gap:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('إنشاء نشاط وربطه بحساب', 'Create a business and link it')}</h3></div>
    <div class="field"><span>${L('نوع النشاط', 'Business type')}</span><div class="chips">${Object.entries(BIZ_TYPES).map(([k, v]) => `<button type="button" class="chip ${ty === k ? 'on' : ''}" data-act="bizType" data-arg="${k}">${icon(BIZ_ICON[k], 15)} ${esc(L(v[0], v[1]))}</button>`).join('')}</div></div>
    <div class="input-group">
      <label class="field"><span>${L('الاسم بالعربية', 'Name (Arabic)')}</span><input class="input" data-form-field="bizName" value="${esc(f.bizName || '')}" placeholder="${esc(L('مثال: مقهى الياسمين', 'e.g. Yasmin Cafe'))}"></label>
      <label class="field"><span>${L('الاسم بالإنجليزية (اختياري)', 'Name (English, optional)')}</span><input class="input" dir="ltr" style="text-align:start" data-form-field="bizNm" value="${esc(f.bizNm || '')}" placeholder="Yasmin Cafe"></label>
    </div>
    <div class="input-group">
      <label class="field"><span>${L('المالك', 'Owner')}</span><select class="input" data-form-field="bizOwner">${st.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === ownerId ? 'selected' : ''}>${esc(accName(a))}${a.phone ? ' · ' + esc(a.phone) : ''}</option>`).join('')}</select></label>
      <label class="field"><span>${L('المدينة', 'City')}</span><select class="input" data-form-field="bizCity">${Object.entries(st.settings.cities).map(([k, c]) => `<option value="${esc(k)}" ${k === city ? 'selected' : ''}>${esc(L(c.ar, c.en))}</option>`).join('')}</select></label>
    </div>
    <button class="btn primary" type="submit" style="align-self:flex-start" ${st.accounts.length ? '' : 'disabled'}>${icon('plus', 17)} ${L('إنشاء النشاط', 'Create business')}</button>
  </form>`;
}

function d1StatusPill(s) {
  const x = D1_STATUS[s] || ['', [s || '—', s || '—']];
  return pill(x[0], L(x[1][0], x[1][1]));
}
function pageD1Users() {
  const u = S.ui;
  if (u.d1Users === null) { loadD1Users(true); return `<div class="card"><div class="empty">${L('جارٍ التحميل…', 'Loading…')}</div></div>`; }
  const total = u.d1Total || 0, off = u.d1Offset || 0, lim = u.d1Limit || 20;
  const from = total ? off + 1 : 0, to = Math.min(total, off + lim);
  const th = (field, label) => `<th><button type="button" class="th-sort" data-act="d1Sort" data-sort="${field}">${esc(label)}${u.d1Sort === field ? ` ${u.d1Order === 'asc' ? '▲' : '▼'}` : ''}</button></th>`;
  const rows = (u.d1Users || []).map((x) => {
    const roles = (x.roles || []).map((r) => `<span class="pill">${esc(L(D1_ROLES[r] ? D1_ROLES[r][0] : r, D1_ROLES[r] ? D1_ROLES[r][1] : r))}</span>`).join(' ');
    return `<tr>
      <td><b>${esc(x.name || '—')}</b><div class="muted num" style="font-size:11px" dir="ltr">${esc(x.haoma_id || '')}</div></td>
      <td class="num" dir="ltr">${esc(x.phone || '—')}</td>
      <td>${d1StatusPill(x.status)}</td>
      <td>${roles || '—'}</td>
      <td class="num" style="font-size:12px">${fmtDT(x.last_login_at)}</td>
      <td class="num" style="font-size:12px">${fmtD(x.created_at)}</td>
      <td><button class="btn sm outline" data-act="d1View" data-arg="${esc(x.id)}">${L('تفاصيل', 'Details')}</button></td>
    </tr>`;
  }).join('');
  return `<div class="section-title">${icon('users', 17)} ${L('مستخدمو الهوية (D1)', 'Identity users (D1)')} <span class="muted num">${total}</span></div>
  <div class="card">
    <div class="row wrap" style="gap:10px;margin-bottom:12px">
      <div class="search" style="flex:1;min-width:200px">${icon('search', 16)}<input id="d1Search" type="search" placeholder="${esc(L('بحث بالاسم أو الهاتف أو المعرف', 'Search by name, phone or ID'))}" value="${esc(u.d1Search || '')}" data-d1-search></div>
      <select class="input" style="width:auto" data-d1-filter="d1Role"><option value="">${L('كل الأدوار', 'All roles')}</option>${Object.keys(D1_ROLES).map((k) => `<option value="${k}" ${u.d1Role === k ? 'selected' : ''}>${esc(L(D1_ROLES[k][0], D1_ROLES[k][1]))}</option>`).join('')}</select>
      <select class="input" style="width:auto" data-d1-filter="d1Status"><option value="">${L('كل الحالات', 'All statuses')}</option>${Object.keys(D1_STATUS).map((k) => `<option value="${k}" ${u.d1Status === k ? 'selected' : ''}>${esc(L(D1_STATUS[k][1][0], D1_STATUS[k][1][1]))}</option>`).join('')}</select>
    </div>
    <div class="table-wrap"><table class="tbl"><thead><tr>
      ${th('name', L('المستخدم', 'User'))}${th('phone', L('الهاتف', 'Phone'))}<th>${L('الحالة', 'Status')}</th><th>${L('الأدوار', 'Roles')}</th>${th('last_login_at', L('آخر نشاط', 'Last activity'))}${th('created_at', L('تاريخ التسجيل', 'Registered'))}<th></th>
    </tr></thead><tbody>${rows || `<tr><td colspan="7"><div class="empty">${icon('users', 28)}<span>${L('لا مستخدمين مطابقين', 'No matching users')}</span></div></td></tr>`}</tbody></table></div>
    <div class="row wrap" style="justify-content:space-between;margin-top:10px;gap:8px">
      <span class="muted num" style="font-size:12px">${L('عرض', 'Showing')} ${from}–${to} ${L('من', 'of')} ${total}</span>
      <div class="row">
        <button class="btn sm outline" data-act="d1Page" data-dir="prev" ${off <= 0 ? 'disabled' : ''}>${L('السابق', 'Previous')}</button>
        <button class="btn sm outline" data-act="d1Page" data-dir="next" ${off + lim >= total ? 'disabled' : ''}>${L('التالي', 'Next')}</button>
      </div>
    </div>
  </div>`;
}
function d1DetailHtml() {
  const u = S.ui;
  const d = u.d1Detail;
  if (!d || !d.user) return '';
  const uid = d.user.id;
  const active = {};
  (d.roles || []).forEach((r) => { if (r.status === 'active') active[r.code] = 1; });
  const mem = (d.memberships || []).map((m) => `<div class="kv-row"><span>${esc(m.business_id || '')}${m.store_id ? ' · ' + esc(m.store_id) : ''}</span><span class="pill">${esc(m.position || m.status || '')}</span></div>`).join('');
  const perms = (d.permissions || []).map((p) => `<span class="pill">${esc(p)}</span>`).join(' ');
  const roleBtns = Object.keys(D1_ROLES).map((k) => {
    const on = !!active[k];
    return `<button class="chip ${on ? 'on' : ''}" data-act="d1Role" data-arg="${esc(uid)}|${k}" data-on="${on ? 1 : 0}" ${k === 'CUSTOMER' && on ? 'disabled' : ''}>${esc(L(D1_ROLES[k][0], D1_ROLES[k][1]))}</button>`;
  }).join('');
  return `<div class="card" style="margin-top:12px">
    <div class="card-head"><h3>${esc(d.user.name || '—')} <span class="muted num" dir="ltr" style="font-size:12px">${esc(d.user.haoma_id || '')}</span></h3><button class="btn sm ghost" data-act="d1Close">${icon('x', 15)} ${L('إغلاق', 'Close')}</button></div>
    <div class="kv">
      <div class="kv-row"><span>${L('الهاتف', 'Phone')}</span><span class="num" dir="ltr">${esc(d.user.phone || '—')}</span></div>
      <div class="kv-row"><span>${L('البريد', 'Email')}</span><span dir="ltr">${esc(d.user.email || '—')}</span></div>
      <div class="kv-row"><span>${L('الحالة', 'Status')}</span><span>${d1StatusPill(d.user.status)}</span></div>
      <div class="kv-row"><span>${L('آخر نشاط', 'Last activity')}</span><span class="num">${fmtDT(d.user.last_login_at)}</span></div>
      <div class="kv-row"><span>${L('تاريخ التسجيل', 'Registered')}</span><span class="num">${fmtD(d.user.created_at)}</span></div>
    </div>
    <div class="section-title" style="margin-top:12px;font-size:13px">${L('الأدوار', 'Roles')}</div>
    <div class="chips">${roleBtns}</div>
    <p class="muted" style="font-size:12px;margin-top:6px">${L('اضغط على الدور لمنحه أو سحبه. سحب دور يُبطل جلسات المستخدم.', 'Click a role to grant or revoke it. Revoking a role ends the user sessions.')}</p>
    ${mem ? `<div class="section-title" style="margin-top:12px;font-size:13px">${L('العضويات', 'Memberships')}</div><div class="kv">${mem}</div>` : ''}
    ${perms ? `<div class="section-title" style="margin-top:12px;font-size:13px">${L('الصلاحيات', 'Permissions')}</div><div class="chips">${perms}</div>` : ''}
  </div>`;
}
function pageUsers() {
  const st = D();
  const f = S.form;
  const rows = st.accounts.map((a) => `<div class="card" style="display:flex;flex-direction:column;gap:10px">
    <div class="row"><span class="avatar" style="border-radius:12px">${esc((a.name || '?').trim().charAt(0))}</span><div style="flex:1;min-width:0"><b style="display:block">${esc(a.name)}</b><span class="muted num" style="font-size:12px" dir="ltr">${esc(a.nm || '')}${a.phone ? ' · ' + esc(a.phone) : ''}</span></div></div>
    <div class="chips">${Object.entries(ROLES).filter(([k]) => k !== 'c').map(([k, v]) => `<button class="chip ${a.roles.includes(k) ? 'on' : ''}" data-act="userRole" data-arg="${esc(a.id)}|${k}">${esc(L(v[0], v[1]))}</button>`).join('')}</div>
    ${(a.biz || []).length ? `<div class="muted" style="font-size:12px">${L('الأنشطة', 'Businesses')}: ${a.biz.map((bid) => esc(bizName(biz(bid)))).join(' · ')}</div>` : ''}
  </div>`).join('');
  return `<div class="page-head"><div class="grow"><h2>${L('المستخدمون والأدوار', 'Users & roles')}</h2><p>${L('فعّل أو ألغِ أدوار الحسابات. كل حساب يبدأ بدور عميل.', 'Grant or revoke account roles. Every account starts as a customer.')}</p></div></div>
  ${pageD1Users()}${d1DetailHtml()}
  <div class="section-title">${L('الحسابات المحلية', 'Local accounts')}</div>
  <div class="grid g2">${rows || `<div class="card"><div class="empty">${icon('users', 32)}<span>${L('لا مستخدمون بعد', 'No users yet')}</span></div></div>`}</div>
  <form class="card" data-form="user" style="display:flex;flex-direction:column;gap:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('إضافة مستخدم', 'Add a user')}</h3></div>
    <div class="input-group c3">
      <label class="field"><span>${L('الاسم', 'Name')}</span><input class="input" data-form-field="userName" value="${esc(f.userName || '')}" placeholder="${esc(L('الاسم الكامل', 'Full name'))}"></label>
      <label class="field"><span>${L('الاسم بالإنجليزية (اختياري)', 'Name (English, optional)')}</span><input class="input" dir="ltr" style="text-align:start" data-form-field="userNm" value="${esc(f.userNm || '')}" placeholder="Full name"></label>
      <label class="field"><span>${L('الهاتف (اختياري)', 'Phone (optional)')}</span><input class="input num" dir="ltr" style="text-align:start" data-form-field="userPhone" value="${esc(f.userPhone || '')}" placeholder="09X XXX XXXX"></label>
    </div>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إضافة المستخدم', 'Add user')}</button>
  </form>`;
}

function pageSettings() {
  const st = D();
  const s = st.settings;
  const numField = (label, key, val, step) => `<label class="field"><span>${esc(label)}</span><input class="input num" type="number" step="${step || 1}" min="0" value="${val}" data-set="${key}"></label>`;
  const cityCards = Object.entries(s.cities).map(([k, c]) => `<div class="card flat" style="background:var(--surface-2)">
    <div class="row wrap" style="justify-content:space-between;margin-bottom:10px"><b>${esc(L(c.ar, c.en))} <span class="muted num" style="font-size:11px;font-weight:400">${esc(k)}</span></b><label class="switch"><input type="checkbox" data-set="cities.${k}.on" ${c.on ? 'checked' : ''}> ${L('مفعّلة', 'Enabled')}</label></div>
    <div class="input-group" style="margin-bottom:10px">
      ${numField(L('رسم التوصيل الأساسي (د.ل)', 'Base delivery (LYD)'), `cities.${k}.base`, +(c.base / 1000).toFixed(3), '0.5')}
      ${numField(L('السعر لكل كم (د.ل)', 'Price per km (LYD)'), `cities.${k}.km`, +(c.km / 1000).toFixed(3), '0.1')}
    </div>
    <div class="field"><span>${L('طرق الدفع المتاحة', 'Payment methods')}</span><div class="chips">${PAY_METHODS.map(([pk, pn]) => `<button type="button" class="chip ${c.pay && c.pay[pk] ? 'on' : ''}" data-act="toggleChip" data-cpay="${k}.${pk}" aria-pressed="${c.pay && c.pay[pk] ? 'true' : 'false'}">${esc(L(pn[0], pn[1]))}</button>`).join('')}</div></div>
  </div>`).join('');
  const saveBtn = `<button class="btn primary" data-act="saveSettings">${icon('check', 17)} ${L('حفظ الإعدادات', 'Save settings')}</button>`;
  if (S.ui.adminCats === null) loadAdminCats(true);
  const cats = S.ui.adminCats || [];
  const catsCard = `<div class="card"><div class="card-head"><h3>${L('التصنيفات', 'Categories')}</h3><span class="muted">${L('تصنيفات تطبيق العميل', 'Customer app categories')}</span></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>${L('المعرّف', 'ID')}</th><th>${L('الاسم', 'Name')}</th><th>${L('النوع', 'Type')}</th><th>${L('الترتيب', 'Sort')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>${cats.map((c) => `<tr><td class="num" dir="ltr">${esc(c.id)}</td><td>${esc(L(c.name_ar, c.name_en))}</td><td class="num" dir="ltr">${esc(c.type)}</td><td class="num">${c.sort}</td><td>${c.active ? pill('ok', L('مفعّل', 'Active')) : pill('', L('موقوف', 'Disabled'))}</td><td><button class="btn sm outline" data-act="catToggle" data-id="${esc(c.id)}" data-active="${c.active ? 1 : 0}">${c.active ? L('إيقاف', 'Disable') : L('تفعيل', 'Enable')}</button></td></tr>`).join('') || `<tr><td colspan="6"><div class="empty">${L('لا تصنيفات', 'No categories')}</div></td></tr>`}</tbody></table></div>
    <form data-form="cat" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
      <div class="input-group c3">
        <label class="field"><span>${L('المعرّف (لاتيني)', 'ID (latin)')}</span><input class="input" dir="ltr" data-form-field="catId" value="${esc(S.form.catId || '')}" placeholder="electronics"></label>
        <label class="field"><span>${L('الاسم بالعربية', 'Name (Arabic)')}</span><input class="input" data-form-field="catAr" value="${esc(S.form.catAr || '')}" placeholder="${esc(L('إلكترونيات', 'Electronics'))}"></label>
        <label class="field"><span>${L('الاسم بالإنجليزية', 'Name (English)')}</span><input class="input" dir="ltr" data-form-field="catEn" value="${esc(S.form.catEn || '')}" placeholder="Electronics"></label>
      </div>
      <div class="input-group c3">
        <label class="field"><span>${L('الأيقونة', 'Icon')}</span><select class="input" data-form-field="catIcon">${['fork', 'pill', 'bask', 'store', 'home'].map((k) => `<option value="${k}" ${(S.form.catIcon || 'store') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="field"><span>${L('النوع (للفلترة)', 'Type (for filtering)')}</span><select class="input" data-form-field="catType">${[['rest', L('مطاعم', 'Restaurants')], ['groc', L('سوبرماركت', 'Grocery')], ['phar', L('صيدليات', 'Pharmacy')], ['ret', L('متاجر', 'Retail')], ['hb', L('عمل منزلي', 'Home business')]].map(([k, n]) => `<option value="${k}" ${(S.form.catType || 'ret') === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <label class="field"><span>${L('الترتيب', 'Sort')}</span><input class="input num" type="number" data-form-field="catSort" value="${esc(S.form.catSort || '0')}"></label>
      </div>
      <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إضافة تصنيف', 'Add category')}</button>
    </form>
  </div>`;
  return `<div class="page-head"><div class="grow"><h2>${L('الإعدادات', 'Settings')}</h2><p>${L('العمولات، رسوم التوصيل، وسائل الدفع، وإعدادات HEETLAK TRUST.', 'Commissions, delivery fees, payment methods and HEETLAK TRUST settings.')}</p></div>${saveBtn}</div>
  <div class="grid g2">
    <div class="card"><div class="card-head"><h3>${L('العمولات والرسوم', 'Commissions & fees')}</h3></div>
      <div class="input-group c3">${numField(L('عمولة المنصة %', 'Platform commission %'), 'mcom', s.mcom, '0.5')}${numField(L('حصة المندوب %', 'Courier share %'), 'ccut', s.ccut, '1')}${numField(L('رسوم الخدمة (د.ل)', 'Service fee (LYD)'), 'svc', +(s.svc / 1000).toFixed(3), '0.5')}</div>
      <p class="muted" style="font-size:12.5px;margin-top:10px">${L('العمولة تُحسب على قيمة الأصناف، وحصة المندوب من رسوم التوصيل.', 'Commission is on item value; the courier share is from the delivery fee.')}</p>
    </div>
    <div class="card"><div class="card-head"><h3>${L('عمولات وسائل الدفع %', 'Payment commissions %')}</h3></div>
      <div class="input-group c3">${PAY_METHODS.map(([k, n]) => numField(L(n[0], n[1]), `pc.${k}`, s.pc[k] || 0, '0.5')).join('')}</div>
      <p class="muted" style="font-size:12.5px;margin-top:10px">${L('النقد والتحويل بدون عمولة افتراضيًا.', 'Cash and bank transfer default to 0%.')}</p>
    </div>
  </div>
  <div class="card"><div class="card-head"><h3>${L('التوصيل حسب المدينة', 'Delivery by city')}</h3><span class="muted">${L('الرسوم بالدينار الليبي', 'Fees in Libyan dinar')}</span></div><div class="grid g2">${cityCards}</div></div>
  <div class="card"><div class="card-head"><h3>HEETLAK TRUST</h3><span class="muted">${L('النطاق والتوقيت والدعم', 'Range, timing and support')}</span></div>
    <label class="field"><span>${L('رابط دعم هيتلك على فيسبوك', 'Heetlak support Facebook link')}</span><input class="input" dir="ltr" style="text-align:start" type="url" data-set="trust.fb" value="${esc(s.trust.fb || '')}" placeholder="https://facebook.com/..."></label>
    <div class="input-group c3" style="margin-top:12px">
      ${numField(L('نطاق النشاط (متر)', 'Store range (m)'), 'trust.rStore', s.trust.rStore, '10')}
      ${numField(L('نطاق العميل (متر)', 'Customer range (m)'), 'trust.rCust', s.trust.rCust, '10')}
      ${numField(L('أقصى انتظار للاستلام (دقيقة)', 'Max pickup wait (min)'), 'trust.waitMin', s.trust.waitMin, '1')}
      ${numField(L('اعتبار الطلب متأخرًا بعد (دقيقة)', 'Order overdue after (min)'), 'trust.delayMin', s.trust.delayMin, '1')}
      ${numField(L('حد السرعة غير الطبيعية (كم/س)', 'Unusual speed limit (km/h)'), 'trust.speed', s.trust.speed, '5')}
      ${numField(L('أقصى دقة مقبولة (متر)', 'Max acceptable accuracy (m)'), 'trust.accMax', s.trust.accMax, '5')}
    </div>
    <div class="note pri" style="margin-top:12px">${icon('shield', 16)}<span>${L('تغيير القيم لا يعدّل البلاغات أو القرارات السابقة. الإشارات للمراجعة فقط ولا تُنشئ عقوبة تلقائية.', 'Changing values does not change past reports or decisions. Flags are for review only and never create automatic penalties.')}</span></div>
  </div>
  <div class="card"><div class="card-head"><h3>${L('البيانات', 'Data')}</h3></div>
    <div class="row wrap"><button class="btn outline" data-act="resetDemo">${icon('refresh', 16)} ${L('إعادة تحميل البيانات التجريبية', 'Reload demo data')}</button><button class="btn danger" data-act="clearData">${icon('trash', 16)} ${L('تفريغ بيانات التشغيل', 'Clear operational data')}</button></div>
    <p class="muted" style="font-size:12.5px;margin-top:10px">${L('كل إجراء يُسجَّل في سجل التدقيق. لا يمكن حذف السجل.', 'Every action is recorded in the audit log. The log cannot be deleted.')}</p>
  </div>
  <div class="card"><div class="card-head"><h3>${L(' الأمان', 'Security')}</h3></div>
    <form data-form="changePhone" novalidate style="display:flex;flex-direction:column;gap:12px;margin-bottom:18px;padding-bottom:18px;border-bottom:1px solid var(--line)">
      <div class="muted" style="font-size:12.5px">${L('يمكنك تسجيل الدخول برقم الهاتف أو البريد الإلكتروني.', 'You can sign in with your phone number or email address.')}</div>
      <label class="field"><span>${L('رقم الهاتف', 'Phone number')}</span><input class="input" dir="ltr" style="text-align:start" type="tel" data-form-field="apPhone" value="${esc(S.form.apPhone || (S.admin && S.admin.phone) || '')}" placeholder="09X XXX XXXX" autocomplete="tel"></label>
      <label class="field"><span>${L('كلمة المرور الحالية', 'Current password')}</span><input class="input" type="password" data-form-field="apPassword" value="${esc(S.form.apPassword || '')}" autocomplete="current-password"></label>
      <div class="row" style="justify-content:flex-end"><button class="btn outline" type="submit" ${S.busy ? 'disabled' : ''}>${icon('user', 17)} ${L('حفظ رقم الهاتف', 'Save phone number')}</button></div>
    </form>
    <form data-form="changePassword" novalidate style="display:flex;flex-direction:column;gap:12px">
      <label class="field"><span>${L('كلمة المرور الحالية', 'Current password')}</span><input class="input" type="password" data-form-field="cpCurrent" value="${esc(S.form.cpCurrent || '')}" autocomplete="current-password"></label>
      <label class="field"><span>${L('كلمة المرور الجديدة', 'New password')}</span><input class="input" type="password" data-form-field="cpNew" value="${esc(S.form.cpNew || '')}" autocomplete="new-password"></label>
      <label class="field"><span>${L('تأكيد كلمة المرور الجديدة', 'Confirm new password')}</span><input class="input" type="password" data-form-field="cpConfirm" value="${esc(S.form.cpConfirm || '')}" autocomplete="new-password"></label>
      ${S.err ? `<div class="form-err" role="alert">${esc(S.err)}</div>` : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>${icon('lock', 17)} ${L('تغيير كلمة المرور', 'Change password')}</button></div>
    </form>
  </div>
  ${catsCard}
  <div class="row" style="justify-content:flex-end">${saveBtn}</div>`;
}

function collectSettings() {
  const cur = JSON.parse(JSON.stringify(D().settings));
  const q = (path) => document.querySelector(`[data-set="${path}"]`);
  const val = (path) => (q(path) ? q(path).value : '');
  const num = (path) => +val(path);
  cur.mcom = num('mcom');
  cur.ccut = num('ccut');
  cur.svc = Math.round(num('svc') * 1000);
  PAY_METHODS.forEach(([k]) => { cur.pc[k] = num('pc.' + k) || 0; });
  Object.keys(cur.cities).forEach((k) => {
    const onEl = q(`cities.${k}.on`);
    cur.cities[k].on = onEl && onEl.checked ? 1 : 0;
    cur.cities[k].base = Math.round(num(`cities.${k}.base`) * 1000);
    cur.cities[k].km = Math.round(num(`cities.${k}.km`) * 1000);
    document.querySelectorAll(`[data-cpay^="${k}."]`).forEach((b) => {
      const mk = b.dataset.cpay.split('.')[1];
      cur.cities[k].pay[mk] = b.classList.contains('on') ? 1 : 0;
    });
  });
  cur.trust.fb = val('trust.fb').trim();
  ['rStore', 'rCust', 'waitMin', 'delayMin', 'speed', 'accMax'].forEach((k) => { cur.trust[k] = num('trust.' + k); });
  return cur;
}

function pageCampaigns() {
  const st = D();
  if (S.campaigns === null) { loadCampaigns(); return `<div class="page-head"><div class="grow"><h2>${L('الحملات', 'Campaigns')}</h2></div></div><div class="card"><div class="empty">${L('جارٍ التحميل…', 'Loading…')}</div></div>`; }
  const cities = st.settings && st.settings.cities ? st.settings.cities : {};
  const rows = (S.campaigns || []).map((c) => {
    const statusCls = c.status === 'active' ? 'ok' : c.status === 'archived' ? 'err' : 'warn';
    const statusTxt = c.status === 'active' ? L('نشطة', 'Active') : c.status === 'archived' ? L('مؤرشفة', 'Archived') : L('مسودة', 'Draft');
    const sched = (c.start_at || c.end_at) ? `${c.start_at ? fmtDT(c.start_at) : '—'} → ${c.end_at ? fmtDT(c.end_at) : '—'}` : L('بدون جدولة', 'No schedule');
    return `<div class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="row"><img src="${esc(c.image_url)}" alt="${esc(c.title)}" style="width:96px;height:54px;object-fit:cover;border-radius:8px"><div style="flex:1;min-width:0"><b style="display:block">${esc(c.title)}</b><span class="muted" style="font-size:12px">${esc(c.city_id ? (cities[c.city_id] ? cities[c.city_id].ar || c.city_id : c.city_id) : L('جميع المدن', 'All cities'))} · ${L('أولوية', 'Priority')}: ${c.priority}</span></div><span class="pill ${statusCls}">${esc(statusTxt)}</span></div>
      <div class="muted" style="font-size:12px">${esc(sched)} · ${L('تركيز', 'Focus')}: ${esc(c.focus_position)}</div>
      <div class="row wrap">
        ${c.status !== 'active' ? `<button class="btn sm ok" data-act="campStatus" data-id="${esc(c.id)}" data-status="active">${L('تفعيل', 'Activate')}</button>` : `<button class="btn sm outline" data-act="campStatus" data-id="${esc(c.id)}" data-status="draft">${L('تعطيل', 'Deactivate')}</button>`}
        <button class="btn sm outline" data-act="campStatus" data-id="${esc(c.id)}" data-status="archived">${L('أرشفة', 'Archive')}</button>
        <button class="btn sm danger" data-act="campDelete" data-id="${esc(c.id)}">${L('حذف', 'Delete')}</button>
      </div>
    </div>`;
  }).join('');
  const f = S.campForm;
  const cityOpts = Object.entries(cities).map(([k, v]) => `<option value="${esc(k)}" ${f.city_id === k ? 'selected' : ''}>${esc(v.ar || k)}</option>`).join('');
  return `<div class="page-head"><div class="grow"><h2>${L('الحملات', 'Campaigns')}</h2><p>${L('إدارة صورة خلفية Header الشاشة الرئيسية حسب المناسبات والجدولة.', 'Manage the home-screen header background image by occasion and schedule.')}</p></div></div>
  <div class="grid g2">${rows || `<div class="card"><div class="empty">${L('لا حملات بعد.', 'No campaigns yet.')}</div></div>`}</div>
  <form class="card" data-form="noop" style="display:flex;flex-direction:column;gap:12px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('حملة جديدة', 'New campaign')}</h3></div>
    <label class="field"><span>${L('العنوان', 'Title')}</span><input class="input" data-camp="title" value="${esc(f.title)}" placeholder="${esc(L('مثال: رمضان كريم', 'e.g. Ramadan Kareem'))}"></label>
    <label class="field"><span>${L('الصورة (JPG/PNG/WebP)', 'Image (JPG/PNG/WebP)')}</span><input type="file" accept="image/jpeg,image/png,image/webp" data-camp-file></label>
    ${f.image ? `<img src="${esc(f.image)}" alt="preview" style="max-width:240px;border-radius:8px">` : ''}
    <div class="field"><span>${L('الحالة', 'Status')}</span><select class="input" data-camp="status"><option value="draft" ${f.status==='draft'?'selected':''}>${L('مسودة', 'Draft')}</option><option value="active" ${f.status==='active'?'selected':''}>${L('نشطة', 'Active')}</option><option value="archived" ${f.status==='archived'?'selected':''}>${L('مؤرشفة', 'Archived')}</option></select></div>
    <div class="field"><span>${L('الأولوية (0-100)', 'Priority (0-100)')}</span><input class="input" type="number" min="0" max="100" data-camp="priority" value="${esc(String(f.priority))}"></div>
    <div class="field"><span>${L('المدينة (أو جميع)', 'City (or all)')}</span><select class="input" data-camp="city_id"><option value="all" ${f.city_id==='all'?'selected':''}>${L('جميع المدن', 'All cities')}</option>${cityOpts}</select></div>
    <div class="field"><span>${L('موضع التركيز', 'Focus position')}</span><select class="input" data-camp="focus_position"><option value="center" ${f.focus_position==='center'?'selected':''}>center</option><option value="top" ${f.focus_position==='top'?'selected':''}>top</option><option value="bottom" ${f.focus_position==='bottom'?'selected':''}>bottom</option><option value="left" ${f.focus_position==='left'?'selected':''}>left</option><option value="right" ${f.focus_position==='right'?'selected':''}>right</option></select></div>
    <div class="field"><span>${L('بداية العرض', 'Start')}</span><input class="input" type="datetime-local" data-camp="start_at" value="${esc(f.start_at)}"></div>
    <div class="field"><span>${L('نهاية العرض', 'End')}</span><input class="input" type="datetime-local" data-camp="end_at" value="${esc(f.end_at)}"></div>
    <button class="btn primary" type="button" data-act="campCreate">${L('إنشاء حملة', 'Create campaign')}</button>
  </form>`;
}
