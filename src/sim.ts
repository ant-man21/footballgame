// The on-field simulation. No drawing or DOM here, so it can be stepped in tests.
import { RunGame } from './rungame';
import { CLOCK_SCALE, CX, FIELD_LEFT, FIELD_RIGHT, LOS_Y, MAX_THROW, QB_DEPTH, ROUTE_COLORS, TIME_SCALE, YD, fx, fy } from './config';
import { type Pack, kindIn, packFor, suits } from './defense/subs';
import { CALLS, type Call, DEF_BASE, type DefId, type DefKind, ZONES, type ZoneDef, type ZoneKey, pickCall } from './defense/calls';
import { FORMATIONS, OL_DEPTH, OL_SPOTS, type SkillType } from './playbook/formations';
import type { Play } from './playbook/plays';
import { ROUTES, type RouteDef, routeYards } from './playbook/routes';
import { type Player, type RatingKey, type Roster, delta, dress, playerFor } from './ratings';
import { type Vec, clamp, dist, lerp, moveToward, rand, unit } from './util';

export type Team = 'off' | 'def';
export type Kind = 'qb' | 'ol' | SkillType | DefKind;
export type Phase = 'presnap' | 'live' | 'air' | 'run' | 'done';
export type Result = 'catch' | 'int' | 'inc' | 'sack' | 'run'; // run: the back's (a handoff), or the QB kept it (a scramble, sneak or draw)
type Job = 'none' | 'route' | 'block' | 'lead' | 'drive' | 'back' | 'rush' | 'man' | 'zone'; // lead = blocking downfield; drive = run blocking; back = taking the handoff

/** Top speeds in yards per second. */
const SPEED: Record<Kind, number> = { qb: 0, ol: 6, wr: 8.0, te: 7.1, rb: 7.6, dl: 6.4, lb: 7.0, db: 7.7 };

// Catching
const CATCH_RADIUS = 7; // receivers attack the ball
const SIDELINE = 1; // px: a ball carrier this close to the sideline has a foot on it (out of bounds)
/** How far a defender can reach to play the ball: quick throws are on top of him before he reacts. */
const defenderReach = (throwLen: number) => clamp(3.5 + throwLen / 45, 4, 6.5);
const LAUNCH = 0.4; // sim seconds before it comes down he makes up his mind how to go for it (Try)
const HANDS = 1.15 * YD, DIVE_REACH = 3.3 * YD, LUNGE = 4 * YD, LAID_OUT = 1.5 * YD; // in his hands on his feet; off them; how much faster he gets there then; how far ahead of him his hands are
const TIP_REACH = 1.5 * YD; // a ball off somebody's hands: you have to be right there
const BALL_HAWK = 22; // a receiver this close to the landing spot always goes for it
const BALL_READ = 0.25; // sim seconds for receivers to pick the ball up in the air

// Throwing
/**
 * How far off a throw can land (px), as the half-axes of an oval around the aim
 * point: 'along' the throw line (long/short) and 'lat' (left/right). Short throws
 * are on the money; deep balls can drift a few yards, mostly long or short.
 * The ball always lands inside this oval; pressure makes it bigger.
 */
export function throwSpread(d: number, pressured: boolean, arm = 1, poise = 1): { along: number; lat: number } {
  const e = (d * 0.02 + Math.max(0, d - 70) * 0.07 * arm) * (pressured ? 1 + 0.6 * poise : 1);
  return { along: 1 + e * 1.6, lat: 1 + e * 0.9 };
}
const PRESSURE_DIST = 18; // a free rusher this close doubles the error

// Run after catch
const TACKLE_DIST = 5;
const BREAK_CHANCE: Partial<Record<Kind, number>> = { wr: 0.08, te: 0.12, rb: 0.13 }; // runs through an arm tackle without doing anything about it
const TRICK_AGAIN = 0.95; // sim seconds before he can make another move
/** How long each move lasts (sim seconds), how fast he still goes, and how often it works on a man right there. */
const MOVES = {
  juke: { secs: 0.3, pace: 0.6, side: 7, odds: 0.5 }, spin: { secs: 0.42, pace: 0.78, side: 3.5, odds: 0.4 },
  truck: { secs: 0.55, pace: 0.95, side: 0, odds: 0.45 }, stiff: { secs: 0.55, pace: 0.92, side: 0, odds: 0.4 }, hurdle: { secs: 0.5, pace: 1, side: 0, odds: 0.46 },
};
export type Move = keyof typeof MOVES;
/** What each kind of player likes to do with a man in front of him, or coming from the side. */
const LIKES: Record<'wr' | 'te' | 'rb' | 'qb', { front: [Move, number][]; side: [Move, number][] }> = {
  wr: { front: [['juke', 5], ['spin', 2], ['hurdle', 4]], side: [['stiff', 6], ['spin', 3], ['hurdle', 3]] },
  te: { front: [['truck', 8], ['hurdle', 3], ['juke', 1]], side: [['stiff', 7], ['truck', 3], ['hurdle', 1]] },
  rb: { front: [['juke', 3], ['truck', 5], ['spin', 2], ['hurdle', 3]], side: [['stiff', 5], ['spin', 3], ['truck', 2], ['hurdle', 2]] },
  qb: { front: [['juke', 6], ['spin', 2], ['hurdle', 1]], side: [['stiff', 3], ['spin', 3]] },
};
const STUN_TIME = 0.7; // a defender who misses a tackle is out of the play this long
const SCREEN_DIST = 6; // a receiver this close to a pursuer slows him down
const USER_SPEED = 1.15; // your linebacker gets a little extra jump

// Running: nobody is at full speed at once, and nobody turns on a dime
const CUT_YOU = 80 * YD, CUT_OWN = 36 * YD; // the same for the man with the ball: steered by you (he answers your thumb), on his own
const DRIVE = 34 * YD; // px a second, every second: how hard a man can push off to speed up or change direction
const MIRROR = 100 * YD, BREAK = 60 * YD; // a man defender on his toes in front of his receiver; a zone defender breaking on the ball, or anybody closing in on the runner
const CUT = 0.55, REGAIN = 2.2; // a receiver's cut: how much speed a full turn back costs him, and how much of it he gets back a second

// Line play
const ENGAGE_DIST = 7.5;
const SACK_DIST = 6;
const BURST: Record<string, number> = { in: 1.14, stretch: 1.08, toss: 1.02, draw: 1 }, BURST_SECS = 0.9; // a back who comes through the line clean (it's worth most between the tackles)
const ASSIST = 0.6; // how much of the way the back takes the hole he sees when you're steering him close to it
const SCREENS = new Set<string>(['screenRB', 'bubble', 'tunnel', 'swingOut', 'slip']); // the routes a screen goes to
const SHOVE = 9 * YD; // px a second: how fast two men in each other's way get pushed apart
const BODY = 5; // players closer than this get pushed apart

export interface Actor {
  id: string;
  team: Team;
  kind: Kind;
  x: number;
  y: number;
  speed: number; // px per sim-second
  job: Job;
  // receivers
  color: string;
  path: Vec[];
  leg: number;
  end: 'stop' | 'continue';
  dir: Vec | null;
  // coverage
  man: Actor | null;
  zone: ZoneDef | null;
  goal: Vec; // where the defender thinks he should be (lags reality)
  react: number; // delay before breaking on a thrown ball
  // blockers
  assigned: Actor | null;
  engaged: Actor | null;
  beatenBy: Actor[];
  setSpot: Vec;
  // rushers
  engagedBy: Actor | null;
  shedAt: number; // sim time when the rusher beats his block
  burstAt: number; // sim time he started running free (ramps up to full speed)
  push: number; // px/s a blocked rusher drives the blocker back
  pace: number; // receivers: how much of his speed he has right now (a cut costs some)
  mv: Vec; // how he's moving (run()): px per sim-second
  // run after catch
  vel: Vec;
  stunUntil: number;
  down: 'dive' | 'flat' | 'stumble'; // how he's out of it until then: laid out, on his back, or fooled and off balance
  tested: boolean; // the runner has made up his mind about him
  user: boolean; // the defender you control
  delay: number; // receivers: sim seconds before he releases into his route (screens sell a block first)
  blockTarget: Actor | null; // downfield blockers: the defender he's on
  leadReadyAt: number; // downfield blockers: when he starts looking for someone to block
  heldBy: Actor | null; // defenders: the blocker holding him
  heldUntil: number; // defenders: when he sheds that block
  keyDelay: number; // man on a running back: the read step before he reacts (is the back blocking or releasing?)
  pl: Player | undefined; // who this is (ratings)
  read: Vec; // man coverage: the defender's (lagging) read of his man's velocity
  leverage: number; // man coverage: +1 shades inside, -1 outside (decided each snap)
  tight: number; // man coverage: how well he plays it this snap (1 = his usual self; low = a step behind on every cut)
  drop: Vec; // zone coverage: where he sets up this snap, next to where the book says (yards)
  plays: 'book' | 'jump' | 'sink'; // zone coverage: sits on the short route in front of him, or gets under the deep one behind him
  sawLeg: number; // man coverage: which part of the route his man was on (a cut can put him on the ground)
  jam: number; // receivers: held up at the line until then (sim time)
  found: boolean; // receivers: he has looked for a window at the end of his route
  cushion: number; // man coverage: yards off at the snap (press ~1, off ~5); closes as the route develops
}

type Shell = 'one' | 'two' | 'zero';
export interface ResetOptions {
  userDefender?: DefId | null; // the defender you control (on defense)
  teams?: { off: Roster; def: Roster }; // the rosters on the field (player ratings)
  cpuTeam?: Team | null; // which side the CPU controls (difficulty applies to it)
  tuning?: { speed: number; react: number; catchBonus: number };
  callBias?: (c: Call) => number; // weight the defensive call (the defense adapting to you)
  recognition?: number; // 0..1: how well the defense has your play scouted
  call?: Call; // a defensive call you picked (otherwise one is chosen)
  ballX?: number; // where the ball is spotted across the field (yards from the middle; hashes are +-HASH_YD)
  mirror?: boolean; // run the play to the other side
  tendency?: Tendency; // what the defense has seen you do (it adjusts)
  pack?: Pack; // the defense's personnel, picked by hand
  sharp?: number; // a play you got right in practice: rating points for the whole offense
  level?: number; // or how many men lighter (-) or heavier (+) than usual it goes (defense/subs.ts)
}

/**
 * What you've been doing with the ball lately (your last throws). The defense
 * reacts: a steady diet of check-downs and the underneath defenders squat on
 * them and the safeties creep up (the deep ball opens up); feed one receiver
 * and they lean toward him.
 */
export interface Tendency { short: number; focus: string | null; focusShare: number; run?: number } // run: -1 (never) .. +1 (all the time): how much they expect a run

/** Hash marks: yards either side of the middle of the field. */
export const HASH_YD = 6.67;
/** How often the corner on the wide side stays down in the flat when the ball is on a hash (cloudy()). */
const CLOUD = 0.42;
/** A defensive call turned round: the men who play a side, and the zones. */
const OTHER_SIDE: Partial<Record<DefId, DefId>> = { CB_L: 'CB_R', CB_R: 'CB_L', DE_L: 'DE_R', DE_R: 'DE_L', DT_L: 'DT_R', DT_R: 'DT_L' };
const otherZone = (z: ZoneKey): ZoneKey => z.replace(/[LR](?=\d?$)/, (s) => (s === 'L' ? 'R' : 'L')) as ZoneKey;
const NO_TUNING = { speed: 1, react: 0, catchBonus: 0 };

export interface Ball {
  aim: Vec; // where the QB aimed
  from: Vec;
  to: Vec;
  peak: number;
  dur: number;
  t: number;
  carrier: Actor | null;
  dice?: number[]; // rolled at the throw, so the picture can see the ending coming: the catch, the hands, does it pop up, how he goes for it
  off?: Try | null; // how the receiver and the defender go for it (undefined: too early to say)
  def?: Try | null;
  tip?: Tip; // it's up in the air off somebody's hands
  bat?: { p: Actor; at: number }; // a rusher who gets a hand on it at the line
}

/** How a man goes for the ball: in stride, off his feet, with one hand, up in a crowd, or with his toes on the sideline. */
export type How = 'stride' | 'dive' | 'onehand' | 'high' | 'toe';
/** Somebody going for the ball. gap: how far short of it his legs leave him (px); dir: which way it is. */
export interface Try { p: Actor; how: How; gap: number; dir: Vec }
/** A live ball off somebody's hands: tipped by a defender, bobbled by a receiver, or batted at the line. */
export interface Tip { by: Actor; kind: 'tip' | 'bobble' | 'bat' }
const rollDice = () => [Math.random(), Math.random(), Math.random(), Math.random()];

/** Who gets the ball where it comes down: the nearest receiver and defender who can reach it, and how that ends. */
export interface Contest { result: Result; off: Actor | null; def: Actor | null; offD: number; defD: number; pop?: Tip } // pop: it bounces up off his hands, anybody's ball
/** Why a pass wasn't caught. yds: how far it was from the man it was thrown to. */
export interface Miss { kind: 'broken' | 'dropped' | 'covered' | 'over' | 'short' | 'ahead' | 'behind' | 'wide' | 'nobody' | 'out' | 'batted'; yds: number; text: string }

function gauss(): number {
  return Math.sqrt(-2 * Math.log(1 - Math.random() * 0.999)) * Math.cos(Math.random() * Math.PI * 2);
}

/** Ball flight for a throw. zip (<= 1, from the QB's arm) makes it faster and flatter; 1 = the base speed. */
export function flightFor(from: Vec, to: Vec, zip = 1): { dur: number; peak: number } {
  const d = dist(from, to);
  // deep balls hang in the air, giving defenders time to close
  return { dur: (0.35 + d / 150) * CLOCK_SCALE * zip, peak: clamp(d * 0.28, 5, 56) * (0.4 + 0.6 * zip) };
}

function makeActor(id: string, team: Team, kind: Kind, x: number, y: number): Actor {
  return {
    id, team, kind, x, y, speed: SPEED[kind] * YD, job: 'none',
    color: '', path: [], leg: 0, end: 'stop', dir: null,
    man: null, zone: null, goal: { x, y }, react: 0,
    assigned: null, engaged: null, beatenBy: [], setSpot: { x, y: y + 1.5 * YD },
    engagedBy: null, shedAt: Infinity, burstAt: 0, push: 0,
    pace: 1, mv: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, stunUntil: 0, down: 'dive', tested: false, read: { x: 0, y: 0 }, user: false, leverage: 1, cushion: 1,
    tight: 1, drop: { x: 0, y: 0 }, plays: 'book', sawLeg: 0, jam: 0, found: false,
    delay: 0, blockTarget: null, leadReadyAt: 0, heldBy: null, heldUntil: 0, keyDelay: 0, pl: undefined,
  };
}

