// The title screen: a game is on. Two schools play real plays beside the field (highlights.ts, over and over) behind
// the name and the buttons.
import type { Theme } from './arena';
import type { PlayLine } from './career/quicksim';
import { C } from './config';
import { type Acting, Clip, PACE, type Teams } from './highlights';
import type { Shot } from './stage';
import type { Sideline, Zone } from './sideline';
import type { TeamColor } from './sprites';
import { HD } from './hd';
import { bar } from './ui/kit';
import type { View } from './view';

export interface TitleGame { teams: Teams; kits: { off: TeamColor; def: TeamColor }; theme: Theme; own: Zone; goal: Zone }

const HOLD = 1.9, SET = 0.9; // seconds: after the whistle, before the snap
const at = (kind: PlayLine['kind'], ballOn: number, yards: number, td = false): PlayLine => ({
  team: 'you', quarter: 1, clock: 100, ot: 0, score: { you: 0, cpu: 0 }, ballOn, down: 1, toGo: 10, isTry: false, kind, yards, td, first: yards >= 10, good: false,
});
/** Plays worth watching. */
const PLAYS: PlayLine[] = [at('catch', 34, 22), at('run', 46, 14), at('catch', 72, 28, true), at('int', 40, 0), at('catch', 45, 31), at('run', 84, 16, true), at('catch', 58, 12), at('sack', 50, -7), at('catch', 80, 20, true)];

export class TitleShow {
  private n = Math.floor(Math.random() * PLAYS.length);
  private clip: Clip;
  private acting: Acting | null = null;
  private t = 0;
  private owed = 0;
  private snapped = false;
  private doneAt = 0;
  private fresh = false; // a new play: the camera jumps to it
  age = 0;

  constructor(readonly game: TitleGame) { this.clip = this.look(); }
  private look(): Clip { this.n = (this.n + 1) % PLAYS.length; return new Clip(PLAYS[this.n], this.game.teams, 0); }
  get on(): boolean { return !!this.acting; }

  update(dt: number): void {
    this.age += dt;
    this.t += dt;
    const a = this.acting;
    if (!this.clip.ready && this.age > 0.15) this.clip.work(a ? 2 : 7); // (looks for the next play a little every frame)
    if (!a || (a.done && this.t - this.doneAt > HOLD)) {
      if (!this.clip.ready) return;
      const next = this.clip.play();
      this.clip = this.look();
      if (!next) return;
      this.acting = next; this.fresh = true; this.snapped = false; this.t = this.owed = this.doneAt = 0;
      return;
    }
    if (!this.snapped) { if (this.t < SET) return; this.snapped = true; a.snap(); }
    this.owed += dt;
    while (this.owed > (1 / 60) * 0.7 && !a.done) { this.owed -= 1 / 60; a.step(); }
    if (a.done && !this.doneAt) this.doneAt = this.t;
  }

  /** How much of the picture is still dark: it fades in, and from one play to the next. */
  get dark(): number { const a = this.acting; if (!a) return 1; const out = a.done ? Math.max(0, (this.t - this.doneAt - HOLD + 0.3) / 0.3) : 0; return Math.min(1, Math.max(0, 1 - this.t / 0.4, out)); }

  draw(side: Sideline, field: CanvasRenderingContext2D, v: View, clock: number): void {
    const a = this.acting, { kits, theme, own, goal } = this.game;
    if (!a) return;
    side.way = 1;
    side.aside = v.landscape ? 7.5 : 0; // the buttons are on the left: the play goes on to the right of them
    side.low = v.landscape ? 0.6 : 0.47;
    side.closer = v.landscape ? 1 : 1.25;
    if (this.fresh) { this.fresh = false; side.cut(a.sim); }
    const { line } = a, shot: Shot = {
      clock: clock * PACE, still: false, sim: a.sim, players: true, onOffense: false, ballOn: line.ballOn, lineToGain: line.ballOn + line.toGo, offKit: kits.off, defKit: kits.def, theme,
      zones: { far: goal, near: own }, hype: a.done ? (line.td ? 0.8 : 0.45) : a.secs > 0.8 ? 0.35 : 0.12, windup: !!a.qb?.windup, aim: null, eyes: null, party: false,
    };
    side.draw(field, shot);
    side.aside = 0; side.low = null; side.closer = 1;
  }
}

