// Highlights of a drive that was simulated. Each play worth showing is acted out by the real engine: it runs that
// kind of play over and over (unseen, a little work every frame) with a different seed until one comes out like
// the simulated one, then plays that seed again for the camera. So everything you see is a real play, and what it
// gains is what the drive says it gained.
import type { PlayLine } from './career/quicksim';
import { Rng } from './career/rng';
import { LOS_Y, TIME_SCALE, YD } from './config';
import { CpuQb, callPlay } from './cpu';
import { Drive } from './drive';
import type { Play } from './playbook/plays';
import type { Roster } from './ratings';
import { Sim } from './sim';
import { clamp } from './util';

export interface Teams { off: Roster; def: Roster }
/** A play that can be run again and again and always goes the same way. */
interface Take { seed: number; play: Play; mirror: boolean; ballX: number; script: NonNullable<Sim['script']> | null; off: number }

/** Plays you watch go at the speed of real football: from beside the field, up close, the game's own pace is a blur. */
export const PACE = 1 / TIME_SCALE;
const FRAME = 1 / 60, LONGEST = 12; // seconds a play may take
const real = Math.random;
/** Runs f with the dice loaded: every random number in it comes from rng. */
function loaded<T>(rng: Rng, f: () => T): T { Math.random = () => rng.next(); try { return f(); } finally { Math.random = real; } }

/** One play being acted out, a frame at a time. */
export class Acting {
  readonly sim: Sim;
  qb: CpuQb | null = null;
  secs = 0;
  private rng: Rng;
  private legs = 1; // a long one: the defense a step slow, until he gets to where he's brought down
  constructor(readonly take: Take, readonly line: PlayLine, teams: Teams) {
    this.rng = new Rng(take.seed);
    this.sim = loaded(this.rng, () => {
      const sim = new Sim();
      sim.reset(take.play, LOS_Y - (100 - line.ballOn) * YD, { teams, cpuTeam: null, ballX: take.ballX, mirror: take.mirror });
      sim.script = take.script;
      return sim;
    });
  }
  snap(): void { loaded(this.rng, () => { this.sim.snap(); if (this.line.kind !== 'sack') this.qb = new CpuQb(this.sim); }); }
  get done(): boolean { return this.sim.phase === 'done'; }
  /** It's about to be caught (or not), on a play that's worth a closer look. */
  get slow(): boolean { const b = this.sim.ball; return this.sim.phase === 'air' && !!b && (b.dur - b.t) / TIME_SCALE < 0.4 && (this.line.td || this.line.kind === 'int' || this.line.yards >= 20); }
  step(): void {
    const { sim } = this, dt = this.slow ? (FRAME * PACE) / 2 : FRAME * PACE;
    this.secs += FRAME;
    const c = sim.carrier, far = this.take.script?.yards ?? 0;
    if (far >= 14 && c && sim.phase === 'run') {
      const near = (LOS_Y - c.y) / YD > far - 7, want = near ? 1.1 : 0.88;
      if (want !== this.legs) { for (const d of sim.defense) d.speed *= want / this.legs; if (near) c.speed *= 0.86; this.legs = want; }
    }
    loaded(this.rng, () => {
      sim.update(dt);
      if (this.qb && sim.phase === 'live') { const to = this.qb.update(sim); if (to) sim.throwTo(to); }
    });
  }
  get yards(): number { return (LOS_Y - this.sim.spotY) / YD; }
}

const ROOM = 0.8; // yards it may be off and nobody can tell

/** How far this acting is from what happened (0 = the same, Infinity = something else). */
function miss(a: Acting): number {
  const { sim, line } = a;
  if (sim.result !== line.kind || sim.touchdown !== line.td || (line.kind === 'run' && !sim.handed)) return Infinity;
  if (line.kind === 'inc') return sim.ball?.tip ? 2 : 0;
  return line.td ? Math.max(0, sim.broken - 3) : Math.max(0, Math.abs(a.yards - line.yards) - ROOM) + Math.max(0, sim.broken - 3) * 0.6;
}

/** A play of the drive on its way to the screen: looks for a take that fits. */
export class Clip {
  take: Take | null = null;
  tries = 0;
  private best = Infinity;
  private cur: Acting | null = null;
  constructor(readonly line: PlayLine, private teams: Teams, readonly ballX: number) {}
  /** Good enough to show; or it looked long enough. */
  get ready(): boolean { return this.best === 0 || (this.tries >= 60 && !!this.take) || this.tries >= 140; }
  /** Looks on for so many milliseconds. */
  work(ms: number): void {
    const until = performance.now() + ms;
    while (!this.ready && performance.now() < until) {
      if (!this.cur) { this.cur = new Acting(this.idea(), this.line, this.teams); this.cur.snap(); }
      const a = this.cur;
      for (let i = 0; i < 12 && !a.done; i++) a.step();
      if (!a.done && a.secs < LONGEST && !(a.sim.phase === 'run' && this.line.kind === 'inc')) continue;
      const off = a.done ? miss(a) : Infinity;
      if (off < this.best) { this.best = off; this.take = { ...a.take, off }; }
      this.tries++;
      this.cur = null;
    }
  }
  /** Something to try: a play of that kind; after a while with a nudge toward how it has to end. */
  private idea(): Take {
    const { line } = this, d = Object.assign(new Drive(), { ballOn: line.ballOn, down: line.down, toGo: line.toGo, ballX: this.ballX }), run = line.kind === 'run';
    let play = callPlay(d);
    for (let i = 0; i < 80 && ((play.run === 'hand') !== run || (!!play.run && !run) || (line.kind === 'sack' && !!play.screen)); i++) play = callPlay(d);
    const nudged = this.tries >= 8, end = line.kind === 'catch' || line.kind === 'int' || line.kind === 'inc' ? line.kind : undefined;
    return {
      seed: (real() * 2 ** 31) | 0, play, mirror: this.ballX > 0.5 !== real() < 0.15, ballX: this.ballX, off: Infinity,
      script: nudged || line.kind === 'int' ? { end, yards: run || line.kind === 'catch' ? (line.td ? 200 : line.yards) : undefined } : null,
    };
  }
  /** The take, from the top. */
  play(): Acting | null { return this.take && new Acting(this.take, this.line, this.teams); }
}

/** The plays worth showing, in the order they happened: scores, turnovers, big gains, sacks, the stop that ended it. */
export function pickPlays(log: PlayLine[], most = 3): PlayLine[] {
  const plays = log.filter((l) => l.kind !== 'punt' && l.kind !== 'fg' && !l.isTry), last = plays[plays.length - 1];
  const worth = (l: PlayLine) => (l.td ? 100 : 0) + (l.kind === 'int' ? 90 : 0) + (l.kind === 'sack' ? 45 : 0) + (l.kind === 'run' || l.kind === 'catch' ? clamp(l.yards, 0, 60) * 1.6 : 0)
    + (l.first && l.down >= 3 ? 16 : 0) + (l.kind === 'run' && l.yards < -0.5 ? 26 : 0) + (l === last && !l.first && l.down >= 3 ? 34 : 0) + (l === last && l.down === 4 ? 30 : 0);
  const best = plays.map((l) => ({ l, w: worth(l) })).filter((q) => q.w >= 18).sort((p, q) => q.w - p.w).slice(0, most).map((q) => q.l);
  if (!best.length && last) best.push(last);
  return plays.filter((l) => best.includes(l));
}
