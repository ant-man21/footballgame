// The players on the field: small people with a 3D skeleton (hips, shoulders, elbows, knees),
// so the same body can be seen from any side. Poses are lists of numbers that ease into each
// other. Sizes are in "life size" dots: a player is about 80 tall, and `k` scales him down.
import { identity } from './hd';
import { FINE, GLYPHS } from './font';
import { type Px, pack, shade } from './px';
import { type TeamColor, deltaE } from './sprites';
import { clamp, lerp } from './util';

const TAU = Math.PI * 2;
export const INK = '#1f1a3a';
export const SKIN = ['#f0bd94', '#e0a070', '#a86b45', '#8a5636', '#6d4430'];
const HAIR = ['#c98d3f', '#6b4126', '#33211c', '#2b1c1a', '#231818'];

/** A uniform as the body needs it. */
export interface Outfit { jersey: string; trim: string; helmet: string; stripe: string; pants: string; sock: string; num: string; shoe: string }
/** gloves / sleeve: what he wears on his hands and right (1), left (2) or both (3) arms. */
export interface Look {
  fit: Outfit; num: number | null; skin: number; big: boolean; gloves: string | null; sleeve: number;
  /** Not a player: a cap (the referee, in stripes; a coach), a band hat with a plume, or just hair (the cheer squad). */
  hat?: 'cap' | 'shako' | 'hair'; stripes?: boolean; horn?: boolean; poms?: string; skirt?: boolean; hairdo?: 'tail' | 'pigs' | 'down'; mane?: string;
}

const SHOE = '#3b3858';
const BLUE: Outfit = { jersey: '#2f7fe8', trim: '#ffffff', helmet: '#24408f', stripe: '#ffffff', pants: '#f2f0ea', sock: '#2f7fe8', num: '#ffffff', shoe: SHOE };
const RED: Outfit = { jersey: '#e2463f', trim: '#ffd98a', helmet: '#8c2230', stripe: '#ffd98a', pants: '#e9e2d6', sock: '#e2463f', num: '#ffffff', shoe: SHOE };
const fits = new WeakMap<object, Outfit>();

/** Pure white and black flatten the shading: pull them in a little. */
const soften = (c: string) => (deltaE(c, '#ffffff') < 12 ? '#f2f0ea' : deltaE(c, '#000000') < 14 ? '#2a2a3c' : c);

/** The uniform for a team: blue, red, or a school's kit. */
const READABLE = 3.2;
/** How well one colour reads on another: 1 not at all .. 21 black on white. */
export function contrast(a: string, b: string): number {
  const light = (c: string) => [1, 3, 5].reduce((n, i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return n + (v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][(i - 1) / 2]; }, 0.05);
  const p = light(a), q = light(b);
  return p > q ? p / q : q / p;
}
export function outfit(t: TeamColor): Outfit {
  if (t === 'blue') return BLUE;
  if (t === 'red') return RED;
  let f = fits.get(t);
  if (!f) {
    const jersey = soften(t.jersey), trim = soften(t.trim), helmet = soften(t.helmet);
    // the number: white on a dark shirt; on a white one the school's colour, if you can read it (gold on white you can't)
    const num = ['#ffffff', soften(t.main ?? t.trim), trim, helmet, shade(trim, -0.3), shade(trim, -0.5)].find((c) => contrast(c, jersey) >= READABLE) ?? '#23233a';
    f = { jersey, trim, helmet, stripe: deltaE(trim, helmet) > 25 ? trim : jersey, pants: soften(t.pants), sock: jersey, num, shoe: SHOE };
    fits.set(t, f);
  }
  return f;
}

/** Who he is on the field: his number and skin tone stay the same all game. */
export function lookOf(name: string, kind: string, t: TeamColor, num?: number): Look {
  const id = identity(name, kind), fit = outfit(t), line = kind === 'ol' || kind === 'dl', q = (id.num * 7 + id.skin * 13 + name.length * 5) % 10;
  const gloves = kind === 'qb' ? null : line ? '#f2f0ea' : q < 7 ? (q & 1 ? '#f2f0ea' : q === 4 ? '#2a2a3c' : fit.trim) : null;
  return { fit, num: num ?? id.num, skin: id.skin, big: line, gloves, sleeve: kind === 'qb' ? 0 : [0, 1, 0, 2, 3, 0, 1, 0, 0, 3][q] };
}

// ---------- poses ----------
// hip height, lean, head tilt; right hand, left hand (from the shoulder: forward, up); right foot, left foot
// (from under the hip: forward, up); how far out to the side the hands are (right, left); extra width between
// the feet; which way the elbows bend (0 down, 1 forward, 2 up, 3 back); then how far he leans to his right,
// how far his shoulders turn against his hips, and how far to his right each foot is (right, left)
export type Bones = number[];
const B = (hip: number, lean: number, head: number, r: [number, number], l: [number, number], rf: [number, number], lf: [number, number], out: [number, number], wide: number, el: [number, number], roll = 0, twist = 0): Bones =>
  [hip, lean, head, ...r, ...l, ...rf, ...lf, ...out, wide, ...el, roll, twist, 0, 0];

