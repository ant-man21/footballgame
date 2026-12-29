// The field as you play it: a camera low behind the quarterback (the phone held sideways), the
// players as small people who move and turn, the ball, the aim and the stadium around it all.
// It only looks at the simulation; nothing here changes a play.
// Field coordinates: u = yards across (0 = the middle, + = right), d = yards downfield from the
// line of scrimmage, z = yards off the ground. World pixels (sim.ts) convert with uOf() / dOf().
import { AIR, FAN_CELL, FAN_DOTS, FAN_SIZES, Fans, SIDE, type Strip, type Theme, letters, paintEnd, paintField, paintSky, rng } from './arena';
import { type Bones, type Hold, INK, type Look, POSES, type PoseName, drawBall, drawBody, lookOf, running, turnTo } from './body';
import { C, CX, LOS_Y, YD } from './config';
import { Sheet, canvasOf, shade } from './px';
import type { Actor, Sim } from './sim';
import type { TeamColor } from './sprites';
import { type Vec, clamp, lerp } from './util';

const TAU = Math.PI * 2, R = Math.round;
const uOf = (x: number) => (x - CX) / YD, dOf = (y: number) => (LOS_Y - y) / YD;
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// the camera: tilted down PITCH, BACK yards from the spot it looks at; that spot sits at LOW of the picture's height
const PITCH = 0.53, SN = Math.sin(PITCH), CS = Math.cos(PITCH), BACK = 35, LOW = 0.715, WIDTH = 43.5;
const TALL = 3.6 / 80; // yards per life-size dot: players are drawn bigger than life so you can read them
const HAND = 2.4; // yards: how high the ball leaves the QB's hand

const GAP = 5; // yards from the end line to the wall
const WALL_U = 33.4, WALL_Z = 1.7;
const ROWS = 19;

const CELL = 128, FOOT_X = 64, FOOT_Y = 104;

/** Everything the stage needs to know to draw a moment of the game. */
export interface Shot {
  clock: number; // seconds, for animation
  still: boolean; // the game is paused
  sim: Sim;
  players: boolean; // the play is on (or its result is up)
  onOffense: boolean; // your ball
  ballOn: number;
  lineToGain: number;
  offKit: TeamColor;
  defKit: TeamColor;
  theme: Theme;
  zones: { far: { name: string; color: string }; near: { name: string; color: string } };
  hype: number; // the crowd, 0..1
  windup: boolean; // the QB's arm is cocked (you're aiming, or the CPU is about to let go)
  aim: { to: Vec; along: number; lat: number; pressured: boolean; inner: number } | null; // where you're aiming: world pixels, the landing oval's half-axes
  eyes: { angle: number; hot: boolean } | null; // the CPU QB's eyes
  party: boolean; // your touchdown
}

/** One player's body between frames. */
interface Body { cell: number; look: Look; kit: TeamColor; u: number; d: number; vu: number; vd: number; z: number; yaw: number; gaze: number; b: Bones; run: number; pose: string; since: number; ball: Hold; drawn: boolean }
interface Act { pose: PoseName | 'run'; arms?: Parameters<typeof running>[2]; yaw: number; gaze?: number; ball?: Hold; hop?: number; rate?: number; stiff?: boolean }

interface Puff { u: number; d: number; a: number; s: number }

export class Stage {
  W = 640; // the picture, in art dots
  H = 292;
  /** Logical (HUD) pixels per art dot. */
  unit = 0.6;
  cam = { u: 0, d: 0, zoom: 1 };
  private rest = { u: 0, d: 0, zoom: 1 };
  private f = 0;
  private sheet = new Sheet(CELL, 8, 3);
  private side = new Sheet(96, 8, 2);
  private ballPx = new Sheet(40, 1, 1);
  private bodies = new WeakMap<Actor, Body>();
  private bench: { u: number; yard: number; look: Look; b: Bones; pose: PoseName }[] = [];
  private benchKey = '';
  private puffs: Puff[] = [];
  private clock = 0;
  private tick = 0;
  private bg: HTMLCanvasElement | null = null;
  private bgKey = '';
  private bgAge = 0;
  private themeKey = '';
  private field: Strip | null = null;
  private ends = new Map<string, Strip>();
  private fans: Fans | null = null;
  private sky: HTMLCanvasElement | null = null;
  private loose: { at: number; from: number } | null = null; // an incomplete ball: when it came down, and from how high

  /** The picture is w by h art dots, each of them `unit` logical (HUD) pixels. */
  size(w: number, h: number, unit: number): void {
    this.unit = unit;
    if (w === this.W && h === this.H && this.f) return;
    this.W = w; this.H = h;
    this.f = (w / WIDTH) * BACK;
    this.bg = null; this.sky = null;
  }

  // ---------- the camera ----------
  private scale(d: number, z = 0): number { return (this.f * this.cam.zoom) / (BACK + (d - this.cam.d) * CS - z * SN); }
  private px(u: number, d: number, z = 0): number { return this.W / 2 + (u - this.cam.u) * this.scale(d, z); }
  private py(d: number, z = 0): number { return this.H * LOW - ((d - this.cam.d) * SN + z * CS) * this.scale(d, z); }

  /** Where a spot on the field (world pixels, z yards up) is on the screen (logical pixels). */
  project(p: Vec, z = 0): Vec {
    const u = uOf(p.x), d = dOf(p.y);
    return { x: this.px(u, d, z) * this.unit, y: this.py(d, z) * this.unit };
  }

  /** The spot on the grass (world pixels) under a point on the screen (logical pixels). */
  ground(p: Vec): Vec {
    const F = this.f * this.cam.zoom, q = (this.H * LOW - p.y / this.unit) / F;
    const dx = clamp((q * BACK) / Math.max(0.02, SN - q * CS), -BACK * 0.8, 110); // (at the horizon: as far as it goes)
    const s = F / (BACK + dx * CS), u = this.cam.u + (p.x / this.unit - this.W / 2) / s;
    return { x: CX + u * YD, y: LOS_Y - (this.cam.d + dx) * YD };
  }

