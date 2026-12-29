// The players on the field: small people with a 3D skeleton (hips, shoulders, elbows, knees),
// so the same body can be seen from any side. Poses are lists of numbers that ease into each
// other. Sizes are in "life size" dots: a player is about 80 tall, and `k` scales him down.
import { identity } from './hd';
import { FINE, GLYPHS } from './font';
import { type Px, type Tone, pack, shade, tone } from './px';
import { type TeamColor, deltaE } from './sprites';
import { clamp, lerp } from './util';

const TAU = Math.PI * 2;
export const INK = '#1f1a3a';
export const SKIN = ['#f0bd94', '#e0a070', '#a86b45', '#8a5636', '#6d4430'];

/** A uniform as the body needs it. */
export interface Outfit { jersey: string; trim: string; helmet: string; stripe: string; pants: string; sock: string; num: string; shoe: string }
export interface Look { fit: Outfit; num: number | null; skin: number; big: boolean }

const SHOE = '#33304a';
const BLUE: Outfit = { jersey: '#2f7fe8', trim: '#ffffff', helmet: '#24408f', stripe: '#ffffff', pants: '#f2f0ea', sock: '#2f7fe8', num: '#ffffff', shoe: SHOE };
const RED: Outfit = { jersey: '#e2463f', trim: '#ffd98a', helmet: '#8c2230', stripe: '#ffd98a', pants: '#e9e2d6', sock: '#e2463f', num: '#ffffff', shoe: SHOE };
const fits = new WeakMap<object, Outfit>();

/** Pure white and black flatten the shading: pull them in a little. */
const soften = (c: string) => (deltaE(c, '#ffffff') < 12 ? '#f2f0ea' : deltaE(c, '#000000') < 14 ? '#2a2a3c' : c);

/** The uniform for a team: blue, red, or a school's kit. */
export function outfit(t: TeamColor): Outfit {
  if (t === 'blue') return BLUE;
  if (t === 'red') return RED;
  let f = fits.get(t);
  if (!f) {
    const jersey = soften(t.jersey), trim = soften(t.trim), helmet = soften(t.helmet);
    const light = '#ffffff', dark = '#23233a';
    const num = deltaE(light, jersey) > 45 ? light : deltaE(trim, jersey) > 45 ? trim : dark;
    f = { jersey, trim, helmet, stripe: deltaE(trim, helmet) > 25 ? trim : jersey, pants: soften(t.pants), sock: jersey, num, shoe: SHOE };
    fits.set(t, f);
  }
  return f;
}

/** Who he is on the field: his number and skin tone stay the same all game. */
export function lookOf(name: string, kind: string, t: TeamColor): Look {
  const id = identity(name, kind);
  return { fit: outfit(t), num: id.num, skin: id.skin, big: kind === 'ol' || kind === 'dl' };
}

// ---------- poses ----------
// hip height, lean, head tilt; right hand, left hand (from the shoulder: forward, up); right foot, left foot
// (from under the hip: forward, up); how far out to the side the hands are (right, left); extra width between
// the feet; which way the elbows bend (0 down, 1 forward, 2 up, 3 back)
export type Bones = number[];
const B = (hip: number, lean: number, head: number, r: [number, number], l: [number, number], rf: [number, number], lf: [number, number], out: [number, number], wide: number, el: [number, number]): Bones =>
  [hip, lean, head, ...r, ...l, ...rf, ...lf, ...out, wide, ...el];