export class Sim {
  actors: Actor[] = [];
  phase: Phase = 'presnap';
  t = 0; // sim seconds since the snap
  airT = 0; // sim seconds since the throw
  intended: Actor | null = null; // receiver going for the thrown ball
  /** Highlights only: how this play has to end (it was simulated before it's shown). yards: nobody brings him down much before that. */
  script: { end?: Result; yards?: number } | null = null;
  target: Actor | null = null; // who the QB threw to (the receiver whose route the ball was aimed along)
  squat = 0; // 0..1: how much the defense is sitting on short throws (Tendency)
  focusId: string | null = null; // the receiver the defense leans toward (Tendency)
  keyed: Actor | null = null; // the receiver they take away this snap: whoever plays near him leans his way
  private sneakStop: number | null = null; // QB sneak: where the pile stops him (pixel y)
  ball: Ball | null = null;
  result: Result | null = null;
  carrier: Actor | null = null; // receiver running after the catch
  runT = 0; // sim seconds since the catch
  trick: { kind: Move; side: number; at: number; until: number } | null = null; // the move the runner is making
  private trickAgain = 0;
  beat: { kind: Move | 'pancake' | 'broke'; who: Actor; t: number } | null = null; // the last man he (or a block) got rid of
  moves: Move[] = []; // every move made on this run
  broken = 0; // tackles he has gotten out of on this run
  pancakes = 0;
  wrap: { by: Actor; from: number; until: number } | null = null; // somebody has him: he drags him along until he goes down
  hit: 'wrap' | 'trip' | 'big' | null = null; // how he went down
  tackler: Actor | null = null; // and who got him
  private runStart = 0.4; // fraction of top speed the runner starts the run at
  spotY = 0; // where the play ended (pixel y), for measuring the gain
  touchdown = false;
  outOfBounds = false;
  call: Call = CALLS[0];
  play!: Play;
  pack: Pack = 'nickel'; // the defense's personnel this snap
  forcePack: Pack | null = null; // tests
  forceCall: string | null = null; // tests can pin a defensive call
  speedFactor = 1; // game speed setting: scales the whole simulation together
  catchBias = 0; // difficulty: nudges contested catches toward (or away from) the receiver
  shell: Shell = 'one'; // what the safeties showed before the snap
  landed: Contest | null = null; // how the ball's landing was decided
  miss: Miss | null = null; // an incompletion: why
  how: How | null = null; // how it was caught (or picked off)
  mossed = false; // caught over a defender who was right there with him
  goalY = -1e9; // pixel y of the goal line we're attacking
  get endLineY() { return this.goalY - 10 * YD; }
  screenTarget: Actor | null = null; // the receiver a screen is for (blockers set up in front of him)
  ballX = 0; // where the ball is spotted across the field (yards from the middle)
  mirror = false; // the play is run to the other side
  private released = false; // screen linemen have released
  hand: RunGame | null = null; // a handoff, or the fake of one (from the snap on)
  handed = false; // the back has it
  clean: number | null = null; // when the back came through the line with nobody on him (-1: somebody was)
  private laneAt = 0; // when he looks for the best way next, and the one he's on
  private laneWas: Vec = { x: 0, y: -1 };
  private lean = 0; // how much the defense expects a run (Tendency)
  private known = 0; // how well they know this play
  private qbSpot: Vec | null = null; // rollouts: where the QB is sprinting to
  /** A player's rating relative to his position's norm (0 = average starter). */
  rd(a: Actor | null | undefined, k: RatingKey): number { return a?.pl ? delta(a.pl, k) - this.tier[a.team] + (a.team === 'off' ? this.sharp : 0) : 0; }
  private sharp = 0; // a play the offense has down from practice: everybody is this much better on it
  /** The level of play of each roster (see Roster.tier): ratings are judged against that tier's norms. */
  tier: Record<Team, number> = { off: 0, def: 0 };
  /** QB accuracy: scales the landing oval. */
  get accFactor(): number { return clamp(1 - this.rd(this.qb, 'acc') * 0.012, 0.55, 1.45); }
  /**
   * Throw power: a strong arm gets the ball there sooner (see it, hit it), up to
   * 20% faster. Never slower than the base speed: an average or weaker arm
   * throws exactly as before.
   */
  get zip(): number { return clamp(1 - this.rd(this.qb, 'arm') * 0.012, 0.8, 1); }
  /** QB arm: deep balls stay tighter (the deep part of the oval). */
  get armFactor(): number { return clamp(1 - this.rd(this.qb, 'arm') * 0.015, 0.6, 1.4); }
  /** QB reads (decisions): poise under pressure (how much a rush widens the oval). */
  get poise(): number { return clamp(1 - this.rd(this.qb, 'dec') * 0.03, 0.4, 1.6); }
  /** QB arm: the longest throw he can make. */
  get maxThrow(): number { return MAX_THROW * clamp(1 + this.rd(this.qb, 'arm') * 0.004, 0.85, 1.15); }
  /** Throwing on the run spreads the ball out a bit more. */
  get movingFactor(): number { return this.qbSpot && this.phase === 'live' && dist(this.qb, this.qbSpot) > 2 ? 1.25 : 1; }

  get qb(): Actor { return this.actors[0]; }
  get offense() { return this.actors.filter((a) => a.team === 'off'); }
  get defense() { return this.actors.filter((a) => a.team === 'def'); }
  get receivers() { return this.actors.filter((a) => a.job === 'route'); }
  /** Who the defense lines up on: on a handoff nobody goes out for a pass, but they can't know that. */
  get eligible() { return this.play.run === 'hand' ? this.offense.filter((a) => a.kind === 'wr' || a.kind === 'te' || a.kind === 'rb') : this.receivers; }
  get rushers() { return this.actors.filter((a) => a.job === 'rush'); }
  /** The defender you control, if you're on defense. */
  get user(): Actor | undefined { return this.actors.find((a) => a.user); }
  /** Rushers, plus your linebacker once he crosses the line (then the line blocks him too). */
  get passRushers(): Actor[] {
    const u = this.user;
    const r = this.rushers;
    return u && u.job !== 'rush' && u.y > LOS_Y - 2.5 * YD ? [...r, u] : r; // the line sees him coming
  }
  /** Joystick input for your defender: direction times strength (0..1). */
  userMove: Vec = { x: 0, y: 0 };
  /** Are you steering him right now? If not, he plays his assignment on his own. */
  userControl = false;
  steering(a: Actor): boolean { return a.user && this.userControl; }
  get blockers() { return this.actors.filter((a) => a.job === 'block'); }

  // ---------- setup ----------

  /** Sets up the next play. goalY is where the goal line is (pixel y). */
  reset(play: Play, goalY = this.goalY, opts: ResetOptions = {}): void {
    const { userDefender = null, teams, cpuTeam = null, tuning = NO_TUNING, callBias, recognition = 0 } = opts;
    this.play = play;
    this.sharp = opts.sharp ?? 0;
    this.ballX = clamp(opts.ballX ?? 0, -HASH_YD, HASH_YD);
    this.mirror = !!opts.mirror;
    const bx = this.ballX, m = this.mirror ? -1 : 1;
    this.screenTarget = null;
    this.released = false;
    // rollouts sprint out; screens drift back to let the rush come and buy room
    const rollSide = (play.rollout === 'right' ? 1 : -1) * m;
    this.qbSpot = play.rollout ? { x: fx(clamp(bx + rollSide * 8, -20, 20)), y: fy(-6.5) }
      : play.screen ? { x: fx(bx), y: fy(-8.5) } : null;
    this.catchBias = cpuTeam === 'def' ? tuning.catchBonus : cpuTeam === 'off' ? -tuning.catchBonus : 0;
    this.goalY = goalY;
    this.carrier = null;
    this.runT = 0;
    this.touchdown = false;
    this.outOfBounds = false;
    const wideouts = FORMATIONS[play.formation].skill.filter((sp) => sp.type === 'wr').length;
    this.pack = this.forcePack ?? opts.pack ?? packFor(wideouts, opts.level); // who they send out: a nickel back against 3+ wide receivers, lighter or heavier as the game goes
    this.call = CALLS.find((c) => c.id === this.forceCall) ?? opts.call ?? pickCall((c) => (callBias?.(c) ?? 1) * suits(this.pack, c));
    this.phase = 'presnap';
    this.t = 0;
    this.airT = 0;
    this.intended = null;
    this.script = null;
    this.target = null;
    this.sneakStop = null;
    this.moves = [];
    this.trick = this.beat = this.wrap = this.hit = this.tackler = null;
    this.trickAgain = this.broken = this.pancakes = this.slowed = 0;
    this.ball = null;
    this.result = null;
    const td = opts.tendency;
    this.hand = null;
    this.handed = false;
    this.landed = this.miss = this.how = null; // (nothing left over from the last play)
    this.mossed = false;
    this.clean = null;
    this.laneAt = 0;
    this.lean = clamp((td?.run ?? 0) + (this.pack === 'heavy' ? 0.35 : this.pack === 'dime' ? -0.35 : 0), -1, 1); // (four linebackers are out there for the run)
    this.known = recognition;
    this.squat = td ? clamp((td.short - 0.45) / 0.4, 0, 1) : 0; // more than ~half your throws short: they start sitting on them
    this.focusId = td && td.focusShare >= 0.5 ? td.focus : null;

    const a: Actor[] = [makeActor('QB', 'off', 'qb', fx(bx), fy(play.run === 'sneak' ? -1.6 : -QB_DEPTH))]; // a sneak is from under center
    if (play.rollout) a[0].speed = 6.2 * YD; // sprints out
    else if (play.screen) a[0].speed = 4.5 * YD; // drifts back
    OL_SPOTS.forEach((x, i) => {
      const ol = makeActor(`OL${i}`, 'off', 'ol', fx(x + bx), fy(OL_DEPTH));
      ol.job = 'block';
      a.push(ol);
    });

    let colorIdx = 0;
    for (const spot of FORMATIONS[play.formation].skill) {
      // Inside players move with the ball; wide receivers stay near the numbers
      // (so on a hash the short side isn't jammed against the sideline).
      const sx = spot.x * m;
      const shortSide = Math.sign(sx) === Math.sign(bx); // the side the ball is shifted toward
      const k = Math.abs(sx) <= 9 ? 1 : Math.abs(sx) < 15 ? 0.7 : shortSide ? 0 : 0.3;
      const split = spot.type === 'wr' && Math.abs(sx) > 9 && !play.screen ? rand(-1.3, 1.1) * (Math.sign(sx) || 1) : 0; // never quite the same split twice
      const ax = clamp(sx + bx * k + split, -24.5, 24.5);
      const p = makeActor(spot.id, 'off', spot.type, fx(ax), fy(spot.d));
      const pr = play.routes.find((r) => r.who === spot.id);
      if (play.run === 'hand' && spot.type === 'rb') {
        p.job = 'back';
      } else if (!pr || pr.route === 'block') {
        p.job = 'block';
      } else if (pr.route === 'stalk') {
        p.job = 'lead'; // blocks the defender over him
        p.leadReadyAt = 0.2;
      } else {
        const route: RouteDef = ROUTES[pr.route];
        p.job = 'route';
        p.end = route.end;
        p.delay = route.delay ?? 0;
        if (SCREENS.has(pr.route)) this.screenTarget = p;
        p.color = ROUTE_COLORS[colorIdx++ % ROUTE_COLORS.length];
        const depth = rand(0.93, 1.07); // a little variety in how deep he runs it
        // routes break toward his own side of the formation, even if the hash put him across the middle
        const side = Math.sign(sx) || 1, crossed = (Math.sign(ax) || side) !== side;
        p.path = routeYards(ax, spot.d, route, !!pr.flip !== crossed).map((q) => ({
          x: clamp(fx(q.x), FIELD_LEFT + 2, FIELD_RIGHT - 2),
          y: Math.max(fy(spot.d + (q.d - spot.d) * depth), this.endLineY + 2),
        }));
      }
      a.push(p);
    }

    for (const id of Object.keys(DEF_BASE) as DefId[]) {
      const b = DEF_BASE[id];
      const kind = kindIn(id, this.pack);
      a.push(makeActor(id, 'def', kind, fx(b.x + bx * (b.kind === 'db' ? 0.3 : 1)), fy(b.d))); // the box shifts with the ball
    }
    if (teams) { dress(teams.off); dress(teams.def); }
    this.actors = a;
    this.tier = { off: teams?.off.tier ?? 0, def: teams?.def.tier ?? 0 };
    // who's who: ratings from the rosters (speed applies right away; the rest where they matter)
    const teOnField = FORMATIONS[play.formation].skill.some((sp) => sp.id === 'Y' && sp.type === 'te');
    for (const p of a) {
      if (teams) p.pl = playerFor(p.team === 'off' ? teams.off : teams.def, p.team, p.id, { te: teOnField, pack: this.pack });
      p.speed *= 1 + this.rd(p, 'spd') * 0.004;
      if (cpuTeam === p.team && (p.team === 'def' ? p.kind !== 'dl' : p.job === 'route')) p.speed *= tuning.speed;
    }
    this.applyCall();
    this.mixItUp();
    for (const d of this.defense) {
      if (cpuTeam === 'def') d.react += tuning.react;
      d.react *= 1 - 0.35 * recognition; // they've seen this play before: quicker to jump it
      // sitting on the short stuff: underneath defenders break faster, the deep ones are slower to help
      if (d.zone?.deep) d.react += this.squat * 0.18;
      else if (d.job === 'zone' || d.kind === 'lb') d.react *= 1 - 0.5 * this.squat;
      if (this.focusId && d.job === 'man' && d.man?.id === this.focusId) d.react *= 0.75; // his man is waiting for it
    }
    this.userMove = { x: 0, y: 0 };
    this.userControl = false;
    if (userDefender) {
      const u = this.def(userDefender);
      u.user = true;
      u.push = 2.6; // drives a blocker back if he's caught in one
    }
  }

  private def(id: DefId): Actor { return this.actors.find((x) => x.id === id)!; }

