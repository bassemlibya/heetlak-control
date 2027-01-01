/* ===== HEETLAK v11 — Customer Account Center (server-backed, same identity session + D1) ===== */
(function () {
  'use strict';
  const A = () => S.acct;
  S.acct = { loading: false, loaded: false, err: '', profile: null, stats: null, addresses: null, wallet: null, txPage: 1, orders: { list: null, total: 0, page: 1, limit: 8, status: 'all', q: '', from: '', to: '' }, order: null, reviews: null, tickets: null, ticket: null, sessions: null, msg: '', msgT: 0 };
  S.adD = S.adD || null;

  const st = document.createElement('style');
  st.textContent = '#view>*{flex-shrink:0}.sk{background:linear-gradient(90deg,var(--line) 25%,var(--tint) 37%,var(--line) 63%);background-size:400% 100%;animation:sk 1.2s ease infinite;border-radius:10px;height:14px;display:block}@keyframes sk{0%{background-position:100% 0}100%{background-position:0 0}}.acbar{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.acbar .st b{font-size:18px}.acbar .st span{font-size:10px}.acav{width:64px;height:64px;border-radius:50%;background:var(--pri);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:24px;background-size:cover;background-position:center;flex:none}.acmsg{display:flex;gap:8px;align-items:center;padding:10px 12px;border-radius:14px;font-size:13px;margin-bottom:10px}.acmsg.ok{background:var(--okbg);color:var(--ok)}.acmsg.err{background:var(--errbg);color:var(--err)}.acmsg.warn{background:var(--warnbg);color:var(--warn)}.acstages{display:flex;align-items:center;gap:4px}.acstages i{flex:1;height:6px;border-radius:9px;background:var(--line)}.acstages i.on{background:var(--pri)}.acrev{border:1px solid var(--line);border-radius:14px;padding:10px;display:flex;flex-direction:column;gap:8px}.msgs{display:flex;flex-direction:column;gap:8px;max-height:46vh;overflow:auto}';
  document.head.appendChild(st);

  const P = () => API_BASE;
  const msg = (text, type, ms) => { S.acct.msg = text; S.acct.msgType = type || 'ok'; S.acct.msgT = Date.now() + (ms || 4000); render(); };
  const errTxt = (e) => {
    const c = (e && e.code) || '';
    const M = {
      unauthorized: ['انتهت الجلسة. سجّل الدخول من جديد.', 'Session expired. Sign in again.'],
      network: ['تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.', 'Could not reach the server. Check your connection and try again.'],
      name_required: ['أدخل اسمك الكامل (حرفان على الأقل).', 'Enter your full name (at least 2 characters).'],
      bad_email: ['صيغة البريد الإلكتروني غير صحيحة.', 'Invalid email address.'],
      bad_avatar: ['الصورة غير مقبولة أو كبيرة جداً.', 'The image is not accepted or is too large.'],
      bad_phone: ['أدخل رقماً ليبياً صحيحاً (مثال 0912345678).', 'Enter a valid Libyan number (e.g. 0912345678).'],
      phone_taken: ['هذا الرقم مسجّل لحساب آخر.', 'This number belongs to another account.'],
      same_phone: ['هذا هو رقمك الحالي.', 'This is already your current number.'],
      bad_code: ['الرمز غير صحيح.', 'Incorrect code.'],
      code_expired: ['انتهت صلاحية الرمز. أعد الإرسال.', 'The code expired. Send it again.'],
      locked: ['محاولات كثيرة. حاول لاحقاً.', 'Too many attempts. Try later.'],
      address_required: ['أدخل تفاصيل العنوان (الحي أو الشارع أو معلم قريب).', 'Enter address details (area, street or landmark).'],
      bad_lat: ['إحداثيات خط العرض غير صحيحة.', 'Invalid latitude.'],
      bad_lng: ['إحداثيات خط الطول غير صحيحة.', 'Invalid longitude.'],
      bad_coordinates: ['حدّد الموقع على الخريطة أو استخدم موقعك الحالي.', 'Set the location on the map or use your current location.'],
      location_outside_libya: ['الموقع المحدد خارج نطاق ليبيا.', 'The chosen location is outside Libya.'],
      total_mismatch: ['قيمة الطلب غير صحيحة. أعد المحاولة.', 'The order total is not valid. Try again.'],
      insufficient_balance: ['رصيد المحفظة غير كافٍ.', 'Not enough wallet balance.'],
      address_required_order: ['أدخل عنوان التسليم.', 'Enter a delivery address.'],
      cancel_not_allowed: ['لا يمكن إلغاء الطلب بعد خروجه للتوصيل. تواصل مع الدعم.', 'The order cannot be cancelled after it leaves for delivery. Contact support.'],
      already_cancelled: ['الطلب ملغى مسبقاً.', 'The order is already cancelled.'],
      order_not_delivered: ['يمكن التقييم بعد تسليم الطلب فقط.', 'You can rate only after the order is delivered.'],
      no_courier: ['لم يُسند مندوب لهذا الطلب.', 'No courier is assigned to this order.'],
      duplicate_review: ['سبق تقييم هذا الطلب. يمكنك تعديل التقييم.', 'This order was already rated. You can edit the rating.'],
      edit_window_closed: ['انتهت مدة تعديل التقييم (7 أيام).', 'The edit window has closed (7 days).'],
      review_rejected: ['لا يمكن تعديل تقييم مرفوض.', 'A rejected rating cannot be edited.'],
      bad_rating: ['اختر تقييماً من 1 إلى 5 نجوم.', 'Choose a rating from 1 to 5 stars.'],
      bad_category: ['اختر نوع المشكلة.', 'Choose the problem type.'],
      subject_required: ['أدخل موضوعاً قصيراً (3 أحرف على الأقل).', 'Enter a short subject (at least 3 characters).'],
      message_required: ['أدخل تفاصيل أكثر.', 'Enter more details.'],
      ticket_closed: ['التذكرة مغلقة. أنشئ تذكرة جديدة.', 'The ticket is closed. Create a new ticket.'],
      bad_order: ['الطلب المحدد غير صالح.', 'The selected order is not valid.'],
      wrong_password: ['كلمة المرور الحالية غير صحيحة.', 'The current password is incorrect.'],
      weak_password: ['كلمة المرور الجديدة ضعيفة: 8 أحرف على الأقل مع حروف وأرقام.', 'The new password is weak: 8+ characters with letters and numbers.'],
      confirm_required: ['يلزم تأكيد الحذف كتابةً.', 'Written confirmation is required.'],
      bad_amount: ['أدخل مبلغاً بين 1 و 300 د.ل.', 'Enter an amount between 1 and 300 LYD.'],
      unsupported_method: ['وسيلة الدفع غير مدعومة بعد.', 'This payment method is not supported yet.'],
      bad_item: ['أحد أصناف الطلب غير صالح.', 'An order item is not valid.'],
      items_required: ['السلة فارغة.', 'Your cart is empty.'],
      forbidden: ['طلب غير مسموح.', 'Request not allowed.'],
      bad_request: ['طلب غير صالح.', 'Invalid request.'],
    };
    const x = M[c];
    return x ? L(x[0], x[1]) : (L('حدث خطأ. أعد المحاولة.', 'Something went wrong. Try again.') + (c ? ' (' + c + ')' : ''));
  };
  async function req(method, path, body) {
    if (!P()) { const e = new Error('network'); e.code = 'network'; throw e; }
    let r;
    try { r = await fetch(P() + path, { method, credentials: 'include', headers: { 'content-type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined }); }
    catch (e) { const er = new Error('network'); er.code = 'network'; throw er; }
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok) { const er = new Error((j && j.error) || ('http_' + r.status)); er.code = (j && j.error) || ('http_' + r.status); er.status = r.status; throw er; }
    return j || {};
  }
  const busy = (k, on) => { S.busy = S.busy || {}; if (on) S.busy[k] = 1; else delete S.busy[k]; };
  const isBusy = (k) => !!(S.busy && S.busy[k]);

  async function load(force) {
    if (!P()) return;
    if (A().loading) return;
    if (A().loaded && !force) return;
    A().loading = true; A().err = '';
    if (S.s.n === 'me' || S.role === 'c') render();
    try {
      if (DB.me === 'u0') { try { await Repo.syncMe(); } catch (e) {} }
      if (DB.me === 'u0') { A().profile = null; A().err = 'unauthorized'; A().loaded = true; A().loading = false; render(); return; }
      const [pf, stt] = await Promise.all([req('GET', '/api/account/profile'), req('GET', '/api/account/stats')]);
      A().profile = pf; A().stats = stt; A().loaded = true; A().err = '';
    } catch (e) {
      if (e.code === 'unauthorized') { A().profile = null; A().err = 'unauthorized'; }
      else { A().err = e.code || 'network'; }
    }
    A().loading = false; render();
  }
  async function loadAddresses() { const r = await req('GET', '/api/account/addresses'); A().addresses = r.addresses || []; }
  async function loadWallet(page) { A().txPage = page || A().txPage || 1; const r = await req('GET', '/api/account/wallet?limit=20&page=' + A().txPage); A().wallet = r; }
  async function refreshStats() { try { A().stats = await req('GET', '/api/account/stats'); } catch (e) {} }

  function banner() {
    let h = '';
    if (A().msg && Date.now() < (A().msgT || 0)) h += `<div class="acmsg ${A().msgType || 'ok'}">${ic(A().msgType === 'err' ? 'alert' : 'check', 18)}<span class="sp">${esc(A().msg)}</span></div>`;
    if (A().err && A().err !== 'unauthorized') h += `<div class="acmsg err">${ic('alert', 18)}<span class="sp">${esc(errTxt({ code: A().err }))}</span>${A().err === 'network' ? `<button class="chip on" data-a="acRetry">${L('إعادة المحاولة', 'Retry')}</button>` : ''}</div>`;
    return h;
  }
  function skel() {
    return `<div class="row"><h1 class="sp" style="font-size:26px">${L('حسابي', 'My account')}</h1></div>${banner()}<div class="card" style="display:flex;gap:12px;align-items:center"><span class="sk" style="width:64px;height:64px;border-radius:50%"></span><div class="sp"><span class="sk" style="width:55%;margin-bottom:8px"></span><span class="sk" style="width:35%"></span></div></div><div class="acbar">${[1, 2, 3, 4, 5].map(() => `<div class="st"><span class="sk" style="width:60%;margin:2px auto 6px"></span><span class="sk" style="width:80%;margin:0 auto;height:9px"></span></div>`).join('')}</div><div class="card"><span class="sk" style="width:70%;margin-bottom:10px"></span><span class="sk" style="width:90%;margin-bottom:8px"></span><span class="sk" style="width:80%"></span></div>`;
  }
  function guard() {
    if (!P()) return emptyC('alert', L('لا يوجد اتصال بالخادم', 'No server connection'), L('إعدادات التطبيق تحتاج خادماً. أعد المحاولة لاحقاً.', 'App settings need a server. Try again later.'));
    if (A().loading && !A().loaded) return skel();
    if (!A().profile) {
      if (A().err === 'unauthorized') return emptyC('user', L('سجّل دخولك لإدارة حسابك', 'Sign in to manage your account'), L('طلباتك وعناوينك ومحفظتك وتقييماتك وإعداداتك.', 'Your orders, addresses, wallet, ratings and settings.')) + `<button class="btn p" data-a="go:login">${L('تسجيل الدخول', 'Sign in')}</button>`;
      return banner() + emptyC('alert', L('تعذّر تحميل الحساب', 'Could not load the account'), L('تحقق من الاتصال وأعد المحاولة.', 'Check your connection and try again.')) + `<button class="btn p" data-a="acRetry">${L('إعادة المحاولة', 'Retry')}</button>`;
    }
    return null;
  }
  const phoneTxt = (p) => { const s = String(p || ''); if (s === '018926942830') return '+218 0926942830'; return s ? '+218 ' + s.slice(1) : ''; };
  const avatarHtml = (pf, size) => {
    const u = pf.user, av = pf.profile && pf.profile.avatar;
    if (av) return `<span class="acav" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px;background-image:url(${av})"></span>`;
    return `<span class="acav" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px">${esc((u.name || '?').trim().charAt(0))}</span>`;
  };
  const ST_LBL = { pending: ['w', 'بانتظار القبول', 'Pending'], confirmed: ['w', 'تم القبول', 'Confirmed'], preparing: ['w', 'قيد التجهيز', 'Preparing'], out_for_delivery: ['w', 'في الطريق', 'Out for delivery'], delivered: ['ok', 'تم التسليم', 'Delivered'], cancelled: ['e', 'ملغاة', 'Cancelled'] };
  const PST_LBL = { cod: ['', 'الدفع عند الاستلام', 'Cash on delivery'], pending: ['w', 'بانتظار الدفع', 'Awaiting payment'], pending_review: ['w', 'بانتظار اعتماد الإيصال', 'Receipt under review'], paid: ['ok', 'مدفوع', 'Paid'], refund_pending: ['w', 'استرداد قيد المعالجة', 'Refund pending'], refunded: ['n', 'تم الاسترداد', 'Refunded'], failed: ['e', 'فشل الدفع', 'Failed'] };
  const TX_LBL = { completed: ['ok', 'مكتملة', 'Completed'], pending: ['w', 'معلّقة', 'Pending'], failed: ['e', 'مرفوضة', 'Failed'], refunded: ['n', 'مستردة', 'Refunded'] };
  const stBadge = (s) => { const b = ST_LBL[s] || ['w', s, s]; return `<span class="bd ${b[0]}">${esc(L(b[1], b[2]))}</span>`; };
  const pstBadge = (s) => { const b = PST_LBL[s] || ['', s, s]; return `<span class="bd ${b[0]}">${esc(L(b[1], b[2]))}</span>`; };
  const kindIc = (k, ty) => k === 'home' ? 'home' : k === 'work' ? 'briefcase' : ty === 'rest' ? 'fork' : ty === 'phar' ? 'pill' : ty === 'groc' ? 'bask' : 'store';

  /* ---------- action toasts with auto-clear ---------- */
  const _render0 = render;
  window.__acTick = setInterval(() => { if (A().msg && Date.now() >= (A().msgT || 0)) { A().msg = ''; if (['me', 'orders', 'aorder', 'profileEdit', 'addresses', 'addrEdit', 'wallet', 'walletTx', 'payMethods', 'refunds', 'topup', 'reviews', 'support', 'ticket', 'settings', 'sessions', 'setPass', 'delAcct', 'appInfo', 'faq'].includes(S.s.n)) render(); } }, 800);

  /* ================= ACCOUNT HOME ================= */
  function logoutBox() {
    return `<div style="margin-top:16px">${S.acSure ? `<div class="card" style="border:2px solid var(--err);display:flex;flex-direction:column;gap:8px"><b>${L('هل تريد تسجيل الخروج؟', 'Do you want to log out?')}</b><p class="muted" style="font-size:13px">${L('لن يُحذف حسابك أو طلباتك أو محفظتك أو عناوينك.', 'Your account, orders, wallet and addresses will not be deleted.')}</p><div class="row"><button class="btn d sp" data-a="acLogoutYes">${ic('logout', 18)} ${L('تسجيل الخروج', 'Log out')}</button><button class="btn g sp" data-a="acSure">${L('إلغاء', 'Cancel')}</button></div></div>` : `<button class="btn d" style="width:100%;min-height:48px" data-a="acLogoutAsk">${ic('logout', 18)} ${L('تسجيل الخروج', 'Log out')}</button>`}</div>`;
  }
  function businessCard() {
    const sh = window.HL_SHELL;
    if (!sh || !['m', 'r', 'p', 'h'].includes(S.role)) return '';
    const list = sh.bizes || [];
    let b = null;
    for (const x of list) if (x.business_id === S.bizId) b = x;
    if (!b) b = list[0] || null;
    if (!b) return '';
    const ty = ({ rest: L('مطعم', 'Restaurant'), phar: L('صيدلية', 'Pharmacy'), groc: L('سوبرماركت', 'Supermarket'), ret: L('متجر', 'Store'), hb: L('عمل منزلي', 'Home business') })[b.type] || b.type || '';
    const nm = S.lang === 'ar' ? (b.name_ar || b.name_en) : (b.name_en || b.name_ar) || '';
    const open = b.is_open === 1 || b.is_open === true;
    return `<div class="card" style="display:flex;flex-direction:column;gap:6px"><div class="row"><b class="sp">${esc(nm)}</b><span class="bd ${open ? 'ok' : 'e'}">${open ? L('مفتوح', 'Open') : L('مغلق', 'Closed')}</span></div><div class="muted" style="font-size:13px">${esc(ty)}</div>${list.length > 1 ? `<div class="chips" style="flex-wrap:wrap;margin-top:4px">${list.map(x => `<button class="chip ${x.business_id === b.business_id ? 'on' : ''}" data-a="hlBiz:${esc(x.business_id)}">${esc(S.lang === 'ar' ? (x.name_ar || x.name_en) : (x.name_en || x.name_ar))}</button>`).join('')}</div>` : ''}</div>`;
  }
  function roleMe() {
    if (P() && !A().loaded && !A().loading) load();
    const g = guard(); if (g) return g;
    const pf = A().profile, u = pf.user;
    const since = u.createdAt ? new Date(u.createdAt).toLocaleDateString(S.lang === 'ar' ? 'ar-LY' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
    const rt = ({ k: L('مندوب', 'Courier'), m: L('تاجر', 'Merchant'), r: L('صاحب مطعم', 'Restaurant owner'), p: L('صيدلي', 'Pharmacy'), h: L('عمل منزلي', 'Home business'), a: L('إدارة', 'Admin') })[S.role] || '';
    const admin = S.role === 'a' ? `<p class="sec">${L('الإدارة', 'Admin')}</p>${grp([arow('shield', L('لوحة التحكم', 'Control panel'), L('فتح HEETLAK CONTROL', 'Open HEETLAK CONTROL'), 'openControl')])}` : '';
    return `<div class="row"><h1 class="sp" style="font-size:26px">${L('حسابي', 'My account')}</h1><button class="ib s" data-a="go:settings" aria-label="${L('الإعدادات', 'Settings')}">${ic('set', 22)}</button></div>${banner()}
<div class="card" style="display:flex;flex-direction:column;gap:12px">
 <div class="row">${avatarHtml(pf, 64)}<div class="sp" style="min-width:0"><b style="font-size:18px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.name)}</b><div class="muted row" style="gap:5px;margin-top:3px">${ic('phone', 14)}<bdi dir="ltr">${phoneTxt(u.phone)}</bdi></div><div style="margin-top:7px;display:flex;gap:6px;flex-wrap:wrap"><span class="bd ${u.phoneVerified ? 'ok' : 'w'}">${ic('shield', 12)} ${u.phoneVerified ? L('حساب موثّق', 'Verified account') : L('الهاتف غير موثّق', 'Phone not verified')}</span>${rt ? `<span class="bd">${esc(rt)}</span>` : ''}<span class="bd">${L('عضو منذ', 'Member since')} ${esc(since)}</span></div></div></div>
 <button class="btn s" style="min-height:44px" data-a="go:profileEdit">${ic('edit', 18)} ${L('تعديل الملف الشخصي', 'Edit profile')}</button>
</div>
${businessCard()}${admin}
<p class="sec">${L('الحساب', 'Account')}</p>${grp([arow('info', L('معلومات التطبيق', 'App info'), L('الشروط، الخصوصية، الاسترجاع، HAOMA', 'Terms, privacy, refunds, HAOMA'), 'go:appInfo')])}
${logoutBox()}`;
  }
  const meOld = V.me;
  V.me = function () {
    if (S.role !== 'c') return roleMe();
    if (P() && !A().loaded && !A().loading) load();
    const g = guard(); if (g) return g;
    const pf = A().profile, u = pf.user;
    const s = A().stats || { active: 0 };
    const since = u.createdAt ? new Date(u.createdAt).toLocaleDateString(S.lang === 'ar' ? 'ar-LY' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
    return `<div class="row"><h1 class="sp" style="font-size:26px">${L('حسابي', 'My account')}</h1><button class="ib s" data-a="go:settings" aria-label="${L('الإعدادات', 'Settings')}">${ic('set', 22)}</button></div>${banner()}
<div class="card" style="display:flex;flex-direction:column;gap:12px">
 <div class="row">${avatarHtml(pf, 64)}<div class="sp" style="min-width:0"><b style="font-size:18px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.name)}</b><div class="muted row" style="gap:5px;margin-top:3px">${ic('phone', 14)}<bdi dir="ltr">${phoneTxt(u.phone)}</bdi></div>${u.email ? `<div class="muted row" style="gap:5px;margin-top:2px">${ic('mail', 14)}<bdi dir="ltr" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.email)}</bdi></div>` : ''}<div style="margin-top:7px;display:flex;gap:6px;flex-wrap:wrap"><span class="bd ${u.phoneVerified ? 'ok' : 'w'}">${ic('shield', 12)} ${u.phoneVerified ? L('حساب موثّق', 'Verified account') : L('الهاتف غير موثّق', 'Phone not verified')}</span><span class="bd">${L('عضو منذ', 'Member since')} ${esc(since)}</span></div></div></div>
 <button class="btn s" style="min-height:44px" data-a="go:profileEdit">${ic('edit', 18)} ${L('تعديل الملف الشخصي', 'Edit profile')}</button>
</div>
<p class="sec">${L('طلباتي', 'My orders')}</p>${grp([
      arow('list', L('طلباتي', 'My orders'), L('تصفية، تفاصيل، إعادة طلب، إلغاء', 'Filter, details, reorder, cancel'), 'go:orders', s.active ? `<span class="bd w">${s.active}</span>` : '')
    ])}
<p class="sec">${L('العناوين والمحفظة', 'Addresses & wallet')}</p>${grp([
      arow('pin', L('عناويني', 'My addresses'), L('إضافة وتعديل وحذف وتحديد الافتراضي', 'Add, edit, delete and set default'), 'go:addresses'),
      arow('wallet', L('المحفظة', 'Wallet'), L('الرصيد وسجل المعاملات والمستردات', 'Balance, transactions and refunds'), 'go:wallet', A().wallet ? `<b style="font:700 14px Inter" dir="ltr">${m(A().wallet.balance || 0)}</b>` : '')
    ])}
<p class="sec">${L('الدعم', 'Support')}</p>${grp([
      arow('star', L('التقييمات', 'Ratings'), L('قيّم المتاجر والمندوبين', 'Rate stores and couriers'), 'go:reviews'),
      arow('chat', L('الدعم والمساعدة', 'Support & help'), L('التذاكر والأسئلة الشائعة', 'Tickets and FAQ'), 'go:support')
    ])}
<p class="sec">${L('الحساب', 'Account')}</p>${grp([
      arow('info', L('معلومات التطبيق', 'App info'), L('الشروط، الخصوصية، الاسترجاع، HAOMA', 'Terms, privacy, refunds, HAOMA'), 'go:appInfo')
    ])}
${logoutBox()}`;
  };

  /* ================= PROFILE ================= */
  V.profileEdit = function () {
    const g = guard(); if (g) return g;
    const pf = A().profile, u = pf.user, pr = S.acct.phoneReq;
    const since = u.createdAt ? new Date(u.createdAt).toLocaleString(S.lang === 'ar' ? 'ar-LY' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
    let phoneBox = '';
    if (!pr) phoneBox = `<button class="btn s" data-a="acPhoneStart">${ic('phone', 18)} ${L('تغيير رقم الهاتف (رمز OTP)', 'Change mobile number (OTP)')}</button>`;
    else if (pr.step === 1) phoneBox = `<div><label class="lb" for="ac_np">${L('رقم الهاتف الجديد', 'New mobile number')}</label><div class="in"><span class="pre" dir="ltr">+218</span><input id="ac_np" dir="ltr" inputmode="tel" placeholder="09X XXX XXXX" value="${esc(pr.p || '')}" style="text-align:start"></div><div class="row" style="margin-top:8px"><button class="btn p sp" data-a="acPhoneReq">${L('إرسال رمز التحقق', 'Send verification code')}</button><button class="btn g sp" data-a="acPhoneCancel">${L('إلغاء', 'Cancel')}</button></div></div>`;
    else phoneBox = `<div class="card" style="background:var(--tint);display:flex;flex-direction:column;gap:8px"><b>${L('أدخل رمز التحقق المرسل إلى', 'Enter the code sent to')} <bdi dir="ltr">${phoneTxt(pr.phone)}</bdi></b><div class="in"><input id="ac_code" inputmode="numeric" autocomplete="one-time-code" maxlength="4" dir="ltr" placeholder="1234" value=""></div><div class="row"><button class="btn p sp" data-a="acPhoneConfirm">${L('تأكيد الرقم الجديد', 'Confirm new number')}</button><button class="btn s sp" data-a="acPhoneReq" ${isBusy('ph') ? 'disabled' : ''}>${L('إعادة الإرسال', 'Resend')}</button><button class="btn g sp" data-a="acPhoneCancel">${L('إلغاء', 'Cancel')}</button></div><div class="muted" style="font-size:12px">${L('صلاحية الرمز 10 دقائق. لا يمكن استخدام رقم مسجّل لحساب آخر.', 'The code is valid for 10 minutes. A number used by another account cannot be used.')}</div></div>`;
    return `${head(L('الملف الشخصي', 'Profile'), 'me')}${banner()}
<div class="card" style="display:flex;flex-direction:column;align-items:center;gap:8px">${avatarHtml(pf, 88)}<div class="row" style="justify-content:center;gap:8px"><label class="chip on" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">${ic('edit', 15)} ${L('تغيير الصورة', 'Change photo')}<input type="file" accept="image/*" data-acav style="display:none"></label>${pf.profile && pf.profile.avatar ? `<button class="chip" data-a="acAvatarDel">${L('إزالة الصورة', 'Remove photo')}</button>` : ''}</div><div class="muted" style="font-size:12px">${L('تُقص الصورة تلقائياً وتُحفظ على الخادم.', 'The photo is cropped automatically and saved on the server.')}</div></div>
<div><label class="lb" for="ac_name">${L('الاسم الكامل', 'Full name')}</label><div class="in">${ic('user', 20)}<input id="ac_name" autocomplete="name" value="${esc(u.name)}"></div></div>
<div><label class="lb" for="ac_email">${L('البريد الإلكتروني (اختياري)', 'Email (optional)')}</label><div class="in">${ic('mail', 20)}<input id="ac_email" type="email" dir="ltr" autocomplete="email" value="${esc(u.email || '')}" placeholder="name@example.com" style="text-align:start"></div></div>
<button class="btn p" data-a="acSaveProfile" ${isBusy('pf') ? 'disabled' : ''}>${isBusy('pf') ? `<span class="spn"></span> ${L('جارٍ الحفظ…', 'Saving…')}` : L('حفظ التعديلات', 'Save changes')}</button>
<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row"><span class="gi">${ic('phone', 20)}</span><div class="gt"><b>${L('رقم الهاتف', 'Mobile number')}</b><span dir="ltr">${phoneTxt(u.phone)} · ${u.phoneVerified ? L('موثّق', 'Verified') : L('غير موثّق', 'Not verified')}</span></div><span class="bd ${u.phoneVerified ? 'ok' : 'w'}">${u.phoneVerified ? ic('check', 14) : ic('alert', 14)}</span></div>${phoneBox}</div>
<div class="card"><div class="muted" style="font-size:12px">${L('تاريخ إنشاء الحساب', 'Account created')}: ${esc(since)} · ${L('معرّف هيتلك', 'HEETLAK ID')}: <bdi dir="ltr">${esc(u.haomaId || '')}</bdi></div></div>`;
  };

  /* ================= ORDERS ================= */
  async function loadOrders() {
    const o = A().orders;
    o.list = o.list || [];
    try {
      const qs = new URLSearchParams({ status: o.status, page: String(o.page), limit: String(o.limit) });
      if (o.q) qs.set('q', o.q);
      if (o.from) qs.set('from', String(new Date(o.from + 'T00:00:00').getTime()));
      if (o.to) qs.set('to', String(new Date(o.to + 'T23:59:59').getTime()));
      const r = await req('GET', '/api/account/orders?' + qs.toString());
      o.list = r.orders || []; o.total = r.total || 0; o.loaded = true; o.for = o.status;
    } catch (e) { A().err = e.code || 'network'; }
    render();
  }
  const ordersOld = V.orders;
  V.orders = function () {
    if (S.role !== 'c') return ordersOld();
    if (!A().loaded && !A().loading) { load(); }
    const g = guard(); if (g) return g;
    const o = A().orders;
    if (!o.loaded && !isBusy('ord')) { busy('ord', 1); loadOrders().finally(() => busy('ord', 0)); }
    const pages = Math.max(1, Math.ceil((o.total || 0) / o.limit));
    const tabs = [['all', L('الكل', 'All')], ['active', L('النشطة', 'Active')], ['completed', L('المكتملة', 'Completed')], ['cancelled', L('الملغاة', 'Cancelled')]];
    return `${head(L('طلباتي', 'My orders'), 'me')}${banner()}
<div class="chips">${tabs.map(([k, n]) => `<button class="chip ${o.status === k ? 'on' : ''}" data-a="acOrdTab:${k}">${n}</button>`).join('')}</div>
<div class="row" style="gap:6px;margin-bottom:8px"><label class="in sp" style="height:44px">${ic('search', 18)}<input id="acq" placeholder="${L('ابحث برقم الطلب أو المتجر', 'Search order no. or store')}" value="${esc(o.q || '')}" aria-label="${L('بحث', 'Search')}" style="min-width:0"></label><button class="btn p" style="min-height:44px;width:auto;padding:0 14px" data-a="acOrdSearch">${L('بحث', 'Search')}</button></div>
<div class="row" style="gap:6px;margin-bottom:10px"><label class="muted" style="font-size:11px;flex:1">${L('من تاريخ', 'From')}<input class="num" type="date" id="acfrom" value="${esc(o.from || '')}" style="width:100%;margin-top:2px"></label><label class="muted" style="font-size:11px;flex:1">${L('إلى تاريخ', 'To')}<input class="num" type="date" id="acto" value="${esc(o.to || '')}" style="width:100%;margin-top:2px"></label><button class="chip" style="align-self:flex-end;min-height:40px" data-a="acOrdSearch">${L('تطبيق', 'Apply')}</button></div>
${(o.loaded && !o.list.length) ? emptyC('bag', L('لا طلبات مطابقة', 'No matching orders'), L('جرّب تغيير الحالة أو البحث أو التاريخ.', 'Try another status, search or date.')) : (o.list || []).map((x) => `<button class="card row" style="width:100%;text-align:start" data-a="acOrder:${esc(x.id)}"><span class="ib s">${ic(kindIc('', x.store_type), 20)}</span><span class="sp" style="min-width:0"><b dir="ltr" style="display:block">#${esc(x.id)}</b><span class="muted">${tsF(x.created_at)} · ${esc(L(x.store_name || '', x.store_name || ''))} · ${m(x.total)}</span></span>${stBadge(x.status)}<span class="fwd">${ic('chev', 18)}</span></button>`).join('')}
${pages > 1 ? `<div class="row" style="margin-top:10px"><button class="btn s sp" data-a="acOrdPage:prev" ${o.page <= 1 ? 'disabled' : ''}>${L('السابق', 'Previous')}</button><span class="muted">${o.page} / ${pages}</span><button class="btn s sp" data-a="acOrdPage:next" ${o.page >= pages ? 'disabled' : ''}>${L('التالي', 'Next')}</button></div>` : ''}`;
  };

  V.aorder = function () {
    const g = guard(); if (g) return g;
    const D = A().order;
    if (!D || !D.order) return `${head(L('تفاصيل الطلب', 'Order details'), 'orders')}${emptyC('bag', L('جارٍ التحميل…', 'Loading…'))}`;
    const o = D.order, items = D.items || [], events = D.events || [], revs = D.reviews || [];
    const stages = ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered'];
    const si = stages.indexOf(o.status);
    const canCancel = ['pending', 'confirmed', 'preparing'].includes(o.status);
    const stores = items.map((i) => `<div class="row" style="padding:4px 0"><span class="sp" style="font-size:14px">${esc(L(i.name_ar, i.name_en || i.name_ar))} <span class="muted">× ${i.qty}</span></span><b dir="ltr" style="font-size:13px">${m(i.unit_price * i.qty)}</b></div>`).join('');
    const evs = events.map((e) => `<div class="row" style="gap:8px;align-items:flex-start"><span class="muted" style="min-width:8px">•</span><span class="sp" style="font-size:13px">${esc(L(({ pending: 'تم إنشاء الطلب', confirmed: 'تم قبول الطلب', preparing: 'بدأ التجهيز', out_for_delivery: 'خرج للتوصيل', delivered: 'تم التسليم', cancelled: 'أُلغي الطلب' }[e.status] || e.status), (e.status || '')))}${e.note && e.note !== 'order_created' ? ` · ${esc(({ customer_cancelled: L('ألغاه العميل', 'Cancelled by the customer'), refund_pending: L('استرداد قيد المعالجة', 'Refund pending') })[e.note] || e.note)}` : ''}</span><span class="muted" style="font-size:11px;white-space:nowrap">${tsF(e.ts)}</span></div>`).join('');
    const rvOf = (t) => revs.find((r) => r.target_type === t);
    const rateBox = (t) => {
      const rv = rvOf(t);
      const title = t === 'store' ? L('تقييم المتجر', 'Rate the store') : L('تقييم المندوب', 'Rate the courier');
      const targetName = t === 'store' ? o.store_name : o.driver_name;
      if (t === 'courier' && !o.driver_name) return `<div class="acrev"><b>${title}</b><span class="muted" style="font-size:12px">${L('لم يُسند مندوب لهذا الطلب بعد.', 'No courier is assigned to this order yet.')}</span></div>`;
      if (rv) {
        const editing = S.acEditRv && S.acEditRv.id === rv.id;
        if (editing) return `<div class="acrev"><b>${title}</b><div class="row" style="gap:0">${[1, 2, 3, 4, 5].map((n) => `<button data-a="acEditStar:${n}" aria-label="${n}" style="color:${(S.acEditRv.rating || 0) >= n ? '#B26A00' : 'var(--line)'};min-width:38px;min-height:44px">${ic('star', 26)}</button>`).join('')}</div><textarea id="ac_ec" placeholder="${L('تعليق اختياري', 'Optional comment')}" aria-label="comment">${esc(S.acEditRv.comment || '')}</textarea><div class="row"><button class="btn p sp" style="min-height:42px" data-a="acRvSave:${esc(rv.id)}">${L('حفظ التعديل', 'Save changes')}</button><button class="btn g sp" style="min-height:42px" data-a="acRvCancel">${L('إلغاء', 'Cancel')}</button></div><div class="muted" style="font-size:11px">${L('يمكن التعديل خلال 7 أيام من التقييم.', 'Editable within 7 days of rating.')}</div></div>`;
        return `<div class="acrev"><div class="row"><b class="sp">${title}</b>${stars5(rv.rating, 15)}</div><span class="muted" style="font-size:12px">${esc(targetName || '')} · ${rv.status === 'pending_review' ? L('قيد مراجعة الإدارة', 'Under admin review') : rv.status === 'rejected' ? L('مرفوض', 'Rejected') : L('منشور', 'Published')}</span>${rv.comment ? `<div style="font-size:13px">${esc(rv.comment)}</div>` : ''}<button class="chip" style="align-self:flex-start" data-a="acRvEdit:${esc(rv.id)}">${L('تعديل التقييم', 'Edit rating')}</button></div>`;
      }
      if (o.status !== 'delivered') return '';
      const d = S.acRate && S.acRate.order === o.id && S.acRate.target === t ? S.acRate : null;
      const rating = d ? d.rating : 0;
      return `<div class="acrev"><b>${title}${targetName ? ' · ' + esc(targetName) : ''}</b><div class="row" style="gap:0">${[1, 2, 3, 4, 5].map((n) => `<button data-a="acRateStar:${t}|${n}" aria-label="${n}" style="color:${rating >= n ? '#B26A00' : 'var(--line)'};min-width:38px;min-height:44px">${ic('star', 28)}</button>`).join('')}</div><textarea id="ac_rc" placeholder="${L('تعليق اختياري', 'Optional comment')}" aria-label="comment">${esc(d ? d.comment || '' : '')}</textarea><button class="btn p" style="min-height:42px" data-a="acRateSend:${t}">${L('إرسال التقييم', 'Submit rating')}</button><div class="muted" style="font-size:11px">${L('تقييم واحد لكل طلب. التقييمات المنخفضة مع تعليق تُراجع من الإدارة.', 'One rating per order. Low ratings with a comment are reviewed by admin.')}</div></div>`;
    };
    const trackCard = o.status === 'out_for_delivery' ? `<div class="card" style="display:flex;flex-direction:column;gap:6px"><b style="font-size:15px">${L('تتبع المندوب مباشرة', 'Live courier tracking')}</b><span class="muted" style="font-size:12px">${L('موقع المندوب والمسار والزمن المتوقع للوصول يتحدثان تلقائياً.', 'Courier location, route and ETA update automatically.')}</span><div data-hl-track="order" data-order="${esc(o.id)}" style="height:240px;border-radius:14px;overflow:hidden;background:var(--tint);position:relative;margin-top:4px"></div><div data-hl-info="order" data-order="${esc(o.id)}" style="margin-top:4px"></div></div>` : '';
    const reorderBtn = `<button class="btn s" data-a="acReorder:${esc(o.id)}">${ic('refund', 18)} ${L('إعادة الطلب', 'Order again')}</button>`;
    const supportBtn = `<button class="btn g" data-a="acReportOrder:${esc(o.id)}">${ic('alert', 18)} ${L('طلب المساعدة / الإبلاغ عن مشكلة', 'Get help / report a problem')}</button>`;
    const cancelBox = o.status === 'cancelled' ? `<div class="acmsg warn">${ic('x', 16)} ${L('أُلغي الطلب', 'Order cancelled')}${o.cancel_reason ? ' · ' + esc(o.cancel_reason) : ''}</div>` : canCancel ? (S.acCancelAsk === o.id ? `<div class="card" style="border:2px solid var(--err);display:flex;flex-direction:column;gap:8px"><b>${L('هل تريد إلغاء الطلب؟', 'Cancel this order?')}</b><span class="muted" style="font-size:12px">${L('يمكن الإلغاء قبل خروج الطلب للتوصيل. إن كان مدفوعاً يُسجَّل استرداد قيد المعالجة.', 'Cancellation is allowed before the order leaves for delivery. If paid, a pending refund is recorded.')}</span><div class="row"><button class="btn d sp" data-a="acCancelOrder:${esc(o.id)}">${L('تأكيد الإلغاء', 'Confirm cancel')}</button><button class="btn g sp" data-a="acCancelAsk:">${L('رجوع', 'Back')}</button></div></div>` : `<button class="btn d" data-a="acCancelAsk:${esc(o.id)}">${ic('x', 18)} ${L('إلغاء الطلب', 'Cancel order')}</button>`) : `<div class="muted" style="font-size:12px">${L('لا يمكن إلغاء الطلب بعد خروجه للتوصيل. استخدم الدعم.', 'The order cannot be cancelled after it leaves for delivery. Use support.')}</div>`;
    return `${head(`<bdi dir="ltr">#${esc(o.id)}</bdi>`, 'orders')}${banner()}
<div class="card" style="display:flex;flex-direction:column;gap:10px"><div class="row"><span class="ib t-${esc(o.store_type || 'ret')}" style="width:36px;height:36px;border-radius:12px">${ic(kindIc('', o.store_type), 18)}</span><b class="sp">${esc(L(o.store_name || '', o.store_name || ''))}</b>${stBadge(o.status)}</div><div class="acstages">${stages.map((k, i) => `<i class="${o.status !== 'cancelled' && i <= si ? 'on' : ''}"></i>`).join('')}</div><div class="muted" style="font-size:12px">${L('رقم الطلب', 'Order no.')}: <bdi dir="ltr">#${esc(o.id)}</bdi> · ${tsF(o.created_at)}</div></div>
${trackCard}
<div class="card"><b style="font-size:15px">${L('الأصناف', 'Items')}</b><div style="margin-top:6px">${stores || `<div class="muted">—</div>`}</div><div class="sum" style="margin-top:8px"><div><span>${L('المجموع الفرعي', 'Subtotal')}</span><span>${m(o.subtotal)}</span></div><div><span>${L('التوصيل', 'Delivery')}</span><span>${m(o.delivery_fee)}</span></div><div><span>${L('رسوم الخدمة', 'Service fee')}</span><span>${m(o.service_fee)}</span></div><div class="tt"><span>${L('الإجمالي', 'Total')}</span><span>${m(o.total)}</span></div></div></div>
<div class="card" style="display:flex;flex-direction:column;gap:8px"><b style="font-size:15px">${L('التوصيل والدفع', 'Delivery & payment')}</b><div class="row"><span class="gi">${ic('pin', 18)}</span><span class="gt"><b>${L('عنوان التسليم', 'Delivery address')}</b><span>${esc(o.address_text || '—')}${o.city && CITIES[o.city] ? ' · ' + CITIES[o.city][S.lang === 'ar' ? 0 : 1] : ''}</span></span></div><div class="row"><span class="gi">${ic('wallet', 18)}</span><span class="gt"><b>${L('طريقة الدفع', 'Payment method')}</b><span>${esc(({ cash: L('نقداً عند الاستلام', 'Cash on delivery'), bank: L('تحويل مصرفي', 'Bank transfer'), wal: L('المحفظة', 'Wallet'), card: L('بطاقة', 'Card'), yusr: L('يسر باي', 'Yusr Pay') })[o.payment_method] || o.payment_method)}</span></span>${pstBadge(o.payment_status)}</div><div class="row"><span class="gi">${ic('bike', 18)}</span><span class="gt"><b>${L('المندوب', 'Courier')}</b><span>${o.driver_name ? esc(o.driver_name) + (o.driver_phone ? ' · ' + `<bdi dir="ltr">${esc(o.driver_phone)}</bdi>` : '') : L('لم يُسند مندوب بعد', 'No courier assigned yet')}</span></span></div></div>
<div class="card"><b style="font-size:15px">${L('مراحل الطلب', 'Order timeline')}</b><div style="margin-top:6px;display:flex;flex-direction:column;gap:6px">${evs || `<span class="muted" style="font-size:13px">—</span>`}</div></div>
${o.status === 'delivered' ? `<p class="sec">${L('التقييم', 'Rating')}</p>${rateBox('store')}${rateBox('courier')}` : ''}
<div style="display:flex;flex-direction:column;gap:8px;margin-top:6px">${cancelBox}${reorderBtn}${supportBtn}</div>`;
  };

  /* ================= ADDRESSES ================= */
  let adLoading = false;
  async function ensureAddresses() {
    if (A().addresses || adLoading) return;
    adLoading = true;
    try { await loadAddresses(); } catch (e) { A().err = e.code || 'network'; }
    adLoading = false; render();
  }
  V.addresses = function () {
    const g = guard(); if (g) return g;
    ensureAddresses();
    const list = A().addresses || [];
    const kindT = { home: L('المنزل', 'Home'), work: L('العمل', 'Work'), other: L('أخرى', 'Other') };
    return `${head(L('عناويني', 'My addresses'), 'me')}${banner()}
${list.map((x) => `<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row"><span class="gi">${ic(kindIc(x.kind), 20)}</span><div class="gt"><b>${esc(x.label || kindT[x.kind])} ${x.is_default ? `<span class="bd ok">${L('افتراضي', 'Default')}</span>` : ''}</b><span>${esc([x.area, x.street, x.details].filter(Boolean).join(', '))}${x.city && CITIES[x.city] ? ' · ' + CITIES[x.city][S.lang === 'ar' ? 0 : 1] : ''}</span>${x.lat && x.lng ? `<span dir="ltr" style="font-size:11px">${x.lat.toFixed(5)}, ${x.lng.toFixed(5)}</span>` : ''}</div></div><div class="row" style="flex-wrap:wrap;gap:6px">${x.is_default ? '' : `<button class="chip" data-a="acAddrDef:${esc(x.id)}">${L('تعيين كافتراضي', 'Set as default')}</button>`}<button class="chip on" data-a="acAddrEdit:${esc(x.id)}">${L('تعديل', 'Edit')}</button>${S.acDelId === x.id ? `<button class="chip" style="background:var(--errbg);color:var(--err)" data-a="acAddrDelYes:${esc(x.id)}">${L('تأكيد الحذف', 'Confirm delete')}</button><button class="chip" data-a="acAddrDelNo">${L('إلغاء', 'Cancel')}</button>` : `<button class="chip" data-a="acAddrDelAsk:${esc(x.id)}">${L('حذف', 'Delete')}</button>`}</div></div>`).join('') || emptyC('pin', L('لا عناوين محفوظة', 'No saved addresses'), L('أضف عنوان المنزل أو العمل لتوصيل أسرع.', 'Add home or work to check out faster.'))}
<div style="display:flex;flex-direction:column;gap:8px;margin-top:8px"><button class="btn p" data-a="acAddrNew">${ic('plus', 18)} ${L('إضافة عنوان جديد', 'Add new address')}</button><button class="btn g" data-a="acAddrMap">${ic('pin', 18)} ${L('تحديد الموقع على الخريطة', 'Pick location on the map')}</button></div>`;
  };
  V.addrEdit = function () {
    const g = guard(); if (g) return g;
    const D = S.adD;
    if (!D) return `${head(L('إضافة عنوان', 'Add address'), 'addresses')}`;
    const types = [['home', L('المنزل', 'Home'), 'home'], ['work', L('العمل', 'Work'), 'briefcase'], ['other', L('أخرى', 'Other'), 'pin']];
    const hasGeo = D.lat != null && D.lng != null && D.lat !== '' && D.lng !== '';
    return `${head(D.id ? L('تعديل العنوان', 'Edit address') : L('إضافة عنوان جديد', 'Add new address'), 'addresses')}${banner()}
<div class="chips">${types.map(([k, n, i]) => `<button class="chip ${D.kind === k ? 'on' : ''}" data-a="acAdKind:${k}">${ic(i, 15)} ${n}</button>`).join('')}</div>
<div><label class="lb">${L('اسم العنوان', 'Address label')}</label><div class="in"><input data-ad="label" value="${esc(D.label || '')}" placeholder="${L('مثال: منزلي', 'e.g. My home')}"></div></div>
<div><label class="lb">${L('المنطقة', 'Area')}</label><div class="in">${ic('pin', 20)}<input data-ad="area" value="${esc(D.area || '')}" placeholder="${L('الحي أو المنطقة', 'Area or neighbourhood')}"></div></div>
<div><label class="lb">${L('الشارع', 'Street')}</label><div class="in"><input data-ad="street" value="${esc(D.street || '')}" placeholder="${L('اسم الشارع', 'Street name')}"></div></div>
<div><label class="lb">${L('وصف إضافي', 'More details')}</label><div class="in"><input data-ad="details" value="${esc(D.details || '')}" placeholder="${L('معلم قريب أو رقم المبنى', 'Nearby landmark or building no.')}"></div></div>
<p class="muted">${L('المدينة', 'City')}</p><div class="chips">${Object.entries(CITIES).map(([k, v]) => `<button class="chip ${D.city === k ? 'on' : ''}" data-a="acAdCity:${k}">${v[S.lang === 'ar' ? 0 : 1]}</button>`).join('')}</div>
<p class="muted" style="font-size:12px">${L('خريطة توضيحية لتثبيت الدبوس، وللإحداثيات الدقيقة استخدم «موقعي الحالي».', 'A schematic map to place the pin; for exact coordinates use current location.')}</p>${mapSvg(1, null, D.pin || S.pin)}
<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row"><span class="gi">${ic('pin', 18)}</span><div class="gt"><b>${L('الموقع الجغرافي', 'Map location')}</b><span>${hasGeo ? `<bdi dir="ltr">${Number(D.lat).toFixed(5)}, ${Number(D.lng).toFixed(5)}</bdi>` : L('لم يُحدَّد بعد (اختياري)', 'Not set yet (optional)')}</span></div></div><div class="row" style="gap:8px"><button class="btn s sp" style="min-height:42px" data-a="acGeoNow">${ic('pin', 16)} ${L('استخدم موقعي الحالي', 'Use current location')}</button>${hasGeo ? `<button class="btn g sp" style="min-height:42px" data-a="acGeoClear">${L('مسح', 'Clear')}</button>` : ''}</div><div class="muted" style="font-size:12px">${L('يُطلب إذن الموقع من الجهاز. تُحفظ الإحداثيات فقط عند سماحك.', 'The device asks for location permission. Coordinates are saved only when you allow it.')}</div></div>
<div class="card row"><b class="sp" style="font-size:14px">${L('تعيين كعنوان افتراضي', 'Set as default address')}</b><button class="sw ${D.is_default ? 'on' : ''}" data-a="acAdDef" role="switch" aria-checked="${D.is_default ? 1 : 0}" aria-label="${L('افتراضي', 'Default')}"></button></div>
<button class="btn p" data-a="acAddrSave" ${isBusy('ad') ? 'disabled' : ''}>${isBusy('ad') ? `<span class="spn"></span> ${L('جارٍ الحفظ…', 'Saving…')}` : L('حفظ العنوان', 'Save address')}</button>`;
  };

  /* ================= WALLET ================= */
  async function loadAllWallet() {
    try { await Promise.all([loadWallet(1), loadAddresses().catch(() => {})]); } catch (e) { A().err = e.code || 'network'; }
    render();
  }
  V.wallet = function () {
    const g = guard(); if (g) return g;
    if (!A().wallet && !isBusy('wl')) { busy('wl', 1); loadAllWallet().finally(() => busy('wl', 0)); }
    const w = A().wallet;
    if (!w) return `${head(L('المحفظة والمدفوعات', 'Wallet & payments'), 'me')}${skel()}`;
    return `${head(L('المحفظة والمدفوعات', 'Wallet & payments'), 'me')}${banner()}
<div class="hero"><div class="sp"><div style="opacity:.85;font-size:13px">${L('رصيد المحفظة', 'Wallet balance')}</div><b style="font:700 28px Inter" dir="ltr">${m(w.balance)}</b><div style="opacity:.85;font-size:11px;margin-top:4px">${L('يُحسب من المعاملات المكتملة فقط', 'Calculated from completed transactions only')}</div></div>${ic('wallet', 44)}</div>
${grp([
      arow('receipt', L('سجل المعاملات', 'Transaction history'), `${w.totalTransactions} ${L('معاملة', 'transactions')}`, 'go:walletTx'),
      arow('card', L('طرق الدفع', 'Payment methods'), L('المتاحة والمحفوظة', 'Available and saved'), 'go:payMethods'),
      arow('refund', L('المبالغ المستردة', 'Refunds'), `${w.refunds.count} ${L('استرداد', 'refunds')}`, 'go:refunds'),
      arow('plus', L('تعبئة المحفظة', 'Top up wallet'), L('يُضاف الرصيد بعد تأكيد الدفع فقط', 'Balance is added only after payment confirmation'), 'go:topup')
    ])}
<div class="muted" style="font-size:12px">${ic('shield', 13)} ${L('لا يمكن تعديل الرصيد يدوياً، ولا يُعتمد أي دفع قبل تأكيده من الخادم ومزوّد الدفع.', 'The balance cannot be changed manually, and no payment is accepted before server and provider confirmation.')}</div>`;
  };
  V.walletTx = function () {
    const g = guard(); if (g) return g;
    const w = A().wallet;
    if (!w) return `${head(L('سجل المعاملات', 'Transaction history'), 'wallet')}${skel()}`;
    const tx = w.transactions || [];
    const pages = Math.max(1, Math.ceil((w.totalTransactions || 0) / (w.limit || 20)));
    return `${head(L('سجل المعاملات', 'Transaction history'), 'wallet')}${banner()}
${tx.map((x) => { const credit = x.direction === 'credit'; const stl = TX_LBL[x.status] || ['', x.status, x.status]; return `<div class="card" style="display:flex;flex-direction:column;gap:4px"><div class="row"><span class="gi">${ic(x.kind === 'refund' ? 'refund' : credit ? 'plus' : 'minus', 18)}</span><span class="gt"><b>${esc(x.description || x.kind)}</b><span>${tsF(x.created_at)}${x.order_id ? ` · <bdi dir="ltr">#${esc(x.order_id)}</bdi>` : ''}</span><span dir="ltr" style="font-size:11px">${esc(x.ref)}</span></span><span style="text-align:end"><b dir="ltr" style="font:700 14px Inter;color:${credit ? 'var(--ok)' : 'var(--text)'};display:block">${credit ? '+' : '−'}${m(x.amount)}</b><span class="bd ${stl[0]}">${esc(L(stl[1], stl[2]))}</span></span></div></div>`; }).join('') || emptyC('receipt', L('لا معاملات بعد', 'No transactions yet'), L('ستظهر هنا عمليات المحفظة والمستردات.', 'Wallet operations and refunds will appear here.'))}
${pages > 1 ? `<div class="row" style="margin-top:10px"><button class="btn s sp" data-a="acTxPage:prev" ${w.page <= 1 ? 'disabled' : ''}>${L('السابق', 'Previous')}</button><span class="muted">${w.page} / ${pages}</span><button class="btn s sp" data-a="acTxPage:next" ${w.page >= pages ? 'disabled' : ''}>${L('التالي', 'Next')}</button></div>` : ''}`;
  };
  V.payMethods = function () {
    const g = guard(); if (g) return g;
    if (!A().pms && !isBusy('pm')) { busy('pm', 1); req('GET', '/api/account/payment-methods').then((r) => { A().pms = r; }).catch((e) => { A().err = e.code || 'network'; }).finally(() => { busy('pm', 0); render(); }); }
    const d = A().pms;
    if (!d) return `${head(L('طرق الدفع المتاحة', 'Payment methods'), 'wallet')}${skel()}`;
    const saved = d.methods || [], avail = d.available || [];
    return `${head(L('طرق الدفع المتاحة', 'Payment methods'), 'wallet')}${banner()}
<p class="muted" style="font-size:13px">${L('الوسائل المدعومة من الخادم', 'Methods supported by the server')}</p>${grp(avail.map((m) => `<div class="grow"><span class="gi">${ic(m.code === 'cash' ? 'wallet' : m.code === 'bank_transfer' ? 'receipt' : m.code === 'card' ? 'card' : 'wallet', 20)}</span><span class="gt"><b>${esc(L(m.name_ar, m.name_en))}</b>${!m.connected ? `<span>${L('مزوّد الدفع غير مربوط بعد', 'Payment provider not connected yet')}</span>` : ''}</span>${m.connected ? `<span class="bd ok">${L('متاحة', 'Available')}</span>` : `<span class="bd w">${L('قيد الربط', 'Coming soon')}</span>`}</div>`))}
<p class="sec">${L('وسائلي المحفوظة', 'My saved methods')}</p>
${saved.map((m) => `<div class="card row"><span class="gi">${ic(m.method === 'cash' ? 'wallet' : m.method === 'bank_transfer' ? 'receipt' : 'wallet', 18)}</span><span class="gt"><b>${esc(m.label)}</b><span>${esc(({ cash: L('نقداً عند الاستلام', 'Cash on delivery'), bank_transfer: L('تحويل مصرفي', 'Bank transfer'), wallet: L('المحفظة', 'Wallet') })[m.method] || m.method)}</span></span>${m.is_default ? `<span class="bd ok">${L('افتراضي', 'Default')}</span>` : `<button class="chip" data-a="acPmDef:${esc(m.id)}">${L('افتراضي', 'Default')}</button>`}<button class="chip" style="color:var(--err)" data-a="acPmDel:${esc(m.id)}">${ic('trash', 15)}</button></div>`).join('') || emptyC('card', L('لا وسائل محفوظة', 'No saved methods'), L('أضف وسيلة من الوسائل المدعومة.', 'Add one of the supported methods.'))}
<div class="chips" style="margin-top:8px">${[['cash', L('نقداً عند الاستلام', 'Cash on delivery')], ['bank_transfer', L('تحويل مصرفي', 'Bank transfer')], ['wallet', L('المحفظة', 'Wallet')]].map(([k, n]) => `<button class="chip on" data-a="acPmAdd:${k}">${ic('plus', 14)} ${n}</button>`).join('')}</div>
<div class="muted" style="font-size:12px">${ic('shield', 13)} ${L('لا نخزّن أرقام بطاقات أو رموزاً مالية. الوسائل غير المدعومة لا يمكن إضافتها.', 'We do not store card numbers or financial secrets. Unsupported methods cannot be added.')}</div>`;
  };
  V.refunds = function () {
    const g = guard(); if (g) return g;
    const w = A().wallet;
    if (!w) return `${head(L('المبالغ المستردة', 'Refunds'), 'wallet')}${skel()}`;
    const rf = (w.transactions || []).filter((x) => x.kind === 'refund');
    return `${head(L('المبالغ المستردة', 'Refunds'), 'wallet')}${banner()}
${rf.map((x) => `<div class="card" style="display:flex;flex-direction:column;gap:6px"><div class="row"><b class="sp" dir="ltr">${x.order_id ? '#' + esc(x.order_id) : esc(x.ref)}</b><b dir="ltr">${m(x.amount)}</b></div><div class="row"><span class="bd ${x.status === 'completed' ? 'ok' : 'w'}">${x.status === 'completed' ? L('تم الاسترداد', 'Refunded') : L('قيد المعالجة', 'Pending')}</span><span class="sp"></span><span class="muted">${tsF(x.created_at)}</span></div><div class="muted" style="font-size:12px">${L('يُضاف المبلغ للرصيد أو يُعاد لوسيلة الدفع الأصلية بعد اعتماد الاسترداد.', 'The amount is credited or returned to the original method after refund approval.')}</div></div>`).join('') || emptyC('refund', L('لا مبالغ مستردة', 'No refunds'), L('إذا أُلغي طلب مدفوع فستظهر حالة الاسترداد هنا.', 'If a paid order is cancelled, the refund status appears here.'))}`;
  };
  V.topup = function () {
    const g = guard(); if (g) return g;
    const w = A().wallet || { balance: 0 };
    return `${head(L('تعبئة المحفظة', 'Wallet top-up'), 'wallet')}${banner()}
<div class="hero"><div class="sp"><div style="opacity:.85;font-size:13px">${L('رصيد المحفظة', 'Wallet balance')}</div><b style="font:700 28px Inter" dir="ltr">${m(w.balance)}</b></div>${ic('wallet', 44)}</div>
<div class="card" style="display:flex;flex-direction:column;gap:10px"><label class="lb" for="ac_tp">${L('المبلغ (د.ل)', 'Amount (LYD)')}</label><div class="in"><span class="pre" dir="ltr">${t('cur')}</span><input id="ac_tp" inputmode="decimal" placeholder="0.00" style="text-align:start"></div><div class="chips" style="flex-wrap:wrap">${[5, 10, 20, 50].map((v) => `<button class="chip" data-a="acTpAmt:${v}">${v} ${L('د.ل', 'LYD')}</button>`).join('')}</div><div class="muted" style="font-size:12px">${L('الحد الأدنى 1 د.ل والحد الأقصى 300 د.ل. يُسجَّل الطلب كمعاملة معلّقة ولا يُضاف الرصيد إلا بعد تأكيد مزوّد الدفع والخادم.', 'Min 1 LYD, max 300 LYD. The request is recorded as a pending transaction and the balance is added only after payment provider and server confirmation.')}</div><button class="btn p" data-a="acTopup" ${isBusy('tp') ? 'disabled' : ''}>${isBusy('tp') ? `<span class="spn"></span> ${L('جارٍ التسجيل…', 'Submitting…')}` : L('تسجيل طلب تعبئة', 'Request top-up')}</button><div class="muted" style="font-size:12px">${ic('info', 13)} ${L('مزوّد الدفع الإلكتروني غير مربوط بعد؛ يبقى الطلب معلّقاً حتى ربطه.', 'The electronic payment provider is not connected yet; the request stays pending until connected.')}</div></div>`;
  };

  /* ================= REVIEWS ================= */
  V.reviews = function () {
    const g = guard(); if (g) return g;
    if (!A().reviews && !isBusy('rv')) { busy('rv', 1); req('GET', '/api/account/reviews?limit=50').then((r) => { A().reviews = r.reviews || []; A().rvTotal = r.total || 0; }).catch((e) => { A().err = e.code || 'network'; }).finally(() => { busy('rv', 0); render(); }); }
    const list = A().reviews;
    if (!list) return `${head(L('التقييمات والمراجعات', 'Ratings & reviews'), 'me')}${skel()}`;
    const stT = { approved: ['ok', L('منشور', 'Published')], pending_review: ['w', L('قيد مراجعة الإدارة', 'Under admin review')], rejected: ['e', L('مرفوض', 'Rejected')] };
    return `${head(L('التقييمات والمراجعات', 'Ratings & reviews'), 'me')}${banner()}
<p class="muted" style="font-size:13px">${L('قيّم المتاجر والمندوبين من صفحة الطلب بعد التسليم. تقييم واحد لكل طلب ويُسمح بتعديله خلال 7 أيام.', 'Rate stores and couriers from the order page after delivery. One rating per order, editable within 7 days.')}</p>
${list.map((r) => { const b = stT[r.status] || ['', r.status]; return `<div class="card" style="display:flex;flex-direction:column;gap:5px"><div class="row"><span class="gi">${ic(r.target_type === 'store' ? 'store' : 'bike', 18)}</span><span class="gt"><b>${esc(r.target_name || (r.target_type === 'store' ? L('متجر', 'Store') : L('مندوب', 'Courier')))}</b><span>#${esc(r.order_id)} · ${tsF(r.created_at)}</span></span>${stars5(r.rating, 14)}</div>${r.comment ? `<div style="font-size:13px">${esc(r.comment)}</div>` : ''}<div class="row"><span class="bd ${b[0]}">${esc(b[1])}</span><span class="sp"></span><span class="muted" style="font-size:12px">${r.rating}/5</span></div></div>`; }).join('') || emptyC('star', L('لا تقييمات بعد', 'No ratings yet'), L('أكمل طلباً ثم قيّم المتجر والمندوب من صفحة الطلب.', 'Complete an order, then rate the store and courier from the order page.'))}`;
  };

  /* ================= SUPPORT ================= */
  V.support = function () {
    const g = guard(); if (g) return g;
    if (!A().tickets && !isBusy('tk')) { busy('tk', 1); Promise.all([req('GET', '/api/account/tickets?limit=20'), A().orders.list ? Promise.resolve() : req('GET', '/api/account/orders?limit=50').then((r) => { A().orders.list = r.orders || []; })].map((p) => Promise.resolve(p).catch(() => null))).then((rs) => { if (rs[0]) { A().tickets = rs[0].tickets || []; A().tkTotal = rs[0].total || 0; } }).catch((e) => { A().err = e.code || 'network'; }).finally(() => { busy('tk', 0); render(); }); }
    const dr = S.acTicketDraft || { category: 'order_issue', order_id: '', subject: '', message: '' };
    const cats = [['order_issue', L('مشكلة في طلب', 'Order issue')], ['payment', L('دفع أو استرداد', 'Payment or refund')], ['account', L('الحساب', 'Account')], ['address', L('العنوان', 'Address')], ['other', L('أخرى', 'Other')]];
    const ords = (A().orders.list || []);
    const tks = A().tickets;
    const tSt = { open: ['w', L('مفتوحة', 'Open')], answered: ['ok', L('تم الرد', 'Answered')], closed: ['', L('مغلقة', 'Closed')] };
    return `${head(L('الدعم والمساعدة', 'Support & help'), 'me')}${banner()}
<div class="card" style="display:flex;flex-direction:column;gap:8px"><b style="font-size:15px">${L('إنشاء تذكرة دعم جديدة', 'Create a new support ticket')}</b>
<div><label class="lb">${L('نوع المشكلة', 'Problem type')}</label><div class="chips" style="flex-wrap:wrap">${cats.map(([k, n]) => `<button class="chip ${dr.category === k ? 'on' : ''}" data-a="acTkCat:${k}">${n}</button>`).join('')}</div></div>
${ords.length ? `<div><label class="lb" for="ac_tkorder">${L('ربط الطلب (اختياري)', 'Link an order (optional)')}</label><select id="ac_tkorder" class="num" style="width:100%"><option value="">${L('بدون طلب', 'No order')}</option>${ords.map((o) => `<option value="${esc(o.id)}" ${String(dr.order_id) === String(o.id) ? 'selected' : ''}>#${esc(o.id)} · ${esc(o.store_name || '')}</option>`).join('')}</select></div>` : ''}
<div><label class="lb" for="ac_tksub">${L('الموضوع', 'Subject')}</label><div class="in"><input id="ac_tksub" value="${esc(dr.subject || '')}" placeholder="${L('عنوان مختصر', 'Short title')}"></div></div>
<div><label class="lb" for="ac_tkmsg">${L('التفاصيل', 'Details')}</label><textarea id="ac_tkmsg" placeholder="${L('اشرح المشكلة', 'Describe the problem')}">${esc(dr.message || '')}</textarea></div>
<button class="btn p" data-a="acTkCreate" ${isBusy('tkn') ? 'disabled' : ''}>${isBusy('tkn') ? `<span class="spn"></span> ${L('جارٍ الإرسال…', 'Sending…')}` : L('إرسال التذكرة', 'Send ticket')}</button></div>
<p class="sec">${L('تذاكري السابقة', 'My tickets')}</p>
${tks ? (tks.map((t) => `<button class="card row" style="width:100%;text-align:start" data-a="acOpenTicket:${esc(t.id)}"><span class="ib s">${ic('chat', 20)}</span><span class="sp" style="min-width:0"><b>${esc(t.subject)}</b><span class="muted" style="display:block" dir="ltr">${esc(t.ref)}</span><span class="muted" style="display:block;font-size:12px">${tsF(t.updated_at)}${t.order_id ? ` · #${esc(t.order_id)}` : ''}</span></span><span class="bd ${(tSt[t.status] || ['', '', ''])[0]}">${esc((tSt[t.status] || ['', t.status, t.status])[S.lang === 'ar' ? 1 : 2])}</span></button>`).join('') || emptyC('chat', L('لا تذاكر بعد', 'No tickets yet'), L('أنشئ تذكرة وسيرد فريق الدعم هنا.', 'Create a ticket and the support team will reply here.'))) : `<span class="sk" style="height:54px;margin-bottom:8px"></span><span class="sk" style="height:54px"></span>`}
<div class="chips" style="margin-top:10px"><button class="chip" data-a="go:faq">${ic('help', 15)} ${L('الأسئلة الشائعة ومعلومات التواصل', 'FAQ & contact info')}</button></div>`;
  };
  V.ticket = function () {
    const g = guard(); if (g) return g;
    const D = A().ticket;
    if (!D) return `${head(L('محادثة الدعم', 'Support chat'), 'support')}${skel()}`;
    const t = D.ticket, msgs = D.messages || [];
    const st_l = { open: ['w', L('مفتوحة', 'Open')], answered: ['ok', L('تم الرد', 'Answered')], closed: ['', L('مغلقة', 'Closed')] }[t.status] || ['', t.status, t.status];
    return `${head(L('محادثة الدعم', 'Support chat'), 'support')}${banner()}
<div class="card" style="display:flex;flex-direction:column;gap:4px"><div class="row"><b class="sp">${esc(t.subject)}</b><span class="bd ${st_l[0]}">${esc(L(st_l[1], st_l[2]))}</span></div><div class="muted" style="font-size:12px">${L('الرقم المرجعي', 'Reference')}: <bdi dir="ltr">${esc(t.ref)}</bdi>${t.order_id ? ` · <bdi dir="ltr">#${esc(t.order_id)}</bdi>` : ''}</div></div>
<div class="card msgs">${msgs.map((m) => `<div class="msg ${m.sender === 'customer' ? 'me' : ''}" style="${m.sender === 'support' ? 'background:var(--tint);align-self:flex-start;margin-inline-end:auto' : ''};max-width:88%">${esc(m.body)}<div style="font-size:10px;opacity:.7;margin-top:2px">${m.sender === 'support' ? L('فريق الدعم', 'Support') : L('أنت', 'You')} · ${tsF(m.created_at)}</div></div>`).join('') || `<div class="muted">${L('لا رسائل', 'No messages')}</div>`}</div>
${t.status === 'closed' ? `<div class="acmsg warn">${ic('lock', 16)} ${L('هذه التذكرة مغلقة. أنشئ تذكرة جديدة للمتابعة.', 'This ticket is closed. Create a new ticket to continue.')}</div>` : `<div class="in"><input id="ac_tkm" placeholder="${L('اكتب رسالتك', 'Type your message')}" aria-label="${L('رسالة الدعم', 'Support message')}"><button class="acc" style="font-weight:700;min-height:44px" data-a="acTkSend" ${isBusy('tk') ? 'disabled' : ''}>${L('إرسال', 'Send')}</button></div>`}`;
  };
  V.faq = function () {
    const FAQ2 = [
      [L('كيف أتابع طلبي؟', 'How do I track my order?'), L('من «طلباتي» افتح الطلب لعرض الحالة والمراحل والمنتجات وعنوان التسليم وبيانات المندوب.', 'Open the order from My orders to see its status, timeline, items, delivery address and courier.')],
      [L('كيف ألغي طلباً؟', 'How do I cancel an order?'), L('من صفحة الطلب اضغط «إلغاء الطلب» قبل خروجه للتوصيل. الطلبات المدفوعة يُسجَّل لها استرداد قيد المعالجة.', 'From the order page, tap Cancel order before it leaves for delivery. Paid orders get a pending refund record.')],
      [L('كيف أعيد طلباً سابقاً؟', 'How do I reorder?'), L('من صفحة الطلب اضغط «إعادة الطلب» لتُضاف الأصناف إلى السلة حسب توفرها.', 'From the order page, tap Order again to add the items to your cart when available.')],
      [L('متى يظهر رصيد المحفظة؟', 'When does my wallet balance appear?'), L('فقط بعد تسجيل المعاملة كمكتملة من الخادم ومزوّد الدفع. طلب التعبئة يبدأ معلّقاً.', 'Only after the transaction is completed by the server and payment provider. A top-up request starts as pending.')],
      [L('كيف أغيّر رقم هاتفي؟', 'How do I change my phone?'), L('من «الملف الشخصي» اضغط «تغيير رقم الهاتف» وأدخل الرمز المرسل عبر رسالة نصية.', 'In Profile, tap Change mobile number and enter the code sent by SMS.')],
      [L('كيف أحذف حسابي؟', 'How do I delete my account?'), L('من «الإعدادات» ثم «حذف الحساب». يُطلب تأكيد كلمة المرور. تُحذف بياناتك الشخصية وتبقى الطلبات وسجل المحفظة للسجلات المالية.', 'In Settings then Delete account. Password confirmation is required. Personal data is deleted; orders and wallet ledger are retained for financial records.')],
    ];
    return `${head(L('الأسئلة الشائعة والتواصل', 'FAQ & contact'), 'me')}${FAQ2.map((q) => `<details class="faq"><summary>${q[0]}</summary><p>${q[1]}</p></details>`).join('')}
<div class="card" style="display:flex;flex-direction:column;gap:8px"><b style="font-size:15px">${L('معلومات التواصل الرسمية', 'Official contact')}</b><div class="row"><span class="gi">${ic('globe', 18)}</span><span class="gt"><b>${L('الموقع الرسمي', 'Website')}</b><span dir="ltr">heetlak.haoma.ly</span></span></div><div class="row"><span class="gi">${ic('shield', 18)}</span><span class="gt"><b>HEETLAK CONTROL</b><span dir="ltr">admin.haoma.ly</span></span></div><div class="row"><span class="gi">${ic('chat', 18)}</span><span class="gt"><b>${L('الدعم', 'Support')}</b><span>${L('عبر تذاكر الدعم داخل التطبيق', 'Through in-app support tickets')}</span></span></div><div class="muted" style="font-size:12px">${L('الشركة المالكة: HAOMA · ليبيا', 'Owned by HAOMA · Libya')}</div></div>`;
  };

  /* ================= SETTINGS ================= */
  V.settings = function () {
    const g = guard(); if (g) return g;
    const pr = (A().profile && A().profile.preferences) || {};
    const tg = (k, i, ti, sub) => `<div class="grow"><span class="gi">${ic(i, 20)}</span><span class="gt"><b>${ti}</b><span>${sub}</span></span><button class="sw ${pr[k] ? 'on' : ''}" data-a="acPref:${k}" role="switch" aria-checked="${pr[k] ? 1 : 0}" aria-label="${esc(ti)}"></button></div>`;
    return `${head(L('الإعدادات', 'Settings'), 'me')}${banner()}
<div class="card"><b style="font-size:15px">${L('اللغة والاتجاه', 'Language & direction')}</b><div class="chips" style="margin-top:8px"><button class="chip ${S.lang === 'ar' ? 'on' : ''}" data-a="acLang:ar">العربية</button><button class="chip ${S.lang === 'en' ? 'on' : ''}" data-a="acLang:en">English</button></div><div class="muted" style="font-size:12px;margin-top:6px">${L('اتجاه الواجهة يتبع اللغة تلقائياً (RTL/LTR).', 'Layout direction follows the language automatically (RTL/LTR).')}</div></div>
<div class="card"><b style="font-size:15px">${L('المظهر', 'Appearance')}</b><div class="chips" style="margin-top:8px">${[['auto', L('تلقائي', 'Auto')], ['light', L('نهاري', 'Light')], ['dark', L('ليلي', 'Dark')]].map(([k, n]) => `<button class="chip ${S.theme === k ? 'on' : ''}" data-a="acTheme:${k}">${n}</button>`).join('')}</div></div>
<p class="sec">${L('الإشعارات', 'Notifications')}</p>${grp([tg('notif_orders', 'bag', L('إشعارات الطلبات', 'Order notifications'), L('تحديثات حالة الطلب والتوصيل', 'Order and delivery status updates')), tg('notif_offers', 'tag', L('إشعارات العروض', 'Offer notifications'), L('العروض والخصومات', 'Offers and discounts')), tg('notif_support', 'chat', L('إشعارات الدعم', 'Support notifications'), L('ردود فريق الدعم', 'Support team replies'))])}
<p class="sec">${L('الخصوصية والأمان', 'Privacy & security')}</p>${grp([tg('privacy_geo', 'pin', L('استخدام الموقع', 'Location use'), L('لتحديد العناوين والتحقق من التسليم', 'For addresses and delivery verification')), tg('privacy_phone', 'phone', L('إظهار الهاتف للمندوب', 'Show phone to the courier'), L('ليتواصل معك عند الوصول', 'So the courier can reach you on arrival'))])}
<div class="grp">
 ${arow('lock', L('تغيير كلمة المرور', 'Change password'), L('تحديث كلمة المرور وإبطال الجلسات الأخرى', 'Update password and revoke other sessions'), 'go:setPass')}
 ${arow('shield', L('الجلسات والأجهزة', 'Sessions & devices'), L('الأجهزة المسجّلة حالياً', 'Currently signed-in devices'), 'go:sessions')}
 ${arow('pin', L('أذونات الموقع والإشعارات', 'Location & notification permissions'), L('طلب إذن الموقع من الجهاز', 'Request device location permission'), 'acGeoAsk')}
</div>
<div class="muted" style="font-size:12px">${L('إذن الإشعارات الفورية يحتاج تطبيقاً أصلياً/خادم إشعارات غير مربوط حالياً.', 'Push notification permission needs a native build/push server, not connected yet.')}</div>
<div class="card"><b style="font-size:15px">${L('لوحة التحكم (تبديل الشاشات)', 'Control panel (switch screens)')}</b><div class="muted" style="font-size:12px;margin:6px 0">${L('التبديل بين شاشات العميل وصاحب المتجر (إذا كان الحساب يملك أكثر من دور).', 'Switch between customer and store-owner screens (if the account has more than one role).')}</div><div class="chips" style="flex-wrap:wrap">${(Repo.acct().roles||[]).map(r=>{var sc=({CUSTOMER:'c',DRIVER:'k',MERCHANT:'m',ADMIN:'a'})[String(r).toUpperCase()]||(String(r).length===1?String(r).toLowerCase():'c');return `<button class="chip ${S.role===sc?'on':''}" data-a="role:${sc}">${(RL&&RL[sc])?RL[sc][S.lang==='ar'?0:1]:r}</button>`;}).join('')}</div></div>
<p class="sec">${L('إدارة الحساب', 'Account')}</p><div class="grp">${arow('docs', L('معلومات التطبيق', 'App info'), '', 'go:appInfo')}${arow('trash', L('حذف الحساب', 'Delete account'), L('حذف نهائي مع سياسة الاحتفاظ', 'Permanent deletion with retention policy'), 'delOpen', '', 'danger')}</div>`;
  };
  V.sessions = function () {
    const g = guard(); if (g) return g;
    if (!A().sessions && !isBusy('ss')) { busy('ss', 1); req('GET', '/api/account/sessions').then((r) => { A().sessions = r.sessions || []; }).catch((e) => { A().err = e.code || 'network'; }).finally(() => { busy('ss', 0); render(); }); }
    const list = A().sessions;
    if (!list) return `${head(L('الجلسات والأجهزة', 'Sessions & devices'), 'settings')}${skel()}`;
    const ua = (s) => { const u = s.user_agent || ''; const b = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : /Python|curl|node/i.test(u) ? 'API client' : ''; const os = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : ''; return [b, os].filter(Boolean).join(' · ') || L('جهاز غير معروف', 'Unknown device'); };
    return `${head(L('الجلسات والأجهزة', 'Sessions & devices'), 'settings')}${banner()}
${list.map((s) => `<div class="card" style="display:flex;flex-direction:column;gap:6px"><div class="row"><span class="gi">${ic('shield', 18)}</span><span class="gt"><b>${esc(ua(s))} ${s.current ? `<span class="bd ok">${L('هذا الجهاز', 'This device')}</span>` : ''}</b><span>${L('بدأت', 'Started')}: ${tsF(s.created_at)}</span><span>${L('تنتهي', 'Expires')}: ${tsF(s.expires_at)}</span></span>${s.current ? '' : `<button class="chip" style="color:var(--err)" data-a="acSessRevoke:${esc(s.id)}">${L('إنهاء', 'Revoke')}</button>`}</div></div>`).join('') || emptyC('shield', L('لا جلسات', 'No sessions'))}
${list.filter((s) => !s.current).length ? `<button class="btn d" style="margin-top:8px" data-a="acSessRevokeOthers">${L('إنهاء كل الجلسات الأخرى', 'Sign out all other sessions')}</button>` : ''}`;
  };
  V.setPass = function () {
    const g = guard(); if (g) return g;
    return `${head(L('تغيير كلمة المرور', 'Change password'), 'settings')}${banner()}
<div><label class="lb" for="ac_pw0">${L('كلمة المرور الحالية', 'Current password')}</label><div class="in">${ic('lock', 20)}<input id="ac_pw0" type="password" autocomplete="current-password" placeholder="••••••••"></div></div>
<div><label class="lb" for="ac_pw1">${L('كلمة المرور الجديدة', 'New password')}</label><div class="in">${ic('lock', 20)}<input id="ac_pw1" type="password" autocomplete="new-password" placeholder="••••••••"></div></div>
<div><label class="lb" for="ac_pw2">${L('تأكيد كلمة المرور', 'Confirm password')}</label><div class="in">${ic('lock', 20)}<input id="ac_pw2" type="password" autocomplete="new-password" placeholder="••••••••"></div></div>
<div class="muted" style="font-size:12px">${L('8 أحرف على الأقل مع حروف وأرقام. تُنهى الجلسات الأخرى بعد التغيير.', 'At least 8 characters with letters and numbers. Other sessions are ended after the change.')}</div>
<button class="btn p" data-a="acPassSave" ${isBusy('pw') ? 'disabled' : ''}>${isBusy('pw') ? `<span class="spn"></span> ${L('جارٍ الحفظ…', 'Saving…')}` : L('حفظ كلمة المرور', 'Save password')}</button>`;
  };
  V.delAcct = function () {
    const g = guard(); if (g) return g;
    return `${head(L('حذف الحساب', 'Delete account'), 'settings')}${banner()}
<div class="card" style="background:var(--errbg);color:var(--err);display:flex;flex-direction:column;gap:8px"><div class="row">${ic('alert', 20)}<b>${L('هذا الإجراء نهائي ولا يمكن التراجع عنه', 'This action is permanent and cannot be undone')}</b></div><div style="font-size:13px;line-height:1.7">${L('سيُحذف ملفك الشخصي وصورتك وعناوينك ووسائل دفعك وتقييماتك وتذاكر الدعم. تُحفظ الطلبات وسجل معاملات المحفظة للسجلات المالية والقانونية. تسجيل الخروج إجراء منفصل ولا يحذف حسابك.', 'Your profile, photo, addresses, payment methods, ratings and support tickets are deleted. Orders and the wallet transaction ledger are kept for financial and legal records. Logging out is separate and does not delete your account.')}</div></div>
<label class="muted" style="display:block;font-size:13px">${L('كلمة المرور للتأكيد', 'Password to confirm')}<div class="in" style="margin-top:4px">${ic('lock', 18)}<input id="ac_dpw" type="password" autocomplete="current-password" placeholder="••••••••" aria-label="${L('كلمة المرور', 'Password')}"></div></label>
<button class="ck" data-a="acDelAck"><span class="cb ${S.acDelAck ? 'on' : ''}">${S.acDelAck ? ic('check', 14) : ''}</span><span>${L('أفهم أن حذف الحساب نهائي وتُحذف بياناتي الشخصية', 'I understand that deleting my account is permanent and my personal data is deleted')}</span></button>
<button class="btn p" style="background:var(--err)" data-a="acDelGo" ${S.acDelAck && !isBusy('del') ? '' : 'disabled'}>${isBusy('del') ? `<span class="spn"></span>` : ic('trash', 18)} ${L('حذف الحساب نهائياً', 'Delete my account permanently')}</button>`;
  };
  V.appInfo = function () {
    const sec = (ti, tx) => `<div class="card"><b style="font-size:15px">${ti}</b><p class="muted" style="margin-top:6px;font-size:14px;line-height:1.7">${tx}</p></div>`;
    return `${head(L('معلومات التطبيق', 'App info'), 'me')}
<div class="card" style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px">${mark(72)}<b style="font-size:20px;color:var(--acc)">${t('brand')}</b><span class="muted">${t('tag')}</span><span class="bd" dir="ltr">v${esc(APP_VER)}</span></div>
${sec(L('نبذة عن التطبيق', 'About the app'), L('هيتلك تطبيق توصيل ليبي يجمع المطاعم والسوبرماركت والصيدليات والمتاجر والمنتجات المنزلية في تطبيق واحد، مع توصيل أسرع وفاتورة واحدة وتوثيق واضح لكل طلب.', 'heetlak is a Libyan delivery app that brings restaurants, groceries, pharmacies, stores and home-made products into one app, with faster delivery, one bill and a clear record for every order.'))}
${sec(L('شروط الاستخدام', 'Terms of use'), L('يجب أن تكون بيانات حسابك صحيحة وأن تحفظ كلمة المرور. الأسعار والأصناف تحددها المتاجر وقد تتغير، وتظهر رسوم التوصيل والخدمة قبل تأكيد الطلب. يُمنع إساءة استخدام الخدمة أو انتحال هوية الآخرين.', 'Your account details must be correct and you must keep your password safe. Prices and items are set by stores and may change; delivery and service fees are shown before you confirm the order. Misuse of the service or impersonation is not allowed.'))}
${sec(L('سياسة الخصوصية', 'Privacy policy'), L('نجمع الاسم ورقم الهاتف والبريد الاختياري والصورة والعناوين والطلبات والتقييمات ورسائل الدعم لتشغيل الخدمة وحماية الحساب. تُحفظ البيانات على خادم HEETLAK، ولا تُشارك مع أي طرف ثالث إلا بما يلزم لإتمام التوصيل. يمكنك تعديل بياناتك أو حذف حسابك من الإعدادات.', 'We collect your name, mobile number, optional email, photo, addresses, orders, ratings and support messages to run the service and protect your account. Data is stored on the HEETLAK server and is not shared with third parties except as needed to complete delivery. You can edit your data or delete your account from Settings.'))}
${sec(L('سياسة الاسترجاع والإلغاء', 'Refund & cancellation policy'), L('يمكن إلغاء الطلب قبل خروجه للتوصيل. الطلبات المدفوعة يُسجَّل لها استرداد قيد المعالجة، ويُعاد المبلغ إلى وسيلة الدفع الأصلية أو للمحفظة بعد اعتماد الاسترداد. لا يمكن إلغاء طلب خرج للتوصيل؛ تواصل مع الدعم.', 'An order can be cancelled before it leaves for delivery. Paid orders get a pending refund record; the amount is returned to the original payment method or the wallet after refund approval. An order that left for delivery cannot be cancelled; contact support.'))}
${sec(L('اتفاقية المستخدم', 'User agreement'), L('باستخدامك التطبيق توافق على شروط الاستخدام وسياسة الخصوصية وسياسة الاسترجاع. الحساب شخصي، وأنت مسؤول عن الحفاظ على سرية كلمة المرور. تُسجَّل العمليات الحساسة في سجل تدقيق لحماية جميع الأطراف.', 'By using the app you accept the terms of use, privacy policy and refund policy. Your account is personal and you are responsible for keeping your password secret. Sensitive operations are recorded in an audit log to protect all parties.'))}
${sec(L('الشركة المالكة', 'Owning company'), L('HEETLAK جزء من HAOMA — ليبيا. الموقع الرسمي: heetlak.haoma.ly · لوحة الإدارة: admin.haoma.ly · الدعم عبر تذاكر التطبيق.', 'HEETLAK is part of HAOMA — Libya. Website: heetlak.haoma.ly · Control panel: admin.haoma.ly · Support through in-app tickets.'))}`;
  };

  /* ================= ACTIONS ================= */
  const errMsg = (e, type) => { msg(errTxt(e), type || 'err'); };
  Object.assign(X, {
    acRetry() { A().loaded = false; A().err = ''; load(true); },
    acSure() { S.acSure = 0; },
    acLogoutAsk() { S.acSure = 1; },

    async acSaveProfile() {
      const n = ((document.getElementById('ac_name') || {}).value || '').trim();
      const em = ((document.getElementById('ac_email') || {}).value || '').trim();
      busy('pf', 1); render();
      try { const r = await req('PATCH', '/api/account/profile', { name: n, email: em }); A().profile = r; msg(L('تم حفظ الملف الشخصي', 'Profile saved')); }
      catch (e) { errMsg(e); } finally { busy('pf', 0); render(); }
    },
    async acAvatarDel() { try { A().profile = await req('PATCH', '/api/account/profile', { avatar: '' }); msg(L('تمت إزالة الصورة', 'Photo removed')); } catch (e) { errMsg(e); } },
    acPhoneStart() { S.acct.phoneReq = { step: 1, p: '' }; },
    acPhoneCancel() { S.acct.phoneReq = null; },
    async acPhoneReq() {
      const pr = S.acct.phoneReq; if (!pr || isBusy('ph')) return;
      const raw = pr.step === 1 ? ((document.getElementById('ac_np') || {}).value || '') : pr.phone;
      const np = normPh(raw);
      if (!phOk(np)) { S.acct.phoneReq = { step: 1, p: raw }; msg(L('أدخل رقماً ليبياً صحيحاً (مثال 0912345678).', 'Enter a valid Libyan number (e.g. 0912345678).'), 'err'); return; }
      if (np === A().profile.user.phone) { msg(L('هذا هو رقمك الحالي.', 'This is already your current number.'), 'err'); return; }
      busy('ph', 1); render();
      try { await req('POST', '/api/account/phone/request', { new_phone: np }); S.acct.phoneReq = { step: 2, phone: np }; msg(L('أرسلنا رمز التحقق عبر رسالة نصية.', 'We sent the verification code by SMS.')); }
      catch (e) { errMsg(e); } finally { busy('ph', 0); render(); }
    },
    async acPhoneConfirm() {
      const pr = S.acct.phoneReq; if (!pr || pr.step !== 2 || isBusy('ph')) return;
      const code = ((document.getElementById('ac_code') || {}).value || '').replace(/\D/g, '');
      if (code.length !== 4) { msg(L('أدخل الرمز المكوّن من 4 أرقام.', 'Enter the 4-digit code.'), 'err'); return; }
      busy('ph', 1); render();
      try { A().profile = await req('POST', '/api/account/phone/confirm', { new_phone: pr.phone, code }); S.acct.phoneReq = null; A().err = ''; msg(L('تم تغيير رقم الهاتف وتوثيقه.', 'Mobile number changed and verified.')); try { await Repo.syncMe(); } catch (e) {} }
      catch (e) { errMsg(e); } finally { busy('ph', 0); render(); }
    },

    acOrdGo(v) { A().orders = Object.assign(A().orders, { status: v, page: 1, loaded: false, q: '', from: '', to: '' }); S.s = { n: 'orders' }; },
    acOrdTab(v) { const o = A().orders; o.status = v; o.page = 1; o.loaded = false; busy('ord', 1); loadOrders().finally(() => busy('ord', 0)); },
    acOrdSearch() {
      const o = A().orders;
      o.q = ((document.getElementById('acq') || {}).value || '').trim();
      o.from = ((document.getElementById('acfrom') || {}).value || '');
      o.to = ((document.getElementById('acto') || {}).value || '');
      o.page = 1; o.loaded = false; busy('ord', 1); loadOrders().finally(() => busy('ord', 0));
    },
    acOrdPage(v) { const o = A().orders; o.page = Math.max(1, o.page + (v === 'next' ? 1 : -1)); o.loaded = false; busy('ord', 1); loadOrders().finally(() => busy('ord', 0)); },
    async acOrder(v) {
      S.s = { n: 'aorder', id: v }; A().order = null; S.acRate = null; S.acEditRv = null; S.acCancelAsk = null; render();
      try { A().order = await req('GET', '/api/account/orders/' + encodeURIComponent(v)); }
      catch (e) { A().err = e.code || 'network'; S.s = { n: 'orders' }; msg(errTxt(e), 'err'); }
      render();
    },
    acCancelAsk(v) { S.acCancelAsk = v || null; },
    async acCancelOrder(v) {
      if (isBusy('cn')) return; busy('cn', 1); render();
      try { const r = await req('POST', '/api/account/orders/' + encodeURIComponent(v) + '/cancel', { reason: 'customer_cancelled' }); if (S.acct.order && S.acct.order.order.id === v) A().order = r; S.acCancelAsk = null; msg(L('تم إلغاء الطلب.', 'Order cancelled.')); await Promise.all([refreshStats(), loadWallet(A().txPage).catch(() => {}), loadOrders2()]); }
      catch (e) { errMsg(e); } finally { busy('cn', 0); render(); }
    },
    async acReorder(v) {
      try {
        const r = await req('POST', '/api/account/orders/' + encodeURIComponent(v) + '/reorder');
        let n = 0;
        for (const it of r.items || []) {
          const key = Object.keys(ITEM).find((k) => ITEM[k] && !ITEM[k].off && (ITEM[k].ar === it.name_ar || ITEM[k].en === (it.name_en || it.name_ar)));
          if (key) { S.cart[key] = (S.cart[key] || 0) + it.qty; n++; }
        }
        if (!n) { msg(L('الأصناف غير متاحة حالياً في الكتالوج.', 'The items are not available in the catalog now.'), 'err'); return; }
        save(); S.s = { n: 'cart' }; msg(L('أُضيفت أصناف الطلب إلى السلة.', 'The order items were added to your cart.'));
      } catch (e) { errMsg(e); }
    },
    acReportOrder(v) { S.acTicketDraft = { category: 'order_issue', order_id: v, subject: '', message: '' }; S.s = { n: 'support' }; },
    acRateStar(v) {
      const [t, n] = v.split('|'); const o = A().order && A().order.order; if (!o) return;
      const cur = S.acRate && S.acRate.order === o.id && S.acRate.target === t ? S.acRate : { order: o.id, target: t, rating: 0, comment: '' };
      const ta = document.getElementById('ac_rc'); cur.comment = ta ? ta.value : cur.comment; cur.rating = +n; S.acRate = cur;
    },
    async acRateSend(t) {
      const o = A().order && A().order.order; if (!o || isBusy('rt')) return;
      const cur = S.acRate && S.acRate.order === o.id && S.acRate.target === t ? S.acRate : null;
      const ta = document.getElementById('ac_rc'); const comment = ta ? ta.value.trim() : (cur ? cur.comment : '');
      if (!cur || !(cur.rating >= 1)) { msg(L('اختر تقييماً من 1 إلى 5 نجوم.', 'Choose a rating from 1 to 5 stars.'), 'err'); return; }
      busy('rt', 1); render();
      try { await req('POST', '/api/account/reviews', { order_id: o.id, target_type: t, rating: cur.rating, comment }); A().order = await req('GET', '/api/account/orders/' + encodeURIComponent(o.id)); S.acRate = null; A().reviews = null; await refreshStats(); msg(L('تم إرسال التقييم.', 'Rating submitted.')); }
      catch (e) { errMsg(e); } finally { busy('rt', 0); render(); }
    },
    acRvEdit(v) { const rv = ((A().order && A().order.reviews) || []).find((r) => r.id === v); if (!rv) return; S.acEditRv = { id: rv.id, rating: rv.rating, comment: rv.comment || '' }; },
    acEditStar(v) { if (S.acEditRv) { const ta = document.getElementById('ac_ec'); if (ta) S.acEditRv.comment = ta.value; S.acEditRv.rating = +v; } },
    acRvCancel() { S.acEditRv = null; },
    async acRvSave(v) {
      if (!S.acEditRv || isBusy('rt')) return; const ta = document.getElementById('ac_ec');
      busy('rt', 1); render();
      try { const r = await req('PATCH', '/api/account/reviews/' + encodeURIComponent(v), { rating: S.acEditRv.rating, comment: ta ? ta.value.trim() : S.acEditRv.comment }); const o = A().order && A().order.order; S.acEditRv = null; A().reviews = null; if (o) A().order = await req('GET', '/api/account/orders/' + encodeURIComponent(o.id)); msg(L('تم تعديل التقييم.', 'Rating updated.')); }
      catch (e) { errMsg(e); } finally { busy('rt', 0); render(); }
    },

    acAddrNew() { S.adD = { id: null, kind: (S.addrF && S.addrF !== 'all' ? S.addrF : 'home'), label: '', area: '', street: '', details: '', city: S.city || 'tri', lat: null, lng: null, is_default: !(A().addresses || []).length }; S.s = { n: 'addrEdit' }; },
    acAddrMap() { S.adD = { id: null, kind: 'other', label: '', area: '', street: '', details: '', city: S.city || 'tri', lat: null, lng: null, is_default: !(A().addresses || []).length }; S.s = { n: 'addrEdit' }; },
    acAddrEdit(v) { const x = (A().addresses || []).find((y) => y.id === v); if (!x) return; S.adD = { id: x.id, kind: x.kind, label: x.label, area: x.area || '', street: x.street || '', details: x.details || '', city: x.city || 'tri', lat: x.lat, lng: x.lng, is_default: !!x.is_default }; S.s = { n: 'addrEdit' }; },
    acAdKind(v) { if (S.adD) S.adD.kind = v; },
    acAdCity(v) { if (S.adD) S.adD.city = v; },
    acAdDef() { if (S.adD) S.adD.is_default = !S.adD.is_default; },
    acGeoClear() { if (S.adD) { S.adD.lat = null; S.adD.lng = null; } },
    acGeoNow() {
      const D = S.adD; if (!D) return;
      if (!navigator.geolocation) { msg(L('خدمة الموقع غير مدعومة على هذا الجهاز.', 'Location is not supported on this device.'), 'err'); return; }
      msg(L('جارٍ طلب إذن الموقع…', 'Requesting location permission…'), 'warn', 8000);
      navigator.geolocation.getCurrentPosition((pos) => { D.lat = +pos.coords.latitude.toFixed(6); D.lng = +pos.coords.longitude.toFixed(6); if (!(D.area || '').trim() && !(D.street || '').trim() && !(D.details || '').trim()) D.details = L('موقعي الحالي', 'My current location'); msg(L('تم تحديد موقعك الحالي.', 'Current location set.')); render(); }, (err) => { msg(err && err.code === 1 ? L('تم رفض إذن الموقع. يمكنك السماح به من إعدادات الجهاز.', 'Location permission denied. You can allow it in device settings.') : L('تعذّر تحديد الموقع حالياً.', 'Could not get the location now.'), 'err'); }, { enableHighAccuracy: false, timeout: 9000, maximumAge: 60000 });
    },
    acGeoAsk() {
      if (!navigator.geolocation) { msg(L('خدمة الموقع غير مدعومة على هذا الجهاز.', 'Location is not supported on this device.'), 'err'); return; }
      navigator.geolocation.getCurrentPosition(() => msg(L('تم السماح بالموقع.', 'Location permission granted.')), (e) => msg(e && e.code === 1 ? L('تم رفض إذن الموقع. يمكنك السماح به من إعدادات الجهاز.', 'Location permission denied. You can allow it in device settings.') : L('تعذّر تحديد الموقع حالياً.', 'Could not get the location now.'), 'err'), { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
    },
    async acAddrSave() {
      const D = S.adD; if (!D || isBusy('ad')) return;
      const body = { label: D.label || '', kind: D.kind || 'other', area: D.area || '', street: D.street || '', details: D.details || '', city: D.city || 'tri', is_default: !!D.is_default };
      if (D.lat != null && D.lat !== '' && D.lng != null && D.lng !== '') { body.lat = Number(D.lat); body.lng = Number(D.lng); }
      if ((body.area + body.street + body.details).trim().length < 3) { msg(L('أدخل تفاصيل العنوان (الحي أو الشارع أو معلم قريب).', 'Enter address details (area, street or landmark).'), 'err'); return; }
      busy('ad', 1); render();
      try {
        if (D.id) await req('PATCH', '/api/account/addresses/' + encodeURIComponent(D.id), body);
        else await req('POST', '/api/account/addresses', body);
        await loadAddresses(); S.adD = null; S.s = { n: 'addresses' }; msg(L('تم حفظ العنوان.', 'Address saved.'));
      } catch (e) { errMsg(e); } finally { busy('ad', 0); render(); }
    },
    acAddrDef(v) { req('PATCH', '/api/account/addresses/' + encodeURIComponent(v), { is_default: true }).then(loadAddresses).then(() => msg(L('تم تعيين العنوان الافتراضي.', 'Default address set.'))).catch(errMsg); },
    acAddrDelAsk(v) { S.acDelId = v; },
    acAddrDelNo() { S.acDelId = null; },
    async acAddrDelYes(v) { try { await req('DELETE', '/api/account/addresses/' + encodeURIComponent(v)); S.acDelId = null; await loadAddresses(); msg(L('تم حذف العنوان.', 'Address deleted.')); } catch (e) { errMsg(e); } },

    async acTxPage(v) { const w = A().wallet; if (!w) return; busy('wl', 1); render(); try { await loadWallet(Math.max(1, (w.page || 1) + (v === 'next' ? 1 : -1))); } catch (e) { errMsg(e); } finally { busy('wl', 0); render(); } },
    async acPmAdd(v) {
      if (isBusy('pm')) return;
      const label = ({ cash: L('نقداً عند الاستلام', 'Cash on delivery'), bank_transfer: L('تحويل مصرفي', 'Bank transfer'), wallet: L('محفظة هيتلك', 'HEETLAK wallet') })[v] || v;
      busy('pm', 1);
      try { await req('POST', '/api/account/payment-methods', { method: v, label }); A().pms = await req('GET', '/api/account/payment-methods'); msg(L('تمت إضافة وسيلة الدفع.', 'Payment method added.')); } catch (e) { errMsg(e); } finally { busy('pm', 0); render(); }
    },
    async acPmDel(v) { try { await req('DELETE', '/api/account/payment-methods/' + encodeURIComponent(v)); A().pms = await req('GET', '/api/account/payment-methods'); msg(L('تم الحذف.', 'Deleted.')); } catch (e) { errMsg(e); } },
    async acPmDef(v) { try { await req('PATCH', '/api/account/payment-methods/' + encodeURIComponent(v), {}); A().pms = await req('GET', '/api/account/payment-methods'); msg(L('تم تعيين الوسيلة الافتراضية.', 'Default method set.')); } catch (e) { errMsg(e); } },
    acTpAmt(v) { const el = document.getElementById('ac_tp'); if (el) el.value = String(v); },
    async acTopup() {
      if (isBusy('tp')) return; const raw = ((document.getElementById('ac_tp') || {}).value || '').trim();
      const milli = Math.round((+raw) * 1000);
      if (!Number.isFinite(milli) || milli < 1000 || milli > 300000) { msg(L('أدخل مبلغاً بين 1 و 300 د.ل.', 'Enter an amount between 1 and 300 LYD.'), 'err'); return; }
      busy('tp', 1); render();
      try { await req('POST', '/api/account/wallet/topup', { amount: milli, method: 'bank_transfer' }); await loadWallet(1); msg(L('سُجّل طلب التعبئة كمعاملة معلّقة. يُضاف الرصيد بعد تأكيد مزوّد الدفع.', 'The top-up request was recorded as pending. The balance is added after payment provider confirmation.'), 'ok', 6000); }
      catch (e) { errMsg(e); } finally { busy('tp', 0); render(); }
    },

    acTkCat(v) { S.acTicketDraft = Object.assign({ category: 'order_issue', order_id: '', subject: '', message: '' }, S.acTicketDraft || {}, { category: v }); },
    async acTkCreate() {
      if (isBusy('tkn')) return;
      const dr = S.acTicketDraft || { category: 'order_issue' };
      const subj = ((document.getElementById('ac_tksub') || {}).value || '').trim();
      const mbody = ((document.getElementById('ac_tkmsg') || {}).value || '').trim();
      const ordEl = document.getElementById('ac_tkorder');
      dr.subject = subj; dr.message = mbody; if (ordEl) dr.order_id = ordEl.value || '';
      if (subj.length < 3) { msg(L('أدخل موضوعاً قصيراً (3 أحرف على الأقل).', 'Enter a short subject (at least 3 characters).'), 'err'); return; }
      if (mbody.length < 5) { msg(L('أدخل تفاصيل أكثر.', 'Enter more details.'), 'err'); return; }
      busy('tkn', 1); render();
      try {
        const r = await req('POST', '/api/account/tickets', { category: dr.category || 'order_issue', subject: subj, message: mbody, order_id: dr.order_id || undefined });
        S.acTicketDraft = null; A().tickets = null; S.s = { n: 'support' }; msg(L('تم إنشاء التذكرة. الرقم المرجعي: ', 'Ticket created. Reference: ') + r.ticket.ref, 'ok', 6000);
      } catch (e) { errMsg(e); } finally { busy('tkn', 0); render(); }
    },
    async acOpenTicket(v) {
      S.s = { n: 'ticket', id: v }; A().ticket = null; render();
      try { A().ticket = await req('GET', '/api/account/tickets/' + encodeURIComponent(v)); } catch (e) { A().err = e.code || 'network'; S.s = { n: 'support' }; msg(errTxt(e), 'err'); }
      render();
    },
    async acTkSend() {
      const D = A().ticket; if (!D || isBusy('tk')) return;
      const el = document.getElementById('ac_tkm'); const text = el ? el.value.trim() : '';
      if (!text) return;
      busy('tk', 1);
      try { const r = await req('POST', '/api/account/tickets/' + encodeURIComponent(D.ticket.id) + '/messages', { message: text }); A().ticket = r; A().tickets = null; msg(L('تم إرسال الرسالة.', 'Message sent.')); }
      catch (e) { errMsg(e); } finally { busy('tk', 0); render(); }
    },

    async acPref(v) {
      const cur = (A().profile && A().profile.preferences) || {};
      const body = {}; body[v] = !cur[v];
      try { A().profile = await req('PATCH', '/api/account/preferences', body); msg(L('تم تحديث الإعداد.', 'Setting updated.')); } catch (e) { errMsg(e); }
    },
    async acLang(v) {
      S.lang = v === 'en' ? 'en' : 'ar'; LS('h_lang', S.lang); save();
      if (A().profile) { try { A().profile = await req('PATCH', '/api/account/preferences', { lang: S.lang }); } catch (e) {} }
    },
    async acTheme(v) {
      S.theme = ['auto', 'light', 'dark'].includes(v) ? v : 'auto'; LS('h_theme', S.theme); save();
      if (A().profile) { try { A().profile = await req('PATCH', '/api/account/preferences', { theme: S.theme }); } catch (e) {} }
    },
    async acSessRevoke(v) { try { const r = await req('DELETE', '/api/account/sessions/' + encodeURIComponent(v)); A().sessions = null; msg(L('تم إنهاء الجلسة.', 'Session revoked.')); if (r.current) { acLocalLogout(); } } catch (e) { errMsg(e); } },
    async acSessRevokeOthers() { try { await req('POST', '/api/account/sessions/revoke-others'); A().sessions = null; msg(L('تم إنهاء كل الجلسات الأخرى.', 'All other sessions ended.')); } catch (e) { errMsg(e); } },
    async acPassSave() {
      if (isBusy('pw')) return;
      const c = ((document.getElementById('ac_pw0') || {}).value || ''), n = ((document.getElementById('ac_pw1') || {}).value || ''), c2 = ((document.getElementById('ac_pw2') || {}).value || '');
      if (!c) { msg(L('أدخل كلمة المرور الحالية.', 'Enter your current password.'), 'err'); return; }
      if (n.length < 8 || pwScore(n) < 2) { msg(L('كلمة المرور ضعيفة: 8 أحرف على الأقل مع حروف وأرقام.', 'Weak password: 8+ characters with letters and numbers.'), 'err'); return; }
      if (n !== c2) { msg(L('كلمتا المرور غير متطابقتين.', 'Passwords do not match.'), 'err'); return; }
      busy('pw', 1); render();
      try { await req('POST', '/api/account/change-password', { current_password: c, new_password: n }); A().sessions = null; S.s = { n: 'settings' }; msg(L('تم تغيير كلمة المرور وإنهاء الجلسات الأخرى.', 'Password changed and other sessions ended.'), 'ok', 5000); }
      catch (e) { errMsg(e); } finally { busy('pw', 0); render(); }
    },
    acDelAck() { S.acDelAck = S.acDelAck ? 0 : 1; },
    async acDelGo() {
      if (!S.acDelAck || isBusy('del')) return;
      const pw = ((document.getElementById('ac_dpw') || {}).value || '');
      if (!pw) { msg(L('أدخل كلمة المرور للتأكيد.', 'Enter your password to confirm.'), 'err'); return; }
      busy('del', 1); render();
      try { await req('POST', '/api/account/delete', { password: pw, confirm: 'DELETE' }); S.acDelAck = 0; S.acct.msg = ''; acLocalLogout(); S.s = { n: 'login' }; S.lg = { err: L('تم حذف حسابك نهائياً.', 'Your account was deleted permanently.') }; save(); render(); }
      catch (e) { errMsg(e); busy('del', 0); render(); }
    },
    acLogoutYes() {
      S.acSure = 0;
      if (P()) { fetch(P() + '/api/auth/logout', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {}).finally(() => { acLocalLogout(); S.s = { n: 'login' }; DB.me = 'u0'; S.role = 'c'; save(); render(); }); }
      else { acLocalLogout(); S.s = { n: 'login' }; DB.me = 'u0'; S.role = 'c'; save(); render(); }
    },
  });
  function acLocalLogout() {
    // Clear server session cache and local auth data only; server account data stays intact.
    S.acct = { loading: false, loaded: false, err: 'unauthorized', profile: null, stats: null, addresses: null, wallet: null, txPage: 1, orders: { list: null, total: 0, page: 1, limit: 8, status: 'all', q: '', from: '', to: '' }, order: null, reviews: null, tickets: null, ticket: null, sessions: null, msg: '', msgT: 0 };
    S.fv = {}; S.lg = { err: '' }; S.after = null; S.adD = null; S.acRate = null; S.acEditRv = null; S.acTicketDraft = null; S.acSure = 0; S.acDelAck = 0;
    try { localStorage.removeItem('h_db3'); localStorage.removeItem('h_guest'); Object.keys(localStorage).filter((k) => /^h_pw/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
    DB.me = 'u0'; DB.accounts = DB.accounts.filter((a) => a.id === 'u0'); S.role = 'c';
    try { history.replaceState({ acct: 'login' }, '', location.pathname); } catch (e) {}
    save();
  }
  // Refresh account data when a new order is placed from the existing checkout flow.
  const _placeOld = X.place;
  if (typeof _placeOld === 'function') {
    X.place = function (v) {
      const before = S.orders.length; const r = _placeOld.call(X, v);
      if (S.role === 'c' && P() && DB.me !== 'u0' && S.s.n === 'done' && S.orders[0] && S.orders.length > before && S.orders[0].by === DB.me) {
        const o = S.orders[0];
        if (!o._srv) { o._srv = 1; syncOrderToServer(o); }
      }
      return r;
    };
  }
  async function syncOrderToServer(o) {
    try {
      const subs = (o.subs || []).filter((s) => s.t !== 'shop');
      const items = [];
      let store_id = '', store_name = '', store_type = '';
      for (const s of subs) {
        const mm = MER[s.mid];
        if (mm) { store_id = store_id || mm.id; store_name = store_name || nm(mm); store_type = store_type || mm.ty; }
        for (const l of (s.lines || [])) {
          const it = ITEM[l.id]; if (!it) continue;
          items.push({ name_ar: it.ar, name_en: it.en, qty: Math.max(1, Math.round(l.q || 1)), unit_price: Math.round(lt(it, l.q || 1) / Math.max(1, l.q || 1)) });
        }
      }
      if (!items.length) return;
      const subtotal = items.reduce((a, i) => a + i.qty * i.unit_price, 0);
      const delivery_fee = Math.max(0, Math.round(((o.subs || [])[0] || {}).fee || 0));
      const service_fee = Math.max(0, Math.round(CFG.svc || 0));
      const total = subtotal + delivery_fee + service_fee;
      const ad = (A().addresses || []).find((x) => x.id === S.addrId);
      const payload = { store_id, store_name, store_type, items, payment_method: o.pay === 'wal' ? 'wal' : o.pay === 'bank' ? 'bank' : 'cash', address_id: S.addrId || undefined, address_text: S.an || (ad ? [ad.area, ad.street, ad.details].filter(Boolean).join(', ') : ''), city: S.city, delivery_fee, service_fee, total };
      const r = await req('POST', '/api/account/orders', payload);
      o.srvId = r.order.id; save();
      A().orders.loaded = false; A().orders.list = null; await refreshStats();
      msg(L('تم حفظ الطلب في حسابك.', 'Your order was saved to your account.'), 'ok', 5000);
    } catch (e) { msg(L('تعذّر حفظ الطلب على الخادم: ', 'Could not save the order to the server: ') + errTxt(e), 'err', 7000); }
  }
  // Server-backed customer login (replaces the local demo login for the customer app).
  X.login = async function () {
    const ph = normPh(fv('lp')), pw = fv('lw'); const g = S.lg || (S.lg = { err: '' }); g.err = '';
    if (Date.now() < (S.lk || 0)) { render(); return; }
    if (!phOk(ph) || !pw) { g.err = L('أدخل رقم الجوال وكلمة المرور', 'Enter your mobile number and password'); render(); return; }
    if (isBusy('login')) return; busy('login', 1); render();
    try {
      await req('POST', '/api/auth/login', { phone: ph, password: pw });
      await Repo.syncMe(); A().loaded = false; A().err = '';
      await load(true);
      S.fails = 0; S.fv = {}; S.lk = 0; g.err = '';
      S.s = { n: (S.after && S.after !== 'checkout') ? S.after : 'me' }; S.after = null;
    } catch (e) {
      if (e.code === 'network') g.err = errTxt(e);
      else { S.fails = (S.fails || 0) + 1; if (S.fails >= 5) { S.lk = Date.now() + 30000; S.fails = 0; g.err = L('محاولات كثيرة. حاول بعد 30 ثانية.', 'Too many attempts. Try again in 30 seconds.'); setTimeout(render, 30500); } else g.err = e.code === 'locked' ? L('محاولات كثيرة. حاول لاحقاً.', 'Too many attempts. Try later.') : L('رقم الجوال أو كلمة المرور غير صحيحة', 'Incorrect mobile number or password'); }
    }
    busy('login', 0); save(); render();
  };
  // Hide demo-account hints when the real server is connected.
  const _vLoginOld = V.login;
  if (typeof _vLoginOld === 'function') {
    V.login = function () { const h = _vLoginOld(); return P() ? h.replace(/<div class="card" style="background:var\(--tint\);box-shadow:none">[\s\S]*?<\/div><\/div>/, '') : h; };
  }
  // Avatar upload (client-side crop to 160px JPEG, stored on the server).
  APP.addEventListener('change', (e) => {
    const f = e.target;
    if (!f || !f.dataset || f.dataset.acav === undefined) return;
    const file = (f.files || [])[0]; if (!file) return;
    if (file.size > 8 * 1024 * 1024) { msg(L('الصورة كبيرة جداً (الحد 8 ميجابايت).', 'Image too large (8 MB max).'), 'err'); return; }
    const rd = new FileReader();
    rd.onload = () => {
      const im = new Image();
      im.onload = async () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d');
          const sc = Math.max(160 / im.width, 160 / im.height); g.drawImage(im, (160 - im.width * sc) / 2, (160 - im.height * sc) / 2, im.width * sc, im.height * sc);
          const data = c.toDataURL('image/jpeg', 0.82);
          A().profile = await req('PATCH', '/api/account/profile', { avatar: data }); msg(L('تم حفظ الصورة.', 'Photo saved.'));
        } catch (er) { errMsg(er); }
      };
      im.onerror = () => msg(L('تعذّر قراءة الصورة.', 'Could not read the image.'), 'err');
      im.src = rd.result;
    };
    rd.readAsDataURL(file);
  });
  // Keep server data for orders list in sync after scroll/pagination is not needed; lazy load helper.
  async function loadOrders2() { const o = A().orders; o.loaded = false; if (S.s.n === 'orders') await loadOrders(); else return; }

  // Popstate guard: after logout, browser back must not return to account screens.
  window.addEventListener('popstate', () => { if (!DB.me || DB.me === 'u0') { if (!['login', 'reg', 'home', 'explore', 'cats', 'cart'].includes(S.s.n)) { S.s = { n: 'login' }; render(); } } });

  // Boot: load the server session data if a session already exists.
  setTimeout(() => { if (P()) load(); }, 900);
})();
