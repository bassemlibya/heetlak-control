'use strict';
/* HEETLAK CONTROL — Communication & Notification Center views */

function comm() { const st = D(); return (st && st.comm) ? st.comm : null; }

const COMM_TABS = [
  ['inbox', ['الصندوق الموحد', 'Unified inbox'], 'mail'],
  ['notifications', ['مركز الإشعارات', 'Notification center'], 'alert'],
  ['email', ['البريد الإلكتروني', 'Email'], 'mail'],
  ['templates', ['القوالب', 'Templates'], 'image'],
  ['signatures', ['التوقيعات', 'Signatures'], 'link'],
  ['rules', ['قواعد الإشعارات', 'Notification rules'], 'gear'],
  ['broadcasts', ['التعميمات', 'Broadcasts'], 'users'],
  ['staff', ['الموظفون والصلاحيات', 'Staff & permissions'], 'users'],
  ['mailboxes', ['صناديق البريد', 'Mailboxes'], 'mail'],
  ['version', ['الإصدارات', 'Versions'], 'info'],
  ['audit', ['تدقيق المراسلات', 'Comm audit'], 'link'],
];

function pageComm() {
  const c = comm();
  if (!c) { loadPanel(true); return `<div class="page-head"><div class="grow"><h2>${L('مركز المراسلات', 'Communication center')}</h2></div></div><div class="card"><div class="empty">${L('جارٍ التحميل…', 'Loading…')}</div></div>`; }
  const tab = S.ui.commTab || 'inbox';
  const tabsHtml = `<div class="chips" style="margin-bottom:14px">${COMM_TABS.map(([k, v, icn]) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="commTab" data-arg="${k}">${icon(icn, 15)} ${esc(L(v[0], v[1]))}</button>`).join('')}</div>`;
  let body = '';
  if (tab === 'inbox') body = commInboxView(c);
  else if (tab === 'notifications') body = commNotificationsView(c);
  else if (tab === 'email') body = commEmailView(c);
  else if (tab === 'templates') body = commTemplatesView(c);
  else if (tab === 'signatures') body = commSignaturesView(c);
  else if (tab === 'rules') body = commRulesView(c);
  else if (tab === 'broadcasts') body = commBroadcastsView(c);
  else if (tab === 'staff') body = commStaffView(c);
  else if (tab === 'mailboxes') body = commMailboxesView(c);
  else if (tab === 'version') body = commVersionView(c);
  else if (tab === 'audit') body = commAuditView(c);
  return `<div class="page-head"><div class="grow"><h2>${L('مركز المراسلات والاتصالات', 'Communication & notification center')}</h2><p>${L('صندوق وارد موحد، بريد، إشعارات، قواعد، تعميمات، موظفون، إصدارات.', 'Unified inbox, email, notifications, rules, broadcasts, staff, versions.')}</p></div>
    <button class="btn sm outline" data-act="commProcessQueue">${icon('refresh', 15)} ${L('معالجة الطابور', 'Process queue')}</button></div>
    ${tabsHtml}${body}`;
}

// ---------- Inbox ----------
function commInboxView(c) {
  const filter = S.ui.commFilter || 'all';
  const q = (S.ui.commSearch || '').trim().toLowerCase();
  let msgs = c.messages || [];
  if (filter === 'inbox') msgs = msgs.filter((m) => m.direction === 'in');
  else if (filter === 'sent') msgs = msgs.filter((m) => m.direction === 'out');
  else if (filter === 'archived') msgs = msgs.filter((m) => m.archived);
  else if (filter === 'unread') msgs = msgs.filter((m) => m.direction === 'in' && !(m.readBy || []).includes((S.admin || {}).email));
  if (q) msgs = msgs.filter((m) => ((m.subject || '') + ' ' + (m.body || '') + ' ' + ((m.from && m.from.name) || '') + ' ' + ((m.to && m.to.name) || '')).toLowerCase().includes(q));
  const adminEmail = (S.admin || {}).email || '';
  const rows = msgs.map((m) => {
    const isUnread = m.direction === 'in' && !(m.readBy || []).includes(adminEmail);
    const catCls = m.category === 'finance' ? 'warn' : m.category === 'legal' ? 'err' : m.category === 'admin' ? 'info' : '';
    return `<div class="card" style="display:flex;flex-direction:column;gap:8px;${m.pinned ? 'border-color:var(--pri)' : ''}">
      <div class="row wrap" style="justify-content:space-between">
        <div class="row" style="gap:8px;min-width:0">
          ${m.pinned ? icon('pin', 14) : ''}
          <span class="pill ${m.direction === 'in' ? 'info' : 'ok'}">${m.direction === 'in' ? L('وارد', 'In') : L('صادر', 'Out')}</span>
          <span class="pill ${catCls}">${esc(m.category || 'general')}</span>
          ${isUnread ? `<span class="pill warn">${L('غير مقروء', 'Unread')}</span>` : ''}
          <b style="font-size:13.5px">${esc(m.subject || '')}</b>
        </div>
        <span class="muted num" style="font-size:11.5px">${fmtDT(m.ts)}</span>
      </div>
      <div class="muted" style="font-size:12px">${L('من', 'From')}: ${esc((m.from && m.from.name) || '—')} ${m.from && m.from.email ? '(' + esc(m.from.email) + ')' : ''} ${m.from && m.from.phone ? '· ' + esc(m.from.phone) : ''} → ${L('إلى', 'To')}: ${esc((m.to && m.to.name) || m.to && m.to.email || '—')}</div>
      ${m.orderId ? `<div class="muted" style="font-size:12px">${L('طلب', 'Order')}: #${esc(m.orderId)}</div>` : ''}
      <div style="font-size:13px;white-space:pre-wrap">${esc((m.body || '').slice(0, 300))}${(m.body || '').length > 300 ? '…' : ''}</div>
      <div class="row wrap" style="gap:6px">
        ${m.direction === 'in' && isUnread ? `<button class="btn sm ok" data-act="commMarkRead" data-id="${esc(m.id)}">${icon('check', 14)} ${L('تحديد كمقروء', 'Mark read')}</button>` : ''}
        <button class="btn sm outline" data-act="commPinMsg" data-id="${esc(m.id)}">${icon('pin', 14)} ${m.pinned ? L('إلغاء التثبيت', 'Unpin') : L('تثبيت', 'Pin')}</button>
        <button class="btn sm outline" data-act="commArchiveMsg" data-id="${esc(m.id)}">${icon('trash', 14)} ${L('أرشفة', 'Archive')}</button>
        <button class="btn sm outline" data-act="commOpenThread" data-id="${esc(m.id)}">${icon('link', 14)} ${L('رد', 'Reply')}</button>
        ${m.deepLink ? `<a class="btn sm ghost" href="${esc(m.deepLink)}">${icon('external', 14)} ${L('فتح', 'Open')}</a>` : ''}
        <span class="muted num" style="font-size:11px;margin-inline-start:auto">${L('تعيين', 'Assigned')}: ${esc(m.assignedTo || '—')} · ${L('الحالة', 'Status')}: ${esc(m.status || '')}</span>
      </div>
      <div id="thread-${esc(m.id)}" style="display:none"></div>
    </div>`;
  }).join('');
  const compose = `<form class="card" data-form="commCompose" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('رسالة جديدة', 'New message')}</h3></div>
    <div class="input-group">
      <label class="field"><span>${L('الاسم', 'Name')}</span><input class="input" data-form-field="cmName" value="${esc(S.form.cmName || '')}"></label>
      <label class="field"><span>${L('الهاتف', 'Phone')}</span><input class="input" data-form-field="cmPhone" value="${esc(S.form.cmPhone || '')}"></label>
      <label class="field"><span>${L('البريد', 'Email')}</span><input class="input" data-form-field="cmEmail" value="${esc(S.form.cmEmail || '')}"></label>
    </div>
    <div class="input-group">
      <label class="field"><span>${L('الموضوع', 'Subject')}</span><input class="input" data-form-field="cmSubject" value="${esc(S.form.cmSubject || '')}"></label>
      <label class="field"><span>${L('التصنيف', 'Category')}</span><select class="input" data-form-field="cmCategory"><option value="general">general</option><option value="support">support</option><option value="finance">finance</option><option value="legal">legal</option><option value="admin">admin</option></select></label>
      <label class="field"><span>${L('التعيين', 'Assign to')}</span><input class="input" data-form-field="cmAssign" value="${esc(S.form.cmAssign || '')}" placeholder="email"></label>
    </div>
    <label class="field"><span>${L('النص', 'Body')}</span><textarea class="input" rows="4" data-form-field="cmBody">${esc(S.form.cmBody || '')}</textarea></label>
    <label class="field"><span>${L('رقم الطلب (اختياري)', 'Order id (optional)')}</span><input class="input" data-form-field="cmOrder" value="${esc(S.form.cmOrder || '')}"></label>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إرسال/حفظ', 'Send/Save')}</button>
  </form>`;
  return `<div class="chips" style="margin-bottom:12px">
    ${['all', 'inbox', 'sent', 'unread', 'archived'].map((k) => `<button class="chip ${filter === k ? 'on' : ''}" data-act="commFilter" data-arg="${k}">${esc(L(k === 'all' ? 'الكل' : k === 'inbox' ? 'وارد' : k === 'sent' ? 'صادر' : k === 'unread' ? 'غير مقروء' : 'مؤرشف', k))}</button>`).join('')}
    <input class="input" style="max-width:220px;margin-inline-start:auto" placeholder="${esc(L('بحث', 'Search'))}" data-comm-search value="${esc(S.ui.commSearch || '')}">
  </div>
  <div class="grid g1">${rows || `<div class="card"><div class="empty">${icon('mail', 30)}<span>${L('لا رسائل', 'No messages')}</span></div></div>`}</div>
  ${compose}`;
}

// ---------- Notifications ----------
function commNotificationsView(c) {
  const filter = S.ui.notifFilter || 'all';
  let notifs = c.notifications || [];
  if (filter === 'pinned') notifs = notifs.filter((n) => n.pinned);
  if (filter === 'archived') notifs = notifs.filter((n) => n.archived);
  if (filter === 'active') notifs = notifs.filter((n) => !n.archived);
  const adminEmail = (S.admin || {}).email || '';
  const rows = notifs.map((n) => {
    const cls = n.level === 'critical' ? 'err' : n.level === 'high' ? 'warn' : n.level === 'normal' ? 'info' : '';
    const read = (n.readBy || []).includes(adminEmail);
    const expired = n.displayUntil && n.displayUntil > 0 && n.displayUntil < Date.now();
    return `<div class="card" style="display:flex;flex-direction:column;gap:8px;${n.pinned ? 'border-color:var(--pri)' : ''}">
      <div class="row wrap" style="justify-content:space-between">
        <div class="row" style="gap:8px"><span class="pill ${cls}">${esc(n.level)}</span>${n.pinned ? icon('pin', 14) : ''}<b style="font-size:13.5px">${esc(n.title)}</b></div>
        <span class="muted num" style="font-size:11.5px">${fmtDT(n.ts)}</span>
      </div>
      <div style="font-size:13px;white-space:pre-wrap">${esc(n.body || '')}</div>
      <div class="muted" style="font-size:12px">${L('العرض على الشاشة', 'On-screen')}: ${n.displayMs === 0 ? L('حتى الإغلاق', 'Until dismissed') : (n.displayMs / 1000) + 's'} ${expired ? '(' + L('انتهى العرض', 'display ended') + ')' : ''} · ${L('الاحتفاظ حتى', 'Retain until')}: ${fmtD(n.retainUntil)} · ${L('القنوات', 'Channels')}: ${esc((n.channels || []).join(', '))}</div>
      ${n.deepLink ? `<div class="muted" style="font-size:12px">${L('رابط مباشر', 'Deep link')}: ${esc(n.deepLink)}</div>` : ''}
      <div class="row wrap" style="gap:6px">
        <button class="btn sm outline" data-act="commPinNotif" data-id="${esc(n.id)}">${icon('pin', 14)} ${n.pinned ? L('إلغاء التثبيت', 'Unpin') : L('تثبيت', 'Pin')}</button>
        <button class="btn sm outline" data-act="commArchiveNotif" data-id="${esc(n.id)}">${icon('trash', 14)} ${L('أرشفة', 'Archive')}</button>
        ${!read ? `<button class="btn sm ok" data-act="commMarkNotifRead" data-id="${esc(n.id)}">${icon('check', 14)} ${L('تحديد كمقروء', 'Mark read')}</button>` : ''}
        ${n.deepLink ? `<a class="btn sm ghost" href="${esc(n.deepLink)}">${icon('external', 14)} ${L('فتح', 'Open')}</a>` : ''}
      </div>
    </div>`;
  }).join('');
  const form = `<form class="card" data-form="commNotif" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('إشعار جديد', 'New notification')}</h3></div>
    <div class="input-group">
      <label class="field"><span>${L('العنوان', 'Title')}</span><input class="input" data-form-field="cnTitle" value="${esc(S.form.cnTitle || '')}"></label>
      <label class="field"><span>${L('المستوى', 'Level')}</span><select class="input" data-form-field="cnLevel"><option value="critical">critical</option><option value="high">high</option><option value="normal" selected>normal</option><option value="informational">informational</option></select></label>
      <label class="field"><span>${L('مدة العرض (ms)', 'Display duration (ms)')}</span><input class="input num" data-form-field="cnDisplay" value="${esc(S.form.cnDisplay || '8000')}"></label>
    </div>
    <label class="field"><span>${L('النص', 'Body')}</span><textarea class="input" rows="3" data-form-field="cnBody">${esc(S.form.cnBody || '')}</textarea></label>
    <div class="input-group">
      <label class="field"><span>${L('الاحتفاظ (أيام)', 'Retain (days)')}</span><input class="input num" data-form-field="cnRetain" value="${esc(S.form.cnRetain || '30')}"></label>
      <label class="field"><span>${L('رابط مباشر', 'Deep link')}</span><input class="input" data-form-field="cnDeep" value="${esc(S.form.cnDeep || '')}" placeholder="#/orders/123"></label>
      <label class="field"><span>${L('القنوات', 'Channels')}</span><input class="input" data-form-field="cnChannels" value="${esc(S.form.cnChannels || 'inapp')}" placeholder="inapp,email"></label>
    </div>
    <label class="field"><span>${L('المستلمون (أدوار)', 'Recipients (roles)')}</span><input class="input" data-form-field="cnRoles" value="${esc(S.form.cnRoles || 'admin')}" placeholder="admin,staff,customer"></label>
    <label class="switch"><input type="checkbox" data-form-field="cnPinned" ${S.form.cnPinned ? 'checked' : ''}> ${L('تثبيت', 'Pin')}</label>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إنشاء إشعار', 'Create notification')}</button>
  </form>`;
  return `<div class="chips" style="margin-bottom:12px">
    ${['all', 'active', 'pinned', 'archived'].map((k) => `<button class="chip ${filter === k ? 'on' : ''}" data-act="commNotifFilter" data-arg="${k}">${esc(L(k === 'all' ? 'الكل' : k === 'active' ? 'نشط' : k === 'pinned' ? 'مثبت' : 'مؤرشف', k))}</button>`).join('')}
  </div>
  <div class="grid g1">${rows || `<div class="card"><div class="empty">${icon('alert', 30)}<span>${L('لا إشعارات', 'No notifications')}</span></div></div>`}</div>
  ${form}`;
}

// ---------- Email ----------
function commEmailView(c) {
  const sent = (c.messages || []).filter((m) => m.channels && m.channels.includes('email'));
  const rows = sent.map((m) => `<div class="card" style="display:flex;flex-direction:column;gap:6px">
    <div class="row wrap" style="justify-content:space-between"><b style="font-size:13.5px">${esc(m.subject)}</b><span class="pill ${m.status === 'sent' ? 'ok' : m.status === 'failed' ? 'err' : 'warn'}">${esc(m.status)}</span></div>
    <div class="muted" style="font-size:12px">${L('إلى', 'To')}: ${esc(m.to && m.to.email)} · ${fmtDT(m.ts)} ${m.emailId ? '· id ' + esc(m.emailId) : ''}</div>
    ${m.lastError ? `<div class="note err" style="font-size:12px">${esc(m.lastError)}</div>` : ''}
  </div>`).join('');
  const form = `<form class="card" data-form="commEmail" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('إرسال بريد إلكتروني', 'Send email')}</h3></div>
    <div class="input-group">
      <label class="field"><span>${L('إلى', 'To')}</span><input class="input" data-form-field="ceTo" value="${esc(S.form.ceTo || '')}"></label>
      <label class="field"><span>${L('الاسم (اختياري)', 'Name (optional)')}</span><input class="input" data-form-field="ceName" value="${esc(S.form.ceName || '')}"></label>
    </div>
    <label class="field"><span>${L('الموضوع', 'Subject')}</span><input class="input" data-form-field="ceSubject" value="${esc(S.form.ceSubject || '')}"></label>
    <label class="field"><span>${L('النص', 'Body')}</span><textarea class="input" rows="5" data-form-field="ceBody">${esc(S.form.ceBody || '')}</textarea></label>
    <div class="input-group">
      <label class="field"><span>${L('القالب', 'Template')}</span><select class="input" data-form-field="ceTemplate"><option value="">—</option>${(c.templates || []).map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label>
      <label class="field"><span>${L('التوقيع', 'Signature')}</span><select class="input" data-form-field="ceSignature"><option value="">—</option>${(c.signatures || []).map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
    </div>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('mail', 17)} ${L('إرسال', 'Send')}</button>
  </form>`;
  return `<div class="grid g1">${rows || `<div class="card"><div class="empty">${icon('mail', 30)}<span>${L('لا رسائل بريد', 'No emails')}</span></div></div>`}</div>${form}`;
}

// ---------- Templates ----------
function commTemplatesView(c) {
  const rows = (c.templates || []).map((t) => `<div class="card" style="display:flex;flex-direction:column;gap:6px">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(t.name)}</b><button class="btn sm danger" data-act="commDeleteTemplate" data-id="${esc(t.id)}">${icon('trash', 14)}</button></div>
    <div class="muted" style="font-size:12px">${esc(t.subject)}</div>
    <div style="font-size:12.5px;white-space:pre-wrap">${esc((t.body || '').slice(0, 200))}</div>
  </div>`).join('');
  const form = `<form class="card" data-form="commTemplate" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('قالب جديد', 'New template')}</h3></div>
    <label class="field"><span>${L('الاسم', 'Name')}</span><input class="input" data-form-field="ctName" value="${esc(S.form.ctName || '')}"></label>
    <label class="field"><span>${L('الموضوع', 'Subject')}</span><input class="input" data-form-field="ctSubject" value="${esc(S.form.ctSubject || '')}"></label>
    <label class="field"><span>${L('النص', 'Body')}</span><textarea class="input" rows="4" data-form-field="ctBody">${esc(S.form.ctBody || '')}</textarea></label>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إضافة', 'Add')}</button>
  </form>`;
  return `<div class="grid g1">${rows || `<div class="card"><div class="empty">${L('لا قوالب', 'No templates')}</div></div>`}</div>${form}`;
}

// ---------- Signatures ----------
function commSignaturesView(c) {
  const rows = (c.signatures || []).map((s) => `<div class="card" style="display:flex;flex-direction:column;gap:6px">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(s.name)}</b><button class="btn sm danger" data-act="commDeleteSignature" data-id="${esc(s.id)}">${icon('trash', 14)}</button></div>
    <div style="font-size:12.5px;white-space:pre-wrap">${esc((s.html || '').slice(0, 200))}</div>
  </div>`).join('');
  const form = `<form class="card" data-form="commSignature" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('توقيع جديد', 'New signature')}</h3></div>
    <label class="field"><span>${L('الاسم', 'Name')}</span><input class="input" data-form-field="csName" value="${esc(S.form.csName || '')}"></label>
    <label class="field"><span>${L('HTML/نص', 'HTML/Text')}</span><textarea class="input" rows="4" data-form-field="csHtml">${esc(S.form.csHtml || '')}</textarea></label>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إضافة', 'Add')}</button>
  </form>`;
  return `<div class="grid g1">${rows || `<div class="card"><div class="empty">${L('لا توقيعات', 'No signatures')}</div></div>`}</div>${form}`;
}

// ---------- Rules ----------
function commRulesView(c) {
  const rows = (c.rules || []).map((r) => `<div class="card" style="display:flex;flex-direction:column;gap:6px">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(r.event)}</b><span class="pill ${r.enabled ? 'ok' : 'err'}">${r.enabled ? L('مفعّلة', 'Enabled') : L('معطّلة', 'Disabled')}</span></div>
    <div class="muted" style="font-size:12px">${L('المستلمون', 'Recipients')}: ${esc(JSON.stringify(r.recipients || {}))} · ${L('القنوات', 'Channels')}: ${esc((r.channels || []).join(', '))} · ${L('الأولوية', 'Priority')}: ${esc(r.priority)}</div>
    <div class="row wrap" style="gap:6px">
      <button class="btn sm outline" data-act="commToggleRule" data-id="${esc(r.id)}">${r.enabled ? L('تعطيل', 'Disable') : L('تفعيل', 'Enable')}</button>
      <button class="btn sm danger" data-act="commDeleteRule" data-id="${esc(r.id)}">${icon('trash', 14)}</button>
    </div>
  </div>`).join('');
  const form = `<form class="card" data-form="commRule" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('قاعدة جديدة', 'New rule')}</h3></div>
    <div class="input-group">
      <label class="field"><span>${L('الحدث', 'Event')}</span><input class="input" data-form-field="crEvent" value="${esc(S.form.crEvent || '')}" placeholder="order_created"></label>
      <label class="field"><span>${L('الأولوية', 'Priority')}</span><select class="input" data-form-field="crPriority"><option value="critical">critical</option><option value="high">high</option><option value="normal" selected>normal</option><option value="informational">informational</option></select></label>
      <label class="field"><span>${L('مدة العرض (ms)', 'Display (ms)')}</span><input class="input num" data-form-field="crDisplay" value="${esc(S.form.crDisplay || '8000')}"></label>
    </div>
    <label class="field"><span>${L('المستلمون (JSON)', 'Recipients (JSON)')}</span><input class="input" data-form-field="crRecipients" value="${esc(S.form.crRecipients || '{"roles":["admin"]}')}" ></label>
    <label class="field"><span>${L('القنوات', 'Channels')}</span><input class="input" data-form-field="crChannels" value="${esc(S.form.crChannels || 'inapp')}" placeholder="inapp,email"></label>
    <label class="field"><span>${L('الاحتفاظ (أيام)', 'Retain (days)')}</span><input class="input num" data-form-field="crRetain" value="${esc(S.form.crRetain || '30')}"></label>
    <label class="field"><span>${L('القالب (عنوان||نص)', 'Template (title||body)')}</span><input class="input" data-form-field="crTemplate" value="${esc(S.form.crTemplate || '')}"></label>
    <label class="field"><span>${L('نافذة منع التكرار (ث)', 'Dedup window (s)')}</span><input class="input num" data-form-field="crDedup" value="${esc(S.form.crDedup || '300')}"></label>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إضافة قاعدة', 'Add rule')}</button>
  </form>`;
  return `<div class="grid g1">${rows || `<div class="card"><div class="empty">${L('لا قواعد', 'No rules')}</div></div>`}</div>${form}`;
}

// ---------- Broadcasts ----------
function commBroadcastsView(c) {
  const rows = (c.broadcasts || []).map((b) => `<div class="card" style="display:flex;flex-direction:column;gap:6px">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(b.subject)}</b><span class="pill ${b.status === 'sent' ? 'ok' : 'warn'}">${esc(b.status)}</span></div>
    <div class="muted" style="font-size:12px">${fmtDT(b.scheduledAt)} · ${esc(JSON.stringify(b.audience || {}))} · ${esc((b.channels || []).join(', '))}</div>
    <div style="font-size:12.5px;white-space:pre-wrap">${esc((b.body || '').slice(0, 120))}</div>
    <div class="row wrap" style="gap:6px">
      ${b.status !== 'sent' ? `<button class="btn sm ok" data-act="commSendBroadcast" data-id="${esc(b.id)}">${L('إرسال الآن', 'Send now')}</button>` : ''}
    </div>
  </div>`).join('');
  const form = `<form class="card" data-form="commBroadcast" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('تعميم جديد', 'New broadcast')}</h3></div>
    <label class="field"><span>${L('الموضوع', 'Subject')}</span><input class="input" data-form-field="cbSubject" value="${esc(S.form.cbSubject || '')}"></label>
    <label class="field"><span>${L('النص', 'Body')}</span><textarea class="input" rows="4" data-form-field="cbBody">${esc(S.form.cbBody || '')}</textarea></label>
    <div class="input-group">
      <label class="field"><span>${L('المستلمون (JSON)', 'Audience (JSON)')}</span><input class="input" data-form-field="cbAudience" value="${esc(S.form.cbAudience || '{"roles":["customer"]}')}" ></label>
      <label class="field"><span>${L('القنوات', 'Channels')}</span><input class="input" data-form-field="cbChannels" value="${esc(S.form.cbChannels || 'inapp')}" ></label>
      <label class="field"><span>${L('الجدولة (timestamp ms, 0=الآن)', 'Schedule (ms, 0=now)')}</span><input class="input num" data-form-field="cbSched" value="${esc(S.form.cbSched || '0')}"></label>
    </div>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إنشاء تعميم', 'Create broadcast')}</button>
  </form>`;
  return `<div class="grid g1">${rows || `<div class="card"><div class="empty">${L('لا تعميمات', 'No broadcasts')}</div></div>`}</div>${form}`;
}

// ---------- Staff ----------
function commStaffView(c) {
  // staff loaded via /api/comm/staff separately; store in S.ui.commStaff
  const staff = S.ui.commStaff || [];
  const rows = staff.map((s) => `<div class="card" style="display:flex;flex-direction:column;gap:6px">
    <div class="row wrap" style="justify-content:space-between"><b>${esc(s.name)}</b><span class="pill info">${esc(s.role)}${s.dept ? ' · ' + esc(s.dept) : ''}</span></div>
    <div class="muted" style="font-size:12px">${esc(s.email)}${s.phone ? ' · ' + esc(s.phone) : ''} · ${fmtDT(s.created_at)}</div>
    ${s.role !== 'owner' ? `<button class="btn sm danger" data-act="commDeleteStaff" data-id="${esc(s.id)}">${icon('trash', 14)} ${L('حذف', 'Delete')}</button>` : ''}
  </div>`).join('');
  const form = (S.admin && S.admin.role === 'owner') ? `<form class="card" data-form="commStaff" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('إضافة موظف', 'Add staff')}</h3></div>
    <div class="input-group">
      <label class="field"><span>${L('الاسم', 'Name')}</span><input class="input" data-form-field="csfName" value="${esc(S.form.csfName || '')}"></label>
      <label class="field"><span>${L('البريد', 'Email')}</span><input class="input" data-form-field="csfEmail" value="${esc(S.form.csfEmail || '')}"></label>
      <label class="field"><span>${L('الهاتف (اختياري)', 'Phone (optional)')}</span><input class="input" dir="ltr" data-form-field="csfPhone" value="${esc(S.form.csfPhone || '')}"></label>
      <label class="field"><span>${L('كلمة المرور', 'Password')}</span><input class="input" type="password" data-form-field="csfPassword" value="${esc(S.form.csfPassword || '')}"></label>
    </div>
    <div class="input-group">
      <label class="field"><span>${L('الدور', 'Role')}</span><select class="input" data-form-field="csfRole"><option value="supervisor">supervisor</option><option value="agent" selected>agent</option></select></label>
      <label class="field"><span>${L('القسم', 'Department')}</span><select class="input" data-form-field="csfDept"><option value="support">support</option><option value="finance">finance</option><option value="legal">legal</option><option value="admin">admin</option><option value="operations">operations</option></select></label>
    </div>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('plus', 17)} ${L('إضافة', 'Add')}</button>
  </form>` : `<div class="note">${L('إدارة الموظفين للمالك فقط.', 'Staff management is owner-only.')}</div>`;
  return `<div class="grid g1">${rows || `<div class="card"><div class="empty">${L('لا موظفون', 'No staff')}</div></div>`}</div>${form}`;
}

// ---------- Version ----------
function commVersionView(c) {
  const v = c.version || {};
  const form = (S.admin && S.admin.role === 'owner') ? `<form class="card" data-form="commVersion" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
    <div class="card-head" style="margin-bottom:0"><h3>${L('إعدادات الإصدار', 'Version settings')}</h3></div>
    <div class="input-group">
      <label class="field"><span>${L('الإصدار الحالي', 'Current')}</span><input class="input" data-form-field="cvCurrent" value="${esc(S.form.cvCurrent || v.current || '0.6.0')}"></label>
      <label class="field"><span>${L('آخر إصدار', 'Latest')}</span><input class="input" data-form-field="cvLatest" value="${esc(S.form.cvLatest || v.latest || '0.6.0')}"></label>
      <label class="field"><span>${L('رابط التحديث', 'Update URL')}</span><input class="input" data-form-field="cvUrl" value="${esc(S.form.cvUrl || v.updateUrl || '')}"></label>
    </div>
    <button class="btn primary" type="submit" style="align-self:flex-start">${icon('check', 17)} ${L('حفظ', 'Save')}</button>
  </form>` : '';
  return `<div class="card">
    <div class="kv">
      <div class="kv-row"><span>${L('الإصدار الحالي', 'Current')}</span><span class="num">${esc(v.current || '—')}</span></div>
      <div class="kv-row"><span>${L('آخر إصدار', 'Latest')}</span><span class="num">${esc(v.latest || '—')}</span></div>
      <div class="kv-row"><span>${L('رابط التحديث', 'Update URL')}</span><span>${esc(v.updateUrl || '—')}</span></div>
      <div class="kv-row"><span>${L('آخر فحص', 'Last checked')}</span><span>${fmtDT(v.checkedAt)}</span></div>
    </div>
    ${v.latest && v.current && v.latest !== v.current ? `<div class="note warn" style="margin-top:10px">${L('يوجد إصدار جديد. وجّه المستخدمين إلى رابط التحديث.', 'A new version is available. Direct users to the update URL.')}</div>` : ''}
  </div>${form}`;
}

// ---------- Audit ----------
function commAuditView(c) {
  const st = D();
  const items = (st.trust.audit || []).filter((a) => String(a.type || '').startsWith('comm_')).slice().reverse().slice(0, 200);
  const rows = items.map((a) => `<tr data-search="${esc((a.type + ' ' + a.actor).toLowerCase())}">
    <td class="num">${a.seq}</td>
    <td class="num">${fmtDT(a.ts)}</td>
    <td>${esc(a.type)}</td>
    <td>${esc(a.actor)}</td>
    <td class="muted" style="font-size:12px">${esc(JSON.stringify(a.data || {}).slice(0, 120))}</td>
  </tr>`).join('');
  return `<div class="card"><table class="table"><thead><tr><th>#</th><th>${L('الوقت', 'Time')}</th><th>${L('النوع', 'Type')}</th><th>${L('الفاعل', 'Actor')}</th><th>${L('البيانات', 'Data')}</th></tr></thead><tbody>${rows || `<tr><td colspan="5"><div class="empty">${L('لا سجل', 'No audit')}</div></td></tr>`}</tbody></table></div>`;
}

