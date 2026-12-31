// Small drawing helpers for the menu-style screens: boxes, buttons, team
// badges, meters and star ratings, all in the pixel style of the rest.
import { C } from '../config';
import { drawText, textWidth } from '../font';
import type { Vec } from '../util';
import type { View } from '../view';

export type Rect = { x: number; y: number; w: number; h: number };
export const hit = (r: Rect | null | undefined, p: Vec) => !!r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

/** The line around a panel. */
export const EDGE = '#465796';
const LINE = '#0a0e22', SLATE = '#33427c';
/** A chunky button or tab: an ink outline with its corners off, one flat colour, lit along the top, in shade along the bottom. */
export function slab(ctx: CanvasRenderingContext2D, r: Rect, face: string): void {
  const x = Math.round(r.x), y = Math.round(r.y), { w, h } = r, deep = h >= 20 ? 3 : 2;
  ctx.fillStyle = LINE; ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2);
  ctx.fillStyle = face; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 1, y + 1, w - 2, 1);
  ctx.fillStyle = 'rgba(8,10,34,0.28)'; ctx.fillRect(x + 1, y + h - 1 - deep, w - 2, deep);
}

/** A box: one colour = a slab; the page's own colour inside = a button's; else a panel with a line around it. */
export function box(ctx: CanvasRenderingContext2D, r: Rect, fill: string, border: string): void {
  if (fill === border || fill === C.ink) { slab(ctx, r, fill === C.ink ? (border === C.darkGrey ? '#222c56' : SLATE) : fill); return; }
  const x = Math.round(r.x), y = Math.round(r.y), { w, h } = r;
  ctx.fillStyle = border; ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2);
  ctx.fillStyle = fill; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
}

/** A button. Green is the way forward: it's solid, and so is one with a fill of its own; the others are slate with their label in colour. */
export function button(ctx: CanvasRenderingContext2D, r: Rect, label: string, color: string = C.white, fill: string = C.ink, scale = 1): void {
  const solid = fill !== C.ink ? fill : color === C.green ? C.green : null, big = scale > 1 && textWidth(label, scale) > r.w - 8 ? 1 : scale;
  slab(ctx, r, solid ?? (color === C.darkGrey ? '#222c56' : SLATE));
  drawText(ctx, label, r.x + r.w / 2, r.y + Math.floor((r.h - 5 * big) / 2) - (r.h >= 20 ? 1 : 0), { scale: big, align: 'center', color: solid ? inkOn(solid) : color });
}

/** One of a row of tabs. */
export function tab(ctx: CanvasRenderingContext2D, r: Rect, label: string, on: boolean, live = true): void {
  button(ctx, r, label, on ? C.ink : live ? C.grey : C.darkGrey, on ? C.yellow : C.ink);
}

/** A < value > picker row. */
export function stepper(ctx: CanvasRenderingContext2D, left: Rect, right: Rect, value: string, color: string = C.white): void {
  button(ctx, left, '<', C.yellow);
  button(ctx, right, '>', C.yellow);
  drawText(ctx, value, (left.x + left.w + right.x) / 2, left.y + Math.floor((left.h - 5) / 2), { align: 'center', color });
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
  drawText(ctx, abbr, x + 3 * scale, y + 2 * scale, { color: text, scale });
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
  const top = -v.top, H = v.h + v.top + v.below, n = 9;
  for (let i = 0; i < n; i++) { const k = i / (n - 1), c = (a: number, b: number) => Math.round(a + (b - a) * k); ctx.fillStyle = `rgb(${c(30, 16)},${c(41, 21)},${c(86, 46)})`; ctx.fillRect(0, top + Math.floor((H * i) / n), v.w, Math.ceil(H / n) + 1); }
  ctx.fillStyle = 'rgba(255,255,255,0.022)';
  for (let x = -H * 0.4; x < v.w; x += 52) { ctx.beginPath(); ctx.moveTo(x + H * 0.4, top); ctx.lineTo(x + H * 0.4 + 26, top); ctx.lineTo(x + 26, top + H); ctx.lineTo(x, top + H); ctx.fill(); }
}
/** One colour all over the screen. */
export function wash(ctx: CanvasRenderingContext2D, v: View, color: string): void { ctx.fillStyle = color; ctx.fillRect(0, -v.top, v.w, v.h + v.top + v.below); }

/** Text colour that reads on a background: the palette's white or ink. */
export const inkOn = (bg: string) => (contrast(bg, C.white) >= contrast(bg, C.ink) ? C.white : C.ink);
/** A school's accent colour on its main colour, or a readable fallback. */
export const accentOn = (colors: [string, string]) => (contrast(colors[1], colors[0]) >= 2.5 ? colors[1] : inkOn(colors[0]));
