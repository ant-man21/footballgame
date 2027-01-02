// The look of the broadcast: the graphics that lie over the pictures (the drive highlights, the pregame show, halftime).
import { widthOf, write } from '../type';
import { clamp, lerp } from '../util';
import type { View } from '../view';
import { type Rect, slant } from './kit';
import { say } from './words';

export const INK = '#0b0c12', PLATE = 'rgba(18,20,26,0.95)', NIGHT = '#1b1e27', BLUE = '#2b2f3a';
type Ctx = CanvasRenderingContext2D;

/** 0 at the start, 1 at the end, quick at first. */
export const swoosh = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 3;

/** A dark plate with a bar in a team's colour along its left side or its top. */
export function plate(ctx: Ctx, r: Rect, color?: string, top = false): void {
  ctx.fillStyle = PLATE; ctx.fillRect(r.x, r.y, r.w, r.h);
  if (color) { ctx.fillStyle = color; if (top) ctx.fillRect(r.x, r.y, r.w, 1.5); else ctx.fillRect(r.x, r.y, 2.5, r.h); }
}

export function smallButton(ctx: Ctx, r: Rect, text: string): void {
  slant(ctx, r, 'rgba(18,20,26,0.88)', 2);
  write(ctx, text, r.x + r.w / 2, r.y + r.h / 2 - 2.5, { face: 'bold', align: 'center', max: r.w - 4 });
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
  const H = { size: 9.5, face: 'show' as const }, small = line === line.toUpperCase() ? say(line).replace(' - ', ', ') : line, w = Math.max(widthOf(head, H), widthOf(small, { size: 5.4 })) + 20, h = line ? 27 : 18, x = Math.round(lerp(-w - 4, v.left + 4, swoosh(age / 0.22))), y = v.h - Math.min(v.bottom, 8) - 10 - h;
  plate(ctx, { x, y, w, h }, bar);
  write(ctx, head, x + 10, y + 5, { ...H, color });
  if (line) write(ctx, small, x + 10, y + 17.5, { size: 5.4 });
}
