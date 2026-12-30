/* HEETLAK CONTROL — Communication & Notification Center (worker side) */
'use strict';

const hstr = (x) => {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
};
const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const now = () => Date.now();
const isStr = (v, min = 0, max = 4000) => typeof v === 'string' && v.trim().length >= min && v.length <= max;

async function bridgeCommToD1(env, audience, title, body) {
  try {
    if (!env || !env.DB) return;
    const roles = (audience && Array.isArray(audience.roles)) ? audience.roles : [];
    const targetsCustomers = roles.length === 0 || roles.includes('customer') || roles.includes('all') || roles.includes('CUSTOMER');
    if (!targetsCustomers) return;
    const rows = await env.DB.prepare("SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role_code = 'CUSTOMER' AND r.status = 'active' AND u.status = 'active'").all();
    const users = (rows && rows.results) || [];
    const ts = now();
    for (const u of users) {
      const id = uid();
      await env.DB.prepare('INSERT INTO notifications (id,user_id,type,title_ar,title_en,body_ar,body_en,order_id,channel,status,created_at,event_id,priority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, u.id, 'general_notification', title, title, body, body, null, 'inapp', 'queued', ts, null, 0).run();
    }
  } catch (e) { /* ignore bridge errors */ }
}

function ensureComm(st) {
  if (!st.comm || typeof st.comm !== 'object') {
    st.comm = { version: { current: '0.6.0', latest: '0.6.0', updateUrl: '', checkedAt: 0 }, messages: [], notifications: [], rules: [], templates: [], signatures: [], broadcasts: [], queue: [], staff: [], mailboxes: [] };
  }
  const c = st.comm;
  for (const k of ['messages', 'notifications', 'rules', 'templates', 'signatures', 'broadcasts', 'queue', 'staff', 'mailboxes']) if (!Array.isArray(c[k])) c[k] = [];
  // Default corporate mailboxes
  if (c.mailboxes.length === 0) {
    for (const addr of ['admin@haoma.ly','management@haoma.ly','finance@haoma.ly','legal@haoma.ly','support@haoma.ly','careers@haoma.ly','sales@haoma.ly','info@haoma.ly']) {
      c.mailboxes.push({ id: uid(), address: addr, name: addr.split('@')[0], enabled: true, destination: 'panel', createdAt: now() });
    }
  }
  if (!c.version || typeof c.version !== 'object') c.version = { current: '0.6.0', latest: '0.6.0', updateUrl: '', checkedAt: 0 };
  return c;
}

function commAudit(st, type, data, actor) {
  const A = st.trust.audit;
  const prev = A.length ? A[A.length - 1].hash : 'genesis';
  const e = { seq: A.length + 1, ts: Date.now(), type, actor: actor || 'system', order: '', sub: null, data: data || {}, prev };
  e.hash = hstr(JSON.stringify([prev, e.seq, e.ts, e.type, e.actor, e.order, e.sub, e.data]));
  A.push(e);
  if (A.length > 5000) A.splice(0, A.length - 5000);
  return e;
}

function sendSmsHelper(env, opts) {
  const token = env && (env.RESALA_API_TOKEN || env.RESALA_TOKEN || env.RESALA_API_KEY);
  if (!token) return Promise.resolve({ error: 'sms_not_configured' });
  const to = Array.isArray(opts.to) ? opts.to : [opts.to];
  const phones = to.map((x) => (typeof x === 'string' ? x.trim() : (x && x.phone ? String(x.phone).trim() : ''))).filter(Boolean);
  if (!phones.length) return Promise.resolve({ error: 'bad_to' });
  const content = (typeof opts.content === 'string' && opts.content.trim()) ? opts.content.trim() : (typeof opts.text === 'string' ? opts.text.trim() : '');
  if (!content) return Promise.resolve({ error: 'bad_body' });
  if (content.length > 1000) return Promise.resolve({ error: 'bad_body' });
  const sender = (typeof opts.sender === 'string' && opts.sender.trim()) ? opts.sender.trim() : (env && env.RESALA_SENDER ? String(env.RESALA_SENDER).trim() : '');
  const testMode = env && (env.RESALA_TEST === '1' || env.RESALA_TEST === 'true');
  let url = sender ? ('https://dev.resala.ly/api/v1/messages?sender=' + encodeURIComponent(sender)) : 'https://dev.resala.ly/api/v1/messages';
  if (testMode) url += (url.includes('?') ? '&' : '?') + 'test';
  const sendOne = (phone) => fetch(url, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, content }),
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { error: 'send_failed', detail: data, phone };
    return { ok: true, id: data.id || null, phone, sender: data.sender_name || sender };
  }).catch((e) => ({ error: 'send_failed', detail: String(e && e.message ? e.message : e), phone }));
  // send sequentially to avoid rate limits
  return (async () => {
    const results = [];
    for (const ph of phones) {
      const r = await sendOne(ph);
      results.push(r);
    }
    const okCount = results.filter((r) => r && r.ok).length;
    if (okCount === 0) return { error: 'send_failed', detail: results };
    return { ok: true, ids: results.map((r) => r.id).filter(Boolean), count: okCount, total: phones.length };
  })();
}

