// Small drawing helpers for the menu-style screens: boxes, buttons, team
// badges, meters and star ratings, all in the pixel style of the rest.
import { C } from '../config';
import { drawText, textWidth } from '../font';
import type { Vec } from '../util';
import type { View } from '../view';
import { shade } from '../sprites';

export type Rect = { x: number; y: number; w: number; h: number };
export const hit = (r: Rect | null | undefined, p: Vec) => !!r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

/** The line around a panel. */
export const EDGE = '#465796';
const LINE = '#0a0e22', SLATE = '#33427c';
/** On whole pixels: its edges stay sharp. */
const whole = (r: Rect): Rect => { const x = Math.round(r.x), y = Math.round(r.y); return { x, y, w: Math.round(r.x + r.w) - x, h: Math.round(r.y + r.h) - y }; };
/** How high the shaded edge along the bottom of a slab is. */
const lip = (h: number) => (h >= 20 ? 3 : 2);
/** Where a label goes to be in the middle of a slab's face (the part above the shaded edge). */
export const labelY = (r: Rect, scale = 1) => { const { y, h } = whole(r); return y + (h - lip(h)) / 2 - (7 / 3) * scale; };
/** A label in the middle of a slab. */
export function label(ctx: CanvasRenderingContext2D, r: Rect, text: string, color: string = C.white, scale = 1): void {
  const q = whole(r);
  drawText(ctx, text, q.x + q.w / 2, labelY(q, scale), { scale, align: 'center', color });
}
/** A chunky button or tab: an ink outline with its corners off, one flat colour, lit along the top, in shade along the bottom. */
export function slab(ctx: CanvasRenderingContext2D, r: Rect, face: string): void {
  const { x, y, w, h } = whole(r), deep = lip(h);
  ctx.fillStyle = LINE; ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2);
  ctx.fillStyle = face; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 1, y + 1, w - 2, 1);
  ctx.fillStyle = 'rgba(8,10,34,0.28)'; ctx.fillRect(x + 1, y + h - 1 - deep, w - 2, deep);
}

/** A box: one colour = a slab; the page's own colour inside = a button's; else a panel with a line around it. */
export function box(ctx: CanvasRenderingContext2D, r: Rect, fill: string, border: string): void {
  if (fill === border || fill === C.ink) { slab(ctx, r, fill === C.ink ? (border === C.darkGrey ? '#222c56' : SLATE) : fill); return; }
  const { x, y, w, h } = whole(r);
  ctx.fillStyle = border; ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2);
  ctx.fillStyle = fill; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
}

/** A button. Green is the way forward: it's solid, and so is one with a fill of its own; the others are slate with their label in colour. */
export function button(ctx: CanvasRenderingContext2D, r: Rect, text: string, color: string = C.white, fill: string = C.ink, scale = 1): void {
  const solid = fill !== C.ink ? fill : color === C.green ? C.green : null, big = scale > 1 && textWidth(text, scale) > r.w - 8 ? 1 : scale;
  slab(ctx, r, solid ?? (color === C.darkGrey ? '#222c56' : SLATE));
  label(ctx, r, text, solid ? inkOn(solid) : color, big);
}

/** One of a row of tabs. */
export function tab(ctx: CanvasRenderingContext2D, r: Rect, text: string, on: boolean, live = true): void {
  button(ctx, r, text, on ? C.ink : live ? C.grey : C.darkGrey, on ? C.yellow : C.ink);
}

/** A < value > picker row. */
export function stepper(ctx: CanvasRenderingContext2D, left: Rect, right: Rect, value: string, color: string = C.white): void {
  button(ctx, left, '<', C.yellow);
  button(ctx, right, '>', C.yellow);
  label(ctx, { x: left.x + left.w, y: left.y, w: right.x - left.x - left.w, h: left.h }, value, color);
}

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

