// The pregame show (about 14 seconds, tap to skip), from beside the field: the camera flies in over the stadium and
// down to the sideline with the matchup up; the home team bursts through its banner and runs right at you (smoke,
// flames, fireworks, the band and the cheer squad); then the coin toss at midfield, and who gets the ball.
import type { Theme } from './arena';
import { type Look, type Outfit, SKIN, lookOf, outfit } from './body';
import { C } from './config';
import { drawText, textWidth } from './font';
import type { Side } from './match';
import { type Px, pack, shade } from './px';
import type { Extra, Sideline, Zone } from './sideline';
import type { TeamColor } from './sprites';
import { contrast, inkOn } from './ui/kit';
import { badge, lowerThird, plate, swoosh, wipe } from './ui/tv';
import { clamp, lerp } from './util';
import type { View } from './view';
import { SIDE, letters } from './arena';

export interface IntroInfo {
  home: Side; // whose stadium (that team runs out)
  top: string; // the line over the matchup: the storyline, or the week
  big: boolean; // a big game: more fireworks
  names: Record<Side, string>; // school names (or YOU / CPU)
  mascots: Record<Side, string>;
  abbrs: Record<Side, string>;
  colors: Record<Side, [string, string]>;
  college?: boolean; // a college game: a marching band, a bigger stadium
  tags?: Record<Side, string>; // under each badge, e.g. "NO.4 9-1"
}

/** What the show needs from the Game. */
export interface IntroHost {
  view: View;
  theme: Theme;
  left: Zone; right: Zone; // the end zones
  /** Draws on the field's own canvas with the sideline camera. */
  film(draw: (side: Sideline, field: CanvasRenderingContext2D) => void): void;
}

const FLY_END = 4.6, RUN_END = 10, TOSS_END = 14.4, WIPE = 0.26; // the timeline (seconds)
export const INTRO_LENGTH = TOSS_END;
const MID = 50, ARCH_F = SIDE + 4.6, BANNER_F = SIDE - 2.5, SPEED = 7.5, RUNNERS = 13; // yards along the field, away from the middle; yards a second

const REF: Outfit = { jersey: '#fbf8ef', trim: '#fbf8ef', helmet: '#fbf8ef', stripe: '#fbf8ef', pants: '#2a2a3c', sock: '#2a2a3c', num: '#23233a', shoe: '#23233a' };
const plain = (l: Look): Look => ({ ...l, num: null, gloves: null, sleeve: 0, big: false });
export const referee = (): Look => ({ ...plain(lookOf('THE REF', 'wr', 'blue')), fit: REF, hat: 'cap', stripes: true });
/** A bandsman in the school's colours: every other one has a horn. */
export function bandsman(i: number, kit: TeamColor, colors: [string, string]): Look {
  const fit = outfit({ jersey: colors[0], trim: colors[1], helmet: colors[0], pants: '#fff1e8' });
  return { ...plain(lookOf(`BAND${i}`, 'wr', kit)), hat: 'shako', gloves: '#fbf8ef', horn: i % 3 !== 2, fit: { ...fit, sock: fit.pants } };
}
/** One of the cheer squad: her hair (a ponytail, long or pigtails), a bow and pom-poms in the school's colours. */
export function cheerer(i: number, colors: [string, string]): Look {
  const skin = [0, 2, 1, 4, 0, 1, 3, 1, 2, 0][i % 10], fit = outfit({ jersey: colors[0], trim: colors[1], helmet: colors[0], pants: '#fff1e8' }), legs = SKIN[skin];
  const mane = [['#f6cd5b', '#c25a2c', '#8a4a26'], ['#8a4a26', '#e0a63f'], ['#4a2b20', '#2c1d1c'], ['#241a1f', '#59301f'], ['#1b1519', '#4a2a20']][skin];
  return { ...plain(lookOf(`SPIRIT${i}`, 'wr', 'blue')), skin, hat: 'hair', skirt: true, hairdo: (['tail', 'down', 'pigs'] as const)[i % 3], mane: mane[(i >> 1) % mane.length], poms: i & 1 ? fit.trim : '#fbf8ef', fit: { ...fit, pants: legs, sock: legs, shoe: '#fbf8ef' } };
}

