/**
 * Electronic parts as people write them, read into one comparable form, so a parts list can be checked against
 * the inventory: 1N4148 = IN 4148, "102" on a capacitor = 1 nF = 1000 pF, 4K7 = 4.7 kΩ = 4700 Ω, SOIC08 = SOIC8.
 * No database and no internet: every rule can be tested on its own.
 */

export type PartKind = 'capacitor' | 'resistor' | 'diode' | 'zener' | 'led' | 'transistor' | 'ic' | 'connector' | 'relay' | 'inductor' | 'switch' | 'fuse' | 'crystal' | 'varistor' | 'pcb' | 'other';

/** The category an item of each kind is filed under, and its code prefix (CAP-0001) */
export const KIND_CATEGORY: Record<PartKind, { category: string; prefix: string }> = {
  capacitor: { category: 'Capacitor', prefix: 'CAP' },
  resistor: { category: 'Resistor', prefix: 'RES' },
  diode: { category: 'Diode', prefix: 'DIO' },
  zener: { category: 'Zener diode', prefix: 'ZEN' },
  led: { category: 'LED', prefix: 'LED' },
  transistor: { category: 'Transistor', prefix: 'TRN' },
  ic: { category: 'IC', prefix: 'IC' },
  connector: { category: 'Connector', prefix: 'CON' },
  relay: { category: 'Relay', prefix: 'RLY' },
  inductor: { category: 'Inductor', prefix: 'IND' },
  switch: { category: 'Switch', prefix: 'SW' },
  fuse: { category: 'Fuse', prefix: 'FUS' },
  crystal: { category: 'Crystal', prefix: 'XTL' },
  varistor: { category: 'Varistor', prefix: 'MOV' },
  pcb: { category: 'PCB', prefix: 'PCB' },
  other: { category: 'Other parts', prefix: 'ITM' },
};

/** The categories the CRM suggests for electronic parts, in the order people look for them */
export const PART_CATEGORIES = Object.values(KIND_CATEGORY).map((k) => k.category);

const KIND_WORDS: [PartKind, RegExp][] = [
  ['zener', /\bz(ener|eener)?[\s-]*diode\b|\bze+ne+r\b|^z\b/],
  ['led', /\bled\b/],
  ['diode', /\bdiode\b|\brectifier\b|\btvs\b|\bschottky\b/],
  ['capacitor', /\bcap(acitor)?s?\b|\belec(trolytic)?\b|\bceramic\b/],
  ['resistor', /\bres(istor)?s?\b|\bohms?\b/],
  ['transistor', /\btransistor\b|\bmosfet\b|\bfet\b|\bbjt\b/],
  ['ic', /\bic\b|\bregulator\b|\bmicro ?controller\b|\bop ?amp\b|\boptocoupler\b|\btransceiver\b/],
  ['connector', /\bconn(ector)?s?\b|\bheader\b|\bterminal\b|\bpbt\b|\bjumper\b|\bsocket\b/],
  ['relay', /\brelay\b/],
  ['inductor', /\binductor\b|\bbead\b|\bchoke\b|\bcoil\b/],
  ['switch', /\bswitch\b|\bdip sw\b|\btactile\b/],
  ['fuse', /\bfuse\b|\bpolyfuse\b|\bptc\b/],
  ['crystal', /\bcrystal\b|\bxtal\b|\boscillator\b/],
  ['varistor', /\bvaristor\b|\bmov\b/],
  ['pcb', /\bpcb\b|\bboard\b/],
];
/** Reference letters on a board: C12, R4, D3, U2, Q1, L2, J5, RLY1, SW1, MOV1, ISO1, F1, Y1 */
const REF_KIND: [RegExp, PartKind][] = [
  [/^pcb/, 'pcb'], [/^rly/, 'relay'], [/^mov/, 'varistor'], [/^iso/, 'ic'], [/^sw/, 'switch'], [/^led/, 'led'], [/^lk/, 'connector'], [/^tp/, 'other'],
  [/^c\d/, 'capacitor'], [/^r\d/, 'resistor'], [/^d\d/, 'diode'], [/^u\d/, 'ic'], [/^q\d/, 'transistor'], [/^l\d/, 'inductor'], [/^j\d/, 'connector'], [/^f\d/, 'fuse'], [/^y\d/, 'crystal'],
];

const low = (s: unknown) => String(s ?? '').toLowerCase().replace(/µ|μ/g, 'u').replace(/Ω|ω/g, 'ohm').replace(/\s+/g, ' ').trim();