function sendEmailHelper(env, opts) {
  const key = env && env.RESEND_API_KEY;
  if (!key) return Promise.resolve({ error: 'resend_not_configured' });
  const to = Array.isArray(opts.to) ? opts.to : [opts.to];
  if (!to.length || !to[0]) return Promise.resolve({ error: 'bad_to' });
  if (typeof opts.subject !== 'string' || !opts.subject.trim()) return Promise.resolve({ error: 'bad_subject' });
  const from = (typeof opts.from === 'string' && opts.from.trim()) ? opts.from.trim() : 'noreply@haoma.ly';
  const body = { from, to, subject: opts.subject.trim() };
  if (typeof opts.html === 'string' && opts.html.trim()) body.html = opts.html;
  if (typeof opts.text === 'string' && opts.text.trim()) body.text = opts.text;
  if (!body.html && !body.text) return Promise.resolve({ error: 'bad_body' });
  return fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { error: 'send_failed', detail: data };
    return { ok: true, id: data.id || null };
  }).catch((e) => ({ error: 'send_failed', detail: String(e && e.message ? e.message : e) }));
}

const LEVELS = ['critical', 'high', 'normal', 'informational'];
const CATEGORIES = ['general', 'support', 'finance', 'legal', 'admin'];
const PROTECTED = new Set(['finance', 'legal', 'admin']);

function hasPerm(admin, category) {
  if (!admin) return false;
  if (admin.role === 'owner') return true;
  if (PROTECTED.has(category)) {
    const dept = admin.dept || '';
    if (category === 'finance' && dept === 'finance') return true;
    if (category === 'legal' && dept === 'legal') return true;
    if (category === 'admin' && dept === 'admin') return true;
    return false;
  }
  return true;
}

function resolveAudienceEmails(st, audience) {
  const emails = new Set();
  const a = audience || {};
  const roles = Array.isArray(a.roles) ? a.roles : [];
  const userIds = Array.isArray(a.users) ? a.users : [];
  const depts = Array.isArray(a.depts) ? a.depts : [];
  // staff
  for (const s of (st.comm.staff || [])) {
    if (roles.includes('staff') || roles.includes('admin')) emails.add(s.email);
    if (depts.includes(s.dept)) emails.add(s.email);
    if (userIds.includes(s.id)) emails.add(s.email);
  }
  // admins (owner)
  // accounts (customers etc.) have no email field typically; check
  for (const acc of (st.accounts || [])) {
    if (acc.email && (roles.includes('customer') && acc.roles && acc.roles.includes('c'))) emails.add(acc.email);
    if (acc.email && userIds.includes(acc.id)) emails.add(acc.email);
  }
  // explicit emails
  if (Array.isArray(a.emails)) for (const e of a.emails) if (e) emails.add(e);
  return [...emails];
}

function resolveAudiencePhones(st, audience) {
  const phones = new Set();
  const a = audience || {};
  const roles = Array.isArray(a.roles) ? a.roles : [];
  const userIds = Array.isArray(a.users) ? a.users : [];
  const depts = Array.isArray(a.depts) ? a.depts : [];
  for (const s of (st.comm && st.comm.staff ? st.comm.staff : [])) {
    if (userIds.includes(s.id)) {
      // staff has no phone field by default; skip
    }
  }
  for (const acc of (st.accounts || [])) {
    const isCustomer = acc.roles && acc.roles.includes('c');
    if (acc.phone && ((roles.includes('customer') && isCustomer) || userIds.includes(acc.id))) phones.add(acc.phone);
    if (acc.phone && roles.includes('all')) phones.add(acc.phone);
  }
  if (Array.isArray(a.phones)) for (const ph of a.phones) if (ph) phones.add(ph);
  return [...phones];
}

function dedupCheck(list, key) {
  if (!key) return null;
  return list.find((x) => x.idempotencyKey === key) || null;
}

// ---------- ACTIONS ----------

