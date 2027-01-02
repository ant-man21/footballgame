// The place the game is played: the field painted once from straight above (stage.ts lays it down
// in perspective a screen row at a time), and the fans, drawn once in a few sizes. All of it is
// painted when a game starts, so nothing has to be made during a play.
import { FINE } from './font';
import { SKIN } from './body';
import { Px, pack, shade, tone } from './px';
import { deltaE } from './sprites';
import { clamp } from './util';

export type Light = 'day' | 'sunset' | 'night';
/** What a stadium looks like: everything here is painted once and kept until it changes. */
export interface Theme {
  light: Light;
  snow: boolean;
  home: [string, string]; // the home school's colours: the crowd, the wall, the logo at midfield
  empty?: boolean; // practice: nobody in the stands
  split?: boolean; // neutral ground: half the crowd is theirs
  away: [string, string];
  signs: string[]; // on the wall
  logo: string | null; // letters at midfield
  big: boolean; // a college stadium: an upper deck
}

/** dim: how dark the stands are; tint: laid over everything. */
export const AIR: Record<Light, { sky: string[]; grass: [string, string]; dim: number; tint: string }> = {
  day: { sky: ['#1f78d8', '#2f97ea', '#5bb8f5', '#96dbfa', '#d9f4f8'], grass: ['#62bb58', '#56ad50'], dim: 0, tint: '' },
  sunset: { sky: ['#2d2263', '#6b3488', '#c44c80', '#f5785f', '#ffb45e', '#ffe08c'], grass: ['#6fb053', '#61a14c'], dim: -0.16, tint: 'rgba(255,120,70,0.13)' },
  night: { sky: ['#080c2a', '#0f1741', '#1d2a63', '#324384'], grass: ['#58b763', '#4ba85a'], dim: -0.36, tint: 'rgba(30,24,110,0.07)' },
};

export const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);

/** Pixel letters centred on x, u dots a dot. */
export function letters(g: Px, s: string, x: number, y: number, u: number, color: number): void {
  x = Math.round(x - ((s.length * 6 - 1) * u) / 2); y = Math.round(y);
  for (let i = 0; i < s.length; i++) {
    const b = FINE[s[i]] ?? FINE[' '];
    for (let k = 0; k < 35; k++) if (b[k] === '1' && x + (i * 6 + (k % 5)) * u >= 0) g.rect(x + (i * 6 + (k % 5)) * u, y + Math.floor(k / 5) * u, u, u, color);
  }
}

// ---------- the field, from above ----------
export const SIDE = 26.65; // yards from the middle to a sideline
const DOTS = 18;
export const HALF = 44; // dots a yard, and yards painted either side of the middle
const WHITE = '#fbf8ef';

/** A stretch of field between two yard lines, in several sizes (far away it is drawn from a smaller one). */
export interface Strip { from: number; to: number; sizes: { p: Px; across: number; along: number }[] }
type Box = (u: number, yard: number, w: number, h: number, f: string) => void;

/** The same picture x times narrower and y times shorter, its colours averaged so nothing drops out. */
function shrink(p: Px, x: number, y: number): Px {
  const n = new Px(Math.floor(p.w / x), Math.floor(p.h / y)), c = x * y;
  for (let j = 0; j < n.h; j++) {
    for (let i = 0; i < n.w; i++) {
      let a = 0, b = 0, g = 0;
      for (let v = 0; v < y; v++) for (let u = 0; u < x; u++) { const o = p.d[(j * y + v) * p.w + i * x + u]; a += o & 255; g += (o >> 8) & 255; b += (o >> 16) & 255; }
      n.d[j * n.w + i] = (0xff000000 | (b / c) << 16 | (g / c) << 8 | (a / c)) >>> 0;
    }
  }
  return n;
}

function strip(from: number, to: number, paint: (box: Box) => void): Strip {
  const p = new Px(HALF * 2 * DOTS, (to - from) * DOTS);
  paint((u, yard, w, h, f) => p.rect(Math.round((u + HALF) * DOTS), Math.round((to - yard - h) * DOTS), Math.max(1, Math.round(w * DOTS)), Math.max(1, Math.round(h * DOTS)), pack(f)));
  const sizes = [{ p, across: DOTS, along: DOTS }];
  for (const [x, y] of [[2, 2], [1, 2], [2, 2]]) { const q = sizes[sizes.length - 1]; sizes.push({ p: shrink(q.p, x, y), across: q.across / x, along: q.along / y }); }
  return { from, to, sizes };
}

