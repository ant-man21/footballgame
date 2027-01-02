// Chalkboard diagrams for defensive calls, drawn from the call data against a
// generic spread formation: deep zones in blue, underneath zones in yellow, man
// defenders tied to their receiver, rushers with arrows at the QB.
import { C } from './config';
import { type Call, DEF_BASE, type DefId, ZONES } from './defense/calls';
import { FORMATIONS, OL_DEPTH, OL_SPOTS } from './playbook/formations';
import { board, chalk, spot } from './playart';
import { clamp } from './util';

export function drawCallArt(ctx: CanvasRenderingContext2D, call: Call, x: number, y: number, w: number, h: number): void {
  const sx = w / 52, sy = (h - 4) / 29;
  const losY = y + h - 6.5 * sy;
  const maxD = (losY - y - 3) / sy;
  const px = (xYd: number) => x + w / 2 + clamp(xYd, -25, 25) * sx;
  const py = (d: number) => losY - clamp(d, -7, maxD) * sy;

  board(ctx, x, y, w, h, losY);

  // the offense (grey): spread formation
  const skill = FORMATIONS.spread.skill;
  ctx.fillStyle = 'rgba(247,242,230,0.3)';
  for (const ox of OL_SPOTS) spot(ctx, px(ox), py(OL_DEPTH), 1.2);
  for (const sp of skill) spot(ctx, px(sp.x), py(sp.d), 1.2);
  spot(ctx, px(0), py(-5), 1.2);

  // zones first (so the dots draw on top)
  for (const [id, zk] of Object.entries(call.zones)) {
    const z = ZONES[zk!];
    const zx0 = px(z.x - z.wx * 0.7), zx1 = px(z.x + z.wx * 0.7);
    const zy = py(z.d);
    const zh = Math.max(3, (z.deep ? 3.2 : 2.4) * sy);
    ctx.fillStyle = z.deep ? 'rgba(41,173,255,0.35)' : 'rgba(255,236,39,0.3)';
    ctx.beginPath(); ctx.ellipse((zx0 + zx1) / 2, zy, (zx1 - zx0) / 2, zh, 0, 0, Math.PI * 2); ctx.fill();
    const b = DEF_BASE[id as DefId];
    ctx.fillStyle = z.deep ? C.blue : C.yellow;
    chalk(ctx, px(b.x), py(b.d), px(z.x), zy, 0.9);
  }
  // man: tie each man defender to a receiver (outside first, then slots, then the back)
  const order = ['X', 'Z', 'Y', 'H', 'RB'];
  call.man.forEach((id, i) => {
    const b = DEF_BASE[id];
    const r = skill.find((sp) => sp.id === order[i]);
    if (!r) return;
    ctx.fillStyle = C.pink;
    const x0 = px(b.x), y0 = py(b.d), x1 = px(r.x), y1 = py(r.d + 1.5);
    ctx.setLineDash([0.1, 2.4]); chalk(ctx, x0, y0, x1, y1); ctx.setLineDash([]);
  });
  // rushers: arrow at the QB
  for (const id of call.rush) {
    const b = DEF_BASE[id];
    const x0 = px(b.x), y0 = py(b.d), x1 = px(b.x * 0.4), y1 = py(-3.5);
    ctx.fillStyle = C.red;
    chalk(ctx, x0, y0, x1, y1);
    const a = Math.atan2(y1 - y0, x1 - x0);
    for (const q of [-0.6, 0.6]) chalk(ctx, x1, y1, x1 - Math.cos(a + q) * 2.6, y1 - Math.sin(a + q) * 2.6);
  }
  // the defenders
  for (const id of Object.keys(DEF_BASE) as DefId[]) {
    const b = DEF_BASE[id];
    ctx.fillStyle = id === 'MIKE' ? C.yellow : C.red; // you're the MIKE
    spot(ctx, px(b.x), py(b.d), id === 'MIKE' ? 2.1 : 1.7);
  }
}