interface Bit { x: number; f: number; z: number; vx: number; vf: number; vz: number; life: number; color: number; size: number; fire?: boolean }

/** Cameras going off in the stands. */
export function flashes(g: Px, v: Sideline, n: number): void {
  const wall = v.spotAt(50, SIDE + 6.6, 1.5).y, u = Math.max(2, v.ink * 2);
  const now = Math.floor(v.time * 13), dice = (k: number) => { const s = Math.sin(now * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); }; // (each one stays for a moment, however fast the screen is)
  for (let i = 0; i < n; i++) if (dice(i) < 0.5) { const x = Math.round(dice(i + 20) * g.w), y = Math.round(dice(i + 40) * wall) - 6; g.rect(x - u, y, u * 3, u, pack('#ffffff')); g.rect(x, y - u, u, u * 3, pack('#ffffff')); }
}

export class Intro {
  t = 0;
  done = false;
  private bits: Bit[] = []; // sparks, torn paper
  private puffs: { x: number; f: number; z: number; r: number; life: number }[] = [];
  private nextShell = FLY_END + 0.3;
  private nextPuff = FLY_END;
  private torn = 0; // when the banner tore
  private runners: { delay: number; lane: number; look: Look; big: boolean }[] = [];
  private captains: { look: Look; side: Side }[] = [];

  constructor(public info: IntroInfo, public kits: Record<Side, TeamColor>, public receiving: Side) {
    const { home, names } = info, away: Side = home === 'you' ? 'cpu' : 'you';
    for (let i = 0; i < RUNNERS; i++) {
      const kind = i === 0 ? 'qb' : i % 5 === 3 ? 'ol' : i % 5 === 4 ? 'dl' : ['wr', 'lb', 'db', 'rb'][i % 4];
      this.runners.push({ delay: FLY_END + 0.12 + i * 0.13, lane: i === 0 ? 0 : (i & 1 ? 1 : -1) * (1.6 + (i >> 1) * 1.75), look: lookOf(`${names[home]}${i}`, kind, kits[home], i === 0 ? 7 : undefined), big: kind === 'ol' || kind === 'dl' });
    }
    this.captains = [[home, 'qb', 7], [home, 'lb', 52], [away, 'qb', 11], [away, 'dl', 95]].map(([s, k, n]) => ({ side: s as Side, look: lookOf(`${names[s as Side]}C${n}`, k as string, kits[s as Side], n as number) }));
  }

  /** How loud the crowd is. */
  get hype(): number { return this.t < FLY_END - 0.5 ? 0.25 : this.t < RUN_END ? 1 : this.t > RUN_END + 2.2 ? 0.8 : 0.2; }
  skip(): void { this.done = true; }