/** Letters lying on the grass, dw by dh yards a dot, starting at (u, yard). */
function paintWord(box: Box, s: string, u: number, yard: number, dw: number, dh: number, f: string, grow = 0): void {
  for (let i = 0; i < s.length; i++) {
    const b = FINE[s[i]] ?? FINE[' '];
    for (let k = 0; k < 35; k++) if (b[k] === '1') box(u + (i * 6 + (k % 5)) * dw - grow, yard + (6 - Math.floor(k / 5)) * dh - grow, dw + 0.03 + grow * 2, dh + 0.03 + grow * 2, f);
  }
}

const grassOf = (t: Theme): [string, string] => (t.snow ? [shade(AIR[t.light].grass[0], 0.42), shade(AIR[t.light].grass[1], 0.36)] : AIR[t.light].grass);

function turf(box: Box, r: () => number, [a, b]: [string, string], from: number, to: number, snow: boolean): void {
  box(-HALF, from, HALF * 2, to - from, shade(b, -0.1));
  const n = Math.round((to - from) * 42);
  for (let i = 0; i < n; i++) {
    const q = r();
    box(-HALF + r() * HALF * 2, from + r() * (to - from), 0.2 + r() * 0.45, 0.08, q < 0.55 ? shade(b, -0.07) : q < 0.94 ? shade(a, 0.07) : shade(a, snow ? 0.6 : 0.16));
  }
}

/** Goal line to goal line. The yard lines themselves are drawn by the stage, so they stay sharp far away. */
export function paintField(t: Theme): Strip {
  const r = rng(5), [a, b] = grassOf(t);
  return strip(0, 100, (box) => {
    box(-HALF, 0, HALF * 2, 100, shade(b, -0.1));
    for (let y = 0; y < 100; y += 5) box(-SIDE, y, SIDE * 2, 5, (y / 5) & 1 ? a : b);
    for (let i = 0; i < 4200; i++) { // (a few blades here and there: the players have to stand out)
      const q = r();
      box(-HALF + r() * HALF * 2, r() * 100, 0.2 + r() * 0.45, 0.08, q < 0.55 ? shade(b, -0.07) : q < 0.94 ? shade(a, 0.07) : shade(a, t.snow ? 0.6 : 0.16));
    }
    if (!t.snow) for (let i = 0; i < 40; i++) box(-5 + r() * 10, r() * 100, 0.4 + r() * 0.6, 0.1, '#7fa350'); // worn between the hashes
    if (t.logo) { // the home team's letters at midfield
      const n = t.logo.length * 6 - 1, d = Math.min(1.5, 27 / n), u = (-n * d) / 2, ink = deltaE(t.home[0], a) > 28 ? t.home[0] : t.home[1];
      paintWord(box, t.logo, u, 50 - 3.5 * d, d, d, WHITE, 0.24);
      paintWord(box, t.logo, u, 50 - 3.5 * d, d, d, ink);
    }
    for (let y = 10; y < 100; y += 10) for (const u of [-19.6, 13.6]) paintWord(box, String(Math.min(y, 100 - y)), u, y - 1.9, 0.54, 0.54, WHITE);
    for (let y = 1; y < 100; y++) if (y % 5) for (const u of [-SIDE + 0.3, -7, 6.3, SIDE - 1]) box(u, y - 0.09, 0.7, 0.2, WHITE);
    for (const u of [-SIDE - 1.2, SIDE]) box(u, 0, 1.2, 100, WHITE);
  });
}

/** An end zone and the grass behind it: far (yards 100 to 118) or near (-18 to 0). */
export function paintEnd(t: Theme, name: string, color: string, far: boolean): Strip {
  const r = rng(far ? 7 : 8), y0 = far ? 100 : -10, from = far ? 100 : -18, to = far ? 118 : 0;
  return strip(from, to, (box) => {
    turf(box, r, grassOf(t), from, to, t.snow);
    box(-SIDE, y0, SIDE * 2, 10, color);
    for (let i = 0; i < 420; i++) box(-SIDE + r() * SIDE * 2, y0 + r() * 9.8, 0.35, 0.09, t.snow && r() < 0.3 ? '#e8edf2' : shade(color, r() < 0.5 ? 0.07 : -0.09));
    const n = name.length * 6 - 1, d = Math.min(1.5, 47 / n), h = clamp(d * 0.9, 0.7, 1.05);
    paintWord(box, name, (-n * d) / 2, y0 + 5 - 3.5 * h, d, h, WHITE);
    for (const u of [-SIDE - 1.2, SIDE]) box(u, y0, 1.2, 10, WHITE);
    box(-SIDE - 1.2, far ? 110 : -11.2, SIDE * 2 + 2.4, 1.2, WHITE);
  });
}