  /** Frames the coming play: everybody and every short route in the picture, as close as that allows. */
  frame(sim: Sim): void {
    const pts: [number, number][] = sim.actors.filter((a) => a.team === 'off').map((a) => [uOf(a.x), dOf(a.y)]);
    const lo = Math.min(...pts.map((p) => p[0])), hi = Math.max(...pts.map((p) => p[0]));
    for (const r of sim.receivers) for (const q of r.path) if (dOf(q.y) < 14) pts.push([uOf(q.x), dOf(q.y)]);
    const u = (lo + hi) / 2, d = sim.play?.screen ? -3 : sim.play?.rollout ? -1.2 : 0;
    let zoom = 1.04;
    for (const [pu, pd] of pts) zoom = Math.min(zoom, ((WIDTH / 2) * (BACK + (pd - d) * CS)) / BACK / (Math.abs(pu - u) + 1.7));
    this.rest = { u, d, zoom: clamp(zoom, 0.8, 1.04) };
  }

  /** Frames the play and goes straight there: the next snap. */
  cut(sim: Sim): void {
    this.frame(sim);
    this.cam = { ...this.rest };
    this.puffs = [];
    this.loose = null;
  }

  private follow(sim: Sim, ballOn: number, dt: number): void {
    const want = { ...this.rest }, goal = 100 - ballOn;
    let quick = 4;
    if (sim.phase === 'air' && sim.ball) { // with the ball, but not all the way: the defenders stay in the picture
      const to = sim.ball.to;
      want.d = Math.max(this.rest.d, dOf(to.y) * 0.5 - 1);
      want.u = lerp(this.rest.u, uOf(to.x), 0.5);
      quick = 3.2;
    } else if (sim.carrier) {
      want.d = Math.max(this.rest.d, dOf(sim.carrier.y) - 5);
      want.u = lerp(this.rest.u, uOf(sim.carrier.x), 0.75);
      want.zoom = Math.max(this.rest.zoom, 1.03);
    } else if (sim.phase === 'done') { want.d = this.cam.d; want.u = this.cam.u; }
    want.d = Math.min(want.d, Math.max(this.rest.d, goal - 5));
    want.u = clamp(want.u, -12, 12);
    const e = 1 - Math.exp(-quick * dt);
    this.cam.d = lerp(this.cam.d, want.d, e);
    this.cam.u = lerp(this.cam.u, want.u, e);
    this.cam.zoom = lerp(this.cam.zoom, want.zoom, e);
  }

  // ---------- the players ----------
  private bodyOf(p: Actor, i: number, s: Shot): Body {
    const kit = p.team === 'off' ? s.offKit : s.defKit;
    let m = this.bodies.get(p);
    if (!m || m.kit !== kit) {
      const yaw = p.team === 'off' ? 0 : Math.PI, act = this.act(p, null, s);
      m = {
        cell: i, look: lookOf(p.pl?.name ?? p.id, p.kind, kit), kit, u: uOf(p.x), d: dOf(p.y), vu: 0, vd: 0, z: 0, yaw, gaze: yaw,
        b: [...POSES[act.pose === 'run' ? 'idle' : act.pose]], run: (i * 1.7) % TAU, pose: '', since: this.clock, ball: null, drawn: false,
      };
      this.bodies.set(p, m);
    }
    m.cell = i;
    return m;
  }

  /** How high the ball is caught: quick throws in stride at the chest, longer ones up over a defender. */
  private jumpBall(sim: Sim): boolean { return !!sim.ball && Math.hypot(sim.ball.to.x - sim.ball.from.x, sim.ball.to.y - sim.ball.from.y) > 14 * YD; }

