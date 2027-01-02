// The menus are a newspaper: the town's paper in high school, the campus paper in college, the game's own on the title
// screen. This is what it's printed with: the newsprint, black ink and one spot colour (the school's), the paper's name,
// rules, headlines that fit, stories set in columns, halftone photos, tables in small print, and the ads you can touch.
import { HD } from '../hd';
import { type Face, type TextOptions, clip, widthOf, write } from '../type';
import type { View } from '../view';
import { type Rect, bar, contrast, fill, mix, rect } from './kit';

type Ctx = CanvasRenderingContext2D;
/** ink: black as it's printed; soft: small print; pale: what's out; hair: a thin line; spot: the second colour. */
export const P = { paper: '#dcd8cc', ink: '#1f1c1a', soft: '#57524b', pale: '#8f897e', hair: '#aaa498', tint: '#cbc6b9', spot: '#9c1f20' };
let printed = '';
/** The second colour on the press: the school's, as dark as it has to be to read on newsprint. */
export function edition(colors?: [string, string]): void {
  const key = colors?.join() ?? '';
  if (key === printed) return;
  printed = key;
  const vivid = (c: string) => { const n = parseInt(c.slice(1), 16), v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; return (Math.max(...v) - Math.min(...v)) / 255; };
  const pick = colors?.find((c) => vivid(c) > 0.25) ?? '#9c1f20';
  let c = pick;
  for (let k = 0; k < 0.8 && contrast(c, P.paper) < 4.6; k += 0.05) c = mix(pick, '#1f1c1a', k);
  P.spot = c;
}

// ---------- the sheet ----------
let grain: CanvasPattern | null = null;
/** Newsprint over the whole screen: grey, a little uneven, with flecks in it. */
export function newsprint(ctx: Ctx, v: View): void {
  bar.color = P.paper;
  const all = rect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below);
  fill(ctx, all, P.paper);
  if (!grain) {
    const c = document.createElement('canvas'), n = 192;
    c.width = c.height = n;
    const g = c.getContext('2d')!, img = g.createImageData(n, n);
    let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n * n; i++) { const d = r() - 0.5, fleck = r() > 0.9975; img.data.set(fleck ? [70, 60, 50, 46] : d > 0 ? [255, 255, 250, d * 34] : [60, 50, 36, -d * 30], i * 4); }
    g.putImageData(img, 0, 0);
    for (let i = 0; i < 26; i++) { const x = r() * n, y = r() * n, a = r() * 7; g.strokeStyle = `rgba(80,66,48,${0.05 + r() * 0.09})`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); g.stroke(); } // (fibres)
    grain = ctx.createPattern(c, 'repeat');
  }
  if (!grain) return;
  ctx.save();
  ctx.translate(all.x, all.y); ctx.scale(1 / HD, 1 / HD); // (a dot of the grain is a dot of the picture)
  ctx.fillStyle = grain; ctx.fillRect(0, 0, all.w * HD, all.h * HD);
  ctx.restore();
}

// ---------- rules ----------
export const thin = (ctx: Ctx, x: number, y: number, w: number, color = P.ink): void => fill(ctx, rect(x, y, w, 0.4), color);
export const thick = (ctx: Ctx, x: number, y: number, w: number, color = P.ink): void => fill(ctx, rect(x, y, w, 1.3), color);
/** A thick rule with a thin one under it. */
export function double(ctx: Ctx, x: number, y: number, w: number): void { thick(ctx, x, y, w); thin(ctx, x, y + 2.1, w); }
export const upright = (ctx: Ctx, x: number, y: number, h: number, color = P.hair): void => fill(ctx, rect(x, y, 0.4, h), color);
/** Dots from a name to its number. */
export function leaders(ctx: Ctx, x0: number, x1: number, y: number): void {
  ctx.fillStyle = P.pale;
  for (let x = Math.ceil((x0 + 2) / 2.2) * 2.2; x < x1 - 1.5; x += 2.2) ctx.fillRect(x, y, 0.55, 0.55);
}

