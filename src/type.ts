// The lettering, drawn at the phone's own sharpness (open licences, src/fonts): Barlow Condensed on the field and in
// the menus, and a newspaper's faces for the paper.
// Sizes are cap heights in logical pixels (a body line's capitals are 5 high, about 11 points on a phone).
// (What is painted in the picture itself, like end zones and jersey numbers, uses the pixel letters in font.ts.)
import body from './fonts/barlow-condensed-latin-600-normal.woff2?url';
import bold from './fonts/barlow-condensed-latin-700-normal.woff2?url';
import show from './fonts/barlow-condensed-latin-800-italic.woff2?url';
import plate from './fonts/manufacturing-consent-latin-400-normal.woff2?url';
import head from './fonts/league-gothic-latin-400-normal.woff2?url';
import text from './fonts/libre-caslon-condensed-latin-500-normal.woff2?url';
import ital from './fonts/libre-caslon-condensed-latin-500-italic.woff2?url';
import serif from './fonts/libre-caslon-condensed-latin-700-normal.woff2?url';
import agate from './fonts/archivo-narrow-latin-500-normal.woff2?url';
import agateb from './fonts/archivo-narrow-latin-700-normal.woff2?url';

/**
 * The game: body = reading; bold = buttons and what matters in a list; show = titles, names and scores (heavy, leaning).
 * The newspaper (ui/paper.ts): plate = the paper's name; head = headlines; text / ital / serif = the stories,
 * their slanted and their bold letters; agate / agateb = the small print: scores, tables, page numbers.
 */
export type Face = 'body' | 'bold' | 'show' | 'plate' | 'head' | 'text' | 'ital' | 'serif' | 'agate' | 'agateb';
/** font: weight and style; cap: how high a capital is for a font size of 1. */
const FACES: Record<Face, { file: string; family: string; weight: string; style?: 'italic'; cap: number }> = {
  body: { file: body, family: 'GameType', weight: '600', cap: 0.7 }, bold: { file: bold, family: 'GameType', weight: '700', cap: 0.7 }, show: { file: show, family: 'GameType', weight: '800', style: 'italic', cap: 0.7 },
  plate: { file: plate, family: 'PaperPlate', weight: '400', cap: 0.64 }, head: { file: head, family: 'PaperHead', weight: '400', cap: 0.74 },
  text: { file: text, family: 'PaperText', weight: '500', cap: 0.77 }, ital: { file: ital, family: 'PaperText', weight: '500', style: 'italic', cap: 0.77 }, serif: { file: serif, family: 'PaperText', weight: '700', cap: 0.77 },
  agate: { file: agate, family: 'PaperAgate', weight: '500', cap: 0.69 }, agateb: { file: agateb, family: 'PaperAgate', weight: '700', cap: 0.69 },
};
const PLAIN: Partial<Record<Face, string>> = { plate: 'serif', text: 'serif', ital: 'serif', serif: 'serif' };
type Ctx = CanvasRenderingContext2D;

const widths = new Map<string, number>();
let gauge: Ctx | null = null;
/** The canvas font of a face at a size (for pictures made of letters). */
export const fontOf = (face: Face, size: number): string => { const f = FACES[face]; return `${f.style ? `${f.style} ` : ''}${f.weight} ${size / f.cap}px ${f.family}, ${PLAIN[face] ?? '"Arial Narrow", sans-serif'}`; };

/** Loads the typefaces; the game starts when they're there (or after a moment without them: then the first screens use plain ones). */
export async function loadType(): Promise<void> {
  const faces = Object.values(FACES).map((f) => new FontFace(f.family, `url(${f.file})`, { weight: f.weight, style: f.style ?? 'normal' }));
  const all = Promise.all(faces.map((f) => f.load().then((g) => { document.fonts.add(g); }).catch(() => undefined))).then(() => widths.clear());
  await Promise.race([all, new Promise((done) => setTimeout(done, 2500))]);
}

export interface TextStyle { size?: number; face?: Face }
export interface TextOptions extends TextStyle {
  color?: string;
  align?: 'left' | 'center' | 'right';
  max?: number; // as wide as it may get: then it's set narrower, and in the end cut short
  outline?: string; // an ink line around the letters (over the field)
}

/** How wide a text is drawn. */
export function widthOf(text: string, { size = 5, face = 'body' }: TextStyle = {}): number {
  const key = face + text;
  let w = widths.get(key);
  if (w === undefined) {
    gauge ??= document.createElement('canvas').getContext('2d')!;
    gauge.font = fontOf(face, 70);
    w = gauge.measureText(text).width / 70;
    if (widths.size > 4000) widths.clear();
    widths.set(key, w);
  }
  return w * size;
}

/** Cut short (with ...) to fit. */
export function clip(text: string, max: number, style: TextStyle = {}): string {
  if (widthOf(text, style) <= max) return text;
  let n = text.length - 1;
  while (n > 1 && widthOf(`${text.slice(0, n).trimEnd()}...`, style) > max) n--;
  return `${text.slice(0, n).trimEnd()}...`;
}

/** Draws a text; y is the top of its capitals. Returns how wide it came out. */
export function write(ctx: Ctx, text: string, x: number, y: number, o: TextOptions = {}): number {
  const size = o.size ?? 5, face = o.face ?? 'body', max = o.max ?? Infinity;
  let s = text, w = widthOf(s, { size, face }), k = 1;
  if (w > max) {
    k = Math.max(0.84, max / w); // a little narrower first
    if (w * k > max + 0.01) { s = clip(text, max / k, { size, face }); w = widthOf(s, { size, face }); }
    w *= k;
  }
  const left = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
  ctx.font = fontOf(face, size);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (k < 1) { ctx.save(); ctx.translate(left, 0); ctx.scale(k, 1); }
  const at = k < 1 ? 0 : left;
  if (o.outline) { ctx.strokeStyle = o.outline; ctx.lineWidth = Math.max(1, size * 0.3); ctx.lineJoin = 'round'; ctx.strokeText(s, at, y + size); }
  ctx.fillStyle = o.color ?? '#f7f2e6';
  ctx.fillText(s, at, y + size);
  if (k < 1) ctx.restore();
  return w;
}

/** A text in lines that fit a width, broken between words. */
export function lines(text: string, max: number, style: TextStyle = {}): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && widthOf(next, style) > max) { out.push(cur); cur = w; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

// ---------- by scale: 1 = a line of text, 2 and up = a title ----------
const styleOf = (scale: number): Required<TextStyle> => (scale >= 2 ? { size: scale * 4.5, face: 'show' } : { size: 5 * scale, face: 'body' });
export const textWidth = (text: string, scale = 1): number => widthOf(text.toUpperCase(), styleOf(scale));
/** Capitals at scale 1, 2, 3; y is the top of the letters. shadow = an ink line around them. */
export function drawText(ctx: Ctx, text: string, x: number, y: number, o: { scale?: number; color?: string; shadow?: string; align?: 'left' | 'center' | 'right'; max?: number } = {}): void {
  const s = styleOf(o.scale ?? 1);
  write(ctx, text.toUpperCase(), x, y + ((o.scale ?? 1) * 14) / 6 - s.size / 2, { ...s, color: o.color, align: o.align, outline: o.shadow, max: o.max });
}

/** Text in lines of at most n letters, broken between words. */
export function wrap(text: string, n: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}
