// The run game: what everybody does when the ball is handed (or pitched) to
// the running back, and on the fake of a play-action pass. The line drives
// people off the ball and away from the hole, a puller leads through it, the
// linebackers read the play and fill, and the back looks for daylight.
// The Sim owns the players and steps this; nothing here draws.
import { YD, fx, fy } from './config';
import type { Handoff } from './playbook/plays';
import type { Actor, Sim } from './sim';
import { type Vec, clamp, dist, lerp, moveToward, rand } from './util';

/** One man blocking another at the line. up / out: how fast (yards a second) he moves him downfield and away from the hole. */
interface Block {
  b: Actor; d: Actor; up: number; out: number; way: number; on: boolean; at: number; via: Vec | null;
  jolt: number; // a puller (or a lead blocker) gets there at a run: how hard he hits him (yards a second, wearing off)
  hit: boolean; // he gets there on the run (a puller, a lead blocker)
  two: boolean; // somebody is helping him right now: a double team
}
/** A double team: b helps on another man's block until it's time, then goes up to his own man (or looks for one). */
interface Combo { b: Actor; on: Block; until: number; then: Block | null; side: number }

/** When the back gets it, sim seconds after the snap. */
const MESH: Record<Handoff['scheme'], number> = { zone: 0.52, stretch: 0.52, power: 0.56, counter: 0.8, toss: 0.72, draw: 1.05, trap: 0.5 };
/** How much longer the linebackers need to see it (seconds): misdirection, or it looks like a pass. */
const HIDES: Record<Handoff['scheme'], number> = { zone: -0.04, stretch: -0.03, power: -0.03, counter: 0.1, toss: -0.1, draw: 0, trap: 0 };
export const PITCH = 0.34; // a toss leaves the QB's hands
const HANDS_ON = 6; // px: close enough to block him
const ARM = 4; // px: a blocked man this close to the runner can still get an arm on him

const SMALL = 16; // rating points: how much easier it is to move a defensive back who plays in the box than a linebacker
const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.7; // about a bell curve

export class RunGame {
  readonly side: number; // which way it goes: -1 left, +1 right
  readonly gap: number; // where at the line it's aimed (px)
  readonly mesh: Vec; // where the back takes it (or fakes it)
  readonly at: number;
  private blocks: Block[] = [];
  private combos: Combo[] = [];
  private want: number; // the hole he's running to (px across)
  private lookAt = 0;
  private cuts = 0; // how often he's changed his mind
  private open = 0; // how much room there is in it (px)
  private met = false; // he's at the QB
  private through = false; // past the line: he's a runner in the open field now
  private reads = new Map<Actor, number>(); // when each linebacker has figured it out (sim seconds)
  private tried = new Set<Actor>(); // blocked defenders who already reached for him

  constructor(private sim: Sim, readonly back: Actor, readonly h: Handoff, private mirror: boolean, readonly fake: boolean, lean: number, known: number) {
    const m = mirror ? -1 : 1, bx = sim.ballX, qb = sim.qb;
    this.side = Math.sign(h.gap * m) || 1;
    this.gap = fx(bx + h.gap * m);
    this.want = this.gap;
    const from = Math.sign(back.x - qb.x) || this.side;
    this.mesh = h.scheme === 'toss' ? { x: back.x + this.side * 5.5 * YD, y: fy(-4.4) } : { x: qb.x + from * 0.85 * YD, y: qb.y - 0.6 * YD };
    this.at = MESH[h.scheme];
    for (const d of sim.defense) {
      if (fake && d.kind === 'db' && d.zone?.deep && Math.abs(d.x - fx(bx)) < 13 * YD && Math.random() < 0.3 + lean * 0.35 - known * 0.2) this.reads.set(d, rand(0.45, 0.75)); // a safety who takes a step up too
      if (d.kind !== 'lb' || d.job === 'rush') continue;
      const quick = clamp(1 - sim.rd(d, 'tkl') * 0.006, 0.8, 1.2) * (1 - 0.3 * known) * (1 - 0.3 * lean); // he's seen it before, or you run it all the time
      // on a fake: how long he believes it (somebody who never sees a run hardly bites)
      this.reads.set(d, fake ? (Math.random() < 0.6 + lean * 0.35 - known * 0.3 ? rand(0.75, 1.15) * (1 + 0.35 * lean) : rand(0.25, 0.45)) : (rand(0.48, 0.8) + HIDES[h.scheme]) * quick);
    }
    if (!fake && h.scheme !== 'draw') this.assign();
  }