  private applyCall(): void {
    const call = this.call, eligible = this.eligible, ballPx = fx(this.ballX); // sides and strength are measured from the ball
    const sideRecs = (side: number) => eligible.filter((r) => (r.x - ballPx) * side > 0).sort((p, q) => Math.abs(q.x - ballPx) - Math.abs(p.x - ballPx));
    const strength = Math.sign(sideRecs(1).length - sideRecs(-1).length); // +1 = more receivers to the right
    // The calls are drawn up with the offense's strong side on the right: if it's on the left they're turned round, so
    // the nickel back and the strong safety are where the receivers are.
    const turn = strength < 0, flip = turn ? -1 : 1, man = (id: DefId): DefId => (turn ? OTHER_SIDE[id] ?? id : id);
    if (turn) for (const id of ['WILL', 'SAM', 'FS', 'SS'] as const) this.def(id).x = fx(-DEF_BASE[id].x + this.ballX * (DEF_BASE[id].kind === 'db' ? 0.3 : 1));
    for (const id of call.rush) this.def(man(id)).job = 'rush';
    for (const [id, z] of Object.entries(call.zones)) {
      const d = this.def(man(id as DefId));
      d.job = 'zone';
      d.zone = ZONES[turn ? otherZone(z) : z];
    }
    this.cloudy();

    // Man-to-man: corners take the widest receiver on their side, then the
    // rest are matched by position (DBs on wideouts, linebackers on backs/TEs).
    const pool = call.man.map((id) => this.def(man(id)));
    const recs = [...eligible].sort((p, q) => Math.abs(q.x - fx(this.ballX)) - Math.abs(p.x - fx(this.ballX)));
    const take = (d: Actor, r: Actor) => {
      d.job = 'man';
      d.man = r;
      pool.splice(pool.indexOf(d), 1);
      recs.splice(recs.indexOf(r), 1);
    };
    const cbL = pool.find((d) => d.id === 'CB_L');
    const cbR = pool.find((d) => d.id === 'CB_R');
    const mid = fx(this.ballX); // sides are measured from the ball, not the middle of the field
    const left = recs.filter((r) => r.x < mid).sort((p, q) => p.x - q.x)[0];
    const right = recs.filter((r) => r.x > mid).sort((p, q) => q.x - p.x)[0];
    if (cbL && left) take(cbL, left);
    if (cbR && right) take(cbR, right);
    const order: Kind[] = ['wr', 'te', 'rb'];
    recs.sort((p, q) => order.indexOf(p.kind) - order.indexOf(q.kind));
    for (const r of [...recs]) {
      if (!pool.length) break;
      const cost = (d: Actor) => {
        const mismatch = r.kind === 'wr' ? (d.kind === 'db' ? 0 : 20) : d.kind === 'lb' ? 0 : 8;
        return mismatch + Math.abs(fx(DEF_BASE[d.id as DefId].x * flip + this.ballX) - r.x) / YD;
      };
      take(pool.reduce((best, d) => (cost(d) < cost(best) ? d : best)), r);
    }
    // Spare man defenders (their man stayed in to block): linebackers add on to the
    // rush ("green dog"); spare DBs spread out to the open areas instead of stacking up.
    const spare: ZoneKey[] = ['robber', 'hookL', 'hookR'];
    let si = 0;
    for (const d of pool) {
      if (d.kind === 'lb' || d.kind === 'dl') d.job = 'rush';
      else { d.job = 'zone'; d.zone = ZONES[spare[si++ % spare.length]]; }
    }

    // Pre-snap alignment. The defense lines up to the formation, and the
    // safeties show a shell (one-high, two-high, or zero) that is usually,
    // but not always, what they really play: they rotate after the snap.
    const shown: Shell = call.shell === 'zero'
      ? (Math.random() < 0.5 ? 'zero' : 'one')
      : Math.random() < 0.35 ? (call.shell === 'one' ? 'two' : 'one') : call.shell;
    this.shell = shown;
    for (const d of this.defense) {
      if (d.job === 'man' && d.man) {
        const r = d.man;
        if (r.kind === 'rb') {
          // On a back, a linebacker has to read him first (blocking or releasing?): a beat late.
          d.keyDelay = rand(0.55, 0.85);
          d.x = lerp(d.x, r.x + Math.sign((r.path[0]?.x ?? r.x) - r.x) * 2 * YD, 0.75); // over the back, not across the field from him
        } else {
          // Technique varies snap to snap, and you can read it before the snap:
          // inside leverage takes away slants, outside takes away outs; press
          // fights the release, off coverage gives up the short stuff.
          d.leverage = Math.random() < 0.55 ? 1 : -1;
          const press = d.kind === 'db' && Math.random() < (call.press ?? (call.id === 'c0' ? 0.75 : 0.45));
          d.cushion = d.kind === 'lb' ? 2.5 : press ? 1 : rand(4, 6);
          const side = (r.x < ballPx ? 1 : -1) * d.leverage;
          d.x = r.x + side * 0.8 * YD;
          d.y = fy(d.cushion);
        }
      } else if (d.job === 'zone' && d.zone) {
        const z = d.zone;
        const zside = Math.sign(z.x) || (d.x < CX ? -1 : 1);
        if (d.id === 'CB_L' || d.id === 'CB_R') {
          const side = d.id === 'CB_L' ? -1 : 1;
          const wide = sideRecs(side)[0];
          if (wide) d.x = wide.x - side * 0.5 * YD;
          d.y = fy(z.deep ? rand(5, 8) : rand(3, 6)); // sometimes a press look, then bail
        } else if (!z.deep && z.wide && d.kind !== 'dl') {
          // flat / curl-flat defenders: apex over the slot (#2), or walk out if there isn't one
          const two = sideRecs(zside)[1];
          d.x = two ? lerp(two.x, fx(zside * 4.6 + this.ballX), 0.4) : fx(z.x * 0.7 + this.ballX * 0.6);
          d.y = fy(two ? 5 : 6);
        } else if (!z.deep && d.kind === 'lb') {
          d.x = fx(DEF_BASE[d.id as DefId].x * flip + strength * 1.5 + this.ballX); // slide toward the strength
        }
      }
      if (d.id === 'SS' && d.kind === 'lb' && !d.zone?.deep) { // the fourth linebacker: on the edge of the box, over the tight end
        if (d.man?.kind !== 'wr') { const te = eligible.find((r) => r.kind === 'te'); d.x = fx((te ? Math.sign(te.x - ballPx) : strength || 1) * 7.6 + this.ballX); d.y = fy(4.2); }
      } else if (d.id === 'FS' || d.id === 'SS') this.alignSafety(d, shown, strength);
      if (this.pack === 'heavy' && d.id === 'FS' && shown === 'one') d.y = fy(rand(9.5, 11.5)); // he's a run defender too (and there's room behind him)
      if (this.pack === 'heavy' && d.kind === 'lb' && !d.man && d.id !== 'SS') d.y = fy(4.4); // they crowd the line
      d.y = Math.max(d.y, this.endLineY + 2);
      d.goal = { x: d.x, y: d.y };
      // zone defenders watch the QB and break quickest; man defenders see the ball late
      d.react = (d.job === 'man' ? (d.kind === 'db' ? rand(0.45, 0.6) : rand(0.55, 0.7))
        : d.kind === 'db' ? rand(0.12, 0.25) : rand(0.3, 0.45)) * clamp(1 - this.rd(d, 'cov') * 0.006, 0.8, 1.2) * (this.pack === 'dime' ? 0.86 : 1); // (six backs who only have the pass on their mind)
    }
  }

  /**
   * No two snaps are the same: how well each defender plays it, who they take away, who jumps the short route and who
   * sinks under the deep one. The same call against the same play leaves a different man open; watch the defender.
   */
  private mixItUp(): void {
    const recs = this.receivers.filter((r) => r !== this.screenTarget), w = (r: Actor) => (r.kind === 'rb' ? 0.35 : r.kind === 'te' ? 0.8 : 1) * (r.id === this.focusId ? 2.5 : 1);
    this.keyed = null;
    if (recs.length > 1 && Math.random() < 0.72) {
      let r = Math.random() * recs.reduce((s, p) => s + w(p), 0);
      for (const p of recs) { r -= w(p); if (r <= 0) { this.keyed = p; break; } }
    }
    for (const d of this.defense) {
      d.tight = clamp(Math.exp(gauss() * 0.42) * (d.man && d.man === this.keyed ? 1.3 : 1), 0.4, 2.2);
      const z = d.zone, s = Math.random();
      if (d.man?.kind === 'rb' && s < 0.5) { d.plays = 'jump'; d.keyDelay = rand(0.1, 0.35); } // sits on the back this time
      if (!z || z.spy) continue;
      d.plays = z.deep ? 'book' : s < 0.4 ? 'jump' : s < 0.62 ? 'sink' : 'book';
      d.drop = { x: clamp(gauss(), -2, 2) * (z.deep ? 1.6 : 1.3), y: clamp(gauss(), -2, 2) * (z.deep ? 1.6 : 0.8) + (d.plays === 'jump' ? -2 : d.plays === 'sink' ? 2.4 : 0) };
    }
  }

  /** Defenders in the box: near the ball, and not out there over a receiver. */
  get box(): number {
    const mid = fx(this.ballX);
    return this.defense.filter((d) => d.y > fy(8.5) && Math.abs(d.x - mid) < (d.kind === 'db' ? 6.5 : 10) * YD && d.man?.kind !== 'wr').length;
  }

  /** At the snap a press corner gets his hands on his man, or gets beaten off the line. */
  private pressed(): void {
    for (const d of this.defense) {
      const m = d.man;
      if (d.job !== 'man' || !m || d.cushion > 1 || d.kind !== 'db' || m.kind === 'rb' || m === this.screenTarget) continue;
      const r = Math.random() + (this.rd(m, 'rte') - this.rd(d, 'cov')) * 0.008;
      if (r < 0.34) m.jam = rand(0.3, 0.6);
      else if (r > 0.86) { d.keyDelay = rand(0.25, 0.45); d.tight *= 0.8; } // caught flat-footed
    }
  }

  /**
   * On a hash there's a lot of grass to the wide side, and the man in the flat over there would be open every time.
   * So now and then the corner stays down in it and somebody else takes the deep part behind him: the short throw is
   * gone, but there's room over the corner's head.
   */
  private cloudy(): void {
    const side = -Math.sign(this.ballX);
    if (!side || Math.random() > CLOUD * Math.min(1, Math.abs(this.ballX) / 5)) return;
    const S = side < 0 ? 'L' : 'R', cb = this.def(`CB_${S}`), at = (z: ZoneKey) => this.defense.find((d) => d.zone === ZONES[z]), under = at(`curlFlat${S}`);
    if (cb.zone === ZONES[`deep3${S}`] && under?.kind === 'db') under.zone = cb.zone;
    else if (cb.zone === ZONES[`deep4${S}1`]) {
      at(`deep4${S}2`)!.zone = ZONES[`deepHalf${S}`];
      if (under) under.zone = ZONES[`hook${S}`];
    } else return;
    cb.zone = ZONES[`flat${S}`];
  }

  /** Where a safety stands before the snap for the shell being shown. */
  private alignSafety(d: Actor, shell: Shell, strength: number): void {
    const fsSide = (d.id === 'FS') === (strength >= 0) ? -1 : 1;
    const bx = this.ballX * 0.4;
    if (shell === 'two') { d.x = fx(fsSide * rand(8, 11) + bx); d.y = fy(rand(11, 13)); return; }
    if (shell === 'one' && d.id === 'FS') { d.x = fx(rand(-2, 2) + bx); d.y = fy(rand(12, 14)); return; }
    // down safety (SS in one-high, both in zero): over the slot to the strength, or in the box
    const side = shell === 'zero' ? fsSide : (strength || 1);
    const bp = fx(this.ballX);
    const slot = this.eligible.filter((r) => (r.x - bp) * side > 0).sort((p, q) => Math.abs(p.x - bp) - Math.abs(q.x - bp))[0];
    d.x = slot ? lerp(slot.x, fx(side * 4.6 + this.ballX), 0.3) : fx(side * 6 + this.ballX);
    d.y = fy(rand(6, 8));
  }

  // ---------- snap & throw ----------

  snap(): void {
    if (this.phase !== 'presnap') return;
    this.phase = 'live';
    this.t = 0;

    // Protection: each blocker takes the nearest rusher; the RB (if he stays
    // in) picks up whoever is left. Anyone left over comes free.
    const rushers = this.rushers;
    const ol = this.blockers.filter((b) => b.kind === 'ol');
    const backs = this.blockers.filter((b) => b.kind !== 'ol');
    // Linemen are picked up first, so the man who comes free is a blitzer
    // from depth (more time to get the ball out), not a lineman on the ball.
    const pairs: [Actor, Actor, number][] = [];
    for (const b of ol) {
      for (const r of rushers) pairs.push([b, r, Math.abs(b.x - r.x) + 0.3 * Math.abs(b.y - r.y) + (r.kind === 'lb' ? 40 : 0)]);
    }
    pairs.sort((p, q) => p[2] - q[2]);
    const taken = new Set<Actor>();
    for (const [b, r] of pairs) {
      if (b.assigned || taken.has(r)) continue;
      b.assigned = r;
      taken.add(r);
    }
    for (const b of backs) {
      const left = rushers.filter((r) => !taken.has(r)).sort((p, q) => dist(b, p) - dist(b, q))[0];
      if (left) { b.assigned = left; taken.add(left); }
    }
    for (const r of rushers) {
      r.push = r.kind === 'lb' ? 2.6 : 3.6; // px/s a blocked rusher drives back
      r.burstAt = r.kind === 'lb' ? 0.3 : 0.1; // blitzers read before they go
    }
    this.pressed();
    if (this.play.run === 'sneak') this.startSneak();
    const back = this.play.hand && this.actors.find((a) => a.kind === 'rb');
    if (back) this.hand = new RunGame(this, back, this.play.hand!, this.mirror, !this.play.run, this.lean, this.known);
  }

  /**
   * QB sneak: he takes the snap and pushes straight ahead behind the center.
   * Where the pile stops him is decided by the line against the line: a yard
   * or two most of the time, now and then stuffed or squirting free for more.
   */
  private startSneak(): void {
    const ol = this.offense.filter((a) => a.kind === 'ol'), dl = this.defense.filter((a) => a.kind === 'dl' || a.kind === 'lb');
    const avg = (xs: Actor[], k: RatingKey) => xs.reduce((t, a) => t + this.rd(a, k), 0) / Math.max(1, xs.length);
    const edge = avg(ol, 'blk') - avg(dl, 'tkl') * 0.5 - avg(dl, 'rsh') * 0.5; // rating points
    const box = this.defense.filter((d) => d.y > fy(4.5)).length; // defenders crowding the line of scrimmage
    const r = Math.random() + edge * 0.01 - (box - 7) * 0.03;
    const gain = r < 0.1 ? rand(-1, 0) : r < 0.25 ? rand(0, 0.9) : r < 0.88 ? rand(1, 2.6) : r < 0.97 ? rand(2.6, 5) : rand(5, 9);
    this.sneakStop = fy(gain);
    this.keep(0.35);
  }