/** Which kind of part a line is: from its words, then its board reference, then the look of its value */
export function kindOf(text: string, reference = '', hint = ''): PartKind {
  const words = low(`${hint} ${text}`);
  for (const [k, re] of KIND_WORDS) if (re.test(words)) return k;
  const ref = low(reference).replace(/\s/g, '');
  for (const [re, k] of REF_KIND) if (re.test(ref)) return k;
  const v = low(text);
  if (/\d\s*(p|n|u)f\b/.test(v)) return 'capacitor';
  if (/^\d+(\.\d+)?\s*(r|e|k|m|ohm)\d*\b/.test(v) && !/\d\s*(v|w|a)\b/.test(v.replace(/\d+\s*w\b/, ''))) return 'resistor';
  if (/^(1n|in)\s?\d{4}/.test(v)) return 'diode';
  if (/\b(bc|bd|tip|mmbt|2n|irf|irl)\s?\d/.test(v)) return 'transistor';
  if (/\b(lm|ne|uln|tl|sn|max|atmega|stm|r5f|l\d{4}|ld|ams)\s?\d/.test(v)) return 'ic';
  return 'other';
}

/** Capacitance in pF: "100nF", "10uF/16V", "0.47uF", "220pF", and the 3-digit code "104" = 10 x 10^4 pF */
export function capacitance(text: string): number | null {
  const v = low(text).replace(/(\d)\s+(p|n|u)\s*f/g, '$1$2f');
  const unit = /(\d+(?:\.\d+)?)\s*(p|n|u)f/.exec(v);
  if (unit) return round(Number(unit[1]) * { p: 1, n: 1e3, u: 1e6 }[unit[2] as 'p' | 'n' | 'u']);
  const code = /^(\d{3})(?=$|\s|\/|[jkm]\b)/.exec(v);
  if (code) return round(Number(code[1].slice(0, 2)) * 10 ** Number(code[1][2]));
  return null;
}

/** Resistance in ohms: "10K", "4K7", "2K26", "120E", "1R5", "460 OHM", "560K 1/2W", "1M" */
export function resistance(text: string): number | null {
  const v = low(text).replace(/ohms?/g, 'ohm');
  const a = /(\d+)\s*([rekm])(\d+)\b/.exec(v); // 4K7, 1R5, 2K26
  if (a) return round(Number(`${a[1]}.${a[3]}`) * mult(a[2]));
  const b = /(\d+(?:\.\d+)?)\s*(k|m|r|e|ohm)\b/.exec(v);
  if (b) return round(Number(b[1]) * mult(b[2]));
  const c = /^(\d+(?:\.\d+)?)$/.exec(v);
  return c ? round(Number(c[1])) : null;
}
const mult = (u: string) => (u === 'k' ? 1e3 : u === 'm' ? 1e6 : 1);
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Voltage of a capacitor, power of a resistor: kept apart so "10uF 16V" and "10uF 63V" are not the same part */
export function rating(text: string): string {
  const v = low(text);
  const volts = /(\d+(?:\.\d+)?)\s*v\b/.exec(v);
  const watts = /(\d+\/\d+|\d+(?:\.\d+)?)\s*w\b/.exec(v);
  return [volts ? `${Number(volts[1])}V` : '', watts ? `${watts[1]}W` : ''].filter(Boolean).join(' ');
}

/** A part number in one spelling: "IN 4148" -> 1N4148, "4007" on a diode -> 1N4007, " 14pin ICBase +NE556N" -> NE556N */
export function partNumber(text: string, kind: PartKind): string | null {
  const v = String(text ?? '').toUpperCase().replace(/[^A-Z0-9+\-/.\s]/g, ' ');
  const words = v.split(/[\s+/]+/).filter(Boolean);
  const looks = (w: string) => /[A-Z]/.test(w) && /\d/.test(w) && w.length >= 3 && !/^[\d.]+(PIN|MM|V|W|A|K|E|R|UF|NF|PF|UH|MH)$/.test(w) && !/^(SOT|SOIC|TQFP|DIP|SOD|SMB|SMA)\d/.test(w) && (kind === 'connector' || !/^(PBT|BH|RM)\d/.test(w));
  const joined = v.replace(/\s+/g, '');
  const dio = /(?:^|[^A-Z0-9])(?:1N|IN)\s?(\d{3,4}[A-Z]?)/.exec(v) || (/^(?:1N|IN)(\d{3,4}[A-Z]?)/.exec(joined));
  if (dio) return `1N${dio[1]}`;
  if ((kind === 'diode' || kind === 'zener') && /^\d{4}[A-Z]?$/.test(joined)) return `1N${joined}`;
  const pick = words.find(looks);
  return pick ? pick.replace(/^IN(\d{4})/, '1N$1') : null;
}