export type PoseName = 'idle' | 'hips' | 'stance' | 'split' | 'ready' | 'gun' | 'hold' | 'cock' | 'throw' | 'follow' | 'block' | 'leap' | 'dive' | 'horn' | 'spread' | 'cheer' | 'sad' | 'grab' | 'over' | 'snatch' | 'swat' | 'layout' | 'onehand' | 'onehandL' | 'toe' | 'juke' | 'hurdle' | 'buckle' | 'stumble' | 'back' | 'up' | 'give' | 'pocket' | 'point' | 'flex';
/** The same legs and lean the other way round (his arms stay: the ball is in one of them). */
export const otherWay = (b: Bones): Bones => { const q = [...b]; [q[7], q[8], q[9], q[10]] = [b[9], b[10], b[7], b[8]]; q[16] = -b[16]; q[17] = -b[17]; q[18] = -b[19]; q[19] = -b[18]; return q; };
export const POSES: Record<PoseName, Bones> = {
  idle: B(35, 0.05, 0, [-2, -26], [6, -25], [-6, 0], [6, 0], [10, -10], 0, [3, 3]),
  hips: B(35, 0.02, 0, [-1, -19], [-1, -18], [-7, 0], [8, 0], [9, -9], 2, [3, 3]),
  stance: B(23, 1.0, -0.8, [4, -20], [9, -29], [-16, 0], [8, 0], [3, -9], 3, [3, 0]),
  split: B(31, 0.42, -0.3, [4, -22], [10, -20], [-12, 0], [11, 0], [10, -10], 3, [3, 3]),
  ready: B(29, 0.42, -0.4, [11, -17], [12, -17], [-3, 0], [5, 0], [10, -10], 5, [3, 3]),
  gun: B(32, 0.25, -0.2, [17, -10], [19, -9], [-9, 0], [10, 0], [4, -4], 0, [0, 0]),
  hold: B(32.5, 0.1, -0.05, [11, -5], [12, -4], [-9, 0], [10, 0], [3, -3], 1, [0, 0]),
  cock: B(33, -0.2, 0.1, [-15, 14], [21, 5], [-12, 0], [14, 2], [9, -7], 1, [3, 0], 0, -0.4),
  throw: B(34, 0.3, -0.05, [21, 17], [0, -14], [-15, 3], [15, 0], [6, -10], 0, [2, 3], -0.12, 0.35),
  follow: B(31, 0.62, -0.45, [15, -19], [-8, -14], [-13, 11], [10, 0], [-7, -10], 0, [0, 3], -0.1, 0.55),
  block: B(29, 0.38, -0.25, [21, 3], [22, 5], [-14, 0], [9, 0], [6, -6], 3, [0, 0]),
  leap: B(38, -0.02, -0.4, [9, 26], [9, 26], [-13, 14], [4, 5], [4, -4], 0, [1, 1]),
  dive: B(10, 1.42, -1, [26, 5], [26, 8], [-33, 3], [-30, 8], [6, -6], 0, [0, 0]),
  horn: B(35.5, -0.02, -0.06, [15, 1], [12, -1], [-4, 0], [5, 0], [4, -3], 0, [0, 0]),
  spread: B(35, 0, 0, [2, 10], [2, 10], [0, 0], [0, 0], [24, -24], 4, [1, 1]),
  cheer: B(36, -0.1, -0.2, [1, 24], [1, 24], [0, 0], [0, 0], [14, -14], 2, [3, 1]),
  // up again after a good one: that way! (first down); a flex over the man he stopped
  point: B(36, 0.02, -0.15, [17, 17], [4, -14], [-7, 0], [8, 0], [8, -9], 2, [0, 3]),
  flex: B(33, 0.12, -0.15, [6, 6], [6, 6], [-4, 0], [4, 0], [17, -17], 7, [3, 3]),
  sad: B(33, 0.4, 0.4, [3, -25], [8, -24], [-6, 0], [7, 0], [10, -10], 0, [3, 3]),
  // off his feet, all the way out for it; one hand (his right, his left); up on his toes at the edge of the field, leaning out over the line
  layout: B(20, 1.3, -0.85, [28, 7], [28, 9], [-30, 9], [-23, 17], [5, -5], 1, [0, 0]),
  onehand: B(36, 0.04, -0.35, [13, 24], [-2, -17], [-10, 1], [10, 0], [10, -14], 1, [1, 3]),
  onehandL: B(36, 0.04, -0.35, [-2, -17], [13, 24], [-10, 1], [10, 0], [14, -10], 1, [3, 1]),
  // with the ball: planting hard to go to his left, over a man, and going down; a defender fooled, or on his back; and getting up again
  juke: B(28, 0.34, -0.25, [8, -13], [4, -8], [2, 0], [-6, 7], [5, -20], 1, [3, 3], -0.42, 0.25),
  hurdle: B(41, 0.42, -0.35, [9, -11], [13, 5], [19, 17], [-12, 19], [4, -17], 2, [3, 0]),
  buckle: B(20, 0.75, -0.4, [9, -12], [12, -12], [6, 0], [-15, 3], [4, -8], 3, [3, 3]),
  stumble: B(24, 0.8, -0.65, [15, -17], [12, -10], [-13, 2], [9, 0], [17, -17], 4, [0, 0], -0.38, -0.3),
  back: B(8, -1.38, 0.75, [2, 8], [6, 4], [24, 5], [19, 15], [17, -19], 5, [2, 2]),
  up: B(19, 0.95, -0.75, [9, -22], [13, -20], [-15, 0], [6, 0], [6, -7], 3, [3, 3]),
  // a handoff: the QB puts it in the back's belly; the back's arms make a pocket for it
  give: B(32, 0.32, -0.15, [19, -13], [18, -15], [-9, 0], [11, 0], [3, -3], 1, [0, 0]),
  pocket: B(32, 0.3, -0.2, [11, -5], [10, -18], [-9, 0], [9, 0], [-2, 3], 1, [0, 0]),
  toe: B(31, 0.72, -0.75, [23, 14], [23, 14], [-19, 1], [-13, 1], [5, -5], -1, [1, 1]),
  // catches: in front of the chest, over the shoulder on the run (hands out like a basket), above the head; a defender's swat
  grab: B(34, 0.2, -0.1, [15, -4], [15, -4], [-9, 0], [9, 0], [4, -4], 1, [0, 0]),
  over: B(35, 0.1, -0.35, [16, 9], [17, 9], [-9, 0], [9, 0], [4, -4], 0, [0, 0]),
  snatch: B(37, 0.02, -0.4, [10, 23], [10, 23], [-7, 0], [8, 0], [4, -4], 1, [1, 1]),
  swat: B(36, 0.12, -0.35, [12, 25], [6, -10], [-11, 2], [10, 0], [2, -11], 0, [1, 3]),
};