  /** The QB keeps it (a scramble, a sneak or a draw): he's the runner; the line holds its blocks a moment longer. */
  keep(speed = 7.3): void {
    if (this.phase !== 'live') return;
    const qb = this.qb;
    qb.speed = speed * YD * clamp(1 + this.rd(qb, 'spd') * 0.006, 0.8, 1.25);
    if (!this.ball) this.ball = { aim: { x: qb.x, y: qb.y }, from: { x: qb.x, y: qb.y }, to: { x: qb.x, y: qb.y }, peak: 0, dur: 1, t: 1, carrier: qb };
    this.ball.carrier = qb;
    this.carrier = qb;
    this.result = 'run';
    this.runT = 0;
    this.runStart = 0.7;
    qb.vel = { x: 0, y: -1 };
    qb.dir = { x: 0, y: -1 };
    // linemen in a block keep their man tied up for a moment (then everyone chases)
    for (const b of this.blockers) {
      const r = b.engaged;
      if (r && r.engagedBy === b) {
        r.heldBy = b;
        r.heldUntil = this.t + rand(1.1, 1.8) * (this.play.run === 'draw' ? 1.1 : 1) * clamp(1 + this.rd(b, 'blk') * 0.012, 0.7, 1.3);
        b.blockTarget = r;
        b.job = 'lead';
        b.leadReadyAt = this.t;
      }
    }
    for (const a of this.actors) { a.engaged = null; a.engagedBy = null; }
    // who sees it: a free rusher right away; coverage players have their backs turned (on a draw they've bit on the pass)
    const draw = this.play.run === 'draw';
    for (const d of this.defense) {
      d.react = d.job === 'rush' ? (d.heldBy ? rand(0.3, 0.5) : rand(0.2, 0.35)) // (a blocked rusher has to get off the block and turn)
        : (draw ? rand(0.42, 0.7) : rand(0.35, 0.6)) + (d.zone?.deep ? 0.2 : 0);
    }
    this.phase = 'run';
  }

  /** He has the snap, and any fake is done: the ball can go out. */
  get canThrow(): boolean { return this.phase === 'live' && this.t >= 0.3 && !this.hand?.faking && this.play.run !== 'hand'; }

  /** The back has the ball: a handoff, or a pitch. */
  take(back: Actor): void {
    const at = { x: back.x, y: back.y };
    this.ball = { aim: at, from: { ...at }, to: { ...at }, peak: 0, dur: 1, t: 1, carrier: back };
    this.carrier = back;
    this.result = 'run';
    this.handed = true;
    this.runT = 0;
    this.runStart = 0.82; // (he's moving already)
    back.vel = { ...back.mv };
    this.phase = 'run';
  }

  /** Is a free rusher bearing down on the QB? Throws get less accurate. */
  get pressured(): boolean {
    return this.passRushers.some((r) => !r.engagedBy && dist(r, this.qb) < PRESSURE_DIST);
  }

  throwTo(aim: Vec, accurate = false): void {
    if (this.phase !== 'live' || this.play.run) return; // (a QB run: no throwing)
    const from = { x: this.qb.x, y: this.qb.y - 3 };
    // Longer throws (and throws under pressure) drift, mostly long or short,
    // but always inside the oval the player sees while aiming.
    let to = { ...aim };
    if (!accurate) {
      const sp = throwSpread(dist(from, aim), this.pressured, this.armFactor, this.poise);
      const along = sp.along * this.movingFactor * this.accFactor, lat = sp.lat * this.movingFactor * this.accFactor;
      const u = unit(from, aim);
      let a = 0, b = 0;
      for (let i = 0; i < 12; i++) { // centre-weighted, truncated to the oval
        a = gauss() * 0.5; b = gauss() * 0.5;
        if (a * a + b * b <= 1) break;
      }
      const n = Math.hypot(a, b);
      if (n > 1) { a /= n; b /= n; }
      to = { x: aim.x + u.x * a * along - u.y * b * lat, y: aim.y + u.y * a * along + u.x * b * lat };
    }
    to.x = clamp(to.x, FIELD_LEFT, FIELD_RIGHT);
    this.ball = { aim, from, to, ...flightFor(from, to, this.zip), t: 0, carrier: null, dice: rollDice() };
    if (!accurate) this.ball.bat = this.handsUp(this.ball);
    this.phase = 'air';
    this.airT = 0;
    this.landed = this.miss = this.how = null;
    this.mossed = false;
    this.intended = null;
    // who he threw to: the receiver whose route takes him nearest the aim point when the ball gets there
    let best: Actor | null = null, bestD = 6 * YD;
    for (const p of this.receivers) {
      const d = dist(this.routeAhead(p, this.ball.dur), aim);
      if (d < bestD) { best = p; bestD = d; }
    }
    this.target = best;
  }

  /** A quick throw right over a rusher: now and then he gets a hand on it. */
  private handsUp(b: Ball): Ball['bat'] {
    const far = dist(b.from, b.to), u = unit(b.from, b.to);
    if (far > 18 * YD) return undefined;
    for (const r of this.rushers) {
      const dx = r.x - b.from.x, dy = r.y - b.from.y, along = dx * u.x + dy * u.y;
      if (along < 0.8 * YD || along > Math.min(4.5 * YD, far * 0.7) || Math.abs(dx * u.y - dy * u.x) > 0.9 * YD) continue;
      if (Math.random() < 0.06 * clamp(1 + this.rd(r, 'rsh') * 0.03, 0.5, 1.8)) return { p: r, at: (b.dur * along) / far };
    }
    return undefined;
  }

  /** How fast receivers are off the line, `t` into the play: they build up speed. */
  private release(t: number, p: Actor): number { return t < p.jam ? 0.22 : clamp(0.35 + (t - p.jam * 0.6) / 0.9, 0.35, 1); }

  /** Where a receiver will be `secs` from now if he keeps running his route (speeding up, slowing down to cut and all). */
  routeAhead(p: Actor, secs: number): Vec {
    const pos = { x: p.x, y: p.y, leg: p.leg, dir: p.dir, pace: p.pace }, H = 1 / 24;
    for (let t = Math.max(0, p.delay - this.t); t < secs; t += H) {
      const h = Math.min(H, secs - t);
      this.stepRoute(p, pos, p.speed * this.release(this.t + t, p) * h, h);
      if (pos.leg >= p.path.length && p.end !== 'continue') break;
    }
    return { x: clamp(pos.x, FIELD_LEFT + 2, FIELD_RIGHT - 2), y: pos.y };
  }

  /** One step along a route: `at` is where he is on it. */
  private stepRoute(p: Actor, at: { x: number; y: number; leg: number; dir: Vec | null; pace: number }, step: number, dt: number): void {
    at.pace = Math.min(1, at.pace + REGAIN * dt);
    step *= at.pace;
    while (step > 0 && at.leg < p.path.length) {
      const q = p.path[at.leg], d = dist(at, q);
      if (d > 1e-6) at.dir = unit(at, q);
      if (d > step) { at.x += at.dir!.x * step; at.y += at.dir!.y * step; return; }
      at.x = q.x; at.y = q.y; step -= d;
      const next = p.path[++at.leg]; // the cut: the sharper it is, the more speed it costs
      if (next && at.dir && dist(at, next) > 1e-6) {
        const n = unit(at, next), turn = Math.sqrt(Math.max(0, (1 - n.x * at.dir.x - n.y * at.dir.y) / 2)); // 0 = straight on, 1 = right back
        at.pace = Math.min(at.pace, 1 - CUT * turn);
        step *= at.pace;
      }
    }
    if (step > 0 && p.end === 'continue' && at.dir) {
      at.x = clamp(at.x + at.dir.x * step, FIELD_LEFT + 2, FIELD_RIGHT - 2);
      at.y = Math.max(this.endLineY + 2, at.y + at.dir.y * step);
    }
  }

  /** Runs him toward a spot the way a man runs: he has to push off to get going or to turn (pulling up is quick). */
  run(p: Actor, to: Vec, speed: number, dt: number, drive = DRIVE): void {
    const d = dist(p, to), v = d < 1e-6 || dt <= 0 ? 0 : Math.min(speed, d / dt), wx = d < 1e-6 ? 0 : ((to.x - p.x) / d) * v, wy = d < 1e-6 ? 0 : ((to.y - p.y) / d) * v, had = Math.hypot(p.mv.x, p.mv.y);
    if (had > v) { p.mv.x *= v / had; p.mv.y *= v / had; }
    const dx = wx - p.mv.x, dy = wy - p.mv.y, n = Math.hypot(dx, dy), q = n > drive * dt ? (drive * dt) / n : 1;
    p.mv = { x: p.mv.x + dx * q, y: p.mv.y + dy * q };
    p.x += p.mv.x * dt; p.y += p.mv.y * dt;
  }

  // ---------- simulation ----------

  update(dtReal: number): void {
    const dt = dtReal * TIME_SCALE * this.speedFactor;
    if (this.phase === 'presnap') { this.updateUser(dt); return; } // you can line up before the snap
    if (this.phase !== 'live' && this.phase !== 'air' && this.phase !== 'run') return;
    const was = this.actors.map((a) => ({ x: a.x, y: a.y }));
    this.step(dt);
    this.limit(was, dt);
  }

  /** Whatever pushed or pulled him, a man covers only as much ground as a man can: nobody jumps. (Going up for the ball aside.) */
  private limit(was: Vec[], dt: number): void {
    if (this.phase === 'done') return;
    this.actors.forEach((a, i) => {
      if (this.phase === 'air' && (a === this.ball?.off?.p || a === this.ball?.def?.p || a === this.intended)) return;
      const most = Math.max(a.speed * (a.user ? 1.5 : 1.2), 7.8 * YD) * dt, d = dist(was[i], a);
      if (d > most) { a.x = lerp(was[i].x, a.x, most / d); a.y = lerp(was[i].y, a.y, most / d); }
    });
  }

  private step(dt: number): void {
    this.t += dt;
    if (this.phase === 'run') { this.updateUser(dt); this.hand?.line(dt); this.updateLead(dt); this.updateRun(dt); return; }
    if (this.phase === 'air') this.airT += dt;
    if (this.play.run === 'draw' && this.phase === 'live' && this.t >= 0.8) { this.keep(); return; } // show pass, then take off

    this.updateQb(dt);
    this.updateReceivers(dt);
    this.updateUser(dt);
    this.releaseScreen();
    const h = this.phase === 'live' ? this.hand : null, handing = !!h && !h.fake;
    if (h && (handing || this.t < h.at + 0.8)) { h.before(dt); if (this.handed) return; }
    if (!handing || h!.h.scheme === 'draw') this.updateLine(dt);
    this.updateLead(dt);
    this.updateCoverage(dt);
    this.separate(dt);

    if (this.phase === 'live' && !(handing && h!.h.scheme !== 'draw') && this.passRushers.some((r) => dist(r, this.qb) < SACK_DIST)) {
      this.finish('sack', this.qb.y);
      return;
    }
    if (this.phase === 'air' && this.ball) this.updateBall(this.ball, dt);
  }

  private landing(): Vec | null {
    return this.ball && !this.ball.carrier ? this.ball.to : null;
  }

  private updateReceivers(dt: number): void {
    const landing = this.landing();
    // Once the ball is read, the intended receiver (the one who can get to
    // the spot) runs to it, pacing himself to arrive in stride. That's what
    // makes leading a receiver work.
    if (landing && this.airT >= BALL_READ && !this.intended) this.intended = this.pickIntended(landing);
    const remain = this.ball ? Math.max(0.05, this.ball.dur - this.ball.t) : 1;
    const go = this.ball?.off;
    for (const p of this.receivers) {
      if (this.t < p.stunUntil) { p.vel = { x: 0, y: 0 }; continue; } // he laid out for it and he's on the ground
      const release = this.release(this.t, p), step = p.speed * dt * release;
      const x0 = p.x, y0 = p.y;
      if (landing && go?.p === p) { // it's coming down: go get it, off his feet if he has to
        const dive = go.how === 'dive', to = dive ? { x: landing.x - go.dir.x * LAID_OUT, y: landing.y - go.dir.y * LAID_OUT } : landing;
        moveToward(p, to, Math.min(dist(p, to) / remain, p.speed * release + (dive ? LUNGE : 0)) * dt);
      } else if (landing && p === this.intended) {
        // on his route the ball is coming to him: keep running it (the out stays an out); otherwise go get it
        const onRoute = remain > 0.15 && dist(this.routeAhead(p, remain), landing) < 2.5 * YD;
        if (onRoute) this.followRoute(p, step, dt);
        else moveToward(p, landing, clamp(dist(p, landing) / remain, p.speed * 0.9, p.speed) * dt * release);
      } else this.followRoute(p, step, dt);
      if (dt > 0) p.vel = { x: (p.x - x0) / dt, y: (p.y - y0) / dt };
    }
  }

  /** The receiver it was thrown to, if he can get there; otherwise whoever can reach the landing spot soonest. */
  private pickIntended(landing: Vec): Actor | null {
    const remain = Math.max(0.05, this.ball!.dur - this.ball!.t);
    const t = this.ball!.tip ? null : this.target; // (a loose ball is anybody's)
    if (t && (dist(t, landing) / t.speed - remain <= 0.45 || dist(t, landing) < BALL_HAWK)) return t;
    let best: Actor | null = null, bestSlack = Infinity;
    for (const p of this.receivers) {
      if (this.t < p.stunUntil) continue;
      const d = dist(p, landing);
      const slack = d / p.speed - remain; // <= 0 means he gets there before the ball
      if ((slack <= 0.2 || d < BALL_HAWK) && slack < bestSlack) { best = p; bestSlack = slack; }
    }
    return best;
  }

  private followRoute(p: Actor, step: number, dt: number): void {
    if (this.t < p.delay) return; // (until then he's still selling the block)
    this.stepRoute(p, p, step, dt);
    if (this.phase === 'live' && p.end === 'stop' && !p.found && p.leg >= p.path.length && p !== this.screenTarget) this.findWindow(p);
  }

