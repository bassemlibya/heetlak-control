/* HEETLAK LIVE — Real-time operations & geolocation command center (admin API).
 * Additive module: unified live state, alerts, coverage zones, driver location history
 * (sampled, with retention), geographic analytics and Smart Dispatch scoring.
 * Mounted before the business/commerce routers so /api/admin/live/* resolves here.
 */
'use strict';
import * as ID from './identity.js';
import * as CO from './commerce.js';

const now = () => Date.now();
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra || {}),
  });
}
async function readBody(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > 300 * 1024) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > 300 * 1024) return { error: 'too_large' };
  if (!text) return { body: {} };
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'bad_request' };
    return { body: b };
  } catch (e) { return { error: 'bad_request' }; }
}
function originOk(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site === 'same-origin') return true;
  if (site && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const oh = new URL(origin).host.toLowerCase();
    const hosts = new Set([new URL(request.url).host.toLowerCase()]);
    const hh = request.headers.get('host'); if (hh) hosts.add(hh.toLowerCase());
    const xf = request.headers.get('x-forwarded-host'); if (xf) hosts.add(xf.split(',')[0].trim().toLowerCase());
    return hosts.has(oh);
  } catch (e) { return false; }
}
async function getAdmin(request, env) {
  const h = request.headers.get('cookie') || '';
  let token = '';
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === 'hc_sid') token = part.slice(i + 1).trim(); }
  if (!token) return null;
  const th = await sha256(token);
  const arow = await env.DB.prepare('SELECT s.expires_at, a.id, a.name, a.email, a.role FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?').bind(th).first();
  if (!arow || arow.expires_at < now()) return null;
  return { id: arow.id, name: arow.name, email: arow.email, role: arow.role || 'owner' };
}

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (x) => x * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function bearing(lat1, lng1, lat2, lng2) {
  const toRad = (x) => x * Math.PI / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function angleDiff(a, b) { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }

/* ---------- schema (idempotent, additive only) ---------- */
export async function ensureLiveSchema(env) {
  const alters = [
    "ALTER TABLE businesses ADD COLUMN area TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN district TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN neighborhood TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE driver_locations ADD COLUMN vehicle TEXT NOT NULL DEFAULT 'bike'",
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS location_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
      speed REAL, heading REAL, accuracy REAL, status TEXT, ts INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_loc_hist_user_ts ON location_history(user_id, ts)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_loc_hist_ts ON location_history(ts)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS coverage_zones (
      id TEXT PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT, city TEXT NOT NULL DEFAULT '',
      area TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#6D45C4', geojson TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_zones_city ON coverage_zones(city, active)'),
  ]);
}

/* ---------- settings ---------- */
const DEFAULT_SETTINGS = { stale_sec: 300, late_min: 45, retention_days: 7, auto_assign: 0, replay_hours: 6 };
export async function liveSettings(env) {
  let cur = {};
  try {
    const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'live_ops'").first();
    if (row && row.value) cur = JSON.parse(row.value) || {};
  } catch (e) {}
  const out = Object.assign({}, DEFAULT_SETTINGS, cur);
  out.stale_sec = intIn(out.stale_sec, 30, 3600) || DEFAULT_SETTINGS.stale_sec;
  out.late_min = intIn(out.late_min, 5, 1440) || DEFAULT_SETTINGS.late_min;
  out.retention_days = intIn(out.retention_days, 1, 30) || DEFAULT_SETTINGS.retention_days;
  out.replay_hours = intIn(out.replay_hours, 1, 24) || DEFAULT_SETTINGS.replay_hours;
  out.auto_assign = out.auto_assign ? 1 : 0;
  return out;
}

const PII_ROLES = ['owner', 'admin', 'operations', 'ops', 'operations_manager', 'support', 'administrator', 'system_owner'];
const canSeePII = (admin) => PII_ROLES.includes(String((admin && admin.role) || 'owner').toLowerCase());

/* ---------- live state ---------- */
const ACTIVE_ORDER = ['pending', 'confirmed', 'preparing', 'out_for_delivery'];
const DRIVER_ORDER_FLOW = { pending: 'assigned', confirmed: 'assigned', preparing: 'waiting_preparation', out_for_delivery: 'heading_to_customer' };

function driverLiveStatus(loc, curOrder, nowMs, staleMs) {
  if (!loc || loc.loc_updated == null) return 'offline';
  if (nowMs - loc.loc_updated > staleMs) return 'location_unavailable';
  if (loc.loc_available === 0 || loc.loc_status === 'offline' || loc.loc_status === 'paused') return 'paused';
  if (curOrder) return DRIVER_ORDER_FLOW[curOrder.status] || 'assigned';
  return 'available';
}

function areaOfBiz(b) { return b.area || b.district || b.neighborhood || ''; }

export async function buildLiveState(env, admin, qs) {
  const settings = await liveSettings(env);
  const nowMs = now();
  const staleMs = settings.stale_sec * 1000;
  const lateMs = settings.late_min * 60 * 1000;
  const pii = canSeePII(admin);
  const city = str(qs.get('city') || '', 30);
  const areaFilter = str(qs.get('area') || '', 80);
  const category = str(qs.get('category') || '', 20);
  const status = str(qs.get('status') || '', 30);
  const dstatus = str(qs.get('dstatus') || '', 30);

  const [drvRows, bizRows, ordRows, doneRows, smartRows, zoneRows] = await Promise.all([
    env.DB.prepare(`SELECT u.id, u.name, u.phone, u.haoma_id,
        dl.lat AS loc_lat, dl.lng AS loc_lng, dl.speed AS loc_speed, dl.heading AS loc_heading,
        dl.accuracy AS loc_accuracy, dl.status AS loc_status, dl.available AS loc_available,
        dl.vehicle AS loc_vehicle, dl.updated_at AS loc_updated
      FROM users u JOIN user_roles r ON r.user_id = u.id
      LEFT JOIN driver_locations dl ON dl.user_id = u.id
      WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active'
      GROUP BY u.id ORDER BY u.name LIMIT 1000`).all(),
    env.DB.prepare(`SELECT id,type,name_ar,name_en,city,area,district,neighborhood,status,is_open,orders_open,
        delivery_fee,lat,lng,phone,rating,eta,prep_time_min,icon,logo_url,verified
      FROM businesses ORDER BY created_at DESC LIMIT 1000`).all(),
    env.DB.prepare(`SELECT o.id,o.user_id,o.status,o.store_id,o.store_name,o.store_type,o.created_at,o.updated_at,
        o.city,o.address_text,o.driver_user_id,o.driver_name,o.total,o.delivery_lat,o.delivery_lng,
        b.lat AS store_lat,b.lng AS store_lng,b.city AS biz_city,b.area AS biz_area,
        b.district AS biz_district,b.neighborhood AS biz_neighborhood
      FROM customer_orders o LEFT JOIN businesses b ON b.id = o.store_id
      WHERE o.status IN ('pending','confirmed','preparing','out_for_delivery')
      ORDER BY o.created_at DESC LIMIT 500`).all(),
    env.DB.prepare(`SELECT id,store_name,driver_name,total,city,updated_at FROM customer_orders
      WHERE status = 'delivered' AND updated_at >= ? ORDER BY updated_at DESC LIMIT 30`).bind(nowMs - 30 * 60 * 1000).all(),
    env.DB.prepare(`SELECT id,status,city,area,address_text,customer_user_id,assigned_driver_id,assigned_driver_name,
        store_id,store_name,created_at,updated_at FROM smart_shopper_orders
      WHERE status NOT IN ('delivered','cancelled') ORDER BY created_at DESC LIMIT 200`).all(),
    env.DB.prepare('SELECT id,name_ar,name_en,city,area,color,geojson,active FROM coverage_zones WHERE active = 1 LIMIT 200').all(),
  ]);

  const allOrders = ordRows.results || [];
  const allBiz = bizRows.results || [];
  const activeByStore = {};
  const activeByDriver = {};
  const activeByDriverList = {};
  for (const o of allOrders) {
    if (o.store_id) activeByStore[o.store_id] = (activeByStore[o.store_id] || 0) + 1;
    if (o.driver_user_id) {
      activeByDriver[o.driver_user_id] = (activeByDriver[o.driver_user_id] || 0) + 1;
      (activeByDriverList[o.driver_user_id] = activeByDriverList[o.driver_user_id] || []).push(o);
    }
  }

  // Businesses (with operational metrics).
  let businesses = allBiz.map((b) => {
    const linkedDrivers = new Set();
    for (const o of allOrders) if (o.store_id === b.id && o.driver_user_id) linkedDrivers.add(o.driver_user_id);
    const accepts = b.status === 'active' && !!b.is_open && b.orders_open !== 0;
    return {
      id: b.id, type: b.type, name_ar: b.name_ar, name_en: b.name_en || b.name_ar,
      city: b.city || '', area: b.area || '', district: b.district || '', neighborhood: b.neighborhood || '',
      status: b.status, is_open: b.is_open ? 1 : 0, orders_open: b.orders_open !== 0 ? 1 : 0, accepts_orders: accepts,
      lat: b.lat, lng: b.lng, phone: pii ? (b.phone || '') : '', rating: Number(b.rating) || 0,
      eta: b.eta || '', prep_time_min: Number(b.prep_time_min) || 0, delivery_fee: b.delivery_fee || 0,
      icon: b.icon || 'store', logo_url: b.logo_url || '', verified: b.verified ? 1 : 0,
      active_orders: activeByStore[b.id] || 0, drivers_linked: linkedDrivers.size,
      home: b.type === 'hb',
    };
  });
  if (city) businesses = businesses.filter((b) => b.city === city);
  if (areaFilter) businesses = businesses.filter((b) => b.area === areaFilter || b.district === areaFilter || b.neighborhood === areaFilter);
  if (category) businesses = businesses.filter((b) => b.type === category);

  // Orders.
  let orders = allOrders.map((o) => ({
    id: o.id, status: o.status, created_at: o.created_at, updated_at: o.updated_at,
    city: o.city || o.biz_city || '', area: o.biz_area || o.biz_district || o.biz_neighborhood || '',
    address_text: o.address_text || '', store_id: o.store_id || '', store_name: o.store_name || '',
    store_type: o.store_type || '', store_lat: o.store_lat, store_lng: o.store_lng,
    driver_id: o.driver_user_id || '', driver_name: o.driver_name || '',
    customer_lat: o.delivery_lat, customer_lng: o.delivery_lng, total: o.total || 0,
    user_id: o.user_id || '',
    age_min: Math.floor((nowMs - (o.created_at || nowMs)) / 60000),
    late: (nowMs - (o.created_at || nowMs)) > lateMs,
  }));
  if (city) orders = orders.filter((o) => o.city === city);
  if (areaFilter) orders = orders.filter((o) => o.area === areaFilter);
  if (category) orders = orders.filter((o) => o.store_type === category);
  if (['pending', 'confirmed', 'preparing', 'out_for_delivery'].includes(status)) orders = orders.filter((o) => o.status === status);
  if (status === 'late') orders = orders.filter((o) => o.late);
  const orderCityById = {};
  for (const o of orders) orderCityById[o.id] = o.city;

  // Drivers.
  const curOrderByDriver = {};
  for (const o of orders) {
    if (o.driver_id && !curOrderByDriver[o.driver_id]) curOrderByDriver[o.driver_id] = o;
  }
  let drivers = (drvRows.results || []).map((d) => {
    const loc = d.loc_updated != null ? { loc_lat: d.loc_lat, loc_lng: d.loc_lng, loc_speed: d.loc_speed, loc_heading: d.loc_heading, loc_accuracy: d.loc_accuracy, loc_status: d.loc_status, loc_available: d.loc_available, loc_updated: d.loc_updated } : null;
    const cur = curOrderByDriver[d.id] || null;
    const st = driverLiveStatus(loc, cur, nowMs, staleMs);
    const ageSec = loc ? Math.max(0, Math.floor((nowMs - loc.loc_updated) / 1000)) : null;
    return {
      id: d.id, name: d.name, phone: pii ? (d.phone || '') : '', haoma_id: d.haoma_id || '',
      lat: loc ? loc.loc_lat : null, lng: loc ? loc.loc_lng : null,
      speed: loc ? loc.loc_speed : null, heading: loc ? loc.loc_heading : null,
      accuracy: loc ? loc.loc_accuracy : null, last_update: loc ? loc.loc_updated : null,
      age_sec: ageSec, stale: ageSec != null && ageSec * 1000 > staleMs,
      status: st, load: activeByDriver[d.id] || 0,
      vehicle: d.loc_vehicle || 'bike',
      current_order: cur ? { id: cur.id, status: cur.status, store_name: cur.store_name, city: cur.city } : null,
      orders: (activeByDriverList[d.id] || []).map((o) => ({ id: o.id, status: o.status, store_name: o.store_name })),
    };
  });
  if (city) drivers = drivers.filter((d) => !d.current_order || d.current_order.city === city || d.status === 'available');
  if (areaFilter) drivers = drivers.filter((d) => { const co = curOrderByDriver[d.id]; return !co || co.area === areaFilter; });
  if (dstatus) drivers = drivers.filter((d) => (dstatus === 'busy' ? ['assigned', 'waiting_preparation', 'heading_to_customer'].includes(d.status) : d.status === dstatus));

  // Customers: only those with active orders and delivery coordinates (operational need only).
  const custIds = [...new Set(orders.filter((o) => o.user_id && o.customer_lat != null && o.customer_lng != null).map((o) => o.user_id))].slice(0, 500);
  let usersById = {};
  if (custIds.length) {
    const ph = custIds.map(() => '?').join(',');
    const urows = await env.DB.prepare('SELECT id,name,phone FROM users WHERE id IN (' + ph + ')').bind(...custIds).all();
    for (const u of urows.results || []) usersById[u.id] = u;
  }
  const seenCust = new Set();
  const customers = [];
  for (const o of orders) {
    if (!o.user_id || o.customer_lat == null || o.customer_lng == null) continue;
    const key = o.user_id + '|' + o.id;
    if (seenCust.has(key)) continue; seenCust.add(key);
    const u = usersById[o.user_id] || {};
    customers.push({
      id: o.user_id, order_id: o.id, order_status: o.status, city: o.city,
      name: pii ? (u.name || '') : (u.name ? u.name.split(' ')[0] : 'عميل'),
      phone: pii ? (u.phone || '') : '',
      lat: o.customer_lat, lng: o.customer_lng, address_limited: o.area || o.city || '',
      store_name: o.store_name,
    });
  }

  // Smart Shopper missions.
  let smart = (smartRows.results || []).map((s) => ({
    id: s.id, status: s.status, city: s.city || '', area: s.area || '', address_text: pii ? (s.address_text || '') : '',
    assigned_driver_id: s.assigned_driver_id || '', assigned_driver_name: s.assigned_driver_name || '',
    store_id: s.store_id || '', store_name: s.store_name || '', created_at: s.created_at, updated_at: s.updated_at,
  }));
  if (city) smart = smart.filter((s) => s.city === city);
  if (areaFilter) smart = smart.filter((s) => s.area === areaFilter);

  const zones = (zoneRows.results || []).map((z) => ({
    id: z.id, name_ar: z.name_ar, name_en: z.name_en || z.name_ar, city: z.city || '', area: z.area || '',
    color: z.color || '#6D45C4', geojson: z.geojson, active: z.active ? 1 : 0,
  })).filter((z) => !city || !z.city || z.city === city);

  // Geographic analytics (areas).
  const areaMap = {};
  const ensureArea = (c, a) => {
    const k = (c || '') + '|' + (a || '');
    if (!areaMap[k]) areaMap[k] = { key: k, city: c || '', area: a || '', orders: 0, unassigned: 0, businesses: 0, drivers: 0, flags: [] };
    return areaMap[k];
  };
  for (const z of zones) if (z.area || z.city) ensureArea(z.city, z.area);
  for (const b of businesses) {
    if (b.status !== 'active' || !b.is_open) continue;
    const a = ensureArea(b.city, areaOfBiz(b));
    a.businesses++;
  }
  for (const o of orders) {
    const a = ensureArea(o.city, o.area);
    a.orders++;
    if (!o.driver_id) a.unassigned++;
    else a.drivers++;
  }
  const areas = Object.values(areaMap).map((a) => {
    const flags = [];
    if (a.orders >= 3) flags.push('high_demand');
    if (a.unassigned > 0) flags.push('needs_couriers');
    if (a.orders > 0 && a.businesses === 0) flags.push('underserved');
    return Object.assign(a, { flags });
  }).sort((x, y) => (y.orders - x.orders) || (x.businesses - y.businesses));

  // Alerts (from real data only).
  const alerts = [];
  for (const o of orders) {
    if (o.late) alerts.push({
      id: 'late:' + o.id, type: 'late_order', severity: 'high', at: o.created_at,
      title_ar: 'طلب متأخر', title_en: 'Late order',
      detail_ar: `الطلب #${o.id} تجاوز ${settings.late_min} دقيقة دون اكتمال.`, detail_en: `Order #${o.id} exceeded ${settings.late_min} minutes.`,
      entity: { kind: 'order', id: o.id }, lat: o.store_lat, lng: o.store_lng,
    });
    if (!o.driver_id && (o.status === 'pending' || o.status === 'confirmed')) alerts.push({
      id: 'unassigned:' + o.id, type: 'unassigned_order', severity: 'medium', at: o.created_at,
      title_ar: 'طلب بدون مندوب', title_en: 'Unassigned order',
      detail_ar: `الطلب #${o.id} من ${o.store_name || 'متجر'} بانتظار مندوب.`, detail_en: `Order #${o.id} from ${o.store_name || 'store'} has no courier.`,
      entity: { kind: 'order', id: o.id }, lat: o.store_lat, lng: o.store_lng,
    });
  }
  for (const d of drivers) {
    if (d.current_order && d.status === 'location_unavailable') alerts.push({
      id: 'stale:' + d.id, type: 'stale_location', severity: 'high', at: d.last_update || nowMs,
      title_ar: 'انقطاع تحديث الموقع', title_en: 'Location update missing',
      detail_ar: `${d.name} لديه طلب نشط ولم يرسل موقعاً منذ ${Math.round((d.age_sec || 0) / 60)} دقيقة.`, detail_en: `${d.name} has an active order and no GPS update for ${Math.round((d.age_sec || 0) / 60)} min.`,
      entity: { kind: 'driver', id: d.id }, lat: d.lat, lng: d.lng,
    });
  }
  for (const a of areas) {
    if (a.flags.includes('needs_couriers')) alerts.push({
      id: 'shortage:' + a.key, type: 'driver_shortage', severity: 'medium', at: nowMs,
      title_ar: 'نقص مندوبين', title_en: 'Courier shortage',
      detail_ar: `${a.unassigned} طلب بدون مندوب في ${a.area || a.city || 'منطقة غير محددة'}.`, detail_en: `${a.unassigned} unassigned order(s) in ${a.area || a.city || 'unset area'}.`,
      entity: { kind: 'area', id: a.key }, lat: null, lng: null,
    });
  }
  for (const b of businesses) {
    if (b.status === 'active' && (!b.is_open || b.orders_open === 0)) alerts.push({
      id: 'paused:' + b.id, type: 'paused_business', severity: 'medium', at: nowMs,
      title_ar: 'نشاط متوقف', title_en: 'Business paused',
      detail_ar: `${b.name_ar} ${b.is_open ? 'أوقف استقبال الطلبات' : 'مغلق حالياً'}.`, detail_en: `${b.name_en} ${b.is_open ? 'stopped accepting orders' : 'is closed'}.`,
      entity: { kind: 'business', id: b.id }, lat: b.lat, lng: b.lng,
    });
  }
  for (const r of (doneRows.results || [])) {
    if (city && r.city !== city) continue;
    alerts.push({
      id: 'done:' + r.id, type: 'completed_order', severity: 'low', at: r.updated_at,
      title_ar: 'طلب مكتمل', title_en: 'Order completed',
      detail_ar: `تم تسليم الطلب #${r.id} من ${r.store_name || ''}.`, detail_en: `Order #${r.id} from ${r.store_name || ''} was delivered.`,
      entity: { kind: 'order', id: r.id }, lat: null, lng: null,
    });
  }
  const sevRank = { high: 0, medium: 1, low: 2 };
  alerts.sort((x, y) => (sevRank[x.severity] - sevRank[y.severity]) || (y.at - x.at));

  const kpis = {
    businesses_total: businesses.length,
    businesses_active: businesses.filter((b) => b.accepts_orders).length,
    home_businesses: businesses.filter((b) => b.home).length,
    drivers_total: drivers.length,
    drivers_online: drivers.filter((d) => !['offline', 'location_unavailable'].includes(d.status)).length,
    drivers_available: drivers.filter((d) => d.status === 'available').length,
    drivers_busy: drivers.filter((d) => ['assigned', 'waiting_preparation', 'heading_to_customer'].includes(d.status)).length,
    drivers_stale: drivers.filter((d) => d.status === 'location_unavailable').length,
    customers_active: customers.length,
    orders_active: orders.length,
    orders_late: orders.filter((o) => o.late).length,
    orders_unassigned: orders.filter((o) => !o.driver_id).length,
    smart_active: smart.length,
    zones: zones.length,
    alerts_total: alerts.length,
    alerts_high: alerts.filter((a) => a.severity === 'high').length,
    unassigned_drivers: areas.reduce((a, x) => a + x.unassigned, 0),
  };

  return {
    generated_at: nowMs, settings, pii: pii,
    filters: { city, area: areaFilter, category, status, dstatus },
    kpis, drivers, businesses, orders, customers, smart, zones, areas, alerts,
    recent_completed: (doneRows.results || []).filter((r) => !city || r.city === city).map((r) => ({ id: r.id, store_name: r.store_name, driver_name: r.driver_name, total: r.total, updated_at: r.updated_at })),
  };
}

/* ---------- handlers ---------- */
export async function handleLiveOpsApi(request, env, url, path, method) {
  if (!path.startsWith('/api/admin/live/')) return null;
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  const admin = await getAdmin(request, env);
  if (!admin) return json({ error: 'unauthorized' }, 401);
  const write = !['GET', 'HEAD'].includes(method);
  if (write && !originOk(request)) return json({ error: 'forbidden' }, 403);
  const ok = (d, s) => json(d, s || 200);

  /* state (all layers, KPIs, alerts, areas) */
  if (method === 'GET' && path === '/api/admin/live/state') {
    try {
      return ok(await buildLiveState(env, admin, url.searchParams));
    } catch (e) {
      console.error('live state err', e && e.message);
      return ok({ error: 'server_error', detail: String(e && e.message || e) }, 500);
    }
  }
  if (method === 'GET' && path === '/api/admin/live/alerts') {
    const st = await buildLiveState(env, admin, url.searchParams);
    return ok({ alerts: st.alerts, kpis: st.kpis, generated_at: st.generated_at });
  }

  /* settings */
  if (method === 'GET' && path === '/api/admin/live/settings') {
    return ok({ settings: await liveSettings(env) });
  }
  if (method === 'PUT' && path === '/api/admin/live/settings') {
    if (!['owner', 'admin', 'operations_manager'].includes(String(admin.role || '').toLowerCase())) return ok({ error: 'forbidden' }, 403);
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const cur = await liveSettings(env);
    const next = Object.assign({}, cur);
    if (p.stale_sec !== undefined) { const v = intIn(p.stale_sec, 30, 3600); if (v === null) return ok({ error: 'bad_stale_sec' }, 400); next.stale_sec = v; }
    if (p.late_min !== undefined) { const v = intIn(p.late_min, 5, 1440); if (v === null) return ok({ error: 'bad_late_min' }, 400); next.late_min = v; }
    if (p.retention_days !== undefined) { const v = intIn(p.retention_days, 1, 30); if (v === null) return ok({ error: 'bad_retention_days' }, 400); next.retention_days = v; }
    if (p.replay_hours !== undefined) { const v = intIn(p.replay_hours, 1, 24); if (v === null) return ok({ error: 'bad_replay_hours' }, 400); next.replay_hours = v; }
    if (p.auto_assign !== undefined) next.auto_assign = p.auto_assign ? 1 : 0;
    await env.DB.prepare("INSERT INTO app_settings (key,value,updated_at) VALUES ('live_ops',?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify(next), now()).run();
    await ID.identityAudit(env, 'admin', admin.email, 'live_settings_updated', 'settings', 'live_ops', JSON.stringify(cur), JSON.stringify(next), 'live');
    return ok({ ok: true, settings: next });
  }

  /* coverage zones (GeoJSON polygons) */
  if (method === 'GET' && path === '/api/admin/live/zones') {
    const rows = await env.DB.prepare('SELECT * FROM coverage_zones ORDER BY created_at DESC LIMIT 500').all();
    return ok({ zones: rows.results || [] });
  }
  if (method === 'POST' && path === '/api/admin/live/zones') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const name_ar = str(p.name_ar, 80);
    if (name_ar.length < 2) return ok({ error: 'name_required' }, 400);
    let geo = p.geojson;
    if (typeof geo === 'string') { try { geo = JSON.parse(geo); } catch (e) { return ok({ error: 'bad_geojson' }, 400); } }
    if (!geo || typeof geo !== 'object') return ok({ error: 'bad_geojson' }, 400);
    const geom = geo.type === 'Feature' ? geo.geometry : geo;
    const geomType = geom && geom.type;
    if (!['Polygon', 'MultiPolygon'].includes(geomType)) return ok({ error: 'polygon_required' }, 400);
    const coords = geom.coordinates;
    if (!Array.isArray(coords) || !coords.length) return ok({ error: 'bad_geojson' }, 400);
    const geoStr = JSON.stringify(geo);
    if (geoStr.length > 120000) return ok({ error: 'too_large' }, 413);
    const ts = now();
    const id = str(p.id, 40) || uid('zn');
    const existing = await env.DB.prepare('SELECT id FROM coverage_zones WHERE id = ?').bind(id).first();
    const color = /^#[0-9a-fA-F]{3,8}$/.test(String(p.color || '')) ? String(p.color) : '#6D45C4';
    if (existing) {
      await env.DB.prepare('UPDATE coverage_zones SET name_ar=?, name_en=?, city=?, area=?, color=?, geojson=?, active=?, updated_at=? WHERE id=?')
        .bind(name_ar, str(p.name_en, 80), str(p.city, 30), str(p.area, 80), color, geoStr, p.active === 0 || p.active === false ? 0 : 1, ts, id).run();
    } else {
      await env.DB.prepare('INSERT INTO coverage_zones (id,name_ar,name_en,city,area,color,geojson,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .bind(id, name_ar, str(p.name_en, 80), str(p.city, 30), str(p.area, 80), color, geoStr, p.active === 0 || p.active === false ? 0 : 1, ts, ts).run();
    }
    await ID.identityAudit(env, 'admin', admin.email, existing ? 'live_zone_updated' : 'live_zone_created', 'coverage_zone', id, existing ? 'existing' : null, JSON.stringify({ name_ar, city: str(p.city, 30), area: str(p.area, 80), geom_type: geomType }), 'live');
    return ok({ ok: true, id });
  }
  const zm = path.match(/^\/api\/admin\/live\/zones\/([^/]+)$/);
  if (zm && method === 'DELETE') {
    const id = decodeURIComponent(zm[1]);
    const z = await env.DB.prepare('SELECT id,name_ar FROM coverage_zones WHERE id = ?').bind(id).first();
    if (!z) return ok({ error: 'not_found' }, 404);
    await env.DB.prepare('DELETE FROM coverage_zones WHERE id = ?').bind(id).run();
    await ID.identityAudit(env, 'admin', admin.email, 'live_zone_deleted', 'coverage_zone', id, z.name_ar, null, 'live');
    return ok({ ok: true });
  }

  /* history / replay (audited access) */
  if (method === 'GET' && path === '/api/admin/live/track') {
    const settings = await liveSettings(env);
    const kind = url.searchParams.get('kind') === 'order' ? 'order' : 'driver';
    const id = str(url.searchParams.get('id') || '', 80);
    if (!id) return ok({ error: 'id_required' }, 400);
    const nowMs = now();
    const retentionMs = settings.retention_days * 24 * 60 * 60 * 1000;
    const maxSpan = settings.replay_hours * 60 * 60 * 1000;
    let to = Number(url.searchParams.get('to'));
    if (!Number.isFinite(to) || to <= 0) to = nowMs;
    to = Math.min(to, nowMs);
    let from = Number(url.searchParams.get('from'));
    if (!Number.isFinite(from) || from <= 0) from = to - Math.min(maxSpan, 2 * 60 * 60 * 1000);
    from = Math.max(from, nowMs - retentionMs, to - maxSpan);
    if (to <= from) to = from + 1000;
    let userId = null;
    let orderCtx = null;
    if (kind === 'driver') userId = id;
    else {
      const o = await env.DB.prepare(`SELECT o.id,o.status,o.store_id,o.store_name,o.driver_user_id,o.driver_name,o.delivery_lat,o.delivery_lng,
          o.created_at,o.updated_at,b.lat AS store_lat,b.lng AS store_lng
        FROM customer_orders o LEFT JOIN businesses b ON b.id = o.store_id WHERE o.id = ?`).bind(id).first();
      if (!o) return ok({ error: 'not_found' }, 404);
      userId = o.driver_user_id || null;
      const evs = await env.DB.prepare('SELECT status,note,ts FROM customer_order_events WHERE order_id = ? ORDER BY ts ASC LIMIT 100').bind(id).all();
      orderCtx = {
        id: o.id, status: o.status, store_name: o.store_name, driver_id: o.driver_user_id || null, driver_name: o.driver_name || '',
        store_lat: o.store_lat, store_lng: o.store_lng, customer_lat: o.delivery_lat, customer_lng: o.delivery_lng,
        created_at: o.created_at, updated_at: o.updated_at, events: evs.results || [],
      };
    }
    let points = [];
    if (userId) {
      const rows = await env.DB.prepare('SELECT lat,lng,speed,heading,accuracy,status,ts FROM location_history WHERE user_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC LIMIT 3000').bind(userId, from, to).all();
      points = (rows.results || []).map((r) => ({ lat: r.lat, lng: r.lng, speed: r.speed, heading: r.heading, ts: r.ts }));
    }
    await ID.identityAudit(env, 'admin', admin.email, 'live_track_viewed', 'location_subject', kind + ':' + id, null, JSON.stringify({ from, to, points: points.length }), 'live');
    return ok({ kind, id, driver_id: userId, from, to, points, order: orderCtx, retention_days: settings.retention_days, max_span_hours: settings.replay_hours });
  }

  /* Smart Dispatch: ranked driver suggestions with transparent scoring */
  if (method === 'POST' && path === '/api/admin/live/dispatch/suggest') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const oid = str((parsed.body || {}).order_id, 80);
    if (!oid) return ok({ error: 'order_id_required' }, 400);
    const o = await env.DB.prepare(`SELECT o.id,o.status,o.store_id,o.store_name,o.city,o.driver_user_id,o.delivery_lat,o.delivery_lng,
        b.lat AS store_lat,b.lng AS store_lng FROM customer_orders o LEFT JOIN businesses b ON b.id = o.store_id WHERE o.id = ?`).bind(oid).first();
    if (!o) return ok({ error: 'not_found' }, 404);
    if (!['confirmed', 'preparing', 'out_for_delivery'].includes(o.status)) return ok({ error: 'assign_not_allowed' }, 400);
    const pickupLat = o.store_lat != null ? Number(o.store_lat) : (o.delivery_lat != null ? Number(o.delivery_lat) : null);
    const pickupLng = o.store_lng != null ? Number(o.store_lng) : (o.delivery_lng != null ? Number(o.delivery_lng) : null);
    if (pickupLat == null || pickupLng == null) return ok({ error: 'no_pickup_location' }, 400);
    const settings = await liveSettings(env);
    const nowMs = now();
    const staleMs = settings.stale_sec * 1000;
    const pii = canSeePII(admin);
    const drows = await env.DB.prepare(`SELECT u.id,u.name,u.phone,dl.lat,dl.lng,dl.speed,dl.heading,dl.status AS loc_status,
        dl.available AS loc_available,dl.vehicle,dl.updated_at FROM users u
        JOIN user_roles r ON r.user_id = u.id LEFT JOIN driver_locations dl ON dl.user_id = u.id
        WHERE r.role_code = 'DRIVER' AND r.status = 'active' AND u.status = 'active' GROUP BY u.id`).all();
    const loadRows = await env.DB.prepare("SELECT driver_user_id, COUNT(*) AS c FROM customer_orders WHERE driver_user_id IS NOT NULL AND status IN ('confirmed','preparing','out_for_delivery') GROUP BY driver_user_id").all();
    const loads = {};
    for (const r of loadRows.results || []) loads[r.driver_user_id] = Number(r.c) || 0;
    const areaOrders = await env.DB.prepare("SELECT COUNT(*) AS n FROM customer_orders o LEFT JOIN businesses b ON b.id=o.store_id WHERE o.status IN ('pending','confirmed','preparing','out_for_delivery') AND COALESCE(o.city,b.city) = ?").bind(o.city || '').first();
    const areaDemand = Number(areaOrders && areaOrders.n) || 0;
    const cands = [];
    for (const d of drows.results || []) {
      if (d.lat == null || d.lng == null || d.updated_at == null) continue;
      if (nowMs - d.updated_at > staleMs) continue;
      if (d.loc_available === 0 || d.loc_status === 'offline' || d.loc_status === 'paused') continue;
      const load = loads[d.id] || 0;
      if (load >= 3) continue; // congestion guard
      const dist = haversine(Number(d.lat), Number(d.lng), pickupLat, pickupLng);
      const ageSec = Math.round((nowMs - d.updated_at) / 1000);
      const reasons = [];
      let score = dist;
      if (load > 0) { score += load * 1500; reasons.push('load_' + load); } else reasons.push('no_active_load');
      score += Math.min(ageSec, settings.stale_sec) / settings.stale_sec * 300;
      if (ageSec <= 60) reasons.push('fresh_gps');
      let headingToward = false;
      if (d.heading != null && d.speed != null && Number(d.speed) > 1) {
        const brg = bearing(Number(d.lat), Number(d.lng), pickupLat, pickupLng);
        if (angleDiff(Number(d.heading), brg) <= 60) { score -= 400; headingToward = true; reasons.push('heading_to_pickup'); }
      }
      score += Math.min(areaDemand, 20) * 40;
      cands.push({
        driver_id: d.id, name: d.name, phone: pii ? (d.phone || '') : '', vehicle: d.vehicle || 'bike',
        distance_m: Math.round(dist), load, age_sec: ageSec, heading_to_pickup: headingToward,
        lat: Number(d.lat), lng: Number(d.lng), score: Math.round(score), reasons,
      });
    }
    cands.sort((a, b) => a.score - b.score);
    return ok({
      order_id: oid, store_name: o.store_name || '', pickup: { lat: pickupLat, lng: pickupLng }, area_demand: areaDemand,
      candidates: cands.slice(0, 5), generated_at: nowMs,
      scoring: 'distance_m + load*1500 + gps_age_penalty - heading_bonus + area_demand*40 (lower is better)',
    });
  }
  if (method === 'POST' && path === '/api/admin/live/dispatch/auto-assign') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const oid = str((parsed.body || {}).order_id, 80);
    if (!oid) return ok({ error: 'order_id_required' }, 400);
    // Reuse the same scoring through an internal fetch-less call.
    const fakeReq = new Request('https://internal/api/admin/live/dispatch/suggest', {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: request.headers.get('cookie') || '' },
      body: JSON.stringify({ order_id: oid }),
    });
    const sugRes = await handleLiveOpsApi(fakeReq, env, new URL('https://internal/api/admin/live/dispatch/suggest'), '/api/admin/live/dispatch/suggest', 'POST');
    const sug = await sugRes.json();
    if (sug.error) return ok(sug, 400);
    const top = (sug.candidates || [])[0];
    if (!top) return ok({ error: 'no_available_driver' }, 400);
    const r = await CO.adminAssignDriver(env, admin, oid, top.driver_id);
    if (r.error) return ok(r, r.error === 'not_found' ? 404 : 400);
    return ok({ ok: true, driver: { id: top.driver_id, name: top.name }, suggestion: top });
  }

  /* explicit driver status control (paused / available / offline) */
  if (method === 'POST' && path === '/api/admin/live/drivers/status') {
    const parsed = await readBody(request);
    if (parsed.error) return ok({ error: parsed.error }, 400);
    const p = parsed.body || {};
    const did = str(p.driver_id, 80);
    const status = ['available', 'busy', 'paused', 'offline'].includes(p.status) ? p.status : null;
    if (!did || !status) return ok({ error: 'bad_request' }, 400);
    const d = await env.DB.prepare("SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.id=? AND r.role_code='DRIVER' AND r.status='active'").bind(did).first();
    if (!d) return ok({ error: 'driver_not_found' }, 404);
    const existing = await env.DB.prepare('SELECT status, available FROM driver_locations WHERE user_id = ?').bind(did).first();
    if (!existing) return ok({ error: 'no_location_row' }, 400);
    const locStatus = status === 'paused' ? 'paused' : (status === 'offline' ? 'offline' : 'available');
    const avail = status === 'available' ? 1 : 0;
    await env.DB.prepare('UPDATE driver_locations SET status = ?, available = ? WHERE user_id = ?').bind(locStatus, avail, did).run();
    await ID.identityAudit(env, 'admin', admin.email, 'driver_status_changed', 'driver', did, existing.status || null, locStatus, 'live');
    return ok({ ok: true, status });
  }

  return ok({ error: 'not_found' }, 404);
}

export default { ensureLiveSchema, handleLiveOpsApi };
