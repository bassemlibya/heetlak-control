/* HEETLAK — Smart Shopper AI Price Engine (Gemini).
 * Product normalization, multi-stage price lookup (price memory -> Gemini/external -> estimated),
 * price memory learning, estimated invoice calculation. No new Worker; mounted via smartflow.
 */
'use strict';
import * as ID from './identity.js';
import * as CO from './commerce.js';

const now = () => Date.now();
const uid = (p) => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

function json(data, status, extra) { return new Response(JSON.stringify(data), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra || {}) }); }

export async function ensurePriceEngineSchema(env) {
  const alters = [
    "ALTER TABLE smart_shopper_items ADD COLUMN estimated_unit_price INTEGER",
    "ALTER TABLE smart_shopper_items ADD COLUMN estimated_line_total INTEGER",
    "ALTER TABLE smart_shopper_items ADD COLUMN price_status TEXT NOT NULL DEFAULT 'unavailable'",
    "ALTER TABLE smart_shopper_items ADD COLUMN price_source TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN price_confidence REAL",
    "ALTER TABLE smart_shopper_items ADD COLUMN price_city TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN price_source_date INTEGER",
    "ALTER TABLE smart_shopper_items ADD COLUMN price_checked_at INTEGER",
    "ALTER TABLE smart_shopper_items ADD COLUMN product_key TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN normalized_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN size_value REAL",
    "ALTER TABLE smart_shopper_items ADD COLUMN size_unit TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN resolution_status TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN clarification_question TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN suggested_answers TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN manufacturer TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN variant TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN resolved_size TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_items ADD COLUMN clarification_answer TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE smart_shopper_orders ADD COLUMN estimated_subtotal INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_shopper_orders ADD COLUMN price_status TEXT NOT NULL DEFAULT 'unavailable'",
  ];
  for (const sql of alters) { try { await env.DB.prepare(sql).run(); } catch (e) {} }
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS price_memory (
      id TEXT PRIMARY KEY, product_key TEXT NOT NULL, name_original TEXT NOT NULL DEFAULT '',
      name_normalized TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '',
      size_value REAL, size_unit TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL, source TEXT NOT NULL DEFAULT '',
      source_date INTEGER, verified INTEGER NOT NULL DEFAULT 0, verified_at INTEGER,
      expires_at INTEGER, confidence REAL, store_id TEXT, created_by TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_price_memory_key ON price_memory(product_key, city, expires_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_price_memory_verified ON price_memory(verified, expires_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS price_search_cache (
      id TEXT PRIMARY KEY, cache_key TEXT NOT NULL UNIQUE, response TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_price_cache_key ON price_search_cache(cache_key, expires_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS product_resolutions (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL DEFAULT '', original_name TEXT NOT NULL DEFAULT '',
      normalized_name TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', manufacturer TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL DEFAULT '', variant TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'other',
      status TEXT NOT NULL DEFAULT 'unknown', confidence REAL, clarification_question TEXT NOT NULL DEFAULT '',
      suggested_answers TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_prod_res_name ON product_resolutions(original_name, city)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS product_aliases (
      id TEXT PRIMARY KEY, alias TEXT NOT NULL UNIQUE, normalized_name TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '', manufacturer TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '',
      variant TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'other', confidence REAL, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_prod_alias_alias ON product_aliases(alias)'),
  ]);
  try { await env.DB.prepare("INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('price_engine',?,?)").bind(JSON.stringify({ validity_hours: 24, max_validity_hours: 48, gemini_model: 'gemini-3.5-flash-lite', timeout_ms: 8000, retry: 1, enable_search: false }), now()).run(); } catch (e) {}
}

export async function priceSettings(env) {
  let cur = {};
  try { const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'price_engine'").first(); if (row && row.value) cur = JSON.parse(row.value) || {}; } catch (e) {}
  const out = Object.assign({ validity_hours: 24, max_validity_hours: 48, gemini_model: 'gemini-3.5-flash-lite', timeout_ms: 8000, retry: 1, enable_search: false }, cur);
  if (out.gemini_model === 'gemini-1.5-flash' || out.gemini_model === 'gemini-1.5-pro' || out.gemini_model === 'gemini-2.5-flash' || out.gemini_model === 'gemini-2.5-flash-lite') out.gemini_model = 'gemini-3.5-flash-lite';
  out.validity_hours = intIn(out.validity_hours, 1, 168) || 24;
  out.max_validity_hours = intIn(out.max_validity_hours, 1, 168) || 48;
  if (out.max_validity_hours < out.validity_hours) out.max_validity_hours = out.validity_hours;
  if (env && (env.GEMINI_ENABLE_SEARCH === '1' || env.GEMINI_SEARCH === '1')) out.enable_search = true;
  return out;
}

export async function updatePriceSettings(env, patch) {
  const cur = await priceSettings(env);
  if (patch && typeof patch === 'object') {
    if (patch.validity_hours !== undefined) { const v = intIn(patch.validity_hours, 1, 168); if (v !== null) cur.validity_hours = v; }
    if (patch.max_validity_hours !== undefined) { const v = intIn(patch.max_validity_hours, 1, 168); if (v !== null) cur.max_validity_hours = v; }
    if (patch.gemini_model !== undefined && typeof patch.gemini_model === 'string' && patch.gemini_model.trim()) cur.gemini_model = patch.gemini_model.trim().slice(0, 60);
    if (patch.timeout_ms !== undefined) { const v = intIn(patch.timeout_ms, 1000, 60000); if (v !== null) cur.timeout_ms = v; }
    if (patch.retry !== undefined) { const v = intIn(patch.retry, 0, 3); if (v !== null) cur.retry = v; }
    if (patch.enable_search !== undefined) cur.enable_search = !!patch.enable_search;
  }
  if (cur.max_validity_hours < cur.validity_hours) cur.max_validity_hours = cur.validity_hours;
  await env.DB.prepare("INSERT INTO app_settings (key,value,updated_at) VALUES ('price_engine',?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify(cur), now()).run();
  return cur;
}

/* ---------- cache helpers ---------- */
async function getCache(env, key) {
  try {
    const row = await env.DB.prepare('SELECT response, expires_at FROM price_search_cache WHERE cache_key = ?').bind(key).first();
    if (row && row.expires_at > now() && row.response) {
      try { return JSON.parse(row.response); } catch (e) {}
    }
  } catch (e) {}
  return null;
}
async function setCache(env, key, value, ttlMs) {
  try {
    const id = uid('pc');
    const exp = now() + (ttlMs || 3600000);
    await env.DB.prepare('INSERT OR REPLACE INTO price_search_cache (id, cache_key, response, expires_at, created_at) VALUES (?,?,?,?,?)').bind(id, key, JSON.stringify(value), exp, now()).run();
  } catch (e) {}
}

/* ---------- Gemini call ---------- */
export async function callGemini(env, prompt, settings) {
  const key = env && (env.GEMINI_API_KEY || env.GEMENI_API_KEY);
  if (!key) return { error: 'no_key' };
  const s = settings || await priceSettings(env);
  const model = s.gemini_model || 'gemini-1.5-flash';
  const timeout = s.timeout_ms || 8000;
  const retries = (s.retry != null) ? s.retry : 1;
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(key);
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
  };
  if (s.enable_search || (env && (env.GEMINI_ENABLE_SEARCH === '1' || env.GEMINI_SEARCH === '1'))) {
    body.tools = [{ google_search: {} }];
  }
  let lastErr = 'failed';
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) { lastErr = 'http_' + res.status; continue; }
      const data = await res.json().catch(() => null);
      if (!data) { lastErr = 'bad_response'; continue; }
      const cand = data && data.candidates && data.candidates[0];
      const text = cand && cand.content && cand.content.parts && cand.content.parts[0] && cand.content.parts[0].text;
      if (!text) { lastErr = 'empty'; continue; }
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (e) {
        const m = String(text).match(/\{[\s\S]*\}/);
        if (m) try { parsed = JSON.parse(m[0]); } catch (e2) {}
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { lastErr = 'bad_json'; continue; }
      return { ok: true, data: parsed, raw: data };
    } catch (e) {
      clearTimeout(t);
      lastErr = String(e && e.message ? e.message : e);
    }
  }
  return { error: lastErr };
}

/* ---------- normalization ---------- */
export function buildProductKey(n) {
  const name = String((n && n.normalized_name) || (n && n.original) || (n && n.name) || '').toLowerCase().trim();
  const brand = String((n && n.brand) || '').toLowerCase().trim();
  const manufacturer = String((n && n.manufacturer) || '').toLowerCase().trim();
  const size = (n && n.size_value != null) ? String(n.size_value) : (n && n.size ? String(n.size) : '');
  const unit = String((n && n.size_unit) || (n && n.unit) || '').toLowerCase().trim();
  const variant = String((n && n.variant) || '').toLowerCase().trim();
  return [name, brand, manufacturer, size, unit, variant].filter(Boolean).join('|').slice(0, 300);
}

/* ---------- deterministic product recognition ---------- */
const SYNONYM_GROUPS = {
  rice: ['أرز', 'رز', 'rice'],
  milk: ['حليب', 'لبن', 'milk'],
  coffee: ['قهوة', 'كوفي', 'coffee'],
  sugar: ['سكر', 'sugar'],
  oil: ['زيت', 'oil'],
  tea: ['شاي', 'tea'],
  bread: ['خبز', 'bread'],
  eggs: ['بيض', 'eggs'],
  flour: ['طحين', 'flour', 'طحين'],
  water: ['ماء', 'water'],
  detergent: ['منظف', 'detergent'],
  soap: ['صابون', 'soap'],
};
function normText(s) {
  return String(s || '').toLowerCase().replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' ').trim();
}
function tokenize(s) {
  return normText(s).split(/[^\w\u0600-\u06FF]+/).filter(Boolean);
}
async function loadCatalogProducts(env, opts) {
  if (opts && Array.isArray(opts.catalog)) return opts.catalog;
  if (opts && Array.isArray(opts.products)) return opts.products;
  try {
    const ps = await env.DB.prepare('SELECT * FROM products WHERE available = 1 ORDER BY sort ASC, created_at ASC').all();
    return ps.results || [];
  } catch (e) { return []; }
}
function synonymGroup(name) {
  const n = normText(name);
  for (const k of Object.keys(SYNONYM_GROUPS)) {
    const g = SYNONYM_GROUPS[k];
    if (g.some((w) => normText(w) === n)) return k;
    if (g.some((w) => n.includes(normText(w)))) return k;
  }
  return null;
}
function scoreProduct(input, product) {
  if (!input || !product) return 0;
  const inName = normText((input && (input.name || input.normalized_name)) || '');
  const pName = normText(product.name_ar || product.name_en || product.name || '');
  if (!inName || !pName) return 0;
  let score = 0;
  if (inName === pName) score = 1;
  else if (pName.includes(inName) || inName.includes(pName)) score = 0.85;
  else {
    const t1 = new Set(tokenize(inName));
    const t2 = new Set(tokenize(pName));
    let inter = 0; for (const t of t1) if (t2.has(t)) inter++;
    const union = t1.size + t2.size - inter;
    score = union ? inter / union : 0;
  }
  // aliases
  const aliases = String(product.aliases || product.alias || '').split(/[,;|]/).map((x) => normText(x)).filter(Boolean);
  if (aliases.includes(inName)) score = Math.max(score, 0.95);
  if (aliases.some((a) => a && (a.includes(inName) || inName.includes(a)))) score = Math.max(score, 0.8);
  // brand
  const inBrand = normText(input.brand || '');
  const pBrand = normText(product.brand || '');
  if (inBrand && pBrand && (inBrand === pBrand || pBrand.includes(inBrand) || inBrand.includes(pBrand))) score = Math.min(1, score + 0.15);
  // size
  if (input.size_value != null && product.size_value != null && Number(input.size_value) === Number(product.size_value)) {
    const iu = normText(input.size_unit || input.unit || '');
    const pu = normText(product.size_unit || product.unit || '');
    if (!iu || !pu || iu === pu) score = Math.min(1, score + 0.1);
  }
  // synonym group boost
  const ig = synonymGroup(inName);
  const pg = synonymGroup(pName);
  if (ig && pg && ig === pg) score = Math.min(1, score + 0.1);
  // category
  if (input.category && product.category && String(input.category).toLowerCase() === String(product.category).toLowerCase()) score = Math.min(1, score + 0.05);
  return score;
}
function deterministicResolve(input, catalog) {
  const cat = Array.isArray(catalog) ? catalog : [];
  if (!cat.length) return null;
  const scored = cat.map((p) => ({ p, s: scoreProduct(input, p) })).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  const best = scored[0];
  const second = scored[1];
  const threshold = 0.78;
  if (best.s < threshold) return null;
  if (second && (best.s - second.s) < 0.12) return null;
  const p = best.p;
  const sizeStr = (p.size_value != null) ? (p.size_value + ' ' + (p.size_unit || '')).trim() : (input.size || '');
  const resolved = {
    item_id: (input && (input.id || input.item_id)) || '',
    status: 'resolved',
    product_category: p.category || (input && input.category) || 'other',
    normalized_product_name: p.name_ar || p.name_en || p.name || (input && input.name) || '',
    brand: p.brand || (input && input.brand) || '',
    manufacturer: p.manufacturer || '',
    size: sizeStr,
    variant: p.variant || '',
    confidence: best.s,
    clarification_question: '',
    suggested_answers: [],
    // legacy
    original: (input && input.name) || '',
    normalized_name: p.name_ar || p.name_en || p.name || (input && input.name) || '',
    size_value: (p.size_value != null) ? Number(p.size_value) : (input && input.size_value != null ? Number(input.size_value) : null),
    size_unit: p.size_unit || (input && input.size_unit) || '',
    unit: p.unit || (input && input.unit) || 'piece',
    quantity: (input && input.qty) || (input && input.quantity) || 1,
    category: p.category || (input && input.category) || 'other',
  };
  if (!resolved.size_unit && resolved.size_value != null) resolved.size_unit = resolved.unit;
  return resolved;
}

function coerceResolution(obj, item) {
  const original = str(item && item.name, 200);
  const status = ['resolved', 'needs_clarification', 'unknown'].includes(obj && obj.status) ? obj.status : ((obj && (obj.normalized_product_name || obj.normalized_name)) ? 'resolved' : 'unknown');
  const normalized = str((obj && (obj.normalized_product_name || obj.normalized_name || obj.name)) || original, 200) || original;
  const brand = str(obj && obj.brand, 80);
  const manufacturer = str(obj && obj.manufacturer, 80);
  const categoryRaw = (obj && (obj.product_category || obj.category));
  const category = ['grocery', 'cleaning', 'other'].includes(categoryRaw) ? categoryRaw : ((item && item.category) || 'other');
  const sizeStr = (obj && obj.size != null) ? String(obj.size).trim() : '';
  let sizeValue = null; let sizeUnit = '';
  if (obj && obj.size_value != null && Number.isFinite(Number(obj.size_value))) { sizeValue = Number(obj.size_value); sizeUnit = str(obj.size_unit || '', 20); }
  else if (sizeStr) { const m = sizeStr.match(/([\d.]+)\s*(\w+)/); if (m) { sizeValue = Number(m[1]); sizeUnit = m[2]; } }
  const variant = str(obj && obj.variant, 40);
  const confidence = (obj && obj.confidence != null && Number.isFinite(Number(obj.confidence))) ? Math.max(0, Math.min(1, Number(obj.confidence))) : 0.5;
  const q = str(obj && obj.clarification_question, 300);
  const answers = Array.isArray(obj && obj.suggested_answers) ? obj.suggested_answers.map((x) => String(x).slice(0, 80)) : [];
  const unit = str((obj && obj.unit) || (item && item.unit) || 'piece', 20) || 'piece';
  const quantity = (obj && obj.quantity != null && Number.isFinite(Number(obj.quantity)) && Number(obj.quantity) > 0) ? Number(obj.quantity) : ((item && item.qty) || 1);
  if (!sizeUnit && sizeValue != null) sizeUnit = unit;
  return {
    item_id: (obj && (obj.item_id || obj.id)) || (item && (item.id || item.item_id)) || '',
    status, product_category: category, normalized_product_name: normalized, brand, manufacturer,
    size: sizeStr || (sizeValue != null ? (sizeValue + ' ' + sizeUnit).trim() : ''), variant, confidence,
    clarification_question: q, suggested_answers: answers,
    // legacy
    original, normalized_name: normalized, size_value: sizeValue, size_unit: sizeUnit, unit, quantity, category,
  };
}

function buildResolvePrompt(items, catalog) {
  const compactCatalog = (catalog || []).slice(0, 40).map((p) => ({
    id: p.id, name_ar: p.name_ar, name_en: p.name_en, brand: p.brand, category: p.category,
    size_value: p.size_value, size_unit: p.size_unit,
  }));
  return [
    'You are a product resolution agent for the Libyan grocery and cleaning market.',
    'For each customer item, determine if it is clearly identifiable or ambiguous.',
    'Return ONLY a JSON array (or {"items":[...]}) of objects with these fields:',
    '{ "item_id": string, "status": "resolved"|"needs_clarification"|"unknown", "product_category": "grocery"|"cleaning"|"other", "normalized_product_name": string, "brand": string, "manufacturer": string, "size": string, "variant": string, "confidence": number 0..1, "clarification_question": string, "suggested_answers": string[] }',
    'Rules:',
    '- Do not invent brands, manufacturers or specifications.',
    '- For clearly identifiable items, status=resolved and provide normalized name, category, brand, size.',
    '- For ambiguous items, status=needs_clarification and ask ONE short direct question; provide short selectable suggested_answers (3-5) plus free-text allowed.',
    '- For unrecognizable items, status=unknown.',
    '- Never ask for information already available.',
    '- Only ask about product type, exact name, brand/manufacturer, size or variant when necessary.',
    'Available catalog (may be empty): ' + JSON.stringify(compactCatalog),
    'Items: ' + JSON.stringify(items.map((it) => ({ item_id: (it && (it.id || it.item_id)) || '', name: str(it && it.name, 200), brand: str(it && it.brand, 80), unit: str(it && it.unit, 40), qty: it && it.qty, category: it && it.category }))),
  ].join('\n');
}

async function geminiResolve(env, items, catalog, settings) {
  const s = settings || await priceSettings(env);
  const prompt = buildResolvePrompt(items, catalog);
  const res = await callGemini(env, prompt, s);
  const arr = (res && res.ok) ? (Array.isArray(res.data) ? res.data : (res.data && (res.data.items || res.data.results)) || [res.data]) : null;
  if (!arr) return items.map((it) => coerceResolution({ status: 'unknown' }, it));
  const byId = {};
  for (const o of arr) { const id = (o && (o.item_id || o.id)) || ''; if (id) byId[id] = o; }
  return items.map((it) => {
    const id = (it && (it.id || it.item_id)) || '';
    const obj = (id && byId[id]) || arr.find((o) => !o.item_id && !o.id) || null;
    return coerceResolution(obj || { status: 'unknown' }, it);
  });
}

export async function resolveProduct(env, item, opts) {
  opts = (typeof opts === 'string') ? { city: opts } : (opts || {});
  const city = opts.city || '';
  const catalog = opts.catalog || opts.products || await loadCatalogProducts(env, opts);
  // cache
  const cacheKey = 'resolve:' + JSON.stringify({ name: str(item && item.name, 200), brand: str(item && item.brand, 80), unit: str(item && item.unit, 40), city });
  const cached = await getCache(env, cacheKey);
  if (cached && cached.status) {
    const c = Object.assign({}, cached, { item_id: (item && (item.id || item.item_id)) || cached.item_id || '' });
    return c;
  }
  // fast path
  const det = deterministicResolve(item, catalog);
  if (det) {
    try { await setCache(env, cacheKey, det, 7 * 24 * 3600 * 1000); } catch (e) {}
    try {
      const id = uid('pr');
      await env.DB.prepare('INSERT OR REPLACE INTO product_resolutions (id,item_id,original_name,normalized_name,brand,manufacturer,size,variant,category,status,confidence,clarification_question,suggested_answers,city,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, det.item_id, det.original || str(item && item.name, 200), det.normalized_name, det.brand, det.manufacturer, det.size, det.variant, det.product_category, det.status, det.confidence, det.clarification_question, JSON.stringify(det.suggested_answers || []), city, now()).run();
    } catch (e) {}
    if (det.normalized_name) {
      try {
        await env.DB.prepare('INSERT OR REPLACE INTO product_aliases (id,alias,normalized_name,brand,manufacturer,size,variant,category,confidence,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
          .bind(uid('pa'), normText(item && item.name), det.normalized_name, det.brand, det.manufacturer, det.size, det.variant, det.product_category, det.confidence, now()).run();
      } catch (e) {}
    }
    return det;
  }
  // smart path
  const resArr = await geminiResolve(env, [item], catalog, opts.settings);
  const r = resArr && resArr[0] ? resArr[0] : coerceResolution({ status: 'unknown' }, item);
  try { await setCache(env, cacheKey, r, 7 * 24 * 3600 * 1000); } catch (e) {}
  try {
    const id = uid('pr');
    await env.DB.prepare('INSERT OR REPLACE INTO product_resolutions (id,item_id,original_name,normalized_name,brand,manufacturer,size,variant,category,status,confidence,clarification_question,suggested_answers,city,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, r.item_id, str(item && item.name, 200), r.normalized_name, r.brand, r.manufacturer, r.size, r.variant, r.product_category, r.status, r.confidence, r.clarification_question, JSON.stringify(r.suggested_answers || []), city, now()).run();
  } catch (e) {}
  return r;
}

export async function resolveProducts(env, items, opts) {
  opts = (typeof opts === 'string') ? { city: opts } : (opts || {});
  const list = Array.isArray(items) ? items : [];
  const catalog = opts.catalog || opts.products || await loadCatalogProducts(env, opts);
  const results = new Array(list.length);
  // fast path first
  const ambiguous = [];
  const ambigIdx = [];
  for (let i = 0; i < list.length; i++) {
    const det = deterministicResolve(list[i], catalog);
    if (det) results[i] = det;
    else { ambiguous.push(list[i]); ambigIdx.push(i); }
  }
  if (ambiguous.length) {
    const resArr = await geminiResolve(env, ambiguous, catalog, opts.settings);
    for (let j = 0; j < ambiguous.length; j++) {
      results[ambigIdx[j]] = resArr[j] || coerceResolution({ status: 'unknown' }, ambiguous[j]);
    }
  }
  // cache each
  for (let i = 0; i < list.length; i++) {
    try {
      const cacheKey = 'resolve:' + JSON.stringify({ name: str(list[i] && list[i].name, 200), brand: str(list[i] && list[i].brand, 80), unit: str(list[i] && list[i].unit, 40), city: opts.city || '' });
      await setCache(env, cacheKey, results[i], 7 * 24 * 3600 * 1000);
    } catch (e) {}
  }
  return results;
}

export const resolve = resolveProduct;
export const resolveItem = resolveProduct;
export const resolveItems = resolveProducts;
export const fastResolve = resolveProduct;
export const fastResolveProduct = resolveProduct;
export const resolveProductIdentity = resolveProduct;
export const identifyProduct = resolveProduct;
export const resolveAmbiguous = async (env, items, opts) => {
  opts = (typeof opts === 'string') ? { city: opts } : (opts || {});
  const catalog = opts.catalog || opts.products || await loadCatalogProducts(env, opts);
  return geminiResolve(env, Array.isArray(items) ? items : [items], catalog, opts.settings);
};
export const resolveAmbiguousItems = resolveAmbiguous;
export const resolveAmbiguousBatch = resolveAmbiguous;
export const normalizeProductName = normText;


export async function normalizeProduct(env, item, city) {
  const name = str(item && item.name, 200);
  const unit = str(item && item.unit, 40);
  const qty = (typeof (item && item.qty) === 'number' && Number.isFinite(item.qty) && item.qty > 0) ? item.qty : 1;
  const brand = str(item && item.brand, 80);
  const cacheKey = 'norm:' + JSON.stringify({ name, unit, qty, brand, city: city || '' });
  const cached = await getCache(env, cacheKey);
  if (cached && cached.normalized_name) return cached;

  // Hybrid: fast deterministic + Gemini for ambiguous/unknown (via resolveProduct).
  let resolved = null;
  try { resolved = await resolveProduct(env, item, { city: city || '', threshold: 0.78 }); } catch (e) { resolved = null; }
  let norm;
  if (resolved) {
    norm = {
      original: name,
      normalized_name: resolved.normalized_product_name || name,
      brand: resolved.brand || brand,
      size_value: resolved.size_value != null ? resolved.size_value : (resolved.size ? Number(String(resolved.size).match(/[\d.]+/)?.[0]) : null),
      size_unit: resolved.size_unit || '',
      unit: resolved.unit || unit || 'piece',
      quantity: resolved.quantity || qty,
      category: resolved.product_category || (item && item.category) || 'other',
      confidence: resolved.confidence != null ? resolved.confidence : 0.5,
      manufacturer: resolved.manufacturer || '',
      variant: resolved.variant || '',
      size: resolved.size || '',
      resolution_status: resolved.status || 'resolved',
      clarification_question: resolved.clarification_question || '',
      suggested_answers: resolved.suggested_answers || [],
    };
  } else {
    norm = {
      original: name,
      normalized_name: name.trim(),
      brand: brand.trim(),
      size_value: null,
      size_unit: str(unit, 20),
      unit: unit || 'piece',
      quantity: qty,
      category: (item && item.category) || 'other',
      confidence: 0.3,
      manufacturer: '',
      variant: '',
      size: '',
      resolution_status: 'unknown',
      clarification_question: '',
      suggested_answers: [],
    };
  }
  if (!norm.size_unit && norm.size_value != null) norm.size_unit = norm.unit;
  try { await setCache(env, cacheKey, norm, 24 * 3600 * 1000); } catch (e) {}
  return norm;
}

function median(arr) {
  if (!arr || !arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* ---------- price lookup ---------- */
export async function lookupPrice(env, normalized, city, storeId) {
  const settings = await priceSettings(env);
  const cityNorm = str(city, 30) || '';
  const productKey = buildProductKey(normalized);
  const validityMs = settings.validity_hours * 3600 * 1000;
  const nowTs = now();

  // Stage 1: internal price memory (verified first, then unverified not expired)
  try {
    const mem = await env.DB.prepare('SELECT * FROM price_memory WHERE product_key = ? ORDER BY verified DESC, expires_at DESC, created_at DESC LIMIT 10').bind(productKey).all();
    const rows = (mem.results || []).filter((m) => (m.city === cityNorm || m.city === '' || !m.city) && (!m.expires_at || Number(m.expires_at) > nowTs));
    if (rows.length) {
      const prices = rows.map((m) => Number(m.price)).filter((n) => Number.isFinite(n) && n > 0);
      if (prices.length) {
        const med = median(prices);
        const best = rows.find((m) => Number(m.price) === med) || rows[0];
        return {
          estimated_unit_price: Math.round(med),
          estimated_line_total: null,
          currency: 'LYD',
          source: best.source || 'price_memory',
          source_date: Number(best.source_date || best.verified_at || best.created_at) || nowTs,
          city: best.city || cityNorm,
          confidence: best.confidence != null ? Number(best.confidence) : (best.verified ? 0.9 : 0.6),
          price_status: 'estimated',
          price_memory_id: best.id,
        };
      }
    }
  } catch (e) {}

  // Stage 2: Gemini + external search (only if key available)
  const key = env && (env.GEMINI_API_KEY || env.GEMENI_API_KEY);
  if (key) {
    const prompt = [
      'You are a price research agent for the Libyan market (grocery and cleaning products).',
      'Find a realistic current retail price for the product below in the given city.',
      'Do not invent a price. If you cannot find a reliable price, set found=false.',
      'Return ONLY a JSON object:',
      '{ "found": boolean, "price": number (unit price in LYD minor units, 1 LYD = 1000), "currency": "LYD", "source": string, "source_date": number (epoch ms), "city": string, "confidence": number 0..1, "notes": string }',
      'Product: ' + JSON.stringify({ name: normalized && normalized.normalized_name, brand: normalized && normalized.brand, size_value: normalized && normalized.size_value, size_unit: normalized && normalized.size_unit, unit: normalized && normalized.unit, city: cityNorm }),
    ].join('\n');
    const res = await callGemini(env, prompt, settings);
    if (res && res.ok && res.data) {
      const d = res.data;
      const price = Number(d.price);
      if (d.found === true && Number.isFinite(price) && price > 0) {
        const src = str(d.source, 200) || 'gemini';
        const srcDate = Number.isFinite(Number(d.source_date)) ? Number(d.source_date) : nowTs;
        const confCity = str(d.city, 30) || cityNorm;
        const conf = (d.confidence != null && Number.isFinite(Number(d.confidence))) ? Math.max(0, Math.min(1, Number(d.confidence))) : 0.5;
        // store as unverified price memory (short validity) — never claim verified
        try {
          const id = uid('pm');
          const exp = nowTs + validityMs;
          await env.DB.prepare('INSERT INTO price_memory (id,product_key,name_original,name_normalized,brand,size_value,size_unit,unit,city,price,source,source_date,verified,verified_at,expires_at,confidence,store_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            .bind(id, productKey, normalized && normalized.original || '', normalized && normalized.normalized_name || '', normalized && normalized.brand || '', normalized && normalized.size_value != null ? normalized.size_value : null, normalized && normalized.size_unit || '', normalized && normalized.unit || '', confCity, Math.round(price), src, srcDate, 0, null, exp, conf, storeId || null, 'gemini', nowTs, nowTs).run();
        } catch (e) {}
        return {
          estimated_unit_price: Math.round(price),
          estimated_line_total: null,
          currency: 'LYD',
          source: src,
          source_date: srcDate,
          city: confCity,
          confidence: conf,
          price_status: 'estimated',
        };
      }
    }
  }

  // Stage 3: unavailable
  return {
    estimated_unit_price: null,
    estimated_line_total: null,
    currency: 'LYD',
    source: null,
    source_date: null,
    city: cityNorm,
    confidence: 0,
    price_status: 'unavailable',
  };
}

/* ---------- estimate order prices ---------- */
export async function estimateOrderPrices(env, orderId, cityOverride) {
  const o = await env.DB.prepare('SELECT * FROM smart_shopper_orders WHERE id = ?').bind(orderId).first();
  if (!o) return { error: 'not_found' };
  const items = (await env.DB.prepare('SELECT * FROM smart_shopper_items WHERE order_id = ? ORDER BY sort_order').bind(orderId).all()).results || [];
  const city = cityOverride || o.city || '';
  const storeId = o.store_business_id || o.store_id || null;
  let subtotal = 0;
  let anyEstimated = false;
  let anyUnavailable = false;
  const processed = await Promise.all(items.map(async function (it) {
    const baseName = (it.clarification_answer && String(it.clarification_answer).trim()) ? (it.name + ' ' + it.clarification_answer) : it.name;
    const item = { name: baseName, qty: it.qty, unit: it.unit, brand: it.brand, notes: it.notes, category: o.category, id: it.id };
    let norm;
    let resolution = null;
    try { resolution = await resolveProduct(env, item, { city }); } catch (e) { resolution = null; }
    try { norm = await normalizeProduct(env, item, city); }
    catch (e) { norm = { original: it.name, normalized_name: it.name, brand: it.brand || '', size_value: null, size_unit: '', unit: it.unit || 'piece', quantity: it.qty, category: 'other', confidence: 0 }; }
    if (resolution) { norm.resolution_status = resolution.status || norm.resolution_status; norm.clarification_question = resolution.clarification_question || ''; norm.suggested_answers = resolution.suggested_answers || []; norm.manufacturer = resolution.manufacturer || norm.manufacturer || ''; norm.variant = resolution.variant || norm.variant || ''; norm.size = resolution.size || norm.size || ''; }
    const priceRes = await lookupPrice(env, norm, city, storeId);
    const qty = Number(it.qty) || 1;
    const unitPrice = priceRes.estimated_unit_price;
    const lineTotal = (unitPrice != null) ? Math.round(unitPrice * qty) : null;
    const priceStatus = priceRes.price_status || 'unavailable';
    const itemPriceStatus = (norm.resolution_status === 'needs_clarification') ? 'needs_clarification' : priceStatus;
    try {
      const finalPriceStatus = itemPriceStatus;
      try {
        await env.DB.prepare('UPDATE smart_shopper_items SET estimated_unit_price = ?, estimated_line_total = ?, price_status = ?, price_source = ?, price_confidence = ?, price_city = ?, price_source_date = ?, price_checked_at = ?, product_key = ?, normalized_name = ?, size_value = ?, size_unit = ?, resolution_status = ?, clarification_question = ?, suggested_answers = ?, manufacturer = ?, variant = ?, resolved_size = ?, updated_at = ? WHERE id = ?')
          .bind(unitPrice, lineTotal, finalPriceStatus, priceRes.source || '', priceRes.confidence != null ? priceRes.confidence : null, priceRes.city || city, priceRes.source_date || null, now(), buildProductKey(norm), norm.normalized_name || '', norm.size_value != null ? norm.size_value : null, norm.size_unit || '', norm.resolution_status || '', norm.clarification_question || '', JSON.stringify(norm.suggested_answers || []), norm.manufacturer || '', norm.variant || '', norm.size || '', now(), it.id).run();
      } catch (e) {
        await env.DB.prepare('UPDATE smart_shopper_items SET estimated_unit_price = ?, estimated_line_total = ?, price_status = ?, price_source = ?, price_confidence = ?, price_city = ?, price_source_date = ?, price_checked_at = ?, product_key = ?, normalized_name = ?, size_value = ?, size_unit = ?, updated_at = ? WHERE id = ?')
          .bind(unitPrice, lineTotal, priceStatus, priceRes.source || '', priceRes.confidence != null ? priceRes.confidence : null, priceRes.city || city, priceRes.source_date || null, now(), buildProductKey(norm), norm.normalized_name || '', norm.size_value != null ? norm.size_value : null, norm.size_unit || '', now(), it.id).run();
      }
    } catch (e) {}
    return { item_id: it.id, name: it.name, normalized: norm, price: priceRes, estimated_line_total: lineTotal, priceStatus: itemPriceStatus };
  }));
  const results = processed;
  for (const r of results) {
    if (r.priceStatus === 'estimated' && r.estimated_line_total != null) { anyEstimated = true; subtotal += r.estimated_line_total; }
    else anyUnavailable = true;
  }
  const overallStatus = items.length === 0 ? 'unavailable' : (!anyEstimated ? 'unavailable' : (anyUnavailable ? 'partial' : 'estimated'));
  try {
    await env.DB.prepare('UPDATE smart_shopper_orders SET estimated_subtotal = ?, price_status = ?, updated_at = ? WHERE id = ?').bind(subtotal, overallStatus, now(), orderId).run();
  } catch (e) {}
  return { order_id: orderId, estimated_subtotal: subtotal, price_status: overallStatus, items: results };
}

/* ---------- price memory ---------- */
export async function addPriceMemory(env, entry) {
  const settings = await priceSettings(env);
  const e = entry || {};
  const norm = { normalized_name: e.name_normalized || e.name || '', brand: e.brand || '', size_value: e.size_value != null ? e.size_value : null, size_unit: e.size_unit || '', unit: e.unit || '' };
  const productKey = e.product_key || buildProductKey(Object.assign({ original: e.name_original || e.name || '' }, norm));
  const verified = e.verified ? 1 : 0;
  const validityMs = (verified ? settings.max_validity_hours : settings.validity_hours) * 3600 * 1000;
  const ts = now();
  const exp = e.expires_at || (ts + validityMs);
  const id = uid('pm');
  await env.DB.prepare('INSERT INTO price_memory (id,product_key,name_original,name_normalized,brand,size_value,size_unit,unit,city,price,source,source_date,verified,verified_at,expires_at,confidence,store_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, productKey, str(e.name_original || e.name || '', 200), str(e.name_normalized || e.name || '', 200), str(e.brand || '', 80), e.size_value != null ? Number(e.size_value) : null, str(e.size_unit || '', 20), str(e.unit || '', 20), str(e.city || '', 30), Math.round(Number(e.price) || 0), str(e.source || 'manual', 200), e.source_date != null ? Number(e.source_date) : ts, verified, verified ? ts : null, Number(exp), e.confidence != null ? Number(e.confidence) : (verified ? 0.95 : 0.6), e.store_id || null, str(e.created_by || '', 80), ts, ts).run();
  return { id, product_key: productKey };
}

export async function listPriceMemory(env, filters) {
  const f = filters || {};
  const where = []; const binds = [];
  if (f.product_key) { where.push('product_key = ?'); binds.push(f.product_key); }
  if (f.city) { where.push('city = ?'); binds.push(f.city); }
  if (f.verified !== undefined && f.verified !== null && f.verified !== '') { where.push('verified = ?'); binds.push(f.verified ? 1 : 0); }
  if (f.q) { where.push('(name_original LIKE ? OR name_normalized LIKE ? OR brand LIKE ?)'); const like = '%' + f.q + '%'; binds.push(like, like, like); }
  const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const sql = 'SELECT * FROM price_memory' + w + ' ORDER BY created_at DESC, rowid DESC LIMIT 500';
  const rows = binds.length ? await env.DB.prepare(sql).bind(...binds).all() : await env.DB.prepare(sql).all();
  return rows.results || [];
}

export async function deletePriceMemory(env, id) {
  await env.DB.prepare('DELETE FROM price_memory WHERE id = ?').bind(id).run();
  return { ok: true };
}

export async function verifyPriceMemory(env, id, verifiedBy) {
  const ts = now();
  const row = await env.DB.prepare('SELECT * FROM price_memory WHERE id = ?').bind(id).first();
  if (!row) return { error: 'not_found' };
  const settings = await priceSettings(env);
  const exp = ts + settings.max_validity_hours * 3600 * 1000;
  await env.DB.prepare('UPDATE price_memory SET verified = 1, verified_at = ?, expires_at = ?, updated_at = ? WHERE id = ?').bind(ts, exp, ts, id).run();
  return { ok: true };
}

export async function sweepPriceExpiry(env) {
  // no-op hook; expiry handled by expires_at filter
  return { ok: true };
}