  /** The end of a curl or a hitch: he slides into the hole in the zone, or keeps working away from the man on him. */
  private findWindow(p: Actor): void {
    p.found = true;
    const near = this.defense.filter((d) => d.job === 'man' || d.job === 'zone').sort((a, b) => dist(a, p) - dist(b, p)).slice(0, 2), man = near.find((d) => d.man === p), far = (man ? 4.5 : 2.6) * YD;
    let best: Vec | null = null, room = Math.min(...near.map((d) => dist(d, p))) + (man ? -2 : 1) * YD;
    for (const dx of [-1, -0.6, 0.6, 1]) {
      const q = { x: clamp(p.x + dx * far, FIELD_LEFT + 3, FIELD_RIGHT - 3), y: p.y + (man ? 0.4 : 0.9) * YD }, r = Math.min(...near.map((d) => dist(d, q)));
      if (r > room && !this.receivers.some((o) => o !== p && dist(o, q) < 4 * YD)) { best = q; room = r; }
    }
    if (best) p.path.push(best);
  }

  /** Rollouts: the QB sprints out toward his spot (until he throws). */
  private updateQb(dt: number): void {
    if (!this.qbSpot || this.phase !== 'live' || this.hand?.faking) return;
    const ramp = clamp((this.t - (this.hand ? this.hand.at : 0)) / 0.5, 0.3, 1);
    moveToward(this.qb, this.qbSpot, this.qb.speed * ramp * dt);
  }

  /** Screens: the chosen linemen let their man go and release downfield. */
  private releaseScreen(): void {
    const sc = this.play.screen;
    if (!sc || this.released || this.t < sc.at) return;
    this.released = true;
    for (const i of sc.release) {
      const b = this.actors.find((x) => x.id === `OL${this.mirror ? 4 - i : i}`);
      if (!b || b.job !== 'block') continue;
      if (b.engaged && b.engaged.engagedBy === b) {
        b.engaged.engagedBy = null;
        b.engaged.burstAt = this.t; // let go: he has to get going again
      }
      b.engaged = null;
      b.assigned = null;
      b.job = 'lead';
      b.leadReadyAt = this.t;
    }
  }

  /**
   * Downfield blocking (screens, stalk blocks, and after the catch): each
   * blocker picks the nearest free defender to the ball, gets between him and
   * the ball, and holds him for a second or two (a held defender barely moves
   * and can't make the play).
   */
  private updateLead(dt: number): void {
    const leads = this.actors.filter((a) => a.job === 'lead');
    if (!leads.length) return;
    const focus = this.carrier ?? this.screenTarget;
    const taken = new Set<Actor>();
    for (const b of leads) if (b.blockTarget) taken.add(b.blockTarget);
    // the man closest to the ball matters most, and whoever is nearest to him takes him
    const mine = new Map<Actor, Actor>();
    if (focus) {
      const free = leads.filter((b) => !(b.blockTarget?.heldBy === b && this.t < b.blockTarget.heldUntil) && this.t >= b.leadReadyAt);
      for (const d of this.defense.filter((x) => (x.job !== 'rush' || this.handed) && !x.heldBy && this.t >= x.stunUntil && !taken.has(x) && dist(x, focus) < 60).sort((p, q) => dist(p, focus) - dist(q, focus))) {
        if (!free.length) break;
        const b = free.reduce((p, q) => (dist(q, d) / q.speed < dist(p, d) / p.speed ? q : p));
        free.splice(free.indexOf(b), 1); mine.set(b, d);
      }
    }
    for (const b of leads) {
      const t = b.blockTarget;
      if (t && t.heldBy === b && this.t < t.heldUntil) { // stay on him, between him and the ball
        this.stayOn(b, t, focus ?? b, dt);
        continue;
      }
      if (t && t.heldBy === b) { t.heldBy = null; b.leadReadyAt = this.t + 0.55; } // he shed it: the blocker is beaten for a moment
      if (t) taken.delete(t);
      b.blockTarget = null;
      if (this.t < b.leadReadyAt) continue;
      const ref = focus ?? b;
      const d = mine.get(b) ?? this.defense
        .filter((x) => (x.job !== 'rush' || this.handed) && !x.heldBy && this.t >= x.stunUntil && !taken.has(x) && dist(x, ref) < 60)
        .sort((p, q) => dist(p, ref) - dist(q, ref))[0];
      if (!d) { if (focus) this.run(b, { x: focus.x, y: focus.y - 8 }, b.speed * 0.6, dt); continue; }
      taken.add(d);
      const off = Math.min(0.3, (1.3 * YD) / (dist(d, ref) || 1)); // right in front of him
      this.run(b, { x: lerp(d.x, ref.x, off), y: lerp(d.y, ref.y, off) }, b.speed, dt);
      if (dist(b, d) < 6) this.lockUp(b, d, b.kind === 'ol' ? (this.handed ? 0.6 : 0.65) : this.hand && !this.hand.fake ? 0.6 : this.screenTarget ? (this.play.screen ? 0.78 : 0.9) : 0.35); // (receivers' stalk blocks are brief, unless it's a run or a screen)
    }
  }

  /** Is this defender tied up in a downfield block right now? */
  held(d: Actor): boolean { return !!d.heldBy && this.t < d.heldUntil; }
  /** How much a block slows him: linemen engulf, receivers just get in the way. */
  private holdFactor(d: Actor): number { return !this.held(d) ? 1 : d.heldBy!.kind === 'ol' ? 0.25 : 0.5; }

  /** Your defender goes where the joystick points (unless he's tied up in a block). */
  private updateUser(dt: number): void {
    const u = this.user;
    if (!u || !this.userControl || u.engagedBy || this.t < u.stunUntil) return;
    const m = this.userMove;
    const inTraffic = u.y > LOS_Y - 2 * YD; // no extra burst in the trenches
    const step = u.speed * (inTraffic ? 0.95 : USER_SPEED) * (this.handed ? this.holdFactor(u) : 1) * dt;
    u.x = clamp(u.x + m.x * step, FIELD_LEFT + 2, FIELD_RIGHT - 2);
    u.y = Math.max(this.endLineY + 2, u.y + m.y * step);
    if (this.phase === 'presnap') u.y = Math.min(u.y, fy(1)); // stay on your side of the ball
  }

  private updateLine(dt: number): void {
    const qb = this.qb;
    const blockers = this.hand?.faking ? this.blockers.filter((b) => b !== this.hand!.back) : this.blockers; // (he's faking the run first)
    const rushers = this.passRushers;

    for (const r of rushers) {
      if (this.steering(r) && !r.engagedBy) continue; // you steer yourself; the line can still pick you up
      const b = r.engagedBy;
      if (b) {
        const helpers = blockers.filter((h) => h !== b && h.engaged === r);
        if (helpers.length) r.shedAt += dt * 0.6; // double teams slow the rusher down
        if (this.t >= r.shedAt) {
          // rusher wins: blockers lose him
          for (const h of [b, ...helpers]) { h.engaged = null; h.beatenBy.push(r); }
          r.engagedBy = null;
          r.burstAt = this.t; // has to get around the blocker before he's at full speed
          continue;
        }
        const u = unit(r, qb);
        const push = r.push * (helpers.length ? 0.35 : 1) * (b.kind === 'ol' ? 1 : 1.6);
        r.x += u.x * push * dt;
        r.y += u.y * push * dt;
        // blockers slide into position in front of him (no snapping)
        const slide = b.speed * 1.4 * dt;
        moveToward(b, { x: r.x + u.x * 6, y: r.y + u.y * 6 }, slide);
        helpers.forEach((h, i) => {
          const ang = (i % 2 ? -1 : 1) * 0.8;
          moveToward(h, {
            x: r.x + (u.x * Math.cos(ang) - u.y * Math.sin(ang)) * 6,
            y: r.y + (u.x * Math.sin(ang) + u.y * Math.cos(ang)) * 6,
          }, slide);
        });
      } else {
        // Free (or not yet blocked): run at the QB, steering round bodies in the way.
        const u = unit(r, qb);
        const dir = { ...u };
        for (const bl of blockers) {
          if (!bl.beatenBy.includes(r)) continue; // only dodge blockers already beaten
          const d = dist(r, bl);
          if (d > 10 || (bl.x - r.x) * u.x + (bl.y - r.y) * u.y <= 0) continue;
          const side = (bl.x - r.x) * -u.y + (bl.y - r.y) * u.x > 0 ? -1 : 1;
          dir.x += -u.y * side * 1.2;
          dir.y += u.x * side * 1.2;
        }
        const n = Math.hypot(dir.x, dir.y) || 1;
        const ramp = clamp((this.t - r.burstAt) / 0.6, 0, 1); // accelerate from a standstill
        const step = r.speed * dt * ramp;
        r.x += (dir.x / n) * step;
        r.y += (dir.y / n) * step;
      }
    }

    const load = (x: Actor) => blockers.filter((h) => h.engaged === x || h.assigned === x).length;
    for (const b of blockers) {
      // a lineman helping on a double team peels off to pick up a free rusher coming at him
      if (b.engaged && b.engaged.engagedBy !== b) {
        const free = rushers.find((x) => !x.engagedBy && load(x) === 0 && !b.beatenBy.includes(x) && dist(x, b) < 24);
        if (free) { b.engaged = null; b.assigned = free; }
      }
      if (b.engaged) continue; // placed by the rusher above
      let r = b.assigned && !b.beatenBy.includes(b.assigned) ? b.assigned : null;
      if (!r) {
        // help: the nearby rusher with the fewest blockers on him
        r = rushers
          .filter((x) => !b.beatenBy.includes(x) && dist(x, b) < 40)
          .sort((p, q) => load(p) * 30 + dist(b, p) - (load(q) * 30 + dist(b, q)))[0] ?? null;
        if (r) b.assigned = r;
      }
      if (!r) { moveToward(b, b.setSpot, b.speed * dt); continue; }
      const u = unit(qb, r);
      const want = { x: qb.x + u.x * clamp(dist(qb, r) - 6, 9, 60), y: qb.y + u.y * clamp(dist(qb, r) - 6, 9, 60) };
      moveToward(b, want, b.speed * dt);
      const inFront = (b.x - r.x) * (qb.x - r.x) + (b.y - r.y) * (qb.y - r.y) > 0;
      const helping = r.engagedBy && r.engagedBy !== b;
      if ((dist(b, r) <= ENGAGE_DIST && inFront) || (helping && dist(b, r) <= ENGAGE_DIST + 3)) {
        b.engaged = r;
        if (!r.engagedBy) {
          r.engagedBy = b;
          const fresh = r.shedAt === Infinity;
          const [lo, hi] = r.kind === 'lb' ? [1.2, 2.4] : Math.abs(r.x - CX) > 4 * YD ? [1.9, 3.6] : [2.2, 4.1];
          const t = fresh ? rand(lo, hi) : rand(0.8, 1.6); // re-blocked rushers shed faster
          const matchup = clamp(1 + this.rd(b, 'blk') * 0.012, 0.7, 1.3) / clamp(1 + this.rd(r, 'rsh') * 0.012, 0.7, 1.3);
          r.shedAt = this.t + t * (b.kind === 'ol' ? 1 : 0.55) * matchup;
        }
      }
    }
  }

  private updateCoverage(dt: number): void {
    const landing = this.landing();
    for (const d of this.defense) {
      if (this.steering(d) || (d.job !== 'man' && d.job !== 'zone') || this.t < d.stunUntil || (this.phase === 'live' && this.hand?.reading(d))) continue;
      const range = d.kind === 'lb' ? 30 : d.kind === 'dl' ? 24 : d.zone?.deep ? 100 : 45;
      // a man defender whose man gets a quick throw is right on his hip: he sees it arrive sooner
      const quick = d.job === 'man' && d.man === this.target && this.ball ? 0.45 + 0.55 * clamp(dist(this.ball.from, this.ball.to) / (18 * YD), 0, 1) : 1;
      const sees = landing && this.airT >= d.react * quick;
      if (sees && d.job === 'man' && d.man && dist(d.man, landing) < 24) {
        // ball is coming to my man: race him to the spot and contest the catch
        d.goal = { ...landing };
      } else if (sees && dist(d, landing) < range) {
        d.goal = { ...landing }; // zone defenders (or a man defender nearby) jump the throw
      } else {
        let raw: Vec;
        let k: number;
        if (d.job === 'man' && d.man) {
          // Mirror the receiver using a lagging read of where he's heading:
          // straight routes stay covered; sharp cuts buy separation.
          const m = d.man;
          if (m.leg !== d.sawLeg) { // his man just cut
            d.sawLeg = m.leg;
            if (this.phase === 'live' && m.leg < m.path.length && d.kind !== 'dl' && Math.random() < 0.03 * clamp(1 + this.rd(m, 'rte') * 0.04, 0.4, 2)) { d.stunUntil = this.t + 0.6; d.down = 'stumble'; continue; } // and he slipped
          }
          const onBack = m.kind === 'rb' && d.plays !== 'jump';
          const read = clamp(1 + this.rd(d, 'cov') * 0.012, 0.7, 1.3) / clamp(1 + this.rd(m, 'rte') * 0.012, 0.7, 1.3);
          const f = Math.min(1, (onBack ? 1.2 : 3) * read * d.tight * dt); // lower = slower to read cuts (backs are hard to stay with)
          d.read = { x: lerp(d.read.x, m.vel.x, f), y: lerp(d.read.y, m.vel.y, f) };
          const side = (m.x < fx(this.ballX) ? 1 : -1) * d.leverage; // leverage is inside/outside relative to the ball
          // keep his leverage; an off cushion closes as the route develops
          const cush = 0.3 + Math.max(0, d.cushion - 0.3) * Math.max(0, 1 - this.t / 2.2);
          raw = { x: m.x + d.read.x * 0.19 + side * 0.6 * YD, y: m.y + d.read.y * 0.19 - cush * YD };
          if (onBack) raw.y -= 1.5 * YD; // plays the back from depth (protecting against the deep release)
          if (this.t < d.keyDelay) raw = { x: d.x, y: d.y }; // still reading the back, or beaten off the line
          k = 10;
        } else {
          raw = this.zoneTarget(d.zone!, d);
          k = 3.5;
        }
        const f = Math.min(1, k * dt);
        d.goal = { x: lerp(d.goal.x, raw.x, f), y: lerp(d.goal.y, raw.y, f) };
      }
      d.goal.y = Math.max(d.goal.y, this.endLineY + 2); // nobody drops out the back of the end zone
      const driving = landing && this.airT >= d.react && d.zone?.deep; // deep help drives on the ball
      this.run(d, d.goal, d.speed * (driving ? 1.25 : 1) * this.holdFactor(d), dt, d.job === 'man' ? MIRROR : BREAK);
    }
  }

