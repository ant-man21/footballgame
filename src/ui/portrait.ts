// Players on the menu pages: the same figures as on the field, up close, standing where a page wants them.
import { type Hold, type Look, POSES, type PoseName, drawBody, lookOf } from '../body';
import { HD } from '../hd';
import { Px } from '../px';
import type { TeamColor } from '../sprites';

export interface Figure { look: Look; pose: PoseName; yaw: number; gaze?: number; ball?: Hold }
const made = new Map<string, { c: HTMLCanvasElement; ox: number; oy: number; dot: number }>();

/** A quarterback in his kit, facing us a little to one side. */
export const passer = (name: string, kit: TeamColor, num: number, pose: PoseName = 'hold', yaw = 2.7): Figure => ({ look: lookOf(name, 'qb', kit, num), pose, yaw, ball: 'hold' });

/** Draws him with his feet at (x, y), `tall` logical pixels from there to the top of his helmet. */
export function figure(ctx: CanvasRenderingContext2D, f: Figure, x: number, y: number, tall: number): void {
  const key = JSON.stringify([f.look, f.pose, f.yaw, f.gaze, f.ball, Math.round(tall * HD)]);
  let m = made.get(key);
  if (!m) {
    const want = tall * HD, dot = Math.max(1, Math.round(want / 420)), k = want / dot / 78; // (he's about 78 dots high at life size; no more than ~420 dots here)
    const g = Object.assign(new Px(Math.ceil(100 * k), Math.ceil(112 * k)), { ox: Math.round(50 * k), oy: Math.round(96 * k) });
    drawBody(g, f.look, POSES[f.pose], k, f.yaw, f.gaze ?? f.yaw, f.ball ?? null);
    const c = document.createElement('canvas');
    c.width = g.w; c.height = g.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(g.d.buffer as ArrayBuffer), g.w, g.h), 0, 0);
    if (made.size > 40) made.clear();
    made.set(key, (m = { c, ox: g.ox, oy: g.oy, dot }));
  }
  const s = m.dot / HD;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(m.c, Math.round((x - m.ox * s) * HD) / HD, Math.round((y - m.oy * s) * HD) / HD, m.c.width * s, m.c.height * s);
  ctx.restore();
}
