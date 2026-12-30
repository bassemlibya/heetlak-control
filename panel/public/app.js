'use strict';
/* HEETLAK CONTROL — app bootstrap, routing, actions */

function parseRoute() {
  const h = (location.hash || '').replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  return { page: parts[0] || 'dashboard', sub: parts[1] || '', id: parts[2] || '' };
}

function render() {
  const root = document.getElementById('root');
  if (!root) return;
  document.documentElement.lang = S.lang === 'ar' ? 'ar' : 'en';
  document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  const auto = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = S.theme === 'auto' ? (auto ? 'dark' : 'light') : S.theme;
  if (S.boot === 'loading') {
    root.innerHTML = `<div class="boot-splash" role="status"><span class="spinner"></span><span>${esc(L('جارٍ التحميل…', 'Loading…'))}</span></div>`;
    return;
  }
  if (S.boot === 'error') { root.innerHTML = bootErrorView(); return; }
  if (S.boot === 'setup' || S.boot === 'login') { root.innerHTML = authView(); return; }
  if (S.boot === 'app' && S.data) { root.innerHTML = shell(); return; }
  root.innerHTML = `<div class="boot-splash"><span class="spinner"></span></div>`;
}

const ACT = {
  retryBoot() { S.boot = 'loading'; S.err = ''; render(); boot(); },
  menuOpen() { const a = $('.app'); if (a) a.classList.add('nav-open'); },
  menuClose() { const a = $('.app'); if (a) a.classList.remove('nav-open'); },
  lang() { S.lang = S.lang === 'ar' ? 'en' : 'ar'; store.set('hc_lang', S.lang); S.route = parseRoute(); render(); },
  theme() { S.theme = S.theme === 'dark' ? 'light' : 'dark'; store.set('hc_theme', S.theme); render(); },
  async refresh() { await reloadPanel(); showToast(L('تم تحديث البيانات', 'Data refreshed'), 'ok'); },
  async togglePayMethod(el) {
    const m = el.dataset.arg;
    const st = D();
    const methods = Array.isArray(st.settings.payment_methods) ? st.settings.payment_methods.slice() : [];
    const idx = methods.indexOf(m);
    if (idx >= 0) methods.splice(idx, 1); else methods.push(m);
    const r = await fetch('/api/admin/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payment_methods: methods }) });
    if (r.ok) { await loadPanel(); render(); showToast(L('تم', 'Done'), 'ok'); }
    else showToast(L('فشل', 'Failed'), 'err');
  },
  campCreate() { createCampaign(); },
  async campStatus(el) { await campaignStatus(el.dataset.id, el.dataset.status); },
  async campDelete(el) { await deleteCampaign(el.dataset.id); },
  commTab(el) { S.ui.commTab = el.dataset.arg; if (el.dataset.arg === 'staff') loadCommStaff(); if (el.dataset.arg === 'mailboxes') loadCommMailboxes(); render(); },
  async commSaveMailbox() {
    const addr = (document.getElementById('mbAddr') || {}).value || '';
    const name = (document.getElementById('mbName') || {}).value || '';
    if (!addr.trim()) { showToast(L('أدخل عنواناً', 'Enter an address'), 'err'); return; }
    await doAction('commSaveMailbox', { address: addr.trim(), name: name.trim() }, L('تم', 'Done'));
    await loadCommMailboxes();
  },
  async commToggleMailbox(el) { await doAction('commToggleMailbox', { id: el.dataset.arg }, L('تم', 'Done')); await loadCommMailboxes(); },
  async commDeleteMailbox(el) { const ok = await confirmBox(L('حذف العنوان؟', 'Delete address?'), '', L('حذف', 'Delete'), true); if (ok) { await doAction('commDeleteMailbox', { id: el.dataset.arg }, L('تم', 'Done')); await loadCommMailboxes(); } },
  commFilter(el) { S.ui.commFilter = el.dataset.arg; render(); },
  commNotifFilter(el) { S.ui.notifFilter = el.dataset.arg; render(); },
  async commMarkRead(el) { await doAction('commMarkRead', { id: el.dataset.id }, L('تم', 'Done')); },
  async commPinMsg(el) { await doAction('commPinMessage', { id: el.dataset.id }, L('تم', 'Done')); },
  async commArchiveMsg(el) { await doAction('commArchiveMessage', { id: el.dataset.id }, L('تم', 'Done')); },
  commOpenThread(el) { const box = document.getElementById('thread-' + el.dataset.id); if (box) { box.style.display = box.style.display === 'none' ? '' : 'none'; box.innerHTML = `<form data-form="commReply" data-parent="${el.dataset.id}"><textarea class="input" rows="3" data-form-field="crBody" placeholder="${esc(L('رد', 'Reply'))}"></textarea><button class="btn sm primary" type="submit" style="margin-top:6px">${L('إرسال رد', 'Send reply')}</button></form>`; } },
  async commPinNotif(el) { await doAction('commPinNotification', { id: el.dataset.id }, L('تم', 'Done')); },
  async commArchiveNotif(el) { await doAction('commArchiveNotification', { id: el.dataset.id }, L('تم', 'Done')); },
  async commMarkNotifRead(el) { await doAction('commMarkNotifRead', { id: el.dataset.id }, L('تم', 'Done')); },
  async commDeleteTemplate(el) { const ok = await confirmBox(L('حذف القالب؟', 'Delete template?'), '', L('حذف', 'Delete'), true); if (ok) await doAction('commDeleteTemplate', { id: el.dataset.id }, L('تم', 'Done')); },
  async commDeleteSignature(el) { const ok = await confirmBox(L('حذف التوقيع؟', 'Delete signature?'), '', L('حذف', 'Delete'), true); if (ok) await doAction('commDeleteSignature', { id: el.dataset.id }, L('تم', 'Done')); },
  async commToggleRule(el) { await doAction('commToggleRule', { id: el.dataset.id }, L('تم', 'Done')); },
  async commDeleteRule(el) { const ok = await confirmBox(L('حذف القاعدة؟', 'Delete rule?'), '', L('حذف', 'Delete'), true); if (ok) await doAction('commDeleteRule', { id: el.dataset.id }, L('تم', 'Done')); },
  async commSendBroadcast(el) { await doAction('commSendBroadcast', { id: el.dataset.id }, L('تم الإرسال', 'Sent')); },
  async commDeleteStaff(el) { const ok = await confirmBox(L('حذف الموظف؟', 'Delete staff?'), '', L('حذف', 'Delete'), true); if (ok) { await api('/comm/staff/' + encodeURIComponent(el.dataset.id), { method: 'DELETE' }); showToast(L('تم', 'Done'), 'ok'); await loadCommStaff(); } },
  async commProcessQueue() { await api('/comm/process', { method: 'POST', body: '{}' }); showToast(L('تمت المعالجة', 'Processed'), 'ok'); await reloadPanel(); },
  async logout() {
    try { await api('/logout', { method: 'POST', body: '{}' }); } catch {}
    S.admin = null; S.data = null; S.boot = 'login'; S.form = {}; S.err = '';
    if (location.hash) history.replaceState(null, '', location.pathname);
    render();
  },
  openOrder(el) { location.hash = '#/orders/' + el.dataset.arg; },
  ordersFilter(el) { S.ui.ordersFilter = el.dataset.arg; render(); },
  reportFilter(el) { S.ui.reportFilter = el.dataset.arg; render(); },
  auditMore() { S.ui.auditLimit += 60; render(); },
  toggleGroup(el) { const k = el.dataset.arg; S.ui.groups = S.ui.groups || {}; S.ui.groups[k] = S.ui.groups[k] ? 0 : 1; render(); },
  toggleNotif() { S.ui.notifOpen = !S.ui.notifOpen; S.ui.profileOpen = false; S.ui.searchOpen = false; render(); },
  toggleProfile() { S.ui.profileOpen = !S.ui.profileOpen; S.ui.notifOpen = false; S.ui.searchOpen = false; render(); },
  gsGo(el) { const h = el.dataset.hash || '#/dashboard'; S.ui.searchQ = ''; S.ui.searchOpen = false; const inp = document.getElementById('gsInput'); if (inp) inp.value = ''; const box = document.getElementById('gsResults'); if (box) { box.hidden = true; box.innerHTML = ''; } location.hash = h; },
  d1Page(el) {
    const dir = el.dataset.dir === 'prev' ? -1 : 1;
    const next = (S.ui.d1Offset || 0) + dir * (S.ui.d1Limit || 20);
    if (next < 0) return;
    if (dir > 0 && next >= (S.ui.d1Total || 0)) return;
    S.ui.d1Offset = next; loadD1Users();
  },
  d1Sort(el) {
    const field = el.dataset.sort;
    if (S.ui.d1Sort === field) S.ui.d1Order = S.ui.d1Order === 'asc' ? 'desc' : 'asc';
    else { S.ui.d1Sort = field; S.ui.d1Order = 'desc'; }
    S.ui.d1Offset = 0; loadD1Users();
  },
  d1View(el) { loadD1User(el.dataset.arg); },
  d1Close() { S.ui.d1Detail = null; render(); },
  async d1Role(el) {
    const [userId, role] = el.dataset.arg.split('|');
    const active = el.dataset.on === '1';
    const action = active ? 'revoke' : 'grant';
    if (action === 'revoke' && !(await confirmBox(L('سحب الدور؟', 'Revoke role?'), L(`سيتم سحب دور ${D1_ROLES[role] ? L(D1_ROLES[role][0], D1_ROLES[role][1]) : role} من المستخدم.`, `This removes the ${D1_ROLES[role] ? D1_ROLES[role][1] : role} role from the user.`), L('سحب', 'Revoke'), true))) return;
    S.busy = true; setBusy(true);
    try {
      await api('/users/' + encodeURIComponent(userId) + '/roles', { method: 'POST', body: JSON.stringify({ role, action }) });
      showToast(L('تم تحديث الأدوار', 'Roles updated'), 'ok');
      await loadD1Users(true);
      if (S.ui.d1Detail && S.ui.d1Detail.user && S.ui.d1Detail.user.id === userId) await loadD1User(userId); else render();
    } catch (e) { showToast(errText(e), 'err'); }
    finally { S.busy = false; setBusy(false); }
  },
  async verifyReceipt(el) { await doAction('verifyReceipt', { orderId: el.dataset.arg }, L('تم اعتماد الإيصال', 'Receipt verified')); },
  async refund(el) {
    const id = el.dataset.arg;
    const ok = await confirmBox(L('استرداد المبلغ', 'Refund payment'), L(`سيتم تسجيل استرداد مبلغ الطلب #${id} ولا يمكن التراجع عن ذلك.`, `This records a refund for order #${id} and cannot be undone.`), L('استرداد', 'Refund'), true);
    if (ok) await doAction('refund', { orderId: id }, L('تم تسجيل الاسترداد', 'Refund recorded'));
  },
  async reportStatus(el) {
    const [id, status] = el.dataset.arg.split('|');
    const r = D().trust.reports.find((x) => x.id === id);
    if (r && r.status === status) return;
    await doAction('reportStatus', { id, status }, L('تم تحديث حالة البلاغ', 'Report status updated'));
  },
  async openCase(el) {
    const [orderId, sub] = el.dataset.arg.split('|');
    const r = await doAction('caseOpen', { orderId, sub: +sub }, '');
    if (r && r.caseId) location.hash = '#/trust/cases/' + r.caseId;
  },
  pickOutcome(el) { S.ui.caseOutcome = el.dataset.arg; S.ui.caseErr = ''; render(); },
  async catToggle(el) {
    const id = el.dataset.id, active = el.dataset.active === '1' ? 0 : 1;
    S.busy = true; setBusy(true);
    try { await api('/categories/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ active }) }); showToast(L('تم', 'Done'), 'ok'); await loadAdminCats(true); }
    catch (e) { showToast(errText(e), 'err'); }
    finally { S.busy = false; setBusy(false); render(); }
  },
  async decideCase(el) {
    const id = el.dataset.arg;
    const note = (S.ui.caseNote || '').trim();
    if (note.length < 3) {
      S.ui.caseErr = L('اكتب سبب القرار وملاحظاتك (3 أحرف على الأقل) للتوثيق.', 'Write the decision reason and notes (at least 3 characters) for the record.');
      render();
      return;
    }
    S.ui.caseErr = '';
    await doAction('caseDecide', { id, outcome: S.ui.caseOutcome || 'none', note }, L('تم تسجيل القرار في السجل', 'Decision recorded in the audit log'));
  },
  async reviewImage(el) {
    const ok = el.dataset.approve === '1';
    await doAction('reviewImage', { id: el.dataset.arg, approve: ok, reason: S.ui.reason['img:' + el.dataset.arg] || '' }, ok ? L('تم اعتماد الصورة', 'Image approved') : L('تم رفض الصورة', 'Image rejected'));
  },
  async reviewRx(el) {
    const ok = el.dataset.approve === '1';
    await doAction('reviewPrescription', { id: el.dataset.arg, approve: ok, reason: S.ui.reason['rx:' + el.dataset.arg] || '' }, ok ? L('تم اعتماد الوصفة', 'Prescription approved') : L('تم رفض الوصفة', 'Prescription rejected'));
  },
  async userRole(el) {
    const [userId, role] = el.dataset.arg.split('|');
    const a = acc(userId);
    await doAction('userRole', { userId, role, on: !(a && a.roles.includes(role)) }, L('تم تحديث الأدوار', 'Roles updated'));
  },
  bizType(el) { S.form.bizTy = el.dataset.arg; render(); },
  async bizToggle(el) { await doAction('businessToggle', { id: el.dataset.arg }, L('تم تحديث حالة النشاط', 'Business status updated')); },
  toggleChip(el) { el.classList.toggle('on'); el.setAttribute('aria-pressed', el.classList.contains('on') ? 'true' : 'false'); },
  async saveSettings() { await doAction('settingsUpdate', { settings: collectSettings() }, L('تم حفظ الإعدادات', 'Settings saved')); },
  async resetDemo() {
    const ok = await confirmBox(L('إعادة تحميل البيانات التجريبية', 'Reload demo data'), L('سيتم استبدال الطلبات والبلاغات والنزاعات والتقييمات والسجل ببيانات تجريبية جديدة. الإعدادات والمستخدمون والأنشطة تبقى.', 'Orders, reports, disputes, ratings and the audit log will be replaced by fresh demo data. Settings, users and businesses stay.'), L('إعادة التحميل', 'Reload'), true);
    if (ok) await doAction('dataResetDemo', {}, L('تم تحميل البيانات التجريبية', 'Demo data loaded'));
  },
  async clearData() {
    const ok = await confirmBox(L('تفريغ بيانات التشغيل', 'Clear operational data'), L('سيتم حذف الطلبات والبلاغات والنزاعات والتقييمات وطلبات المراجعة. يبقى سجل تدقيق يوثق العملية.', 'Orders, reports, disputes, ratings and review requests will be deleted. An audit entry records the action.'), L('تفريغ', 'Clear'), true);
    if (ok) await doAction('dataClear', {}, L('تم تفريغ البيانات', 'Data cleared'));
  },
};

async function authCall(path, body) {
  if (S.busy) return;
  S.busy = true; S.err = ''; setBusy(true); render();
  try {
    const r = await api(path, { method: 'POST', body: JSON.stringify(body) });
    S.admin = r.admin; S.form = {}; S.err = ''; S.boot = 'app';
    S.busy = false; setBusy(false);
    await loadPanel();
  } catch (e) {
    S.busy = false; setBusy(false);
    S.err = errText(e);
    S.boot = path === '/setup' ? 'setup' : 'login';
    render();
  }
}

async function submitForm(form) {
  const name = form.dataset.form;
  const val = (n) => { const el = form.querySelector(`[data-form-field="${n}"]`); return el ? String(el.value || '').trim() : ''; };
  if (name === 'login') {
    const ident = (S.form.ident || '').trim(), password = S.form.password || '';
    if (!ident || !password) { S.err = L('أدخل رقم الهاتف أو البريد الإلكتروني وكلمة المرور.', 'Enter your phone number or email and password.'); render(); return; }
    await authCall('/login', { ident, password });
  } else if (name === 'setup') {
    const nm = (S.form.name || '').trim(), email = (S.form.email || '').trim(), phone = (S.form.phone || '').trim(), pw = S.form.password || '', pw2 = S.form.password2 || '';
    if (nm.length < 2) { S.err = L('أدخل اسمك (حرفان على الأقل).', 'Enter your name (at least 2 characters).'); render(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { S.err = L('أدخل بريدًا إلكترونيًا صالحًا.', 'Enter a valid email address.'); render(); return; }
    if (!/^[0-9+\s-]{6,20}$/.test(phone)) { S.err = L('أدخل رقم هاتف صالحًا.', 'Enter a valid phone number.'); render(); return; }
    if (pw.length < 8) { S.err = L('كلمة المرور يجب أن تكون 8 أحرف على الأقل.', 'Password must be at least 8 characters.'); render(); return; }
    if (pw !== pw2) { S.err = L('كلمتا المرور غير متطابقتين.', 'Passwords do not match.'); render(); return; }
    await authCall('/setup', { name: nm, email, phone, password: pw, demo: S.form.demo !== false });
  } else if (name === 'changePhone') {
    const phone = (S.form.apPhone || '').trim(), cur = S.form.apPassword || '';
    if (!/^[0-9+\s-]{6,20}$/.test(phone)) { S.err = L('أدخل رقم هاتف صالحًا.', 'Enter a valid phone number.'); render(); return; }
    if (!cur) { S.err = L('أدخل كلمة المرور للتأكيد.', 'Enter your password to confirm.'); render(); return; }
    S.busy = true; setBusy(true); S.err = '';
    try {
      const r = await api('/change-phone', { method: 'POST', body: JSON.stringify({ phone, currentPassword: cur }) });
      if (S.admin) S.admin.phone = (r && r.phone) || phone;
      S.form.apPhone = ''; S.form.apPassword = '';
      showToast(L('تم حفظ رقم الهاتف.', 'Phone number saved.'), 'ok');
    } catch (e) {
      S.err = errText(e);
    } finally {
      S.busy = false; setBusy(false); render();
    }
    return;
  } else if (name === 'changePassword') {
    const cur = S.form.cpCurrent || '';
    const nw = S.form.cpNew || '';
    const cf = S.form.cpConfirm || '';
    if (nw.length < 8) { S.err = L('كلمة المرور يجب أن تكون 8 أحرف على الأقل.', 'Password must be at least 8 characters.'); render(); return; }
    if (nw !== cf) { S.err = L('كلمتا المرور غير متطابقتين.', 'Passwords do not match.'); render(); return; }
    S.busy = true; setBusy(true); S.err = '';
    try {
      await api('/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: cur, newPassword: nw }) });
      S.form.cpCurrent = ''; S.form.cpNew = ''; S.form.cpConfirm = '';
      showToast(L('تم تغيير كلمة المرور.', 'Password changed.'), 'ok');
    } catch (e) {
      S.err = errText(e);
    } finally {
      S.busy = false; setBusy(false); render();
    }
    return;
  } else if (name === 'cat') {
    S.busy = true; setBusy(true);
    try {
      await api('/categories', { method: 'POST', body: JSON.stringify({ id: val('catId'), name_ar: val('catAr'), name_en: val('catEn'), icon: val('catIcon'), type: val('catType'), sort: +val('catSort') || 0 }) });
      showToast(L('تمت الإضافة', 'Added'), 'ok');
      S.form.catId = ''; S.form.catAr = ''; S.form.catEn = ''; S.form.catSort = '0';
      await loadAdminCats(true);
    } catch (e) { showToast(errText(e), 'err'); }
    finally { S.busy = false; setBusy(false); render(); }
  } else if (name === 'biz') {
    const r = await doAction('businessCreate', { ty: S.form.bizTy || 'rest', name: val('bizName'), nm: val('bizNm'), ownerId: val('bizOwner'), city: val('bizCity') }, L('تم إنشاء النشاط', 'Business created'));
    if (r) { S.form.bizName = ''; S.form.bizNm = ''; render(); }
  } else if (name === 'user') {
    const r = await doAction('userCreate', { name: val('userName'), nm: val('userNm'), phone: val('userPhone') }, L('تمت إضافة المستخدم', 'User added'));
    if (r) { S.form.userName = ''; S.form.userNm = ''; S.form.userPhone = ''; render(); }
  } else if (name === 'commCompose') {
    const r = await doAction('commSendMessage', {
      to: { name: val('cmName'), phone: val('cmPhone'), email: val('cmEmail') },
      subject: val('cmSubject'), body: val('cmBody'), category: val('cmCategory'), assignedTo: val('cmAssign'), orderId: val('cmOrder'),
    }, L('تم حفظ الرسالة', 'Message saved'));
    if (r) { S.form.cmName = ''; S.form.cmPhone = ''; S.form.cmEmail = ''; S.form.cmSubject = ''; S.form.cmBody = ''; S.form.cmOrder = ''; S.ui.commFilter = 'all'; render(); }
  } else if (name === 'commReply') {
    const parent = form.dataset.parent;
    const body = val('crBody');
    if (!body) { showToast(L('اكتب ردًا', 'Write a reply'), 'err'); return; }
    await doAction('commSendMessage', { to: {}, subject: 'Re:', body, threadId: parent, channels: ['inapp'] }, L('تم إرسال الرد', 'Reply sent'));
    S.ui.commFilter = 'all';
  } else if (name === 'commNotif') {
    const channels = (val('cnChannels') || 'inapp').split(',').map((s) => s.trim()).filter(Boolean);
    const roles = (val('cnRoles') || 'admin').split(',').map((s) => s.trim()).filter(Boolean);
    const r = await doAction('commCreateNotification', {
      title: val('cnTitle'), body: val('cnBody'), level: val('cnLevel'), displayMs: +val('cnDisplay') || 8000,
      retainDays: +val('cnRetain') || 30, deepLink: val('cnDeep'), channels, audience: { roles }, pinned: !!S.form.cnPinned,
    }, L('تم إنشاء الإشعار', 'Notification created'));
    if (r) { S.form.cnTitle = ''; S.form.cnBody = ''; render(); }
  } else if (name === 'commEmail') {
    // template/signature insertion client-side not needed; send as-is
    const r = await doAction('commSendEmail', {
      to: val('ceTo'), toName: val('ceName'), subject: val('ceSubject'), text: val('ceBody'), category: 'general',
    }, L('تم إرسال البريد', 'Email sent'));
    if (r) { S.form.ceTo = ''; S.form.ceSubject = ''; S.form.ceBody = ''; render(); }
  } else if (name === 'commTemplate') {
    const r = await doAction('commCreateTemplate', { name: val('ctName'), subject: val('ctSubject'), body: val('ctBody') }, L('تم', 'Done'));
    if (r) { S.form.ctName = ''; S.form.ctSubject = ''; S.form.ctBody = ''; render(); }
  } else if (name === 'commSignature') {
    const r = await doAction('commCreateSignature', { name: val('csName'), html: val('csHtml') }, L('تم', 'Done'));
    if (r) { S.form.csName = ''; S.form.csHtml = ''; render(); }
  } else if (name === 'commRule') {
    let recipients = {}; try { recipients = JSON.parse(val('crRecipients') || '{}'); } catch { recipients = { roles: ['admin'] }; }
    const channels = (val('crChannels') || 'inapp').split(',').map((s) => s.trim()).filter(Boolean);
    const r = await doAction('commCreateRule', {
      event: val('crEvent'), priority: val('crPriority'), displayMs: +val('crDisplay') || 8000,
      retainDays: +val('crRetain') || 30, recipients, channels, template: val('crTemplate'), dedupWindowSec: +val('crDedup') || 300,
    }, L('تم', 'Done'));
    if (r) { S.form.crEvent = ''; render(); }
  } else if (name === 'commBroadcast') {
    let audience = {}; try { audience = JSON.parse(val('cbAudience') || '{}'); } catch { audience = { roles: ['customer'] }; }
    const channels = (val('cbChannels') || 'inapp').split(',').map((s) => s.trim()).filter(Boolean);
    const r = await doAction('commCreateBroadcast', {
      subject: val('cbSubject'), body: val('cbBody'), audience, channels, scheduledAt: +val('cbSched') || 0,
    }, L('تم', 'Done'));
    if (r) { S.form.cbSubject = ''; S.form.cbBody = ''; render(); }
  } else if (name === 'commStaff') {
    const r = await api('/comm/staff', { method: 'POST', body: JSON.stringify({
      name: val('csfName'), email: val('csfEmail'), phone: val('csfPhone'), password: val('csfPassword'), role: val('csfRole'), dept: val('csfDept'),
    }) });
    if (r && r.ok) { showToast(L('تم', 'Done'), 'ok'); S.form.csfName = ''; S.form.csfEmail = ''; S.form.csfPhone = ''; S.form.csfPassword = ''; await loadCommStaff(); }
    else showToast(L('فشل', 'Failed'), 'err');
  } else if (name === 'commVersion') {
    await doAction('commSetVersion', { current: val('cvCurrent'), latest: val('cvLatest'), updateUrl: val('cvUrl') }, L('تم', 'Done'));
  }
}

function filterRows(input) {
  const q = input.value.trim().toLowerCase();
  const scope = input.closest('.card') || document;
  $$('tr[data-search]', scope).forEach((tr) => { tr.style.display = !q || tr.dataset.search.includes(q) ? '' : 'none'; });
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn(el);
});
// Close header menus when clicking outside them.
document.addEventListener('click', (e) => {
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest('#gsWrap') || t.closest('.menu-wrap')) return;
  if (!(S.ui.notifOpen || S.ui.profileOpen || S.ui.searchOpen)) return;
  const wasOpen = S.ui.notifOpen || S.ui.profileOpen;
  S.ui.notifOpen = false; S.ui.profileOpen = false; S.ui.searchOpen = false;
  if (wasOpen) render();
  else { const box = document.getElementById('gsResults'); if (box) box.hidden = true; }
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (!S.busy) submitForm(f);
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.dataset.formField) S.form[t.dataset.formField] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.camp) S.campForm[t.dataset.camp] = t.value;
  if (t.dataset.gsInput !== undefined) {
    S.ui.searchQ = t.value; S.ui.searchOpen = true;
    const box = document.getElementById('gsResults');
    if (box) { const q = String(t.value || '').trim(); if (q.length >= 2) { box.hidden = false; box.innerHTML = gsResultsHtml(q); } else { box.hidden = true; box.innerHTML = ''; } }
    return;
  }
  if (t.dataset.tableSearch !== undefined) filterRows(t);
  if (t.dataset.commSearch !== undefined) { S.ui.commSearch = t.value; render(); }
  if (t.dataset.d1Search !== undefined) { S.ui.d1Search = t.value; S.ui.d1Offset = 0; clearTimeout(window.__d1t); window.__d1t = setTimeout(() => { loadD1Users(true); }, 350); }
  if (t.dataset.reason) S.ui.reason[t.dataset.reason] = t.value;
  if (t.dataset.caseNote !== undefined) S.ui.caseNote = t.value;
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.dataset.formField) S.form[t.dataset.formField] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.ui) { S.ui[t.dataset.ui] = t.value; S.ui.auditLimit = 60; render(); }
  if (t.dataset.d1Filter) { S.ui[t.dataset.d1Filter] = t.value; S.ui.d1Offset = 0; loadD1Users(); }
  if (t.dataset.campFile !== undefined) {
    const file = t.files && t.files[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { showToast(L('نوع ملف غير مدعوم.', 'Unsupported file type.'), 'err'); return; }
    if (file.size > 200 * 1024) { showToast(L('الصورة كبيرة جداً (الحد 200KB).', 'Image too large (max 200KB).'), 'err'); return; }
    const reader = new FileReader();
    reader.onload = () => { S.campForm.image = String(reader.result || ''); render(); };
    reader.readAsDataURL(file);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target && e.target.matches && e.target.matches('tr.clickable')) { e.preventDefault(); e.target.click(); }
});
window.addEventListener('hashchange', () => {
  S.route = parseRoute();
  S.ui.notifOpen = false; S.ui.profileOpen = false; S.ui.searchOpen = false;
  const a = document.querySelector('.app');
  if (a) a.classList.remove('nav-open');
  window.scrollTo(0, 0);
  render();
});

setInterval(async () => {
  if (S.boot !== 'app' || document.hidden || S.busy || !S.data) return;
  if (S.route.page === 'settings' || S.route.page === 'livemap') return;
  const ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
  const ov = document.getElementById('overlay-root');
  if (ov && ov.innerHTML) return;
  const y = window.scrollY;
  await loadPanel(true);
  if (S.boot === 'app') { render(); window.scrollTo(0, y); }
}, 30000);

async function boot() {
  try {
    const st = await api('/status');
    if (!st.hasAdmin) { S.boot = 'setup'; render(); return; }
    if (!st.authed) { S.boot = 'login'; render(); return; }
    S.admin = st.admin;
    await loadPanel();
  } catch (e) {
    S.boot = 'error'; S.err = errText(e); render();
  }
}

S.route = parseRoute();
render();
boot();