  private zoneTarget(z: ZoneDef, d: Actor): Vec {
    if (z.spy) return { x: this.qb.x, y: Math.min(this.qb.y - 6 * YD, LOS_Y - 2 * YD) }; // mirror the QB from 6 yards
    // zones slide toward the ball (deep and flat ones less, and hardly at all on the wide side: that's where the grass is)
    const field = z.x * this.ballX < 0, shift = this.ballX * (z.deep ? (field ? 0.15 : 0.35) : z.wide ? (field ? 0.1 : 0.35) : field ? 0.7 : 0.9);
    const x0 = fx(z.x - z.wx + shift), x1 = fx(z.x + z.wx + shift);
    // sitting on short throws: underneath zones play shallower; deep zones creep up (and leave room over the top)
    const sq = this.squat * (z.deep ? 4 : 2.5);
    const top = fy(z.dmax - sq), bottom = fy(Math.max(0.5, z.dmin - sq * 0.5));
    const land = { x: fx(z.x + shift + d.drop.x), y: fy(Math.max(2, z.d - sq + d.drop.y)) }, key = this.keyed;
    const inLane = this.receivers.filter((r) => r.x > x0 - 4 && r.x < x1 + 4);
    const threats = inLane.filter((r) => r.y > top && r.y < bottom + (d.plays === 'jump' ? 8 * YD : 6)); // (somebody sitting on the short stuff sees the back coming)
    if (z.deep) {
      if (!threats.length) return land;
      // stay deeper than the deepest threat, splitting them if there are two
      const deepest = Math.min(...threats.map((t) => t.y));
      const xs = threats.map((t) => t.x);
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
      const deepX = threats.find((t) => t.y === deepest)!.x, lean = key && threats.includes(key) ? lerp(lerp(mid, deepX, 0.5), key.x, 0.6) : lerp(mid, deepX, 0.5);
      return { x: clamp(lean, x0, x1), y: Math.min(land.y, deepest - (2 - this.squat * 2.5) * YD) }; // lean to the deepest
    }
    if (!threats.length) {
      // nobody here: sink toward the nearest route in my lane, staying in the zone
      const near = inLane.reduce<Actor | null>((p, q) => (!p || dist(q, land) < dist(p, land) ? q : p), null);
      if (near) return { x: lerp(land.x, clamp(near.x, x0, x1), 0.75), y: lerp(land.y, clamp(near.y, top, bottom), 0.75) };
      // nothing in my lane either: don't just stand there, lean toward the nearest route anywhere
      const any = this.receivers.reduce<Actor | null>((p, q) => (!p || dist(q, land) < dist(p, land) ? q : p), null);
      if (!any || dist(any, land) > 28 * YD) return land;
      return { x: clamp(lerp(land.x, any.x, 0.4), x0 - 8, x1 + 8), y: clamp(lerp(land.y, any.y, 0.4), top, bottom) };
    }
    const focus = threats.find((r) => r === key) ?? (this.focusId ? threats.find((r) => r.id === this.focusId) : undefined); // the receiver they're taking away
    const t = focus ? focus : d.plays === 'sink'
      ? threats.reduce((p, q) => (q.y < p.y ? q : p)) // the deepest
      : d.plays === 'jump' ? threats.reduce((p, q) => (q.y > p.y ? q : p)) : z.wide
      ? threats.reduce((p, q) => (Math.abs(q.x - CX) > Math.abs(p.x - CX) ? q : p)) // widest
      : threats.reduce((p, q) => (dist(q, land) < dist(p, land) ? q : p)); // nearest
    // sit in the zone and shade toward the threat, rather than attaching to him
    // (flat defenders widen more gradually: they sink under the curl first)
    const k = focus ? 0.7 : d.plays === 'jump' ? 0.88 : z.wide ? 0.35 : 0.45; // hold the spot; lean toward the route
    const on = d.plays === 'jump' ? { x: t.x + t.vel.x * 0.5, y: t.y + t.vel.y * 0.25 } : t; // jumping it: he runs to where the route is going
    const shade = { x: lerp(land.x, on.x, k), y: lerp(land.y, on.y - 0.8 * YD, k) };
    return { x: clamp(shade.x, x0, x1), y: clamp(shade.y, top, bottom) };
  }

