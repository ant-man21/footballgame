// What every menu is made of: a flat page tinted in the school's colour, big leaning titles, one gold button for the
// way forward, tabs, rows, helmets for the teams. Few boxes: things are told apart by size and by room around them.
import { C } from '../config';
import type { Vec } from '../util';
import type { View } from '../view';
import { HD } from '../hd';
import { shade } from '../sprites';
import { type TextOptions, widthOf, write } from '../type';

export type Rect = { x: number; y: number; w: number; h: number };
type Ctx = CanvasRenderingContext2D;
export const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
export const hit = (r: Rect | null | undefined, p: Vec) => !!r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
/** On the screen's own pixels, so edges are sharp. */
const px = (n: number) => Math.round(n * HD) / HD;
export function fill(ctx: Ctx, r: Rect, color: string): void { const x = px(r.x), y = px(r.y); ctx.fillStyle = color; ctx.fillRect(x, y, px(r.x + r.w) - x, px(r.y + r.h) - y); }

// ---------- colours ----------
/** Relative luminance of a #rrggbb colour (0 dark - 1 light). */
export function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function contrast(a: string, b: string): number {
  const x = Math.max(lum(a), lum(b)), y = Math.min(lum(a), lum(b));
  return (x + 0.05) / (y + 0.05);
}
/** Text colour that reads on a background: the palette's white or ink. */
export const inkOn = (bg: string) => (contrast(bg, C.white) >= 3.2 || contrast(bg, C.white) >= contrast(bg, C.ink) ? C.white : C.ink);
/** A school's accent colour on its main colour, or a readable fallback. */
export const accentOn = (colors: [string, string]) => (contrast(colors[1], colors[0]) >= 4 ? colors[1] : inkOn(colors[0]));
export const mix = (a: string, b: string, k: number): string => {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), c = (s: number) => Math.round(((p >> s) & 255) * (1 - k) + ((q >> s) & 255) * k);
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`;
};
/** How much colour there is in it (0 grey .. 1). */
const vivid = (c: string) => { const n = parseInt(c.slice(1), 16), v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; return (Math.max(...v) - Math.min(...v)) / 255; };

/** The page's colours: ink with a touch of the school's own colour in it. accent = a school colour that reads on the page. */
export const T = { page: '', raise: '', line: '', text: C.white, dim: '', faint: '', accent: C.yellow, main: '' };
let themed = 'none';
export function theme(colors?: [string, string]): void {
  const key = colors ? colors.join() : '';
  if (key === themed) return;
  themed = key;
  const main = colors?.[0] ?? '#3d5a9c', tint = vivid(main) > 0.12 ? main : colors && vivid(colors[1]) > 0.12 ? colors[1] : '#3d5a9c';
  Object.assign(T, { page: mix('#12141a', tint, 0.1), raise: mix('#22252e', tint, 0.17), line: mix('#343845', tint, 0.2), dim: mix('#b3b6c0', tint, 0.08), faint: mix('#858a97', tint, 0.1), main });
  T.accent = colors ? [colors[1], colors[0], mix(colors[0], '#ffffff', 0.35), mix(colors[1], '#ffffff', 0.35)].find((c) => vivid(c) > 0.25 && contrast(c, T.page) >= 4.6) ?? C.yellow : C.yellow;
}
theme();

// ---------- the page ----------
/** The colour at the top of the page: main.ts gives it to the phone's status bar too. */
export const bar = { color: '#12141a' };
/** One colour all over the screen, past the page's own edges. */
export function wash(ctx: Ctx, v: View, color: string): void { bar.color = color; fill(ctx, rect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below), color); }
export const screenBg = (ctx: Ctx, v: View): void => wash(ctx, v, T.page);
/** A band across the whole screen, past the page's sides; one from y = 0 also goes on up behind the clock and the notch. */
export function band(ctx: Ctx, v: View, y: number, h: number, color: string): void {
  if (y === 0) { bar.color = color; y -= v.top; h += v.top; }
  fill(ctx, rect(-v.before, y, v.w + v.before + v.after, h), color);
}
export const rule = (ctx: Ctx, x: number, y: number, w: number, color = T.line): void => fill(ctx, rect(x, y, w, 0.5), color);

// ---------- buttons ----------
/** A slab leaning like the titles. */
export function slant(ctx: Ctx, r: Rect, color: string, lean = Math.min(5, r.h * 0.17)): void {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(r.x + lean, r.y); ctx.lineTo(r.x + r.w, r.y); ctx.lineTo(r.x + r.w - lean, r.y + r.h); ctx.lineTo(r.x, r.y + r.h); ctx.fill();
}
/** Where a text of this size goes to be in the middle of a box. */
export const middle = (r: Rect, size = 5) => r.y + (r.h - size) / 2;
/** A text in the middle of a box. */
export function label(ctx: Ctx, r: Rect, text: string, color: string = C.white, o: TextOptions = {}): void {
  write(ctx, text, r.x + r.w / 2, middle(r, o.size ?? 5), { align: 'center', color, max: r.w - 4, ...o });
}
/** The way forward: gold, one to a screen. sub: a small line under its name. */
export function go(ctx: Ctx, r: Rect, text: string, sub = '', color: string = C.yellow): void {
  const size = Math.min(12, r.h * (sub ? 0.34 : 0.4)), ink = inkOn(color);
  slant(ctx, r, color);
  label(ctx, sub ? rect(r.x, r.y, r.w, r.h - 9) : r, text, ink, { face: 'show', size, max: r.w - 14 });
  if (sub) write(ctx, sub, r.x + r.w / 2, r.y + r.h - 10, { align: 'center', color: ink, max: r.w - 16 });
}
/** Any other button: the page's raised colour. Green asked for = the way forward; `solid` = a colour of its own. */
export function button(ctx: Ctx, r: Rect, text: string, color: string = C.white, solid: string = C.ink): void {
  if (solid === C.ink && color === C.green) { go(ctx, r, text); return; }
  if (solid !== C.ink) { slant(ctx, r, solid); label(ctx, r, text, inkOn(solid), { face: 'bold', size: r.h >= 20 ? 6.4 : 5.2 }); return; }
  slant(ctx, r, T.raise);
  label(ctx, r, text, color === C.darkGrey ? T.faint : color === C.orange || color === C.red ? color : C.white, { face: 'bold', size: r.h >= 20 ? 6 : 5.2 });
}
/** One of a row of tabs: the one you're on is lit, with a bar under it. */
export function tab(ctx: Ctx, r: Rect, text: string, on: boolean, live = true): void {
  label(ctx, r, text, on ? C.white : live ? T.dim : T.faint, { face: 'bold', size: 5.2, max: r.w - 2 });
  if (on) fill(ctx, rect(r.x + 2, r.y + r.h - 1.5, r.w - 4, 1.5), T.accent);
}
const arrow = (ctx: Ctx, x: number, y: number, way: number, color: string) => { ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(x - way * 1.3, y - 2.7); ctx.lineTo(x + way * 1.3, y); ctx.lineTo(x - way * 1.3, y + 2.7); ctx.stroke(); };
/** A < value > picker: one strip with an arrow at both ends. */
export function stepper(ctx: Ctx, left: Rect, right: Rect, value: string, color: string = C.white): void {
  const all = rect(left.x, left.y, right.x + right.w - left.x, left.h);
  slant(ctx, all, T.raise, 2);
  arrow(ctx, left.x + 9, left.y + left.h / 2, -1, T.dim);
  arrow(ctx, right.x + right.w - 9, right.y + right.h / 2, 1, T.dim);
  label(ctx, rect(left.x + 14, left.y, all.w - 28, left.h), value, color, { face: 'bold', size: 5.4 });
}
/** < or > on its own (paging). */
export function arrowButton(ctx: Ctx, r: Rect, way: 1 | -1): void { slant(ctx, r, T.raise, 2); arrow(ctx, r.x + r.w / 2, r.y + r.h / 2, way, C.white); }

/** A raised panel; `border` other than the fill = a line around it (something picked). */
export function box(ctx: Ctx, r: Rect, color: string, border = color): void {
  if (border !== color) { fill(ctx, r, border); fill(ctx, rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2), color); } else fill(ctx, r, color);
}

// ---------- teams, stars, meters ----------
const helmets = new Map<string, HTMLCanvasElement>();
/** A team's helmet from the side, in its colours (stands in for a logo). x, y: its top left; size: how high it is (1.14 times as wide). face: 1 = looking right. */
export function helmet(ctx: Ctx, x: number, y: number, size: number, colors: [string, string], face: 1 | -1 = 1): void {
  const px1 = Math.max(8, Math.round(size * HD)), key = `${colors.join()}${px1}${face}`;
  let c = helmets.get(key);
  if (!c) {
    if (helmets.size > 400) helmets.clear();
    c = document.createElement('canvas');
    c.width = Math.ceil(px1 * 1.14); c.height = px1;
    const g = c.getContext('2d')!, k = px1 / 100;
    if (face < 0) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.scale(k, k);
    paintHelmet(g, colors);
    helmets.set(key, c);
  }
  ctx.drawImage(c, px(x), px(y), c.width / HD, c.height / HD);
}
export const HELMET_W = 1.14;
/** In a 114 x 100 box, looking right. */
function paintHelmet(g: Ctx, [main, second]: [string, string]): void {
  const same = contrast(main, second) < 1.25, trim = same ? inkOn(main) : second, cage = contrast(trim, main) > 1.6 ? trim : '#e8e6de', INK = '#0b0c12';
  const shell = () => { g.beginPath(); g.moveTo(10, 62); g.bezierCurveTo(4, 24, 30, 5, 56, 5); g.bezierCurveTo(80, 5, 95, 20, 97, 42); g.lineTo(70, 47); g.bezierCurveTo(63, 49, 63, 56, 65, 62); g.lineTo(69, 80); g.bezierCurveTo(70, 87, 65, 90, 58, 89); g.lineTo(44, 87); g.bezierCurveTo(38, 82, 26, 82, 19, 79); g.bezierCurveTo(13, 76, 11, 70, 10, 62); g.closePath(); };
  g.lineJoin = 'round'; g.lineCap = 'round';
  const bars = (w: number, c: string) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(66, 60); g.lineTo(103, 60); g.quadraticCurveTo(108, 62, 105, 70); g.lineTo(98, 88); g.quadraticCurveTo(95, 93, 88, 92); g.lineTo(66, 84); g.moveTo(68, 73); g.lineTo(103, 75); g.moveTo(88, 60); g.lineTo(84, 90); g.stroke(); };
  bars(13, INK); bars(6, cage);
  shell(); g.strokeStyle = INK; g.lineWidth = 9; g.stroke();
  g.fillStyle = main; g.fill();
  g.save(); shell(); g.clip();
  g.strokeStyle = trim; g.lineWidth = 11; g.beginPath(); g.moveTo(14, 78); g.bezierCurveTo(2, 20, 34, 12, 58, 12); g.bezierCurveTo(78, 12, 92, 22, 99, 40); g.stroke(); // the stripe over the top
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(36, 96, 46, 24, 0.15, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.28)'; g.beginPath(); g.ellipse(50, 30, 20, 6.5, -0.3, 0, 7); g.fill();
  g.restore();
  g.fillStyle = INK; g.beginPath(); g.arc(47, 65, 6.5, 0, 7); g.fill();
}

/** A horizontal meter, 0-100. */
export function meter(ctx: Ctx, r: Rect, value: number, color: string = T.accent): void {
  fill(ctx, r, T.line);
  fill(ctx, rect(r.x, r.y, (r.w * Math.max(0, Math.min(100, value))) / 100, r.h), color);
}
/** n of 5 stars, `size` high. */
export function stars(ctx: Ctx, x: number, y: number, n: number, size = 6, off = T.line): void {
  for (let i = 0; i < 5; i++) {
    const cx = x + size / 2 + i * size * 1.12, cy = y + size * 0.53, R = size * 0.55;
    ctx.fillStyle = i < n ? C.yellow : off;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? R * 0.45 : R; ctx.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
    ctx.fill();
  }
}
export const starsWidth = (size = 6) => size * (1 + 4 * 1.12);
/** W or L in its colour, and the score. */
export const wl = (won: boolean) => (won ? C.green : C.red);
/** The shadow side of a colour. */
export const dark = (c: string, k = 0.45) => shade(c, -k);
export { widthOf };