  /** Linebackers (not blitzing) read the backfield first: the Sim leaves them to us until then. */
  reading(d: Actor): boolean {
    if (this.h.scheme === 'draw') return false; // it looks like a pass: they drop
    const r = this.reads.get(d);
    return r !== undefined && (!this.fake || this.sim.t < r);
  }

  /** Who blocks whom: the men closest to the hole matter most; the last man on the back side is left alone. */
  private assign(): void {
    const { sim, side, gap, h } = this, mid = fx(sim.ballX);
    const free = sim.offense.filter((a) => a.job === 'block' && a !== this.back), pulls = (h.pull ?? []).map((i) => free.find((a) => a.id === `OL${this.mirror ? 4 - i : i}`)).filter((a): a is Actor => !!a), lead = free.find((a) => a.id === h.lead);
    if (lead) pulls.push(lead);
    for (const b of free) { b.job = 'drive'; b.assigned = null; }
    const line = free.filter((b) => !pulls.includes(b));
    const near = (p: Actor, q: Actor) => Math.abs(p.x - gap) - Math.abs(q.x - gap);
    const box = sim.defense.filter((d) => (d.kind === 'dl' || d.job === 'rush' || d.y > fy(8.5)) && Math.abs(d.x - mid) < 10 * YD && d.kind !== 'db' || (d.kind === 'db' && d.y > fy(8.5) && Math.abs(d.x - mid) < 6.5 * YD));
    const front = box.filter((d) => d.kind === 'dl' || (d.job === 'rush' && d.y > fy(3))).sort(near), second = box.filter((d) => !front.includes(d)).sort(near);
    const lean = side * (h.scheme === 'stretch' ? 0.8 : h.scheme === 'toss' ? 1.6 : h.scheme === 'zone' ? 0.8 : 0) * YD;
    const cost = (b: Actor, d: Actor) => Math.abs(b.x + lean - d.x) + 0.45 * Math.abs(b.y - d.y) + ((d.x - gap) * (b.x + lean - d.x) > 0 ? 1.4 * YD : 0); // better to be between him and the hole
    const give = (d: Actor, reach: number) => {
      const b = line.filter((x) => !this.blocks.some((k) => k.b === x)).sort((p, q) => cost(p, d) - cost(q, d))[0];
      if (b && cost(b, d) < reach * YD) this.blocks.push(this.block(b, d));
    };
    // a trap: the man over the hole is let through on purpose
    const bait = h.scheme === 'trap' ? front.filter((d) => d.kind === 'dl').sort((p, q) => Math.abs(p.x - gap - side * YD) - Math.abs(q.x - gap - side * YD))[0] : null;
    if (bait && pulls[0]) this.blocks.push({ ...this.block(pulls[0], bait), via: { x: gap - side * 1.4 * YD, y: fy(-1.7) } });
    for (const d of front) {
      if (d === bait) continue;
      const backside = (d.x - mid) * side < -4 * YD;
      if (backside && (h.scheme === 'zone' || h.scheme === 'counter' || h.scheme === 'trap') && !line.some((b) => b.kind === 'te' && (b.x - mid) * side < 0)) continue; // nobody for him: the QB's fake has to hold him
      give(d, 7);
    }
    for (const d of second) give(d, 7);
    for (const p of pulls) { // around the corner and up through the hole, on the first man there
      if (this.blocks.some((k) => k.b === p)) continue;
      const d = [...second, ...front].find((x) => !this.blocks.some((k) => k.d === x) && (x.x - mid) * side > -3 * YD);
      if (d) this.blocks.push({ ...this.block(p, d), via: { x: gap - side * (p === lead ? 0 : YD), y: fy(p === lead ? -0.8 : -1.4) } });
    }
    // double teams: a lineman on his way up to a linebacker (or with nobody to block) first helps move the man next door
    const wide = h.scheme === 'stretch' || h.scheme === 'toss';
    const helps = (b: Actor, then: Block | null) => {
      const on = this.blocks.filter((k) => k.d.kind === 'dl' && k.b !== b && !k.via && !this.combos.some((c) => c.on === k) && Math.abs(k.d.x - b.x) < 3.6 * YD).sort((p, q) => near(p.d, q.d))[0];
      if (!on) return false;
      this.combos.push({ b, on, then, until: !then ? rand(0.85, 1.15) : b.kind === 'te' ? rand(0.36, 0.52) : rand(0.5, 0.74), side: Math.sign(b.x - on.b.x) || 1 });
      return true;
    };
    for (const k of [...this.blocks].sort((p, q) => near(p.d, q.d))) if (!wide && second.includes(k.d) && line.includes(k.b)) helps(k.b, k);
    for (const b of line) { // nobody left for him: help out next door, then find somebody
      if (this.blocks.some((k) => k.b === b) || (b.kind === 'ol' && helps(b, null))) continue;
      b.job = 'lead'; b.leadReadyAt = 0.4;
    }
    for (const p of pulls) if (!this.blocks.some((k) => k.b === p)) { p.job = 'lead'; p.leadReadyAt = 0.3; }
  }