  /** What a player is doing right now, and which way he faces. m: his body (null = he's just lined up). */
  private act(p: Actor, m: Body | null, s: Shot): Act {
    const { sim } = s, off = p.team === 'off', front = off ? 0 : Math.PI, u = uOf(p.x), d = dOf(p.y);
    const vu = m?.vu ?? 0, vd = m?.vd ?? 0, speed = Math.hypot(vu, vd), i = m?.cell ?? 0;
    const line = p.kind === 'ol' || p.kind === 'dl', going = speed > 0.6 ? Math.atan2(vu, vd) : m?.yaw ?? front;
    const toward = (x: number, y: number) => Math.atan2(uOf(x) - u, dOf(y) - d);
    const qb = sim.qb;

    if (sim.phase === 'presnap') {
      if (p === qb) return { pose: 'gun', yaw: 0 };
      if (line || (p.kind === 'te' && d > -1.6 && Math.abs(u - sim.ballX) < 9)) return { pose: 'stance', yaw: front };
      if (p.kind === 'lb' || p.kind === 'db') return speed > 1 ? { pose: 'run', arms: 'ready', yaw: front } : { pose: p.kind === 'db' && i % 2 ? 'split' : 'ready', yaw: front };
      return { pose: 'split', yaw: 0 };
    }
    if (sim.phase === 'done') {
      const down = sim.result === 'sack' ? qb : (sim.result === 'catch' || sim.result === 'run') && !sim.touchdown && !sim.outOfBounds ? sim.carrier : null;
      const has: Hold = p === sim.ball?.carrier || (p === qb && !sim.ball) ? 'tuck' : null;
      if (p === down) return { pose: 'dive', yaw: m?.yaw ?? 0, ball: has, rate: 14, stiff: true };
      if (down && !off && Math.hypot(p.x - down.x, p.y - down.y) < 2.6 * YD) return { pose: 'dive', yaw: toward(down.x, down.y), rate: 14, stiff: true };
      const happy = sim.touchdown ? off : sim.result === 'int' ? !off : sim.result === 'sack' && !off && p.kind === 'dl';
      if (happy) return { pose: 'cheer', yaw: Math.PI + ((i % 5) - 2) * 0.35, ball: has, hop: 0.5 };
      if (sim.touchdown || sim.result === 'int') return { pose: 'sad', yaw: front + ((i % 3) - 1) * 0.6, ball: has };
      if (sim.result === 'inc' && p === (sim.intended ?? sim.target)) return { pose: 'sad', yaw: Math.PI };
      return { pose: i % 3 ? 'idle' : 'hips', yaw: m?.yaw ?? front, ball: has };
    }
    if (sim.t < p.stunUntil) return { pose: 'dive', yaw: m?.yaw ?? front, rate: 14, stiff: true }; // he missed the tackle

    // the quarterback
    if (p === qb && sim.phase !== 'run') {
      if (sim.phase === 'air') {
        const to = sim.ball ? toward(sim.ball.to.x, sim.ball.to.y) : 0;
        return sim.airT < 0.16 ? { pose: 'throw', yaw: to + 0.35, rate: 45 } : sim.airT < 0.7 ? { pose: 'follow', yaw: to + 0.1 } : { pose: 'idle', yaw: to };
      }
      const roll = Math.abs(vu) > 2.4, yaw = roll ? Math.sign(vu) * 1.15 : speed > 1.2 && vd < 0 ? 0.9 : 0.4;
      if (sim.t < 0.2 && sim.play.run !== 'sneak') return { pose: 'gun', yaw: 0 }; // the snap is on its way
      if (s.windup) {
        const a = s.aim ? toward(s.aim.to.x, s.aim.to.y) : 0;
        return { pose: speed > 1.2 ? 'run' : 'cock', arms: 'cock', yaw: clamp(a, -1, 1) + 1, gaze: a, ball: 'high', rate: 22 };
      }
      return { pose: speed > 1.2 ? 'run' : 'hold', arms: 'hold', yaw, gaze: roll ? yaw * 0.6 : 0, ball: 'hold' };
    }
    if (sim.phase === 'run' && p === sim.carrier) return { pose: 'run', arms: 'carry', yaw: going, ball: 'tuck', rate: 30 };

    // going up for the ball
    if (sim.phase === 'air' && sim.ball) {
      const left = sim.ball.dur - sim.ball.t, away = Math.hypot(p.x - sim.ball.to.x, p.y - sim.ball.to.y) / YD;
      if (left < 0.36 && (p === sim.intended ? away < 6 : !off && away < 3)) {
        const back = toward(sim.ball.from.x, sim.ball.from.y), high = this.jumpBall(sim);
        const yaw = p === sim.intended ? going + clamp(turnTo(going, back), -1.1, 1.1) : back;
        return high ? { pose: 'leap', yaw, gaze: back, rate: 24 } : { pose: speed > 2 ? 'run' : 'reach', arms: 'reach', yaw, gaze: back, rate: 24 };
      }
    }
    // hands on somebody
    const mate = p.engaged ?? p.engagedBy ?? p.heldBy ?? (p.blockTarget?.heldBy === p ? p.blockTarget : null);
    if (mate) return { pose: 'run', arms: 'push', yaw: toward(mate.x, mate.y), rate: 22, stiff: true };
    if (off && (p.job === 'block' || (p.job === 'lead' && speed < 2))) return { pose: speed > 1 ? 'run' : 'block', arms: 'push', yaw: 0 };

    const look = sim.carrier ?? (sim.ball && !sim.ball.carrier ? sim.ball.to : qb);
    if (!off && p.job !== 'rush' && sim.phase !== 'run') { // in coverage: backpedal and shuffle while it's slow, turn and run when it isn't
      if (speed < 1.2) return { pose: 'ready', yaw: toward(qb.x, qb.y) };
      if (speed < 4.6 && sim.phase === 'live') return { pose: 'run', arms: 'ready', yaw: Math.PI + clamp(turnTo(Math.PI, toward(qb.x, qb.y)), -0.5, 0.5) };
    }
    if (speed < 1.2) return { pose: off ? 'idle' : 'ready', yaw: toward(look.x, look.y) };
    return { pose: 'run', yaw: going, rate: 30 };
  }

  private move(s: Shot, dt: number): void {
    const { sim } = s, eye = sim.carrier ?? (sim.ball && !sim.ball.carrier ? sim.ball.to : sim.qb);
    sim.actors.forEach((p, i) => {
      const m = this.bodyOf(p, i, s), u = uOf(p.x), d = dOf(p.y);
      if (dt <= 0) return;
      const k = 1 - Math.exp(-14 * dt), jump = Math.hypot(u - m.u, d - m.d) > 6; // (put somewhere else, not run there)
      m.vu = jump ? 0 : lerp(m.vu, clamp((u - m.u) / dt, -14, 14), k);
      m.vd = jump ? 0 : lerp(m.vd, clamp((d - m.d) / dt, -14, 14), k);
      m.u = u; m.d = d;
      const a = this.act(p, m, s), speed = Math.hypot(m.vu, m.vd), name = a.pose + (a.arms ?? '');
      if (name !== m.pose) { m.pose = name; m.since = this.clock; }
      const since = this.clock - m.since;
      let goal: Bones;
      if (a.pose === 'run') {
        // backwards when he's going away from where he's facing
        const push = a.arms === 'push', dir = push || Math.cos(turnTo(a.yaw, Math.atan2(m.vu, m.vd))) > -0.2 ? 1 : -1;
        m.run += dt * dir * (push ? 10 : 4.5 + speed * 1.02);
        goal = running(m.run, push ? 0.32 : clamp(speed / 6.6, 0.4, 1), a.arms);
      } else {
        goal = [...POSES[a.pose]];
        if (a.pose === 'idle' || a.pose === 'ready' || a.pose === 'split' || a.pose === 'gun' || a.pose === 'hips') goal[0] += Math.sin(this.clock * 3.6 + i * 1.3) * 0.9; // breathing
        if (a.pose === 'cheer') { goal[4] += Math.sin(this.clock * 9 + i) * 2; goal[6] += Math.cos(this.clock * 9 + i) * 2; }
      }
      const e = 1 - Math.exp(-(a.rate ?? 18) * dt);
      for (let n = 0; n < 14; n++) m.b[n] = lerp(m.b[n], goal[n], e);
      m.b[14] = goal[14]; m.b[15] = goal[15]; // (elbows snap: in between makes no sense)
      const z = a.pose === 'leap' ? Math.sin(clamp(since / 0.44, 0, 1) * Math.PI) * 1.15 : a.hop ? Math.abs(Math.sin(this.clock * 6.5 + i)) * a.hop : 0;
      m.z = lerp(m.z, z, 1 - Math.exp(-20 * dt));
      m.yaw += turnTo(m.yaw, a.yaw) * (1 - Math.exp(-11 * dt));
      const watch = a.gaze !== undefined ? turnTo(m.yaw, a.gaze) : a.stiff || sim.phase === 'presnap' || sim.phase === 'done' || p === sim.carrier ? 0 : turnTo(m.yaw, Math.atan2(uOf(eye.x) - u, dOf(eye.y) - d));
      m.gaze += turnTo(m.gaze, m.yaw + clamp(watch, -1.25, 1.25)) * (1 - Math.exp(-9 * dt));
      m.ball = a.ball ?? null;
      if (a.pose === 'dive' && since < 0.02 + dt) for (let q = 0; q < 3; q++) this.puffs.push({ u: u + q * 0.6 - 0.6, d, a: 0, s: 1.4 });
      else if (speed > 6.3 && Math.random() < dt * 3) this.puffs.push({ u, d: d - 0.2, a: 0, s: 0.9 });
    });
    for (const q of this.puffs) q.a += dt * 2.2;
    this.puffs = this.puffs.filter((q) => q.a < 1);
    if (sim.phase === 'done' && sim.result === 'inc') this.loose ??= { at: this.clock, from: this.jumpBall(sim) ? 3.3 : 2.1 };
    else this.loose = null;
  }