export type PoseName = 'idle' | 'hips' | 'stance' | 'split' | 'ready' | 'gun' | 'hold' | 'cock' | 'throw' | 'follow' | 'block' | 'leap' | 'dive' | 'cheer' | 'sad' | 'grab' | 'over' | 'snatch' | 'swat';
export const POSES: Record<PoseName, Bones> = {
  idle: B(35, 0.05, 0, [-2, -26], [6, -25], [-6, 0], [6, 0], [10, -10], 0, [3, 3]),
  hips: B(35, 0.02, 0, [-1, -19], [-1, -18], [-7, 0], [8, 0], [9, -9], 2, [3, 3]),
  stance: B(23, 1.0, -0.8, [4, -20], [9, -29], [-16, 0], [8, 0], [3, -9], 3, [3, 0]),
  split: B(31, 0.42, -0.3, [4, -22], [10, -20], [-12, 0], [11, 0], [10, -10], 3, [3, 3]),
  ready: B(29, 0.42, -0.4, [11, -17], [12, -17], [-3, 0], [5, 0], [10, -10], 5, [3, 3]),
  gun: B(32, 0.25, -0.2, [17, -10], [19, -9], [-9, 0], [10, 0], [4, -4], 0, [0, 0]),
  hold: B(34, 0.05, 0, [12, -8], [13, -7], [-9, 0], [9, 0], [3, -3], 0, [0, 0]),
  cock: B(34, -0.2, 0.1, [-16, 15], [22, 7], [-13, 0], [13, 1], [9, -7], 0, [3, 0]),
  throw: B(35, 0.25, 0, [19, 19], [2, -16], [-13, 2], [13, 0], [7, -9], 0, [2, 3]),
  follow: B(33, 0.5, -0.3, [15, -18], [-6, -16], [-16, 7], [12, 0], [-3, -9], 0, [0, 3]),
  block: B(29, 0.38, -0.25, [21, 3], [22, 5], [-14, 0], [9, 0], [6, -6], 3, [0, 0]),
  leap: B(38, -0.02, -0.4, [9, 26], [9, 26], [-13, 14], [4, 5], [4, -4], 0, [1, 1]),
  dive: B(10, 1.42, -1, [26, 5], [26, 8], [-33, 3], [-30, 8], [6, -6], 0, [0, 0]),
  cheer: B(36, -0.1, -0.2, [1, 24], [1, 24], [0, 0], [0, 0], [14, -14], 2, [3, 1]),
  sad: B(33, 0.4, 0.4, [3, -25], [8, -24], [-6, 0], [7, 0], [10, -10], 0, [3, 3]),
  // catches: in front of the chest, over the shoulder on the run (hands out like a basket), above the head; a defender's swat
  grab: B(34, 0.2, -0.1, [15, -4], [15, -4], [-9, 0], [9, 0], [4, -4], 1, [0, 0]),
  over: B(35, 0.1, -0.35, [16, 9], [17, 9], [-9, 0], [9, 0], [4, -4], 0, [0, 0]),
  snatch: B(37, 0.02, -0.4, [10, 23], [10, 23], [-7, 0], [8, 0], [4, -4], 1, [1, 1]),
  swat: B(36, 0.12, -0.35, [12, 25], [6, -10], [-11, 2], [10, 0], [2, -11], 0, [1, 3]),
};

export type Arms = '' | 'carry' | 'push' | 'hold' | 'cock' | 'ready' | 'grab' | 'over' | 'snatch' | 'swat';
/** The stride at phase a: k = how hard he's running (0..1), arms = what his hands are doing. */
export function running(a: number, k: number, arms: Arms = ''): Bones {
  const s = Math.sin(a), c = Math.cos(a);
  const p: Bones = [
    33 + Math.abs(c) * 3.5, 0.16 + 0.24 * k, -0.1 - 0.12 * k,
    -s * 14, -14 + Math.max(0, -s) * 11, s * 14 + 2, -14 + Math.max(0, s) * 11,
    s * 19 * k, Math.max(0, c) * 15 * k, -s * 19 * k, Math.max(0, -c) * 15 * k,
    10, -10, 0, 3, 3,
  ];
  if (arms === 'carry') { p[3] = 9; p[4] = -13; p[11] = 5; p[12] = -11; }
  else if (arms === 'push') { p[3] = 21; p[4] = 3 + s * 2; p[5] = 22; p[6] = 5 - s * 2; p[0] -= 4; p[11] = 6; p[12] = -6; p[13] = 3; p[14] = p[15] = 0; }
  else if (arms) { // the hands are busy: only the legs run
    const q = POSES[arms];
    for (const i of [3, 4, 5, 6, 11, 12, 14, 15]) p[i] = q[i];
    if (arms === 'ready') { p[0] = 29 + Math.abs(c) * 2; p[1] = 0.36; p[2] = -0.36; p[13] = 4; } else if (arms === 'hold' || arms === 'cock') { p[1] = q[1]; p[2] = q[2]; } else p[2] = q[2];
  }
  return p;
}

