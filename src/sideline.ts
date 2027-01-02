// The other camera: beside the field and low, looking across it, like the concept the owner liked
// (docs/concept). It's for watching, not for playing: the opposition's drive, the pregame show, halftime and the
// title. The players, their moves, the ball and the stadium are the stage's own; only the way you look at them changes.
import { AIR, ROWS, SIDE, SIDE_F, SIDE_X0, type SideField, type Theme, paintSide, paintSky } from './arena';
import { type Bones, type Hold, type Look, POSES, type PoseName, drawBody, effort, lookOf, running, turnOver } from './body';
import { YD } from './config';
import { Px, pack, shade } from './px';
import type { Sim } from './sim';

import { type Shot, Stage } from './stage';
import { clamp, lerp } from './util';

const TALL = 2.9 / 80, WALL = SIDE + 6.6, NEAR = -SIDE - 5, INK = pack('#23233a'), WHITE = pack('#fbf8ef');
const R = Math.round, MARCH = 0.25; // how high a marching band lifts its feet
/** How far a marching band gets while its step turns so many radians (yards). */
export const marched = (phase: number): number => phase / turnOver(MARCH, TALL);
export interface Zone { name: string; color: string }

/** Somebody in a scene (not a play): where he stands (x yards along the field from the left goal line, f yards away from the middle), and what he does (speed: yards a second, so his feet don't slide; march: the phase of a slow step, the same for everybody). */
export interface Extra { look: Look; x: number; f: number; z?: number; yaw: number; pose: PoseName | 'run'; arms?: Parameters<typeof running>[2]; ball?: Hold; speed?: number; big?: number; march?: number }
/** A picture that isn't a play. */
export interface Scene {
  clock: number; theme: Theme; left: Zone; right: Zone; hype: number;
  /** up: 0 = beside the field, 1 = high over the stadium (a crane in between). */
  cam: { x: number; f: number; zoom: number; up?: number };
  /** A new shot: nobody moves over from the last one. */
  shot: number;
  people: Extra[];
  /** Anything else that stands on the field, far to near with the people: how far away, and how to draw it. */
  props?: [number, (g: Px, v: Sideline) => void][];
  over?: (g: Px, v: Sideline) => void; // on top of everything
}

/** How the camera stands beside the field. */
const PITCH = 0.3, BESIDE = { back: 42, sn: Math.sin(PITCH), cs: Math.cos(PITCH), low: 0.6, wide: 35 };

export class Sideline extends Stage {
  /** Which way the offense goes: 1 = to the right, -1 = to the left. */
  way: 1 | -1 = 1;
  /** A play with something else on the left of the picture: how many yards to the right of the middle it goes on. */
  aside = 0;
  /** How far down the picture the camera's spot is (0..1), when it isn't the usual place. */
  low: number | null = null;
  /** How much closer the camera is in plays than usual. */
  closer = 1;
  private grass: SideField | null = null;
  private skyKey = '';
  private air: Px | null = null;
  private grassKey = '';
  private shotAt = -1;
  private x0 = 0; // the yard (from the left goal line) where the line of scrimmage is
  private who2 = new Map<string, { b: Bones; c: Px; k: number; yaw: number; age: number; look: string }>();

  /** The dots of the last picture (the title page prints them). The next one is drawn afresh. */
  constructor(private main: Stage) {
    super();
    this.lens = { ...BESIDE };
  }

  protected get focal(): number { return BESIDE.back / BESIDE.wide; } // (it may be high over the stadium when the phone is turned)
  protected right(_u: number, d: number): number { return this.way * d; }
  protected away(u: number, _d: number): number { return -this.way * u; }
  protected place(r: number, f: number): [number, number] { return [-this.way * f, this.way * r]; }

  // ---------- a play ----------
  /** The camera goes straight to the ball: the next play. */
  cut(sim: Sim): void {
    super.cut(sim);
    this.turn = (this.way * Math.PI) / 2;
    this.rest = { u: 5.5, d: HOME.f, zoom: 1 };
    this.cam = { u: this.way * 2.5 - this.aside, d: HOME.f, zoom: HOME.zoom * this.closer };
    this.vel = { u: 0, d: 0, zoom: 0 };
  }