export type Arms = '' | 'carry' | 'push' | 'hold' | 'cock' | 'ready' | 'grab' | 'over' | 'snatch' | 'swat' | 'onehand' | 'onehandL' | 'truck' | 'stiffL' | 'stiffR' | 'wrap' | 'pocket' | 'horn';

// The stride. The planted foot moves back under him exactly as fast as he moves over the grass, so it
// never slides; the faster he goes the longer the step, the shorter the foot is down and the higher he kicks.
const reach = (k: number) => lerp(8, 17.5, k), planted = (k: number) => lerp(0.52, 0.29, k);
/** How hard he strides at v yards a second: 0..1 (short steps going backwards). */
export const effort = (v: number, way = 0): number => clamp((v - 1) / 8.5, 0.08, 1) * (Math.cos(way) < -0.2 ? 0.7 : 1);
/** How far the stride turns (radians, two steps a turn) while he covers a yard, when a dot of him is `yd` yards. */
export const turnOver = (k: number, yd: number): number => (Math.PI * planted(k)) / (reach(k) * yd);
/** One foot, t (0..1) of the way through its cycle: how far ahead of the hip, how high. Down from 0 to planted(k). */
function foot(t: number, k: number): [number, number] {
  const a = reach(k), s = planted(k);
  t -= Math.floor(t);
  if (t < s) return [a * (1 - (2 * t) / s), 0];
  const q = (t - s) / (1 - s), m = ((-2 * a) / s) * (1 - s) * 0.32, q2 = q * q, q3 = q2 * q;
  return [-a * (2 * q3 - 3 * q2 + 1) + m * (q3 - 2 * q2 + q) + a * (3 * q2 - 2 * q3) + m * (q3 - q2), lerp(4, 21, k) * Math.sin(Math.PI * q ** 0.72) ** 1.2];
}
/**
 * The stride at phase a: k = how hard he's running (0..1), arms = what his hands are doing, way = which way
 * he's going next to where he faces (0 = straight ahead, half a turn = backpedaling, a quarter = to his right).
 */