  // ---------- drawing ----------
  draw(g: CanvasRenderingContext2D, s: Shot): void {
    const { W, H, cam } = this, A = AIR[s.theme.light];
    const dt = s.still ? 0 : clamp(s.clock - this.clock, 0, 0.05);
    if (!s.still) this.clock = s.clock;
    this.tick++;
    if (s.players) { this.follow(s.sim, s.ballOn, dt); this.move(s, dt); }
    this.prepare(s);
    g.imageSmoothingEnabled = false;

    // the stadium and the field: redrawn when the camera moves, and now and then for the crowd
    const key = `${W}x${H},${this.themeKey},${s.ballOn},${s.lineToGain},${s.zones.far.name},${s.zones.far.color},${cam.u.toFixed(2)},${cam.d.toFixed(2)},${cam.zoom.toFixed(3)}`;
    this.bgAge++;
    if (!this.bg || key !== this.bgKey || this.bgAge >= (s.hype > 0.25 ? 3 : 9)) {
      this.bg ??= canvasOf(W, H);
      const b = this.bg.getContext('2d')!;
      b.imageSmoothingEnabled = false;
      this.backdrop(b, s);
      this.bgKey = key;
      this.bgAge = 0;
    }
    g.drawImage(this.bg, 0, 0);

    if (s.players) this.marks(g, s);

    const jobs: [number, () => void][] = [];
    if (s.players) this.cast(g, s, jobs);
    this.sidelines(g, s, jobs);
    const end = 110 - s.ballOn;
    for (const d of [end - 10, end]) for (const u of [-SIDE, SIDE]) jobs.push([d, () => this.pylon(g, u, d)]);
    jobs.push([end + 0.1, () => this.goalpost(g, end)]);
    jobs.sort((p, q) => q[0] - p[0]);
    for (const j of jobs) j[1]();

    for (const q of this.puffs) {
      const k = this.scale(q.d), X = this.px(q.u, q.d), Y = this.py(q.d), r = (0.12 + q.a * 0.3) * k * q.s;
      g.fillStyle = `rgba(240,248,214,${0.42 * (1 - q.a)})`;
      for (const [m, n] of [[-1, 0], [0.9, -0.3], [0, -0.9]]) g.fillRect(R(X + m * r), R(Y + n * r * 0.7), Math.max(2, R(r)), Math.max(2, R(r * 0.8)));
    }
    if (s.players && s.aim) this.arcDots(g, s);
    if (A.tint) { g.fillStyle = A.tint; g.fillRect(0, 0, W, H); }
    if (s.party) this.confetti(g, s); else this.partyAt = -1;
  }

  /** Paints what this game needs (once): the field, the end zones, the fans, the sky. */
  prepare(s: Pick<Shot, 'theme' | 'zones'>): void {
    const t = s.theme, key = JSON.stringify(t);
    if (key !== this.themeKey) {
      this.themeKey = key;
      this.field = paintField(t);
      this.ends.clear();
      this.fans = new Fans(t);
      this.sky = null;
    }
    this.sky ??= paintSky(this.W, this.H * 0.4, t.light);
    for (const far of [true, false]) {
      const z = far ? s.zones.far : s.zones.near, k = `${far}${z.name}${z.color}`;
      if (!this.ends.has(k)) this.ends.set(k, paintEnd(t, z.name, z.color, far));
    }
  }

  /** Where row i of the stands is behind the wall: yards back and up (a college deck starts higher). */
  private rowAt(i: number, big: boolean): [number, number] {
    const up = big && i >= 9 ? 1 : 0;
    return [0.4 + i * 0.8 + up, WALL_Z + i * 0.8 + up * 2.6];
  }