// ---------- the field, for the sideline camera ----------
/** The whole field lying on its side: columns run along it (from SIDE_X0 yards on), rows across it, the far side first. Three sizes: it's seen flatter far away. */
export interface SideField { sizes: { p: Px; along: number; across: number }[] }
export const SIDE_X0 = -26, SIDE_X1 = 126, SIDE_F = 38;
/** left, right: the end zones as the camera sees them (goal lines at 0 and 100). */
export function paintSide(t: Theme, left: { name: string; color: string }, right: { name: string; color: string }): SideField {
  const r = rng(9), [a, b] = grassOf(t), p = new Px((SIDE_X1 - SIDE_X0) * DOTS, SIDE_F * 2 * DOTS);
  // x: yards along the field, f: yards away from the middle
  const box = (x: number, f: number, w: number, h: number, c: string) => p.rect(Math.round((x - SIDE_X0) * DOTS), Math.round((SIDE_F - f - h) * DOTS), Math.max(1, Math.round(w * DOTS)), Math.max(1, Math.round(h * DOTS)), pack(c));
  box(SIDE_X0, -SIDE_F, SIDE_X1 - SIDE_X0, SIDE_F * 2, shade(b, -0.1));
  for (let x = 0; x < 100; x += 5) box(x, -SIDE, 5, SIDE * 2, (x / 5) & 1 ? a : b);
  for (let i = 0; i < 4600; i++) { const q = r(); box(SIDE_X0 + r() * (SIDE_X1 - SIDE_X0), -SIDE_F + r() * SIDE_F * 2, 0.2 + r() * 0.5, 0.1, q < 0.55 ? shade(b, -0.07) : q < 0.94 ? shade(a, 0.07) : shade(a, t.snow ? 0.6 : 0.16)); }
  const word = (s: string, x: number, f: number, dw: number, dh: number, c: string, grow = 0) => { for (let i = 0; i < s.length; i++) { const g = FINE[s[i]] ?? FINE[' ']; for (let k = 0; k < 35; k++) if (g[k] === '1') box(x + (i * 6 + (k % 5)) * dw - grow, f + (6 - Math.floor(k / 5)) * dh - grow, dw + 0.03 + grow * 2, dh + 0.03 + grow * 2, c); } };
  if (t.logo) {
    const n = t.logo.length * 6 - 1, d = Math.min(1.5, 24 / n), ink = deltaE(t.home[0], a) > 28 ? t.home[0] : t.home[1];
    word(t.logo, 50 - (n * d) / 2, -4.6 * d, d, d * 1.3, WHITE, 0.24);
    word(t.logo, 50 - (n * d) / 2, -4.6 * d, d, d * 1.3, ink);
  }
  for (let x = 10; x < 100; x += 10) { const s = String(Math.min(x, 100 - x)); for (const f of [-20.4, 14.6]) { word(s[0], x - 3.05, f, 0.46, 0.72, WHITE); word(s[1], x + 0.75, f, 0.46, 0.72, WHITE); } } // a digit either side of the line
  for (let x = 1; x < 100; x++) if (x % 5) for (const f of [-SIDE + 0.3, -7, 6.3, SIDE - 1]) box(x - 0.09, f, 0.2, 0.7, WHITE);
  for (const [z, x0, out] of [[left, -10, -1], [right, 100, 1]] as const) { // the end zones, their names read from inside the field
    box(x0, -SIDE, 10, SIDE * 2, z.color);
    for (let i = 0; i < 420; i++) box(x0 + r() * 9.8, -SIDE + r() * (SIDE * 2 - 0.4), 0.35, 0.12, t.snow && r() < 0.3 ? '#e8edf2' : shade(z.color, r() < 0.5 ? 0.07 : -0.09));
    const n = z.name.length * 6 - 1, d = Math.min(1.5, 47 / n), h = clamp(d * 0.9, 0.7, 1.05), mid = x0 + 5;
    for (let i = 0; i < z.name.length; i++) {
      const g = FINE[z.name[i]] ?? FINE[' '];
      for (let k = 0; k < 35; k++) if (g[k] === '1') { const col = i * 6 + (k % 5), row = Math.floor(k / 5); box(out > 0 ? mid + (2.5 - row) * h : mid + (row - 3.5) * h, out > 0 ? (n * d) / 2 - (col + 1) * d : -(n * d) / 2 + col * d, h + 0.03, d + 0.03, WHITE); }
    }
  }
  box(-11.2, -SIDE - 1.2, 122.4, 1.2, WHITE); box(-11.2, SIDE, 122.4, 1.2, WHITE); box(-11.2, -SIDE, 1.2, SIDE * 2, WHITE); box(110, -SIDE, 1.2, SIDE * 2, WHITE);
  const sizes = [{ p, along: DOTS, across: DOTS }];
  for (let i = 0; i < 2; i++) { const q = sizes[sizes.length - 1]; sizes.push({ p: shrink(q.p, 1, 2), along: q.along, across: q.across / 2 }); }
  return { sizes };
}

