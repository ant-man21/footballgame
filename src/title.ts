// The title screen: a game is on. Two schools play real plays beside the field (highlights.ts, over and over) behind
// the name and the buttons.
import type { Theme } from './arena';
import type { PlayLine } from './career/quicksim';
import { C } from './config';
import { type Acting, Clip, PACE, type Teams } from './highlights';
import type { Shot } from './stage';
import type { Sideline, Zone } from './sideline';
import type { TeamColor } from './sprites';
import { fontOf, widthOf } from './type';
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
/** FOOT over BALL, leaning forward: gold letters with a red side and an ink line. size: how high a line's letters are. */
export function drawLogo(ctx: CanvasRenderingContext2D, mid: number, y: number, size: number): void {
  const style = { size, face: 'show' as const }, gap = size * 1.13, deep = size * 0.1, k = 1.06, w = [widthOf('FOOT', style) * k, widthOf('BALL', style) * k], lean = size * 0.1;
  ctx.save();
  ctx.font = fontOf('show', size); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  const each = (dx: number, dy: number, draw: (t: string) => void) => ['FOOT', 'BALL'].forEach((t, i) => { ctx.save(); ctx.translate(mid - w[i] / 2 + (i ? -lean : lean) + dx, y + size + i * gap + dy); ctx.scale(k, 1); draw(t); ctx.restore(); });
  ctx.strokeStyle = '#0b0c12'; ctx.lineWidth = size * 0.26;
  for (const d of [0, deep * 0.5, deep]) each(0, d, (t) => ctx.strokeText(t, 0, 0));
  ctx.fillStyle = '#c42f3b'; ctx.strokeStyle = '#c42f3b'; ctx.lineWidth = size * 0.04;
  for (let d = 1; d > 0; d -= 0.2) each(0, deep * d, (t) => { ctx.fillText(t, 0, 0); ctx.strokeText(t, 0, 0); });
  const gold = ctx.createLinearGradient(0, -size, 0, 0);
  gold.addColorStop(0, '#fff0a8'); gold.addColorStop(0.16, '#ffdb4a'); gold.addColorStop(0.56, '#ffcf33'); gold.addColorStop(0.58, '#ffae28'); gold.addColorStop(1, '#ff9d1f');
  ctx.fillStyle = gold; ctx.strokeStyle = gold;
  each(0, 0, (t) => { ctx.fillText(t, 0, 0); ctx.strokeText(t, 0, 0); });
  ctx.restore();
}

const GROUND = '16,18,24';
/** What the buttons lie on, with a slanted edge: along the left of a wide screen, along the bottom of a tall one. dark: how much of the picture is still dark. */
export function titlePlate(ctx: CanvasRenderingContext2D, v: View, dark: number, edge: number): void {
  const top = -v.top, bottom = v.h + v.below, x0 = -v.before, W = v.w + v.before + v.after;
  bar.color = `rgb(${GROUND})`;
  if (dark > 0) { ctx.fillStyle = `rgba(${GROUND},${dark.toFixed(2)})`; ctx.fillRect(x0, top, W, bottom - top); }
  if (!v.landscape) { const g = ctx.createLinearGradient(0, top, 0, top + 130); g.addColorStop(0, `rgba(${GROUND},0.92)`); g.addColorStop(1, `rgba(${GROUND},0)`); ctx.fillStyle = g; ctx.fillRect(0, top, v.w, 130); } // (darker toward the top, behind the name)
  const strip = (from: number, color: string) => {
    ctx.fillStyle = color; ctx.beginPath();
    if (v.landscape) { ctx.moveTo(x0, top); ctx.lineTo(edge + 26 - from, top); ctx.lineTo(edge - 8 - from, bottom); ctx.lineTo(x0, bottom); }
    else { ctx.moveTo(0, edge + 16 + from); ctx.lineTo(v.w, edge + from); ctx.lineTo(v.w, bottom); ctx.lineTo(0, bottom); }
    ctx.fill();
  };
  strip(0, C.yellow); strip(2.5, `rgb(${GROUND})`);
}