  /** How it goes when these two meet: line against line, and a little luck. */
  private block(b: Actor, d: Actor): Block {
    const { sim } = this, edge = sim.rd(b, 'blk') - (d.kind === 'dl' ? sim.rd(d, 'rsh') * 0.5 + sim.rd(d, 'tkl') * 0.5 : sim.rd(d, 'tkl')) + (d.kind === 'db' ? SMALL : 0);
    const wrong = (d.x - this.gap) * (b.x - d.x) > 0, q = gauss() * 0.8 + edge * 0.05 + (d.kind === 'dl' ? 0.1 : 0.2) - (wrong ? 0.45 : 0);
    const way = Math.sign(d.x - this.gap) || Math.sign(d.x - b.x) || 1, gapRun = this.h.scheme === 'power' || this.h.scheme === 'counter' || this.h.scheme === 'trap'; // (down blocks: more push)
    const here = d.kind === 'dl' && Math.abs(d.x - this.gap) < 3.2 * YD ? 0.4 : d.kind !== 'dl' && d.job !== 'rush' ? 0.6 : 0; // (a linebacker gets turned out of the hole) at the point of attack: this is the block that opens it
    return { b, d, up: clamp((this.h.scheme === 'power' ? 1.35 : gapRun ? 1 : 0.75) + q * 1.1, -1.6, 3.1), out: clamp(0.55 + here + q * 0.6, -0.5, 2.3), way, on: false, at: 0, via: null, jolt: 0, hit: b.id === this.h.lead || !!this.h.pull?.some((i) => b.id === `OL${this.mirror ? 4 - i : i}`), two: false };
  }

  /** The fake is still on: the QB has his back half turned and can't throw yet. */
  get faking(): boolean { return this.fake && this.sim.t < this.at + 0.12; }

  /** One step before the back has it: the fake or the mesh, the line firing out, the linebackers reading. */
  before(dt: number): void {
    const { sim, back, h, side } = this, t = sim.t, qb = sim.qb;
    if (this.fake && !this.faking) { this.fill(dt); return; } // the fake is over: whoever bit is still coming
    if (h.scheme === 'toss') sim.run(back, { x: back.x + side * 10 * YD, y: this.mesh.y }, back.speed * 0.86, dt);
    else {
      // he times it to take the ball on the run, already heading for the hole
      const pace = 5 * YD, d = dist(back, this.mesh), wait = this.at - 0.08 - d / pace;
      if (h.scheme === 'counter' && t < 0.42) sim.run(back, { x: back.x - side * 3 * YD, y: back.y }, 3 * YD, dt); // a false step the other way
      else if (t >= wait && !this.met) {
        this.met = d < 0.9 * YD;
        const u = d || 1, x = this.mesh.x - back.x, y = this.mesh.y - back.y;
        sim.run(back, { x: back.x + (x / u) * 2 * YD, y: back.y + (y / u) * 2 * YD }, pace, dt);
      } else if (this.met) sim.run(back, { x: this.gap, y: fy(1) }, pace * 1.1, dt);
    }
    if (h.scheme === 'draw' && !this.fake && t < this.at - 0.2) moveToward(qb, { x: qb.x, y: fy(-6) }, 1.6 * YD * dt); // a short drop: it looks like a pass
    if (!this.fake && h.scheme !== 'draw') this.line(dt);
    this.fill(dt);
    if (!this.fake && t >= this.at) this.give();
  }