  private backdrop(g: CanvasRenderingContext2D, s: Shot): void {
    const { W, H, cam } = this, t = s.theme, A = AIR[t.light], fans = this.fans!, F = this.f * cam.zoom, deep = 110 + GAP - s.ballOn, wall = R(this.py(deep));
    const far = this.ends.get(`true${s.zones.far.name}${s.zones.far.color}`)!, near = this.ends.get(`false${s.zones.near.name}${s.zones.near.color}`)!;
    g.fillStyle = shade('#3c4168', A.dim - 0.2);
    g.fillRect(0, 0, W, H);
    g.drawImage(this.sky!, 0, 0);
    const bob = (n: number, k: number) => Math.abs(Math.sin(this.clock * (5 + s.hype * 4) + n)) * s.hype * 4 * k;

    // the stands behind the end zone, back to front
    for (let i = ROWS - 1; i >= 0; i--) {
      const [back, z] = this.rowAt(i, t.big), d = deep + back, sc = this.scale(d, z), k = sc / FAN_DOTS, y = this.py(d, z);
      if (y < -44 * k) continue;
      const top = R(y - 4 * k);
      g.fillStyle = shade('#4a4f78', A.dim - 0.2 - i * 0.012);
      g.fillRect(0, top, W, Math.max(0, wall - top + 2));
      const size = nearestSize(k), m = k / FAN_SIZES[size], pics = fans.row(i, size), w = pics[0].width * m;
      pics.forEach((p, n) => {
        const Y = R(y - 20 * k - bob(n * 1.7 + i * 1.3, k));
        for (let X = this.px(-90 + (i % 3) * 2, d, z); X < W; X += w) if (X > -w) g.drawImage(p, R(X), Y, R(w), R(FAN_CELL * m));
      });
      if (t.big && i === 9) { // the club level between the decks, its suites lit
        const h = R(2.3 * sc);
        g.fillStyle = shade('#232848', A.dim * 0.4); g.fillRect(0, R(y) + 2, W, h);
        g.fillStyle = t.light === 'day' ? '#8fb4d8' : '#ffd98a';
        for (let X = this.px(-90, d, z); X < W; X += 3.4 * sc) g.fillRect(R(X), R(y + h * 0.35), R(2.5 * sc), Math.max(1, R(h * 0.36)));
      }
    }

    // the grass, one row of the screen at a time
    for (let Y = Math.max(0, wall); Y < H; Y++) {
      const q = (H * LOW - Y) / F, dx = (q * BACK) / (SN - q * CS), depth = BACK + dx * CS, k = F / depth, along = (F * SN * BACK) / (depth * depth);
      const yard = s.ballOn + cam.d + dx, st = yard >= 100 ? far : yard < 0 ? near : this.field!;
      const z = st.sizes[along > 6.5 ? 0 : along > 3.2 ? 1 : along > 1.7 ? 2 : 3], w = W / k;
      g.drawImage(z.c, (44 + cam.u - w / 2) * z.across, clamp(Math.floor((st.to - yard) * z.along), 0, z.c.height - 1), w * z.across, 1, 0, Y, W, 1);
    }
    // the yard lines, then the line of scrimmage and the line to gain
    const line = (yard: number, wide: number, color: string) => {
      const d = yard - s.ballOn, y = this.py(d); if (y < wall || y > H + 4) return;
      const h = Math.max(this.py(d - wide / 2) - this.py(d + wide / 2), 0), x0 = R(this.px(-SIDE, d)), x1 = R(this.px(SIDE, d));
      g.globalAlpha = clamp(h * 1.15, 0.42, 1); g.fillStyle = color; g.fillRect(x0, R(y - h / 2), x1 - x0, Math.max(1, R(h))); g.globalAlpha = 1;
    };
    for (let y = 0; y <= 100; y += 5) line(y, y % 100 ? 0.28 : 0.5, '#fbf8ef');
    if (s.players || s.lineToGain < 100) {
      line(s.ballOn, 0.36, '#3f8cff');
      if (s.lineToGain < 100) line(s.lineToGain, 0.38, '#ffd83d');
    }

    // the wall and its signs
    const sc = this.scale(deep), h = R(WALL_Z * sc), u = Math.max(1, R(h / 14)), pads = signColors(t);
    if (wall > 0) {
      for (let i = 0; i < 6; i++) {
        const a = R(this.px(-39 + i * 13, deep)), b = R(this.px(-26 + i * 13, deep)), [bg, ink] = pads[i % pads.length], sign = t.signs[i % t.signs.length];
        g.fillStyle = shade(bg, A.dim * 0.6); g.fillRect(a, wall - h, b - a, h);
        if (h >= 8 && (sign.length * 6 - 1) * u < b - a - 4) letters(g, sign, (a + b) / 2, wall - h + (h - 7 * u) / 2, u, shade(ink, A.dim * 0.4));
      }
      g.fillStyle = shade(pads[0][0], 0.3 + A.dim * 0.4); g.fillRect(0, wall - h, W, Math.max(1, R(h / 9)));
      g.fillStyle = shade('#172a63', A.dim); g.fillRect(0, wall - 2, W, 3);
    }
    for (const side of [-1, 1]) this.stand(g, s, side, deep, bob);
  }