/** Two-bone joint: from a toward b, returns the middle joint and where the end really gets to. */
function bend(ax: number, ay: number, bx: number, by: number, l0: number, l1: number, way: number): [number, number, number, number] {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1, r = clamp(d, 3, l0 + l1 - 0.5);
  const ux = dx / d, uy = dy / d, ex = ax + ux * r, ey = ay + uy * r;
  const m = (l0 * l0 - l1 * l1 + r * r) / (2 * r), h = Math.sqrt(Math.max(0, l0 * l0 - m * m)), mx = ax + ux * m, my = ay + uy * m;
  const px = mx - uy * h, py = my + ux * h, qx = mx + uy * h, qy = my - ux * h;
  const first = way === 0 ? py > qy : way === 1 ? px > qx : way === 2 ? py < qy : px < qx;
  return first ? [px, py, ex, ey] : [qx, qy, ex, ey];
}

/** Where the ball is: between his hands, tucked under his right arm, or up in his right hand. */
export type Hold = 'hold' | 'tuck' | 'high' | null;
const UP = 0.96, AWAY = 0.3; // how a body's height and depth show on the picture

/** Where his shoulders are (forward, up) and what his size does to his arms. */
const shoulders = (b: Bones, big: number): [number, number, number] => {
  const torso = 21.5 + big;
  return [-Math.sin(b[1]) * 6 + Math.sin(b[1]) * torso, b[0] + Math.cos(b[1]) * torso, 1 + big * 0.06];
};
/** Where the ball he's holding is on his body: forward, to his right, up. */
function ballSpot(b: Bones, big: number, ball: Hold): [number, number, number] {
  const [sf, su, z] = shoulders(b, big), [, , ef, eu] = bend(sf, -(su - 3), sf + b[3] * z, -(su - 3 + b[4] * z), 14 * z, 14 * z, b[14]);
  return ball === 'tuck' ? [ef + 1.5, b[11] + 0.5, -eu + 1.5] : [ef + 1, ball === 'hold' ? (b[11] + b[12]) / 2 : b[11], -eu + 1.5];
}
/** The same spot in dots from his feet on the picture, drawn at size k and turned to yaw. */
export function handOnPicture(look: Look, b: Bones, k: number, yaw: number, ball: Hold): [number, number] {
  const [f, s, u] = ballSpot(b, look.big ? 1 : 0, ball), sn = Math.sin(yaw), cs = Math.cos(yaw);
  return [(f * sn + s * cs) * k, -(u * UP + (f * cs - s * sn) * AWAY) * k];
}
const BROWN = tone('#a9542f'), LACE = pack('#fff6e9'), MASK = tone('#dfe3ee', 0.5), EDGE = pack(INK);

function football(g: Px, x: number, y: number): void {
  g.limb(x - 3.4, y, x + 3.4, y, 2.5, 2.5, BROWN);
  g.limb(x - 5.4, y, x + 5.4, y, 1.2, 1.2, BROWN);
  g.rect(x - 1.5, y - 1.5, 3.5, 1, LACE);
}

type P3 = [number, number, number]; // on the picture x, y, and how far from us

/**
 * Draws one player into g with his feet at (g.ox, g.oy). yaw 0 = his back to us, a quarter turn = facing
 * right, half a turn = facing us; gaze is the same for his head.
 */