const PACKAGES: [RegExp, string][] = [
  [/\b(0201|0402|0603|0805|1206|1210|1812|2010|2512)\b/, '$1'],
  [/\bsot[\s-]?23\b/, 'SOT23'], [/\bsot[\s-]?223\b/, 'SOT223'], [/\bsot[\s-]?89\b/, 'SOT89'],
  [/\bsoic[\s-]?0?(\d+)\b/, 'SOIC$1'], [/\btqfp[\s-]?(\d+)\b/, 'TQFP$1'], [/\blqfp[\s-]?(\d+)\b/, 'LQFP$1'], [/\bqfn[\s-]?(\d+)\b/, 'QFN$1'],
  [/\bdip[\s-]?0?(\d+)\b/, 'DIP$1'], [/\bsod[\s-]?(\d+)\b/, 'SOD$1'], [/\bsoc[\s-]?80\b/, 'SOD80'], [/\bsmb\b/, 'SMB'], [/\bsma\b/, 'SMA'], [/\bsmc\b/, 'SMC'],
  [/\bto[\s-]?(92|220|252|263|247)\b/, 'TO$1'], [/\bd2[\s-]?pa?c?k\b/, 'D2PAK'], [/\bdpak\b/, 'DPAK'],
];
/** The package in one spelling: "SOIC08" -> SOIC8, "SOT23 - 03PIN" -> SOT23, "D2-PACK" -> D2PAK; "" when none */
export function packageOf(text: string): string {
  const v = low(text);
  for (const [re, out] of PACKAGES) { const m = re.exec(v); if (m) return out === '$1' ? m[1] : out.replace('$1', String(Number(m[1]) || m[1] || '')); }
  return '';
}

export interface PartKey {
  kind: PartKind;
  /** The comparable value: "C:100000" (pF), "R:4700" (ohm), "P:1N4148" (part number), "" when unknown */
  value: string;
  rating: string;
  package: string;
}

/** Everything known about one part, from its words (name, value, package, reference, category) */
export function partKey(o: { name?: string; value?: string; package?: string; reference?: string; category?: string }): PartKey {
  const text = [o.name, o.value].filter(Boolean).join(' ');
  const kind = kindOf(text, o.reference, o.category);
  const valueText = o.value || o.name || '';
  let value = '';
  if (kind === 'capacitor') { const c = capacitance(valueText) ?? capacitance(text); if (c !== null) value = `C:${c}`; }
  else if (kind === 'resistor') { const r = resistance(String(valueText).replace(/\b\d+\/\d+\s*w\b|\b\d+\s*w\b/gi, '').trim()) ?? resistance(text); if (r !== null) value = `R:${r}`; }
  const pack = packageOf(o.package || '') || packageOf(text);
  if (kind === 'led') {
    const colour = ledColour(`${text} ${o.package || ''}`);
    if (colour || pack) value = `L:${colour}`;
  }
  if (!value && (kind === 'connector' || kind === 'switch') && o.package && /[a-z]/i.test(o.package)) value = `P:${String(o.package).toUpperCase().replace(/\s+/g, '')}`;
  if (!value && kind === 'varistor' && rating(text)) value = `V:${rating(text)}`;
  if (!value && kind === 'inductor') {
    const h = /(\d+(?:\.\d+)?)\s*(n|u|m)h\b/.exec(low(valueText));
    if (h) value = `H:${h[1]}${h[2]}H`;
    else if (/\bbe+a?d\b/.test(low(text))) { const r = resistance(String(valueText).split(/\s*-\s*/)[0]); if (r !== null) value = `B:${r}E`; }
  }
  if (!value && kind === 'pcb' && valueText.trim()) value = `P:${String(valueText).trim().toUpperCase().replace(/\s+/g, '_')}`;
  if (!value) { const p = partNumber(valueText, kind) || partNumber(text, kind); if (p) value = `P:${p}`; }
  return { kind, value, rating: kind === 'varistor' ? '' : rating(text), package: pack };
}

const COLOURS: [RegExp, string][] = [[/\b(grn|green)\b/, 'green'], [/\b(red)\b/, 'red'], [/\b(blu|blue)\b/, 'blue'], [/\b(yel|yellow|ylw)\b/, 'yellow'], [/\b(wht|white)\b/, 'white'], [/\b(org|orange|amber)\b/, 'orange']];
const ledColour = (s: string) => { const v = low(s); return (COLOURS.find(([re]) => re.test(v)) || [null, ''])[1]; };

/** Readable value for a new item's name: 100000 pF -> "100nF", 4700 ohm -> "4K7" */
export function niceValue(key: PartKey): string {
  const [t, raw] = key.value.split(':');
  const n = Number(raw);
  if (t === 'C') return n >= 1e6 ? `${trim(n / 1e6)}uF` : n >= 1e3 ? `${trim(n / 1e3)}nF` : `${trim(n)}pF`;
  if (t === 'R') return n >= 1e6 ? eia(n / 1e6, 'M') : n >= 1e3 ? eia(n / 1e3, 'K') : Number.isInteger(n) ? `${n}E` : eia(n, 'R');
  if (t === 'L' || t === 'H' || t === 'V') return raw.replace(/UH$/, 'uH').replace(/NH$/, 'nH').replace(/MH$/, 'mH');
  if (t === 'B') return raw;
  return raw || '';
}
const trim = (n: number) => String(Math.round(n * 1000) / 1000);
/** 2.2 K -> 2K2, 4.7 K -> 4K7, 10 K -> 10K (the way it is printed on boards) */
const eia = (n: number, u: string) => { const [a, b] = trim(n).split('.'); return b ? `${a}${u}${b}` : `${a}${u}`; };