  /** The stands along a sideline, running away from us. */
  private stand(g: CanvasRenderingContext2D, s: Shot, side: number, deep: number, bob: (n: number, k: number) => number): void {
    const { W } = this, t = s.theme, A = AIR[t.light], sheet = this.fans!.singles, from = this.cam.d - 6, wallU = WALL_U * side, pad = signColors(t)[0][0];
    const face = (u: number, z0: number, z1: number, f: string) => {
      g.fillStyle = f; g.beginPath();
      [[deep, z0], [from, z0], [from, z1], [deep, z1]].forEach(([d, z], i) => { const x = R(this.px(u, d, z)), y = R(this.py(d, z)); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.fill();
    };
    for (let r = ROWS - 1; r >= 0; r--) {
      const [back, z] = this.rowAt(r, t.big), u = wallU + side * (0.2 + back * 1.06), out = (d: number) => { const X = this.px(u, d, z); return X < -20 || X > W + 20; };
      if (out(deep)) continue; // even its far end is off the picture
      face(u, 0, z + 0.6, shade('#4a4f78', A.dim - 0.2 - r * 0.012));
      for (let d = deep - 0.5, i = r * 5; d > from; i++) {
        const k = this.scale(d, z) / FAN_DOTS;
        if (out(d)) break; // from here on they are all behind the edge
        const X = this.px(u, d, z), Y = this.py(d, z);
        if (Y > -16) {
          const size = nearestSize(k), m = k / FAN_SIZES[size], c = (i * 7 + r * 3) % 14, w = FAN_CELL * m;
          g.drawImage(sheet.canvas, c * FAN_CELL, size * FAN_CELL, FAN_CELL, FAN_CELL, R(X - 20 * m), R(Y - 18 * m - bob(i * 1.3, k)), R(w), R(w));
        }
        d -= Math.max(1.15, 1.05 / k);
      }
    }
    face(wallU, 0, WALL_Z, shade(pad, A.dim * 0.6));
    face(wallU, WALL_Z - 0.2, WALL_Z, shade(pad, 0.3 + A.dim * 0.4));
  }

  /** What lies on the grass: routes, rings, the landing oval, the CPU QB's eyes. */
  private marks(g: CanvasRenderingContext2D, s: Shot): void {
    const { sim } = s, before = sim.phase === 'presnap', live = sim.phase === 'live';
    if (s.onOffense && (before || live)) {
      const fade = before ? 1 : 1 - ease(sim.t / 1.1);
      if (fade > 0.02) for (const r of sim.receivers) this.route(g, r, fade * 0.95);
      for (const r of sim.receivers) this.ring(g, uOf(r.x), dOf(r.y), 1.15, 1.15, r.color);
    }
    const me = s.onOffense ? null : sim.user;
    if (me) this.ring(g, uOf(me.x), dOf(me.y), 1.3, 1.3, '#ffe14a');
    if (s.aim) {
      const a = s.aim, u = uOf(a.to.x), d = dOf(a.to.y), q = sim.qb, dir = Math.atan2(uOf(q.x) - u, dOf(q.y) - d), c = a.pressured ? '#ff9a3c' : '#ffe14a';
      this.ring(g, u, d, a.lat / YD, a.along / YD, c, dir, 0.5);
      this.ring(g, u, d, Math.max(0.5, (a.lat / YD) * a.inner), Math.max(0.5, (a.along / YD) * a.inner), c, dir);
    } else if (s.onOffense && sim.phase === 'air' && sim.ball) this.ring(g, uOf(sim.ball.aim.x), dOf(sim.ball.aim.y), 1.6, 1.6, '#ffffff');
    if (s.eyes && live) { // where he's looking: dots on the grass, orange when he's about to let go
      const u = uOf(sim.qb.x), d = dOf(sim.qb.y), du = Math.cos(s.eyes.angle), dd = -Math.sin(s.eyes.angle), f = s.eyes.hot ? '#ff9a3c' : '#ffe14a';
      for (let i = 2; i < 10; i += s.eyes.hot ? 0.5 : 1) this.spot(g, u + du * i, d + dd * i, f, 1);
      for (const w of [-1, 1]) for (let k = 0.5; k <= 1.6; k += 0.5) this.spot(g, u + du * (10 - k) - dd * w * k, d + dd * (10 - k) + du * w * k, f, 1);
    }
  }

  private spot(g: CanvasRenderingContext2D, u: number, d: number, f: string, r: number): void {
    const X = R(this.px(u, d)), Y = R(this.py(d));
    g.fillStyle = INK; g.fillRect(X - r - 1, Y - r, r * 2 + 3, r * 2 + 2);
    g.fillStyle = f; g.fillRect(X - r, Y - r + 1, r * 2 + 1, r * 2);
  }

  /** A dotted ring on the grass: ru yards across, rd yards along (turned by dir). */
  private ring(g: CanvasRenderingContext2D, u: number, d: number, ru: number, rd: number, f: string, dir = 0, alpha = 1): void {
    const s = this.scale(d), n = clamp(R((ru + rd) * s * 0.42), 14, 64), sn = Math.sin(dir), cs = Math.cos(dir);
    g.globalAlpha = alpha;
    for (const q of [2, 0]) {
      g.fillStyle = q ? INK : f;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, x = Math.cos(a) * ru, y = Math.sin(a) * rd, U = u + x * cs + y * sn, D = d - x * sn + y * cs;
        g.fillRect(R(this.px(U, D)) - 1 - q / 2, R(this.py(D)) - 1 - q / 2, 2 + q, 2 + q);
      }
    }
    g.globalAlpha = 1;
  }

  private route(g: CanvasRenderingContext2D, r: Actor, alpha: number): void {
    let x = r.x, y = r.y, X0 = this.px(uOf(x), dOf(y)), Y0 = this.py(dOf(y));
    g.globalAlpha = alpha;
    const pts = r.path.slice(r.leg);
    pts.forEach((q, i) => {
      const n = Math.max(1, Math.ceil(Math.hypot(q.x - x, q.y - y) / 1.2));
      for (let k = 1; k <= n; k++) {
        const u = uOf(lerp(x, q.x, k / n)), d = dOf(lerp(y, q.y, k / n)), X = this.px(u, d), Y = this.py(d);
        const last = i === pts.length - 1 && k === n;
        if (!last && Math.hypot(X - X0, Y - Y0) < 7) continue;
        const w = last ? 2 : 1;
        g.fillStyle = INK; g.fillRect(R(X) - w - 1, R(Y) - w, w * 2 + 3, w * 2 + 2);
        g.fillStyle = r.color; g.fillRect(R(X) - w, R(Y) - w + 1, w * 2 + 1, w * 2);
        X0 = X; Y0 = Y;
      }
      x = q.x; y = q.y;
    });
    g.globalAlpha = 1;
  }

  /** The ball's path from the QB's hand: height in yards, f of the way there. */
  private arc(from: Vec, to: Vec, end: number, f: number): [number, number, number] {
    const yd = Math.hypot(to.x - from.x, to.y - from.y) / YD, peak = clamp(yd * 0.155, 0.35, 8);
    return [lerp(uOf(from.x) + 0.6, uOf(to.x), f), lerp(dOf(from.y), dOf(to.y), f), lerp(HAND, end, f) + 4 * peak * f * (1 - f)];
  }

  private arcDots(g: CanvasRenderingContext2D, s: Shot): void {
    const q = s.sim.qb, a = s.aim!, from = { x: q.x, y: q.y - 3 }, n = clamp(R(Math.hypot(a.to.x - q.x, a.to.y - q.y) / YD / 1.4), 6, 24), march = (this.clock * 2) % 1;
    for (let i = 1; i < n; i++) {
      const [u, d, z] = this.arc(from, a.to, 0.3, (i + march) / n), X = R(this.px(u, d, z)), Y = R(this.py(d, z));
      g.fillStyle = INK; g.fillRect(X - 2, Y - 2, 5, 5);
      g.fillStyle = '#ffe14a'; g.fillRect(X - 1, Y - 1, 3, 3);
    }
  }

  private shadow(g: CanvasRenderingContext2D, u: number, d: number, w: number): void {
    const X = R(this.px(u, d)), Y = R(this.py(d)), h = Math.max(1, R(w * 0.36));
    g.fillStyle = 'rgba(20,40,50,0.32)';
    for (let j = -h; j <= h; j++) { const q = R(w * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); g.fillRect(X - q + 2, Y + j, q * 2, 1); }
  }

  /** The 22 players and the ball. */
  private cast(g: CanvasRenderingContext2D, s: Shot, jobs: [number, () => void][]): void {
    const { sim } = s, seen: { p: Actor; m: Body; k: number }[] = [];
    for (const p of sim.actors) {
      const m = this.bodies.get(p)!, k = this.scale(m.d) * TALL, X = this.px(m.u, m.d), Y = this.py(m.d);
      if (Y < -50 || Y > this.H + 90 || X < -50 || X > this.W + 50) continue;
      seen.push({ p, m, k });
      this.shadow(g, m.u, m.d, (m.look.big ? 15 : 12) * k * (1 - m.z * 0.18) * (m.b[1] > 1.2 ? 2 : 1));
    }
    for (const { m, k } of seen) { // half of them get a new drawing each frame
      if (m.drawn && (m.cell + this.tick) & 1 && !s.still) continue;
      m.drawn = true;
      const c = this.sheet.cells[m.cell];
      c.ox = FOOT_X; c.oy = FOOT_Y;
      drawBody(c, m.look, m.b, Math.min(k, 1), m.yaw, m.gaze, m.ball);
    }
    this.sheet.upload();
    for (const { p, m, k } of seen) {
      jobs.push([m.d, () => {
        const X = R(this.px(m.u, m.d)), Y = R(this.py(m.d)) - R(m.z * this.scale(m.d));
        this.sheet.draw(g, m.cell, X - FOOT_X, Y - FOOT_Y);
        if (p.user && !s.onOffense) { // your man: a marker over his head
          const y = Y - R(88 * k);
          for (const [e, f] of [[1, INK], [0, C.yellow]] as const) { g.fillStyle = f; for (let i = 0; i < 4; i++) g.fillRect(X - 4 + i - e, y - 5 + i - e, 9 - i * 2 + e * 2, 1 + e * 2); }
        }
      }]);
    }
    const b = this.ballAt(s);
    if (b) jobs.push([b[1] - 0.05, () => this.ball(g, s, b)]);
  }

  /** The ball when nobody has it: on the grass, on its way back from the center, in the air, or bouncing. */
  private ballAt(s: Shot): [number, number, number] | null {
    const { sim } = s, bu = sim.ballX, b = sim.ball;
    if (sim.phase === 'presnap') return [bu, -0.15, 0.2];
    if (sim.phase === 'live' && !b) {
      if (sim.t >= 0.2 || sim.play.run === 'sneak') return null;
      const k = sim.t / 0.2;
      return [lerp(bu, uOf(sim.qb.x), k), lerp(-0.5, dOf(sim.qb.y) + 0.4, k), 1.4];
    }
    if (!b || b.carrier) return null;
    const end = this.jumpBall(sim) ? 3.3 : 2.1;
    if (sim.phase === 'air') return this.arc(b.from, b.to, end, clamp(b.t / b.dur, 0, 1));
    if (!this.loose) return null;
    const t = this.clock - this.loose.at, fall = Math.sqrt(this.loose.from / 6), n = Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y) || 1, on = 2.6 * (1 - Math.exp(-t * 1.8));
    const z = t < fall ? this.loose.from - 6 * t * t : Math.abs(Math.sin((t - fall) * 7)) * 1 * Math.exp(-(t - fall) * 2.6);
    return [uOf(b.to.x) + ((b.to.x - b.from.x) / n) * on, dOf(b.to.y) - ((b.to.y - b.from.y) / n) * on, z + 0.2];
  }