  /** Keep bodies from overlapping. Engaged blocks and the QB are left alone. */
  private separate(dt: number): void {
    const a = this.actors;
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        const p = a[i], q = a[j];
        if (p.engaged === q || q.engaged === p || p.engagedBy === q || q.engagedBy === p) continue;
        if ((p.kind === 'qb' && q.job === 'rush') || (q.kind === 'qb' && p.job === 'rush')) continue;
        if (p === this.carrier || q === this.carrier) continue;
        if ((p.blockTarget === q && q.heldBy === p) || (q.blockTarget === p && p.heldBy === q)) continue; // locked in a block
        // the receiver going for the ball and defenders can both get to it; the catch decides
        if (this.phase === 'air' && (p === this.intended || q === this.intended)) continue;
        const d = dist(p, q);
        if (d >= BODY || d < 1e-6) continue;
        const push = Math.min(BODY - d, SHOVE * dt) / d;
        const dx = (q.x - p.x) * push, dy = (q.y - p.y) * push;
        // The QB doesn't get moved. While routes are being run, defenders give
        // way to receivers (no shoving a man off his route); once the ball is
        // in the air they fight for position equally.
        const routes = this.phase === 'live';
        const pf = !!this.hand && this.held(p), qf = !!this.hand && this.held(q); // a man in a block at the line goes where the block goes
        if (pf && qf) continue;
        const pw = pf ? 0 : qf ? 1 : p.kind === 'qb' || (routes && p.job === 'route' && q.team === 'def') ? 0
          : q.kind === 'qb' || (routes && q.job === 'route' && p.team === 'def') ? 1 : 0.5;
        p.x -= dx * pw; p.y -= dy * pw;
        q.x += dx * (1 - pw); q.y += dy * (1 - pw);
      }
    }
  }

  private updateBall(ball: Ball, dt: number): void {
    ball.t += dt;
    const s = Math.min(1, ball.t / ball.dur);
    const pos = this.ballGround();
    if (ball.bat && ball.t >= ball.bat.at) { // batted at the line: into the ground, or up for grabs
      const by = ball.bat.p;
      if (ball.dice![2] < 0.5) { this.pop({ by, kind: 'bat' }, pos); return; }
      this.miss = { kind: 'batted', yds: 0, text: 'BATTED DOWN AT THE LINE' };
      this.finish('inc', this.qb.y);
      return;
    }
    if (ball.off === undefined && ball.dur - ball.t <= LAUNCH) this.goFor(ball);
    // The catch is decided where the ball comes down: whoever is at the spot
    // when it gets there. (Defenders jump routes by breaking to that spot.)
    if (s < 1) return;
    // past the end line it's out of the back of the end zone: nobody can come down with it in bounds
    if (pos.y < this.endLineY) { this.miss = { kind: 'out', yds: 0, text: 'OUT OF THE END ZONE' }; this.finish('inc', this.qb.y); return; }
    const c = this.landed = this.contest(ball);
    if (ball.off?.how === 'dive') { ball.off.p.stunUntil = this.t + 1.1; ball.off.p.down = 'dive'; } // whatever comes of it, he's on the ground now
    if (ball.def?.how === 'dive' && c.def === ball.def.p) { ball.def.p.stunUntil = this.t + 0.7; ball.def.p.down = 'dive'; }
    if (c.pop) { this.pop(c.pop, pos); return; }
    const go = c.result === 'catch' ? ball.off : ball.def;
    if (c.result !== 'inc') this.how = go && go.p === (c.result === 'catch' ? c.off : c.def) ? go.how : 'stride';
    if (c.result === 'catch') { this.caught(c, pos); return; }
    if (c.result === 'int') { ball.carrier = c.def; this.finish('int', c.def!.y); return; }
    this.miss = this.whyMissed(c, pos);
    this.finish('inc', this.qb.y); // nobody there, or knocked away
  }

  /** He has it: on his feet he runs with it; off them, or on the sideline, that's the spot. */
  private caught(c: Contest, pos: Vec): void {
    const p = c.off!;
    this.mossed = this.how === 'high' && this.ball!.dice![3] > 0.6 && dist(this.ball!.from, pos) > 15 * YD && !!c.def && c.defD < c.offD + 0.15 * YD;
    if (this.how !== 'dive' && this.how !== 'toe') { this.startRun(p); return; }
    this.ball!.carrier = this.carrier = p;
    this.runT = 0;
    this.touchdown = pos.y <= this.goalY;
    this.outOfBounds = this.how === 'toe' && !this.touchdown;
    this.finish('catch', this.touchdown ? pos.y : Math.max(pos.y, this.goalY + 1));
  }

  /** Who can go for a ball in the air. */
  private canCatch(p: Actor): boolean {
    return this.t >= p.stunUntil && (p.team === 'off' ? p.job === 'route' : (p.user || p.job === 'man' || p.job === 'zone') && !this.held(p));
  }

  /** It's coming down: how the receiver and the nearest defender go for it. */
  private goFor(ball: Ball): void {
    const to = ball.to, left = Math.max(0, ball.dur - ball.t), far = dist(ball.from, to), style = ball.dice?.[3] ?? 1;
    const tryOf = (p: Actor, gap: number): Try => ({ p, how: 'stride', gap: Math.max(0, gap), dir: unit(p, to) });
    ball.off = ball.def = null;
    for (const p of this.actors) { // the defender: whoever his legs bring closest
      if (p.team === 'off' || !this.canCatch(p)) continue;
      const gap = dist({ x: p.x + p.mv.x * left, y: p.y + p.mv.y * left }, to);
      if (gap < DIVE_REACH && gap < (ball.def?.gap ?? Infinity)) ball.def = tryOf(p, gap);
    }
    if (ball.def) ball.def.how = ball.def.gap > HANDS && (ball.tip || (ball.dice?.[1] ?? 1) < 0.12) ? 'dive' : // (all or nothing: miss it and he's out of the play)
      far > 12 * YD && !ball.tip ? 'high' : 'stride';
    const it = ball.tip ? this.pickIntended(to) : this.intended;
    if (!it || !this.canCatch(it)) return;
    const go = tryOf(it, dist(it, to) - it.speed * left);
    if (go.gap > DIVE_REACH) return; // no chance
    ball.off = go;
    const out = to.x > CX ? 1 : -1, edge = (out > 0 ? FIELD_RIGHT - to.x : to.x - FIELD_LEFT) / YD, crowd = !!ball.def && ball.def.gap < 2.2 * YD, v = Math.hypot(it.vel.x, it.vel.y);
    const behind = v > 3 * YD && (it.vel.x * go.dir.x + it.vel.y * go.dir.y) / v < -0.3 && dist(it, to) > 0.6 * YD; // he's run past it
    if (edge < 0.5 && style < 0.4 && go.gap < 1.6 * YD && ((to.x - it.x) * out > 0.3 * YD || it.vel.x * out > 3 * YD)) go.how = 'toe';
    else if (behind && go.gap < 2 * YD) go.how = 'onehand';
    else if (go.gap > HANDS) go.how = 'dive';
    else if (ball.tip) go.how = go.gap > 0.5 * YD ? 'dive' : 'stride';
    else if (crowd && far > 12 * YD) go.how = style < 0.1 ? 'onehand' : 'high';
    else if (crowd && far > 4 * YD) go.how = style < 0.16 ? 'dive' : style < 0.22 ? 'onehand' : 'stride'; // goes down to get it away from him
    else if (go.gap > 0.7 * YD || (far > 16 * YD && style < 0.08)) go.how = 'onehand';
  }

  /** It comes off somebody's hands and stays up: whoever gets there first. */
  private pop(tip: Tip, at: Vec): void {
    const was = this.ball!, u = unit(was.from, was.to), bob = tip.kind === 'bobble', dur = bob ? rand(0.42, 0.56) : rand(0.6, 1), by = tip.by;
    const fwd = (bob ? rand(-0.2, 0.7) : rand(-1, 4)) * YD, side = gauss() * (bob ? 0.35 : 1.7) * YD, base = bob ? { x: at.x + by.vel.x * dur * 0.7, y: at.y + by.vel.y * dur * 0.7 } : at;
    const to = { x: clamp(base.x + u.x * fwd - u.y * side, FIELD_LEFT, FIELD_RIGHT), y: base.y + u.y * fwd + u.x * side };
    this.ball = { aim: was.aim, from: { ...at }, to, peak: 5, dur, t: 0, carrier: null, dice: rollDice(), tip };
    this.intended = bob ? by : null;
  }

  /** How it ends if the ball comes down now, with everybody where they are. */
  contest(ball = this.ball!): Contest {
    const pos = ball.to, [roll, hands, up] = ball.dice ?? rollDice(), { off, tip } = ball;
    // nearest receiver and nearest defender who can reach the ball
    const far = dist(ball.from, pos), defReach = tip ? TIP_REACH : defenderReach(far);
    const dives = (p: Actor) => off?.p === p && off.how === 'dive' && dist(p, pos) < 2.3 * YD;
    const reachOf = (p: Actor) => p.team === 'def' ? defReach : dives(p) ? DIVE_REACH : tip ? TIP_REACH : CATCH_RADIUS * clamp(1 + this.rd(p, 'hnd') * 0.006, 0.85, 1.15);
    const away = (p: Actor) => dives(p) ? off!.gap : dist(p, pos);
    const nearest = (team: Team) => {
      let best: Actor | null = null, bestD = Infinity;
      for (const p of this.actors) {
        if (p.team !== team || !this.canCatch(p)) continue;
        const d = away(p);
        if (d <= reachOf(p) && d < bestD) { best = p; bestD = d; }
      }
      return { p: best, d: bestD };
    };
    // the receiver it was thrown to has the right of way (a go route running past doesn't take an out away)
    const it = this.intended, itD = it && this.canCatch(it) ? away(it) : Infinity;
    const o = it && itD <= reachOf(it) ? { p: it, d: itD } : nearest('off'), d = nearest('def');
    const hnd = this.rd(o.p, 'hnd'), bsk = clamp(1 + this.rd(d.p, 'bsk') * 0.03, 0.4, 1.8), how = o.p && off?.p === o.p ? off.how : 'stride';
    let result: Result = 'inc', pop: Tip | undefined;
    if (tip) { // off somebody's hands: whoever is closer gets his hands on it
      const mine = o.p && (!d.p || o.d < d.d + (tip.kind === 'bobble' && tip.by === o.p ? YD : 0));
      if (mine) result = roll < clamp((tip.kind === 'bobble' ? 0.72 : 0.6) + hnd * 0.006 - (d.p ? 0.15 : 0), 0.2, 0.95) ? 'catch' : 'inc';
      else if (d.p) result = roll < clamp(0.42 * bsk, 0.1, 0.8) ? 'int' : 'inc';
    } else if (o.p && !d.p) {
      const hold = { stride: 0.965, high: 0.95, toe: 0.88, onehand: 0.8, dive: 0.95 - 0.21 * Math.max(0, o.d / YD - 1) }[how];
      if (roll < clamp(hold + hnd * (how === 'stride' ? 0.002 : 0.006), 0.25, 0.99)) result = 'catch';
      else if (how !== 'dive' && how !== 'toe' && up < 0.75) pop = { by: o.p, kind: 'bobble' };
    } else if (d.p && !o.p) {
      if (roll < 0.1 * bsk) result = 'int'; // defenders drop plenty
      else if (up < 0.2) pop = { by: d.p, kind: 'tip' };
    } else if (o.p && d.p) {
      // Contested: the closer the receiver is to the ball than the defender
      // (edge, px), the likelier the catch; the longer the ball hangs, the
      // more time the defender has to play it.
      const edge = d.d - o.d;
      const hang = clamp(1.45 - far / 150, 0.4, 1.2); // quick throws favour the receiver
      const pCatch = clamp(0.55 + edge * 0.06, 0.12, 0.85) * hang + this.catchBias
        + hnd * 0.004 - this.rd(d.p, 'cov') * 0.002;
      const pInt = clamp(0.012 + Math.max(0, -edge) * 0.018, 0.012, 0.11) * bsk
        * clamp(1 - this.rd(this.qb, 'dec') * 0.02, 0.6, 1.4); // a QB who reads it well puts it where only his man can get it
      result = roll < pCatch ? 'catch' : roll < pCatch + pInt ? 'int' : 'inc';
      if (result === 'catch' && up < 0.06) pop = { by: o.p, kind: 'bobble' }; // juggles it with a man on him
      else if (result === 'inc' && up < 0.2) pop = { by: d.p, kind: 'tip' };
    }
    // linebackers and linemen have worse hands: half their picks are drops
    if (result === 'int' && d.p!.kind !== 'db' && hands < 0.5) result = 'inc';
    if (pop) result = 'inc';
    const s = this.script?.end;
    if (s && !tip) { // (it's known how this one ends)
      if (s === 'int' && d.p) { result = 'int'; pop = undefined; }
      else if (s === 'catch' && o.p) { result = 'catch'; pop = undefined; }
      else if (s === 'inc' && result !== 'inc') { result = 'inc'; pop = undefined; }
    }
    return { result, off: o.p, def: d.p, offD: o.d, defD: d.d, pop };
  }

  /** In a fight for the ball that nobody wins: did the defender get a hand in, or did the receiver drop it? */
  dropped(c: Contest): boolean { return !!c.off && (!c.def || c.defD - c.offD > YD); }

  private whyMissed(c: Contest, pos: Vec): Miss {
    const it = this.intended ?? this.target ?? this.receivers.reduce((a, b) => (dist(a, pos) < dist(b, pos) ? a : b)), yds = Math.round(dist(it, pos) / YD);
    const tip = this.ball!.tip, how = this.ball!.off?.p === c.off ? this.ball!.off?.how : null;
    if (tip) return tip.kind === 'bobble' ? { kind: 'dropped', yds, text: 'BOBBLED AND DROPPED' } : tip.kind === 'bat' ? { kind: 'batted', yds, text: 'BATTED AT THE LINE' } : { kind: 'broken', yds, text: 'TIPPED AWAY' };
    if (c.off && !c.def && how === 'toe') return { kind: 'out', yds, text: "COULDN'T KEEP HIS FEET IN" };
    if (c.off && !c.def && (how === 'dive' || how === 'onehand')) return { kind: 'dropped', yds, text: 'OFF HIS FINGERTIPS' };
    if (c.off && c.def) return this.dropped(c) ? { kind: 'dropped', yds, text: 'DROPPED' } : { kind: 'broken', yds, text: 'BROKEN UP' };
    if (c.def) return { kind: 'covered', yds, text: 'THE DEFENDER GOT THERE FIRST' };
    if (yds > 9) return { kind: 'nobody', yds, text: 'NOBODY THERE' };
    // which way it missed him: along the throw, or along his run when he's running across it
    const dx = pos.x - it.x, dy = pos.y - it.y, thrown = unit(this.ball!.from, pos), v = Math.hypot(it.vel.x, it.vel.y), n = `${yds} YD${yds === 1 ? '' : 'S'}`;
    const run = v > 2 * YD ? { x: it.vel.x / v, y: it.vel.y / v } : thrown, deep = run.x * thrown.x + run.y * thrown.y > 0.7 || run === thrown;
    const along = dx * run.x + dy * run.y, side = Math.abs(dx * run.y - dy * run.x);
    if (side > Math.abs(along)) return { kind: 'wide', yds, text: `${n} WIDE` };
    if (deep) return along > 0 ? { kind: 'over', yds, text: `OVERTHROWN BY ${n}` } : { kind: 'short', yds, text: `${n} SHORT` };
    return along > 0 ? { kind: 'ahead', yds, text: `${n} TOO FAR AHEAD OF HIM` } : { kind: 'behind', yds, text: `${n} BEHIND HIM` };
  }

  /** Who ended the play for the defense: the tackler, the man who got to the QB, or the one who picked it off. */
  get stopper(): Actor | null {
    if (this.result === 'int') return this.ball?.carrier ?? null;
    if (this.result === 'sack') return this.passRushers.reduce<Actor | null>((a, r) => (!a || dist(r, this.qb) < dist(a, this.qb) ? r : a), null);
    return this.touchdown || this.outOfBounds ? null : this.tackler;
  }

  private finish(r: Result, spotY: number): void {
    this.result = r;
    this.spotY = spotY;
    this.phase = 'done';
  }

  // ---------- run after catch ----------

  private startRun(c: Actor): void {
    this.ball!.carrier = c;
    this.carrier = c;
    this.result = 'catch';
    this.runT = 0;
    if (Math.hypot(c.vel.x, c.vel.y) < 1) { const d = c.dir ?? { x: 0, y: -1 }; c.vel = { x: d.x * c.speed, y: d.y * c.speed }; }
    if (c.y <= this.goalY) { this.touchdown = true; this.finish('catch', c.y); return; }
    for (const r of this.receivers) r.mv = { ...r.vel };
    // the line play is over: everyone turns and chases
    for (const a of this.actors) { a.engaged = null; a.engagedBy = null; }
    for (const d2 of this.defense) d2.react = rand(0.06, 0.22) + (d2.job === 'rush' ? 0.2 : 0); // read the catch
    // caught in stride? he keeps most of his speed
    // caught in stride he keeps most of his speed; an over-the-shoulder deep ball costs some
    const moving = Math.hypot(c.vel.x, c.vel.y) > c.speed * 0.5;
    const deepBall = dist(this.ball!.from, this.ball!.to) > 20 * YD;
    this.runStart = moving && !deepBall ? 0.6 : 0.35;
    this.phase = 'run';
  }

  private updateRun(dt: number): void {
    const c = this.carrier!;
    this.runT += dt;
    const defenders = this.defense;
    const active = defenders.filter((d) => this.t >= d.stunUntil);

    // Carrier: head upfield, bending away from nearby tacklers and the sideline.
    const want = { x: 0, y: -1 };
    if (this.sneakStop !== null) { this.updateSneak(c, dt); return; }
    if (this.handed && this.runT < 1) this.run(this.qb, { x: this.qb.x - this.hand!.side * 4 * YD, y: this.qb.y + YD }, 3.6 * YD, dt); // he drifts away as if he still had it
    if (this.wrap) { this.dragged(c, dt); return; }
    const steer = this.userControl && !this.user && Math.hypot(this.userMove.x, this.userMove.y) > 0.15; // your man: you steer him
    for (const d of steer ? [] : active) {
      const dd = dist(d, c);
      if (dd > 30 || d.y > c.y + 12) continue; // only worry about those in front or beside
      const away = unit(d, c);
      const w = ((30 - dd) / 30) * 1.6;
      want.x += away.x * w;
      want.y += away.y * w * 0.4; // sidestep more than retreat
    }
    if (c.x < FIELD_LEFT + 10) want.x += (FIELD_LEFT + 10 - c.x) / 10;
    if (c.x > FIELD_RIGHT - 10) want.x -= (c.x - (FIELD_RIGHT - 10)) / 10;
    if (!steer && c.kind === 'qb' && c.y > LOS_Y - 2 * YD) { const l = this.lane(c, active); want.x = l.x; want.y = l.y; } // behind the line: find the hole
    if (!steer && this.handed) { const l = this.lane(c, active); want.x = l.x; want.y = l.y; }
    const seen = this.handed ? this.hand!.daylight(c) : null; // the back, still behind the line: he reads his blocks
    if (seen && !steer) { const d = dist(seen.to, c) || 1; want.x = (seen.to.x - c.x) / d; want.y = (seen.to.y - c.y) / d; }
    if (steer) { want.x = this.userMove.x; want.y = this.handed && this.runT < 0.6 ? Math.min(this.userMove.y, 0.1) : this.userMove.y; } // (a pull back, as if to throw, doesn't send the back the wrong way)
    else if (!seen) want.y = Math.min(want.y, -0.35); // always keep going forward
    if (steer && this.handed) { // he helps you hit it: near enough to where you're pointing, he takes the hole he sees
      const n = Math.hypot(want.x, want.y) || 1, thumb = { x: want.x / n, y: want.y / n }, to = seen ? unit(c, seen.to) : this.lane(c, active, Math.atan2(thumb.x, -thumb.y)), near = thumb.x * to.x + thumb.y * to.y;
      const w = ASSIST * clamp((near - 0.6) / 0.25, 0, 1);
      want.x = lerp(thumb.x, to.x, w) * n; want.y = lerp(thumb.y, to.y, w) * n;
    }
    const wl = Math.hypot(want.x, want.y);
    const tr = this.trick && this.t < this.trick.until ? this.trick : null, mv = tr && MOVES[tr.kind];
    const speed = c.speed * (c.kind === 'qb' ? 1 : this.handed ? (steer ? 1 : 0.93) * this.burst(c, active) : 0.93) * clamp(this.runStart + this.runT / 0.5, 0, 1) * (steer ? clamp(wl, 0.5, 1) : 1) * (mv ? mv.pace : 1) * (this.t < this.slowed ? 0.62 : 1) * (seen && !steer ? seen.pace : 1) * (this.handed ? this.hand!.bump(c, dt) : 1); // gathers himself after the catch, or after a hit
    // he has to push off to change direction, like everybody else: a hard cut costs him a step
    const ax = (want.x / wl) * speed - c.vel.x, ay = (want.y / wl) * speed - c.vel.y, need = Math.hypot(ax, ay), push = Math.min(1, ((steer ? CUT_YOU : CUT_OWN) * dt) / (need || 1));
    c.vel = { x: c.vel.x + ax * push, y: c.vel.y + ay * push };
    const x0 = c.x, y0 = c.y;
    c.x += c.vel.x * dt;
    c.y += c.vel.y * dt;
    if (tr && mv!.side) c.x += tr.side * mv!.side * YD * dt * 1.45 * Math.sin(clamp((this.t - tr.at) / mv!.secs, 0, 1) * Math.PI); // the cut: out and gathered again
    if (!steer) this.ownMove(c, active);

    // Out of bounds the moment his foot touches the sideline; a touchdown only
    // if he breaks the plane in bounds. Both in one step: whichever came first.
    const left = FIELD_LEFT + SIDELINE, right = FIELD_RIGHT - SIDELINE;
    const out = c.x < left || c.x > right;
    const scored = c.y <= this.goalY;
    if (out) {
      const edge = c.x < left ? left : right;
      const tOut = c.x === x0 ? 0 : (edge - x0) / (c.x - x0); // fraction of this step when he stepped out
      const tGoal = scored ? (y0 - this.goalY) / (y0 - c.y || 1) : Infinity;
      if (tGoal < tOut) { this.touchdown = true; this.finish(this.runResult, this.goalY); return; }
      const yOut = y0 + (c.y - y0) * clamp(tOut, 0, 1);
      c.x = edge; c.y = yOut;
      this.outOfBounds = true; this.finish(this.runResult, Math.max(yOut, this.goalY + 1)); return;
    }
    if (scored) { this.touchdown = true; this.finish(this.runResult, c.y); return; }

    // The other receivers block for him: get in front of the nearest pursuers and stay on them.
    const screened = new Set<Actor>();
    const pursuers = [...active].sort((p, q) => dist(p, c) - dist(q, c));
    for (const r of this.receivers) {
      if (r === c || this.t < r.stunUntil) continue;
      const mine = r.blockTarget;
      if (mine && mine.heldBy === r && this.t < mine.heldUntil) { this.stayOn(r, mine, c, dt); screened.add(mine); continue; }
      if (mine) { if (mine.heldBy === r) mine.heldBy = null; r.blockTarget = null; r.leadReadyAt = this.t + 0.5; } // he shed it
      const target = pursuers.find((d) => !screened.has(d) && !d.heldBy && dist(d, r) < 45);
      if (!target) { this.run(r, { x: r.x, y: c.y - 10 }, r.speed * 0.5, dt); continue; }
      screened.add(target);
      this.run(r, { x: lerp(target.x, c.x, 0.3), y: lerp(target.y, c.y, 0.3) }, r.speed, dt);
      if (dist(r, target) < 5.5 && this.t >= r.leadReadyAt) this.lockUp(r, target, 0.45);
    }

    for (const d of defenders) if (this.t < d.stunUntil) { // beaten: he keeps going the way he was going, on the ground or off balance
      d.x += d.mv.x * dt; d.y += d.mv.y * dt;
      const q = Math.exp(-(d.down === 'flat' ? 7 : 4.5) * dt); d.mv = { x: d.mv.x * q, y: d.mv.y * q };
    }

    // Defenders take a pursuit angle (aim where he's going) and try to tackle.
    for (const d of active) {
      if (!this.steering(d)) { // (unless you're chasing him yourself)
        if (this.runT < d.react) { // hasn't seen it yet: still in his coverage
          if ((c.kind === 'qb' || this.handed) && (d.job === 'zone' || d.job === 'man')) this.run(d, d.goal, d.speed * this.holdFactor(d), dt);
          continue;
        }
        const lead = clamp(dist(d, c) / d.speed, 0, 0.8);
        const aim = (this.handed && this.hand!.aim(d, c)) || { x: c.x + c.vel.x * lead, y: c.y + c.vel.y * lead };
        const blocked = this.receivers.some((r) => r !== c && dist(r, d) < SCREEN_DIST);
        this.run(d, aim, d.speed * (this.held(d) ? this.holdFactor(d) : blocked ? 0.55 : 1), dt, BREAK);
      }
      if (this.held(d) && !(this.handed && this.hand!.reachesFor(c, d))) continue; // blocked: can't make the tackle
      if (dist(d, c) < TACKLE_DIST && this.contact(c, d)) return;
    }
    this.separate(dt);
  }


  private slowed = 0; // he took a hit and kept his feet: it costs him some speed until then

  /** A defender gets to him: does he go down? */
  private contact(c: Actor, d: Actor): boolean {
    const tr = this.trick && this.t < this.trick.until + 0.08 ? this.trick : null, skill = clamp(1 + this.rd(c, 'elu') * 0.02, 0.5, 1.6) * clamp(1 - this.rd(d, 'tkl') * 0.02, 0.5, 1.5) * (this.handed && c.y < fy(1) ? 1.35 : 1) * (this.handed && d.kind === 'db' && DEF_BASE[d.id as DefId]?.kind === 'lb' ? 1.3 : 1); // (a back at full speed is hard to bring down, more so for a small man in a linebacker's place)
    const u = unit(c, d), v = Math.hypot(c.vel.x, c.vel.y) || 1, front = (u.x * c.vel.x + u.y * c.vel.y) / v > 0.3;
    let odds = BREAK_CHANCE[c.kind] ?? 0.05, how: Move | 'broke' = 'broke';
    if (tr) {
      const big = c.kind === 'te' || c.kind === 'rb' ? 1.25 : 0.85;
      odds = MOVES[tr.kind].odds * (tr.kind === 'truck' ? big * (d.kind === 'dl' ? 0.4 : d.kind === 'lb' ? 0.8 : 1.1) : tr.kind === 'stiff' ? big * (front ? 0.6 : 1) : tr.kind === 'hurdle' ? (front ? 1 : 0.7) : 0.45); // (a juke or a spin has mostly worked, or not, before he gets there)
      if (c.kind === 'qb') odds *= 0.6; // he's no running back
      how = tr.kind;
    }
    const goal = this.script?.yards, sure = goal === undefined ? null : (LOS_Y - c.y) / YD < goal - 1.3 ? 1 : 0; // (a highlight: down where the play ended)
    if (Math.random() < (sure ?? clamp(odds * skill, 0.02, 0.85))) {
      this.shake(d, how);
      if (how === 'truck' || how === 'broke') this.slowed = this.t + 0.3;
      return false;
    }
    // down he goes: a big hit head-on, a trip from behind, or wrapped up and dragged down
    const closing = front ? (c.vel.y * d.mv.y + c.vel.x * d.mv.x) / (v * (Math.hypot(d.mv.x, d.mv.y) || 1)) : 1;
    this.tackler = d;
    this.hit = closing < -0.4 && Math.random() < 0.4 ? 'big' : u.y > 0.35 ? 'trip' : 'wrap';
    if (this.hit === 'big') { this.finish(this.runResult, Math.max(c.y, this.goalY + 1)); return true; }
    const power = (c.kind === 'te' || c.kind === 'rb' ? 1.25 : c.kind === 'qb' ? 0.35 : 0.9) * clamp(1 + this.rd(c, 'elu') * 0.01, 0.8, 1.3);
    this.wrap = { by: d, from: this.t, until: this.t + (this.hit === 'trip' ? 0.2 : rand(0.2, 0.55) * power) };
    this.trick = null;
    return true;
  }

  /** He's rid of a man. */
  /** Put on his back by a block. */
  pancake(b: Actor, d: Actor): void { this.shake(d, 'pancake'); b.leadReadyAt = this.t + 0.4; }

  private shake(d: Actor, how: Move | 'pancake' | 'broke'): void {
    d.stunUntil = this.t + (how === 'juke' || how === 'spin' ? rand(0.55, 0.8) : how === 'truck' || how === 'pancake' ? 1.2 : STUN_TIME);
    d.down = how === 'truck' || how === 'pancake' ? 'flat' : how === 'juke' || how === 'spin' ? 'stumble' : 'dive';
    d.heldBy = null;
    const c = this.carrier, by = how === 'pancake' ? d.mv : c?.vel; // knocked back the way the runner is going (or where he came from)
    if (by && d.down === 'flat') { const n = Math.hypot(by.x, by.y) || 1, v = (how === 'pancake' ? -3.2 : 4.5) * YD; d.mv = { x: (by.x / n) * v, y: (by.y / n) * v }; }
    this.beat = { kind: how, who: d, t: this.t };
    if (how === 'pancake') this.pancakes++; else this.broken++;
  }

  /** Somebody has him: he drags the tackler along, slower and slower, until he goes down (or gets in). */
  private dragged(c: Actor, dt: number): void {
    const w = this.wrap!, f = clamp((this.t - w.from) / Math.max(0.01, w.until - w.from), 0, 1), v = c.speed * lerp(0.62, 0.2, f), n = Math.hypot(c.vel.x, c.vel.y) || 1;
    c.x += (c.vel.x / n) * v * dt; c.y += (c.vel.y / n) * v * dt;
    const u = unit(c, w.by);
    moveToward(w.by, { x: c.x + u.x * 2.6, y: c.y + u.y * 2.6 }, 12 * YD * dt);
    for (const d of this.defense) if (d !== w.by && this.t >= d.stunUntil && !this.held(d)) {
      if (dist(d, c) < 4.5) w.until -= dt * 1.5; // here comes the rest of them
      else this.run(d, { x: c.x, y: c.y }, d.speed * 0.8, dt, BREAK);
    }
    if (c.y <= this.goalY) { this.touchdown = true; this.finish(this.runResult, c.y); return; }
    if (c.x < FIELD_LEFT + SIDELINE || c.x > FIELD_RIGHT - SIDELINE) { c.x = clamp(c.x, FIELD_LEFT + SIDELINE, FIELD_RIGHT - SIDELINE); this.outOfBounds = true; this.finish(this.runResult, Math.max(c.y, this.goalY + 1)); return; }
    if (this.t >= w.until) this.finish(this.runResult, Math.max(c.y - (this.hit === 'trip' ? 1 : 0.4) * YD, this.goalY + 1)); // falls forward
  }

  /** The defenders he has to worry about: on their feet, free, close. */
  private closest(c: Actor): { d: Actor; at: number; front: boolean; side: number } | null {
    let best: Actor | null = null, at = Infinity;
    for (const d of this.defense) { const q = dist(d, c); if (this.t >= d.stunUntil && !this.held(d) && q < at) { best = d; at = q; } }
    if (!best) return null;
    const u = unit(c, best), v = Math.hypot(c.vel.x, c.vel.y) || 1, hx = c.vel.x / v, hy = c.vel.y / v;
    return { d: best, at, front: u.x * hx + u.y * hy > 0.35, side: u.x < 0 ? -1 : 1 };
  }

  /**
   * The runner makes a move: the one asked for, 'power' (over or through him) or 'best' (what he likes to do against
   * the man in front of him). side: which way (-1 left, 1 right, 0 = away from the defender). Returns the move he made.
   */
  move(ask: Move | 'best' | 'power', side = 0): Move | null {
    const c = this.carrier;
    if (this.phase !== 'run' || !c || this.wrap || this.sneakStop !== null || this.t < this.trickAgain || this.runT < 0.08) return null;
    const near = this.closest(c), likes = LIKES[c.kind === 'te' || c.kind === 'rb' || c.kind === 'qb' ? c.kind : 'wr'], list = near && !near.front && near.at < 5 * YD ? likes.side : likes.front;
    let kind: Move = 'juke';
    if (ask === 'best') { let r = Math.random() * list.reduce((s, q) => s + q[1], 0); for (const [k, w] of list) { r -= w; if (r <= 0) { kind = k; break; } } }
    else if (ask === 'power') kind = near && near.at < 3.5 * YD && !near.front ? 'stiff' : c.kind === 'te' || (c.kind === 'rb' && Math.random() < 0.6) ? 'truck' : 'hurdle';
    else kind = ask;
    const M = MOVES[kind], s = side || (near ? -near.side : c.x > CX ? -1 : 1);
    this.trick = { kind, side: s, at: this.t, until: this.t + M.secs };
    this.trickAgain = this.t + TRICK_AGAIN;
    this.moves.push(kind);
    if (kind === 'juke' || kind === 'spin') { // whoever is right in front of him bites, or doesn't
      for (const d of this.defense) {
        const q = dist(d, c) / YD;
        if (this.t < d.stunUntil || this.held(d) || q > 5 || d.y > c.y + 1.5 * YD) continue;
        const timing = q < 1.7 ? 0.7 : q < 4 ? 1 : 0.55; // too late, just right, too early
        if (Math.random() < clamp(M.odds * (c.kind === 'qb' ? 0.6 : 1) * timing * clamp(1 + this.rd(c, 'elu') * 0.02, 0.5, 1.6) * clamp(1 - this.rd(d, 'tkl') * 0.02, 0.5, 1.5), 0.05, 0.9)) this.shake(d, kind);
      }
    }
    return kind;
  }

  /** Through the line clean, nobody on him: he hits it, and for a moment he's faster than anybody chasing him. */
  private burst(c: Actor, active: Actor[]): number {
    if (this.clean === null && c.y < LOS_Y - 0.5 * YD) this.clean = active.some((d) => !this.held(d) && d.y < c.y + YD && dist(d, c) < 2.4 * YD) ? -1 : this.t;
    return this.clean !== null && this.clean >= 0 && this.t - this.clean < BURST_SECS ? BURST[this.hand!.h.scheme] ?? BURST.in : 1;
  }

  /** Nobody is telling him what to do: now and then he makes a move of his own on the man coming at him. */
  private ownMove(c: Actor, active: Actor[]): void {
    if (this.t < this.trickAgain || this.sneakStop !== null || this.wrap || this.runT < 0.08) return;
    for (const d of active) {
      if (d.tested || this.held(d) || dist(d, c) > 3.4 * YD) continue;
      d.tested = true;
      if (Math.random() < ({ wr: 0.42, te: 0.45, rb: 0.5 }[c.kind as string] ?? 0.1) * clamp(1 + this.rd(c, 'elu') * 0.02, 0.5, 1.6)) { this.move('best'); return; }
    }
  }

  /** A block downfield: he gets his hands on him, or puts him on his back. */
  private lockUp(b: Actor, d: Actor, long: number): void {
    const edge = clamp(1 + this.rd(b, 'blk') * 0.012, 0.7, 1.3) / clamp(1 + this.rd(d, 'tkl') * 0.008, 0.8, 1.2);
    if (!d.user && Math.random() < (b.kind === 'ol' ? (d.kind === 'db' ? 0.2 : 0.12) : 0.09) * edge * edge) { this.pancake(b, d); return; }
    d.heldBy = b;
    d.heldUntil = this.t + rand(1.2, 2.4) * long * edge;
    b.blockTarget = d;
  }
  /** Stays on him, between him and the ball. */
  private stayOn(b: Actor, d: Actor, focus: Actor, dt: number): void {
    const at = Math.atan2(b.y - d.y, b.x - d.x), to = Math.atan2(focus.y - d.y, focus.x - d.x), off = Math.atan2(Math.sin(to - at), Math.cos(to - at)), a = at + clamp(off, -0.45, 0.45); // (he works his way around him, he doesn't whip around)
    moveToward(b, { x: d.x + Math.cos(a) * 5, y: d.y + Math.sin(a) * 5 }, b.speed * 1.15 * dt);
  }

  /**
   * A QB running behind the line looks for the hole: of a fan of directions
   * (straight up to wide), the one with the most room from the defenders who
   * can still get to him (blocked ones count far less), leaning upfield.
   */
  private lane(c: Actor, active: Actor[], thumb?: number): Vec {
    if (this.t < this.laneAt) return this.laneWas;
    let best = { x: 0, y: -1 }, bestScore = -Infinity;
    const going = Math.hypot(c.vel.x, c.vel.y) > YD ? Math.atan2(c.vel.x, -c.vel.y) : 0;
    for (const deg of thumb === undefined ? [-75, -60, -45, -32, -20, -10, 0, 10, 20, 32, 45, 60, 75] : [-34, -22, -11, 0, 11, 22, 34]) { // (with your thumb on the stick: only close to where you point)
      const a = (thumb ?? 0) + (deg * Math.PI) / 180, dir = { x: Math.sin(a), y: -Math.cos(a) };
      let room = 12 * YD;
      for (const d of active) {
        const rx = d.x - c.x, ry = d.y - c.y, along = rx * dir.x + ry * dir.y;
        if (along < -2 || along > 10 * YD) continue;
        const off = Math.abs(rx * dir.y - ry * dir.x) - along * 0.25; // closer to the line of the run, and nearer, is worse
        room = Math.min(room, off * (this.held(d) ? 2.5 : 1));
      }
      if (c.x + dir.x * 8 * YD < FIELD_LEFT + 3 || c.x + dir.x * 8 * YD > FIELD_RIGHT - 3) room -= 6; // don't run out of room
      const score = Math.min(room, 3.5 * YD) + Math.cos(a) * 2.5 * YD - Math.min(Math.abs(a - (thumb ?? going)), 1.4) * 1.3 * YD; // a hole big enough is enough: then the most upfield one, and the one he's already running to
      if (score > bestScore) { bestScore = score; best = dir; }
    }
    this.laneAt = this.t + 0.09; // (he looks up ten times a second, not every instant)
    return (this.laneWas = best);
  }

  /** A run after the catch counts as a catch; a handoff or a QB run is a run. */
  private get runResult(): Result { return this.handed || this.carrier?.kind === 'qb' ? 'run' : 'catch'; }

  /** The sneak: a slow push into the pile; everyone converges; he goes down where the push stops. */
  private updateSneak(c: Actor, dt: number): void {
    const stop = this.sneakStop!;
    c.y -= 2.2 * YD * dt * clamp(this.runT / 0.3, 0.3, 1);
    for (const d of this.defense) moveToward(d, { x: c.x + (d.x - c.x) * 0.3, y: c.y - 2 * YD }, d.speed * 0.5 * dt);
    for (const b of this.offense) if (b.kind === 'ol') moveToward(b, { x: b.x, y: c.y - 1.5 * YD }, 2 * YD * dt);
    if (c.y <= this.goalY) { this.touchdown = true; this.finish('run', c.y); return; }
    if (c.y <= stop || (stop > c.y - 0.1 && this.runT > 0.6)) this.finish('run', Math.max(Math.min(c.y, stop), this.goalY + 1));
  }

  ballGround(): Vec {
    const b = this.ball!;
    if (b.carrier) return { x: b.carrier.x, y: b.carrier.y };
    const s = Math.min(1, b.t / b.dur);
    return { x: lerp(b.from.x, b.to.x, s), y: lerp(b.from.y, b.to.y, s) };
  }
}
