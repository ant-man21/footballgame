// The play log: what happened on your last plays, kept on this phone only (localStorage), so the owner can
// copy it (SETTINGS > COPY PLAY LOG) and paste it into a chat for a look at how the game plays for a real
// person: where throws miss, how open the receivers were, whether the picture agreed with the result, and how
// smoothly it ran. FLAG PLAY keeps a recording of that play (everybody's spots, ten times a second).
// scripts/playlog.cjs reads the text. It only looks at the game: it never changes a play.
import type { Game } from './game';
import { readReceiver } from './cpu';
import { CX, LOS_Y, YD } from './config';
import type { Actor } from './sim';
import { dist } from './util';

const KEY = 'footballgame.plays.v1', KEEP = 250, COPY = 100, TAPES = 5;
/** One play. Distances in yards, times in real seconds; u = across the field, d = downfield from the line. */
export const FIELDS = [
  'n', 'at', 'level', 'difficulty', 'speed', 'quarter', 'clock', 'down', 'toGo', 'ballOn', 'mine', 'play', 'flip', 'call', 'mode', // the situation (mine: you had the ball)
  'throwAt', 'pressured', 'aimU', 'aimD', 'toU', 'toD', 'target', 'leadU', 'leadD', 'slip', 'pull', 'held', // the throw (lead: aim minus the perfect spot for that man; slip: how far the aim moved in the last 0.1 s; pull: px)
  'open', 'best', 'bestOpen', // how open the target was (yards to spare), and the most open man
  'result', 'yards', 'td', 'why', 'whyYds', 'by', 'offD', 'defD', // the end (offD / defD: how far the receiver and the defender who could reach it were)
  'low', 'jump', // the picture: how low the ball got before the end, its biggest move in one frame
  'frames', 'gap', 'gap95', 'gapMax', 'late', 'work', 'work95', // ms between frames, and spent making them
  'flag', 'how', 'tip', // how it was caught when it wasn't in stride; off whose hands (tip, bobble, bat)
  'steer', 'moves', 'broke', // steer: how much of the run you steered him (0-1); with the ball: the moves he made (yours or his own), the tackles he got out of
  'pack', // the defense's personnel (dime / nickel / base / heavy)
  'camera', // the zoom setting
] as const;
type Field = typeof FIELDS[number];
type Row = Partial<Record<Field, number | string | null>>;
interface Tape { n: number; ids: string; s: string }
interface Saved { v: 1; next: number; rows: Row[]; tapes: Tape[] }

const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (a: number[], p: number) => (a.length ? r1([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]) : 0);
const U = (p: { x: number }) => (p.x - CX) / YD, D = (p: { y: number }) => (LOS_Y - p.y) / YD;
/** Two letters a number: eighths of a yard from -40 to 122. */
const code = (v: number) => Math.min(1295, Math.max(0, Math.round((v + 40) * 8))).toString(36).padStart(2, '0');