  private ball(g: CanvasRenderingContext2D, s: Shot, [u, d, z]: [number, number, number]): void {
    const { sim } = s, k = this.scale(d, z), X = this.px(u, d, z), Y = this.py(d, z), fly = sim.phase === 'air' && !!sim.ball;
    if (z > 0.3) { g.fillStyle = 'rgba(20,40,50,0.42)'; g.fillRect(R(this.px(u, d)) - 4, R(this.py(d)) - 1, 8, 3); }
    let angle = 0.2 + (this.loose ? (this.clock - this.loose.at) * 9 * Math.exp(-(this.clock - this.loose.at)) : 0);
    if (fly) {
      const b = sim.ball!, end = this.jumpBall(sim) ? 3.3 : 2.1, f = clamp(b.t / b.dur, 0, 1), n = this.arc(b.from, b.to, end, Math.min(1, f + 0.03));
      angle = Math.atan2(Y - this.py(n[1], n[2]), this.px(...n) - X);
      for (let i = 1; i < 10; i++) { // a fading trail
        const q = f - i * 0.028; if (q < 0) break;
        const p = this.arc(b.from, b.to, end, q), w = Math.max(1, 5 - (i >> 1));
        g.fillStyle = `rgba(255,250,235,${0.55 - i * 0.055})`;
        g.fillRect(R(this.px(...p)) - (w >> 1), R(this.py(p[1], p[2])) - (w >> 1), w, w);
      }
    }
    const c = this.ballPx.cells[0];
    c.ox = c.oy = 20;
    drawBall(c, clamp(k * 0.36, 3.4, 8), angle);
    this.ballPx.upload();
    this.ballPx.draw(g, 0, R(X) - 20, R(Y) - 20);
  }

