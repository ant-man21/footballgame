// The field as you play it: a camera low behind the quarterback (the phone held sideways), the
// players as small people who move and turn, the ball, the aim and the stadium around it all.
// It only looks at the simulation; nothing here changes a play. The picture is made in memory (px.ts)
// and goes to the canvas in one piece, so throwing (when the camera starts to move) costs no more than waiting.
// Field coordinates: u = yards across (0 = the middle, + = right), d = yards downfield from the
// line of scrimmage, z = yards off the ground. World pixels (sim.ts) convert with uOf() / dOf().
import { runPath } from './playbook/plays';
import { PITCH as TOSSED } from './rungame';
import { AIR, FAN_DOTS, FAN_SIZES, Fans, HALF, ROWS, SIDE, type Strip, type Theme, letters, paintEnd, paintField, paintSky, rng } from './arena';
import { type Bones, type Hold, INK, type Look, otherWay, POSES, type PoseName, drawBall, drawBody, effort, handOnPicture, lookOf, running, turnOver, turnTo } from './body';
import { CX, LOS_Y, TIME_SCALE, YD } from './config';
import { Px, pack, shade } from './px';
import { jerseyOf } from './ratings';
import type { Actor, Ball, Sim } from './sim';
import type { TeamColor } from './sprites';
import { type Vec, clamp, dist, lerp } from './util';

const TAU = Math.PI * 2, R = Math.round;
const uOf = (x: number) => (x - CX) / YD, dOf = (y: number) => (LOS_Y - y) / YD;
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// the camera: tilted down PITCH, BACK yards from the spot it looks at; that spot sits at LOW of the picture's height
const PITCH = 0.62, SN = Math.sin(PITCH), CS = Math.cos(PITCH), BACK = 35, LOW = 0.715, WIDTH = 43.5;
const CLOSEST = 1.04, FARTHEST = 0.8, DEEP = 24, ROOM = 1.7, ON = 11, WIDEST = 25; // framing a play: the zoom, how deep the routes that have to fit go, the yards kept clear beside a man, how far he runs on past his route, and how near the sideline still counts
const MAN = 2.9, TALL = MAN / 80; // yards: players are drawn a little bigger than life (2 yards) so you can read them; and yards per life-size dot
const HAND = MAN * 0.8, CHEST = MAN * 0.665, GRASS = 0.18; // yards: how high the ball leaves the QB's hand, is caught, and lies on the grass
const FALL = 19; // yards a second, every second: a loose ball drops fast

const GAP = 5; // yards from the end line to the wall
const WALL_U = 33.4, WALL_Z = 1.7;

const CELL_W = 248, CELL_H = 220, FOOT_X = 124, FOOT_Y = 170, BIGGEST = 1.5; // a player's own picture, where his feet are on it, and the most he's ever blown up
const EDGE = pack(INK), WHITE = pack('#fbf8ef'), YELLOW = pack('#ffe14a'), ORANGE = pack('#ff9a3c'), SHADE = pack('#142832'), PALE = pack('#fffaeb'), DUST = pack('#f0f8d6');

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

/** How he goes up for a ball: what his hands do, which side they reach to, which way he turns, on his feet or in the air. */
interface Grip { arms: 'grab' | 'over' | 'snatch' | 'swat' | 'onehand' | 'onehandL'; side: number; yaw: number; jump: boolean; full?: 'layout' | 'toe' } // full: with his whole body
const inHand = (g: Grip): Hold => g.arms === 'onehandL' ? 'left' : g.arms === 'onehand' || (g.arms === 'swat' && !g.full) ? 'high' : 'hold';
/** One player's body between frames. */
interface Body {
  cell: number; look: Look; kit: TeamColor; u: number; d: number; vu: number; vd: number; z: number; yaw: number; gaze: number;
  au: number; ad: number; // how he's speeding up, slowing down or cutting (yards a second, every second)
  off: Bones; // what's left of his last pose: it melts away
  b: Bones; run: number; hard: number; // hard: how long his strides are (effort())
  pose: string; since: number; ball: Hold; drawn: boolean; grip: Grip | null; over: boolean;
  hop: number; go: { u: number; d: number; z: number }; // how high his legs take him; the last bit he goes to get his hands on the ball (yards from where the sim has him)
}
interface Act { pose: PoseName | 'run'; arms?: Parameters<typeof running>[2]; side?: number; yaw: number; gaze?: number; ball?: Hold; hop?: number; rate?: number; stiff?: boolean; flip?: boolean; lift?: number; spin?: boolean } // flip: his legs the other way round; lift: yards off the ground; spin: he turns exactly this way, at once
/** Where something is: on the picture, and how far downfield and off the ground. */
interface Spot { x: number; y: number; u: number; d: number; z: number }

interface Puff { u: number; d: number; a: number; s: number }

export class Stage {
  W = 640; // the picture, in art dots
  H = 292;
  /** Logical (HUD) pixels per art dot. */
  unit = 0.6;
  /** How fine the dots are: 1 = the picture 640 dots wide. Marks, dust and the ball are sized with it. */
  fine = 1;
  /** The phone is struggling: save work where it shows least. */
  sparing = false;
  protected o(n: number): number { return Math.max(1, R(n * this.fine)); }
  cam = { u: 0, d: 0, zoom: 1 };
  protected rest = { u: 0, d: 0, zoom: 1 };
  private look = 1; // the camera setting (setLook)
  /** What the notch and the round corners take at the left and the right of the picture (logical pixels): the play is framed between them. */
  safe = { l: 0, r: 0 };
  protected f = 0;
  /** The camera: how far back, how it's tilted (sine and cosine), where the spot it looks at sits in the picture, yards it sees across there. */
  protected lens = { back: BACK, sn: SN, cs: CS, low: LOW, wide: WIDTH };
  /** Added to every man's heading: which way the camera looks (0 = downfield). */
  protected turn = 0;
  protected img = new ImageData(1, 1);
  protected scr = new Px(1, 1); // the picture being made (the dots of img)
  protected cells = Array.from({ length: 24 }, () => { const c = new Px(CELL_W, CELL_H); c.ox = FOOT_X; c.oy = FOOT_Y; return c; });
  protected side = Array.from({ length: 16 }, () => { const c = new Px(150, 150); c.ox = 75; c.oy = 128; return c; });
  protected ballPx = Object.assign(new Px(64, 64), { ox: 32, oy: 32 });
  protected bodies = new WeakMap<Actor, Body>();
  protected bench: { u: number; look: Look; b: Bones; pose: PoseName; k: number }[] = [];
  protected benchFor: TeamColor | null = null;
  protected puffs: Puff[] = [];
  protected clock = 0;
  protected tick = 0;
  protected bg: Px | null = null; // the field and the stands alone, kept while the camera is still
  protected bgKey = '';
  protected bgAge = 0;
  protected theme: Theme | null = null;
  protected field: Strip | null = null;
  protected ends = new Map<string, Strip>();
  fans: Fans | null = null; // (the sideline camera sees the same people)
  protected sky: Px | null = null;
  protected vel = { u: 0, d: 0, zoom: 0 }; // the camera's
  // the ball
  protected who: Actor | null = null; // the man it's coming down to, if anybody can get there
  protected rival: Actor | null = null; // the defender closest to it
  protected stretch: Actor | null = null; // it's out of his reach, but he tries
  protected grab = 0; // how sure that is: 1 = into his hands, 0 = down to the grass
  protected flown: Ball | null = null; // the ball in the air: a new one when it pops up off somebody's hands
  protected up = { u: 0, d: 0, z: 0 }; // where that was
  protected hand = { u: 0, d: 0, z: 0 }; // from where the sim lets go of it to the QB's real hand (yards)
  protected meet = { u: 0, d: 0, z: 0 }; // from the spot it's thrown to, to where the hands that are waiting for it will be
  protected last: Spot | null = null; // where the ball was in the last frame of its flight
  protected shown: Spot | null = null; // where it was last drawn, unless somebody has it
  protected had: Actor | null = null; // who caught it, and when
  protected caughtAt = -9;
  protected pitched: Spot | null = null; // a toss on its way to the back
  protected slip = { u: 0, d: 0, z: 0 }; // how far from his hands it was then: it flies the rest
  protected overAt = -9; // when the play ended
  protected popped: Sim['beat'] = null; // the last beaten man we've seen go down
  protected boom = false;
  protected loose: { u: number; d: number; z: number; vu: number; vd: number; vz: number; g: number; angle: number; spin: number } | null = null;

  /** The picture is w by h art dots, each of them `unit` logical (HUD) pixels. */
  size(w: number, h: number, unit: number): void {
    this.unit = unit;
    if (w === this.W && h === this.H && this.f) return;
    this.W = w; this.H = h;
    const long = Math.max(w, h * 0.72); // (an upright picture: closer, and taller)
    this.f = long * this.focal;
    this.fine = long / 640;
    this.img = new ImageData(w, h);
    this.scr = new Px(w, h, new Uint32Array(this.img.data.buffer));
    this.bg = null; this.sky = null;
  }

  // ---------- the camera ----------
  /** How much the lens magnifies: always from where the camera normally stands, wherever it is right now. */
  protected get focal(): number { return this.lens.back / this.lens.wide; }
  // seen from behind, right on the picture is right on the field and away is downfield; the sideline camera (sideline.ts) turns that round
  protected right(u: number, _d: number): number { return u; }
  protected away(_u: number, d: number): number { return d; }
  protected sc(u: number, d: number, z = 0): number { return this.scale(this.away(u, d), z); }
  protected X(u: number, d: number, z = 0): number { return this.px(this.right(u, d), this.away(u, d), z); }
  protected Y(u: number, d: number, z = 0): number { return this.py(this.away(u, d), z); }
  protected scale(d: number, z = 0): number { const l = this.lens; return (this.f * this.cam.zoom) / (l.back + (d - this.cam.d) * l.cs - z * l.sn); }
  protected px(u: number, d: number, z = 0): number { return this.W / 2 + (u - this.cam.u) * this.scale(d, z); }
  protected py(d: number, z = 0): number { return this.H * this.lens.low - ((d - this.cam.d) * this.lens.sn + z * this.lens.cs) * this.scale(d, z); }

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

  /**
   * Frames the coming play: everybody and every route up to DEEP yards in the part of the picture you can see (not behind
   * the notch), as close as that allows. From a hash that means looking toward the wide side.
   */
  frame(sim: Sim): void {
    const pts: [number, number][] = sim.actors.filter((a) => a.team === 'off').map((a) => [uOf(a.x), dOf(a.y)]);
    for (const r of sim.receivers) {
      for (const q of r.path) if (dOf(q.y) < DEEP) pts.push([uOf(q.x), dOf(q.y)]);
      const a = r.path.at(-2) ?? r, z = r.path.at(-1), n = z ? Math.hypot(z.x - a.x, z.y - a.y) : 0; // he runs on past the end of his route: a flat goes all the way to the sideline
      if (z && n && r.end === 'continue' && dOf(z.y) < DEEP) pts.push([clamp(uOf(z.x + ((z.x - a.x) / n) * ON * YD), -WIDEST, WIDEST), dOf(z.y)]);
    }
    const d = sim.play?.screen ? -3 : sim.play?.rollout ? -1.2 : 0, half = this.W / 2, left = half - this.safe.l / this.unit, right = half - this.safe.r / this.unit;
    for (let zoom = CLOSEST; ; zoom -= 0.01) { // the closest look that has room for all of them, and where to look then
      let from = -99, to = 99;
      for (const [pu, pd] of pts) { const yds = (BACK + (pd - d) * CS) / (this.f * zoom); from = Math.max(from, pu + ROOM - right * yds); to = Math.min(to, pu - ROOM + left * yds); }
      if (from > to && zoom > FARTHEST) continue;
      this.rest = { u: (from + to) / 2, d, zoom: zoom * this.look };
      return;
    }
  }