export function running(a: number, k: number, arms: Arms = '', way = 0): Bones {
  const t = a / TAU, [rf, ru] = foot(t, k), [lf, lu] = foot(t + 0.5, k), cw = Math.cos(way), sw = Math.sin(way);
  const c = Math.cos(a - planted(k) * 0.6), low = Math.cos(2 * (a - planted(k) * Math.PI)); // the arms go with the other leg; he's lowest over the planted foot
  const p: Bones = [
    33.6 - 2.2 * k - low * (0.7 + 1.5 * k), 0.12 + 0.27 * k, -0.08 - 0.15 * k,
    -c * (9 + 7 * k) + 1.5, -16 + Math.max(0, -c) * (6 + 9 * k), c * (9 + 7 * k) + 1.5, -16 + Math.max(0, c) * (6 + 9 * k),
    rf * cw, ru, lf * cw, lu,
    10.5 - Math.max(0, -c) * 6 * k, -10.5 + Math.max(0, c) * 6 * k, 0, 3, 3,
    0, -c * 0.34 * k * (arms ? 0.35 : 1), rf * sw, lf * sw,
  ];
  if (arms === 'carry') { p[3] = 8 - c * 2; p[4] = -13; p[11] = 5; }
  else if (arms === 'truck') { p[0] -= 5.5; p[1] += 0.46; p[2] -= 0.3; p[3] = 10 - c; p[4] = -11; p[5] = 12 + c; p[6] = -8; p[11] = 3; p[12] = -2; p[13] = 2; } // shoulder down, both arms on the ball
  else if (arms === 'stiffL') { p[3] = 8 - c * 2; p[4] = -13; p[11] = 5; p[5] = 15; p[6] = 2; p[12] = -23; p[15] = 0; p[17] = 0.3; } // his left hand in a man's face
  else if (arms === 'stiffR') { p[5] = 8 + c * 2; p[6] = -13; p[12] = -5; p[3] = 15; p[4] = 2; p[11] = 23; p[14] = 0; p[17] = -0.3; }
  else if (arms === 'wrap') { p[0] -= 9; p[1] += 0.42; p[2] -= 0.25; p[3] = 17; p[4] = -5; p[5] = 17; p[6] = -8; p[11] = -2; p[12] = 3; p[13] = 3; p[14] = p[15] = 0; } // both arms around him
  else if (arms === 'push') { p[3] = 21; p[4] = 3 - c * 2; p[5] = 22; p[6] = 5 + c * 2; p[0] -= 4; p[1] += 0.12; p[11] = 6; p[12] = -6; p[13] = 3; p[14] = p[15] = 0; }
  else if (arms) { // the hands are busy: only the legs run
    const q = POSES[arms as PoseName];
    for (const i of [3, 4, 5, 6, 11, 12, 14, 15]) p[i] = q[i];
    if (arms === 'ready') { p[0] = 29.5 - low * 0.8; p[1] = 0.34; p[2] = -0.34; p[13] = 3; } else if (arms === 'hold' || arms === 'cock') { p[1] = q[1]; p[2] = q[2]; } else p[2] = q[2];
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

/** Where the ball is: between his hands, tucked under his right (or left) arm, or out in his right (or left) hand. */
export type Hold = 'hold' | 'tuck' | 'tuckL' | 'high' | 'left' | null;
const UP = 0.96, AWAY = 0.3; // how a body's height and depth show on the picture

/** Where his shoulders are (forward, up) and what his size does to his arms. */
const shoulders = (b: Bones, big: number): [number, number, number] => {
  const torso = 21.5 + big;
  return [-Math.sin(b[1]) * 6 + Math.sin(b[1]) * torso, b[0] + Math.cos(b[1]) * torso, 1 + big * 0.06];
};
/** Where the ball he's holding is on his body: forward, to his right, up. */
function ballSpot(b: Bones, big: number, ball: Hold): [number, number, number] {
  const l = ball === 'left' || ball === 'tuckL' ? 1 : 0, [sf, su, z] = shoulders(b, big), [, , ef, eu] = bend(sf, -(su - 3), sf + b[3 + l * 2] * z, -(su - 3 + b[4 + l * 2] * z), 14 * z, 14 * z, b[14 + l]);
  return ball === 'tuck' ? [ef + 1.5, b[11] + 0.5, -eu + 1.5] : ball === 'tuckL' ? [ef + 1.5, b[12] - 0.5, -eu + 1.5] : [ef + 1, ball === 'hold' ? (b[11] + b[12]) / 2 : b[11 + l], -eu + 1.5];
}
/** The same spot in dots from his feet on the picture, drawn at size k and turned to yaw. */
export function handOnPicture(look: Look, b: Bones, k: number, yaw: number, ball: Hold): [number, number] {
  const [f, s0, u] = ballSpot(b, look.big ? 1 : 0, ball), s = s0 + u * b[16], sn = Math.sin(yaw), cs = Math.cos(yaw);
  return [(f * sn + s * cs) * k, -(u * UP + (f * cs - s * sn) * AWAY) * k];
}
const EDGE = pack(INK), LACE = pack('#fff6e9');
/** A colour and its shade, for flat cartoon shapes. */
type Two = readonly [number, number];
const twos = new Map<string, Two>();
/** In its own light (0), or on the far side of him (1: a little darker all over). The shade leans to blue, like ink wash. */
function two(c: string, far = 0): Two {
  const key = c + far;
  let v = twos.get(key);
  if (!v) {
    const base = far ? shade(c, -0.14) : c, n = parseInt(shade(base, -0.23).slice(1), 16), cool = (x: number, y: number) => Math.round(x * 0.88 + y * 0.12);
    const r = cool(n >> 16, 0x2c), g = cool((n >> 8) & 255, 0x2a), b = cool(n & 255, 0x6e);
    twos.set(key, (v = [pack(base), (0xff000000 | (b << 16) | (g << 8) | r) >>> 0]));
  }
  return v;
}
const LEATHER = two('#a9542f'), CAGE = pack('#e6e9f2'), EYE = pack('#2a2440');

// The numbers on the shirts, drawn like a varsity jersey's: 6 by 10 with strokes two dots wide.
const BLOCK = [
  '.####. ###### ##..## ##..## ##..## ##..## ##..## ##..## ###### .####.',
  '..##.. .###.. ####.. ..##.. ..##.. ..##.. ..##.. ..##.. ###### ######',
  '.####. ###### ##..## ....## ...### ..###. .###.. ###... ###### ######',
  '.####. ###### ##..## ....## ..###. ..###. ....## ##..## ###### .####.',
  '...### ..#### ..#### .##.## .##.## ##..## ###### ###### ....## ....##',
  '###### ###### ##.... #####. ###### ....## ....## ##..## ###### .####.',
  '.####. ###### ##..## ##.... #####. ###### ##..## ##..## ###### .####.',
  '###### ###### ....## ...### ...##. ..###. ..##.. ..##.. .##... .##...',
  '.####. ###### ##..## ##..## .####. ###### ##..## ##..## ###### .####.',
  '.####. ###### ##..## ##..## ###### .##### ....## ##..## ###### .####.',
].map((d) => d.replace(/ /g, ''));

type P3 = [number, number, number]; // on the picture x, y, and how far from us

/**
 * Paints a number on the back or the chest, whichever we see, the way print sits on a barrel: as he turns it
 * slides round his body and goes out of sight, but a digit you can see is never squeezed out of shape.
 * spot(q): the middle of his body, q of the way from the hips to the shoulders; round: how thick he is there.
 * It only sticks to the shirt (its two colours), and lies in its shade.
 */
function number(g: Px, n: number, ink: Two, shirt: Two, k: number, yaw: number, round: number, spot: (q: number) => P3): void {
  const cs = Math.cos(yaw), R = round * k, off = -Math.sin(yaw) * Math.sign(cs) * R;
  if (Math.abs(cs) < 0.3) return; // side-on: there is nothing to read
  const lo = spot(0.15), hi = spot(1), x0 = g.zx(lo[0]), y0 = g.zy(lo[1]), x1 = g.zx(hi[0]), y1 = g.zy(hi[1]), tall = y0 - y1, s = String(n);
  const size = k >= 0.86 ? 2 : k >= 0.56 ? 1 : 0, W = [3, 5, 6][size], H0 = [5, 7, 10][size], dot = k > 1.7 ? Math.max(1, Math.round(tall * 0.056)) : 1, H = H0 * dot, w = (s.length * (W + 1) - 1) * dot; // (a close-up: bigger dots)
  if (tall < H * 0.95) return; // bent over
  const top = Math.round(y1 + tall * (cs > 0 ? 0.2 : 0.3) + Math.max(0, tall * 0.56 - H) / 2), slide = Math.round(off - w / 2);
  for (let j = 0; j < H; j++) {
    const mid = Math.round(lerp(x1, x0, (top + j + 0.5 - y1) / tall) + 0.01), y = top + j;
    if (y < 0 || y >= g.h) continue;
    for (let i = 0; i < w; i++) {
      const col = Math.floor(i / dot), at = col % (W + 1), x = slide + i, ch = s[Math.floor(col / (W + 1))], row = Math.floor(j / dot);
      if (at >= W || Math.abs(x + 0.5) >= R) continue;
      if (size === 2 ? BLOCK[+ch][row * W + at] !== '#' : (size ? FINE : GLYPHS)[ch][row * W + at] !== '1') continue;
      const o = y * g.w + mid + x, was = g.d[o];
      if (was === shirt[0]) g.d[o] = ink[0]; else if (was === shirt[1]) g.d[o] = ink[1];
    }
  }
}

function football(g: Px, x: number, y: number, e: number): void {
  if (e) { g.cel(x - 3.2, y, x + 3.2, y, 2.9, 2.9, EDGE, EDGE, e); g.cel(x - 5.6, y, x + 5.6, y, 1.2, 1.2, EDGE, EDGE, e); }
  g.cel(x - 3.2, y, x + 3.2, y, 2.9, 2.9, LEATHER[0], LEATHER[1]);
  g.cel(x - 5.6, y, x + 5.6, y, 1.2, 1.2, LEATHER[0], LEATHER[1]);
  g.rect(x - 2, y - 1.6, 4, 1, LACE);
}

/**
 * Draws one player into g with his feet at (g.ox, g.oy). yaw 0 = his back to us, a quarter turn = facing
 * right, half a turn = facing us; gaze is the same for his head. He's drawn like a cartoon: each arm, each leg,
 * the shirt and the helmet is inked (a line around it) and filled with one colour and one shade.
 */
export function drawBody(g: Px, look: Look, b: Bones, k: number, yaw: number, gaze: number, ball: Hold): void {
  const T = look.fit, big = look.big ? 1 : 0, sn = Math.sin(yaw), cs = Math.cos(yaw);
  const X = g.ox, Y = g.oy, e = k < 0.62 ? 0 : k > 1.55 ? k * 1.1 : clamp(k * 1.25, 1, 1.7); // the ink line, in dots (small players only get the one around all of him)
  g.clear();
  g.zoom = k;
  /** Forward, to his right, up: where that is on the picture. */
  const at = (f: number, s: number, u: number): P3 => { s += u * b[16]; const away = f * cs - s * sn; return [X + f * sn + s * cs, Y - u * UP - away * AWAY, away]; };
  const mid = (p: P3, q: P3, t: number): P3 => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
  const ink = (p: P3, q: P3, r0: number, r1: number) => { if (e) g.cel(p[0], p[1], q[0], q[1], r0, r1, EDGE, EDGE, e); };
  const fill = (p: P3, q: P3, r0: number, r1: number, t: Two, lit: readonly number[] | null = null) => g.cel(p[0], p[1], q[0], q[1], r0, r1, t[0], t[1], 0, lit);
  const far = (away: number) => (away > 2.6 ? 1 : 0);
  const parts: [number, () => void][] = [];
  const hf = -Math.sin(b[1]) * 6, hu = b[0], [sf, su, armZ] = shoulders(b, big), slim = look.skirt ? 1 : look.hat ? 0.5 : 0, wide = 9 + big * 2.2 - slim * 3.3; // (no pads)
  const pants = two(T.pants), hip = [at(hf, 3 + big * 1.6, hu + 1), at(hf, -3 - big * 1.6, hu + 1)] as const, seat = 5.4 + big * 1.7 - slim;

  const leg = (side: number, fwd: number, up: number) => {
    const hs = side * (3.7 + big * 1.6), fs = side * (4 + big * 2 + b[13]) + b[side > 0 ? 18 : 19];
    const [kf, ku, ef, eu] = bend(hf, -hu, hf + fwd, -(2.5 + up), 18, 18, 1);
    const top = at(hf, hs, hu), knee = at(kf, lerp(hs, fs, 0.5) + side, -ku), foot = at(ef, fs, -eu);
    const tip = ef < kf ? clamp((-eu - 4) / 14, 0, 1) * 1.25 : 0, toe = at(ef + 6 * Math.cos(tip), fs + side * 0.8, -eu - 1 - 5.4 * Math.sin(tip)), heel = at(ef - 1.6 * Math.cos(tip), fs, -eu - 0.6 + 1.4 * Math.sin(tip)); // kicked up behind him the toes hang down
    const d = (knee[2] + foot[2]) / 2, ankle = mid(knee, foot, 0.86), cuff = mid(top, knee, 0.9), r = 5.3 + big * 1.7 - slim * 1.3, rk = 3.9 + big - slim * 0.8;
    parts.push([d + 40, () => {
      const f = far(d);
      ink(knee, ankle, 3.6 + big * 0.9, 2.6 + big * 0.5); ink(heel, toe, 2.7, 2.2); ink(top, knee, r, rk);
      fill(knee, ankle, 3.6 + big * 0.9, 2.6 + big * 0.5, two(T.sock, f));
      fill(heel, toe, 2.7, 2.2, two(T.shoe, f));
      if (e && !look.skirt) ink(cuff, knee, rk, rk - 0.6); // the end of the pants
      fill(top, knee, r, rk, two(T.pants, f));
      if (side * sn > 0.45 && k > 0.62 && !look.skirt) { const w = side * r * 0.35, a = mid(top, knee, 0.12), z = mid(top, knee, 0.92); fill([a[0] + w * cs, a[1], 0], [z[0] + w * cs * 0.7, z[1], 0], 1, 0.9, two(T.pants === T.trim ? T.jersey : T.trim, f)); } // a stripe down the side we see
    }]);
  };
  const arm = (side: number, fwd: number, up: number, out: number, way: number) => {
    const z = armZ, tf = sf + side * wide * Math.sin(b[17]), sh = at(tf, side * wide * Math.cos(b[17]), su - 3.2);
    const [jf, ju, ef, eu] = bend(tf, -(su - 3), sf + fwd * z, -(su - 3 + up * z), 14 * z, 14 * z, way);
    const el = at(jf, side * (wide + 3) + (out - side * wide) * 0.3, -ju), hand = at(ef, out + side * big * 1.6, -eu);
    const d = (el[2] + hand[2]) / 2, cuff = mid(sh, el, 0.62), in0 = mid(sh, el, 0.3), wrist = mid(el, hand, 0.84), r = 4.7 + big * 1.1 - slim * 1.3, rc = 4.1 + big - slim * 1.1, re = 3.1 + big * 0.9 - slim * 0.6, rh = 2.6 + big * 0.5 - slim * 0.4;
    const has = !!ball && side > 0 === (ball !== 'left' && ball !== 'tuckL');
    parts.push([d - (up > 8 ? 1 : 0), () => {
      const f = far(d), skin = two(SKIN[look.skin], f), fore = look.sleeve & (side > 0 ? 1 : 2) ? two(T.trim, f) : skin, glove = look.gloves ? two(look.gloves, f) : skin;
      ink(el, wrist, re, rh); ink(hand, hand, 3 + big * 0.4, 3 + big * 0.4); ink(cuff, el, re + 0.5, re); ink(in0, cuff, rc, rc);
      fill(cuff, el, re + 0.4, re, fore); fill(el, wrist, re, rh, fore);
      if (has) { const q = at(...ballSpot(b, big, ball)); football(g, q[0], q[1], e); }
      if (has && e) ink(hand, hand, 2.8, 2.8);
      fill(hand, hand, 3 + big * 0.4, 3 + big * 0.4, glove);
      if (look.poms) { ink(hand, hand, 6, 6); fill(hand, hand, 6, 6, two(look.poms, f)); for (let i = 0; i < 5; i++) { const a = i * 1.257 + fwd * 0.2; g.cel(hand[0] + Math.cos(a) * 3.6, hand[1] + Math.sin(a) * 3.6, hand[0] + Math.cos(a) * 3.6, hand[1] + Math.sin(a) * 3.6, 1.5, 1.5, pack(shade(look.poms, i & 1 ? 0.35 : 0.15))); } }
      if (e) ink(mid(sh, el, 0.55), cuff, rc - 0.9, rc - 1); // the end of the sleeve
      fill(sh, cuff, r, rc, two(T.jersey, f));
      fill(mid(sh, el, 0.53), cuff, rc, rc, two(T.trim === T.jersey ? T.num : T.trim, f));
      fill(sh, mid(sh, el, 0.46), r, rc + 0.1, two(T.jersey, f));
    }]);
  };
  if (e) parts.push([90, () => ink(hip[0], hip[1], seat, seat)]);
  leg(1, b[7], b[8]);
  leg(-1, b[9], b[10]);
  arm(1, b[3], b[4], b[11], b[14]);
  arm(-1, b[5], b[6], b[12], b[15]);

  // the body: the seat of his pants, then one shirt: broad over the pads, narrow at the waist
  const front = Math.sin(b[1]) * 6 * cs, jer = two(T.jersey);
  parts.push([front, () => {
    fill(hip[0], hip[1], seat, seat, pants);
    const tw = wide * Math.sin(b[17]), tc = wide * Math.cos(b[17]), S0 = at(sf + tw, tc, su - 2.6), S1 = at(sf - tw, -tc, su - 2.6), ws = 3 + big * 2.2, lo = lerp(hf, sf, 0.24), lu = lerp(hu, su, 0.24), W0 = at(lo, ws, lu), W1 = at(lo, -ws, lu), N0 = at(sf - 3, 0, su - 0.6), N1 = at(sf + 3, 0, su - 0.6), M = at(lerp(hf, sf, 0.62), 0, lerp(hu, su, 0.62));
    const rs = 5.6 + big * 0.9 - slim * 1.7, rw = 4.8 + big * 1.3 - slim * 0.9, rm = 6.6 + big * 2.2 - slim * 2;
    if (look.skirt) { // pleats, all the way round
      const pleats = Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * TAU + 0.2, c = Math.cos(a), s = Math.sin(a); return { i, p: at(hf + c * 2.6, s * 3.6, hu + 3.4), q: at(hf + c * 6.4, s * 7.6, hu - 8.6) }; }).sort((x, y) => y.q[2] - x.q[2]);
      for (const { p, q } of pleats) ink(p, q, 2.1, 2.4);
      for (const { i, p, q } of pleats) fill(p, q, 2.1, 2.4, two(i & 1 ? T.trim : T.jersey));
    }
    const shapes: [P3, P3, number, number][] = [[W0, S0, rw, rs], [W1, S1, rw, rs], [S0, S1, rs, rs], [N0, N1, 4.6 + big, 4.6 + big], [M, at(sf, 0, su - 3), rm, rm + 0.6], [W0, W1, rw, rw]];
    for (const q of shapes) ink(...q);
    const half = Math.abs(S0[0] - S1[0]) / 2 + rs, cx = (S0[0] + S1[0]) / 2, cy = (S0[1] + W0[1] + W1[1] + S1[1]) / 4, tall = Math.abs((W0[1] + W1[1]) / 2 - (S0[1] + S1[1]) / 2) / 2 + rs;
    const lit = [cx - half * 0.42, cy - tall * 0.3, half * 1.16, tall * 1.42]; // the light comes over his left shoulder
    for (const q of shapes) fill(q[0], q[1], q[2], q[3], jer, lit);
    if (look.stripes) for (let i = 0; i < 12; i++) { // a referee's shirt
      const a = (i / 12) * TAU, f = Math.cos(a) * 5.6, s = Math.sin(a), p = at(sf + f, s * (wide * 0.95), su - 2.6), q = at(lo + f, s * (ws + rw - 1), lu - 1);
      if (f * cs - s * 8 * sn < 0.5) fill(p, q, 0.95, 0.85, two('#2a2a3c'));
    }
    if (look.skirt) { // two stripes in a V across the top, front and back, and the band of the skirt
      const v = two(contrast(T.trim, T.jersey) > 1.6 ? T.trim : '#fbf8ef'), f = cs < 0 ? 5.4 : -5.4;
      for (const [u, w] of [[8, 1], [11, 0.75]] as const) for (const q of [-1, 1]) if (Math.abs(cs) > 0.3) fill(at(lerp(sf, hf, 0.4) + f, q * (rs + wide * 0.42), su - u + 3.4), at(lerp(sf, hf, 0.5) + f, 0, su - u - 1), w, w, v);
    }
    if (look.hat === 'shako') { const p = at(sf + 6, -wide * 0.6, su - 1), q = at(lo + 5.6, ws + 1.5, lu); if (cs < 0.35) fill(p, q, 1.3, 1.3, two('#fbf8ef')); } // the white belt across his coat
  }]);
  // his number lies on the shirt: it turns, leans and narrows with his back (or chest), and his arms go over it
  if (look.num !== null && b[1] <= 1.1 && k > 0.3) parts.push([front - 0.01, () => number(g, look.num!, two(T.num), jer, k, yaw - b[17] * 0.6, 11 + big * 2.6, (q) => at(lerp(hf, sf, q), 0, lerp(hu, su, q)))]);
  // the head turns on its own
  parts.push([-6, () => {
    const up = b[1] * 0.45 + b[2], h = at(sf + 2 + Math.sin(up) * 11, 0, su - 0.2 + Math.cos(up) * 11), hx = h[0], hy = h[1], hs = Math.sin(gaze), hc = Math.cos(gaze), shell = two(T.helmet), r = 8.3;
    const on = (f: number, s: number, u: number): P3 => { const away = f * hc - s * hs; return [hx + f * hs + s * hc, hy - u - away * 0.2, away]; };
    if (look.hat) { // no helmet
      const c = on(0.4, 0, -0.4), sk = two(SKIN[look.skin]), hair = two(look.mane ?? HAIR[look.skin]), front = clamp((0.75 - hc) / 0.6, 0, 1), cap = two(look.hat === 'shako' ? T.helmet : T.stripe), dome = (p: P3, q: P3, r0: number, r1: number, t: Two) => { ink(p, q, r0, r1); fill(p, q, r0, r1, t); };
      const girl = !!look.skirt, bow = two(look.poms ?? T.trim), sw = Math.sin(b[4] * 0.35) * 2;
      if (girl) { // long hair: a ponytail that swings out to the side, two pigtails, or down over her shoulders; and a big bow
        const strand = (...pts: [P3, number][]) => { for (let i = 1; i < pts.length; i++) ink(pts[i - 1][0], pts[i][0], pts[i - 1][1], pts[i][1]); for (let i = pts.length - 1; i > 0; i--) fill(pts[i - 1][0], pts[i][0], pts[i - 1][1], pts[i][1], hair); };
        const knot = (f: number, s: number, u: number, r: number) => { const o = on(f, s, u); for (const q of [-1, 1]) dome(o, on(f, s + q * r * 1.7, u + r * 0.7), r * 0.45, r, bow); fill(o, o, r * 0.5, r * 0.5, bow); };
        const mane = () => {
          if (look.hairdo === 'pigs') for (const q of [-1, 1]) { strand([on(-1.5, q * 5.6, 2.6), 2.4], [on(-2, q * 9.4 + sw * 0.4, 0.5), 3], [on(-2, q * 9.6 + sw, -7.5), 1.3]); knot(-1, q * 6.4, 3.4, 1.7); }
          else if (look.hairdo === 'down') { for (const q of [-1, 1]) strand([on(-2, q * 5, 2.4), 2.7], [on(-2.6, q * 7.4 + sw * 0.2, -4.5), 2.5], [on(-3, q * 7.8 + sw * 0.5, -11), 1.5]); if (hc > -0.2) strand([on(-3.5, 0, 0), 4.4], [on(-4, sw * 0.4, -10.5), 3.6]); }
          else strand([on(-4, 1.5, 6.6), 2.6], [on(-8, 6 + sw * 0.5, 6.4), 3.3], [on(-8.5, 9.5 + sw, 0), 3], [on(-8, 9 + sw * 1.4, -7), 1.2]);
          if (look.hairdo !== 'pigs') knot(-2, look.hairdo === 'down' ? 0 : 1.2, 8, 2.3);
        };
        if (hc < 0.2) mane(); else parts.push([-7, mane]);
      }
      // the skull with the hair on it, and the face: his jaw is his own, nothing grows around it
      const crown = on(-1.2, 0, 1.2), brow = on(2, 0, 0.2), chin = on(2.4, 0, -3.3), wide = lerp(0.55, 1, front), jw = girl ? 3.9 : 4.7, bw = girl ? 5.5 : 5.7;
      ink(crown, crown, 6.7, 6.7); if (front > 0) ink(brow, chin, bw * wide, jw * wide); else ink(c, c, 6.4, 6.4);
      fill(crown, crown, 6.7, 6.7, hair); if (front <= 0) fill(c, c, 6.4, 6.4, hair);
      if (front > 0) g.cel(brow[0], brow[1], chin[0], chin[1], bw * wide, jw * wide, sk[0], sk[1]);
      if (hc < 0.35) {
        for (const s of [2.4, -2.4]) {
          const q = on(6.2, s, -0.9); if (q[2] >= 1.4) continue;
          g.rect(q[0] - 0.9, q[1] - 1.2, 1.8, 2.5, EYE);
          if (girl) { const l = on(6.2, s * 1.42, 0.5); g.rect(Math.min(l[0], q[0]) - 0.9, q[1] - 1.7, Math.abs(l[0] - q[0]) + 1.8, 0.9, EYE); const r = on(5.6, s * 1.5, -3.1); if (hc < -0.3) g.rect(r[0] - 0.9, r[1] - 0.5, 1.8, 1, pack(shade(SKIN[look.skin], -0.12))); } // lashes, rosy cheeks
        }
        const m = on(6.2, 0, -4.5);
        if (hc < -0.2) { if (girl) { g.rect(m[0] - 2, m[1] - 0.6, 4, 1.1, pack('#ffffff')); g.rect(m[0] - 1.4, m[1] + 0.5, 2.8, 0.9, pack('#c4485c')); } else g.rect(m[0] - 1.7, m[1] - 0.4, 3.4, 1, pack(shade(SKIN[look.skin], -0.45))); } // a smile
      }
      if (look.hat === 'hair' && front > 0) { // over his forehead; hers swept to one side
        if (girl) { const p = on(3, -2.2, 4.8), l = on(2.4, -5, 2.4), r = on(2.6, 4.6, 3.4); fill(p, r, 2.7, 1.8, hair); fill(p, l, 2.6, 1.5, hair); }
        else fill(on(1.8, -3.2, 4.6), on(1.8, 3.2, 4.6), 2.9, 2.9, hair);
      }
      if (look.hat === 'cap') { dome(on(-1.6, 0, 4), on(1.6, 0, 4), 5.4, 5.4, cap); dome(on(5.2, 0, 2.4), on(9, 0, 1.6), 1.5, 1.3, cap); }
      if (look.hat === 'shako') {
        dome(on(1, 0, 19), on(1, 0, 25), 1.9, 1.3, two('#fbf8ef')); // the plume
        dome(on(0, 0, 6), on(0, 0, 14), 5.2, 5.9, cap);
        const a = on(0, -5.2, 5), b = on(0, 5.2, 5); g.cel(a[0], a[1], b[0], b[1], 1, 1, pack(shade(T.trim, 0.1)));
        dome(on(5.4, 0, 3), on(8, 0, 2.2), 1.2, 1.1, two('#2a2a3c'));
      }
      if (look.horn) { const a = on(7.5, 0, -3.4), m = on(17, 0, -1.6), z = on(20, 0, -1); dome(a, m, 1.1, 1.3, two('#ffcb2e')); dome(m, z, 1.6, 4.2, two('#ffcb2e')); if (hc < -0.2) g.cel(z[0], z[1], z[0], z[1], 2.6, 2.6, pack('#a8741c')); }
      return;
    }
    const crown = on(0, 0, 0.8), jaw = on(1.6, 0, -2.6); // the shell comes down over his ears and jaw
    ink(crown, crown, r, r); ink(jaw, jaw, r - 0.9, r - 0.9);
    const lit = [hx - 2.8, hy - 3, 9.6, 10];
    fill(jaw, jaw, r - 0.9, r - 0.9, shell, lit); fill(crown, crown, r, r, shell, lit);
    const line = (pts: P3[], seen: (p: P3) => boolean, w: number, c: number, grow = 0) => { let was: P3 | null = null; for (const p of pts) { const s = seen(p); if (s && was) g.cel(was[0], was[1], p[0], p[1], w, w, c, c, grow); was = s ? p : null; } };
    // the stripe runs over the top, front to back
    const arc: P3[] = [];
    for (let i = 0; i <= 12; i++) { const a = 0.7 + (i / 12) * 2.75; arc.push(on(Math.cos(a) * 7.8, 0, 0.8 + Math.sin(a) * 7.8)); }
    const stripe = two(T.stripe), over = (p: P3) => (hy - p[1]) * 0.45 - p[2] > -1.2;
    line(arc, over, 1.25, stripe[0]);
    if (k > 0.62) { const s = on(-1, 0, 0); g.cel(s[0] - 4.4, hy - 5.2, s[0] - 3.4, hy - 6, 0.9, 0.9, pack(shade(T.helmet, 0.42))); } // the shine
    if (hc >= 0.62) return; // facing away: no face
    const open = clamp((0.62 - hc) / 0.6, 0, 1), f = on(4.6, 0, -4.2), g0 = on(5.6, 0, -4.4), sk = two(SKIN[look.skin]), rw = (hc < -0.4 ? 5.3 : 4.6) * lerp(0.5, 1, open);
    g.cel(f[0] - rw * 0.2, f[1], f[0], f[1] - 3.4, rw * 0.95, rw * 0.8, EDGE, EDGE, e * 0.5); // the opening of the helmet
    g.cel(g0[0], g0[1] - 0.2, g0[0], g0[1] - 3.4, rw * 0.86, rw * 0.7, sk[1], sk[1]);
    g.cel(g0[0], g0[1], g0[0], g0[1] - 1.4, rw * 0.86, rw * 0.8, sk[0], sk[0]);
    if (open > 0.5) for (const s of [2.4, -2.4]) { const q = on(6.6, s, -0.9); if (q[2] < 1.4) g.rect(q[0] - 0.8, q[1] - 1.1, 1.7, 2.3, EYE); }
    // the cage: thin bars bowed around his jaw
    const bar = (u: number, w: number) => [-1, -0.7, -0.35, 0, 0.35, 0.7, 1].map((q) => on(9.2 - q * q * 3.8, q * w, u)), front = (p: P3) => p[2] < 2.4;
    if (k > 0.62) line(bar(-8.6, 5.4), front, 0.8, EDGE, 0.8);
    line(bar(-8.4, 5.4), front, 0.62, CAGE); line(bar(-4.9, 6.4), front, 0.62, CAGE);
    if (Math.abs(hs) > 0.35) for (const q of [-1, 1]) { const m0 = on(5.4, q * 6.4, -4.9), m1 = on(5.4, q * 5.4, -8.4); if (m0[2] < 0) g.cel(m0[0], m0[1], m1[0], m1[1], 0.62, 0.62, CAGE); }
  }]);
  parts.sort((p, q) => q[0] - p[0]);
  for (const p of parts) p[1]();
  if (e < 1.2) g.outline(EDGE);
}