/** A name for a part that is not in the inventory yet: "Capacitor 100nF 50V 0805" */
export function suggestName(key: PartKey, fallback: string): string {
  const label = KIND_CATEGORY[key.kind].category;
  if (key.kind === 'led') return ['LED', key.package, key.value.slice(2)].filter(Boolean).join(' ');
  if (key.value.startsWith('B:')) return ['Ferrite bead', key.value.slice(2), key.package].filter(Boolean).join(' ');
  const value = niceValue(key);
  if (!value) return fallback.trim();
  return [key.kind === 'other' ? '' : label, value, key.rating, key.package].filter(Boolean).join(' ');
}

const tokens = (s: string) => new Set(low(s).replace(/[^a-z0-9.]+/g, ' ').split(' ').filter((w) => w.length > 1));
/** How alike two names are, 0 to 1 (shared words) */
export function likeness(a: string, b: string): number {
  const x = tokens(a), y = tokens(b);
  if (!x.size || !y.size) return 0;
  let same = 0;
  for (const w of x) if (y.has(w)) same++;
  return same / Math.max(x.size, y.size);
}

export interface Candidate { id: string; name: string; skuCode: string; category: string; packageType?: string | null }
export type MatchResult =
  | { status: 'found'; id: string; why: string }
  | { status: 'maybe'; ids: string[]; why: string }
  | { status: 'new' };

/**
 * Finds a list line in the inventory. Found: one clear item. Maybe: a person chooses (same value in another package,
 * several with the same value, or a near name). New: nothing alike.
 */
export function matchPart(line: { name?: string; value?: string; package?: string; reference?: string; category?: string }, items: (Candidate & { key?: PartKey })[]): MatchResult {
  const typed = [line.name, line.value].filter(Boolean).join(' ').trim();
  const plain = low(typed);
  const byCode = items.find((i) => low(i.skuCode) === low(line.value || '') || low(i.skuCode) === plain);
  if (byCode) return { status: 'found', id: byCode.id, why: 'Same item code' };
  const byName = items.filter((i) => low(i.name) === plain || (line.value && low(i.name) === low(line.value)));
  if (byName.length === 1) return { status: 'found', id: byName[0].id, why: 'Same name' };

  const key = partKey(line);
  if (key.value) {
    const sameValue = items.filter((i) => {
      const k = i.key || partKey({ name: i.name, package: i.packageType || '', category: i.category });
      return k.value === key.value && (family(k.kind) === family(key.kind) || key.kind === 'other' || k.kind === 'other');
    });
    const keyOf = (i: Candidate & { key?: PartKey }) => i.key || partKey({ name: i.name, package: i.packageType || '', category: i.category });
    const samePack = sameValue.filter((i) => { const p = keyOf(i).package; return !key.package || !p || p === key.package; });
    const sameRating = samePack.filter((i) => { const r = keyOf(i).rating; return !key.rating || !r || r === key.rating; });
    if (sameRating.length === 1) return { status: 'found', id: sameRating[0].id, why: `Same ${valueWord(key)}${key.package ? ` and package` : ''}` };
    if (sameRating.length > 1) return { status: 'maybe', ids: sameRating.slice(0, 5).map((i) => i.id), why: `${sameRating.length} items have this ${valueWord(key)}: choose one` };
    if (sameValue.length) return { status: 'maybe', ids: sameValue.slice(0, 5).map((i) => i.id), why: `Same ${valueWord(key)}, but another package or rating` };
  }
  if (byName.length > 1) return { status: 'maybe', ids: byName.slice(0, 5).map((i) => i.id), why: 'Several items have this name: choose one' };
  const near = items.map((i) => ({ i, s: likeness(typed, i.name) })).filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s).slice(0, 3);
  if (near.length) return { status: 'maybe', ids: near.map((x) => x.i.id), why: 'A similar name' };
  return { status: 'new' };
}
/** Lists mix these up (a 1N4148 written as "Z DIODE"): the same part number is the same part */
const family = (k: PartKind) => (k === 'zener' || k === 'diode' ? 'diode' : k);
const valueWord = (k: PartKey) => (k.value.startsWith('C:') ? 'capacitance' : k.value.startsWith('R:') ? 'resistance' : 'part number');