  /** The camera setting: this much closer (over 1) or farther (under 1) than the look that just fits the play. At once, whatever is going on. */
  setLook(look: number): void {
    const k = look / this.look;
    this.look = look; this.rest.zoom *= k; this.cam.zoom *= k;
  }

  /** Frames the play and goes straight there: the next snap. */
  cut(sim: Sim): void {
    this.frame(sim);
    this.cam = { ...this.rest };
    this.vel = { u: 0, d: 0, zoom: 0 };
    this.puffs = [];
    this.who = this.rival = this.stretch = this.had = this.last = this.loose = this.flown = this.pitched = null;
    this.grab = 0;
  }

  protected follow(sim: Sim, ballOn: number, dt: number): void {
    const want = { ...this.rest }, goal = 100 - ballOn;
    let secs = 0.42;
    if (sim.phase === 'air' && sim.ball) { // with the ball, but not all the way: the defenders stay in the picture
      const to = sim.ball.to;
      want.d = Math.max(this.rest.d, dOf(to.y) * 0.5 - 1);
      want.u = lerp(this.rest.u, uOf(to.x), 0.5);
      secs = 0.5;
    } else if (sim.carrier) {
      want.d = Math.max(this.rest.d, dOf(sim.carrier.y) - 5);
      want.u = lerp(this.rest.u, uOf(sim.carrier.x), 0.75);
      if (sim.handed) secs = 0.6;
      want.zoom = Math.max(this.rest.zoom, (sim.handed ? 1.12 : 0.97) * this.look); // (a run: closer, the holes are small)
    } else if (sim.phase === 'done') { want.d = this.cam.d; want.u = this.cam.u; }
    want.d = Math.min(want.d, Math.max(this.rest.d, goal - 5));
    want.u = clamp(want.u, -12, 12);
    if (dt > 0) this.glide(want, secs, dt);
  }