  /** Beside the ball, a little ahead of it; closer once somebody runs with it. */
  protected follow(sim: Sim, _ballOn: number, dt: number): void {
    if (dt <= 0) return;
    const at = (x: number, y: number) => ({ r: this.way * ((210 - y) / YD), f: (-this.way * (x - 90)) / YD });
    let r = this.way * 2.5, f = HOME.f, zoom = HOME.zoom, secs = 0.55;
    if (sim.phase === 'air' && sim.ball) { const b = sim.ball, k = clamp(b.t / b.dur + 0.25, 0, 1), to = at(b.to.x, b.to.y), q = at(b.from.x, b.from.y); r = lerp(q.r, to.r, k) + this.way * 2; f = lerp(HOME.f, to.f, 0.4 * k); zoom = lerp(HOME.zoom, 1.12, k); secs = 0.4; }
    else if (sim.carrier && (sim.phase === 'run' || sim.phase === 'done')) { const c = at(sim.carrier.x, sim.carrier.y); r = c.r + this.way * 3.5; f = c.f * 0.6 - 2; zoom = 1.3; secs = 0.45; }
    else if (sim.phase === 'done') { const c = sim.ball?.carrier ?? (sim.result === 'sack' ? sim.qb : null); if (c) { const q = at(c.x, c.y); r = q.r; f = q.f * 0.6 - 2; zoom = 1.3; } else { r = this.cam.u + this.aside / this.cam.zoom; f = this.cam.d; zoom = this.cam.zoom; } }
    if (sim.phase !== 'done' || sim.carrier || sim.ball?.carrier || sim.result === 'sack') zoom *= this.closer;
    this.glide({ u: r - this.aside / zoom, d: f, zoom }, secs, dt);
  }

  draw(ctx: CanvasRenderingContext2D, s: Shot): void {
    const dt = s.still ? 0 : clamp(s.clock - this.clock, 0, 0.05);
    if (!s.still) this.clock = s.clock;
    this.tick++;
    const [left, right] = this.way > 0 ? [s.zones.near, s.zones.far] : [s.zones.far, s.zones.near];
    this.x0 = this.way > 0 ? s.ballOn : 100 - s.ballOn;
    this.lens = { ...BESIDE, low: this.low ?? BESIDE.low };
    this.turn = (this.way * Math.PI) / 2;
    if (s.players) { this.follow(s.sim, s.ballOn, dt); this.move(s, dt); }
    this.stadium({ theme: s.theme, left, right, hype: s.hype });
    // the line of scrimmage and the line to gain
    const mark = (d: number, c: string) => { const x = this.x0 + this.way * d; this.across(x, 0.36, pack(c)); };
    mark(0, '#3f8cff');
    if (s.lineToGain < 100) mark(s.lineToGain - s.ballOn, '#ffd83d');
    const jobs: [number, () => void][] = [];
    if (s.players) this.cast(s, jobs);
    this.benches(s, jobs);
    this.furniture(jobs);
    this.dust(jobs);
    jobs.sort((p, q) => q[0] - p[0]);
    for (const j of jobs) j[1]();
    if (s.players) this.marker(s);
    this.show(ctx, s.theme);
  }

  /** Teammates of the men with the ball, along the far sideline. */
  private benches(s: Shot, jobs: [number, () => void][]): void {
    const kit = s.offKit, up = s.sim.phase === 'done' && s.sim.touchdown && s.players;
    const from = Math.floor((this.x0 + this.cam.u - 26) / 3.1);
    for (let i = from; i < from + 18; i++) {
      const x = i * 3.1 + ((i * 7) % 5) * 0.22; if (x < 24 || x > 76) continue; // (the team box)
      const n = ((i % 11) + 11) % 11, pose: PoseName = up ? 'cheer' : n % 3 ? 'idle' : 'hips';
      this.extra({ look: lookOf(`B${n}`, n % 4 === 0 ? 'ol' : ['wr', 'lb', 'db', 'te'][n % 4], kit), x, f: SIDE + 2.4 + (n % 2) * 1.1, z: up ? Math.abs(Math.sin(this.clock * 7 + i)) * 0.5 : 0, yaw: Math.PI + Math.sin(i * 2.3) * 0.5, pose }, `b${i}`, jobs);
    }
  }

  get time(): number { return this.clock; }
  /** How wide the ink line is, in dots. */
  get ink(): number { return this.o(1); }

