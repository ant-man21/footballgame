// The look of the broadcast: the graphics that lie over the pictures (the drive highlights, the pregame show, halftime).
import { C } from '../config';
import { drawText, textWidth } from '../font';
import { clamp, lerp } from '../util';
import type { View } from '../view';
import { type Rect, inkOn } from './kit';

export const INK = '#23233a', PLATE = 'rgba(17,24,48,0.94)', NIGHT = '#18244a', BLUE = '#2f3f74';
type Ctx = CanvasRenderingContext2D;

/** 0 at the start, 1 at the end, quick at first. */
export const swoosh = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 3;

/** A dark plate with an ink line around it, and a bar in a team's colour along its left side or its top. */
export function plate(ctx: Ctx, r: Rect, color?: string, top = false): void {
  ctx.fillStyle = INK; ctx.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
  ctx.fillStyle = PLATE; ctx.fillRect(r.x, r.y, r.w, r.h);
  if (color) { ctx.fillStyle = color; if (top) ctx.fillRect(r.x, r.y, r.w, 2); else ctx.fillRect(r.x, r.y, 3, r.h); }
}

/** A team's name on its colour, with its second colour along the bottom. */
export function badge(ctx: Ctx, r: Rect, text: string, colors: [string, string] | string, scale = 1): void {
  const [c0, c1] = typeof colors === 'string' ? [colors, colors] : colors;
  ctx.fillStyle = INK; ctx.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
  ctx.fillStyle = c0; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(r.x, r.y, r.w, Math.round(r.h / 2));
  if (c1 !== c0) { ctx.fillStyle = c1; ctx.fillRect(r.x, r.y + r.h - 2, r.w, 2); }
  const s = scale > 1 && textWidth(text, scale) > r.w - 6 ? 1 : scale;
  drawText(ctx, text, r.x + r.w / 2, r.y + Math.round((r.h - 5 * s) / 2) - (c1 !== c0 ? 1 : 0), { scale: s, align: 'center', color: inkOn(c0) });
}

export function smallButton(ctx: Ctx, r: Rect, text: string): void {
  ctx.fillStyle = INK; ctx.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
  ctx.fillStyle = BLUE; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(r.x, r.y, r.w, 1);
  drawText(ctx, text, r.x + r.w / 2, r.y + Math.floor((r.h - 5) / 2), { align: 'center', color: C.white });
}

/** From one picture to the next: slanted bands in a team's colours. k: 0..1; out = they leave again. */
export function wipe(ctx: Ctx, v: View, color: string, k: number, out: boolean): void {
  const W = v.w + 90, from = out ? k * W : 0, to = out ? W : k * W;
  for (const [lag, c] of [[0, INK], [10, color], [16, NIGHT]] as const) {
    const a = from + (out ? lag : 0) - 45, b = to - (out ? 0 : lag) - 45;
    if (b <= a) continue;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(a + 40, 0); ctx.lineTo(b + 40, 0); ctx.lineTo(b, v.h); ctx.lineTo(a, v.h); ctx.fill();
  }
}

/** A caption at the lower left that slides in: a headline, and a line under it. age: seconds since it came. */
export function lowerThird(ctx: Ctx, v: View, head: string, line: string, bar: string, color: string, age: number): void {
  const w = Math.max(textWidth(head, 2), textWidth(line)) + 18, h = line ? 28 : 19, x = Math.round(lerp(-w - 4, v.left + 4, swoosh(age / 0.22))), y = v.h - Math.min(v.bottom, 8) - 10 - h;
  plate(ctx, { x, y, w, h }, bar);
  drawText(ctx, head, x + 9, y + 4, { scale: 2, color });
  if (line) drawText(ctx, line, x + 9, y + 19, { color: C.white });
}
