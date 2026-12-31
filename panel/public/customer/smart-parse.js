/* ===== HEETLAK — Smart list parser (Arabic / English shopping lists) =====
 * Turns a pasted chat message into clean invoice rows: name, qty, unit, notes.
 * Works fully offline on the device.
 */
(function () {
  'use strict';

  var EM_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0E}\u{FE0F}\u{200D}]/gu;
  var DIG = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

  function normDigits(s) {
    return String(s || '').replace(/[٠-٩۰-۹]/g, function (c) { return DIG[c] || c; }).replace(/٫/g, '.');
  }
  function normAr(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ئ/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ة/g, 'ه')
      .replace(/[^\u0621-\u064Aa-zA-Z0-9]+/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ').trim();
  }
  function stripEmoji(s) { return String(s || '').replace(EM_RE, ' '); }
  function cleanText(s) {
    return stripEmoji(normDigits(s))
      .replace(/[\u200c\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/[*_~`#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function cleanName(s) {
    return cleanText(s)
      .replace(/^[\s\-–—:.,;()\[\]{}"'«»!?]+|[\s\-–—:.,;()\[\]{}"'«»!?]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function isSeparator(s) { return /^[\s\-_=*~—–•·.…]+$/.test(String(s || '')); }
  function roundQty(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function wordCount(s) { return String(s || '').trim().split(/\s+/).filter(Boolean).length; }

  /* ---- units: internal keys match the app UNITS_SS list ---- */
  var UNIT_DEFS = [
    ['bag', ['كيس', 'كيسين', 'أكياس', 'اكياس', 'كياس', 'شوال', 'شوالين', 'شكاير', 'bag', 'bags', 'sack', 'sacks']],
    ['pack', ['علبة', 'علبتين', 'علب', 'عبوة', 'عبوتين', 'عبوات', 'can', 'cans', 'tin', 'tins', 'jar', 'jars', 'pack', 'packs', 'packet', 'packets', 'pouch', 'pouches']],
    ['box', ['صندوق', 'صندوقين', 'صناديق', 'box', 'boxes']],
    ['carton', ['كرتون', 'كرتونين', 'كراتين', 'كرتونة', 'carton', 'cartons', 'case', 'cases']],
    ['bottle', ['قارورة', 'قارورتين', 'قوارير', 'زجاجة', 'زجاجتين', 'زجاجات', 'قنينة', 'قنينات', 'بطل', 'بطلين', 'بطول', 'bottle', 'bottles']],
    ['tray', ['طبق', 'طبقين', 'أطباق', 'اطباق', 'صينية', 'صينيتين', 'صحن', 'صحنين', 'tray', 'trays']],
    ['piece', ['قطعة', 'قطعتين', 'قطع', 'حبة', 'حبتين', 'حبات', 'فردة', 'فردتين', 'piece', 'pieces', 'pc', 'pcs', 'unit', 'units', 'item', 'items', 'loaf', 'loaves']],
    ['kg', ['كيلو', 'كيلوين', 'كيلوغرام', 'كيلوجرام', 'كيلوغرامين', 'كجم', 'كج', 'kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms']],
    ['gram', ['غرام', 'غرامين', 'جرام', 'جرامين', 'غرامات', 'جرامات', 'جم', 'g', 'gram', 'grams', 'gm', 'gms', 'gr']],
    ['liter', ['لتر', 'لترين', 'ليتر', 'ليترين', 'لترات', 'ليترات', 'l', 'liter', 'liters', 'litre', 'litres']]
  ];
  var DUAL_WORDS = ['كيسين', 'شوالين', 'علبتين', 'عبوتين', 'صندوقين', 'كرتونين', 'قارورتين', 'زجاجتين', 'بطلين', 'طبقين', 'صينيتين', 'صحنين', 'قطعتين', 'حبتين', 'فردتين', 'كيلوين', 'كيلوغرامين', 'غرامين', 'جرامين', 'لترين', 'ليترين'];
  var UNITS = {};
  UNIT_DEFS.forEach(function (d) {
    d[1].forEach(function (w) {
      var k = normAr(w);
      UNITS[k] = { u: d[0], q: DUAL_WORDS.map(normAr).indexOf(k) >= 0 ? 2 : 0 };
    });
  });

  /* ---- number words ---- */
  var NUM_WORDS = {};
  [['واحد', 1], ['واحدة', 1], ['وحدة', 1], ['اثنان', 2], ['اثنين', 2], ['اثنتان', 2], ['اثنتين', 2], ['جوز', 2], ['زوج', 2],
   ['ثلاثة', 3], ['ثلاث', 3], ['تلاتة', 3], ['تلات', 3], ['أربعة', 4], ['أربع', 4], ['خمسة', 5], ['خمس', 5], ['ستة', 6], ['ست', 6],
   ['سبعة', 7], ['سبع', 7], ['ثمانية', 8], ['ثماني', 8], ['تمانية', 8], ['تماني', 8], ['تسعة', 9], ['تسع', 9], ['عشرة', 10], ['عشر', 10],
   ['نص', 0.5], ['نصف', 0.5], ['ربع', 0.25]].forEach(function (p) { NUM_WORDS[normAr(p[0])] = p[1]; });

  var FILLER = {};
  ['عدد', 'كمية', 'مقدار', 'حوالي', 'تقريبا', 'about', 'qty', 'quantity', 'x'].forEach(function (w) { FILLER[normAr(w)] = 1; });

  /* ---- default unit by product name (used only when the list gives no unit) ---- */
  var DEFAULT_UNIT = {
    'مناديل': 'pack', 'محارم': 'pack', 'مناديل ورقية': 'pack', 'صابون': 'piece', 'صابون سائل': 'bottle', 'سائل غسيل': 'bottle',
    'منظف': 'bottle', 'كلور': 'bottle', 'ديتول': 'bottle', 'معجون': 'piece', 'فرشاة': 'piece', 'بيض': 'tray', 'خبز': 'bag',
    'حليب': 'pack', 'ماء': 'bottle', 'زيت': 'bottle', 'سكر': 'bag', 'أرز': 'bag', 'شاي': 'pack', 'قهوة': 'pack', 'ملح': 'bag',
    'دقيق': 'bag', 'طحين': 'bag', 'مكرونة': 'bag', 'معكرونة': 'bag', 'شعرية': 'bag', 'صلصة': 'pack', 'تونة': 'pack',
    'زبادي': 'pack', 'لبن': 'pack', 'جبن': 'piece', 'مربى': 'pack', 'عسل': 'piece', 'تمر': 'kg', 'لحم': 'kg', 'دجاج': 'kg',
    'سمك': 'kg', 'فاكهة': 'kg', 'خضار': 'kg', 'طماطم': 'kg', 'بطاطس': 'kg', 'بصل': 'kg', 'ثوم': 'kg', 'خيار': 'kg',
    'تفاح': 'kg', 'موز': 'kg', 'برتقال': 'kg', 'ليمون': 'kg', 'عنب': 'kg', 'فراولة': 'kg', 'مانجا': 'kg', 'بطيخ': 'kg',
    'شمام': 'kg', 'جوافة': 'kg', 'رمان': 'kg', 'كيوي': 'kg', 'أناناس': 'kg', 'أفوكادو': 'kg', 'جزر': 'kg', 'فلفل': 'kg',
    'باذنجان': 'kg', 'كوسة': 'kg', 'ملفوف': 'kg', 'خس': 'piece', 'بقدونس': 'piece', 'كزبرة': 'piece', 'نعناع': 'piece',
    'جرجير': 'piece', 'حلويات': 'piece', 'بسكويت': 'pack', 'شوكولاتة': 'piece', 'كيك': 'piece', 'عصير': 'bottle',
    'مشروب': 'bottle', 'بيبسي': 'bottle', 'كولا': 'bottle', 'مياه': 'pack', 'فوط': 'pack', 'حفاضات': 'pack', 'بهارات': 'piece'
  };
  var DEFAULTS = {};
  Object.keys(DEFAULT_UNIT).forEach(function (k) { DEFAULTS[normAr(k)] = DEFAULT_UNIT[k]; });
  var DEF_KEYS = Object.keys(DEFAULTS).sort(function (a, b) { return b.length - a.length; });
  function defaultUnit(name) {
    var n = normAr(name);
    for (var i = 0; i < DEF_KEYS.length; i++) {
      if (n.indexOf(DEF_KEYS[i]) >= 0) return DEFAULTS[DEF_KEYS[i]];
    }
    return 'piece';
  }

  /* ---- noise: greetings, headers and chat lines that are not products ---- */
  var NOISE_AR = ['قائمة', 'مشتريات', 'زوجتي', 'زوجتك', 'زوجك', 'حبيبي', 'حبيبتي', 'بحبك', 'أحبك', 'حبك', 'الغالية', 'الغالي', 'ناقصنا', 'ياريت', 'وأنت راجع', 'وانت راجع', 'من البيت', 'شكرا', 'مع الشكر', 'تحياتي', 'لو سمحت', 'من فضلك', 'عزيزتي', 'عزيزي', 'غاليتي', 'رسالة'];
  var NOISE_EN = ['shopping list', 'my love', 'love you', 'dear', 'honey', 'thanks', 'thank you', 'please', 'notes', 'note'];
  var NOISE_AR_N = NOISE_AR.map(normAr);
  function isNoise(s) {
    var n = normAr(s);
    if (!n) return true;
    for (var i = 0; i < NOISE_AR_N.length; i++) if (n.indexOf(NOISE_AR_N[i]) >= 0) return true;
    for (var j = 0; j < NOISE_EN.length; j++) {
      var re = new RegExp('(^| )' + NOISE_EN[j].replace(/ /g, ' ') + '( |$)');
      if (re.test(n)) return true;
    }
    return false;
  }

  /* ---- token scan: find quantity, unit, product words and note hints ---- */
  function parseTokens(text) {
    var s = cleanText(text)
      .replace(/([0-9])(?=[\u0600-\u06FF])/g, '$1 ')
      .replace(/([0-9])(?=[xX×])/g, '$1 ')
      .replace(/([xX×])(?=\d)/g, '$1 ');
    var toks = s.split(/\s+/).filter(Boolean);
    var qty = 0, hasQty = false, unit = '', hasUnit = false, dual = 0;
    var rest = [], hints = [];
    for (var i = 0; i < toks.length; i++) {
      var raw = toks[i].replace(/^[\s\-–—:.,;()\[\]{}"'«»!?]+|[\s\-–—:.,;()\[\]{}"'«»!?]+$/g, '');
      if (!raw) continue;
      var low = raw.toLowerCase();
      if (low === 'x' || low === '×' || low === '*' || low === '✕') continue;
      var nk = normAr(raw);
      var num = null;
      if (/^\d+(?:\.\d+)?$/.test(low)) num = parseFloat(low);
      else if (NUM_WORDS[nk] != null) num = NUM_WORDS[nk];
      if (num != null) {
        if (hasQty) { rest.push(raw); continue; }
        qty = num; hasQty = true;
        if (i + 1 < toks.length && /^\d/.test(low)) {
          var nx = normAr(toks[i + 1]).replace(/^و/, '');
          if (nx === 'نص' || nx === 'نصف') { qty += 0.5; i++; }
        }
        continue;
      }
      var uk = nk.replace(/^ال/, '');
      if (!/\s/.test(nk) && UNITS[uk]) {
        if (!hasUnit) { unit = UNITS[uk].u; hasUnit = true; dual = UNITS[uk].q || 0; }
        else rest.push(raw);
        continue;
      }
      if (uk === 'ونص' || uk === 'والنص') {
        if (hasQty || hasUnit) { qty = (hasQty ? qty : 1) + 0.5; hasQty = true; continue; }
      }
      if (uk === 'شوية' || uk === 'شوي' || uk === 'شويه' || uk === 'قليل' || uk === 'قليلة' || uk === 'قليله' || uk === 'بعض' || uk === 'قليلا') {
        hints.push(raw); continue;
      }
      if (FILLER[uk]) continue;
      rest.push(raw);
    }
    if (!hasQty) qty = dual || 1;
    return { qty: qty, unit: unit, hasQty: hasQty, hasUnit: hasUnit, rest: rest, hints: hints, name: rest.join(' ') };
  }

  function parseItem(line) {
    var clean = cleanText(line);
    if (!clean) return null;
    var head = clean, tail = '';
    var m = clean.match(/\s+[-–—]\s*|\s*[-–—]\s+|:\s+|\s+\|/);
    if (m && m.index > 0) {
      head = clean.slice(0, m.index).trim();
      tail = clean.slice(m.index + m[0].length).trim();
    }
    var a = parseTokens(head);
    var b = tail ? parseTokens(tail) : null;
    var useTailQty = !!(b && (b.hasQty || b.hasUnit));
    var qty = useTailQty ? b.qty : a.qty;
    var unit = useTailQty ? b.unit : a.unit;
    var hasUnit = useTailQty ? b.hasUnit : a.hasUnit;
    var nameParts = a.rest.slice();
    var noteParts = [];
    if (b) {
      if (useTailQty) nameParts = nameParts.concat(b.rest);
      else noteParts.push(tail);
    }
    var name = cleanName(nameParts.join(' '));
    if (!name && b) name = cleanName(b.rest.join(' '));
    if (!name) return null;
    var hints = (a.hints || []).slice();
    if (b && useTailQty) hints = hints.concat(b.hints || []);
    if (!hasUnit) unit = defaultUnit(name);
    if (!isFinite(qty) || qty <= 0) qty = 1;
    var notes = cleanText(noteParts.concat(hints).join(' · '));
    return { name: name, qty: roundQty(qty), unit: unit, notes: notes };
  }

  /* Split a single line on commas only when it clearly holds several items. */
  function splitSegments(line) {
    if (!/[،,;؛]/.test(line)) return [line];
    var parts = line.split(/[،,;؛]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length < 2) return [line];
    var hits = 0;
    parts.forEach(function (p) { var q = parseTokens(p); if (q.hasQty || q.hasUnit) hits++; });
    return hits >= 2 ? parts : [line];
  }

  function mergeItems(list) {
    var out = [], idx = {};
    list.forEach(function (it) {
      var key = normAr(it.name).replace(/^ال/, '') + '|' + it.unit;
      if (idx[key] != null) {
        var ex = out[idx[key]];
        ex.qty = roundQty((Number(ex.qty) || 1) + (Number(it.qty) || 1));
        if (it.notes) ex.notes = ex.notes ? (ex.notes + ' · ' + it.notes) : it.notes;
      } else {
        idx[key] = out.length;
        out.push(it);
      }
    });
    return out;
  }

  function parseList(text) {
    var rawLines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var items = [], notesIn = [], mode = 'items';
    for (var li = 0; li < rawLines.length; li++) {
      var rawLine = rawLines[li].trim();
      if (!rawLine || isSeparator(rawLine)) continue;
      var clean = cleanText(rawLine);
      if (!clean) continue;
      var hdr = clean.replace(/[:：]\s*$/, '').trim();
      var hk = normAr(hdr);
      if (/^(?:ملاحظات|ملاحظه|notes?|تعليمات|تعليمات اضافيه|اضافات)$/.test(hk)) { mode = 'notes'; continue; }

      var marked = false;
      var mm = clean.match(/^(?:[-*•·▪◦‣✓✔►▶]+\s*|\(?\d+\s*[.)\-:]\s+|\[?\d+\]\s+)/);
      if (mm) { marked = true; clean = clean.slice(mm[0].length).trim(); }
      if (!clean) continue;
      if (isNoise(clean)) continue;
      if (mode === 'notes') { notesIn.push(clean); continue; }
      if (/[:：]$/.test(clean)) continue;

      var segs = splitSegments(clean);
      for (var si = 0; si < segs.length; si++) {
        var it = parseItem(segs[si]);
        if (!it) continue;
        if (!marked && segs.length === 1) {
          var tk = parseTokens(segs[si]);
          if (!tk.hasQty && !tk.hasUnit && wordCount(it.name) > 5) continue;
        }
        items.push(it);
      }
    }

    var created = items.slice();
    var general = [];
    function findItem(name) {
      var key = normAr(name).replace(/^ال/, '');
      if (!key) return null;
      for (var i = 0; i < created.length; i++) {
        var ik = normAr(created[i].name).replace(/^ال/, '');
        if (ik === key || ik.indexOf(key) >= 0 || key.indexOf(ik) >= 0) return created[i];
      }
      return null;
    }
    function addNoteTo(it, note) {
      if (!it || !note) return;
      it.notes = it.notes ? (it.notes + ' · ' + note) : note;
    }
    function addNoteItem(name, note) {
      var nm = cleanName(name);
      if (!nm) return;
      var ex = findItem(nm);
      if (ex) { addNoteTo(ex, note); return; }
      created.push({ name: nm, qty: 1, unit: defaultUnit(nm), notes: note });
    }

    notesIn.forEach(function (n) {
      var nn = normAr(n);
      // "لا تنسى المناديل و الصابون"
      var rem = n.match(/^(?:لا\s*تنس[ىي]?|متنساش|تذكر[ي]?|تذكري)\s+(.+)$/);
      if (rem) {
        var tail = rem[1].replace(/[.!؟?]+$/g, '').trim();
        var parts = tail.split(/\s+و\s+|\s+و(?=ال)/).map(cleanName).filter(Boolean);
        if (parts.length) { parts.forEach(function (p) { addNoteItem(p, n); }); return; }
      }
      // "إذا لقيت مانجا جيب"
      var cf = n.match(/^(?:إذا|اذا|لو|إن|ان)\s+(?:لقيت|لقيتي|لقيتم|وجدت|وجدتي|توفر|توفرت|فيه|فيها)\s+(.+)$/);
      if (cf) {
        var toks = cf[1].split(/\s+/);
        var stop = {};
        ['جيب', 'جيبي', 'هات', 'هاتي', 'خذ', 'خذي', 'اشتر', 'اشتري', 'احضر', 'أحضر', 'يبقى', 'بس', 'عادي', 'من', 'في', 'على'].forEach(function (w) { stop[normAr(w)] = 1; });
        var nameToks = [];
        for (var ti = 0; ti < toks.length && nameToks.length < 3; ti++) {
          var tk2 = toks[ti].replace(/^[^\u0621-\u064Aa-zA-Z0-9]+|[^\u0621-\u064Aa-zA-Z0-9]+$/g, '');
          if (!tk2) continue;
          if (stop[normAr(tk2)]) break;
          nameToks.push(tk2);
        }
        if (nameToks.length) { addNoteItem(nameToks.join(' '), n); return; }
      }
      // note talks about an item already in the list
      var matched = null;
      for (var k = 0; k < created.length; k++) {
        var key = normAr(created[k].name).replace(/^ال/, '');
        if (key.length >= 2 && nn.indexOf(key) >= 0) { matched = created[k]; break; }
      }
      if (matched) { addNoteTo(matched, n); return; }
      general.push(n);
    });

    return { items: mergeItems(created), note: general.join(' · ') };
  }

  if (typeof window !== 'undefined') window.HeetlakSmartParse = parseList;
  if (typeof module !== 'undefined' && module.exports) module.exports = parseList;
})();