const COMM_ACTIONS = {

  async commSendMessage(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    const idem = typeof p.idempotencyKey === 'string' ? p.idempotencyKey.trim() : '';
    const ex = dedupCheck(c.messages, idem);
    if (ex) return { extra: { id: ex.id, dedup: true } };
    const body = typeof p.body === 'string' ? p.body.trim() : '';
    const subject = typeof p.subject === 'string' ? p.subject.trim() : '';
    if (!body) return { error: 'body_required' };
    if (subject.length > 200) return { error: 'bad_subject' };
    const category = CATEGORIES.includes(p.category) ? p.category : 'general';
    if (!hasPerm(admin, category)) return { error: 'forbidden_category' };
    const to = p.to && typeof p.to === 'object' ? p.to : {};
    const from = { type: 'admin', id: admin.id || admin.email, name: admin.name || admin.email, phone: '', email: admin.email };
    const msg = {
      id: uid(), ts: now(), threadId: p.threadId || uid(),
      direction: 'out', folder: 'sent',
      from, to: { type: to.type || 'contact', id: to.id || '', name: to.name || '', phone: to.phone || '', email: to.email || '' },
      subject: subject || '(no subject)',
      body,
      category,
      orderId: p.orderId ? String(p.orderId) : '',
      priority: LEVELS.includes(p.priority) ? p.priority : 'normal',
      assignedTo: typeof p.assignedTo === 'string' ? p.assignedTo : admin.email,
      tags: Array.isArray(p.tags) ? p.tags : [],
      readBy: [admin.email], pinned: false, archived: false,
      status: 'sent', channels: Array.isArray(p.channels) ? p.channels : ['inapp'],
      mailbox: (typeof p.mailbox === 'string' && p.mailbox.trim()) ? p.mailbox.trim().toLowerCase() : (typeof p.fromAddress === 'string' ? p.fromAddress.trim().toLowerCase() : ''),
      idempotencyKey: idem || null,
      attachments: Array.isArray(p.attachments) ? p.attachments : [],
    };
    if (p.threadId) msg.threadId = p.threadId;
    c.messages.unshift(msg);
    commAudit(st, 'comm_message_sent', { messageId: msg.id, to: msg.to.email || msg.to.phone, category, orderId: msg.orderId }, admin.email);
    // SMS delivery
    const channels = Array.isArray(msg.channels) ? msg.channels : [];
    if (channels.includes('sms') && msg.to.phone) {
      try {
        const res = await sendSmsHelper(env, { to: msg.to.phone, content: (msg.subject && msg.subject !== '(no subject)' ? msg.subject + '\n' : '') + msg.body });
        if (res && res.ok) { msg.smsStatus = 'sent'; msg.smsId = (res.ids && res.ids[0]) || null; }
        else { msg.smsStatus = 'failed'; msg.lastError = (res && res.error) || 'send_failed'; }
      } catch (e) { msg.smsStatus = 'failed'; msg.lastError = String(e && e.message ? e.message : e); }
    }
    return { extra: { id: msg.id } };
  },

  commReceiveMessage(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const idem = typeof p.idempotencyKey === 'string' ? p.idempotencyKey.trim() : '';
    const ex = dedupCheck(c.messages, idem);
    if (ex) return { extra: { id: ex.id, dedup: true } };
    const body = typeof p.body === 'string' ? p.body.trim() : '';
    if (!body) return { error: 'body_required' };
    const category = CATEGORIES.includes(p.category) ? p.category : 'general';
    const from = p.from && typeof p.from === 'object' ? p.from : {};
    const msg = {
      id: uid(), ts: now(), threadId: p.threadId || uid(),
      direction: 'in', folder: 'inbox',
      from: { type: from.type || 'contact', id: from.id || '', name: from.name || '', phone: from.phone || '', email: from.email || '' },
      to: { type: 'admin', id: admin ? admin.email : 'admin', name: admin ? admin.name : 'Admin', phone: '', email: admin ? admin.email : '' },
      mailbox: (typeof p.mailbox === 'string' && p.mailbox.trim()) ? p.mailbox.trim().toLowerCase() : '',
      subject: (typeof p.subject === 'string' ? p.subject.trim() : '') || '(no subject)',
      body,
      category,
      orderId: p.orderId ? String(p.orderId) : '',
      priority: LEVELS.includes(p.priority) ? p.priority : 'normal',
      assignedTo: typeof p.assignedTo === 'string' ? p.assignedTo : '',
      tags: Array.isArray(p.tags) ? p.tags : [],
      readBy: [], pinned: false, archived: false,
      status: 'new', channels: ['inapp'],
      idempotencyKey: idem || null,
      attachments: Array.isArray(p.attachments) ? p.attachments : [],
    };
    c.messages.unshift(msg);
    commAudit(st, 'comm_message_received', { messageId: msg.id, from: msg.from.email || msg.from.phone, category, orderId: msg.orderId }, (admin && admin.email) || 'system');
    // notify assigned staff
    try { COMM_ACTIONS.commEmitEvent(st, 'message_received', { message: msg }, admin); } catch (e) {}
    return { extra: { id: msg.id } };
  },

  commListMailboxes(st, p, admin) {
    ensureComm(st);
    return { extra: { mailboxes: st.comm.mailboxes } };
  },

  commSaveMailbox(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const address = (typeof p.address === 'string' ? p.address.trim().toLowerCase() : '');
    if (!address || !address.includes('@')) return { error: 'bad_address' };
    const name = (typeof p.name === 'string' && p.name.trim()) ? p.name.trim() : address.split('@')[0];
    const enabled = p.enabled !== false;
    const destination = (typeof p.destination === 'string' && p.destination.trim()) ? p.destination.trim() : 'panel';
    const existing = c.mailboxes.find((m) => m.address === address);
    if (existing) {
      existing.name = name; existing.enabled = enabled; existing.destination = destination;
      commAudit(st, 'comm_mailbox_updated', { address }, admin && admin.email);
      return { extra: { id: existing.id } };
    }
    const m = { id: uid(), address, name, enabled, destination, createdAt: now() };
    c.mailboxes.unshift(m);
    commAudit(st, 'comm_mailbox_created', { address }, admin && admin.email);
    return { extra: { id: m.id } };
  },

  commToggleMailbox(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const m = c.mailboxes.find((x) => x.id === String(p.id || '') || x.address === String(p.address || '').toLowerCase());
    if (!m) return { error: 'not_found' };
    m.enabled = !m.enabled;
    commAudit(st, 'comm_mailbox_toggled', { address: m.address, enabled: m.enabled }, admin && admin.email);
    return { extra: { id: m.id, enabled: m.enabled } };
  },

  commDeleteMailbox(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const idx = c.mailboxes.findIndex((x) => x.id === String(p.id || '') || x.address === String(p.address || '').toLowerCase());
    if (idx < 0) return { error: 'not_found' };
    const addr = c.mailboxes[idx].address;
    c.mailboxes.splice(idx, 1);
    commAudit(st, 'comm_mailbox_deleted', { address: addr }, admin && admin.email);
    return {};
  },

  commMarkRead(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const id = String(p.id || '');
    const msg = c.messages.find((m) => m.id === id);
    if (!msg) return { error: 'not_found' };
    if (!msg.readBy.includes(admin.email)) msg.readBy.push(admin.email);
    if (msg.status === 'new') msg.status = 'open';
    commAudit(st, 'comm_message_read', { messageId: id }, admin.email);
    return {};
  },

  commPinMessage(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const msg = c.messages.find((m) => m.id === String(p.id || ''));
    if (!msg) return { error: 'not_found' };
    msg.pinned = !msg.pinned;
    commAudit(st, 'comm_message_pinned', { messageId: msg.id, pinned: msg.pinned }, admin.email);
    return {};
  },

  commArchiveMessage(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const msg = c.messages.find((m) => m.id === String(p.id || ''));
    if (!msg) return { error: 'not_found' };
    msg.archived = true;
    msg.folder = 'archived';
    commAudit(st, 'comm_message_archived', { messageId: msg.id }, admin.email);
    return {};
  },

  commAssign(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const msg = c.messages.find((m) => m.id === String(p.id || ''));
    if (!msg) return { error: 'not_found' };
    msg.assignedTo = typeof p.assignedTo === 'string' ? p.assignedTo : msg.assignedTo;
    msg.status = 'open';
    commAudit(st, 'comm_message_assigned', { messageId: msg.id, assignedTo: msg.assignedTo }, admin.email);
    return {};
  },

  commSetMessageStatus(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const msg = c.messages.find((m) => m.id === String(p.id || ''));
    if (!msg) return { error: 'not_found' };
    const stt = ['new', 'open', 'pending', 'closed'];
    if (p.status && stt.includes(p.status)) msg.status = p.status;
    commAudit(st, 'comm_message_status', { messageId: msg.id, status: msg.status }, admin.email);
    return {};
  },

  async commCreateNotification(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    const idem = typeof p.idempotencyKey === 'string' ? p.idempotencyKey.trim() : '';
    const ex = dedupCheck(c.notifications, idem);
    if (ex) return { extra: { id: ex.id, dedup: true } };
    const title = typeof p.title === 'string' ? p.title.trim() : '';
    const body = typeof p.body === 'string' ? p.body.trim() : '';
    if (!title) return { error: 'title_required' };
    if (!body) return { error: 'body_required' };
    const level = LEVELS.includes(p.level) ? p.level : 'normal';
    const displayMs = (typeof p.displayMs === 'number' && p.displayMs >= 0) ? p.displayMs : (level === 'critical' ? 0 : 8000);
    const retainDays = (typeof p.retainDays === 'number' && p.retainDays >= 0) ? p.retainDays : 30;
    const n = {
      id: uid(), ts: now(),
      title, body, level,
      source: typeof p.source === 'string' ? p.source : 'manual',
      deepLink: typeof p.deepLink === 'string' ? p.deepLink : '',
      pinned: !!p.pinned,
      displayMs,
      displayUntil: displayMs === 0 ? 0 : now() + displayMs,
      retainUntil: now() + retainDays * 86400000,
      audience: (p.audience && typeof p.audience === 'object') ? p.audience : { roles: ['admin'] },
      channels: Array.isArray(p.channels) ? p.channels : ['inapp'],
      status: 'queued',
      attempts: 0,
      idempotencyKey: idem || null,
      createdBy: admin ? admin.email : 'system',
      readBy: [], archivedBy: [],
    };
    c.notifications.unshift(n);
    // queue
    c.queue.push({ id: uid(), notificationId: n.id, attempts: 0, nextAttemptAt: now(), status: 'pending', lastError: '', idempotencyKey: n.idempotencyKey });
    commAudit(st, 'comm_notification_created', { notificationId: n.id, level, channels: n.channels }, n.createdBy);
    // bridge to customer D1 notifications so customer app receives it
    await bridgeCommToD1(env, n.audience, title, body);
    // process queue best-effort
    try { COMM_ACTIONS.commProcessQueue(st, {}, admin, env); } catch (e) {}
    return { extra: { id: n.id } };
  },

  commPinNotification(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const n = c.notifications.find((x) => x.id === String(p.id || ''));
    if (!n) return { error: 'not_found' };
    n.pinned = !n.pinned;
    commAudit(st, 'comm_notification_pinned', { notificationId: n.id, pinned: n.pinned }, admin.email);
    return {};
  },

  commArchiveNotification(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const n = c.notifications.find((x) => x.id === String(p.id || ''));
    if (!n) return { error: 'not_found' };
    if (!n.archivedBy.includes(admin.email)) n.archivedBy.push(admin.email);
    n.archived = true;
    commAudit(st, 'comm_notification_archived', { notificationId: n.id }, admin.email);
    return {};
  },

  commMarkNotifRead(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const n = c.notifications.find((x) => x.id === String(p.id || ''));
    if (!n) return { error: 'not_found' };
    if (!n.readBy.includes(admin.email)) n.readBy.push(admin.email);
    commAudit(st, 'comm_notification_read', { notificationId: n.id }, admin.email);
    return {};
  },

  commCreateTemplate(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!name) return { error: 'name_required' };
    const t = { id: uid(), name, subject: typeof p.subject === 'string' ? p.subject : '', body: typeof p.body === 'string' ? p.body : '', signature: typeof p.signature === 'string' ? p.signature : '', category: CATEGORIES.includes(p.category) ? p.category : 'general', createdAt: now(), createdBy: admin.email };
    c.templates.unshift(t);
    commAudit(st, 'comm_template_created', { templateId: t.id, name }, admin.email);
    return { extra: { id: t.id } };
  },

  commDeleteTemplate(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const idx = c.templates.findIndex((t) => t.id === String(p.id || ''));
    if (idx < 0) return { error: 'not_found' };
    c.templates.splice(idx, 1);
    commAudit(st, 'comm_template_deleted', { templateId: p.id }, admin.email);
    return {};
  },

  commCreateSignature(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!name) return { error: 'name_required' };
    const s = { id: uid(), name, html: typeof p.html === 'string' ? p.html : '', createdAt: now(), createdBy: admin.email };
    c.signatures.unshift(s);
    commAudit(st, 'comm_signature_created', { signatureId: s.id, name }, admin.email);
    return { extra: { id: s.id } };
  },

  commDeleteSignature(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const idx = c.signatures.findIndex((s) => s.id === String(p.id || ''));
    if (idx < 0) return { error: 'not_found' };
    c.signatures.splice(idx, 1);
    commAudit(st, 'comm_signature_deleted', { signatureId: p.id }, admin.email);
    return {};
  },

  commCreateRule(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const event = typeof p.event === 'string' ? p.event.trim() : '';
    if (!event) return { error: 'event_required' };
    const r = {
      id: uid(), event, enabled: p.enabled !== false,
      recipients: (p.recipients && typeof p.recipients === 'object') ? p.recipients : { roles: ['admin'] },
      channels: Array.isArray(p.channels) ? p.channels : ['inapp'],
      priority: LEVELS.includes(p.priority) ? p.priority : 'normal',
      displayMs: (typeof p.displayMs === 'number' && p.displayMs >= 0) ? p.displayMs : 8000,
      retainDays: (typeof p.retainDays === 'number' && p.retainDays >= 0) ? p.retainDays : 30,
      template: typeof p.template === 'string' ? p.template : '',
      createdAt: now(), createdBy: admin.email,
      dedupWindowSec: (typeof p.dedupWindowSec === 'number' && p.dedupWindowSec >= 0) ? p.dedupWindowSec : 300,
    };
    c.rules.unshift(r);
    commAudit(st, 'comm_rule_created', { ruleId: r.id, event }, admin.email);
    return { extra: { id: r.id } };
  },

  commToggleRule(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const r = c.rules.find((x) => x.id === String(p.id || ''));
    if (!r) return { error: 'not_found' };
    r.enabled = !r.enabled;
    commAudit(st, 'comm_rule_toggled', { ruleId: r.id, enabled: r.enabled }, admin.email);
    return {};
  },

  commDeleteRule(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const idx = c.rules.findIndex((x) => x.id === String(p.id || ''));
    if (idx < 0) return { error: 'not_found' };
    c.rules.splice(idx, 1);
    commAudit(st, 'comm_rule_deleted', { ruleId: p.id }, admin.email);
    return {};
  },

  async commEmitEvent(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    const event = typeof p.event === 'string' ? p.event : '';
    if (!event) return { error: 'event_required' };
    const payload = (p.payload && typeof p.payload === 'object') ? p.payload : {};
    const rules = c.rules.filter((r) => r.enabled && r.event === event);
    const created = [];
    for (const r of rules) {
      const idem = 'evt:' + event + ':' + (payload.entityId || payload.orderId || payload.messageId || '') + ':' + r.id;
      const ex = dedupCheck(c.notifications, idem);
      if (ex) { created.push(ex.id); continue; }
      const title = r.template ? r.template.split('||')[0] || event : event;
      const body = r.template && r.template.includes('||') ? r.template.split('||').slice(1).join('||') : (payload.summary || '');
      const n = {
        id: uid(), ts: now(), title, body: body || JSON.stringify(payload).slice(0, 500),
        level: r.priority, source: 'engine:' + event,
        deepLink: payload.deepLink || '',
        pinned: false,
        displayMs: r.displayMs, displayUntil: r.displayMs === 0 ? 0 : now() + r.displayMs,
        retainUntil: now() + r.retainDays * 86400000,
        audience: r.recipients, channels: r.channels,
        status: 'queued', attempts: 0, idempotencyKey: idem,
        createdBy: 'engine', readBy: [], archivedBy: [],
      };
      c.notifications.unshift(n);
      c.queue.push({ id: uid(), notificationId: n.id, attempts: 0, nextAttemptAt: now(), status: 'pending', lastError: '', idempotencyKey: n.idempotencyKey });
      commAudit(st, 'comm_notification_engine', { notificationId: n.id, event, ruleId: r.id }, 'engine');
      await bridgeCommToD1(env, n.audience, n.title, n.body);
      created.push(n.id);
    }
    try { await COMM_ACTIONS.commProcessQueue(st, {}, admin, env); } catch (e) {}
    return { extra: { created } };
  },

  commCreateBroadcast(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    const subject = typeof p.subject === 'string' ? p.subject.trim() : '';
    const body = typeof p.body === 'string' ? p.body.trim() : '';
    if (!subject || !body) return { error: 'subject_body_required' };
    const b = {
      id: uid(), ts: now(),
      scheduledAt: (typeof p.scheduledAt === 'number') ? p.scheduledAt : now(),
      audience: (p.audience && typeof p.audience === 'object') ? p.audience : { roles: ['customer'] },
      channels: Array.isArray(p.channels) ? p.channels : ['inapp'],
      subject, body,
      status: 'scheduled', createdBy: admin.email,
      idempotencyKey: (typeof p.idempotencyKey === 'string' && p.idempotencyKey.trim()) ? p.idempotencyKey.trim() : null,
    };
    const idem = b.idempotencyKey;
    if (idem) {
      const ex = c.broadcasts.find((x) => x.idempotencyKey === idem);
      if (ex) return { extra: { id: ex.id, dedup: true } };
    }
    c.broadcasts.unshift(b);
    commAudit(st, 'comm_broadcast_created', { broadcastId: b.id, audience: b.audience }, admin.email);
    return { extra: { id: b.id } };
  },

  async commSendBroadcast(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    const b = c.broadcasts.find((x) => x.id === String(p.id || ''));
    if (!b) return { error: 'not_found' };
    if (b.status === 'sent') return { extra: { dedup: true } };
    // create notification
    const nRes = await COMM_ACTIONS.commCreateNotification(st, {
      title: b.subject, body: b.body, level: 'normal', source: 'broadcast',
      audience: b.audience, channels: b.channels, retainDays: 30,
      idempotencyKey: 'broadcast:' + b.id,
    }, admin, env);
    b.status = 'sent';
    b.sentAt = now();
    // email delivery via queue processing
    try { COMM_ACTIONS.commProcessQueue(st, {}, admin, env); } catch (e) {}
    commAudit(st, 'comm_broadcast_sent', { broadcastId: b.id }, admin.email);
    return { extra: { notificationId: nRes && nRes.extra ? nRes.extra.id : null } };
  },

  async commProcessBroadcasts(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    const due = c.broadcasts.filter((b) => b.status === 'scheduled' && b.scheduledAt <= now());
    for (const b of due) {
      try { await COMM_ACTIONS.commSendBroadcast(st, { id: b.id }, admin, env); } catch (e) {}
    }
    return { extra: { processed: due.length } };
  },

  async commProcessQueue(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    try { await COMM_ACTIONS.commProcessBroadcasts(st, {}, admin, env); } catch (e) {}
    const pending = c.queue.filter((q) => (q.status === 'pending' || q.status === 'failed') && (q.nextAttemptAt || 0) <= now());
    let processed = 0;
    for (const q of pending) {
      const n = c.notifications.find((x) => x.id === q.notificationId);
      if (!n) { q.status = 'skipped'; continue; }
      q.attempts = (q.attempts || 0) + 1;
      n.attempts = q.attempts;
      // deliver per channels
      const results = [];
      const emails = (n.channels.includes('email')) ? resolveAudienceEmails(st, n.audience) : [];
      let emailOk = true, emailErr = '';
      if (n.channels.includes('email') && emails.length) {
        // synchronous fire-and-forget not possible; do sequential await via helper sync? We'll mark pending and let async wrapper handle.
        // We'll handle email in async wrapper below; here just set status.
      }
      // in-app always ok
      if (n.channels.includes('inapp')) results.push('inapp:ok');
      if (n.channels.includes('push')) results.push('push:not_configured');
      if (n.channels.includes('sms')) {
        if (env && (env.RESALA_API_TOKEN || env.RESALA_TOKEN || env.RESALA_API_KEY)) results.push('sms:pending');
        else results.push('sms:not_configured');
      }
      // email handled async
      if (n.channels.includes('email')) {
        if (!emails.length) { results.push('email:no_recipients'); }
        else { results.push('email:pending'); }
      }
      q.status = 'processing';
      processed++;
    }
    return { extra: { processed } };
  },

  commSetVersion(st, p, admin) {
    ensureComm(st);
    const c = st.comm;
    if (typeof p.current === 'string') c.version.current = p.current;
    if (typeof p.latest === 'string') c.version.latest = p.latest;
    if (typeof p.updateUrl === 'string') c.version.updateUrl = p.updateUrl;
    c.version.checkedAt = now();
    commAudit(st, 'comm_version_set', { version: c.version }, admin.email);
    return {};
  },

  commSendEmail(st, p, admin, env) {
    ensureComm(st);
    const c = st.comm;
    const to = typeof p.to === 'string' ? p.to.trim() : (Array.isArray(p.to) ? p.to.join(',') : '');
    const subject = typeof p.subject === 'string' ? p.subject.trim() : '';
    if (!to) return { error: 'bad_to' };
    if (!subject) return { error: 'bad_subject' };
    const text = typeof p.text === 'string' ? p.text : '';
    const html = typeof p.html === 'string' ? p.html : '';
    if (!text && !html) return { error: 'bad_body' };
    const category = CATEGORIES.includes(p.category) ? p.category : 'general';
    if (!hasPerm(admin, category)) return { error: 'forbidden_category' };
    // record message first (queued)
    const idem = typeof p.idempotencyKey === 'string' ? p.idempotencyKey.trim() : '';
    const ex = dedupCheck(c.messages, idem);
    if (ex) return { extra: { id: ex.id, dedup: true } };
    const msg = {
      id: uid(), ts: now(), threadId: p.threadId || uid(),
      direction: 'out', folder: 'sent',
      from: { type: 'admin', id: admin.email, name: admin.name || admin.email, phone: '', email: admin.email },
      to: { type: 'contact', id: '', name: p.toName || '', phone: p.toPhone || '', email: to },
      subject, body: text || html, category,
      orderId: p.orderId ? String(p.orderId) : '',
      priority: LEVELS.includes(p.priority) ? p.priority : 'normal',
      assignedTo: admin.email, tags: [], readBy: [admin.email], pinned: false, archived: false,
      status: 'queued', channels: ['email'],
      idempotencyKey: idem || null, attachments: [],
    };
    c.messages.unshift(msg);
    // send async via helper; since action is sync-ish, call helper and update status synchronously (await not available in non-async? actions are called as fn(); can be async). Make this action async.
    return (async () => {
      const res = await sendEmailHelper(env, { to, subject, html: html || undefined, text: text || undefined, from: p.from });
      if (res && res.ok) {
        msg.status = 'sent';
        msg.emailId = res.id;
        commAudit(st, 'comm_email_sent', { messageId: msg.id, to, emailId: res.id }, admin.email);
      } else {
        msg.status = 'failed';
        msg.lastError = (res && res.error) || 'send_failed';
        c.queue.push({ id: uid(), notificationId: null, messageId: msg.id, attempts: 1, nextAttemptAt: now() + 60000, status: 'failed', lastError: msg.lastError, idempotencyKey: idem || null });
        commAudit(st, 'comm_email_failed', { messageId: msg.id, to, error: msg.lastError }, admin.email);
      }
      return { extra: { id: msg.id, emailId: res && res.id } };
    })();
  },

};