// ---------- letters ----------
/** Quotes and apostrophes the way print has them. */
export const curl = (t: string): string => (/['"]/.test(t) ? t.replace(/(^|[\s(\u2013*])"/g, '$1\u201c').replace(/"/g, '\u201d').replace(/(^|[\s(])'(?=\D)/g, '$1\u2018').replace(/'/g, '\u2019') : t);
/** Prints a text: black, in the stories' letters unless it says otherwise. */
export const print = (ctx: Ctx, text: string, x: number, y: number, o: TextOptions = {}): number => write(ctx, curl(text), x, y, { ...o, face: o.face ?? 'text', color: o.color ?? P.ink });
/** Spaced-out small capitals over a story or a table. */
export function kicker(ctx: Ctx, text: string, x: number, y: number, o: TextOptions = {}): number { return print(ctx, text.toUpperCase(), x, y, { size: 3.9, face: 'agateb', color: P.spot, ...o }); }

const LEAD: Partial<Record<Face, number>> = { head: 1.3, plate: 1.3, serif: 1.42, text: 1.62, ital: 1.55 };
/** Breaks a text in lines of at most w, evenly: no word left alone on the last one. */
export function broken(text: string, w: number, size: number, face: Face): string[] {
  const words = curl(text).split(' '), set = (max: number) => { const out: string[] = []; let cur = ''; for (const q of words) { const next = cur ? `${cur} ${q}` : q; if (cur && widthOf(next, { size, face }) > max) { out.push(cur); cur = q; } else cur = next; } if (cur) out.push(cur); return out; };
  const n = set(w).length;
  if (n < 2) return set(w);
  let lo = w * 0.45, hi = w;
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (set(mid).length > n) lo = mid; else hi = mid; }
  const out = set(Math.min(w, hi * 1.02));
  return out.length === n ? out : set(w);
}
export interface Headline { lines: string[]; size: number; h: number; face: Face }
const fitted = new Map<string, Headline>();
/** A headline as big as it can be: in at most `rows` lines, no bigger than max. */
export function fitHead(text: string, w: number, max: number, rows = 2, face: Face = 'head', min = 6): Headline {
  const key = [text, w.toFixed(1), max, rows, face].join('|');
  let f = fitted.get(key);
  if (!f) {
    let size = max, ls = broken(text, w, size, face);
    while (size > min && (ls.length > rows || ls.some((l) => widthOf(l, { size, face }) > w))) { size -= 0.5; ls = broken(text, w, size, face); }
    if (ls.length > rows) ls = [...ls.slice(0, rows - 1), clip(ls.slice(rows - 1).join(' '), w, { size, face })];
    f = { lines: ls, size, face, h: size * (1 + (ls.length - 1) * LEAD[face]!) };
    if (fitted.size > 500) fitted.clear();
    fitted.set(key, f);
  }
  return f;
}
/** Draws it with the top of its capitals at y; returns where its last line stands. */
export function headline(ctx: Ctx, f: Headline, x: number, y: number, o: { color?: string; align?: 'left' | 'center'; w?: number } = {}): number {
  f.lines.forEach((t, i) => print(ctx, t, o.align === 'center' ? x + o.w! / 2 : x, y + i * f.size * LEAD[f.face]!, { size: f.size, face: f.face, color: o.color, align: o.align }));
  return y + f.h;
}

// ---------- stories ----------
interface Word { t: string; face: Face; w: number }
interface SetLine { words: Word[]; x: number; gap: number }
const TEXT = 4.5, LINE = 7.3;
const set = new Map<string, SetLine[]>();
/** Sets paragraphs in lines of width w with both edges straight, the breaks where they leave the smallest holes. *Words between stars* are bold. */
export function setStory(paras: string[], w: number, size = TEXT, first = true): SetLine[] {
  const key = `${w.toFixed(1)}|${size}|${first}|${paras.join('\n')}`, got = set.get(key);
  if (got) return got;
  const out: SetLine[] = [], space = widthOf(' ', { size, face: 'text' });
  paras.forEach((p, n) => {
    const list: Word[] = [], x0 = n || !first ? size * 1.1 : 0;
    let boldOn = false;
    for (let t of curl(p).replace(/(?<![A-Za-z])([A-Z]\.) (?=[A-Z])/g, '$1\u00a0').split(' ')) { // (M. Owens stays on one line)
      if (t.startsWith('*')) { boldOn = true; t = t.slice(1); }
      const end = /\*[.,;:]*$/.test(t); if (end) t = t.replace('*', '');
      const face: Face = boldOn ? 'serif' : 'text';
      list.push({ t, face, w: widthOf(t, { size, face }) });
      if (end) boldOn = false;
    }
    // best[i]: the least bad way to set everything from word i on, and where its first line ends
    const N = list.length, best: { bad: number; to: number; gap: number }[] = Array.from({ length: N + 1 }, () => ({ bad: 0, to: 0, gap: space }));
    for (let i = N - 1; i >= 0; i--) {
      const room = w - (i ? 0 : x0);
      let used = -space, q = { bad: Infinity, to: i + 1, gap: space };
      for (let j = i; j < N; j++) {
        used += list[j].w + space;
        const tight = used - (j - i) * space * 0.16; // (the spaces can give a little)
        if (j > i && tight > room) break;
        const last = j === N - 1, gap = last && used <= room ? space : j > i ? space + (room - used) / (j - i) : space, r = gap / space - 1, bad = (last && r <= 0.01 ? (i && used < w * 0.3 ? 0.9 : 0) : j === i ? 20 : r * r * (r < 0 ? 9 : 1)) + best[j + 1].bad;
        if (bad < q.bad) q = { bad, to: j + 1, gap };
      }
      best[i] = q;
    }
    for (let i = 0; i < N; i = best[i].to) out.push({ words: list.slice(i, best[i].to), x: i ? 0 : x0, gap: Math.min(best[i].gap, space * 4) });
  });
  if (set.size > 300) set.clear();
  set.set(key, out);
  return out;
}
export function drawLines(ctx: Ctx, list: SetLine[], x: number, y: number, size = TEXT, lead = (size / TEXT) * LINE): number {
  for (const l of list) { let at = x + l.x; for (const q of l.words) { print(ctx, q.t, at, y, { size, face: q.face }); at += q.w + l.gap; } y += lead; }
  return y;
}
/** How high a story is in n columns. */
export const storyHeight = (paras: string[], w: number, n = 1, size = TEXT): number => Math.ceil(setStory(paras, (w - (n - 1) * 8) / n, size).length / n) * (size / TEXT) * LINE;
/** A story in n columns with a thin line between them, no higher than h; returns where it ends. */
export function story(ctx: Ctx, paras: string[], x: number, y: number, w: number, n = 1, h = Infinity, size = TEXT): number {
  const cw = (w - (n - 1) * 8) / n, lead = (size / TEXT) * LINE, all = setStory(paras, cw, size), per = Math.min(Math.ceil(all.length / n), Math.max(1, Math.floor((h + lead - size) / lead)));
  for (let i = 0; i < n; i++) { drawLines(ctx, all.slice(i * per, (i + 1) * per), x + i * (cw + 8), y, size); if (i) upright(ctx, x + i * (cw + 8) - 4, y, per * lead - 2); }
  return y + per * lead;
}

// ---------- photos ----------
/** How dark the picture has to be before there's ink, over one square of the screen: dots in rows at 45 degrees, n across. */
function screenOf(n: number): Float32Array {
  const t = new Float32Array(n * n), k = (Math.PI * 2) / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) t[y * n + x] = 0.5 + 0.25 * (Math.cos((x + y + 1) * k) + Math.cos((x - y) * k));
  return t;
}
const screens = new Map<number, Float32Array>();
/** Turns a picture into print, in place: its colours washed out on newsprint, its darkness in dots of black ink. wash: how much colour is left (0 = black and white). */
export function halftone(img: ImageData, wash = 0.5, n = Math.max(4, Math.round(HD * 1.45))): ImageData {
  let t = screens.get(n);
  if (!t) screens.set(n, (t = screenOf(n)));
  const d = img.data, W = img.width, H = img.height;
  for (let y = 0, i = 0; y < H; y++) {
    const row = (y % n) * n;
    for (let x = 0; x < W; x++, i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2], l = (r * 0.3 + g * 0.59 + b * 0.11) / 255, q = g > r && g > b ? wash * 0.5 : wash; // (grass is paler than anything else)
      const want = Math.pow(l, 0.8) * 1.08, k = Math.min(0.95, Math.max(0, (t[row + (x % n)] - want) * 3 + 0.45)) * (want > 0.98 ? 0 : 1); // (k: how much black ink)
      const m = Math.max(r, g, b, 1), cr = 220 * (1 - q + (q * r) / m), cg = 216 * (1 - q + (q * g) / m), cb = 204 * (1 - q + (q * b) / m); // the colour under the dots, as light as the paper allows
      d[i] = cr + (31 - cr) * k; d[i + 1] = cg + (28 - cg) * k; d[i + 2] = cb + (26 - cb) * k; d[i + 3] = 255;
    }
  }
  return img;
}
const prints = new Map<string, HTMLCanvasElement>();
/** A photo: `take` paints it once (in logical pixels, 0,0 = its corner), then it's printed every time. */
export function photo(ctx: Ctx, r: Rect, key: string, take: (g: Ctx, w: number, h: number) => void, wash?: number): void {
  const id = `${key}|${r.w.toFixed(1)}x${r.h.toFixed(1)}|${HD}`;
  let c = prints.get(id);
  if (!c) {
    c = document.createElement('canvas');
    c.width = Math.round(r.w * HD); c.height = Math.round(r.h * HD);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.scale(HD, HD);
    take(g, r.w, r.h);
    g.putImageData(halftone(g.getImageData(0, 0, c.width, c.height), wash), 0, 0);
    if (prints.size > 24) prints.clear();
    prints.set(id, c);
  }
  ctx.drawImage(c, r.x, r.y, r.w, r.h);
  frameIt(ctx, r);
}
export function frameIt(ctx: Ctx, r: Rect): void { ctx.strokeStyle = P.ink; ctx.lineWidth = 0.5; ctx.strokeRect(r.x, r.y, r.w, r.h); }
/** What's under a photo. */
export const caption = (ctx: Ctx, text: string, x: number, y: number, w: number): void => { print(ctx, text, x, y, { size: 3.8, face: 'agate', color: P.soft, max: w }); };