export class PlayLog {
  private data: Saved = { v: 1, next: 1, rows: [], tapes: [] };
  private row: Row | null = null; // the play that's on
  private tape: Tape | null = null; // the last play's recording
  private cast: Actor[] = [];
  private gaps: number[] = [];
  private works: number[] = [];
  private aims: { t: number; u: number; d: number }[] = [];
  private dragAt = 0;
  private pull = 0;
  private t = 0; // seconds into the play
  private sampled = -1;
  private ended = 0;
  private ran = 0; // frames with a runner, and frames you were steering him
  private steered = 0;
  private ball: { u: number; d: number; z: number } | null = null;

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
      if (s?.v === 1 && Array.isArray(s.rows) && Array.isArray(s.tapes)) this.data = s;
    } catch { /* private mode, or not ours */ }
  }

  get count(): number { return this.data.rows.length; }
  /** The play FLAG PLAY is about: the last one. */
  get last(): Row | null { return this.row ?? this.data.rows[this.data.rows.length - 1] ?? null; }

  /** After every frame: ms since the last one, and ms spent on this one. */
  tick(g: Game, gap: number, work: number): void {
    const s = g.sim, on = g.screen === 'play' || g.screen === 'banner', live = s.phase === 'live' || s.phase === 'air' || s.phase === 'run';
    if (g.autoplay || !on) { this.close(); return; }
    if (g.paused || g.pauseOpen) return;
    if (!this.row) {
      if (!live) return;
      this.start(g);
    }
    const row = this.row!, secs = Math.min(gap, 100) / 1000;
    if (s.phase === 'presnap') { this.close(); return; }
    this.t += secs;
    if (live && gap < 1000) { this.gaps.push(gap); this.works.push(work); }

    if (s.phase === 'live') { // the aim, until he lets it go
      const to = g.target();
      if (g.drag && !this.dragAt) this.dragAt = this.t;
      if (g.drag) this.pull = Math.hypot(g.drag.cur.x - g.drag.start.x, g.drag.cur.y - g.drag.start.y);
      if (to) { this.aims.push({ t: this.t, u: U(to), d: D(to) }); if (this.aims.length > 20) this.aims.shift(); }
    }
    if (s.ball && row.throwAt === undefined && s.phase !== 'live' && s.result !== 'run' && s.result !== 'sack') this.thrown(g, row);

    if (s.phase === 'run') { this.ran++; if (s.userControl) this.steered++; }

    // the ball as it's drawn
    const q = g.stage.ballNow();
    if (q && s.phase !== 'live') {
      if (this.ball) row.jump = Math.max(Number(row.jump ?? 0), r1(Math.hypot(q.u - this.ball.u, q.d - this.ball.d, q.z - this.ball.z)));
      if (s.phase === 'air' && s.ball && s.ball.t / s.ball.dur > 0.5) row.low = Math.min(Number(row.low ?? 99), r1(q.z));
    }
    this.ball = q;
    if (this.t - this.sampled >= 0.099) { this.sampled = this.t; this.record(g); }
    if (s.phase === 'done') {
      if (!this.ended) { this.ended = this.t; this.finish(g, row); }
      if (this.t - this.ended > 0.8) this.close();
    }
  }

  /** That play looked wrong: keep its recording. */
  flag(): void {
    const row = this.last;
    if (!row || row.flag) return;
    row.flag = 1;
    if (this.tape && this.tape.n === row.n && !this.data.tapes.includes(this.tape)) { this.data.tapes.push(this.tape); this.data.tapes = this.data.tapes.slice(-TAPES); }
    this.save();
  }

  /** The text to copy: the last plays and the recordings of the flagged ones. */
  text(g: Game): string {
    this.close();
    const f = document.getElementById('field') as HTMLCanvasElement | null, rows = this.data.rows.slice(-COPY);
    return JSON.stringify({
      game: 'footballgame plays', v: 1, build: __BUILD__, copied: new Date().toISOString(), settings: g.settings,
      screen: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, field: f && `${f.width}x${f.height}${g.stage.sparing ? ' sparing' : ''}`, device: navigator.userAgent },
      fields: FIELDS, rows: rows.map((r) => FIELDS.map((k) => r[k] ?? null)),
      tapes: this.data.tapes.filter((t) => rows.some((r) => r.n === t.n)),
    });
  }

  private start(g: Game): void {
    const m = g.match, s = g.sim, d = m.drive;
    this.row = {
      n: this.data.next++, at: Math.round(Date.now() / 1000), level: g.practice ? 'practice' : g.inCareer ? 'career' : g.level, difficulty: g.careerGame?.difficulty ?? g.settings.difficulty, speed: g.settings.speed, camera: g.settings.camera,
      quarter: m.quarter, clock: Math.round(m.clock), down: d.down, toGo: r1(d.toGo), ballOn: r1(d.ballOn), mine: g.onOffense ? 1 : 0, play: s.play.id, flip: s.mirror ? 1 : 0, call: s.call.id, mode: g.mode, pack: s.pack,
    };
    this.cast = s.actors.filter((a) => a === s.qb || a.job === 'route' || a.job === 'man' || a.job === 'zone' || a.user || s.play.run === 'hand'); // (a run: everybody)
    this.tape = { n: Number(this.row.n), ids: this.cast.map((a) => a.id).join(','), s: '' };
    this.gaps = []; this.works = []; this.aims = [];
    this.t = this.dragAt = this.pull = this.ended = this.ran = this.steered = 0;
    this.sampled = -1;
    this.ball = null;
  }

  private thrown(g: Game, row: Row): void {
    const s = g.sim, b = s.ball!, w = s.target, rel = this.aims[this.aims.length - 1], was = rel && this.aims.find((a) => rel.t - a.t <= 0.1);
    row.throwAt = r1(this.t); row.pressured = s.pressured ? 1 : 0;
    row.aimU = r1(U(b.aim)); row.aimD = r1(D(b.aim)); row.toU = r1(U(b.to)); row.toD = r1(D(b.to));
    if (rel && was) row.slip = r1(Math.hypot(rel.u - was.u, rel.d - was.d));
    if (this.dragAt) { row.pull = Math.round(this.pull); row.held = r1(this.t - this.dragAt); }
    const reads = s.receivers.map((r) => ({ r, open: r1(readReceiver(s, r).margin / YD) })).sort((x, y) => y.open - x.open);
    if (reads[0]) { row.best = reads[0].r.id; row.bestOpen = reads[0].open; }
    if (!w) return;
    const spot = s.routeAhead(w, b.dur - b.t);
    row.target = w.id; row.leadU = r1(U(b.aim) - U(spot)); row.leadD = r1(D(b.aim) - D(spot)); row.open = reads.find((x) => x.r === w)?.open ?? null;
  }

  private finish(g: Game, row: Row): void {
    const s = g.sim, c = s.landed;
    row.result = s.result; row.yards = r1(D({ y: s.spotY })); row.td = s.touchdown ? 1 : 0;
    if (s.how && s.how !== 'stride') row.how = s.mossed ? 'mossed' : s.how;
    if (s.ball?.tip) row.tip = s.ball.tip.kind;
    if (this.ran && g.onOffense) row.steer = r1(this.steered / this.ran);
    if (s.moves.length) row.moves = s.moves.join(' ');
    if (s.broken) row.broke = s.broken;
    if (s.miss) { row.why = s.miss.kind; row.whyYds = s.miss.yds; }
    if (s.ball?.carrier) row.by = s.ball.carrier.id;
    if (c?.off) row.offD = r1(c.offD / YD);
    if (c?.def) row.defD = r1(c.defD / YD);
    if (s.target && s.ball && s.result === 'inc') row.offD ??= r1(dist(s.target, s.ball.to) / YD);
    row.frames = this.gaps.length;
    row.gap = pct(this.gaps, 0.5); row.gap95 = pct(this.gaps, 0.95); row.gapMax = r1(Math.max(0, ...this.gaps)); row.late = this.gaps.filter((v) => v > 25).length;
    row.work = pct(this.works, 0.5); row.work95 = pct(this.works, 0.95);
  }

  /** Everybody's spot right now: phase, the ball as it's drawn, then u, d of each man in ids. */
  private record(g: Game): void {
    const s = g.sim, t = this.tape!, b = this.ball;
    if (t.s.length > 6000) return; // (a scramble that goes on forever)
    t.s += { presnap: 'p', live: 'l', air: 'a', run: 'r', done: 'd' }[s.phase] + (b ? code(b.u) + code(b.d) + code(b.z) : '......') + this.cast.map((a) => code(U(a)) + code(D(a))).join('');
  }

  private close(): void {
    const row = this.row;
    if (!row) return;
    this.row = null;
    if (!row.result) return; // (never finished: restarted, or out to the menu)
    this.data.rows.push(row);
    this.data.rows = this.data.rows.slice(-KEEP);
    this.save();
  }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* full, or private mode: the log only lives until the app closes */ }
  }
}