/** A team's badge: its colours and abbreviation (stands in for a logo). The letters stay readable on any colours. */
export function badge(ctx: CanvasRenderingContext2D, x: number, y: number, abbr: string, colors: [string, string], scale = 1): void {
  const w = textWidth(abbr, scale) + 6 * scale, h = 9 * scale;
  ctx.fillStyle = colors[1];
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
  ctx.fillStyle = colors[0];
  ctx.fillRect(Math.round(x) + scale, Math.round(y) + scale, w - 2 * scale, h - 2 * scale);
  const text = contrast(colors[0], colors[1]) >= 3 ? colors[1] : lum(colors[0]) > 0.35 ? C.ink : '#ffffff';
  drawText(ctx, abbr, Math.round(x) + w / 2, Math.round(y) + h / 2 - (7 / 3) * scale, { color: text, scale, align: 'center' });
}
export const badgeWidth = (abbr: string, scale = 1) => textWidth(abbr, scale) + 6 * scale;

/** A horizontal meter, 0-100. */
export function meter(ctx: CanvasRenderingContext2D, r: Rect, value: number, color: string): void {
  ctx.fillStyle = LINE; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = color;
  ctx.fillRect(r.x + 1, r.y + 1, Math.round(((r.w - 2) * Math.max(0, Math.min(100, value))) / 100), r.h - 2);
}

const STAR = ['00100', '01110', '11111', '01110', '01010'];
/** n of 5 stars. */
export function stars(ctx: CanvasRenderingContext2D, x: number, y: number, n: number): void {
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i < n ? C.yellow : C.darkGrey;
    STAR.forEach((row, ry) => [...row].forEach((c, rx) => { if (c === '1') ctx.fillRect(x + i * 7 + rx, y + ry, 1, 1); }));
  }
}

/** The page behind the menus: night blue, lighter toward the top, with broad slanted stripes like the TV graphics. All of the screen, past the page's own edges. */
export function screenBg(ctx: CanvasRenderingContext2D, v: View): void {
  const top = -v.top, H = v.h + v.top + v.below, n = 9, x0 = -v.before, x1 = v.w + v.after;
  bar.color = '#1e2956';
  for (let i = 0; i < n; i++) { const k = i / (n - 1), c = (a: number, b: number) => Math.round(a + (b - a) * k); ctx.fillStyle = `rgb(${c(30, 16)},${c(41, 21)},${c(86, 46)})`; ctx.fillRect(x0, top + Math.floor((H * i) / n), x1 - x0, Math.ceil(H / n) + 1); }
  ctx.fillStyle = 'rgba(255,255,255,0.022)';
  for (let x = x0 - H * 0.4; x < x1; x += 52) { ctx.beginPath(); ctx.moveTo(x + H * 0.4, top); ctx.lineTo(x + H * 0.4 + 26, top); ctx.lineTo(x + 26, top + H); ctx.lineTo(x, top + H); ctx.fill(); }
}
/** One colour all over the screen. */
export function wash(ctx: CanvasRenderingContext2D, v: View, color: string): void { bar.color = color; ctx.fillStyle = color; ctx.fillRect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below); }
/** A band across the whole screen, past the page's sides; one from y = 0 also goes on up behind the clock and the notch. */
export function band(ctx: CanvasRenderingContext2D, v: View, y: number, h: number, color: string): void {
  if (y === 0) { bar.color = color; y -= v.top; h += v.top; }
  ctx.fillStyle = color; ctx.fillRect(-v.before, y, v.w + v.before + v.after, h);
}
/** The colour at the top of the page: main.ts gives it to the phone's status bar too. */
export const bar = { color: '#141a35' };

/** Text colour that reads on a background: the palette's white or ink. */
export const inkOn = (bg: string) => (contrast(bg, C.white) >= contrast(bg, C.ink) ? C.white : C.ink);
/** A school's accent colour on its main colour, or a readable fallback. */
export const accentOn = (colors: [string, string]) => (contrast(colors[1], colors[0]) >= 4 ? colors[1] : inkOn(colors[0]));
/** The shadow under big letters on a school colour: none when the letters are dark themselves. */
export const under = (ink: string, on: string) => { const s = shade(on, -0.5); return contrast(ink, s) >= 2.5 ? s : undefined; };
