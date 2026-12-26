// התאמת שורה מהחשבונית לקטלוג. שכבת עזר בלבד: החשבונית היא מקור האמת.
// כלל בסיס: סתירה במותג, במשקל, בסוג החיה או במזון רפואי = המוצר לא מוצע בכלל. ספק = הצעות לבחירה, לא זיהוי.
const FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
export const normItem = s => String(s ?? '').toLowerCase().replace(/[ךםןףץ]/g, c => FIN[c]).replace(/['"׳״`’”“]/g, '')
  .replace(/([a-z])\s*\/\s*([a-z])(?![a-z])/g, '$1$2').replace(/(\d)\s*-\s*(\d)/g, (m, a, b) => a <= b ? `${a}_${b}` : `${b}_${a}`)
  .replace(/(\d),(\d)/g, '$1.$2').replace(/\.(?!\d)|[^a-z0-9א-ת._]/g, ' ').replace(/([א-ת])(\d)/g, '$1 $2').replace(/(\d)([א-ת])/g, '$1 $2').replace(/\s+/g, ' ').trim();
// מפתח ההתאמה השמורה: אותן מילים בכל סדר. חייב להיות זהה ל-item_key במסד.
export const itemKey = s => normItem(s).split(' ').filter(Boolean).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(' ');
export const itemKind = s => /מתנה/.test(s) ? 'gift' : /^\s*משלוח/.test(s) ? 'delivery' : 'product';

const KG = 'קילוגרמ|קילוגר|קילו|קג|קי|kg', GR = 'גרמ|גר|gr|g', LT = 'ליטר|l', ML = 'מייל|מיל|מל|ml', U = `${KG}|${GR}|${LT}|${ML}`;
const kindOf = u => new RegExp(`^(${KG})$`).test(u) ? 'kg' : new RegExp(`^(${GR})$`).test(u) ? 'g' : new RegExp(`^(${LT})$`).test(u) ? 'l' : 'ml';
const toMeas = (n, u) => { n = +n; const k = kindOf(u); return k === 'kg' ? { t: 'kg', v: n } : k === 'g' ? { t: 'kg', v: n / 1000 } : k === 'l' ? { t: 'l', v: n } : n < 20 ? { t: '?', v: n } : { t: 'l', v: n / 1000 }; };
const F = new RegExp(`(\\d+(?:\\.\\d+)?) (${U})(?= |$)|(\\d+(?:\\.\\d+)?)(kg|gr|g|ml|l)(?= |$)`), R = new RegExp(`(?:^| )(${U}) (\\d+(?:\\.\\d+)?)(?= |$)`);
function takeMeas(n) {  // [משקל/נפח או null, הטקסט בלי המשקל]
  let m = n.match(F); if (m) return [toMeas(m[1] || m[3], m[2] || m[4]), n.replace(m[0], ' ')];
  m = n.match(R); if (m) return [toMeas(m[2], m[1]), n.replace(m[0], ' ')];
  return [null, n];
}
const sameMeas = (a, b) => (a.t === b.t || a.t === '?' || b.t === '?') && Math.abs(a.v - b.v) <= 0.01 * Math.max(a.v, b.v);

const SYN = { 'חתולימ': 'חתול', 'לחתולימ': 'חתול', 'לחתול': 'חתול', 'חתולה': 'חתול', 'ח': 'חתול', 'cat': 'חתול', 'כלבימ': 'כלב', 'לכלבימ': 'כלב', 'לכלב': 'כלב', 'כ': 'כלב', 'dog': 'כלב',
  'חתלתולימ': 'חתלתול', 'לחתלתולימ': 'חתלתול', 'קיטנ': 'חתלתול', 'גורימ': 'גור', 'monge': 'מונג', 'match': 'מאצ', 'bon': 'בונ', 'appetit': 'אפטיט', 'natura': 'נאטורה', 'wild': 'ווילד', 'וויילד': 'ווילד',
  'בונאסיבו': 'בונסיבו', 'קארנילב': 'קרנילאב', 'סניורי': 'סניור' };
const STOP = new Set(['ב', 'ל', 'קופסה', 'בקופסה', 'באריז', 'באריזה', 'אריזה', 'כמות', 'יח', 'יחידה', 'יחידות', 'של', 'על', 'עמ', 'עם']);
const toks = n => n.split(' ').filter(Boolean).map(w => { w = SYN[w] ?? w; return w.length >= 4 && w[0] === 'ו' && w[1] !== 'ו' && !SYN[w] && w !== 'ווילד' ? w.slice(1) : w; }).filter(w => !STOP.has(w));
const CODES = /^(id|cd|kd|zd|wd|jd|ld|rd|td|ud|sd|hd|dd|yd|gd|ad|[a-z]d|w[a-z]|biome)$/;
const MTYPE = [['metabolic', /^מטא?בוליק$/], ['mobility', /^מוביליטי$/], ['renal', /^רנאל$/], ['gastro', /^גא?סטרו$/], ['struvite', /^סטרוו?יי?ט$/], ['hypo', /^היפואלרגני$/], ['obesity', /^אוביסיטי$/], ['derm', /^(דרמטוזיס|דרמ)$/], ['recovery', /^ריקברי$/], ['sensitive', /^סנסיטיב$/]];
const species = T => new Set(T.flatMap(w => w === 'חתול' || w === 'חתלתול' ? ['cat'] : w === 'כלב' ? ['dog'] : []));
const medTypes = T => new Set(T.flatMap(w => CODES.test(w) ? [w] : MTYPE.filter(([, r]) => r.test(w)).map(([k]) => k)));
const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
const skel = w => w.replace(/[אויהע]/g, '');
const sim = (a, b) => { if (a === b) return 1; if (/\d/.test(a + b) || a.length < 3 || b.length < 3) return 0;
  if (skel(a).length >= 3 && skel(a) === skel(b)) return .93; const m = Math.max(a.length, b.length), r = 1 - lev(a, b) / m; return m >= 4 && r >= .66 ? r : 0; };
const GENERIC = new Set(['נטורל', 'בוסטר', 'פרופשונל', 'סולו', 'nw', 'veg', 'belif', 'ארה', 'קומפני']);
const hits = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };

export function buildMatcher(products) {
  const brands = new Map();  // מילה ראשונה של המותג, אחרי נרמול ← שם המותג
  for (const p of products) { const w = toks(normItem(p.brand || ''))[0]; if (w && !GENERIC.has(w)) brands.set(w, w); }
  const brandOf = T => new Set(T.flatMap(w => brands.has(w) ? [w] : w.length >= 5 ? [...brands.keys()].filter(b => b.length >= 5 && (skel(b) === skel(w) || lev(b, w) <= 1)).slice(0, 1) : []));
  const C = [];
  for (const p of products) {
    const [m0, rest] = takeMeas(normItem(p.name)), T0 = toks(rest);
    const br = brandOf(T0), pb = toks(normItem(p.brand || ''))[0]; if (pb && brands.has(pb)) br.add(pb);
    const cat = species(toks(normItem(p.category || ''))), sp = species(T0), med = T0.includes('רפואי') && (/מזון רפואי/.test(p.category || '') || medTypes(T0).size > 0);
    for (const s of p.sizes?.length ? p.sizes : [null]) {
      let m = m0, V = [];
      if (s != null) { const n = normItem(s), num = /^\d+(\.\d+)?$/.test(n);
        if (num && ['kg', 'g', 'l'].includes(p.unit)) m = toMeas(n, p.unit); else { const [ms, r] = takeMeas(n); if (ms) m = ms; V = toks(r); } }
      C.push({ p, size: s, T: [...T0, ...V], m, br, sp, cat, med, mt: med ? medTypes(T0) : new Set() });
    }
  }
  const df = new Map(); for (const c of C) for (const t of new Set(c.T)) df.set(t, (df.get(t) || 0) + 1);
  const W = t => Math.log(1 + C.length / (df.get(t) || .5));
  const parse = raw => { const [m, rest] = takeMeas(normItem(raw)), T = toks(rest), mt = medTypes(T); return { m, T, br: brandOf(T), sp: species(T), med: T.includes('רפואי') || mt.size > 0 && T.includes('הילס'), mt }; };
  // הסיבה שהמוצר נפסל, או null
  const conflict = (q, c) => hits(q.sp, c.sp) || !q.sp.size || !c.sp.size ? q.br.size && c.br.size && !hits(q.br, c.br) ? 'brand'
    : q.med !== c.med ? 'medical' : q.med && q.mt.size && c.mt.size && (q.mt.size !== c.mt.size || [...q.mt].some(x => !c.mt.has(x))) ? 'medical'
    : q.m && c.m && !sameMeas(q.m, c.m) ? 'weight' : null : 'species';
  const score = (q, c) => { let s = 0, a = 0, full = true;
    for (const t of q.T) { const b = Math.max(0, ...c.T.map(x => sim(t, x))); if (b < 1) full = false; s += W(t) * b; a += W(t); }
    for (const t of c.T) { const b = Math.max(0, ...q.T.map(x => sim(t, x))); if (b < 1) full = false; s += W(t) * b; a += W(t); }
    return [a ? s / a : 0, full]; };
  function rank(raw) {
    const q = parse(raw), best = new Map();
    for (const c of C) { if (conflict(q, c)) continue; let [s, full] = score(q, c); if (s < .4) continue;
      const sure = full && !!q.m === !!c.m && q.sp.size === c.sp.size && (!q.br.size) === (!c.br.size) && q.mt.size === c.mt.size && !(q.sp.size && c.cat.size && !hits(q.sp, c.cat));
      if (q.m && !c.m) s *= .85; if (q.sp.size && !c.sp.size && c.cat.size && !hits(q.sp, c.cat)) s *= .6; const o = best.get(c.p.id);
      if (!o || s > o.score) best.set(c.p.id, { product: c.p, size: c.size, score: s, sure }); }
    return [...best.values()].sort((a, b) => b.score - a.score || a.product.id - b.product.id);
  }
  // הזיהוי של שורה אחת. aliases: [{id, key, raw, product_id, size, state}]
  function match(raw, aliases = []) {
    const key = itemKey(raw), kind = itemKind(raw); if (kind !== 'product') return { kind, status: 'matched', how: kind };
    const A = aliases.find(a => a.key === key);
    if (A) return A.state === 'approved' ? { kind, status: 'matched', how: 'alias', alias: A, product_id: A.product_id, size: A.size } : { kind, status: 'missing', how: 'alias', alias: A };
    const K = key.split(' '), near = aliases.filter(a => { if (a.state !== 'approved') return false; const B = a.key.split(' '); if (B.length !== K.length) return false;
      const x = K.filter(t => !B.includes(t)), y = B.filter(t => !K.includes(t)); return x.length === 1 && y.length === 1 && x[0].length >= 5 && !/\d/.test(x[0] + y[0]) && lev(x[0], y[0]) === 1; });
    if (near.length === 1) { const c = C.find(c => c.p.id === near[0].product_id && (c.size ?? null) === (near[0].size ?? null)); if (c && !conflict(parse(raw), c)) return { kind, status: 'matched', how: 'near', alias: near[0], product_id: c.p.id, size: c.size }; }
    const L = rank(raw), sure = L.filter(x => x.sure);
    if (sure.length === 1) return { kind, status: 'matched', how: 'exact', product_id: sure[0].product.id, size: sure[0].size };
    return { kind, status: L.length ? 'suggested' : 'unknown', how: null, options: L.slice(0, 3).map(x => ({ product_id: x.product.id, size: x.size, score: +x.score.toFixed(2) })) };
  }
  const check = (raw, id, size) => { const q = parse(raw), L = C.filter(c => c.p.id === id && (size === undefined || (c.size ?? null) === (size ?? null))); return L.length ? conflict(q, L[0]) : null; };
  return { match, rank, check, parse, C };
}