  /** Teammates and opponents watching from the sidelines: you on the left. */
  private sidelines(g: CanvasRenderingContext2D, s: Shot, jobs: [number, () => void][]): void {
    const left = s.onOffense ? s.offKit : s.defKit, right = s.onOffense ? s.defKit : s.offKit, first = Math.ceil((s.ballOn + 3) / 3.7), key = `${this.themeKey}${s.onOffense}`;
    if (key !== this.benchKey || !this.bench.length) {
      this.benchKey = key;
      this.bench = Array.from({ length: 16 }, (_, i) => {
        const pose: PoseName = i % 3 ? 'idle' : 'hips';
        const look = lookOf(`B${i}`, i % 4 === 0 ? 'ol' : ['wr', 'lb', 'db', 'te'][i % 4], i & 1 ? right : left);
        return { u: (i & 1 ? 1 : -1) * (29.2 + ((i >> 1) % 2)), yard: 0, look, pose, b: [...POSES[pose]] };
      });
      this.tick = 0;
    }
    const cheer = s.sim.phase === 'done' && s.players && (s.party || s.sim.result === 'int');
    this.bench.forEach((m, i) => {
      m.yard = (first + (i >> 1)) * 3.7 + (i % 3) * 0.4;
      const d = m.yard - s.ballOn, mine = !(i & 1), up = cheer && mine === (s.party || !s.onOffense);
      const X = this.px(m.u, d), Y = this.py(d), k = Math.min(this.scale(d) * TALL, 0.78);
      if (m.yard > 108 || X < -30 || X > this.W + 30 || Y < -10 || Y > this.H + 60) return;
      if (this.tick < 3 || (this.tick + i) % 8 === 0) {
        const goal = POSES[up ? 'cheer' : m.pose], c = this.side.cells[i];
        for (let n = 0; n < 16; n++) m.b[n] = lerp(m.b[n], goal[n] + (n ? 0 : Math.sin(this.clock * 3 + i) * 0.8), 0.6);
        c.ox = 48; c.oy = 80;
        drawBody(c, m.look, m.b, k, m.u < 0 ? 1.9 : -1.9, m.u < 0 ? 1.9 : -1.9, null);
      }
      const hop = up ? Math.abs(Math.sin(this.clock * 7 + i)) * 0.5 : 0;
      jobs.push([d, () => { this.shadow(g, m.u, d, 12 * k); this.side.draw(g, i, R(X) - 48, R(Y) - R(hop * this.scale(d)) - 80); }]);
    });
    if (this.tick < 3 || this.tick % 2 === 0) this.side.upload();
  }

  private pylon(g: CanvasRenderingContext2D, u: number, d: number): void {
    const X = R(this.px(u, d)), Y = R(this.py(d)), s = this.scale(d), w = Math.max(2, R(0.42 * s)), h = Math.max(3, R(1.1 * s));
    if (Y < 0 || Y > this.H + h) return;
    g.fillStyle = INK; g.fillRect(X - 1, Y - h - 1, w + 2, h + 2);
    g.fillStyle = '#ff8a2e'; g.fillRect(X, Y - h, w, h);
    g.fillStyle = '#ffb56b'; g.fillRect(X, Y - h, w >> 1, h);
  }

  private goalpost(g: CanvasRenderingContext2D, d: number): void {
    const P = (u: number, z: number) => [R(this.px(u, d, z)), R(this.py(d, z))], w = Math.max(1, R(this.scale(d) * 0.17));
    const parts = [[P(0, 3.4), P(0, 0)], [P(-3.1, 3.4), P(3.1, 3.4)], [P(-3.1, 13), P(-3.1, 3.4)], [P(3.1, 13), P(3.1, 3.4)]];
    if (P(0, 0)[1] < 0) return;
    // (the uprights lean out with the lens: a straight bar from the crossbar up looks right at this size)
    for (const p of parts.slice(2)) p[0][0] = p[1][0];
    for (const [o, f] of [[w + 1, INK], [w, '#ffcb2e']] as const) for (const [a, b] of parts) { g.fillStyle = f; g.fillRect(a[0] - o + 1, a[1] - o + 1, b[0] - a[0] + o * 2 - 1, b[1] - a[1] + o * 2 - 1); }
    g.fillStyle = '#fff0a8';
    for (const [a, b] of parts) g.fillRect(a[0], a[1], Math.max(1, b[0] - a[0]), Math.max(1, b[1] - a[1]));
  }

  private partyAt = -1;
  private confetti(g: CanvasRenderingContext2D, s: Shot): void {
    if (this.partyAt < 0) this.partyAt = this.clock;
    const k = this.clock - this.partyAt, r = rng(3), cols = [s.theme.home[0], '#ffcb2e', '#ffffff', '#ff7d6b', '#7be08a'];
    for (let i = 0; i < 90; i++) {
      const x = r() * this.W + Math.sin(k * 3 + i) * 8, y = -20 - r() * this.H * 0.5 + k * (110 + r() * 60);
      g.fillStyle = cols[i % 5]; g.fillRect(R(x), R(y), 3, Math.abs(Math.sin(k * 7 + i)) > 0.5 ? 4 : 2);
    }
  }
}

const nearestSize = (k: number): number => { let best = 0; FAN_SIZES.forEach((f, i) => { if (Math.abs(f - k) < Math.abs(FAN_SIZES[best] - k)) best = i; }); return best; };

/** The wall's pads: background and lettering, in the home colours. */
function signColors(t: Theme): [string, string][] {
  const [a, b] = t.home, on = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 150 ? '#23233a' : '#ffffff'; };
  return [[a, on(a)], [b, on(b)], ['#f2f0ea', '#24305f']];
}