  // ---------- any other picture ----------
  scene(ctx: CanvasRenderingContext2D, s: Scene): void {
    this.clock = s.clock;
    this.tick++;
    this.turn = 0; this.way = 1;
    this.x0 = 0;
    this.cam = { u: s.cam.x, d: s.cam.f, zoom: s.cam.zoom };
    const up = s.cam.up ?? 0, tilt = lerp(PITCH, 0.62, up);
    this.lens = { ...BESIDE, back: lerp(BESIDE.back, 150, up), sn: Math.sin(tilt), cs: Math.cos(tilt), low: lerp(BESIDE.low, 0.52, up) };
    this.stadium(s);
    const jobs: [number, () => void][] = [];
    if (s.shot !== this.shotAt) { this.shotAt = s.shot; for (const k of [...this.who2.keys()]) if (k[0] === 's') this.who2.delete(k); }
    s.people.forEach((p, i) => this.extra(p, `s${i}`, jobs));
    this.furniture(jobs);
    for (const [f, draw] of s.props ?? []) jobs.push([f, () => draw(this.scr, this)]);
    jobs.sort((p, q) => q[0] - p[0]);
    for (const j of jobs) j[1]();
    s.over?.(this.scr, this);
    this.show(ctx, s.theme);
  }

  /** Where something is on the picture: x yards along the field, f away from the middle, z up. */
  spotAt(x: number, f: number, z = 0): { x: number; y: number; k: number } { return { x: this.px(x - this.x0, f, z), y: this.py(f, z), k: this.scale(f, z) }; }

  private extra(p: Extra, id: string, jobs: [number, () => void][]): void {
    const at = this.spotAt(p.x, p.f), k = Math.min(3, at.k * TALL * (p.big ?? 1));
    if (at.x < -60 * this.fine || at.x > this.W + 60 * this.fine) return;
    let m = this.who2.get(id);
    if (!m) this.who2.set(id, (m = { b: p.pose === 'run' ? running(0, 0.8, p.arms ?? '', 0) : [...POSES[p.pose]], c: Object.assign(new Px(248, 220), { ox: 124, oy: 170 }), k: 0, yaw: 0, age: this.who2.size % 5, look: '' }));
    const seed = (parseInt(id.slice(1), 10) || 0) * 1.9, hard = p.march === undefined ? effort(p.speed ?? 8) : MARCH, goal = p.pose === 'run' ? running(p.march ?? this.clock * (p.speed ?? 8) * turnOver(hard, TALL) + seed, hard, p.arms ?? '', 0) : POSES[p.pose];
    const live = p.pose !== 'run';
    for (let n = 0; n < 20; n++) m.b[n] = n === 14 || n === 15 ? goal[n] : lerp(m.b[n], goal[n] + (live && !n ? Math.sin(this.clock * 3.2 + seed) * 0.8 : 0) + (p.pose === 'cheer' && (n === 4 || n === 6) ? Math.sin(this.clock * 9 + seed) * 2 : 0), 0.4);
    if (k > 1.5 && m.c.w < 400) { m.c = Object.assign(new Px(500, 440), { ox: 250, oy: 340 }); m.k = 0; } // (a close-up)
    const { b, c } = m, who = m, look = `${p.look.fit.jersey}${p.look.num}`;
    // somebody who just stands there is only drawn again now and then
    const fresh = ++m.age >= (p.pose === 'run' || p.pose === 'cheer' ? (this.sparing ? 2 : 1) : 6) || Math.abs(k / (m.k || 1e-3) - 1) > 0.03 || Math.abs(p.yaw - m.yaw) > 0.1 || look !== m.look;
    jobs.push([p.f, () => {
      if (fresh) { drawBody(c, p.look, b, k, p.yaw, p.yaw, p.ball ?? null); who.k = k; who.yaw = p.yaw; who.age = 0; who.look = look; }
      const X = R(at.x), Y = R(at.y), w = (p.look.big ? 16 : 13) * k, h = Math.max(1, R(w * 0.3));
      for (let j = -h; j <= h; j++) { const q = R(w * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); this.scr.mix(X - q + this.o(2), Y + j, q * 2, 1, pack('#142832'), 0.32); }
      this.scr.stamp(c, X, Y - R((p.z ?? 0) * at.k));
    }]);
  }