export function drawBody(g: Px, look: Look, b: Bones, k: number, yaw: number, gaze: number, ball: Hold): void {
  const T = look.fit, big = look.big ? 1 : 0, sn = Math.sin(yaw), cs = Math.cos(yaw);
  const X = g.ox, Y = g.oy;
  g.clear();
  g.zoom = k;
  /** Forward, to his right, up: where that is on the picture. */
  const at = (f: number, s: number, u: number): P3 => { const away = f * cs - s * sn; return [X + f * sn + s * cs, Y - u * UP - away * AWAY, away]; };
  const limb = (p: P3, q: P3, r0: number, r1: number, t: Tone) => g.limb(p[0], p[1], q[0], q[1], r0, r1, t);
  const mid = (p: P3, q: P3, t: number): P3 => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
  const lit = (c: string, away: number, m = 1) => tone(away > 2.4 ? shade(c, -0.17) : c, m); // the far side is darker
  const parts: [number, () => void][] = [];
  const hf = -Math.sin(b[1]) * 6, hu = b[0], [sf, su, armZ] = shoulders(b, big), wide = 7.6 + big * 2.6;

  const leg = (side: number, fwd: number, up: number) => {
    const hs = side * (3.6 + big * 1.5), fs = side * (4 + big * 2 + b[13]);
    const [kf, ku, ef, eu] = bend(hf, -hu, hf + fwd, -(2.5 + up), 18, 18, 1);
    const hip = at(hf, hs, hu), knee = at(kf, lerp(hs, fs, 0.5) + side, -ku), foot = at(ef, fs, -eu), toe = at(ef + 5.5, fs + side * 0.8, -eu - 0.8);
    const d = (knee[2] + foot[2]) / 2;
    parts.push([d + 40, () => {
      limb(knee, mid(knee, foot, 0.84), 4 + big, 2.9 + big * 0.6, lit(T.sock, d));
      limb(foot, toe, 2.9, 2.2, lit(T.shoe, d));
      limb(hip, knee, 5.6 + big * 1.8, 4.5 + big * 1.1, lit(T.pants, d, 0.8));
    }]);
  };
  const arm = (side: number, fwd: number, up: number, out: number, way: number) => {
    const z = armZ, sh = at(sf, side * wide, su - 3);
    const [jf, ju, ef, eu] = bend(sf, -(su - 3), sf + fwd * z, -(su - 3 + up * z), 14 * z, 14 * z, way);
    const el = at(jf, side * (wide + 3.4) + (out - side * wide) * 0.3, -ju), hand = at(ef, out + side * big * 1.6, -eu);
    const d = (el[2] + hand[2]) / 2, skin = lit(SKIN[look.skin], d), c0 = mid(sh, el, 0.72), c1 = mid(sh, el, 0.86);
    parts.push([d - (up > 8 ? 1 : 0), () => {
      limb(el, hand, 3 + big * 0.9, 2.4 + big * 0.6, skin);
      if (ball && side > 0) { const q = at(...ballSpot(b, big, ball)); football(g, q[0], q[1]); }
      g.oval(hand[0], hand[1], 2.9 + big * 0.4, 2.9 + big * 0.4, skin);
      limb(c0, c1, 3.9 + big, 3.7 + big, tone(T.trim, 0.5));
      limb(sh, c0, 4.5 + big * 1.2, 3.9 + big, lit(T.jersey, d));
    }]);
  };
  leg(1, b[7], b[8]);
  leg(-1, b[9], b[10]);
  arm(1, b[3], b[4], b[11], b[14]);
  arm(-1, b[5], b[6], b[12], b[15]);

  // the body: seat, a shirt that narrows to the waist, shoulders
  const front = Math.sin(b[1]) * 6 * cs, jer = tone(T.jersey);
  parts.push([front, () => {
    limb(at(hf, 2.6 + big * 1.6, hu), at(hf, -2.6 - big * 1.6, hu), 5.9 + big * 1.6, 5.9 + big * 1.6, tone(T.pants, 0.8));
    limb(at(lerp(hf, sf, 0.3), 0, lerp(hu, su, 0.3)), at(sf, 0, su - 3), 6.5 + big * 3, 7.6 + big * 2.4, jer);
    for (const s of [1, -1]) limb(at(lerp(hf, sf, 0.4), s * (1.4 + big), lerp(hu, su, 0.4)), at(sf, s * (wide - 3), su - 4), 5.6 + big * 1.6, 5.6 + big, jer);
    limb(at(sf, wide - 0.6, su - 1.4), at(sf, -wide + 0.6, su - 1.4), 4.7 + big * 0.8, 4.7 + big * 0.8, jer);
    limb(at(sf - 4, 0, su - 1.6), at(sf + 4, 0, su - 1.6), 4.8 + big, 4.8 + big, jer);
  }]);
  // his number, over the arms when he's small so it always reads; left off when he's side-on or lying down
  if (look.num !== null && b[1] <= 1.1 && Math.abs(cs) > 0.3) {
    parts.push([k < 0.75 ? -30 : front - 0.01, () => {
      const n = at(lerp(hf, sf, 0.6) + (Math.abs(cs) < 0.45 ? 1.5 : cs > 0 ? -5 : 5), 0, lerp(hu, su, 0.6));
      const cx = g.zx(n[0]), cy = g.zy(n[1]), s = String(look.num), small = k < 0.6;
      if (k < 0.3) return;
      const F = small ? GLYPHS : FINE, W = small ? 3 : 5, H = small ? 5 : 7, w = s.length * (W + 1) - 1, c = pack(T.num);
      const x0 = Math.round(cx - w / 2 + 0.01), y0 = Math.round(cy - H / 2);
      for (let i = 0; i < s.length; i++) for (let q = 0; q < W * H; q++) if (F[s[i]][q] === '1') g.dot(x0 + i * (W + 1) + (q % W), y0 + Math.floor(q / W), c);
    }]);
  }
  // the head turns on its own
  parts.push([-6, () => {
    const up = b[1] * 0.45 + b[2], h = at(sf + 2 + Math.sin(up) * 11, 0, su - 0.5 + Math.cos(up) * 11), hx = h[0], hy = h[1], hs = Math.sin(gaze), hc = Math.cos(gaze);
    const on = (f: number, s: number, u: number): P3 => { const away = f * hc - s * hs; return [hx + f * hs + s * hc, hy - u - away * 0.2, away]; };
    g.oval(hx, hy, 9.2, 9.2, tone(T.helmet));
    const line = (pts: P3[], seen: (p: P3) => boolean, r: number, t: Tone) => { let was: P3 | null = null; for (const p of pts) { const s = seen(p); if (s && was) limb(was, p, r, r, t); was = s ? p : null; } };
    // the stripe runs over the top, front to back
    let was: P3 | null = null;
    const st = tone(T.stripe, 0.4);
    for (let i = 0; i <= 12; i++) {
      const a = 0.75 + (i / 12) * 2.6, f = Math.cos(a) * 8.2, u = Math.sin(a) * 8.2, p = on(f, 0, u);
      const s = u * 0.45 - f * hc > -1.4;
      if (s && was) limb(was, p, 0.9, 0.9, st);
      was = s ? p : null;
    }
    if (hc >= 0.62) return; // facing away: no face
    const open = clamp((0.62 - hc) / 0.6, 0, 1), f = on(5.4, 0, -2.2), sk = pack(SKIN[look.skin]);
    g.oval(f[0], f[1], (hc < -0.4 ? 5.4 : 4.7) * lerp(0.5, 1, open), 5, [sk, sk, sk]);
    if (open > 0.5) for (const s of [2.7, -2.7]) { const e = on(6.6, s, -0.6); if (e[2] < 1.4) g.rect(e[0] - 1, e[1] - 1.2, 2, 2.6, EDGE); }
    for (const u of [-5.4, -8.4]) line([-5.6, -2.8, 0, 2.8, 5.6].map((s) => on(9.6 - Math.abs(s) * 0.55, s, u)), (p) => p[2] < 2.5, 0.6, MASK);
    if (hc > -0.55) limb(on(9.8, 0, 0.6), on(9.6, 0, -7.6), 0.6, 0.6, MASK);
  }]);
  parts.sort((p, q) => q[0] - p[0]);
  for (const p of parts) p[1]();
  g.outline(EDGE);
}

/** The ball in the air: a little football pointing along (dx, dy), r half its length. */
export function drawBall(g: Px, r: number, angle: number): void {
  const x = g.ox, y = g.oy, dx = Math.cos(angle) * r, dy = -Math.sin(angle) * r;
  g.clear();
  g.zoom = 1;
  g.limb(x - dx * 0.55, y - dy * 0.55, x + dx * 0.55, y + dy * 0.55, r * 0.6, r * 0.6, BROWN);
  g.limb(x - dx * 1.1, y - dy * 1.1, x + dx * 1.1, y + dy * 1.1, r * 0.26, r * 0.26, BROWN);
  g.limb(x - dx * 0.25, y - dy * 0.25, x + dx * 0.25, y + dy * 0.25, 0.5, 0.5, [LACE, LACE, LACE]);
  g.outline(EDGE);
}

export const turnTo = (a: number, b: number): number => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
