// Chalkboard-style play diagrams for the playbook menu, drawn from the same
// play data the game runs, so the art always matches the play.
import { C, ROUTE_COLORS } from './config';
import { FORMATIONS, OL_DEPTH, OL_SPOTS } from './playbook/formations';
import { type Play, runPath } from './playbook/plays';
import { ROUTES, type RouteDef, routeYards } from './playbook/routes';
import { clamp } from './util';

/** A chalk line in the fill colour. */
export function chalk(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width = 1.15): void {
  ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
}
/** A player. */
export function spot(ctx: CanvasRenderingContext2D, x: number, y: number, r = 1.7): void { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
/** The grass, and the line of scrimmage across it. */
export function board(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, losY: number): void {
  ctx.fillStyle = '#1d4a38'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(247,242,230,0.28)'; ctx.fillRect(x, losY - 0.25, w, 0.5);
}

/** mirror: the play the other way round. */
export function drawPlayArt(ctx: CanvasRenderingContext2D, play: Play, x: number, y: number, w: number, h: number, mirror = false): void {
  if (mirror) { ctx.save(); ctx.translate(2 * x + w, 0); ctx.scale(-1, 1); drawPlayArt(ctx, play, x, y, w, h); ctx.restore(); return; }
  // Diagrams are schematic: the full width across, but stretched vertically
  // so short routes still read clearly (about 22 yards downfield fit).
  // A handoff is drawn closer up: it's about the line.
  const near = play.run === 'hand', sx = w / (near ? 36 : 52); // 26 yards each side of the ball
  const sy = (h - 4) / (near ? 18 : 29);
  const losY = y + h - 6.5 * sy;
  const maxD = (losY - y - 3) / sy;
  const px = (xYd: number) => x + w / 2 + clamp(xYd, near ? -17 : -25, near ? 17 : 25) * sx;
  const py = (d: number) => losY - clamp(d, -7, maxD) * sy;

  board(ctx, x, y, w, h, losY);

  let colorIdx = 0;
  for (const who of FORMATIONS[play.formation].skill) {
    const pr = play.routes.find((r) => r.who === who.id);
    if (near && Math.abs(who.x) > 17) continue;
    const ax = px(who.x), ay = py(who.d);
    if (pr?.route === 'stalk') {
      // stalk block: a short line up to the defender with a bar
      ctx.fillStyle = C.grey;
      chalk(ctx, ax, ay - 2, ax, ay - 6);
      chalk(ctx, ax - 2, ay - 6, ax + 2, ay - 6);
      spot(ctx, ax, ay);
      continue;
    }
    if (who.type === 'rb' && play.hand) continue; // drawn with the run
    if (!pr || pr.route === 'block') {
      // pass protection: a short "T"
      ctx.fillStyle = C.grey;
      chalk(ctx, ax, ay - 2, ax, ay - 4);
      chalk(ctx, ax - 2, ay - 4, ax + 2, ay - 4);
      spot(ctx, ax, ay);
      continue;
    }
    const color = ROUTE_COLORS[colorIdx++ % ROUTE_COLORS.length];
    const route: RouteDef = ROUTES[pr.route];
    const pts = [{ x: who.x, d: who.d }, ...routeYards(who.x, who.d, route, pr.flip)];
    if (route.end === 'continue') {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      const len = Math.hypot(b.x - a.x, b.d - a.d) || 1;
      pts.push({ x: b.x + ((b.x - a.x) / len) * 3, d: b.d + ((b.d - a.d) / len) * 3 });
    }
    ctx.fillStyle = color;
    for (let i = 1; i < pts.length; i++) chalk(ctx, px(pts[i - 1].x), py(pts[i - 1].d), px(pts[i].x), py(pts[i].d));

    // end cap: arrow for routes that keep going, a bar for routes that settle
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    const ex = px(b.x), ey = py(b.d);
    let vx = ex - px(a.x), vy = ey - py(a.d);
    const vl = Math.hypot(vx, vy) || 1;
    vx /= vl; vy /= vl;
    const nx = -vy, ny = vx;
    if (route.end === 'continue') {
      chalk(ctx, ex - vx * 2 + nx * 2, ey - vy * 2 + ny * 2, ex, ey);
      chalk(ctx, ex - vx * 2 - nx * 2, ey - vy * 2 - ny * 2, ex, ey);
    } else {
      chalk(ctx, ex + nx * 2, ey + ny * 2, ex - nx * 2, ey - ny * 2);
    }
    spot(ctx, ax, ay);
  }

  ctx.fillStyle = C.grey;
  OL_SPOTS.forEach((ox, i) => {
    const x0 = px(ox), y0 = py(OL_DEPTH);
    spot(ctx, x0, y0, 1.25);
    if (play.screen?.release.includes(i)) chalk(ctx, x0, y0 - 2, x0 + (ox >= 0 ? 2 : -2), y0 - 5); // releases downfield
  });
  ctx.fillStyle = C.yellow;
  const qx = px(0), qy = py(play.run === 'sneak' ? -1.5 : -5);
  if (play.hand) { // the back's path (on play action: the fake, dotted), and whoever pulls to lead him
    const h = play.hand, rb = FORMATIONS[play.formation].skill.find((q) => q.type === 'rb')!, side = Math.sign(h.gap), fake = !play.run;
    const pts = runPath(play);
    if (fake) pts.splice(3);
    ctx.fillStyle = fake ? C.grey : C.orange;
    for (let i = 1; i < pts.length; i++) chalk(ctx, px(pts[i - 1][0]), py(pts[i - 1][1]), px(pts[i][0]), py(pts[i][1]));
    const ex = px(pts[pts.length - 1][0]), ey = py(pts[pts.length - 1][1]);
    if (!fake) { chalk(ctx, ex - 2, ey + 2, ex, ey); chalk(ctx, ex + 2, ey + 2, ex, ey); }
    spot(ctx, px(rb.x), py(rb.d));
    ctx.fillStyle = C.white;
    for (const i of h.pull ?? []) { const x = OL_SPOTS[i], to = h.gap - side; chalk(ctx, px(x), py(-1.4), px(x), py(-2.4)); chalk(ctx, px(x), py(-2.4), px(to), py(-2.4)); chalk(ctx, px(to), py(-2.4), px(to), py(1.5)); }
    const lead = FORMATIONS[play.formation].skill.find((q) => q.id === h.lead);
    if (lead && !fake) { chalk(ctx, px(lead.x), py(lead.d), px(h.gap), py(-0.5)); chalk(ctx, px(h.gap), py(-0.5), px(h.gap), py(2.5)); chalk(ctx, px(h.gap) - 2, py(2.5), px(h.gap) + 2, py(2.5)); }
    ctx.fillStyle = C.yellow;
  } else if (play.run) { // the QB's run: straight ahead (a sneak), or a step back and up the middle (a draw)
    const top = py(play.run === 'sneak' ? 3 : 8);
    if (play.run === 'draw') chalk(ctx, qx, qy, qx, py(-6.5));
    chalk(ctx, qx, qy, qx, top);
    chalk(ctx, qx - 2, top + 2, qx, top);
    chalk(ctx, qx + 2, top + 2, qx, top);
  }
  if (play.rollout) { // the QB's sprint-out path
    const ex = px(play.rollout === 'right' ? 8 : -8), ey = py(-6.5);
    chalk(ctx, qx, qy, ex, ey);
  }
  spot(ctx, qx, qy, 1.9);
}