/** The ball in the air: a little football pointing along (dx, dy), r half its length. */
/** The ball: long = how much of its length you see (0 = nose on: round), spin = how far it has turned around its nose. */
export function drawBall(g: Px, r: number, angle: number, long = 1, spin = 0): void {
  const x = g.ox, y = g.oy, l = Math.max(long, 0.12), dx = Math.cos(angle) * r * l, dy = -Math.sin(angle) * r * l;
  g.clear();
  g.zoom = 1;
  const e = clamp(r * 0.22, 1, 1.7);
  for (const [q, w] of [[0.55, 0.6], [1.1, 0.26]]) g.cel(x - dx * q, y - dy * q, x + dx * q, y + dy * q, r * w, r * w, EDGE, EDGE, e);
  for (const [q, w] of [[1.1, 0.26], [0.55, 0.6]]) g.cel(x - dx * q, y - dy * q, x + dx * q, y + dy * q, r * w, r * w, LEATHER[0], LEATHER[1]);
  const up = Math.sin(spin) * 0.34 * r, sx = Math.sin(angle) * up, sy = Math.cos(angle) * up; // the laces come round
  if (Math.cos(spin) > -0.2) g.cel(x - dx * 0.25 + sx, y - dy * 0.25 + sy, x + dx * 0.25 + sx, y + dy * 0.25 + sy, Math.max(0.5, r * 0.1), Math.max(0.5, r * 0.1), LACE);
}

export const turnTo = (a: number, b: number): number => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