  // ---------- the stadium from here ----------
  private stadium(s: { theme: Theme; left: Zone; right: Zone; hype: number }): void {
    const { main, scr: g, W, H, cam } = this, t = s.theme, A = AIR[t.light];
    if (main.fans?.t !== t) main.prepare({ theme: t, zones: { far: s.right, near: s.left } });
    this.fans = main.fans;
    const key = `${t.light}${t.snow}${t.logo}${t.home}${s.left.name}${s.left.color}${s.right.name}${s.right.color}`;
    if (this.grassKey !== key) { this.grassKey = key; this.grass = paintSide(t, s.left, s.right); }
    const wall = R(this.py(WALL));
    g.d.fill(pack(shade('#3c4168', A.dim - 0.2)));
    const start = -150 - this.x0;
    if (wall > 0) this.above(g, t);
    if (wall > 0) this.bowl(g, s, WALL, start);
    // the grass, a row at a time
    const F = this.f * cam.zoom, { back, sn, cs, low } = this.lens, rows = this.fine > 1.4 ? 2 : 1, out = g.d;
    for (let Y = Math.max(0, wall); Y < H; Y += rows) {
      const q = (H * low - Y - (rows - 1) / 2) / F, dx = (q * back) / (sn - q * cs), depth = back + dx * cs, k = F / depth, flat = (F * sn * back) / (depth * depth), f = cam.d + dx;
      const z = this.grass!.sizes[flat > 8 ? 0 : flat > 4 ? 1 : 2], src = z.p.d, w = z.p.w;
      const row = clamp(Math.floor((SIDE_F - f) * z.across), 0, z.p.h - 1) * w, step = z.along / k, at = (this.x0 + cam.u - SIDE_X0) * z.along - (W / 2) * step + step / 2;
      const a = Math.max(0, Math.ceil(-at / step)), b = Math.min(W, Math.floor((w - at) / step)), dv = R(step * 65536) | 0, o = Y * W;
      if (a > 0) out.fill(src[row], o, o + Math.min(W, a)); // (past the end of the painting: more grass)
      if (b < W) out.fill(src[row + w - 1], o + Math.max(0, b), o + W);
      for (let x = a, v = R((at + a * step) * 65536) | 0; x < b; x++, v = (v + dv) | 0) out[o + x] = src[row + (v >> 16)];
      if (rows > 1 && Y + 1 < H) out.copyWithin(o + W, o, o + W);
    }
    const half = (W / 2 / this.scale(SIDE)) + 2, c = this.x0 + cam.u;
    for (let x = Math.max(0, Math.ceil((c - half) / 5) * 5); x <= Math.min(100, c + half); x += 5) this.across(x, x % 100 ? 0.24 : 0.46, WHITE);
    if (wall > 0) this.signs(g, t, WALL, start + 13 * 6, 16);
    for (const [x, side] of [[-17, -1], [117, 1]] as const) this.stand(g, s, x - this.x0, side, WALL, Math.max(NEAR - 8, this.behind));
  }

  /** What's over the stands: the sky and the floodlights. */
  private above(g: Px, t: Theme): void {
    const { W, H } = this, A = AIR[t.light], [back, up] = this.rowAt(ROWS - 1, t.big), deep = WALL + back + 2, top = R(this.py(deep, up + 1.5));
    if (top <= 0) return;
    const key = `${t.light}${W}${H}`;
    if (this.skyKey !== key) { this.skyKey = key; this.air = paintSky(W, H * 0.5, t.light); }
    const sky = this.air!, at = Math.min(top - sky.h, 0); // (its lowest, lightest part is always right over the stands)
    g.stamp(sky, 0, at);
    if (at + sky.h < top) g.rect(0, at + sky.h, W, top - at - sky.h, sky.d[sky.d.length - 1]);
    const k = this.scale(deep, up), lit = t.light !== 'day', steel = pack(shade('#39406a', A.dim)), frame = pack(shade('#272c4c', A.dim)), lamp = pack(lit ? '#fff6d0' : '#dfe6ee'), glow = pack('#ffeeb0');
    for (let x = -50; x <= 150; x += 40) {
      const X = R(this.px(x - this.x0, deep, up)), z = up + 15, Y = R(this.py(deep, z)), w = R(8 * k), h = R(3.6 * k), a = X - (w >> 1);
      if (X < -w * 2 || X > W + w * 2) continue;
      if (lit) for (const q of [2.1, 1.5]) for (let j = -R(h * q); j <= R(h * q); j++) { const m = R(w * 0.5 * q * Math.sqrt(1 - (j / (h * q)) ** 2)); g.mix(X - m, Y + (h >> 1) + j, m * 2, 1, glow, 0.07); }
      g.rect(X - R(0.45 * k), Y + h, Math.max(2, R(0.9 * k)), Math.max(1, top - Y - h + 2), steel);
      g.rect(a - 1, Y - 1, w + 2, h + 2, frame);
      const d = w / 6, e = h / 2, r = Math.max(1, R(Math.min(d, e) * 0.66));
      for (let i = 0; i < 12; i++) g.rect(R(a + (i % 6) * d + (d - r) / 2), R(Y + Math.floor(i / 6) * e + (e - r) / 2), r, r, lamp);
    }
  }