// ---------- Mailboxes (HAOMA MAIL) ----------
function commMailboxesView(c) {
  const mbs = c.mailboxes || [];
  const rows = mbs.map((m) => `<tr>
    <td><bdi dir="ltr">${esc(m.address)}</bdi></td>
    <td>${esc(m.name || '')}</td>
    <td><span class="pill ${m.enabled ? 'ok' : ''}">${m.enabled ? L('مفعّل', 'Enabled') : L('معطّل', 'Disabled')}</span></td>
    <td>${esc(m.destination || 'panel')}</td>
    <td><div class="row" style="gap:6px">
      <button class="btn sm outline" data-act="commToggleMailbox" data-arg="${esc(m.id)}">${m.enabled ? L('تعطيل', 'Disable') : L('تفعيل', 'Enable')}</button>
      <button class="btn sm outline danger" data-act="commDeleteMailbox" data-arg="${esc(m.id)}">${L('حذف', 'Delete')}</button>
    </div></td>
  </tr>`).join('');
  const inCount = (c.messages || []).filter((m) => m.direction === 'in').length;
  const outCount = (c.messages || []).filter((m) => m.direction === 'out').length;
  return `<div class="card" style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px">
    <div class="row" style="justify-content:space-between"><b>${L('HAOMA MAIL — البريد المؤسسي', 'HAOMA MAIL — Corporate email')}</b><span class="pill ok">${L('متصل', 'Connected')} (Cloudflare + Resend)</span></div>
    <div class="grid4">
      <div class="st"><b>${inCount}</b><span>${L('الرسائل الواردة', 'Incoming')}</span></div>
      <div class="st"><b>${outCount}</b><span>${L('الرسائل الصادرة', 'Outgoing')}</span></div>
      <div class="st"><b>${mbs.length}</b><span>${L('عناوين البريد', 'Addresses')}</span></div>
      <div class="st"><b>${L('سليم', 'OK')}</b><span>${L('حالة DNS', 'DNS status')}</span></div>
    </div>
    <div class="muted" style="font-size:12px">${L('الاستقبال عبر Cloudflare Email Routing → Worker، الإرسال عبر Resend. لا تُعرض مفاتيح API للموظفين.', 'Receiving via Cloudflare Email Routing → Worker; sending via Resend. API keys are never exposed to staff.')}</div>
  </div>
  <div class="card" style="margin-bottom:14px">
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <input id="mbAddr" class="in" style="min-width:220px" placeholder="address@haoma.ly" />
      <input id="mbName" class="in" style="min-width:160px" placeholder="${L('الاسم', 'Name')}" />
      <button class="btn p" data-act="commSaveMailbox">${L('إضافة عنوان', 'Add address')}</button>
    </div>
  </div>
  <div class="card"><table class="table"><thead><tr><th>${L('العنوان', 'Address')}</th><th>${L('الاسم', 'Name')}</th><th>${L('الحالة', 'Status')}</th><th>${L('الوجهة', 'Destination')}</th><th>${L('إجراءات', 'Actions')}</th></tr></thead><tbody>${rows || `<tr><td colspan="5"><div class="empty">${L('لا عناوين', 'No addresses')}</div></td></tr>`}</tbody></table></div>`;
}