// ---------- what you can touch ----------
/** The ad at the foot of the page: the way forward. A black block with a thin white line in it, `sub` in small print over its name. plain: the same in outline, for the second choice. */
export function ad(ctx: Ctx, r: Rect, text: string, sub = '', plain = false): void {
  const ink = plain ? P.ink : P.paper;
  if (!plain) fill(ctx, r, P.ink); else { ctx.strokeStyle = P.ink; ctx.lineWidth = 0.8; ctx.strokeRect(r.x + 0.4, r.y + 0.4, r.w - 0.8, r.h - 0.8); }
  ctx.strokeStyle = ink; ctx.lineWidth = plain ? 0.35 : 0.5; ctx.strokeRect(r.x + 1.7, r.y + 1.7, r.w - 3.4, r.h - 3.4);
  const size = Math.min(13, r.h * (sub ? 0.38 : 0.44)), all = sub ? size + 6.4 : size, y = r.y + (r.h - all) / 2, mid = r.x + r.w / 2;
  if (sub) print(ctx, sub, mid, y, { size: 3.8, face: 'agate', color: ink, align: 'center', max: r.w - 12 });
  print(ctx, text, mid, sub ? y + 6.4 : y, { size, face: 'head', color: ink, align: 'center', max: r.w - 12 });
}
/** A smaller one: a line around it. picked: printed the other way round. */
export function notice(ctx: Ctx, r: Rect, text: string, o: { color?: string; picked?: boolean; size?: number } = {}): void {
  if (o.picked) fill(ctx, r, P.ink);
  ctx.strokeStyle = o.color ?? P.ink; ctx.lineWidth = 0.6; ctx.strokeRect(r.x + 0.3, r.y + 0.3, r.w - 0.6, r.h - 0.6);
  const size = o.size ?? 4.6;
  print(ctx, text, r.x + r.w / 2, r.y + (r.h - size) / 2, { size, face: 'agateb', color: o.picked ? P.paper : o.color ?? P.ink, align: 'center', max: r.w - 5 });
}
/** A line to another page: "Schedule ..... C2". */
export function jump(ctx: Ctx, text: string, page: string, x: number, y: number, w: number, o: TextOptions = {}): void {
  const size = o.size ?? 4.8, a = print(ctx, text, x, y, { size, face: 'serif', ...o, max: w - 14 }), b = print(ctx, page, x + w, y, { size: size * 0.92, face: 'agateb', align: 'right', color: o.color });
  leaders(ctx, x + a + 1, x + w - b - 1, y + size - 0.6);
}
/** n of 5 stars, in ink. */
export function starRow(ctx: Ctx, x: number, y: number, n: number, size = 5): number {
  for (let i = 0; i < 5; i++) {
    const cx = x + size / 2 + i * size * 1.15, cy = y + size * 0.53, R = size * 0.55;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? R * 0.42 : R; ctx.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
    ctx.closePath();
    if (i < n) { ctx.fillStyle = P.ink; ctx.fill(); } else { ctx.strokeStyle = P.pale; ctx.lineWidth = 0.4; ctx.stroke(); }
  }
  return size * (1 + 4 * 1.15);
}

/** A fresh front page comes flying in, turning, like in the old films: t = seconds since it left the press. */
export function spinIn(ctx: Ctx, v: View, t: number, draw: () => void): void {
  const k = Math.min(1, t / 0.9), e = 1 - (1 - k) ** 3;
  if (k >= 1) { draw(); return; }
  const mx = v.w / 2, my = v.h / 2, z = 0.06 + 0.94 * e;
  fill(ctx, rect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below), '#1b1917');
  ctx.save();
  ctx.translate(mx, my); ctx.rotate(-(1 - e) * 9); ctx.scale(z, z); ctx.translate(-mx, -my);
  draw();
  ctx.restore();
}