  protected glide(want: { u: number; d: number; zoom: number }, secs: number, dt: number): void {
    for (const k of ['u', 'd', 'zoom'] as const) { // a spring that doesn't bounce: starts and stops gently
      const w = 2 / secs, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), off = this.cam[k] - want[k], t = (this.vel[k] + w * off) * dt;
      this.vel[k] = (this.vel[k] - w * t) * e;
      this.cam[k] = want[k] + (off + t) * e;
    }
  }

  // ---------- the players ----------
  protected bodyOf(p: Actor, i: number, s: Shot): Body {
    const kit = p.team === 'off' ? s.offKit : s.defKit;
    let m = this.bodies.get(p);
    if (!m || m.kit !== kit) {
      const yaw = p.team === 'off' ? 0 : Math.PI, act = this.act(p, null, s);
      m = {
        cell: i, look: lookOf(p.pl?.name ?? p.id, p.kind, kit, jerseyOf(p.pl)), kit, u: uOf(p.x), d: dOf(p.y), vu: 0, vd: 0, z: 0, yaw, gaze: yaw, au: 0, ad: 0, hop: 0, go: { u: 0, d: 0, z: 0 }, off: new Array(20).fill(0),
        b: [...POSES[act.pose === 'run' ? 'idle' : act.pose]], run: (i * 1.7) % TAU, hard: 0.1, pose: '', since: this.clock, ball: null, drawn: false, grip: null, over: false,
      };
      this.bodies.set(p, m);
    }
    m.cell = i;
    return m;
  }

  /** Who can get to where the ball comes down: the receiver it's for, else whoever is close enough. */
  protected reacher(sim: Sim): Actor | null {
    const b = sim.ball!;
    if (b.off) return b.off.p; // they've made up their minds
    if (b.off === null && b.def && b.def.gap < (b.tip ? 1.5 : 2) * YD) return b.def.p;
    const left = b.dur - b.t, short = (p: Actor, reach: number) => dist(p, b.to) - p.speed * left - reach; // > 0: he won't make it
    const it = sim.intended ?? sim.target;
    if (it && (sim.intended ? short(it, 7) : dist(sim.routeAhead(it, left), b.to) - 9) < 0) return it;
    let best: Actor | null = null, gap = 0;
    for (const p of sim.actors) {
      if (p.job !== 'route' && p.job !== 'man' && p.job !== 'zone') continue;
      const g = short(p, p.team === 'off' ? 6 : 4) + p.speed * left * 0.35;
      if (g < gap) { best = p; gap = g; }
    }
    return best;
  }

  /** How he'll go for it: in front of him, over the shoulder, up high; off the ground when somebody else wants it too. */
  protected gripFor(p: Actor, m: Body, sim: Sim): Grip {
    const plan = sim.ball!.off?.p === p ? sim.ball!.off : sim.ball!.def?.p === p ? sim.ball!.def : null;
    if (plan && plan.how !== 'stride' && plan.how !== 'high') {
      const to = Math.atan2(plan.dir.x, -plan.dir.y), going = Math.hypot(m.vu, m.vd) > 2 ? Math.atan2(m.vu, m.vd) : m.yaw, near = dist(p, sim.ball!.to) < 0.5 * YD;
      if (plan.how === 'dive') return { arms: p.team === 'def' && !sim.ball!.tip ? 'swat' : 'grab', side: 0, yaw: near ? going : to, jump: true, full: 'layout' };
      if (plan.how === 'toe') return { arms: 'snatch', side: 0, yaw: (sim.ball!.to.x > CX ? 1 : -1) * 1.15, jump: false, full: 'toe' };
      const rel = near ? 0.4 : turnTo(going, to); // one hand: whichever is on that side
      return { arms: rel > 0 ? 'onehand' : 'onehandL', side: Math.abs(rel) > 1 ? Math.sign(rel) * 4 : 0, yaw: going + clamp(rel, -0.6, 0.6), jump: dist(sim.ball!.from, sim.ball!.to) > 12 * YD };
    }
    const b = sim.ball!, u = uOf(b.from.x) - m.u, back = Math.atan2(u, dOf(b.from.y) - m.d), speed = Math.hypot(m.vu, m.vd), face = speed > 2 ? Math.atan2(m.vu, m.vd) : back;
    const rel = turnTo(face, back), far = dist(b.from, b.to) / YD, crowd = sim.actors.some((q) => q.team !== p.team && dist(q, b.to) < 2.2 * YD && q.job !== 'block' && q.job !== 'rush');
    const jump = crowd && far > 11, side = Math.sign(rel);
    if (Math.abs(rel) > 2.1) return { arms: jump ? 'snatch' : 'over', side: side * 3, yaw: face, jump };
    return { arms: jump || (crowd && far > 6) ? 'snatch' : 'grab', side: Math.abs(rel) > 0.9 ? side * 3 : 0, yaw: face + clamp(rel, -0.9, 0.9), jump };
  }

  /** What a player is doing right now, and which way he faces. m: his body (null = he's just lined up). */
  protected act(p: Actor, m: Body | null, s: Shot): Act {
    const { sim } = s, off = p.team === 'off', front = off ? 0 : Math.PI, u = uOf(p.x), d = dOf(p.y);
    const vu = m?.vu ?? 0, vd = m?.vd ?? 0, speed = Math.hypot(vu, vd), i = m?.cell ?? 0;
    const line = p.kind === 'ol' || p.kind === 'dl', going = speed > 0.6 ? Math.atan2(vu, vd) : m?.yaw ?? front;
    const toward = (x: number, y: number) => Math.atan2(uOf(x) - u, dOf(y) - d);
    const qb = sim.qb;

    if (sim.phase === 'presnap') {
      const scan = Math.sin(this.clock * 0.9 + i * 2.1) * Math.min(1, 1.5 * Math.abs(Math.sin(this.clock * 0.35 + i))); // looking around
      if (p === qb) return { pose: 'gun', yaw: 0, gaze: scan * 0.95 };
      if (line || (p.kind === 'te' && d > -1.6 && Math.abs(u - sim.ballX) < 9)) return { pose: 'stance', yaw: front };
      if (p.kind === 'lb' || p.kind === 'db') return speed > 1 ? { pose: 'run', arms: 'ready', yaw: front } : { pose: p.kind === 'db' && i % 2 ? 'split' : 'ready', yaw: front, gaze: front + scan * 0.6 };
      return { pose: 'split', yaw: 0, gaze: p.kind === 'rb' ? scan * 0.5 : turnTo(0, Math.sign(sim.ballX - u) * 0.5) };
    }
    if (sim.phase === 'done') {
      const down = sim.result === 'sack' ? qb : (sim.result === 'catch' || sim.result === 'run') && !sim.touchdown && (!sim.outOfBounds || sim.wrap) ? sim.carrier : null;
      const has: Hold = p === sim.ball?.carrier || (p === qb && !sim.ball) ? 'tuck' : null, ago = this.clock - this.overAt;
      if (m?.grip?.full === 'layout' && (ago < 0.9 || !(sim.touchdown && has))) return { pose: ago < 0.07 ? 'layout' : 'dive', yaw: m.grip.yaw, ball: has && 'hold', rate: 20, stiff: true }; // he laid out for it: down he goes, and slides
      if (m?.grip?.full === 'toe' && ago < 0.3) return this.gripAct(m, has && 'hold');
      if (m?.grip?.full === 'toe' && has && !sim.touchdown && ago < 1.2) return { pose: 'dive', yaw: m.grip.yaw, ball: 'hold', rate: 13, stiff: true }; // and over the line he goes
      if (m?.grip && p !== down && (has ? this.clock - this.caughtAt < 0.3 : sim.result === 'inc' && ago < 0.2)) return this.gripAct(m, has && inHand(m.grip)); // still coming down with it, or it went through his hands
      const flat = sim.hit === 'big' ? 1.35 : 0.85; // how long he stays down
      if (p === down && ago > flat && !sim.actors.some((q) => q === sim.tackler && sim.hit === 'wrap' && ago < 1.1)) { // up again; and if that moved the chains, he says so
        const first = d > s.lineToGain - s.ballOn - 0.2 && s.lineToGain < 100;
        return ago < flat + 0.26 ? { pose: 'up', yaw: m?.yaw ?? 0, ball: has, rate: 12, stiff: true } : { pose: first ? 'point' : 'idle', yaw: first ? 0 : m?.yaw ?? 0, ball: first ? 'tuckL' : has, rate: first ? 20 : 12, stiff: true };
      }
      if (p === down) {
        if (sim.hit === 'big') return { pose: 'back', yaw: m?.yaw ?? 0, ball: has, rate: 24, stiff: true, lift: ago < 0.3 ? Math.sin((ago / 0.3) * Math.PI) * 0.55 : 0 }; // off his feet and onto his back
        if (sim.hit === 'wrap' && ago < 0.13) return { pose: 'buckle', yaw: m?.yaw ?? 0, ball: has, rate: 26, stiff: true };
        return { pose: sim.hit === 'wrap' && i % 3 === 0 ? 'back' : 'dive', yaw: m?.yaw ?? 0, ball: has, rate: 15, stiff: true };
      }
      const up = 0.6 + (i % 4) * 0.07, stop = !!down && !off && (sim.result === 'sack' || dOf(down.y) < -0.4); // they threw him for a loss
      if (stop && p === (sim.tackler ?? null) && ago > up + 0.24) return { pose: 'flex', yaw: Math.PI, gaze: Math.PI, hop: ago < 1.7 ? 0.22 : 0, rate: 22 };
      if (down && !off && ago > up && m && (m.pose === 'dive' || m.pose === 'up')) return ago < up + 0.24 ? { pose: 'up', yaw: m.yaw, rate: 13, stiff: true } : { pose: 'idle', yaw: m.yaw, rate: 11, stiff: true };
      if (down && !off && ago < up && (p === sim.tackler || Math.hypot(p.x - down.x, p.y - down.y) < (sim.tackler ? 1.3 : 2.6) * YD)) return { pose: 'dive', yaw: toward(down.x, down.y), rate: 16, stiff: true, lift: p === sim.tackler && sim.hit !== 'trip' ? 0.3 : 0 }; // on top of him
      const happy = sim.touchdown ? off : sim.result === 'int' ? !off : sim.result === 'sack' && !off && p.kind === 'dl';
      if (!down && speed > 2.4) return { pose: 'run', arms: has ? 'carry' : '', yaw: going, ball: has }; // running it out
      if (happy) return { pose: 'cheer', yaw: Math.PI + ((i % 5) - 2) * 0.35, ball: has && 'high', hop: 0.5 };
      if (sim.touchdown || sim.result === 'int') return { pose: 'sad', yaw: front + ((i % 3) - 1) * 0.6, ball: has };
      if (sim.result === 'inc' && p === (sim.intended ?? sim.target)) return { pose: 'sad', yaw: Math.PI };
      return { pose: i % 3 ? 'idle' : 'hips', yaw: m?.yaw ?? front, ball: has };
    }
    if (sim.t < p.stunUntil) { // he missed the tackle, bit on a move, or got run over
      const yaw = m?.yaw ?? front, left = p.stunUntil - sim.t;
      if (p.down === 'stumble') return { pose: 'stumble', yaw, rate: 24, stiff: true, flip: (sim.trick?.side ?? 1) * (off ? 1 : -1) > 0 };
      if (left < 0.3) return { pose: 'up', yaw, rate: 13, stiff: true };
      return { pose: p.down === 'flat' ? 'back' : 'dive', yaw, rate: p.down === 'flat' ? 20 : 14, stiff: true };
    }

    // the quarterback
    if (p === qb && sim.phase !== 'run') {
      if (sim.phase === 'air') {
        const to = sim.ball ? toward(sim.ball.to.x, sim.ball.to.y) : 0;
        return sim.airT < 0.16 ? { pose: 'throw', yaw: to + 0.35, rate: 45 } : sim.airT < 0.7 ? { pose: 'follow', yaw: to + 0.1 } : { pose: 'idle', yaw: to };
      }
      const h = sim.hand;
      if (h && sim.t >= 0.2 && sim.t < h.at + (h.fake ? 0.12 : 0)) { // to the back: a handoff, a fake of one, or a pitch
        const to = toward(h.back.x, h.back.y), near = Math.hypot(h.back.x - p.x, h.back.y - p.y) < 3.2 * YD, toss = h.h.scheme === 'toss';
        if (h.h.scheme !== 'draw' || near) return { pose: near || toss ? 'give' : 'hold', yaw: clamp(to, -2, 2), ball: toss && !h.fake && sim.t >= TOSSED ? null : 'hold', rate: 24 };
      }
      const roll = Math.abs(vu) > 2.4, yaw = roll ? Math.sign(vu) * 1.15 : 0.85; // side-on, his left shoulder to where he'll throw
      if (sim.t < 0.2 && sim.play.run !== 'sneak') return { pose: 'gun', yaw: 0 }; // the snap is on its way
      if (s.windup) {
        const a = s.aim ? toward(s.aim.to.x, s.aim.to.y) : 0;
        return { pose: speed > 1.2 ? 'run' : 'cock', arms: 'cock', yaw: clamp(a, -1, 1) + 1, gaze: a, ball: 'high', rate: 22 };
      }
      return { pose: speed > 1.2 ? 'run' : 'hold', arms: 'hold', yaw, gaze: roll ? yaw * 0.6 : 0, ball: 'hold' };
    }
    if (sim.phase === 'run' && p === sim.carrier) {
      const t = this.had === p ? this.clock - this.caughtAt : 0, tr = sim.trick && sim.t < sim.trick.until ? sim.trick : null, way = Math.atan2(p.vel.x, -p.vel.y);
      if (sim.wrap) return { pose: 'run', arms: 'truck', yaw: way, ball: 'tuck', rate: 18 }; // somebody has him: he keeps his legs going
      if (tr) {
        const f = clamp((sim.t - tr.at) / (tr.until - tr.at), 0, 1);
        if (tr.kind === 'juke') return { pose: 'juke', yaw: way, ball: 'tuck', rate: 34, flip: tr.side > 0 };
        if (tr.kind === 'spin') return { pose: 'run', arms: 'truck', yaw: way + tr.side * f * TAU, ball: 'tuck', rate: 26, spin: true };
        if (tr.kind === 'hurdle') return { pose: 'hurdle', yaw: way, ball: 'tuck', rate: 26, lift: Math.sin(f * Math.PI) * 1.25 };
        if (tr.kind === 'truck') return { pose: 'run', arms: 'truck', yaw: way, ball: 'tuck', rate: 24 };
        return { pose: 'run', arms: tr.side < 0 ? 'stiffR' : 'stiffL', yaw: way, ball: tr.side < 0 ? 'tuckL' : 'tuck', rate: 24 }; // (away from the man, so the hand on his side)
      }
      if (m?.grip && t < (m.grip.jump ? 0.24 : 0.14)) return this.gripAct(m, inHand(m.grip));
      return { pose: 'run', arms: 'carry', yaw: going, ball: 'tuck', rate: t < 0.45 ? 15 : 30 };
    }

    const h = sim.hand;
    if (h && p === h.back && (sim.phase === 'live' || (h.fake && sim.t < h.at + 0.45)) && (h.h.scheme !== 'draw' || sim.t > h.at - 0.4)) { // his arms make a pocket for it; on a fake he folds over nothing
      if (h.h.scheme === 'toss' && !h.fake) return { pose: 'run', arms: sim.t > h.at - 0.2 ? 'grab' : '', yaw: going, rate: 24 };
      return { pose: speed > 1 ? 'run' : 'pocket', arms: h.fake && sim.t > h.at ? 'truck' : 'pocket', yaw: speed > 1 ? going : 0, rate: 22 };
    }
    if (p === qb && sim.handed && sim.phase === 'run' && speed > 1.2) return { pose: 'run', arms: 'hold', yaw: going, rate: 24 }; // hides his hands: maybe he still has it
    // going up for the ball
    if (sim.phase === 'air' && sim.ball && m) {
      const b = sim.ball, left = (b.dur - b.t) / TIME_SCALE, bat = b.bat ?? null;
      if ((bat?.p === p && b.t > bat.at - 0.3) || (b.tip?.kind === 'bat' && b.tip.by === p && b.t < 0.3)) return { pose: 'leap', arms: 'swat', side: 0, yaw: toward(b.from.x, b.from.y), rate: 26 }; // gets a hand up at the line
      const all = b.off?.p === p ? b.off : b.def?.p === p ? b.def : null;
      if (all && (all.how === 'dive' || all.how === 'toe')) return this.gripAct(m, null, (m.grip ??= this.gripFor(p, m, sim)));
      if (left < 0.3 && p === this.who) return this.gripAct(m, null, (m.grip ??= this.gripFor(p, m, sim)));
      if (left < 0.24 && p === this.rival) { // a hand in there to knock it away
        m.grip ??= { arms: 'swat', side: 0, yaw: toward(sim.ball.to.x, sim.ball.to.y), jump: dist(sim.ball.from, sim.ball.to) > 14 * YD };
        return this.gripAct(m, null);
      }
      if (p === this.stretch) m.grip ??= { arms: 'snatch', side: Math.sign(turnTo(going, toward(sim.ball.to.x, sim.ball.to.y))) * 4, yaw: going, jump: dist(sim.ball.from, p) < dist(sim.ball.from, sim.ball.to) - YD };
      if (m.grip) return this.gripAct(m, null);
    }
    if (sim.wrap?.by === p && sim.carrier) return sim.hit === 'trip' ? { pose: 'dive', yaw: toward(sim.carrier.x, sim.carrier.y), rate: 20, stiff: true } : { pose: 'run', arms: 'wrap', yaw: toward(sim.carrier.x, sim.carrier.y), rate: 24, stiff: true }; // hanging on to him
    // hands on somebody
    if (!off && p.man && sim.t < p.man.jam && sim.phase === 'live') return { pose: 'run', arms: 'push', yaw: toward(p.man.x, p.man.y), rate: 22, stiff: true }; // jamming him at the line
    const mate = p.engaged ?? p.engagedBy ?? p.heldBy ?? (p.blockTarget?.heldBy === p ? p.blockTarget : null);
    if (mate) return { pose: 'run', arms: 'push', yaw: toward(mate.x, mate.y), rate: 22, stiff: true };
    if (off && (p.job === 'block' || p.job === 'drive' || (p.job === 'lead' && speed < 2))) return { pose: speed > 1 ? 'run' : 'block', arms: 'push', yaw: p.job === 'drive' && speed > 3 ? going : 0 };

    const look = sim.carrier ?? (sim.ball && !sim.ball.carrier ? sim.ball.to : qb);
    if (!off && p.job !== 'rush' && sim.phase !== 'run') { // in coverage: backpedal and shuffle while it's slow, turn and run when it isn't
      if (speed < 1.2) return { pose: 'ready', yaw: toward(qb.x, qb.y) };
      if (speed < 4.6 && sim.phase === 'live') return { pose: 'run', arms: 'ready', yaw: Math.PI + clamp(turnTo(Math.PI, toward(qb.x, qb.y)), -0.5, 0.5) };
    }
    if (speed < 1.2) return { pose: off ? 'idle' : 'ready', yaw: toward(look.x, look.y) };
    return { pose: 'run', yaw: going, rate: 30 };
  }

  protected gripAct(m: Body, ball: Hold, g = m.grip!): Act {
    if (g.full) return { pose: g.full, yaw: g.yaw, ball, rate: g.full === 'layout' ? 17 : 22, stiff: g.full === 'layout', ...(g.arms === 'swat' && { arms: 'swat', side: 0 }) };
    const act: Act = { pose: g.jump ? 'leap' : Math.hypot(m.vu, m.vd) > 1.6 ? 'run' : g.arms, arms: g.arms, side: g.side, yaw: g.yaw, ball, rate: 24 };
    const at = this.last; // eyes on the ball
    if (at && !ball) act.gaze = Math.atan2((at.u - m.u) * this.sc(m.u, m.d), Math.max(-60, (at.d - m.d) * 14) || -1);
    return act;
  }

  protected move(s: Shot, dt: number): void {
    const { sim } = s, over = sim.phase === 'done';
    if (!over) this.overAt = this.clock;
    const eye = sim.carrier ?? (sim.ball && !sim.ball.carrier ? sim.ball.to : sim.qb);
    sim.actors.forEach((p, i) => {
      const m = this.bodyOf(p, i, s);
      let u = uOf(p.x) + m.go.u, d = dOf(p.y) + m.go.d;
      if (dt <= 0) return;
      if (p !== this.who || sim.phase !== 'air') { const q = Math.exp(-6 * dt); m.go.u *= q; m.go.d *= q; m.go.z *= q; }
      if (over) { // the play is over but nobody stops dead: he slows down over a yard or so
        const q = Math.exp(-(p === sim.carrier ? 6 : 4) * dt);
        if (!m.over) { m.over = true; if (Math.hypot(u - m.u, d - m.d) < 2) { u = m.u; d = m.d; } }
        else { u = m.u; d = m.d; }
        u += m.vu * q * dt; d += m.vd * q * dt;
        m.vu *= q; m.vd *= q;
      }
      const k = 1 - Math.exp(-14 * dt), jump = Math.hypot(u - m.u, d - m.d) > 6; // (put somewhere else, not run there)
      const wu = m.vu, wd = m.vd, h = 1 - Math.exp(-9 * dt);
      if (!over) m.vu = jump ? 0 : lerp(m.vu, clamp((u - m.u) / dt, -14, 14), k);
      if (!over) m.vd = jump ? 0 : lerp(m.vd, clamp((d - m.d) / dt, -14, 14), k);
      m.au = lerp(m.au, jump ? 0 : clamp((m.vu - wu) / dt, -40, 40), h); m.ad = lerp(m.ad, jump ? 0 : clamp((m.vd - wd) / dt, -40, 40), h);
      const went = jump ? 0 : Math.min(Math.hypot(u - m.u, d - m.d), 16 * dt); // yards since the last frame
      m.u = u; m.d = d;
      const a = this.act(p, m, s), speed = Math.hypot(m.vu, m.vd), name = a.pose + (a.arms ?? '');
      const fresh = name !== m.pose;
      if (fresh) { m.pose = name; m.since = this.clock; }
      const since = this.clock - m.since;
      let goal: Bones;
      if (a.pose === 'run') {
        const push = a.arms === 'push', way = push ? 0 : turnTo(m.yaw, Math.atan2(m.vu, m.vd)), sn = Math.sin(m.yaw), cs = Math.cos(m.yaw);
        m.hard = lerp(m.hard, effort(push ? 2.6 : speed, way), 1 - Math.exp(-(fresh ? 1e3 : 5) * dt));
        m.run += (push ? Math.max(went, 2.6 * dt) : went) * turnOver(m.hard, TALL); // (exactly as fast as the grass goes by under the foot that's down)
        goal = running(m.run, m.hard, a.arms, way);
        if (!push) { // he leans into his cuts, into a sprint, and back when he pulls up
          goal[16] = clamp((m.au * cs - m.ad * sn) * 0.013, -0.42, 0.42);
          goal[1] += clamp((m.au * sn + m.ad * cs) * 0.012, -0.3, 0.32);
          if (speed > 3.5 && Math.abs(goal[16]) > 0.3 && Math.random() < dt * 16) this.puffs.push({ u, d: d - 0.1, a: 0.1, s: 0.8 }); // his cleats dig in
        }
      } else {
        goal = a.flip ? otherWay(POSES[a.pose]) : [...POSES[a.pose]];
        if (a.pose === 'idle' || a.pose === 'ready' || a.pose === 'split' || a.pose === 'gun' || a.pose === 'hips') goal[0] += Math.sin(this.clock * 3.6 + i * 1.3) * 0.9; // breathing
        if (p === sim.qb && sim.phase === 'live' && (a.pose === 'hold' || a.pose === 'cock')) { // on the balls of his feet, never still
          const q = this.clock * 10.5, busy = a.pose === 'hold' ? 1 : 0.45;
          goal[0] -= Math.abs(Math.cos(q)) * 1.3 * busy; goal[8] += Math.max(0, Math.sin(q)) * 3.4 * busy; goal[10] += Math.max(0, -Math.sin(q)) * 3.4 * busy; goal[4] += Math.sin(q * 0.5) * 1.2 * busy; goal[6] += Math.sin(q * 0.5) * 1.2 * busy;
        }
        if (a.pose === 'flex') { const q = Math.max(0, Math.sin(this.clock * 13)) * 3; goal[4] -= q; goal[6] -= q; }
        if (a.pose === 'cheer') { goal[4] += Math.sin(this.clock * 9 + i) * 2; goal[6] += Math.cos(this.clock * 9 + i) * 2; }
      }
      if (a.arms && a.side !== undefined) { // his hands for the ball, whatever his legs do
        if (a.pose !== 'run' && a.pose !== a.arms && a.arms !== 'snatch' && a.arms !== 'grab' && a.pose !== 'layout') { const q = POSES[a.arms as PoseName]; for (const n of [3, 4, 5, 6, 11, 12]) goal[n] = q[n]; }
        goal[11] += a.side; goal[12] += a.side;
      }
      if (a.arms === 'push' && since < 0.5) { // the punch: he comes out of his stance into the man, then settles
        const q = Math.exp(-since * 9);
        goal[1] += 0.24 * q; goal[0] -= 2.5 * q; goal[3] += 4 * q; goal[5] += 4 * q; goal[2] -= 0.2 * q;
      }
      const e = Math.exp(-(a.rate ?? 18) * dt);
      for (let n = 0; n < 20; n++) {
        if (n === 14 || n === 15) { m.b[n] = goal[n]; continue; } // (elbows snap: in between makes no sense)
        if (fresh) m.off[n] = m.b[n] - goal[n]; // from one pose into the next; a stride itself is never slowed down
        m.off[n] *= e;
        m.b[n] = goal[n] + m.off[n];
      }
      const z = a.pose === 'leap' ? Math.sin(clamp(since / 0.54, 0, 1) * Math.PI) * 0.75 : a.pose === 'layout' ? Math.sin(clamp(since / 0.36, 0, 1) * Math.PI) * 0.4 : a.hop ? Math.abs(Math.sin(this.clock * 6.5 + i)) * a.hop : a.lift ?? 0;
      m.hop = lerp(m.hop, z, 1 - Math.exp(-20 * dt));
      m.z = Math.max(0, m.hop + m.go.z);
      let face = turnTo(0, a.yaw + this.turn);
      if (a.pose === 'layout' || a.pose === 'dive' || a.pose === 'back') { const lo = 0.85, s = (Math.abs(face) < 0.05 ? turnTo(0, m.yaw + this.turn) || (i & 1 ? 1 : -1) : face) < 0 ? -1 : 1; face = s * clamp(Math.abs(face), lo, Math.PI - lo); } // flat out straight away from us he'd look like he's kneeling: turned a little, you see all of him
      face -= this.turn;
      m.yaw += turnTo(m.yaw, face) * (a.spin ? 1 : 1 - Math.exp(-13 * dt));
      const watch = a.gaze !== undefined ? turnTo(m.yaw, a.gaze) : a.stiff || sim.phase === 'presnap' || sim.phase === 'done' || p === sim.carrier ? 0 : turnTo(m.yaw, Math.atan2(uOf(eye.x) - u, dOf(eye.y) - d));
      m.gaze += turnTo(m.gaze, m.yaw + clamp(watch, -1.25, 1.25)) * (1 - Math.exp(-9 * dt));
      m.ball = a.ball ?? null;
      if (sim.phase === 'presnap' || sim.phase === 'live') m.grip = null;
      if ((a.pose === 'dive' || a.pose === 'back' || a.pose === 'stumble') && speed > 2.5 && Math.random() < dt * 16) this.puffs.push({ u, d: d - 0.2, a: 0.1, s: 1 }); // slides through the grass
      if ((a.pose === 'dive' || a.pose === 'back' || a.pose === 'juke') && since < 0.02 + dt) for (let q = 0; q < 3; q++) this.puffs.push({ u: u + q * 0.6 - 0.6, d, a: 0, s: 1.4 });
      else if (speed > 6.3 && Math.random() < dt * 3) this.puffs.push({ u, d: d - 0.2, a: 0, s: 0.9 });
    });
    const pop = sim.beat && sim.beat !== this.popped && (sim.beat.kind === 'truck' || sim.beat.kind === 'pancake') ? sim.beat.who : sim.hit === 'big' && !this.boom ? sim.tackler : null;
    this.popped = sim.beat; this.boom = sim.hit === 'big';
    if (pop) for (let q = 0; q < 7; q++) this.puffs.push({ u: uOf(pop.x) + Math.cos(q * 0.9) * 0.9, d: dOf(pop.y) + Math.sin(q * 0.9) * 0.6, a: 0, s: 1.7 }); // pads popping
    for (const q of this.puffs) q.a += dt * 2.2;
    this.puffs = this.puffs.filter((q) => q.a < 1);
    if (dt > 0) this.moveBall(sim, dt);
  }

  // ---------- the ball ----------
  /** Where his hands are on the picture (or, tucked, where he has the ball). */
  protected hands(m: Body, ball: Hold = 'hold'): Spot {
    const s = this.sc(m.u, m.d), [x, y] = handOnPicture(m.look, m.b, Math.min(s * TALL, BIGGEST), m.yaw + this.turn, ball), X = this.X(m.u, m.d) + x, Y = this.Y(m.u, m.d) - m.z * s + y;
    const f = this.away(m.u, m.d), z = this.heightOf(Y, f), [u, d] = this.place(this.cam.u + (X - this.W / 2) / this.scale(f, z), f);
    return { x: X, y: Y, u, d, z };
  }
  /** How high something at that depth is, from where it is on the picture. */
  protected heightOf(y: number, d: number): number {
    let z = 2;
    for (let i = 0; i < 4; i++) z = ((this.H * this.lens.low - y) / this.scale(d, z) - (d - this.cam.d) * this.lens.sn) / this.lens.cs;
    return Math.max(0, z);
  }

  /** From right and away on the picture back to across and downfield. */
  protected place(r: number, f: number): [number, number] { return [r, f]; }
  protected at(u: number, d: number, z: number): Spot { return { x: this.X(u, d, z), y: this.Y(u, d, z), u, d, z }; }

  /**
   * The thrown ball f of the way there. It flies like a ball does: one clean arc from the QB's hand to where the
   * hands that wait for it will be (`meet`, within a step of the spot where the sim decides the catch). It never
   * bends to anybody: the last bit is up to him (`reachFor`).
   */
  protected flight(b: Ball, f: number): Spot {
    const s = this.up, secs = b.dur / TIME_SCALE; // (a tip goes straight up and comes down again)
    const [u, d, z] = b.tip ? [lerp(s.u, uOf(b.to.x), f), lerp(s.d, dOf(b.to.y), f), lerp(s.z, CHEST * 0.85, f) + 0.5 * FALL * 1.4 * secs * secs * f * (1 - f)] : this.arc(b.from, b.to, CHEST, f), a = this.hand, e = this.meet, g = 1 - f;
    return this.at(u + a.u * g + e.u * f, d + a.d * g + e.d * f, Math.max(0.3, z + a.z * g + e.z * f));
  }

  /** 1 as it reaches him, 0 once it's in his hands. */
  protected slipping(): number {
    const secs = clamp((Math.hypot(this.slip.u, this.slip.d, this.slip.z) - 0.4) * 0.08, 0, 0.14);
    return secs ? clamp(1 - (this.clock - this.caughtAt) / secs, 0, 1) : 0;
  }

  protected moveBall(sim: Sim, dt: number): void {
    const b = sim.ball;
    if (sim.phase === 'air' && b) { this.fly(sim, b, dt); return; }
    if (b?.carrier) {
      const m = this.bodies.get(b.carrier);
      if (this.had !== b.carrier) {
        this.had = b.carrier; this.caughtAt = this.clock;
        if (m && !m.grip) m.grip = { arms: 'grab', side: 0, yaw: m.yaw, jump: false };
        const h = m && this.hands(m), giver = sim.handed ? this.bodies.get(sim.qb) : undefined, a = sim.handed ? (this.pitched ?? (giver && this.hands(giver))) : this.last; // (a handoff: out of the QB's hands)
        this.slip = h && a ? { u: a.u - h.u, d: a.d - h.d, z: a.z - h.z } : { u: 0, d: 0, z: 0 };
      }
      if (m && this.slipping() > 0) m.ball = null;
      return;
    }
    if (sim.phase !== 'done' || sim.result !== 'inc' || !b) return;
    this.loose ??= this.letGo(b);
    this.roll(this.loose, dt);
  }

  protected fly(sim: Sim, b: Ball, dt: number): void {
    if (b !== this.flown) { // thrown, or up in the air again off somebody's hands
      if (this.flown && this.last) this.up = { u: this.last.u, d: this.last.d, z: Math.max(this.last.z, 1.2) };
      this.flown = b; this.who = this.stretch = null; this.grab = 0; this.meet = { u: 0, d: 0, z: 0 }; this.hand = { u: 0, d: 0, z: 0 };
      const qb = this.bodies.get(sim.qb);
      if (!b.tip && qb) { // out of the hand he throws with
        const h = this.hands(qb, 'high'), [u, d, z] = this.arc(b.from, b.to, CHEST, 0), near = (v: number) => clamp(v, -1.2, 1.2);
        this.hand = { u: near(h.u - u), d: near(h.d - d), z: near(h.z - z) };
      }
      if (b.tip) for (const p of sim.actors) { const m = this.bodies.get(p); if (m?.grip && m.grip.full !== 'layout') m.grip = null; }
    }
    const first = this.last === null, left = (b.dur - b.t) / TIME_SCALE, f = clamp(b.t / b.dur, 0, 1);
    let who = this.reacher(sim), rate = first ? 1e3 : 16, close = 2.6 * YD;
    this.rival = null;
    for (const p of sim.actors) if (p.team === 'def' && p !== who && (p.job === 'man' || p.job === 'zone' || p.user) && dist(p, b.to) < close) { this.rival = p; close = dist(p, b.to); }
    if (left < 0.1) { // about to come down: whose hands it really ends up in, or on
      const c = sim.contest(b);
      who = c.pop ? c.pop.by : c.result === 'catch' || sim.dropped(c) ? c.off : c.def;
      rate = 40;
    }
    if (who) this.who = who;
    else if (left < 0.22) { // nobody gets there: the nearest man stretches for it as it goes by
      const near = sim.intended ?? sim.target;
      if (near && dist(near, b.to) < 5 * YD) this.stretch = near;
    }
    const e = 1 - Math.exp(-rate * dt), m = this.who && this.bodies.get(this.who);
    this.grab = lerp(this.grab, who ? 1 : 0, e);
    if (m && this.who) this.reachFor(sim, b, this.who, m, left, first, dt);
    this.last = this.flight(b, f);
  }

  /**
   * He and the ball meet. Early on that settles where the throw comes down (his hands are a bit in front of him and
   * higher than his chest); in the last moments the ball flies on as it was thrown and he goes the rest of the way.
   */
  protected reachFor(sim: Sim, b: Ball, p: Actor, m: Body, left: number, first: boolean, dt: number): void {
    const to = { u: uOf(b.to.x), d: dOf(b.to.y) }, at = { u: uOf(p.x), d: dOf(p.y) }, gap = Math.hypot(to.u - at.u, to.d - at.d), plan = b.off?.p === p ? b.off : b.def?.p === p ? b.def : null;
    // where he'll be when it comes down: on the spot, or as close as his legs get him (laid out, his hands get there first)
    const short = plan?.how === 'dive' && p.team === 'off' ? 1.5 : Math.max(0, gap - (p.speed / YD) * left * TIME_SCALE - 0.2), k = gap > 0.05 ? short / Math.max(gap, short) : 0;
    const g = m.grip ?? this.gripFor(p, m, sim), h = this.hands(m, inHand(g)), run = sim.phase === 'air' && p.job === 'route' && !m.grip ? sim.routeAhead(p, left * TIME_SCALE) : null;
    const v = run ? { u: uOf(run.x) - at.u, d: dOf(run.y) - at.d } : { u: 0, d: 0 }, fast = Math.hypot(v.u, v.d) || 1, ahead = g.arms === 'grab' ? 0.45 : 0.1;
    const reach = m.grip ? { u: h.u - m.u, d: h.d - m.d, z: h.z - m.z } : { u: (v.u / fast) * ahead, d: (v.d / fast) * ahead, z: CHEST + (g.arms === 'grab' ? 0.33 : g.arms === 'over' ? 0.8 : 1) };
    const want = { u: (at.u - to.u) * k + reach.u, d: (at.d - to.d) * k + reach.d, z: reach.z + (g.jump && !g.full ? 0.5 : 0) - CHEST }, far = Math.hypot(want.u, want.d), cap = Math.min(1, 1.6 / Math.max(far, 0.1));
    if (left > 0.16 || first) { // (the closer it is the less it can still change: nobody steers a ball in the air)
      const q = first ? 1 : 1 - Math.exp(-dt * 5), step = (x: number, y: number) => (first ? y : x + clamp((y - x) * q, -2.4 * dt, 2.4 * dt));
      this.meet = { u: step(this.meet.u, want.u * cap), d: step(this.meet.d, want.d * cap), z: step(this.meet.z, clamp(want.z, -0.4, 1.7)) };
    }
    const w = ease(1 - left / 0.34), most = 1.5, rest = { u: this.meet.u - want.u, d: this.meet.d - want.d }, c = Math.min(1, most / Math.max(Math.hypot(rest.u, rest.d), 0.1)), q = 1 - Math.exp(-dt * 30);
    if (m.grip && left < 0.34) m.go = { u: lerp(m.go.u, rest.u * c * w, q), d: lerp(m.go.d, rest.d * c * w, q), z: lerp(m.go.z, clamp(CHEST + this.meet.z - reach.z - m.hop, -0.8, 0.7) * w, q) };
  }

  /** Which way it points on the picture, and how much of its length you see: a spiral keeps its nose where it's going. */
  protected nose(b: Ball): { angle: number; long: number } {
    if (b.tip) return { angle: (b.t / TIME_SCALE) * 11, long: 1 }; // (off somebody's hands it tumbles)
    const f = clamp(b.t / b.dur, 0, 1), p = this.flight(b, Math.max(0, f - 0.02)), n = this.flight(b, Math.min(1, f + 0.02)), l = Math.hypot(n.u - p.u, n.d - p.d, n.z - p.z) || 1, q = this.last ?? p;
    const o = { u: (n.u - p.u) / l / 2, d: (n.d - p.d) / l / 2, z: (n.z - p.z) / l / 2 }, a = this.at(q.u - o.u, q.d - o.d, q.z - o.z), e = this.at(q.u + o.u, q.d + o.d, q.z + o.z);
    return { angle: Math.atan2(a.y - e.y, e.x - a.x), long: clamp(Math.hypot(e.x - a.x, e.y - a.y) / this.sc(q.u, q.d, q.z), 0, 1) };
  }

  /** Incomplete: it comes off somebody's hands, or keeps going down into the grass. */
  protected letGo(b: Ball): NonNullable<Stage['loose']> {
    const at = this.last ?? this.flight(b, 1), secs = b.dur / TIME_SCALE, was = this.flight(b, 0.97), now = this.flight(b, 1), v = 1 / (0.03 * secs), [, , top] = this.arc(b.from, b.to, 0, 0.5), spot = { u: at.u, d: at.d, z: at.z, angle: 0.4 };
    if (this.grab <= 0.5) return { ...spot, vu: (now.u - was.u) * v, vd: (now.d - was.d) * v, vz: (now.z - was.z) * v, g: b.tip ? FALL * 1.4 : (8 * (top - HAND / 2)) / (secs * secs), spin: 5 };
    return { ...spot, vu: (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3), vd: -1 - Math.random() * 2, vz: Math.random() * 3 - 1.5, g: FALL, spin: 9 };
  }

  protected roll(l: NonNullable<Stage['loose']>, dt: number): void {
    l.vz -= l.g * dt;
    l.u += l.vu * dt; l.d += l.vd * dt; l.z += l.vz * dt; l.angle += l.spin * dt;
    if (l.z > GRASS) return;
    l.z = GRASS;
    if (l.vz < -2.2) { // it's a football: no two bounces go the same way
      const hard = l.g !== FALL || l.vz < -6;
      if (hard) this.thud(l.u, l.d);
      const keep = l.g !== FALL ? 0.34 : 0.66; // it loses most of its speed the first time it digs in
      l.g = FALL;
      l.vz = Math.min(-l.vz * 0.42, 5); l.vu = l.vu * keep + (Math.random() - 0.5) * 2.4; l.vd = l.vd * keep + (Math.random() - 0.5) * 1.2; l.spin = l.spin < 0 ? 9 : -13;
    } else { // rolls to a stop
      const q = Math.exp(-6 * dt);
      l.vz = 0; l.g = FALL; l.vu *= q; l.vd *= q; l.spin *= q;
      l.angle = lerp(l.angle, Math.round(l.angle / Math.PI) * Math.PI + 0.15, 1 - Math.exp(-5 * dt)); // and lies flat
    }
  }
  /** The ball right now, in yards, as it was last drawn (for the play log); null in somebody's hands. */
  ballNow(): { u: number; d: number; z: number } | null { return this.shown && { u: this.shown.u, d: this.shown.d, z: this.shown.z }; }

  protected thud(u: number, d: number): void { for (let i = 0; i < 4; i++) this.puffs.push({ u: u + (i - 1.5) * 0.35, d: d + (i & 1 ? 0.15 : -0.1), a: 0.05 * i, s: 1.1 }); }

  // ---------- drawing ----------
  draw(ctx: CanvasRenderingContext2D, s: Shot): void {
    const { cam, scr } = this, A = AIR[s.theme.light];
    const dt = s.still ? 0 : clamp(s.clock - this.clock, 0, 0.05);
    if (!s.still) this.clock = s.clock;
    this.tick++;
    if (s.players) { this.follow(s.sim, s.ballOn, dt); this.move(s, dt); }
    this.prepare(s);

    // the stadium and the field, then everything that moves on top
    const key = `${s.ballOn},${s.lineToGain},${s.players},${s.zones.far.name},${s.zones.far.color},${cam.u.toFixed(2)},${cam.d.toFixed(2)},${cam.zoom.toFixed(3)}`;
    this.bgAge++;
    if (!this.bg || key !== this.bgKey || this.bgAge >= (s.hype > 0.25 ? 3 : 9)) {
      this.bg ??= new Px(this.W, this.H);
      this.backdrop(this.bg, s);
      this.bgKey = key;
      this.bgAge = 0;
    }
    scr.d.set(this.bg.d);
    if (s.players) this.marks(s);

    const jobs: [number, () => void][] = [];
    if (s.players) this.cast(s, jobs);
    this.sidelines(s, jobs);
    const end = 110 - s.ballOn;
    for (const d of [end - 10, end]) for (const u of [-SIDE, SIDE]) jobs.push([d, () => this.pylon(u, d)]);
    jobs.push([end + 0.1, () => this.goalpost(end)]);
    this.dust(jobs);
    jobs.sort((p, q) => q[0] - p[0]);
    for (const j of jobs) j[1]();

    if (this.shutter) this.snapshot();
    if (s.players) this.marker(s);
    if (s.players && s.aim) this.arcDots(s);
    if (s.party) this.confetti(s); else this.partyAt = -1;
    ctx.putImageData(this.img, 0, 0);
    if (A.tint) { ctx.fillStyle = A.tint; ctx.fillRect(0, 0, this.W, this.H); }
  }

  /** Somebody wants a photo (photo.ts): of whom, how many yards of field across, and what shape. Taken with the next picture, before the marks over the players. */
  shutter: { p: Vec; yards: number; shape: number; got: (shot: { w: number; h: number; dots: Uint32Array }) => void } | null = null;
  private snapshot(): void {
    const q = this.shutter!, u = uOf(q.p.x), d = dOf(q.p.y), k = this.sc(u, d), w = Math.min(this.W, R(q.yards * k)), h = Math.min(this.H, R(w / q.shape));
    this.shutter = null;
    const x0 = clamp(R(this.X(u, d) - w / 2), 0, this.W - w), y0 = clamp(R(this.Y(u, d) - h * 0.72), 0, this.H - h), dots = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) dots.set(this.scr.d.subarray((y0 + y) * this.W + x0, (y0 + y) * this.W + x0 + w), y * w);
    q.got({ w, h, dots });
  }

  protected dust(jobs: [number, () => void][]): void {
    for (const q of this.puffs) jobs.push([this.away(q.u, q.d) - 0.15, () => {
      const X = this.X(q.u, q.d), Y = this.Y(q.u, q.d), r = ((0.1 + q.a * 0.26) * this.sc(q.u, q.d) * q.s) / this.fine;
      for (const [m, n, w] of [[-1, 0, 1], [0.9, -0.3, 0.8], [0, -0.9, 0.7]]) this.dab(X + m * r * this.fine, Y + n * r * this.fine * 0.7, Math.max(0.7, r * w), DUST, 0.27 * (1 - q.a), 0);
    }]);
  }

  /** Paints what this game needs: the field, the end zones, the fans, the sky. Once, before the first snap. */
  prepare(s: Pick<Shot, 'theme' | 'zones'>): void {
    const t = s.theme;
    if (t !== this.theme) {
      this.theme = t;
      this.field = paintField(t);
      this.ends.clear();
      this.fans = new Fans(t);
      this.sky = null;
      this.bg = null;
      this.bench = [];
    }
    this.sky ??= paintSky(this.W, this.H * 0.4, t.light);
    this.end(true, s.zones.far);
    this.end(false, s.zones.near);
    // the teams swap ends when the ball changes hands: have both ways round ready
    this.end(true, s.zones.near);
    this.end(false, s.zones.far);
  }
  protected end(far: boolean, z: { name: string; color: string }): Strip {
    const k = `${far}${z.name}${z.color}`;
    let e = this.ends.get(k);
    if (!e) this.ends.set(k, (e = paintEnd(this.theme!, z.name, z.color, far)));
    return e;
  }

  /** Where row i of the stands is behind the wall: yards back and up (a college deck starts higher). */
  protected rowAt(i: number, big: boolean): [number, number] {
    const up = big && i >= 9 ? 1 : 0;
    return [0.4 + i * 0.8 + up, WALL_Z + i * 0.8 + up * 2.6];
  }

  protected backdrop(g: Px, s: Shot): void {
    const { W, H, cam } = this, t = s.theme, F = this.f * cam.zoom, deep = 110 + GAP - s.ballOn, wall = R(this.py(deep));
    const far = this.end(true, s.zones.far), near = this.end(false, s.zones.near);
    g.d.fill(pack(shade('#3c4168', AIR[t.light].dim - 0.2)));
    if (wall > 0) g.stamp(this.sky!, 0, 0);
    if (wall > 0) this.bowl(g, s, deep, -90);

    // the grass, one row of the screen at a time (two when the dots are small: nobody can tell, and it's half the work)
    const rows = this.fine > 1.4 ? 2 : 1;
    for (let Y = Math.max(0, wall); Y < H; Y += rows) {
      const q = (H * LOW - Y - (rows - 1) / 2) / F, dx = (q * BACK) / (SN - q * CS), depth = BACK + dx * CS, k = F / depth, along = (F * SN * BACK) / (depth * depth);
      const yard = s.ballOn + cam.d + dx, st = yard >= 100 ? far : yard < 0 ? near : this.field!;
      const z = st.sizes[along > 6.5 ? 0 : along > 3.2 ? 1 : along > 1.7 ? 2 : 3], src = z.p.d;
      const row = (clamp(Math.floor((st.to - yard) * z.along), 0, z.p.h - 1) * z.p.w) | 0, step = z.across / k, at = (HALF + cam.u) * z.across - (W / 2) * step + step / 2;
      const x0 = Math.max(0, Math.ceil(-at / step)), x1 = Math.min(W, Math.floor((z.p.w - at) / step));
      const dv = R(step * 65536) | 0, o = Y * W, out = g.d;
      for (let x = x0, v = R((at + x0 * step) * 65536) | 0; x < x1; x++, v = (v + dv) | 0) out[o + x] = src[row + (v >> 16)];
      if (rows > 1 && Y + 1 < H) out.copyWithin(o + W, o, o + W);
    }
    // the yard lines, then the line of scrimmage and the line to gain
    const line = (yard: number, wide: number, color: number) => {
      const d = yard - s.ballOn, y = this.py(d); if (y < wall || y > H + 4) return;
      const h = Math.max(this.py(d - wide / 2) - this.py(d + wide / 2), 0), x0 = R(this.px(-SIDE, d)), x1 = R(this.px(SIDE, d));
      g.mix(x0, R(y - h / 2), x1 - x0, Math.max(1, R(h)), color, clamp(h * 1.15, 0.42, 1));
    };
    for (let y = 0; y <= 100; y += 5) line(y, y % 100 ? 0.28 : 0.5, WHITE);
    if (s.players || s.lineToGain < 100) {
      line(s.ballOn, 0.36, pack('#3f8cff'));
      if (s.lineToGain < 100) line(s.lineToGain, 0.38, pack('#ffd83d'));
    }

    if (wall > 0) this.signs(g, t, deep, -39, 6);
    for (const side of [-1, 1]) this.stand(g, s, WALL_U * side, side, deep, this.cam.d - 6);
  }

  protected bobbing(hype: number): (n: number, k: number) => number { return (n, k) => Math.abs(Math.sin(this.clock * (5 + hype * 4) + n)) * hype * 4 * k; }

  /** The stands that face us, their front row `deep` yards away, back to front; each row only down to where the next one starts. x0: where the seats begin. */
  protected bowl(g: Px, s: Pick<Shot, 'theme' | 'hype'>, deep: number, x0: number): void {
    const { W } = this, t = s.theme, A = AIR[t.light], fans = this.fans!, wall = R(this.py(deep)), bob = this.bobbing(s.hype), seat = (i: number) => pack(shade('#4a4f78', A.dim - 0.2 - i * 0.012));
    for (let i = ROWS - 1; i >= 0; i--) {
      const [back, z] = this.rowAt(i, t.big), d = deep + back, sc = this.scale(d, z), k = sc / FAN_DOTS, y = this.py(d, z), size = nearestSize(k), m = k / FAN_SIZES[size];
      if (y < -30 * k) continue;
      const nx = i ? this.rowAt(i - 1, t.big) : null, foot = nx ? R(this.py(deep + nx[0], nx[1])) + 2 : wall, top = R(y - 4 * k);
      g.rect(0, top, W, Math.max(1, foot - top), seat(i));
      const pics = fans.rows[i][size], w = pics[0].w * m;
      pics.forEach((p, n) => {
        const Y = R(y - 20 * k - bob(n * 1.7 + i * 1.3, k));
        for (let X = this.px(x0 + (i % 3) * 2, d, z); X < W; X += w) if (X > -w) g.scaled(p, R(X), Y, m, foot);
      });
      if (t.big && i === 9) { // the club level between the decks, its suites lit
        const h = R(2.3 * sc), glass = pack(t.light === 'day' ? '#8fb4d8' : '#ffd98a');
        g.rect(0, R(y) + 2, W, h, pack(shade('#232848', A.dim * 0.4)));
        for (let X = this.px(x0, d, z); X < W; X += 3.4 * sc) if (X > -4 * sc) g.rect(R(X), R(y + h * 0.35), R(2.5 * sc), Math.max(1, R(h * 0.36)), glass);
      }
    }
  }

  /** The wall in front of them, with its signs: n of them, 13 yards each, from x0 on. */
  protected signs(g: Px, t: Theme, deep: number, x0: number, n: number): void {
    const { W } = this, A = AIR[t.light], wall = R(this.py(deep));
    const sc = this.scale(deep), h = R(WALL_Z * sc), u = Math.max(1, R(h / 14)), pads = signColors(t);
    for (let i = 0; i < n; i++) {
      const a = R(this.px(x0 + i * 13, deep)), b = R(this.px(x0 + 13 + i * 13, deep)), [bg, ink] = pads[i % pads.length], sign = t.signs[i % t.signs.length];
      g.rect(a, wall - h, b - a, h, pack(shade(bg, A.dim * 0.6)));
      if (h >= 8 && (sign.length * 6 - 1) * u < b - a - 4) letters(g, sign, (a + b) / 2, wall - h + (h - 7 * u) / 2, u, pack(shade(ink, A.dim * 0.4)));
    }
    g.rect(0, wall - h, W, Math.max(1, R(h / 9)), pack(shade(pads[0][0], 0.3 + A.dim * 0.4)));
    g.rect(0, wall - 2, W, 3, pack(shade('#172a63', A.dim)));
  }

  /** The stands along a sideline, running away from us. */
  protected stand(g: Px, s: Pick<Shot, 'theme' | 'hype'>, wallU: number, side: number, deep: number, from: number): void {
    const { W } = this, t = s.theme, A = AIR[t.light], pics = this.fans!.singles, bob = this.bobbing(s.hype), pad = signColors(t)[0][0], { sn: SN, cs: CS, back: BACK, low } = this.lens;
    const face = (u: number, z0: number, z1: number, f: string) => g.quad([deep, z0, from, z0, from, z1, deep, z1].flatMap((d, i, a) => (i & 1 ? [] : [this.px(u, d, a[i + 1]), this.py(d, a[i + 1])])), pack(f));
    const { cam, H } = this, F = this.f * cam.zoom, mid = H * low, A1 = (mid + 16) / F;
    for (let r = ROWS - 1; r >= 0; r--) {
      const [back, z] = this.rowAt(r, t.big), u = wallU + side * (0.2 + back * 1.06), far = this.px(u, deep, z);
      if (far < -20 || far > W + 20) continue; // even its far end is off the picture
      face(u, z - (t.big && r === 9 ? 6.5 : 3.6), z + 0.6, shade('#4a4f78', A.dim - 0.2 - r * 0.012)); // (the rows in front hide the rest)
      // every fan has his seat; far away only every second one is drawn. Start at the first one below the top of the picture.
      const top = SN > A1 * CS ? cam.d + (A1 * (BACK - z * SN) - z * CS) / (SN - A1 * CS) : 1e3;
      for (let i = Math.max(0, Math.ceil((deep - 0.5 - top) / 1.2)); ; ) {
        const d = deep - 0.5 - i * 1.2;
        if (d < from) break;
        const dd = d - cam.d, sc = F / (BACK + dd * CS - z * SN), X = W / 2 + (u - cam.u) * sc, k = sc / FAN_DOTS;
        if (X < -20 || X > W + 20) break; // from here on they are all behind the edge
        const size = nearestSize(k), m = k / FAN_SIZES[size], n = i + r * 5;
        if (k > 0.56 || !(i & 1)) g.scaled(pics[size][(n * 7 + r * 3) % 14], R(X - 20 * m), R(mid - (dd * SN + z * CS) * sc - 18 * m - bob(n * 1.3, k)), m);
        i += k > 0.56 || i & 1 ? 1 : 2;
      }
    }
    face(wallU, 0, WALL_Z, shade(pad, A.dim * 0.6));
    face(wallU, WALL_Z - 0.2, WALL_Z, shade(pad, 0.3 + A.dim * 0.4));
  }

  /** What lies on the grass: routes, rings, the landing oval, the CPU QB's eyes. */
  protected marks(s: Shot): void {
    const { sim } = s, before = sim.phase === 'presnap', live = sim.phase === 'live';
    if (s.onOffense && (before || live)) {
      const seen = before ? 0.95 : lerp(0.95, 0.34, ease(sim.t / 1.1)); // they stay, faintly, so you can lead your man
      for (const r of sim.receivers) this.route(r, seen);
      for (const r of sim.receivers) this.ring(uOf(r.x), dOf(r.y), 1.15, pack(r.color));
      if (sim.play.run === 'hand') this.runWay(sim, seen);
    }
    const me = s.onOffense ? null : sim.user;
    if (me) this.ring(uOf(me.x), dOf(me.y), 1.3, YELLOW);
    if (s.aim) {
      const a = s.aim, u = uOf(a.to.x), d = dOf(a.to.y), q = sim.qb, dir = Math.atan2(uOf(q.x) - u, dOf(q.y) - d), c = a.pressured ? ORANGE : YELLOW;
      this.oval(u, d, Math.max(0.9, a.lat / YD), Math.max(0.9, a.along / YD), c, dir, Math.min(a.lat, a.along) * a.inner > 0.8 * YD ? 0.5 : 1);
      if (Math.min(a.lat, a.along) * a.inner > 0.8 * YD) this.oval(u, d, (a.lat / YD) * a.inner, (a.along / YD) * a.inner, c, dir);
      else this.spot(u, d, c, 1);
    } else if (s.onOffense && sim.phase === 'air' && sim.ball) this.ring(uOf(sim.ball.aim.x), dOf(sim.ball.aim.y), 1.6, pack('#ffffff'));
    if (s.eyes && live) { // where he's looking: dots on the grass, orange when he's about to let go
      const u = uOf(sim.qb.x), d = dOf(sim.qb.y), du = Math.cos(s.eyes.angle), dd = -Math.sin(s.eyes.angle), f = s.eyes.hot ? ORANGE : YELLOW;
      for (let i = 2; i < 10; i += s.eyes.hot ? 0.5 : 1) this.spot(u + du * i, d + dd * i, f, 1);
      for (const w of [-1, 1]) for (let k = 0.5; k <= 1.6; k += 0.5) this.spot(u + du * (10 - k) - dd * w * k, d + dd * (10 - k) + du * w * k, f, 1);
    }
  }

  /** Where the handoff is going, on the grass. */
  protected runWay(sim: Sim, alpha: number): void {
    const m = sim.mirror ? -1 : 1, rb = sim.offense.find((a) => a.kind === 'rb'), pts = runPath(sim.play).map(([x, d]) => [(sim.ballX + x * m), d]);
    if (!rb) return;
    if (sim.phase === 'presnap') this.ring(uOf(rb.x), dOf(rb.y), 1.15, ORANGE);
    let X0 = -99, Y0 = -99;
    for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 40; k++) {
      const u = lerp(pts[i - 1][0], pts[i][0], k / 40), d = lerp(pts[i - 1][1], pts[i][1], k / 40), X = this.px(u, d), Y = this.py(d), last = i === pts.length - 1 && k === 40;
      if (!last && Math.hypot(X - X0, Y - Y0) < 6.5 * this.fine) continue;
      this.dab(X, Y, last ? 3 : 1.8, ORANGE, alpha);
      X0 = X; Y0 = Y;
    }
  }

  /** A marker over the man with the ball, so he never gets lost in a pile. */
  protected marker(s: Shot): void {
    const c = s.sim.phase === 'run' ? s.sim.carrier : null, m = c && this.bodies.get(c);
    if (!m) return;
    this.pointer(R(this.X(m.u, m.d)), R(this.Y(m.u, m.d) - (m.z + MAN * 1.06) * this.sc(m.u, m.d) + Math.sin(this.clock * 7) * 1.2 * this.fine), 6, s.onOffense ? YELLOW : ORANGE);
  }

  /** A triangle over somebody's head, its tip at (X, Y). */
  protected pointer(X: number, Y: number, size: number, f: number): void {
    const h = R(size * this.fine), ink = this.o(1);
    for (const [g, c] of [[ink, EDGE], [0, f]]) for (let i = -g; i <= h + g; i++) { const w = R(i * 0.86 + g * 1.4); if (w >= 0) this.scr.rect(X - w, Y - i, w * 2 + 1, 1, c); }
  }

  /** A dot lying on the grass, r wide (in dots of the coarse picture), with an ink edge. */
  protected dab(x: number, y: number, r: number, f: number, alpha = 1, edge = 1): void {
    const X = R(x), Y = R(y), a = r * this.fine, e = edge * this.fine * 0.9;
    for (const [q, c] of edge ? [[a + e, EDGE], [a, f]] : [[a, f]]) {
      const h = Math.max(1, R(q * 0.72));
      for (let j = -h; j <= h; j++) { const w = R(q * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); this.scr.mix(X - w, Y + j, w * 2 + 1, 1, c, alpha); }
    }
  }
  protected spot(u: number, d: number, f: number, r: number): void { this.dab(this.px(u, d), this.py(d), r + 0.8, f); }

  /** A ring on the grass around somebody's feet. */
  protected ring(u: number, d: number, r: number, f: number): void {
    const s = this.scale(d), X = this.px(u, d), Y = this.py(d), t = 1.5 * this.fine, e = 0.8 * this.fine, flat = (this.py(d - r) - this.py(d + r)) / 2 / (r * s);
    const band = (a: number, b: number, c: number) => { // between two ovals, a and b dots wide
      for (let y = Math.ceil(Y - b * flat); y <= Y + b * flat; y++) {
        const v = (y - Y) / flat, w = R(Math.sqrt(Math.max(0, b * b - v * v))), n = Math.abs(v) < a ? R(Math.sqrt(a * a - v * v)) : 0, x = R(X);
        if (!n) this.scr.mix(x - w, y, w * 2 + 1, 1, c, 1); else { this.scr.mix(x - w, y, w - n, 1, c, 1); this.scr.mix(x + n + 1, y, w - n, 1, c, 1); }
      }
    };
    band(r * s - t - e, r * s + e, EDGE);
    band(r * s - t, r * s, f);
  }

  /** A dotted oval on the grass, where a ball may land: ru yards across, rd yards along (turned by dir). */
  protected oval(u: number, d: number, ru: number, rd: number, f: number, dir = 0, alpha = 1): void {
    const s = this.scale(d) / this.fine, n = clamp(R((ru + rd) * s * 0.4), 14, 60), sn = Math.sin(dir), cs = Math.cos(dir);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, x = Math.cos(a) * ru, y = Math.sin(a) * rd, U = u + x * cs + y * sn, D = d - x * sn + y * cs;
      this.dab(this.px(U, D), this.py(D), 1.5, f, alpha);
    }
  }

  protected route(r: Actor, alpha: number): void {
    let x = r.x, y = r.y, X0 = this.px(uOf(x), dOf(y)), Y0 = this.py(dOf(y));
    const pts = r.path.slice(r.leg), f = pack(r.color);
    pts.forEach((q, i) => {
      const n = Math.max(1, Math.ceil(Math.hypot(q.x - x, q.y - y) / 1.2));
      for (let k = 1; k <= n; k++) {
        const u = uOf(lerp(x, q.x, k / n)), d = dOf(lerp(y, q.y, k / n)), X = this.px(u, d), Y = this.py(d);
        const last = i === pts.length - 1 && k === n;
        if (!last && Math.hypot(X - X0, Y - Y0) < 6.5 * this.fine) continue;
        this.dab(X, Y, last ? 3 : 1.8, f, alpha);
        X0 = X; Y0 = Y;
      }
      x = q.x; y = q.y;
    });
  }

  /** The ball's path from the QB's hand: height in yards, f of the way there. */
  protected arc(from: Vec, to: Vec, end: number, f: number): [number, number, number] {
    const yd = dist(from, to) / YD, peak = clamp(yd * 0.155, 0.35, 8);
    return [lerp(uOf(from.x) + 0.6, uOf(to.x), f), lerp(dOf(from.y), dOf(to.y), f), lerp(HAND, end, f) + 4 * peak * f * (1 - f)];
  }

  protected arcDots(s: Shot): void {
    const q = s.sim.qb, a = s.aim!, from = { x: q.x, y: q.y - 3 }, n = clamp(R(dist(a.to, q) / YD / 1.4), 6, 24), march = (this.clock * 2) % 1;
    for (let i = 1; i < n; i++) {
      const [u, d, z] = this.arc(from, a.to, 0.3, (i + march) / n), X = R(this.px(u, d, z)), Y = R(this.py(d, z));
      this.dab(X, Y, 1.4, YELLOW);
    }
  }

  protected shadow(u: number, d: number, w: number): void {
    const X = R(this.X(u, d)), Y = R(this.Y(u, d)), h = Math.max(1, R(w * 0.36));
    for (let j = -h; j <= h; j++) { const q = R(w * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); this.scr.mix(X - q + this.o(2), Y + j, q * 2, 1, SHADE, 0.32); }
  }

  /** The 22 players and the ball. */
  protected cast(s: Shot, jobs: [number, () => void][]): void {
    const { sim } = s, hot = [this.who, sim.carrier, sim.ball?.carrier, sim.phase === 'done' ? null : sim.qb];
    for (const p of sim.actors) {
      const m = this.bodies.get(p);
      if (!m) continue;
      const k = this.sc(m.u, m.d) * TALL, X = this.X(m.u, m.d), Y = this.Y(m.u, m.d);
      if (Y < -50 || Y > this.H + 90 * this.fine || X < -50 * this.fine || X > this.W + 50 * this.fine) { m.drawn = false; continue; }
      this.shadow(m.u, m.d, (m.look.big ? 16 : 13) * k * (1 - m.z * 0.18) * (m.b[1] > 1.2 ? 2 : 1));
      const c = this.cells[m.cell]; // (when the phone can't keep up: whoever matters is drawn anew every frame, the others every second one)
      if (!m.drawn || !this.sparing || hot.includes(p) || (!s.still && !((m.cell + this.tick) & 1))) { m.drawn = true; drawBody(c, m.look, m.b, Math.min(k, BIGGEST), m.yaw + this.turn, m.gaze + this.turn, m.ball); }
      jobs.push([this.away(m.u, m.d), () => {
        this.scr.stamp(c, R(X), R(Y) - R(m.z * this.sc(m.u, m.d)));
        if (!p.user || s.onOffense) return; // your man: a marker over his head
        this.pointer(R(X), R(Y) - R(86 * k), 4, YELLOW);
      }]);
    }
    const b = this.shown = this.ballAt(s);
    if (b) jobs.push([this.away(b.u, b.d) - 0.05, () => this.ball(s, b)]);
  }

  /** The ball when nobody has it: on the grass, on its way back from the center, in the air, or loose. */
  protected ballAt(s: Shot): Spot | null {
    const { sim } = s, bu = sim.ballX;
    if (sim.phase === 'presnap') return this.at(bu, -0.15, 0.2);
    if (sim.phase === 'live' && !sim.ball) {
      const h = sim.hand, qb = h && this.bodies.get(sim.qb), to = h && this.bodies.get(h.back);
      if (h && qb && to && !h.fake && h.h.scheme === 'toss' && sim.t >= TOSSED) { // pitched: end over end out to the back
        const k = clamp((sim.t - TOSSED) / (h.at - TOSSED), 0, 1), a = this.hands(qb), b = this.hands(to);
        return this.pitched = this.at(lerp(a.u, b.u, k), lerp(a.d, b.d, k), lerp(a.z, b.z, k) + Math.sin(k * Math.PI) * 0.55);
      }
      if (sim.t >= 0.2 || sim.play.run === 'sneak') return null;
      const k = sim.t / 0.2;
      return this.at(lerp(bu, uOf(sim.qb.x), k), lerp(-0.5, dOf(sim.qb.y) + 0.4, k), 1.4);
    }
    if (sim.phase === 'air') return this.last;
    const m = sim.ball?.carrier && this.had === sim.ball.carrier ? this.bodies.get(this.had) : null, left = m ? this.slipping() : 0;
    if (m && left > 0) { const h = this.hands(m), q = this.slip; return this.at(h.u + q.u * left, h.d + q.d * left, h.z + q.z * left); }
    return this.loose && this.at(this.loose.u, this.loose.d, this.loose.z);
  }

  protected ball(s: Shot, b: Spot): void {
    const { sim } = s, { scr } = this, k = this.sc(b.u, b.d, b.z), c = this.ballPx, t = sim.phase === 'air' ? sim.ball : null;
    { const w = clamp((k * 0.42) / this.fine - b.z * 0.3, 2, 6); this.dab(this.X(b.u, b.d), this.Y(b.u, b.d), w, SHADE, 0.45, 0); } // right under it: how high it is
    let angle = this.loose ? this.loose.angle : 0.2, long = 1;
    if (t) {
      const f = clamp(t.t / t.dur, 0, 1);
      ({ angle, long } = this.nose(t));
      for (let i = 1; i < 10; i++) { // a fading trail
        const q = f - i * 0.028; if (q < 0) break;
        const p = this.flight(t, q), w = Math.max(0.7, 2.6 - i * 0.22);
        this.dab(p.x, p.y, w, PALE, 0.5 - i * 0.05, 0);
      }
    }
    drawBall(c, clamp(k * 0.21, 2.7 * this.fine, 5 * this.fine), angle, long, t && !t.tip ? this.clock * 34 : 0); // (as big as the one in his hands; far away it's kept big enough to see)
    scr.stamp(c, R(b.x), R(b.y));
  }

  /** Teammates and opponents watching from the sidelines: you on the left. */
  protected sidelines(s: Shot, jobs: [number, () => void][]): void {
    const left = s.onOffense ? s.offKit : s.defKit, right = s.onOffense ? s.defKit : s.offKit, first = Math.ceil((s.ballOn + 3) / 3.7);
    if (this.benchFor !== left || !this.bench.length) {
      this.benchFor = left;
      this.bench = Array.from({ length: 16 }, (_, i) => {
        const pose: PoseName = i % 3 ? 'idle' : 'hips';
        const look = lookOf(`B${i}`, i % 4 === 0 ? 'ol' : ['wr', 'lb', 'db', 'te'][i % 4], i & 1 ? right : left);
        return { u: (i & 1 ? 1 : -1) * (29.2 + ((i >> 1) % 2)), look, pose, b: [...POSES[pose]], k: 0 };
      });
    }
    const cheer = s.sim.phase === 'done' && s.players && (s.party || s.sim.result === 'int');
    this.bench.forEach((m, i) => {
      const yard = (first + (i >> 1)) * 3.7 + (i % 3) * 0.4, d = yard - s.ballOn, mine = !(i & 1), up = cheer && mine === (s.party || !s.onOffense);
      const X = this.px(m.u, d), Y = this.py(d), k = Math.min(this.scale(d) * TALL, 1.1), c = this.side[i];
      if (yard > 108 || X < -30 * this.fine || X > this.W + 30 * this.fine || Y < -10 || Y > this.H + 60 * this.fine) return;
      if (Math.abs(k - m.k) > 0.03 || (this.tick + i) % 8 === 0) { // a new drawing now and then
        const goal = POSES[up ? 'cheer' : m.pose], yaw = m.u < 0 ? 1.9 : -1.9;
        for (let n = 0; n < 16; n++) m.b[n] = lerp(m.b[n], goal[n] + (n ? 0 : Math.sin(this.clock * 3 + i) * 0.8), 0.6);
        drawBody(c, m.look, m.b, k, yaw, yaw, null);
        m.k = k;
      }
      const hop = up ? Math.abs(Math.sin(this.clock * 7 + i)) * 0.5 : 0;
      jobs.push([d, () => { this.shadow(m.u, d, 12 * k); this.scr.stamp(c, R(X), R(Y) - R(hop * this.scale(d))); }]);
    });
  }

  protected pylon(u: number, d: number): void {
    const X = R(this.px(u, d)), Y = R(this.py(d)), s = this.scale(d), w = Math.max(2, R(0.42 * s)), h = Math.max(3, R(1.1 * s));
    if (Y < 0 || Y > this.H + h) return;
    this.scr.rect(X - 1, Y - h - 1, w + 2, h + 2, EDGE);
    this.scr.rect(X, Y - h, w, h, pack('#ff8a2e'));
    this.scr.rect(X, Y - h, w >> 1, h, pack('#ffb56b'));
  }

  protected goalpost(d: number): void {
    const P = (u: number, z: number) => [R(this.px(u, d, z)), R(this.py(d, z))], w = Math.max(1, R(this.scale(d) * 0.17));
    const parts = [[P(0, 3.4), P(0, 0)], [P(-3.1, 3.4), P(3.1, 3.4)], [P(-3.1, 13), P(-3.1, 3.4)], [P(3.1, 13), P(3.1, 3.4)]];
    if (P(0, 0)[1] < 0) return;
    // (the uprights lean out with the lens: a straight bar from the crossbar up looks right at this size)
    for (const p of parts.slice(2)) p[0][0] = p[1][0];
    for (const [o, f] of [[w + 1, EDGE], [w, pack('#ffcb2e')]]) for (const [a, b] of parts) this.scr.rect(a[0] - o + 1, a[1] - o + 1, b[0] - a[0] + o * 2 - 1, b[1] - a[1] + o * 2 - 1, f);
    for (const [a, b] of parts) this.scr.rect(a[0], a[1], Math.max(1, b[0] - a[0]), Math.max(1, b[1] - a[1]), pack('#fff0a8'));
  }

  protected partyAt = -1;
  protected confetti(s: Shot): void {
    if (this.partyAt < 0) this.partyAt = this.clock;
    const k = this.clock - this.partyAt, r = rng(3), cols = [s.theme.home[0], '#ffcb2e', '#ffffff', '#ff7d6b', '#7be08a'].map(pack);
    for (let i = 0; i < 90; i++) {
      const x = r() * this.W + Math.sin(k * 3 + i) * 8 * this.fine, y = -20 - r() * this.H * 0.5 + k * (110 + r() * 60) * this.fine;
      this.scr.rect(R(x), R(y), this.o(3), this.o(Math.abs(Math.sin(k * 7 + i)) > 0.5 ? 4 : 2), cols[i % 5]);
    }
  }
}

const nearestSize = (k: number): number => { let best = 0; for (let i = 1; i < FAN_SIZES.length; i++) if (Math.abs(FAN_SIZES[i] - k) < Math.abs(FAN_SIZES[best] - k)) best = i; return best; };

/** The wall's pads: background and lettering, in the home colours. */
function signColors(t: Theme): [string, string][] {
  const [a, b] = t.home, on = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 150 ? '#23233a' : '#ffffff'; };
  return [[a, on(a)], [b, on(b)], ['#f2f0ea', '#24305f']];
}
