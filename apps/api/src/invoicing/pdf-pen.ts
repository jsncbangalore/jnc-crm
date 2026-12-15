/**
 * Draws text and lines in the same units as the screen design (CSS pixels), so a document can be copied from the
 * screen measure by measure. `k` turns a pixel into a PDF point.
 */
import * as fs from 'fs';
import * as path from 'path';

export type Weight = 400 | 500 | 600 | 700 | 800;
export interface Run {
  t: string;
  w?: Weight;
  color?: string;
}
export interface TextStyle {
  size?: number;
  w?: Weight;
  /** line height as a number of times the size (CSS unitless), or in pixels with `px` */
  lh?: number;
  px?: number;
  align?: 'left' | 'center' | 'right';
  color?: string;
}
interface Piece {
  t: string;
  font: string;
  color: string;
  width: number;
}

const NAMES: Record<Weight, string> = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' };
/** Letters of these scripts are not in the document font */
const SCRIPTS: [RegExp, string][] = [
  [/[\u0900-\u097F]/, 'NotoSansDevanagari'],
  [/[\u0C80-\u0CFF]/, 'NotoSansKannada'],
];

export const fontDir = (): string | null =>
  [path.resolve(__dirname, '../../assets/fonts'), path.resolve(process.cwd(), 'apps/api/assets/fonts'), path.resolve(process.cwd(), 'assets/fonts'), path.resolve(__dirname, '../../../assets/fonts')].find((d) =>
    fs.existsSync(path.join(d, 'PlusJakartaSans-Regular.ttf')),
  ) || null;

export class Pen {
  private readonly dir = fontDir();
  private readonly covered = new Map<string, boolean>();

  constructor(
    readonly doc: any,
    private readonly k: number,
    private readonly ox: number,
    public oy: number,
  ) {}