// ---------- the crowd ----------
const HAIR = ['#2b1a26', '#5a3420', '#f3cf6b', '#a8452e', '#1c1420'];
/** How big a fan can be drawn (1 = 12.4 dots a yard). */
export const FAN_SIZES = [1, 0.7, 0.48, 0.33];
export const FAN_DOTS = 12.4;
const FAN = 44; // a fan's cell

/** One fan, about 14 by 30 dots at size 1, his face at (x, y). */
function fan(g: Px, x: number, y: number, r: () => number, dim: number, k: number, tops: string[], flag: [string, string]): void {
  const pick = (l: string[]) => l[Math.floor(r() * l.length)];
  const sk = tone(shade(pick(SKIN), dim), 0.7), top = tone(shade(pick(tops), dim), 0.7), hr = pack(shade(pick(HAIR), dim)), up = r();
  g.oval(x, y + 11 * k, 5.6 * k, 8 * k, top);
  g.oval(x, y, 3.8 * k, 4.3 * k, sk);
  g.oval(x - 0.5 * k, y - 2.2 * k, 4.1 * k, 2.8 * k, [hr, hr, hr]);
  if (up < 0.24) { // an arm up, some with a flag, some with both
    g.limb(x + 4 * k, y + 8 * k, x + 7 * k, y - 6 * k, 1.5 * k, 1.3 * k, sk);
    if (up < 0.08) { g.rect(x + 3 * k, y - 13 * k, 9 * k, 6 * k, pack(shade(flag[0], dim))); g.rect(x + 3 * k, y - 11 * k, 9 * k, 2 * k, pack(shade(flag[1], dim))); }
    else if (up < 0.15) g.limb(x - 4 * k, y + 8 * k, x - 7 * k, y - 6 * k, 1.5 * k, 1.3 * k, sk);
  } else if (up < 0.4) g.rect(x - 4 * k, y - 4 * k, 8 * k, 2 * k, pack(shade(up < 0.33 ? flag[0] : '#ffffff', dim))); // a cap
}

export class Fans {
  readonly tops: string[];
  private theirs: string[]; // on neutral ground
  readonly dim: number;
  /** Rows behind an end zone, by row and size: two halves that jump in turn. 560 x 44 dots at size 1. All painted up front: never during a play. */
  readonly rows: Px[][][];
  /** Single fans for the side stands: 14 of them in each size, his face at (20, 18). */
  readonly singles: Px[][];
  constructor(readonly t: Theme) {
    const [h0, h1] = t.home;
    this.tops = [h0, h0, h0, h0, h1, h1, t.away[0], '#c9d0e2', '#f2f0ea', '#4a5378', shade(h0, 0.3), shade(h0, -0.3)];
    this.dim = AIR[t.light].dim;
    const [a0, a1] = t.away;
    this.theirs = t.split ? [a0, a0, a0, a0, a1, a1, a0, '#c9d0e2', '#f2f0ea', '#4a5378', shade(a0, 0.3), shade(a0, -0.3)] : this.tops;
    const r = rng(23);
    this.singles = FAN_SIZES.map((f) => Array.from({ length: 14 }, (_, i) => { const p = new Px(FAN, FAN), away = t.split && i % 2; if (!t.empty || i === 3) fan(p, 20, 18, r, this.dim - 0.16, 1.1 * f, away ? this.theirs : this.tops, away ? t.away : t.home); return p; }));
    this.rows = Array.from({ length: ROWS }, (_, i) => FAN_SIZES.map((f) => this.row(i, f)));
  }
  private row(i: number, f: number): Px[] {
    const r = rng(11 + i * 31), pics = [0, 1].map(() => new Px(Math.ceil(560 * f), Math.ceil(FAN * f)));
    let x = 8;
    for (let n = 0; x < 552; n++) { const away = this.t.split && x > 280; if (!this.t.empty || (n * 7 + i * 5) % 31 === 3) fan(pics[n & 1], x * f, 20 * f + r() * 2 * f, r, this.dim - 0.14 - i * 0.012, 1.1 * f, away ? this.theirs : this.tops, away ? this.t.away : this.t.home); x += 12 + r() * 3.8; }
    return pics;
  }
}
/** Rows of fans in the stands. */
export const ROWS = 19;

/** A soft dithered sky. */
export function paintSky(w: number, h: number, light: Light): Px {
  const p = new Px(Math.round(w), Math.round(h)), stops = AIR[light].sky.map(pack), bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < p.h; y++) {
    const f = (y / p.h) * (stops.length - 1), k = Math.floor(f), t = clamp((f - k) * 1.6 - 0.3, 0, 1);
    for (let x = 0; x < p.w; x++) p.d[y * p.w + x] = stops[Math.min(stops.length - 1, k + (t > (bayer[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0))];
  }
  return p;
}