  /** The ball changes hands. */
  private give(): void {
    const { sim, back, h } = this;
    if (h.scheme === 'draw') { // the pass protection turns into blocks
      for (const b of sim.blockers) {
        const r = b.engaged;
        if (!r || r.engagedBy !== b) continue;
        // he wants the QB: let him go where he's going, and turn him away from the middle
        const k = { ...this.block(b, r), on: true, at: sim.t };
        k.up = Math.min(k.up, 0.1); k.out -= 0.15;
        r.heldBy = b; r.heldUntil = sim.t + rand(1.2, 2.1) * clamp(1 + sim.rd(b, 'blk') * 0.012, 0.7, 1.3);
        b.blockTarget = r; b.job = 'drive'; this.blocks.push(k);
      }
      for (const b of sim.blockers) if (b !== back && b.kind !== 'qb' && !b.blockTarget) { b.job = 'lead'; b.leadReadyAt = sim.t; } // nobody on him: up to a linebacker
      for (const a of sim.actors) { a.engaged = null; a.engagedBy = null; }
      back.mv = { x: 0, y: -4 * YD };
    }
    for (const d of sim.defense) { // who sees it when (seconds from now)
      const lb = this.reads.get(d);
      d.react = d.job === 'rush' ? (sim.held(d) ? 0 : (d.x - this.gap) * this.side < -4 * YD ? rand(0.3, 0.6) : rand(0.05, 0.2)) // (the man on the back side has to respect the QB)
        : h.scheme === 'draw' ? rand(0.15, 0.4) + (d.zone?.deep ? 0.1 : 0)
        : lb !== undefined ? Math.max(0, lb - sim.t)
        : (d.zone?.deep ? rand(0.55, 0.95) : d.job === 'man' ? rand(0.6, 0.95) : rand(0.35, 0.65)) * (h.scheme === 'toss' ? 0.4 : h.scheme === 'stretch' ? 0.72 : 1); // (a toss is there for everybody to see)
      if (d.job === 'rush' && h.scheme === 'draw' && !sim.held(d)) d.react = rand(0.25, 0.4); // rushed right past him
    }
    sim.take(back);
  }

  /** A puller (or a lead blocker) takes the first man to show in the hole, whoever he is. */
  private inTheHole(k: Block): Actor {
    const { sim } = this, spot = { x: this.gap, y: fy(2) };
    const free = (d: Actor) => !sim.held(d) && sim.t >= d.stunUntil && d.y < k.b.y + YD && !this.blocks.some((o) => o !== k && o.d === d && (o.on || o.hit || !this.combos.some((m) => m.then === o)));
    const best = sim.defense.filter((d) => free(d) && dist(d, spot) < 9 * YD).sort((p, q) => dist(p, spot) - dist(q, spot))[0];
    return best && (!free(k.d) || dist(best, spot) < dist(k.d, spot) - YD) ? best : k.d;
  }