  private use(font: string) {
    if (!this.dir) return this.doc.font(/Bold/.test(font) ? 'Helvetica-Bold' : 'Helvetica');
    return this.doc.font(path.join(this.dir, `${font}.ttf`));
  }
  private fontFor(word: string, w: Weight): string {
    const main = `PlusJakartaSans-${NAMES[w]}`;
    if (!this.dir) return main;
    for (const ch of word) {
      if (ch === ' ') continue;
      let ok = this.covered.get(ch);
      if (ok === undefined) {
        this.use('PlusJakartaSans-Regular');
        this.covered.set(ch, (ok = Boolean(this.doc._font?.font?.hasGlyphForCodePoint?.(ch.codePointAt(0)) ?? true)));
      }
      if (ok) continue;
      const family = SCRIPTS.find(([re]) => re.test(word))?.[1] || 'NotoSans';
      return `${family}-${w >= 600 ? 'Bold' : 'Regular'}`;
    }
    return main;
  }
  private readonly opt = { lineBreak: false, features: { liga: false } }; // joined "fi" cannot be copied or searched
  /** Widths at size 1: the same words are measured again and again */
  private readonly widths = new Map<string, number>();
  private widthOf(t: string, font: string, size: number): number {
    const key = `${font}|${t}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      this.use(font).fontSize(100);
      this.widths.set(key, (w = this.doc.widthOfString(t, this.opt) / 100));
    }
    return w! * size;
  }

  /** Breaks text into lines. A single word that is wider than the column is cut. */
  wrap(text: string | Run[], width: number, st: TextStyle = {}): Piece[][] {
    const size = st.size || 11;
    const runs = typeof text === 'string' ? [{ t: text }] : text;
    const lines: Piece[][] = [[]];
    let used = 0;
    const put = (t: string, font: string, color: string, w: number) => {
      const line = lines[lines.length - 1];
      const last = line[line.length - 1];
      if (last && last.font === font && last.color === color) {
        last.t += t;
        last.width += w;
      } else line.push({ t, font, color, width: w });
      used += w;
    };
    const next = () => {
      lines.push([]);
      used = 0;
    };
    for (const r of runs) {
      const color = r.color || st.color || '#000000';
      String(r.t ?? '').split('\n').forEach((part, n) => {
        if (n) next();
        for (let word of part.split(/(\s+)/).filter(Boolean)) {
          const space = /^\s+$/.test(word);
          if (space) word = ' ';
          const font = this.fontFor(word, r.w || st.w || 400);
          // No column holds 200 letters: such a word is cut without measuring all of it
          const wide = (t: string) => (t.length > 200 ? Infinity : this.widthOf(t, font, size));
          let w = wide(word);
          if (space) {
            if (used) put(word, font, color, w);
            continue;
          }
          if (used && used + w > width + 0.01) next();
          while (w > width + 0.01 && word.length > 1) {
            // The longest start of the word that fits, found by halving
            let cut = 1;
            for (let low = 1, high = Math.min(word.length - 1, 200); low <= high; ) {
              const half = (low + high) >> 1;
              if (this.widthOf(word.slice(0, half), font, size) <= width) {
                cut = half;
                low = half + 1;
              } else high = half - 1;
            }
            put(word.slice(0, cut), font, color, this.widthOf(word.slice(0, cut), font, size));
            next();
            word = word.slice(cut);
            w = wide(word);
          }
          put(word, font, color, w);
        }
      });
    }
    return lines;
  }
  private lineHeight(st: TextStyle) {
    return st.px ?? (st.size || 11) * (st.lh ?? 1.25);
  }
  height(text: string | Run[], width: number, st: TextStyle = {}): number {
    return this.wrap(text, width, st).length * this.lineHeight(st);
  }
  /** Writes the text and gives back how high it is */
  text(text: string | Run[], x: number, y: number, width: number, st: TextStyle = {}): number {
    const size = st.size || 11;
    const lh = this.lineHeight(st);
    const lines = this.wrap(text, width, st);
    lines.forEach((line, n) => {
      const last = line[line.length - 1];
      if (last && / $/.test(last.t)) {
        last.t = last.t.replace(/ +$/, '');
        last.width = this.widthOf(last.t, last.font, size);
      }
      const total = line.reduce((s, p) => s + p.width, 0);
      let at = x + (st.align === 'right' ? width - total : st.align === 'center' ? (width - total) / 2 : 0);
      for (const p of line) {
        if (!p.t) continue;
        this.use(p.font);
        const f = this.doc._font;
        const box = ((f.ascender - f.descender) / 1000) * size;
        this.doc
          .fontSize(size * this.k)
          .fillColor(p.color)
          .text(p.t, this.ox + at * this.k, this.oy + (y + n * lh + (lh - box) / 2) * this.k, this.opt);
        at += p.width;
      }
    });
    return lines.length * lh;
  }
  line(x1: number, y1: number, x2: number, y2: number, width = 1) {
    const s = (v: number, o: number) => o + v * this.k;
    this.doc.lineWidth(width * this.k * 0.8).strokeColor('#000000').moveTo(s(x1, this.ox), s(y1, this.oy)).lineTo(s(x2, this.ox), s(y2, this.oy)).stroke();
  }
  fill(x: number, y: number, w: number, h: number, color: string) {
    this.doc.rect(this.ox + x * this.k, this.oy + y * this.k, w * this.k, h * this.k).fill(color);
  }
  box(x: number, y: number, w: number, h: number, width = 1, radius = 0, fill?: string) {
    const a: [number, number, number, number] = [this.ox + x * this.k, this.oy + y * this.k, w * this.k, h * this.k];
    const shape = radius ? this.doc.roundedRect(...a, radius * this.k) : this.doc.rect(...a);
    this.doc.lineWidth(width * this.k * 0.8);
    if (fill) shape.fillAndStroke(fill, '#000000');
    else shape.strokeColor('#000000').stroke();
  }
  /** Fits a picture into a box. Broken pictures are left out, never the whole document. */
  image(src: Buffer | string | null | undefined, x: number, y: number, w: number, h: number, align: 'left' | 'center' | 'right' = 'left', opacity = 1) {
    if (!src) return;
    try {
      this.doc.save();
      if (opacity < 1) this.doc.opacity(opacity);
      this.doc.image(src, this.ox + x * this.k, this.oy + y * this.k, { fit: [w * this.k, h * this.k], align, valign: 'center' });
    } catch {
      /* not a picture the PDF can hold */
    } finally {
      this.doc.restore();
    }
  }
}