  /** Nearer than this (below the picture) nothing is drawn: what's behind the camera would come out upside down. */
  private get behind(): number { return this.cam.d - (this.lens.back / this.lens.cs) * 0.8; }

  /** A line across the field, from one sideline to the other. */
  private across(x: number, wide: number, c: number): void {
    const r = x - this.x0, w = wide / 2, near = Math.max(-SIDE, this.behind), p = (q: number, f: number) => [this.px(q, f), this.py(f)];
    this.scr.quad([...p(r - w, near), ...p(r + w, near), ...p(r + w, SIDE), ...p(r - w, SIDE)], c);
  }

  /** The goalposts and pylons. */
  private furniture(jobs: [number, () => void][]): void {
    const g = this.scr;
    for (const [x, out] of [[-10, -1], [110, 1]]) {
      const s = this.spotAt(x, 0); if (s.x < -this.W * 0.3 || s.x > this.W * 1.3) continue;
      const bar = (a: { x: number; y: number }, b: { x: number; y: number }, w: number) => {
        for (const [o, c] of [[this.o(1), INK], [0, pack('#ffcb2e')]] as const) {
          const n = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / Math.max(1, w * 0.7)));
          for (let i = 0; i <= n; i++) g.rect(R(lerp(a.x, b.x, i / n) - w / 2) - o, R(lerp(a.y, b.y, i / n) - w / 2) - o, R(w) + o * 2, R(w) + o * 2, c);
        }
      };
      const w = Math.max(2, s.k * 0.2);
      // the bar runs away from us: the far upright first, then the bar and the post, the near one last
      jobs.push([3.1, () => bar(this.spotAt(x, 3.1, 3.4), this.spotAt(x, 3.1, 11.5), w * 0.8)]);
      jobs.push([0, () => { bar(this.spotAt(x + out * 1.6, 0, 0), this.spotAt(x + out * 1.6, 0, 2.6), w * 1.3); bar(this.spotAt(x + out * 1.6, 0, 2.6), this.spotAt(x, 0, 3.4), w * 1.2); bar(this.spotAt(x, 3.1, 3.4), this.spotAt(x, -3.1, 3.4), w); }]);
      jobs.push([-3.1, () => bar(this.spotAt(x, -3.1, 3.4), this.spotAt(x, -3.1, 11.5), w)]);
    }
    for (const x of [-10, 0, 100, 110]) for (const f of [-SIDE - 0.3, SIDE + 0.3]) jobs.push([f, () => {
      const s = this.spotAt(x, f), w = Math.max(2, R(0.42 * s.k)), h = Math.max(3, R(1 * s.k)), X = R(s.x), Y = R(s.y);
      if (X < -w || X > this.W) return;
      g.rect(X - 1, Y - h - 1, w + 2, h + 2, INK); g.rect(X, Y - h, w, h, pack('#ff8a2e')); g.rect(X, Y - h, w >> 1, h, pack('#ffb56b'));
    }]);
  }

  private show(ctx: CanvasRenderingContext2D, t: Theme): void {
    ctx.putImageData(this.img, 0, 0);
    const tint = AIR[t.light].tint;
    if (tint) { ctx.fillStyle = tint; ctx.fillRect(0, 0, this.W, this.H); }
  }
}
/** Where the camera rests before a snap. */
const HOME = { f: -7, zoom: 1 };