  /** The blocks at the line and up to the linebackers. */
  line(dt: number): void {
    const { sim } = this, c = sim.carrier;
    if (this.fake || (this.h.scheme === 'draw' && !sim.handed)) return;
    for (const k of this.blocks) k.two = false;
    for (const m of [...this.combos]) { // shoulder to shoulder on one man
      const { b, on } = m, d = on.d;
      if (sim.t > m.until || !this.blocks.includes(on) || sim.t < d.stunUntil || (m.then && dist(b, m.then.d) < 3.1 * YD)) { // time to go up
        this.combos.splice(this.combos.indexOf(m), 1);
        if (!m.then) { b.job = 'lead'; b.leadReadyAt = sim.t; }
        continue;
      }
      sim.run(b, { x: d.x + m.side * 3.4, y: d.y + 4.4 }, b.speed, dt);
      on.two = on.on && dist(b, d) < HANDS_ON + 1.5;
    }
    for (const k of [...this.blocks]) {
      if (this.combos.some((m) => m.then === k)) continue; // still helping next door
      if (k.hit && !k.on && this.h.scheme !== 'trap') k.d = this.inTheHole(k);
      const { b, d } = k, drop = () => { this.blocks.splice(this.blocks.indexOf(k), 1); if (d.heldBy === b) d.heldBy = null; b.blockTarget = null; b.job = 'lead'; b.leadReadyAt = sim.t + 0.35; };
      if (sim.t < d.stunUntil) { drop(); continue; }
      if (!k.on) {
        if (d.heldBy && d.heldBy !== b) { drop(); continue; }
        if (c && c.y < b.y - 4 * YD && dist(b, d) > 3 * YD) { drop(); continue; } // it's past him
        if (k.via) {
          sim.run(b, k.via, b.speed * 1.5, dt);
          if (dist(b, k.via) < 1.5 * YD || dist(b, d) < 2.6 * YD) k.via = null;
          if (dist(b, d) > HANDS_ON) continue;
        } else {
          const lead = clamp(dist(b, d) / b.speed, 0, 0.5), to = { x: d.x + d.mv.x * lead, y: d.y + d.mv.y * lead };
          sim.run(b, to, b.speed, dt);
        }
        if (dist(b, d) > HANDS_ON) continue;
        const second = d.kind !== 'dl' && d.job !== 'rush', r = Math.random() + clamp((sim.rd(b, 'blk') - sim.rd(d, 'tkl')) * 0.01, -0.2, 0.2);
        if (second && r < 0.16) { d.react = 0; drop(); continue; } // he slips it
        k.on = true; k.at = sim.t; k.way = Math.sign(d.x - this.gap) || k.way;
        if (k.hit) { // he's been running: he moves him, or puts him on his back
          k.jolt = clamp(4.6 + (r - 0.5) * 3 + k.up * 0.5, 2, 7.5);
          if (!d.user && r > 0.84) { sim.pancake(b, d); drop(); continue; }
        }
        d.heldBy = b; b.blockTarget = d;
        d.heldUntil = sim.t + (second && r < 0.4 ? rand(0.35, 0.7) : clamp(1.95 + k.up * 0.4 + rand(-0.6, 0.8), 0.4, 3.6)) * (d.user && sim.userControl ? 0.6 : 1);
        continue;
      }
      if (!sim.held(d)) { drop(); continue; } // he got off it
      const tire = clamp(1.15 - (sim.t - k.at) * 0.45, 0.25, 1), rush = d.kind === 'dl' || d.job === 'rush';
      if (k.two) d.heldUntil = Math.max(d.heldUntil, sim.t + 0.35); // (nobody gets off a double team)
      const up = k.up * tire + (k.two ? 1.5 : 0) + k.jolt * 0.45 - (rush ? 0 : 0.2), out = Math.max(k.out, -0.3) * tire + (k.two ? 0.7 : 0) + k.jolt * 0.9;
      k.jolt *= Math.exp(-dt / 0.2);
      d.x += k.way * out * YD * dt;
      d.y -= up * YD * dt;
      d.mv = { x: k.way * out * YD, y: -up * YD };
      moveToward(b, { x: d.x - k.way * 3, y: d.y + 5 }, b.speed * 1.1 * dt); // between him and the hole
    }
    for (const d of sim.defense) { // nobody on him yet: he comes off the ball
      if (d.job !== 'rush' || sim.held(d) || sim.carrier || sim.steering(d)) continue;
      const blitz = d.kind !== 'dl' && sim.t > 0.15, wait = d.kind === 'dl' && d.y > fy(-0.6);
      if (blitz) sim.run(d, { x: lerp(d.x, this.gap, 0.35), y: fy(-3.5) }, d.speed * 0.9, dt);
      else if (!wait) sim.run(d, { x: d.x, y: fy(-0.8) }, 3.6 * YD, dt);
    }
  }

  /** The linebackers: a read step, then downhill to the hole (or, on a fake, back out of it, too late). */
  private fill(dt: number): void {
    const { sim } = this;
    for (const [d, at] of this.reads) {
      if (!this.reading(d) || sim.held(d) || sim.t < d.stunUntil || sim.steering(d)) continue;
      if (this.fake) { if (sim.t > 0.14 && d.kind === 'db') sim.run(d, { x: d.x, y: d.y + 3 * YD }, 2.4 * YD, dt); else if (sim.t > 0.14) sim.run(d, { x: lerp(d.x, this.gap, 0.3), y: fy(1.8) }, d.speed * 0.78, dt); }
      else if (sim.t < at) sim.run(d, { x: d.x + this.side * (this.h.scheme === 'counter' ? -1.4 : 0.4) * 2 * YD, y: d.y + 2 * YD }, (this.h.scheme === 'counter' ? 2.8 : 1.6) * YD, dt); // (a counter gets him leaning the wrong way)
      else sim.run(d, this.fit(d, this.gap), d.speed * 0.82, dt);
    }
  }

  /** Where he meets the run: just past the line, on his own side of the hole. */
  private fit(d: Actor, x: number): Vec {
    return { x: x + clamp(d.x - x, -2 * YD, 2 * YD) * 0.55, y: fy(1.9) };
  }