// async queue processor wrapper (email delivery for notifications)
async function processQueueAsync(st, env) {
  ensureComm(st);
  const c = st.comm;
  const pending = c.queue.filter((q) => (q.status === 'pending' || q.status === 'failed') && (q.nextAttemptAt || 0) <= now());
  for (const q of pending) {
    if (q.messageId) {
      const msg = c.messages.find((m) => m.id === q.messageId);
      if (!msg) { q.status = 'skipped'; continue; }
      if (msg.status === 'sent') { q.status = 'sent'; continue; }
      q.attempts = (q.attempts || 0) + 1;
      const res = await sendEmailHelper(env, { to: msg.to.email, subject: msg.subject, text: msg.body });
      if (res && res.ok) { msg.status = 'sent'; msg.emailId = res.id; q.status = 'sent'; commAudit(st, 'comm_email_retry_ok', { messageId: msg.id }, 'system'); }
      else { msg.lastError = (res && res.error) || 'send_failed'; q.status = q.attempts >= 5 ? 'failed' : 'pending'; q.nextAttemptAt = now() + Math.min(300000, 60000 * Math.pow(2, q.attempts)); commAudit(st, 'comm_email_retry_fail', { messageId: msg.id, error: msg.lastError, attempt: q.attempts }, 'system'); }
      continue;
    }
    const n = c.notifications.find((x) => x.id === q.notificationId);
    if (!n) { q.status = 'skipped'; continue; }
    if (n.channels.includes('email')) {
      const emails = resolveAudienceEmails(st, n.audience);
      if (emails.length) {
        q.attempts = (q.attempts || 0) + 1;
        // send one email per recipient (batched)
        let allOk = true;
        for (const e of emails) {
          const res = await sendEmailHelper(env, { to: e, subject: n.title, text: n.body });
          if (!(res && res.ok)) { allOk = false; n.lastError = (res && res.error) || 'send_failed'; }
        }
        if (allOk) { n.emailStatus = 'sent'; }
        else { n.emailStatus = 'failed'; }
      }
    }
    if (n.channels.includes('sms')) {
      const phones = resolveAudiencePhones(st, n.audience);
      if (phones.length) {
        const res = await sendSmsHelper(env, { to: phones, content: (n.title ? n.title + '\n' : '') + (n.body || '') });
        if (res && res.ok) { n.smsStatus = 'sent'; n.smsCount = res.count; }
        else { n.smsStatus = 'failed'; n.lastError = (res && res.error) || 'send_failed'; }
      } else {
        n.smsStatus = 'no_recipients';
      }
    }
    q.status = 'sent';
    n.status = 'sent';
    n.sentAt = now();
  }
}