// ---------- the name ----------
const LETTERS: Record<string, string[]> = {
  F: ['#########', '#########', '###......', '###......', '#######..', '#######..', '###......', '###......', '###......', '###......'],
  O: ['.#######.', '#########', '###...###', '###...###', '###...###', '###...###', '###...###', '###...###', '#########', '.#######.'],
  T: ['#########', '#########', '...###...', '...###...', '...###...', '...###...', '...###...', '...###...', '...###...', '...###...'],
  B: ['########.', '#########', '###...###', '###...###', '########.', '########.', '###...###', '###...###', '#########', '########.'],
  A: ['..#####..', '.#######.', '####.####', '###...###', '###...###', '#########', '#########', '###...###', '###...###', '###...###'],
  L: ['###......', '###......', '###......', '###......', '###......', '###......', '###......', '###......', '#########', '#########'],
};
const pictures = new Map<number, HTMLCanvasElement>();
export const LOGO = { w: 41, h: 23 }; // in cells
/** FOOT over BALL, leaning forward: gold letters with a red side and an ink line, on the fine pixel grid. */
function picture(cell: number): HTMLCanvasElement {
  const have = pictures.get(cell);
  if (have) return have;
  const c = document.createElement('canvas'), q = cell * HD, x = c.getContext('2d')!, pad = q * 2;
  c.width = q * 45 + pad * 2; c.height = q * 23 + pad * 2;
  const each = (dx: number, dy: number, grow: number, color: (row: number) => string) => {
    ['FOOT', 'BALL'].forEach((word, line) => [...word].forEach((ch, i) => LETTERS[ch].forEach((bits, row) => {
      const y = line * 11 + row, lean = Math.round((22 - y) * q * 0.16);
      x.fillStyle = color(row);
      for (let k = 0; k < 9; k++) if (bits[k] === '#') x.fillRect(pad + (i * 10 + k) * q + lean + dx - grow, pad + y * q + dy - grow, q + grow * 2, q + grow * 2);
    })));
  };
  const line = Math.round(q * 0.62), deep = Math.round(q * 1.1);
  for (let d = 0; d <= deep; d += Math.max(1, q >> 2)) each(0, d, line, () => '#1a1230'); // the ink line, around the letters and their sides
  for (let d = deep; d > 0; d--) each(0, d, 0, () => '#c8323c');
  each(0, 0, 0, (row) => (row < 1 ? '#fff3b0' : row < 5 ? '#ffd83d' : '#ffb02e'));
  pictures.set(cell, c);
  return c;
}
export function drawLogo(ctx: CanvasRenderingContext2D, mid: number, y: number, cell: number): void {
  const p = picture(cell), w = p.width / HD, h = p.height / HD;
  ctx.drawImage(p, Math.round(mid - w / 2), Math.round(y - cell * 2), w, h);
}

/** The dark plate the buttons are on, with a slanted edge and two stripes: along the left of a wide screen, along the bottom of a tall one. */
export function titlePlate(ctx: CanvasRenderingContext2D, v: View, dark: number, edge: number): void {
  const top = -v.top, bottom = v.h + v.below, x0 = -v.before, W = v.w + v.before + v.after;
  bar.color = '#0e122a';
  if (dark > 0) { ctx.fillStyle = `rgba(14,18,42,${dark.toFixed(2)})`; ctx.fillRect(x0, top, W, bottom - top); }
  if (!v.landscape) for (let i = 0; i < 24; i++) { ctx.fillStyle = `rgba(14,18,42,${(0.85 * (1 - i / 24)).toFixed(2)})`; ctx.fillRect(0, top + i * 5, v.w, 5); } // (darker toward the top, behind the name)
  const strip = (from: number, color: string) => {
    ctx.fillStyle = color; ctx.beginPath();
    if (v.landscape) { ctx.moveTo(x0, top); ctx.lineTo(edge + 26 - from, top); ctx.lineTo(edge - 8 - from, bottom); ctx.lineTo(x0, bottom); }
    else { ctx.moveTo(0, edge + 16 + from); ctx.lineTo(v.w, edge + from); ctx.lineTo(v.w, bottom); ctx.lineTo(0, bottom); }
    ctx.fill();
  };
  strip(-9, 'rgba(10,14,34,0.5)'); strip(0, C.red); strip(3, C.yellow); strip(6, '#141a35');
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    if (v.landscape) { const x = x0 + i * 48 - 20; ctx.moveTo(x + 34, top); ctx.lineTo(x + 54, top); ctx.lineTo(x + 20, bottom); ctx.lineTo(x, bottom); }
    else { const y = edge + 40 + i * 44; ctx.moveTo(0, y + 16); ctx.lineTo(v.w, y); ctx.lineTo(v.w, y + 20); ctx.lineTo(0, y + 36); }
    ctx.fill();
  }
}