  /** With the back still behind the line, a linebacker or a safety in the box fills instead of chasing. */
  aim(d: Actor, c: Actor): Vec | null {
    if (this.through || d.job === 'rush' || d.kind === 'dl' || dist(d, c) < 3.6 * YD || c.y < fy(-0.4)) return null;
    return d.y > fy(-0.5) || Math.abs(d.x - c.x) > 12 * YD ? null : this.fit(d, lerp(this.want, c.x, 0.3));
  }

  /** The back looking for daylight: which way he runs (null: he's through, run as usual), and how hard. */
  daylight(c: Actor): { to: Vec; pace: number } | null {
    const { sim } = this, wide = this.h.scheme === 'toss' || this.h.scheme === 'stretch', yl = fy(0.8);
    if (this.through || this.h.scheme === 'draw' || c.y < fy(-0.4) || sim.runT > (wide ? 1.5 : 1.1)) { this.through = true; return null; } // (no dancing: when it's time, he goes)
    if (sim.t >= this.lookAt) {
      const seen = this.lookAt > 0;
      this.lookAt = sim.t + 0.1;
      let best = -Infinity;
      const was = this.want;
      for (let i = -8; i <= 8; i++) {
        const x = clamp(this.gap + i * 0.9 * YD, fx(-25), fx(25)), secs = Math.hypot(x - c.x, yl - c.y) / (c.speed * 0.85);
        let room = 5 * YD;
        for (const d of sim.defense) {
          if (sim.t < d.stunUntil || d.y > c.y + 4) continue;
          const held = sim.held(d) || this.blocks.some((k) => k.d === d && dist(k.b, d) < 3 * YD), near = { x: d.x + d.mv.x * secs * (held ? 0.8 : 0.4), y: d.y + d.mv.y * secs * (held ? 0.8 : 0.4) };
          if (near.y < fy(5)) continue; // deal with him later
          const deep = Math.max(0, yl - near.y); // he's further back: that hole is open for longer
          room = Math.min(room, Math.abs(near.x - x) + deep * 0.45 - (held ? 0.2 * YD : Math.min(secs, 0.5) * d.speed * 0.4));
        }
        for (const b of sim.offense) if (b !== c && b !== sim.qb && b.y < c.y && b.y > yl - 2 * YD) room = Math.min(room, Math.abs(b.x - x) + 1.6);
        const score = Math.min(room, 1.8 * YD) - Math.abs(x - this.gap) * (wide ? 0.12 : 0.18) - Math.abs(x - c.x) * 0.16 - (seen ? Math.min(3.5 + this.cuts * 1.5, Math.abs(x - was) * 0.5) : 0); // (he doesn't dance: another hole has to be a lot better)
        if (score > best) { best = score; this.want = x; this.open = room; }
      }
      if (seen && Math.abs(this.want - was) > 1.5 * YD) this.cuts++;
    }
    // to the front door of the hole first (behind everybody between here and there), then up through it
    const off = Math.abs(c.x - this.want), lo = Math.min(c.x, this.want) - YD, hi = Math.max(c.x, this.want) + YD;
    let door = yl - 3 * YD;
    if (off > 1.1 * YD) for (const d of sim.defense) if (sim.t >= d.stunUntil && d.x > lo && d.x < hi && d.y < c.y + 1 && d.y > yl - 2.5 * YD) door = Math.max(door, d.y + 1.5 * YD);
    return { to: { x: this.want, y: Math.min(door, c.y) - (off > 1.1 * YD ? 0 : YD) }, pace: this.open < 1.2 * YD ? 0.85 : 1 };
  }

  /** Squeezing past his own linemen costs him speed. */
  bump(c: Actor, dt: number): number {
    let slow = 1;
    for (const b of this.sim.offense) {
      if (b === c || b === this.sim.qb) continue;
      const d = dist(b, c);
      if (d < 3.4 && d > 1e-6) { c.x += ((c.x - b.x) / d) * Math.min((3.4 - d) * 0.5, 1.6 * YD * dt); slow = 0.88; } // (slides by, he isn't thrown aside)
    }
    return slow;
  }

  /** A blocked man reaches for him as he goes by: once each, and mostly it isn't enough. */
  reachesFor(c: Actor, d: Actor): boolean {
    if (this.tried.has(d) || dist(c, d) > ARM || d.heldBy?.kind === 'wr') return false;
    this.tried.add(d);
    const walled = d.heldBy && dist(d.heldBy, c) < dist(d, c); // his blocker is between them
    return Math.random() < (walled ? 0.17 : 0.34) * clamp(1 + this.sim.rd(d, 'tkl') * 0.015, 0.6, 1.5);
  }
}