// wrap commProcessQueue to be async-capable: redefine
COMM_ACTIONS.commProcessQueue = async function (st, p, admin, env) {
  ensureComm(st);
  const c = st.comm;
  try { COMM_ACTIONS.commProcessBroadcasts(st, {}, admin, env); } catch (e) {}
  await processQueueAsync(st, env);
  // cleanup expired notifications (retention)
  const nowTs = now();
  c.notifications = c.notifications.filter((n) => (n.retainUntil || 0) === 0 || (n.retainUntil || 0) > nowTs || n.pinned);
  return { extra: { ok: true } };
};

// public helpers
function publicVersion(st) {
  ensureComm(st);
  return st.comm.version;
}
function publicNotifications(st, role) {
  ensureComm(st);
  const c = st.comm;
  const nowTs = now();
  return c.notifications.filter((n) => {
    if (n.archived) return false;
    if (n.retainUntil && n.retainUntil < nowTs && !n.pinned) return false;
    const aud = n.audience || {};
    const roles = Array.isArray(aud.roles) ? aud.roles : [];
    if (role && roles.length && !roles.includes(role) && !roles.includes('all')) return false;
    return true;
  }).map((n) => ({ id: n.id, ts: n.ts, title: n.title, body: n.body, level: n.level, deepLink: n.deepLink, pinned: n.pinned, displayMs: n.displayMs, displayUntil: n.displayUntil }));
}

async function handleComm(request, env, url, path, method, admin) {
  // public endpoints
  if (method === 'GET' && path === '/api/comm/version') {
    // need workspace; load
    // env DB
    const { loadWs } = globalThis.__comm_helpers || {};
    return null;
  }
  return null;
}

globalThis.__comm_actions = COMM_ACTIONS;
globalThis.__comm_ensure = ensureComm;
globalThis.__comm_publicVersion = publicVersion;
globalThis.__comm_publicNotifications = publicNotifications;
globalThis.__comm_processQueueAsync = processQueueAsync;
globalThis.__comm_sendEmail = sendEmailHelper;
globalThis.__comm_sendSms = sendSmsHelper;

export { COMM_ACTIONS, ensureComm, publicVersion, publicNotifications, processQueueAsync, sendEmailHelper, sendSmsHelper, hasPerm, LEVELS, CATEGORIES };