  update(dt: number): void {
    this.t += dt;
    const t = this.t, { colors, home, big } = this.info, own = colors[home];
    if (t >= TOSS_END) { this.done = true; return; }
    if (t > this.nextShell && t < RUN_END - 0.5) { // fireworks over the stands
      this.nextShell = t + (big ? 0.28 : 0.5) * (0.7 + Math.random() * 0.6);
      const x = MID + (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 13), z = 5 + Math.random() * 2.5, c = [own[0], own[1], '#fff1e8', '#ffd83d'].map((q) => pack(shade(q, 0.25)));
      for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, v = (i & 1 ? 8 : 5.4) + Math.random() * 1.6; this.bits.push({ x, f: SIDE + 8, z, vx: Math.cos(a) * v, vf: 0, vz: Math.sin(a) * v + 1.5, life: 1, color: c[i % 4], size: 0.34, fire: true }); }
    }
    if (t > this.nextPuff && t < FLY_END + 3) { // smoke out of the tunnel
      this.nextPuff = t + 0.06;
      const side = Math.random() < 0.5 ? -1 : 1;
      this.puffs.push({ x: MID + side * (2 + Math.random() * 2.4), f: ARCH_F - 1 - Math.random(), z: 0.4, r: 0.45, life: 1 });
    }
    for (const p of this.puffs) { p.x += (p.x - MID) * 0.7 * dt; p.f -= 1.6 * dt; p.z += 0.7 * dt; p.r += 1.1 * dt; p.life -= dt * 0.6; }
    this.puffs = this.puffs.filter((p) => p.life > 0);
    if (!this.torn && this.runner(0).f <= BANNER_F + 0.3) { // the first man goes through the paper
      this.torn = t;
      for (let i = 0; i < 46; i++) this.bits.push({ x: MID + (Math.random() - 0.5) * 8, f: BANNER_F - 0.4, z: 0.6 + Math.random() * 3.4, vx: (Math.random() - 0.5) * 11, vf: -2 - Math.random() * 6, vz: 1 + Math.random() * 5, life: 1.5, color: pack(i % 3 ? own[0] : i % 2 ? own[1] : '#fbf8ef'), size: 0.3 + Math.random() * 0.25 });
    }
    for (const b of this.bits) { b.x += b.vx * dt; b.f += b.vf * dt; b.z = Math.max(0, b.z + b.vz * dt); b.vz -= (b.fire ? 5 : 9) * dt; const k = (b.fire ? 0.965 : 0.94) ** (dt * 60); b.vx *= k; b.vf *= k; if (b.fire) b.vz *= 0.97 ** (dt * 60); b.life -= dt * (b.fire ? 0.85 : 0.6); }
    this.bits = this.bits.filter((b) => b.life > 0);
  }

  /** Where a runner is: straight at the banner, then they fan out. */
  private runner(i: number): { x: number; f: number; yaw: number; on: boolean } {
    const r = this.runners[i], d = (this.t - r.delay) * SPEED, from = ARCH_F + 1.4;
    const lane = (q: number) => { const k = clamp((q - 5) / 15, 0, 1); return MID + (i ? Math.sign(r.lane) * 0.55 * Math.min(1, q / 3) : 0) + r.lane * k * k * (3 - 2 * k); };
    const x = lane(d), dx = (lane(d + 0.4) - x) / 0.4;
    return { x, f: from - d, yaw: Math.atan2(dx, -1), on: d > 0 && from - d > -34 };
  }

  // ---------- the pictures ----------
  render(ctx: CanvasRenderingContext2D, host: IntroHost): void {
    const v = host.view, t = this.t, { home, colors } = this.info;
    ctx.clearRect(0, 0, v.w, v.h);
    host.film((side, field) => (t < FLY_END ? this.fly(side, field, host) : t < RUN_END ? this.runOut(side, field, host) : this.toss(side, field, host)));
    if (t < FLY_END) this.matchup(ctx, v);
    else if (t < RUN_END) { if (t > FLY_END + 1.6) lowerThird(ctx, v, `HERE COME THE ${this.info.mascots[home]}`, '', colors[home][0], C.white, t - FLY_END - 1.6); }
    else this.tossResult(ctx, v);
    for (const [cut, color] of [[FLY_END, colors[home][0]], [RUN_END, colors[home][0]]] as const) {
      if (t > cut - WIPE && t < cut) wipe(ctx, v, color, (t - cut + WIPE) / WIPE, false);
      else if (t >= cut && t < cut + WIPE) wipe(ctx, v, color, (t - cut) / WIPE, true);
    }
    if (t > 0.6 && t < TOSS_END - 0.4) drawText(ctx, 'TAP TO SKIP', v.w - v.right - 5, 6, { align: 'right', color: 'rgba(255,241,232,0.7)', shadow: 'rgba(0,0,0,0.5)' });
  }

  private set(host: IntroHost) { return { clock: this.t, theme: host.theme, left: host.left, right: host.right, hype: this.hype }; }

  /** Over the stadium and down to the sideline, where both teams warm up. */
  private fly(side: Sideline, field: CanvasRenderingContext2D, host: IntroHost): void {
    const k = clamp(this.t / (FLY_END - 0.35), 0, 1), e = k * k * (3 - 2 * k), { home } = this.info, away: Side = home === 'you' ? 'cpu' : 'you', people: Extra[] = [];
    for (let i = 0; i < 16; i++) { // the home team on the right half, the visitors on the left; every third man jogs across
      const own = i >= 8, n = i % 8, jog = n % 3 === 2, dir = n & 1 ? 1 : -1, x0 = (own ? 57 : 24) + (n % 4) * 5.4, f = -7 + (n >> 2) * 11 + (n % 3) * 2;
      people.push({ look: this.squad(own ? home : away, i), x: x0 + (jog ? dir * this.t * 3.4 : 0), f, speed: 3.4, yaw: jog ? (dir * Math.PI) / 2 : Math.PI + (n % 4 - 1.5) * 0.7, pose: jog ? 'run' : (['idle', 'hips', 'split', 'ready'] as const)[(n + i) % 4] });
    }
    side.scene(field, { ...this.set(host), shot: 1, cam: { x: lerp(62, MID, e), f: lerp(6, -5, e), zoom: lerp(1, 1.08, e), up: 1.3 * (1 - e) }, people, over: (g, v) => flashes(g, v, 3) });
  }
  private squads = new Map<number, Look>();
  private squad(s: Side, i: number): Look {
    let l = this.squads.get(i); if (!l) this.squads.set(i, (l = lookOf(`${this.info.names[s]}W${i}`, ['wr', 'lb', 'ol', 'db', 'rb', 'te', 'qb', 'dl'][i % 8], this.kits[s])));
    return l;
  }

  /** Out of the arch, through the banner and right past the camera. */
  private runOut(side: Sideline, field: CanvasRenderingContext2D, host: IntroHost): void {
    const { home, colors, college } = this.info, own = colors[home], kit = this.kits[home], since = this.t - FLY_END, people: Extra[] = [];
    this.runners.forEach((r, i) => { const at = this.runner(i); if (at.on && at.f < ARCH_F) people.push({ look: r.look, x: at.x, f: at.f, yaw: at.yaw, pose: 'run', speed: SPEED }); else people.push({ look: r.look, x: -99, f: 0, yaw: 0, pose: 'run' }); });
    for (let i = 0; i < 10; i++) { // the cheer squad lines the way
      const s = i & 1 ? 1 : -1, n = i >> 1, up = Math.abs(Math.sin(this.t * 6 + n * 0.9 + (s > 0 ? 1.5 : 0)));
      people.push({ look: this.crew(i, () => cheerer(i, own)), x: MID + s * (7.4 + n * 1.5), f: 21 - n * 5.2, z: up * 0.55, yaw: Math.PI + s * 0.45, pose: up > 0.45 ? 'cheer' : 'spread' });
    }
    if (college) for (let i = 0; i < 20; i++) { // the band, along the wall
      const s = i & 1 ? 1 : -1, n = i >> 1, step = Math.floor(this.t * 4 + i * 0) & 1;
      people.push({ look: this.crew(100 + i, () => bandsman(i, kit, own)), x: MID + s * (8.6 + (n % 5) * 2.5 + (n >= 5 ? 1.2 : 0)), f: SIDE + (n >= 5 ? 4.6 : 2.4), z: step === (n & 1) ? 0.12 : 0, yaw: Math.PI - s * 0.15, pose: 'horn' });
    }
    const e = swoosh(since / 4.6);
    side.scene(field, {
      ...this.set(host), shot: 2, cam: { x: MID, f: lerp(17, 2, e), zoom: lerp(1.3, 1.08, e) }, people,
      props: [[ARCH_F + 0.5, (g, v) => this.arch(g, v)], [BANNER_F, (g, v) => this.banner(g, v)], [ARCH_F - 0.6, (g, v) => this.flames(g, v)]],
      over: (g, v) => this.sparks(g, v),
    });
  }
  private crews = new Map<number, Look>();
  private crew(i: number, make: () => Look): Look { let l = this.crews.get(i); if (!l) this.crews.set(i, (l = make())); return l; }

  /** The blow-up arch they come out of, in the school's colours, dark inside. */
  private arch(g: Px, v: Sideline): void {
    const [c0, c1] = this.info.colors[this.info.home], wide = 4.2, high = 5, tube = 0.85, n = 22, at = (i: number) => { const a = Math.PI * (i / n); return v.spotAt(MID - Math.cos(a) * wide, ARCH_F, Math.sin(a) ** 0.8 * high); };
    const b = v.spotAt(MID, ARCH_F), dark = pack('#14182e');
    for (let i = 0; i < n; i++) { const p = at(i), q = at(i + 1), x0 = Math.round(Math.min(p.x, q.x)), x1 = Math.round(Math.max(p.x, q.x)), y = Math.round((p.y + q.y) / 2); g.rect(x0, y, x1 - x0 + 1, Math.round(b.y) - y, dark); }
    const e = v.ink;
    for (let i = 0; i < n; i++) { const p = at(i), q = at(i + 1); g.cel(p.x, p.y, q.x, q.y, tube * p.k, tube * q.k, pack('#23233a'), undefined, e); }
    for (let i = 0; i < n; i++) { const p = at(i), q = at(i + 1), c = Math.floor(i / 2) & 1 ? c1 : c0; g.cel(p.x, p.y, q.x, q.y, tube * p.k, tube * q.k, pack(shade(c, 0.08)), pack(shade(c, -0.22))); }
  }

  /** The paper banner: held up by two poles until the first man goes through it; then the halves hang and flap. */
  private banner(g: Px, v: Sideline): void {
    const { colors, home, mascots, abbrs } = this.info, [c0, c1] = colors[home], half = 5.6, z0 = 0.5, z1 = 4.4, open = this.torn ? swoosh((this.t - this.torn) / 0.45) : 0, ink = pack('#23233a');
    const P = (x: number, z: number) => { const p = v.spotAt(MID + x, BANNER_F, z); return [p.x, p.y]; }, e = v.ink / v.spotAt(MID, BANNER_F).k, flap = Math.sin(this.t * 7) * 0.08;
    for (const s of [-1, 1]) {
      const inner = lerp(0, 4.1, open) * s, sag = open * 1.1;
      const shape = (grow: number, c: number, a = 0, b = 1) => g.quad([...P(s * (half + grow), lerp(z0, z1, b) + grow), ...P(inner - s * grow * open, lerp(z0, z1, b) + grow - sag * b + flap), ...P(inner * (1 - 0.25 * open) - s * grow * open, lerp(z0, z1, a) - grow - sag * 0.4 + flap), ...P(s * (half + grow), lerp(z0, z1, a) - grow)], c);
      shape(e * 1.2, ink); shape(0, pack(c0)); shape(0, pack(c1), 0, 0.09); shape(0, pack(c1), 0.91, 1);
      const a = v.spotAt(MID + s * half, BANNER_F, 0), b = v.spotAt(MID + s * half, BANNER_F, 5); g.cel(a.x, a.y, b.x, b.y, 0.13 * a.k, 0.13 * a.k, ink, undefined, v.ink); g.cel(a.x, a.y, b.x, b.y, 0.13 * a.k, 0.13 * a.k, pack('#fbf8ef'));
    }
    if (open) return;
    const c = v.spotAt(MID, BANNER_F, (z0 + z1) / 2 + flap), room = half * 2 * c.k * 0.92, text = [`GO ${mascots[home]}`, mascots[home], abbrs[home]].find((q) => (q.length * 6 - 1) * 3 < room) ?? abbrs[home], u = Math.max(1, Math.floor(Math.min(room / (text.length * 6 - 1), (c.k * 2) / 7)));
    letters(g, text, c.x + u, c.y - 3.5 * u + u, u, ink); letters(g, text, c.x, c.y - 3.5 * u, u, pack(contrast(c1, c0) >= 4 ? c1 : inkOn(c0)));
  }

  /** Flames on both sides as they come out, and the smoke. */
  private flames(g: Px, v: Sideline): void {
    for (const p of this.puffs) {
      const q = v.spotAt(p.x, p.f, p.z), r = p.r * q.k, h = Math.round(r * 0.8), c = pack('#e8ecf4');
      for (let j = -h; j <= h; j++) { const w = Math.round(r * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); g.mix(Math.round(q.x) - w, Math.round(q.y) + j, w * 2, 1, c, 0.24 * p.life); }
    }
    const t = this.t - FLY_END; if (t < 0.25 || t > 3.3) return;
    for (const s of [-1, 1]) for (const [k, x] of [[0, 6.6], [1, 12.6]] as const) {
      const on = clamp(Math.sin((t - 0.25 - k * 0.3) * 4.4) * 3, 0, 1); if (on <= 0) continue;
      for (const [c, w, h] of [['#ff7a2e', 0.62, 5.4], ['#ffb52e', 0.42, 4.2], ['#fff1b8', 0.22, 2.6]] as const) {
        let was = v.spotAt(MID + s * x, ARCH_F - 0.6, 0.1);
        for (let i = 1; i <= 7; i++) { const q = v.spotAt(MID + s * x + Math.sin(this.t * 23 + i * 1.4 + x) * 0.07 * i, ARCH_F - 0.6, (i / 7) * h * on), r = w * q.k * (1 - (i / 7) ** 2 * 0.85); g.cel(was.x, was.y, q.x, q.y, r, r, pack(c)); was = q; }
      }
    }
  }

  private sparks(g: Px, v: Sideline): void {
    flashes(g, v, 5);
    for (const b of this.bits) {
      if (b.life < 0.3 && Math.random() < 0.4) continue; // (they flicker out)
      const p = v.spotAt(b.x, b.f, b.z), w = Math.max(2, Math.round(b.size * p.k * Math.min(1, b.life + 0.3)));
      if (b.fire) for (const [q, m] of [[0.07, 0.6], [0.14, 0.4]] as const) { const r = v.spotAt(b.x - b.vx * q, b.f, b.z - b.vz * q), n = Math.max(1, Math.round(w * m)); g.rect(Math.round(r.x), Math.round(r.y), n, n, b.color); }
      g.rect(Math.round(p.x - w / 2), Math.round(p.y - w / 2), w, b.fire ? w : Math.max(1, Math.round(w * Math.abs(Math.sin(b.life * 14 + b.x)))), b.color);
    }
  }

  /** The captains, the referee, the coin. */
  private toss(side: Sideline, field: CanvasRenderingContext2D, host: IntroHost): void {
    const t = this.t - RUN_END, up = t - 0.85, f = clamp(up / 1.25, 0, 1), after = up - 1.25, won = after > 0.1, { receiving } = this, home = this.info.home;
    const people: Extra[] = [{ look: this.crew(200, referee), x: MID, f: 1.4, yaw: Math.PI, pose: up > -0.15 && up < 0.2 ? 'spread' : won ? 'point' : 'hips', z: 0 }];
    this.captains.forEach((c, i) => {
      const s = c.side === home ? 1 : -1, back = i & 1, win = won && c.side === receiving;
      people.push({ look: c.look, x: MID + s * (2.7 + back * 1.5), f: 0.2 + back * 1.5, yaw: win ? Math.PI + s * 0.35 : (-s * Math.PI) / 2 - s * 0.5, pose: win ? (back ? 'cheer' : 'flex') : won ? 'hips' : i % 2 ? 'hips' : 'idle', z: win && back ? Math.abs(Math.sin(this.t * 7)) * 0.35 : 0 });
    });
    const look = clamp(up / 0.4, 0, 1) * (1 - clamp((f - 0.7) / 0.3, 0, 1));
    side.scene(field, {
      ...this.set(host), shot: 3, cam: { x: MID + Math.sin(t * 0.5) * 0.5, f: lerp(3, 2.6, swoosh(t / 3)) + look * 1.2, zoom: lerp(1.5, 1.66, swoosh(t / 3)) }, people,
      over: (g, v) => {
        if (up <= 0) return;
        const z = f < 1 ? 1.4 * (1 - f) + Math.sin(f * Math.PI) * 3.4 : 0.05, p = v.spotAt(MID, 0.2, z), flip = f < 1 ? Math.abs(Math.cos(up * 21)) : 0.4, r = 0.3 * p.k, h = Math.max(1, r * flip), gold = Math.cos(up * 21) > 0 || f >= 1 ? ['#ffd83d', '#fff1b8'] : ['#d99a1e', '#ffd83d'];
        const oval = (w: number, q: number, dx: number, c: number) => { for (let j = -Math.round(q); j <= Math.round(q); j++) { const n = Math.round(w * Math.sqrt(Math.max(0, 1 - (j / (q + 0.5)) ** 2))); g.rect(Math.round(p.x + dx) - n, Math.round(p.y) + j, n * 2, 1, c); } };
        oval(r + v.ink, h + v.ink, 0, pack('#23233a')); oval(r, h, 0, pack(gold[0])); oval(r * 0.5, h * 0.5, -r * 0.18, pack(gold[1]));
      },
    });
  }

  // ---------- the graphics ----------
  private matchup(ctx: CanvasRenderingContext2D, v: View): void {
    const { info } = this, { home, colors, abbrs, names, mascots, tags } = info, away: Side = home === 'you' ? 'cpu' : 'you';
    const k = swoosh((this.t - 0.5) / 0.45); if (k <= 0) return;
    const w = Math.min(300, v.w - v.left - v.right - 16), h = 46, x = Math.round(v.w / 2 - w / 2), y = Math.round(lerp(v.h + 4, v.h - Math.min(v.bottom, 8) - 8 - h, k));
    plate(ctx, { x, y, w, h });
    ctx.fillStyle = colors[away][0]; ctx.fillRect(x, y, Math.ceil(w / 2), 2); ctx.fillStyle = colors[home][0]; ctx.fillRect(x + Math.ceil(w / 2), y, Math.floor(w / 2), 2);
    const bw = 54, half = w / 2 - bw - 22, mid = v.w / 2;
    badge(ctx, { x: x + 7, y: y + 9, w: bw, h: 20 }, abbrs[away], colors[away], 2);
    badge(ctx, { x: x + w - 7 - bw, y: y + 9, w: bw, h: 20 }, abbrs[home], colors[home], 2);
    const put = (s: Side, at: number, align: 'left' | 'right') => {
      const lines = names[s] === mascots[s] ? [names[s]] : [names[s], mascots[s]];
      lines.forEach((l, i) => drawText(ctx, textWidth(l) <= half ? l : l.slice(0, Math.floor(half / 4)), at, y + (lines.length > 1 ? 12 : 17) + i * 10, { align, color: i ? C.grey : C.white }));
      if (tags?.[s]) drawText(ctx, tags[s], s === away ? x + 7 + bw / 2 : x + w - 7 - bw / 2, y + 35, { align: 'center', color: C.yellow });
    };
    put(away, x + bw + 13, 'left');
    put(home, x + w - bw - 13, 'right');
    drawText(ctx, 'AT', mid, y + 17, { align: 'center', color: C.yellow });
    const top = info.top, tw = textWidth(top) + 14;
    ctx.fillStyle = '#23233a'; ctx.fillRect(Math.round(mid - tw / 2) - 1, y - 7, tw + 2, 13);
    ctx.fillStyle = '#ffd83d'; ctx.fillRect(Math.round(mid - tw / 2), y - 6, tw, 11);
    drawText(ctx, top, mid, y - 3, { align: 'center', color: '#23233a' });
    if (!tags?.[away] || !tags?.[home] || w > 250) drawText(ctx, info.big ? 'THE WHOLE STATE IS WATCHING' : 'KICKOFF IS NEXT', mid, y + 35, { align: 'center', color: C.grey });
  }

  private tossResult(ctx: CanvasRenderingContext2D, v: View): void {
    const age = this.t - RUN_END - 2.25, { abbrs, names, colors, mascots } = this.info, r = this.receiving, you = names.you === 'YOU';
    if (age < 0) { if (this.t > RUN_END + 0.3) lowerThird(ctx, v, 'COIN TOSS', '', '#ffd83d', '#ffd83d', this.t - RUN_END - 0.3); return; }
    lowerThird(ctx, v, you ? (r === 'you' ? 'YOU WIN THE TOSS' : 'CPU WINS THE TOSS') : `${abbrs[r]} WINS THE TOSS`, you ? 'AND GETS THE BALL FIRST'.replace('GETS', r === 'you' ? 'GET' : 'GETS') : `THE ${mascots[r]} GET THE BALL FIRST`, colors[r][0], C.white, age);
  }
}
