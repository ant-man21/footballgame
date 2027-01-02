// Ties everything together: a full game (Match), the huddle (calling plays on
// both sides of the ball), the clock between plays, timeouts, pause, input,
// aiming, the CPU quarterback when you're on defense, and drawing.
import { C, CLOCK_SCALE, CX, FIELD_LEFT, FIELD_RIGHT, LOS_Y, PLAY_TIME, PULL_POWER, RESULT_TIME, YD } from './config';
import { FG_MAX, type Plan, SNAP_AT, USUAL, decide, fgDistance, lastKick, planFor, wantsTimeout } from './coach';
import { CpuQb, callPlay } from './cpu';
import { type Call, beats, rushLabel } from './defense/calls';
import { PACKS, type Pack, runTrend, subs } from './defense/subs';
import { type TextOptions, widthOf, write } from './type';
import { type PlayLine, type Units, simDrive } from './career/quicksim';
import { Drive, type TeamStats, newStats, rawFromSim } from './drive';
import { type Banner, Match, PLAY_CLOCK, type Side } from './match';
import { type Intel, Menu, type MenuAction, type MenuOptions } from './menu';
import { Practice, type PracticeSetup } from './practice';
import { type GameScript, SHARP, STYLES, coachScript, leanOf, nextOn, whenText } from './career/script';
import { PLAYS, type Play } from './playbook/plays';
import { CAMERA_LOOK, DIFFICULTY_TUNING, type Difficulty, SPEED_FACTOR, loadSettings, saveSettings } from './settings';
import { HASH_YD, type Move, Sim, type Tendency, throwSpread } from './sim';
import { type Kit, type TeamColor, shade } from './sprites';
import type { Light, Theme } from './arena';
import { outfit } from './body';
import { PlayLog } from './playlog';
import { copyText } from './ui/export';
import { PACE } from './highlights';
import { DriveShow } from './driveshow';
import { TitleShow } from './title';
import { Photographer } from './photo';
import { type BoxScore, Halftime, statsCard } from './halftime';
import { Sideline } from './sideline';
import { type Shot, Stage } from './stage';
import { Intro, type IntroInfo } from './intro';
import { type Level, exhibitionSetup } from './exhibition';
import { type Vec, clamp, dist } from './util';
import { type Roster, jerseyOf, loadRoster, makeRoster, rosterUnits, saveRoster, shiftRoster, trenches } from './ratings';
import { RosterView } from './roster';
import { PORTRAIT, type View, pageView } from './view';
import { T, button, fill, go, inkOn, label, rect } from './ui/kit';
import { PLATE, plate } from './ui/tv';
import { nice, playing, say } from './ui/words';

export type AimMode = 'pull' | 'aim';

/** Half of all throws land inside this fraction of the landing oval (the throw error is centre-weighted). */
const HALF_RING = 0.6;
const AIM_OFFSET = 10; // AIM mode: the landing spot sits this far above your finger (screen px)
const DEF_PRESNAP = 1.7; // seconds after you call your defense before the CPU snaps
const STICK_RANGE = 22; // joystick: drag this far (screen px) for full speed
const FLICK_SECS = 0.26, FLICK = 9; // a touch this short is a move, not steering; this far (screen px) and it has a direction
const BEAT = { juke: 'JUKED HIM!', spin: 'SPIN MOVE!', truck: 'RAN HIM OVER!', stiff: 'STIFF ARM!', hurdle: 'HURDLED HIM!', pancake: 'PANCAKE BLOCK!', broke: 'BROKE A TACKLE!' };
const BETWEEN_RATE = 1.5; // game seconds that run off per real second between plays (clock running)
const CHEW_RATE = 16; // the same when the coach lets the play clock run down: you see it spin, you don't wait for it
const HURRY_COST = 1.6; // game seconds an ordinary result takes in a hurry-up (the look at it is shorter too: HURRY_TIME)
const HURRY_TIME = 1;
const KICK_AT = 4; // seconds left: the latest the kicking team comes out while you're at the line
const USER_DEFENDER = 'MIKE';
/**
 * Simulated defense (career): how your defense fares on the other team's simulated drives
 * (bonus: rating points for your defense; runoff: seconds between their plays; formSd: how hot
 * or cold an opponent's offense runs from game to game). See scripts/balance/simdefense.cjs.
 */
export const SIM_DEF = { bonus: 4, runoff: 8, formSd: 4 };
type Rect = { x: number; y: number; w: number; h: number };
/** A standard normal random number. */
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random() * 0.999)) * Math.cos(Math.random() * Math.PI * 2);
const hit = (r: Rect, p: Vec) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;


type Screen = 'title' | 'intro' | 'drive' | 'huddle' | 'play' | 'banner' | 'halftime' | 'final' | 'roster' | 'career';
/** The screens of a game in progress: always played with the phone sideways. */
const GAME_SCREENS: Screen[] = ['intro', 'drive', 'huddle', 'play', 'banner', 'halftime', 'final'];
const LIGHTS: Light[] = ['day', 'sunset', 'night'];

/** A career game handed to the field: the match (maybe already in progress) and how to run it. */
export interface CareerGameSetup {
  match: Match;
  you: Roster; // your team, with your QB
  opp: Roster;
  units: Record<Side, Units>; // quick-sim strength (simulated opponent drives)
  simDefense: boolean; // simulate the other team's drives instead of playing the MIKE
  coachCalls: boolean; // the coach calls the plays; otherwise you call them in the huddle, as in an exhibition
  endAtHalf: boolean; // a two-minute drill: your stint ends at halftime
  label: string; // shown as you take the field
  kits?: Record<Side, Kit>; // the two schools' uniforms (otherwise blue vs red)
  crowd?: { home: [string, string]; away: [string, string]; homeName: string; big?: boolean; abbr?: string; event?: { logo: string; awayName: string; name: string } }; // the schools' colours: the home crowd fills the stadium (big: a college stadium; event: a neutral field, half the crowd each, the game's name at midfield)
  intro?: IntroInfo; // the pregame show (only for a game from the opening kickoff)
  form?: number; // simulated defense: the opponent offense's form this game (rating points), set when the game starts
  difficulty?: Difficulty; // the career's difficulty (otherwise the settings')
  schools?: Record<Side, { name: string; mascot: string }>; // full names, for the end zones and the kickoff card
  card?: { story: string | null; weather: string }; // the who's-who card as you take the field: the storyline and the weather
  weather?: { sky: string; night: boolean }; // rain / snow / fog over the field, darker stands at night
  onDone: (m: Match, stint?: TeamStats) => void; // stint: your team's stats when your part ended early
  script?: GameScript; // the coach's plays for this week (career/script.ts): he opens with them
  exhibition?: boolean; // PLAY NOW at high school / college level: random schools, no career behind it
}

/** The career screens (src/ui/career.ts) as the Game sees them. */
export interface Screens {
  down(p: Vec): void;
  move(p: Vec): void;
  up(p: Vec, v: View): void;
  render(ctx: CanvasRenderingContext2D, v: View): void;
  /** Which page is open. */
  readonly at: string;
}

const HALFTIME_SECS = 30; // the halftime show waits this long for a tap

/** A stadium in the home school's colours (or the classic one). */
export const makeTheme = (c: CareerGameSetup['crowd'], light: Light, snow: boolean): Theme => ({
  light, snow, big: !!c?.big, logo: c?.event?.logo ?? c?.abbr ?? (c ? c.homeName.slice(0, 1) : null), split: !!c?.event,
  home: c?.home ?? ['#2f7fe8', '#24408f'], away: c?.away ?? ['#e2463f', '#8c2230'],
  signs: c?.event ? [c.event.name, `GO ${c.homeName}`, c.event.name, `GO ${c.event.awayName}`] : c ? [`GO ${c.homeName}`, 'DEFENSE!', c.homeName, 'HOT DOGS'] : ['GO TEAM', 'BIG GAME', 'HOT DOGS', 'DEFENSE!'],
});
/** The colour of a school's end zone. */
export const zoneColor = (k: Kit): string => shade(k.jersey === '#fff1e8' ? k.trim : k.jersey, -0.3);

/** What to call a catch (or a pick) that wasn't an ordinary one. */
function howCaught(sim: Sim): string | null {
  const tip = sim.ball?.tip?.kind, picked = sim.result === 'int';
  if (tip === 'bobble' && !picked) return 'JUGGLED IT';
  if (tip) return picked ? 'TIPPED' : sim.how === 'dive' ? 'DIVING, OFF A TIP' : 'OFF A TIP';
  if (sim.how === 'dive') return picked ? 'DIVING PICK' : 'DIVING CATCH';
  if (picked) return null;
  return sim.mossed ? 'OVER THE DEFENDER' : sim.how === 'onehand' ? 'ONE-HANDED' : sim.how === 'toe' ? 'TOE TAP' : null;
}

const BOLD = { face: 'bold' as const }, SCORE = { face: 'show' as const, size: 6 }; // the score strip's lettering

export class Game {
  settings = loadSettings();
  sim = new Sim();
  match = new Match('you');
  play: Play = PLAYS[0]; // your current offensive call
  flipped = false; // FLIP in the huddle, for this snap (the strong side otherwise goes to the field)
  lastPlayId: string | null = null; // for SAME PLAY
  defCall: Call | null = null; // your defensive call (null = let the coordinator pick)
  lastCallId: string | null = null;
  menu: Menu | null = null; // the huddle, or settings from pause
  private huddleMenu: Menu | null = null; // remembered while settings are open
  mode: AimMode = this.settings.aim;
  team: Roster = loadRoster(); // your team (saved on this device)
  rosterView: RosterView | null = null; // the TEAM screen
  private rosterFrom: 'title' | 'pause' | 'career' = 'title';
  private cpuEdge = DIFFICULTY_TUNING[this.settings.difficulty].strength; // what the difficulty adds to their ratings
  cpuTeam: Roster = makeRoster('CPU', this.cpuEdge);
  runs: boolean[] = []; // your last 10 calls: was it a handoff?
  gains: Record<Side, number[]> = { you: [], cpu: [] }; // what each team's last carries gained (the defense changes who's on the field)
  defPack: Pack | 'auto' = 'auto'; // your defense's personnel: the coach's choice, or yours (SUBS in the huddle)
  private trendWas: Record<Side, number> = { you: 0, cpu: 0 }; // which way they were leaning last snap (to say so when it changes)
  history: string[] = []; // your recent play calls: the defense notices repeats
  throws: { who: string | null; depth: number }[] = [];
  private queuedScramble = false; // a scramble called before he had the snap // your recent throws: who to, how deep (the defense adjusts)
  view: View = PORTRAIT;
  log = new PlayLog(); // your last plays, to copy and paste into a chat (main.ts feeds it every frame)
  stage = new Stage(); // the field during a play: camera, players, stadium
  sideline = new Sideline(this.stage); // the same from beside the field: for watching
  drive: DriveShow | null = null; // their simulated drive, shown like the highlights on TV
  /** Their simulated drives are shown (automated tests turn it on when they test it). */
  showDrives = !(navigator as unknown as { webdriver?: boolean }).webdriver;
  private title: TitleShow | null = null;
  private titleAt = 0;
  /** A game goes on behind the title (automated tests turn it on when they test it). */
  showTitleGame = !(navigator as unknown as { webdriver?: boolean }).webdriver;
  fieldCtx: CanvasRenderingContext2D | null = null; // its own canvas, under the HUD's (main.ts)
  private light: Light = 'day'; // the time of day, when the game doesn't say
  clock = 0;
  paused = false; // tests step the sim by hand
  pauseOpen = false; // the pause menu
  private confirmRestart = false;
  autoplay = false; // tests: the CPU brain plays your side too
  private scr: Screen = 'title';
  get screen(): Screen { return this.scr; }
  set screen(s: Screen) {
    const was = this.sideways;
    this.scr = s;
    if (this.sideways !== was) this.onTurn?.();
  }
  /** A game is on: the picture is sideways, whichever way the phone is held. */
  get sideways(): boolean { return GAME_SCREENS.includes(this.scr); }
  onTurn: (() => void) | null = null; // main.ts refits the screen when a game starts or ends
  banner: (Banner & { kind: 'play' | 'punt' | 'note' | 'kick' }) | null = null; // kick: your kickoff, deep or onside
  private bannerAt = 0;
  private halftimeAt = 0; // the halftime show started (school games)
  private halfShown = false; // this game's halftime show has played
  private half: Halftime | null = null;
  toast: { text: string; color: string; until: number } | null = null;
  drag: { start: Vec; cur: Vec } | null = null; // offense: throw gesture (screen coordinates)
  stick: { origin: Vec; cur: Vec } | null = null; // the joystick: your linebacker, or your man with the ball (screen coordinates)
  private touchedAt = -9; // when that touch started: a quick one is a move
  private wantMove: { ask: Move | 'best' | 'power'; side: number; at: number } | null = null; // asked for just before he had the ball
  private hintRuns = 6; // how many more runs show how to steer him
  private lastBeat: Sim['beat'] = null;
  private hitStop = 0; // a big hit holds the picture for a moment (real seconds left)
  cpuQb: CpuQb | null = null;
  private snapAt = 0;
  private queuedThrow: Vec | null = null; // released before the QB had the snap
  runoff = 0; // game seconds run off since the last play ended (the play clock)
  practice: Practice | null = null; // on the practice field: no clock, no score (practice.ts)
  careerGame: CareerGameSetup | null = null; // playing a career game (coach calls the plays), or a high school / college exhibition
  level: Level = 'pro'; // PLAY NOW's level of play
  private filmMs = 0; // how long a picture from the sideline takes
  private filmSkip = false;
  private driveSim: Sim | null = null; // the play the sideline camera is on
  private form = 0; // a PRO game with their drives simulated: how hot their offense is today (as in CareerGameSetup)
  intro: Intro | null = null; // the pregame show
  private afterIntro: (() => void) | null = null;
  /** The pregame show plays before a game (automated tests turn it off unless they test it). */
  introEnabled = !(navigator as unknown as { webdriver?: boolean }).webdriver;
  private cardAt: number | null = null; // career games: when the who's-who card went up (null = not yet shown)
  careerScreens: Screens | null = null; // the career hub and its screens (screen 'career')
  photos = new Photographer(); // what goes in the paper the next morning
  onCareer: (() => void) | null = null; // the title screen's CAREER button (set up in main.ts)
  /** Work that needs the finger to lift first (the clipboard needs a user activation): main.ts runs it on pointerup. */
  afterTap: (() => void) | null = null;
  confirmSim = false;

  // Field state captured for the coming snap, so the field doesn't jump while a banner is up.
  private fieldBallOn = 25;
  private lineToGain = 35;
  private attackingYours = false; // is the top end zone yours (CPU on offense)?

  constructor() { this.applySettings(); this.showTitle(); }

  /** The start screen: pick quarter length, difficulty, speed, aim mode; then KICKOFF. */
  showTitle(): void {
    this.careerGame = null;
    this.practice = null;
    this.screen = 'title';
    this.pauseOpen = false;
    this.title = null; // (another game each time)
    this.menu = new Menu({ kind: 'offense', selectedId: null, settings: this.settings, title: true });
  }

  applySettings(): void {
    this.mode = this.settings.aim;
    this.sim.speedFactor = SPEED_FACTOR[this.settings.speed];
    this.stage.setLook(CAMERA_LOOK[this.settings.camera]);
    const s = DIFFICULTY_TUNING[this.settings.difficulty].strength, by = s - this.cpuEdge;
    if (by && this.screen !== 'title' && !this.inCareer) { // the difficulty changed during a game: their team gets better or worse from the next snap on
      shiftRoster(this.cpuTeam, by);
      if (this.careerGame) this.careerGame.units.cpu = rosterUnits(this.cpuTeam);
    }
    this.cpuEdge = s;
    saveSettings(this.settings);
  }

  /** How many of your last 8 calls were this play. */
  repeats(play: Play): number { return this.history.filter((id) => id === play.id).length; }

  get onOffense(): boolean { return this.match.offense === 'you'; }
  /** Kept for tests and older callers: the huddle menu is the "playbook". */
  get menuOpen(): boolean { return this.screen === 'huddle' || this.screen === 'title' || !!(this.menu && this.menu.showSettings); }

  setView(v: View): void {
    this.view = v; this.drag = null; this.stick = null;
    this.stage.safe = { l: v.left, r: v.right };
    if (this.screen === 'play' && this.sim.phase === 'presnap') this.stage.cut(this.sim); // (turned round before the snap: the notch is on the other side)
  }


  // buttons over the field, clear of the notch and the home bar
  private get edge() { const v = this.view; return { l: v.left + 4, r: v.w - v.right - 4, b: v.h - Math.min(v.bottom, 8) - 4 }; }
  /** CHANGE PLAY: back to the play selection. The only one down there: how you throw is in SETTINGS, FLIP is in the play selection. */
  get playsButton(): Rect | null {
    const e = this.edge;
    return this.screen === 'play' && this.sim.phase === 'presnap' && this.onOffense && !(this.practice ? this.practice.o.script : this.careerGame?.coachCalls) ? { x: e.l, y: e.b - 15, w: 56, h: 15 } : null;
  }
  get pauseButton(): Rect {
    const e = this.edge;
    return this.screen === 'huddle' ? { x: this.view.w - this.view.right - 45, y: 3, w: 42, h: 13 } : { x: e.r - 36, y: 4, w: 36, h: 15 };
  }
  /** FLAG LAST in the huddle: marks the play before for the log (also in SETTINGS, for when the coach calls the plays). */
  get flagButton(): Rect | null {
    return this.log.last && !this.pauseOpen && this.screen === 'huddle' && this.view.landscape ? { x: this.view.left + 3, y: 3, w: 62, h: 13 } : null;
  }
  private renderFlag(ctx: CanvasRenderingContext2D): void {
    const b = this.flagButton, done = !!this.log.last?.flag;
    if (b) button(ctx, b, done ? 'Flagged' : 'Flag last', done ? C.orange : C.white);
  }
  private copyLog(): void {
    const menu = this.menu;
    if (!menu) return;
    if (!this.log.count) { menu.logNote = 'NO PLAYS YET'; return; }
    this.afterTap = () => { const n = Math.min(100, this.log.count); void copyText(this.log.text(this)).then((ok) => { menu.logNote = ok ? `COPIED ${n} PLAYS` : ''; }); };
  }

  /** Pause menu buttons. */
  get pauseButtons(): { resume: Rect; timeout: Rect; settings: Rect; team: Rect; restart: Rect; title: Rect } {
    const v = this.view, w = 96, x = Math.round(v.w / 2 - w / 2);
    const y0 = v.landscape ? 34 : 100, gap = v.landscape ? 19 : 26;
    const r = (i: number) => ({ x, y: y0 + i * gap, w, h: 16 });
    return { resume: r(0), timeout: r(1), settings: r(2), team: r(3), restart: r(4), title: r(5) };
  }

  private openRoster(from: 'title' | 'pause'): void {
    this.rosterFrom = from;
    this.rosterView = new RosterView(this.yourTeam, from === 'pause' ? this.cpuTeam : null, !this.careerGame);
    this.pauseOpen = false;
  }

  /** The TEAM screen for a career team (read-only). BACK returns to the career screens. */
  showRosterOf(team: Roster, opponent: Roster | null = null): void {
    this.rosterFrom = 'career';
    this.rosterView = new RosterView(team, opponent, false);
  }

  /** Your team on the field: the exhibition roster, or your career team. */
  get yourTeam(): Roster { return this.careerGame?.you ?? this.team; }

  /** Shows the career screens (hub etc.). */
  showCareer(screens: Screens): void {
    this.careerScreens = screens;
    this.careerGame = null;
    this.practice = null;
    this.screen = 'career';
    this.menu = null;
    this.pauseOpen = false;
    this.banner = null;
  }

  /** Plays a career game: the coach calls the plays, you run them (and play the MIKE, unless the defense is simulated). */
  playCareerGame(setup: CareerGameSetup): void {
    this.careerGame = setup;
    this.practice = null;
    setup.form ??= gauss() * SIM_DEF.formSd; // this week the other offense is hot, cold or in between
    this.match = setup.match;
    this.photos.load();
    this.hookMatch();
    this.cpuTeam = setup.opp;
    this.history = []; this.runs = []; this.gains = { you: [], cpu: [] }; this.defPack = 'auto'; this.trendWas = { you: 0, cpu: 0 };
    this.throws = [];
    this.lastPlayId = null;
    this.lastCallId = null;
    this.runoff = 0;
    this.pauseOpen = false;
    this.confirmSim = false;
    this.cardAt = null;
    this.light = LIGHTS[(setup.match.names.you.length * 7 + setup.match.names.cpu.charCodeAt(0) + setup.match.names.you.charCodeAt(0)) % 3];
    this.halfShown = setup.match.quarter >= 3; // (a game picked up in the second half has had its halftime)
    const go = () => { this.startHuddle(); if (setup.label) this.showToast(setup.label); };
    if (setup.intro) this.startIntro(setup.intro, go); else go();
  }

  /** The practice field (practice.ts). setup: a career's teams, kits and difficulty; without it your own team in blue. */
  startPractice(o: PracticeSetup, setup: CareerGameSetup | null = null): void {
    this.careerGame = setup;
    this.practice = new Practice(o);
    this.practice.place();
    this.practiceStats = newStats();
    this.cpuTeam = setup?.opp ?? makeRoster('CPU', DIFFICULTY_TUNING[this.settings.difficulty].strength);
    this.history = []; this.runs = []; this.gains = { you: [], cpu: [] }; this.defPack = 'auto'; this.trendWas = { you: 0, cpu: 0 };
    this.throws = [];
    this.lastPlayId = null;
    this.runoff = 0;
    this.pauseOpen = false;
    this.light = setup ? 'sunset' : 'day';
    this.startHuddle();
  }
  private practiceStats = newStats(); // what you've done today
  /** The next snap of practice: the play selection if you're choosing, otherwise straight to the line. */
  private practiceSnap(P: Practice): void {
    const rep = P.rep;
    if (!rep) { this.leavePractice(); return; }
    const m = this.match = new Match('you', 900), d = m.drive = new Drive(rep.ballOn);
    m.names = { you: this.careerGame?.match.names.you ?? 'YOU', cpu: 'DEFENSE' };
    m.stats.you = this.practiceStats;
    Object.assign(d, { down: rep.down, toGo: rep.toGo, ballX: rep.ballX });
    this.fieldBallOn = d.ballOn;
    this.lineToGain = d.ballOn + d.toGo;
    this.attackingYours = false;
    this.stage.prepare(this.shot());
    if (P.choosing) { this.practiceMenu(P); return; }
    this.play = rep.play;
    this.lastPlayId = rep.play.id;
    this.setupSnap();
  }
  /** Any play, any defense, anywhere on the field. */
  private practiceMenu(P: Practice): void {
    const was = this.menu?.practicing ? this.menu : null;
    this.menu = new Menu({
      kind: 'offense', selectedId: this.lastPlayId, settings: this.settings, head: 'PRACTICE',
      mirror: () => this.mirrored, flipped: () => this.flipped, practice: () => ({ against: P.call?.name ?? null, spot: P.spotName }),
    });
    if (was) { this.menu.tab = was.tab; this.menu.page = was.page; }
    this.screen = 'huddle';
  }
  private practiceAction(P: Practice, a: NonNullable<MenuAction>): void {
    if (a.type === 'against') this.menu = new Menu({ kind: 'defense', selectedId: P.call?.id ?? null, settings: this.settings, head: 'AGAINST WHICH DEFENSE?', auto: 'ANY OF THEM' });
    else if (a.type === 'pickCall' || a.type === 'auto') { P.call = a.type === 'auto' ? null : a.call; this.menu = null; this.practiceMenu(P); }
    else if (a.type === 'spot') { P.nextSpot(); this.startHuddle(); }
    else if (a.type === 'flip') this.flipped = !this.flipped;
    else if (a.type === 'pick' || a.type === 'random') {
      const f = this.flipped;
      P.random = a.type === 'random'; P.choosing = false;
      if (a.type === 'pick') P.play = a.play; else P.place();
      this.startHuddle();
      if (f) { this.flipped = true; this.setupSnap(); }
    }
  }
  leavePractice(): void {
    const P = this.practice;
    this.practice = null;
    this.careerGame = null;
    this.menu = null;
    this.banner = null;
    this.pauseOpen = false;
    P?.o.onDone();
  }

  /** The pregame show, then `then` (the opening huddle). */
  startIntro(info: IntroInfo, then: () => void): void {
    if (!this.introEnabled) { then(); return; }
    const kits: Record<Side, TeamColor> = this.careerGame?.kits ?? { you: 'blue', cpu: 'red' };
    this.intro = new Intro(info, kits, this.match.offense);
    this.afterIntro = then;
    this.screen = 'intro';
    this.menu = null;
  }

  private endIntro(): void {
    const then = this.afterIntro;
    this.intro = null;
    this.afterIntro = null;
    then?.();
  }

  /** A real career game (not a PLAY NOW exhibition at high school / college level). */
  get inCareer(): boolean { return !!this.careerGame && !this.careerGame.exhibition; }

  /** The difficulty tuning in play: the career's, or the settings'. */
  private get tuning() { return DIFFICULTY_TUNING[this.careerGame?.difficulty ?? this.settings.difficulty]; }

  /** Your part of the career game is over: hand the match back. */
  private finishCareerGame(stint?: TeamStats): void {
    const cg = this.careerGame;
    if (!cg) return;
    this.careerGame = null;
    this.screen = 'career';
    this.menu = null;
    this.banner = null;
    this.pauseOpen = false;
    this.match.asks = null; // the rest is simulated: the coach decides
    cg.onDone(this.match, stint);
  }

  /** You make your own try and kickoff choices when you call your own plays (not with the coach calling them, or on auto-play). */
  private hookMatch(): void {
    playing([this.match.names.you, this.match.names.cpu]);
    this.match.asks = (side) => side === 'you' && !this.autoplay && !this.careerGame?.coachCalls;
  }

  newGame(): void {
    if (this.level !== 'pro') { // random schools at that level, in their colours and stadium
      this.playCareerGame(exhibitionSetup(this.level, Number(this.settings.quarter) * 60, DIFFICULTY_TUNING[this.settings.difficulty].strength, this.settings.defense === 'sim', () => this.newGame()));
      return;
    }
    this.careerGame = null;
    this.practice = null;
    this.halfShown = false;
    this.match = new Match('you', Number(this.settings.quarter) * 60);
    this.light = LIGHTS[Math.floor(Math.random() * 3)];
    this.hookMatch();
    this.cpuTeam = makeRoster('CPU', DIFFICULTY_TUNING[this.settings.difficulty].strength); // a new opponent each game
    this.form = gauss() * SIM_DEF.formSd;
    this.history = []; this.runs = []; this.gains = { you: [], cpu: [] }; this.defPack = 'auto'; this.trendWas = { you: 0, cpu: 0 };
    this.throws = [];
    this.lastPlayId = null;
    this.lastCallId = null;
    this.runoff = 0;
    this.pauseOpen = false;
    this.startIntro({
      home: 'you', top: 'EXHIBITION', big: false, names: { you: 'YOU', cpu: 'CPU' }, mascots: { you: 'HOME TEAM', cpu: 'VISITORS' },
      abbrs: { you: 'YOU', cpu: 'CPU' }, colors: { you: ['#2f7fe8', '#ffffff'], cpu: ['#e2463f', '#ffd98a'] },
    }, () => this.startHuddle());
  }

  private situation(): string {
    const m = this.match, d = m.drive;
    if (d.isTry) return m.tryChoice ? 'KICK XP OR A PLAY FOR 2' : `2-PT TRY - ${m.periodText}`;
    const spot = this.onOffense ? d.spotText : flipSpot(d.spotText);
    return `${d.downText} - ${spot} - ${m.periodText}`;
  }

  private showToast(text: string, color: string = C.yellow): void {
    this.toast = { text, color, until: this.clock + 1.8 };
  }

  /** Between plays: call your play (offense) or your defense (defense). */
  startHuddle(): void {
    this.banner = null;
    this.queuedThrow = null;
    this.queuedScramble = false;
    this.cpuQb = null;
    this.drag = null;
    this.stick = null;
    this.drive = null;
    this.flipped = false;
    if (this.practice) { this.practiceSnap(this.practice); return; }
    const m = this.match;
    if (m.over) { this.screen = 'final'; this.menu = null; return; }
    const cg = this.careerGame;
    if (cg?.endAtHalf && m.quarter >= 3) { this.finishCareerGame({ ...m.stats.you }); return; }
    // a try or a kickoff waiting on a choice: yours, or made by the charts (if nobody's asking you now)
    if (m.kickoffBy === 'you' && m.asks?.('you')) { this.showKickChoice(); return; }
    if ((m.kickoffBy || m.tryChoice) && !m.asks?.('you')) {
      const q = m.quarter, b = m.autoDecide();
      if (b) { this.showResult(b, q); return; }
    }
    const d = m.drive;
    this.fieldBallOn = d.ballOn;
    this.lineToGain = d.ballOn + d.toGo;
    this.attackingYours = !this.onOffense;
    this.stage.prepare(this.shot()); // everything is painted before the snap, never during a play
    this.timeouts();

    if (cg && !this.autoplay && this.careerHuddle(cg)) return;
    if (!cg && !this.autoplay && !this.onOffense && this.settings.defense === 'sim') { this.simTheirDrive({ you: rosterUnits(this.team), cpu: rosterUnits(this.cpuTeam) }, this.form); return; } // PRO, offense only
    if (this.onOffense) {
      if (this.autoplay) {
        if (this.sendOut()) return;
        this.play = callPlay(d, this.plan, this.subsAgainst('you'));
        this.setupSnap();
        return;
      }
      const fg = fgDistance(d.ballOn);
      this.menu = new Menu({
        kind: 'offense', selectedId: this.lastPlayId, settings: this.settings, subtitle: this.situation(),
        fourthDown: d.down === 4 && !m.ot && d.ballOn < 70, // no punting in their 30 (or in overtime)
        fieldGoal: (d.down === 4 || (!d.isTry && !m.ot && (m.quarter === 2 || m.quarter === 4) && m.clock < 30)) && m.ot < 3 && fg <= FG_MAX ? fg : null, // (any down when the half is running out)
        extraPoint: m.tryChoice, // the try: KICK XP, or pick a play to go for 2
        intel: () => this.intel(),
        mirror: () => this.mirrored, flipped: () => this.flipped,
        script: this.scriptCards(),
      });
    } else {
      if (this.sendOut()) return;
      if (this.autoplay) { this.defCall = null; this.setupSnap(); return; }
      this.menu = new Menu({ kind: 'defense', selectedId: this.lastCallId, settings: this.settings, subtitle: this.situation(), intel: () => this.intel(), subs: () => this.defPack });
    }
    this.screen = 'huddle';
  }

  /**
   * Career games: the coach calls the plays (and the defense), or the other team's drive is simulated.
   * Returns false when you call your own plays: the normal huddle takes over.
   */
  private careerHuddle(cg: CareerGameSetup): boolean {
    const m = this.match, d = m.drive;
    if (this.onOffense) {
      if (!cg.coachCalls) return false;
      if (this.sendOut()) return true;
      const plan = this.plan, call = () => callPlay(d, plan, this.subsAgainst('you'));
      const scripted = cg.script && !d.isTry && plan.tempo === 'usual' ? coachScript(cg.script, d, this.lastPlayId) : null;
      let play = scripted ?? call();
      for (let i = 0; i < 3 && !scripted && play.id === this.lastPlayId; i++) play = call(); // coach mixes it up
      this.play = play;
      this.flipped = false;
      this.lastPlayId = play.id;
      this.setupSnap();
      this.showToast(`${scripted ? 'FROM THE SCRIPT' : { hurry: 'HURRY UP', usual: 'COACH', chew: 'RUN THE CLOCK' }[plan.tempo]}: ${play.name}`, plan.tempo === 'usual' ? C.white : C.yellow);
      return true;
    }
    if (cg.simDefense) { this.simTheirDrive(cg.units, cg.form ?? 0); return true; }
    if (!cg.coachCalls) return false;
    if (this.sendOut()) return true;
    this.defCall = null; // the coordinator's call; you play the MIKE
    this.setupSnap();
    return true;
  }

  /** The coach's script for the play selection: which plays, which are sharp, which one he'd call now. */
  private scriptCards(): MenuOptions['script'] {
    const s = this.careerGame?.script, d = this.match.drive;
    if (!s) return undefined;
    return { cards: s.plays.map((p, i) => ({ id: p.id, note: s.used[i] ? 'Called' : whenText(s, i), sharp: s.sharp[i] })), next: d.isTry || planFor(d, this.match.clockFor('you')).tempo === 'hurry' ? -1 : nextOn(s, d) };
  }
  /** Where the play you're running is on this week's script, -1 if it isn't. */
  private get onScript(): number { const s = this.careerGame?.script; return s && !this.practice && this.onOffense ? s.plays.findIndex((p) => p.id === this.play.id) : -1; }
  private get isSharp(): boolean { const i = this.onScript; return i >= 0 && this.careerGame!.script!.sharp[i]; }

  /** The other team's drive, simulated (you only play offense): what came of it goes on the banner. */
  private simTheirDrive(units: Record<Side, Units>, form: number): void {
    const m = this.match, before = m.score.cpu, had = m.timeouts.you, half = m.quarter;
    // a simulated opponent drive: a run-heavy high school offense (the clock keeps running) against your
    // whole defense, so it scores at a football rate, not the arcade passing rate of a played drive
    const u = { you: { ...units.you, def: units.you.def + SIM_DEF.bonus }, cpu: { ...units.cpu, off: units.cpu.off + form } };
    const log: PlayLine[] = [], names = { ...m.names };
    const r = simDrive(m, u, { runoff: SIM_DEF.runoff, log });
    const name = m.names.cpu;
    const what = { td: 'TOUCHDOWN', safety: 'SAFETY', fg: 'FIELD GOAL', fgmiss: 'MISSED FG', punt: 'PUNT', int: 'INTERCEPTED!', downs: 'STOPPED ON DOWNS', half: 'END OF HALF', end: 'END OF GAME' }[r.end];
    const good = r.end === 'int' || r.end === 'downs' || r.end === 'fgmiss';
    this.banner = {
      headline: `${name} DRIVE`, color: r.end === 'td' || r.end === 'fg' ? C.red : good ? C.green : C.grey,
      detail: `${what} - ${r.plays} PLAYS ${r.yards} YDS`,
      note: m.score.cpu > before ? `${name} +${m.score.cpu - before}` : m.over ? 'FINAL' : m.quarter === half && m.timeouts.you < had ? `YOU USED ${had - m.timeouts.you === 1 ? 'A TIMEOUT' : `${had - m.timeouts.you} TIMEOUTS`} (${m.timeouts.you} LEFT)` : undefined, kind: 'note',
    };
    this.menu = null;
    this.runoff = 0;
    if (this.showDrives && !this.autoplay && this.settings.drives === 'show') {
      const kits = this.careerGame?.kits, side = (s: Side) => ({ name: this.careerGame?.schools?.[s].name ?? names[s], abbr: names[s], color: kits?.[s].jersey ?? (s === 'you' ? C.blue : C.red) });
      this.drive = new DriveShow({ log, teams: { off: this.cpuTeam, def: this.yourTeam }, them: side('cpu'), you: side('you') });
      if (!this.drive.over) { this.screen = 'drive'; return; }
    }
    this.endDrive();
  }

  /** What came of their drive goes up. */
  private endDrive(): void {
    if (!this.drive?.stays) this.drive = null; // (otherwise the last play stays up under it)
    this.screen = 'banner';
    this.bannerAt = this.clock;
  }

  /** Somebody runs this team's clock for it: the other team's coach, or yours when he calls the plays. */
  private coached(side: Side): boolean { return !this.practice && (side === 'cpu' || this.autoplay || !!this.careerGame?.coachCalls); }

  /** What the clock and the score ask of the team with the ball (if a coach looks after it). */
  private get plan(): Plan { const m = this.match; return this.coached(m.offense) ? planFor(m.drive, m.clockFor(m.offense)) : USUAL; }

  /** The coach lets the play clock run down before the snap. */
  private get chewing(): boolean {
    const m = this.match;
    return m.clockRunning && this.runoff < PLAY_CLOCK - SNAP_AT && this.plan.tempo === 'chew' && (m.score[m.offense] > m.score[m.defense] || m.clock > KICK_AT); // (not past the last kick)
  }

  /** Late in a half a coach stops the clock: to get there in time, or to get the ball back. */
  private timeouts(): void {
    const m = this.match;
    for (const side of [m.defense, m.offense]) {
      if (!this.coached(side) || !wantsTimeout(m.drive, m.clockFor(side), side === m.offense) || !m.timeout(side)) continue;
      this.showToast(`${side === 'you' ? '' : `${m.names.cpu} `}TIMEOUT (${m.timeouts[side]} LEFT)`, side === 'you' ? C.blue : C.red);
    }
  }

  /** Your plays run the other way round: the strong side goes to the wide side of the field, FLIP turns that round. */
  private get mirrored(): boolean { return this.match.drive.ballX > 0.5 !== this.flipped; }

  /** Lines everyone up for the snap with the calls made in the huddle. */
  private setupSnap(keepCall = false): void {
    const d = this.match.drive;
    this.menu = null;
    this.screen = 'play';
    const toField = d.ballX > 0.5; // plays point their strong side to the field (the wide side of a hash)
    if (this.onOffense) {
      // The defense adapts: the more you lean on a play, the more it calls
      // coverages that beat it, and the quicker it jumps it.
      const reps = this.repeats(this.play);
      const vs = this.play.vs, lean = this.runLean, P = this.practice, style = P ? P.o.style : this.careerGame?.script?.style, likes = style ? leanOf(style) : () => 1;
      this.sim.reset(this.play, d.goalY, {
        teams: { off: this.yourTeam, def: this.cpuTeam },
        cpuTeam: 'def', tuning: this.tuning,
        // run a lot and there's an extra man in the box (or a blitz); never run and they sit back
        callBias: reps >= 2 || lean || style ? (c) => likes(c) * (reps >= 2 && beats(vs, c) ? 1 / (1 + reps * 0.8) : 1) * (c.shell === 'two' ? 1 - 0.45 * lean : 1 + 0.45 * lean) : undefined,
        recognition: clamp((reps - 1) / 4, 0, 1),
        tendency: this.tendency(),
        ballX: d.ballX, mirror: this.mirrored,
        call: P?.call ?? (keepCall ? this.sim.call : undefined),
        level: this.subsAgainst('you'), sharp: this.isSharp ? SHARP : 0,
      });
      this.tellSubs('you');
    } else {
      this.sim.reset(callPlay(d, this.plan, this.defLevel()), d.goalY, {
        userDefender: USER_DEFENDER,
        teams: { off: this.cpuTeam, def: this.yourTeam },
        cpuTeam: 'off', tuning: this.tuning,
        call: this.defCall ?? undefined,
        level: this.subsAgainst('cpu'), pack: this.defPack === 'auto' ? undefined : this.defPack,
        ballX: d.ballX, mirror: toField !== (Math.random() < 0.2),
      });
      this.snapAt = this.clock + DEF_PRESNAP;
      if (this.defPack === 'auto') this.tellSubs('cpu');
    }
    this.stage.cut(this.sim);
  }

  /** How many men lighter (-) or heavier (+) than usual the defense goes against this team right now (defense/subs.ts). */
  subsAgainst(side: Side): number {
    const d = this.match.drive;
    return subs({ gains: this.gains[side], down: d.down, toGo: d.toGo, room: 100 - d.ballOn, late: planFor(d, this.match.clockFor(side)).tempo === 'hurry', lean: side === 'you' ? this.runLean : 0 });
  }

  /** The look your defense gives the CPU's play caller: he runs at a light box and throws over a heavy one. */
  private defLevel(): number { return this.defPack === 'auto' ? this.subsAgainst('cpu') : { dime: -1, nickel: 0, base: 0.7, heavy: 1.6 }[this.defPack]; }

  /** Says so when the last few runs make a defense change who's out there. */
  private tellSubs(side: Side): void {
    const t = Math.sign(runTrend(this.gains[side])), was = this.trendWas[side];
    this.trendWas[side] = t;
    if (t === was) return;
    if (side === 'you') this.showToast(t < 0 ? 'THEY STOP THE RUN: EXTRA CORNER IN' : t > 0 ? "YOU'RE RUNNING OVER THEM: EXTRA LINEBACKER IN" : 'THEY GO BACK TO THEIR USUAL DEFENSE', t > 0 ? C.orange : C.yellow);
    else this.showToast(t < 0 ? 'WE STOP THE RUN: EXTRA CORNER IN' : t > 0 ? 'THEY RUN ON US: EXTRA LINEBACKER IN' : 'BACK TO OUR USUAL DEFENSE', t > 0 ? C.orange : C.yellow);
  }

  /** For the huddle: who their defense has out there and why, and who's winning up front. */
  private intel(): Intel {
    const side: Side = this.onOffense ? 'you' : 'cpu', mine = this.onOffense, last = this.gains[side].slice(-6), level = mine || this.defPack === 'auto' ? this.subsAgainst(side) : 0;
    const e = trenches(mine ? this.yourTeam : this.cpuTeam, mine ? this.cpuTeam : this.yourTeam), up = e.line - e.front, good = mine ? up : -up;
    const avg = last.reduce((s, g) => s + g, 0) / Math.max(1, last.length), who = mine ? 'THEY' : 'WE';
    return {
      left: [
        { text: !mine && this.defPack !== 'auto' ? `YOUR PICK: ${this.defPack.toUpperCase()}` : level < 0 ? `${who} ADD A CORNER` : level > 0 ? `${who} ADD A LINEBACKER` : mine ? (this.careerGame?.script ? STYLES[this.careerGame.script.style].short : 'THEIR USUAL DEFENSE') : 'OUR USUAL DEFENSE', color: level && mine ? (level < 0 ? C.green : C.orange) : C.white },
        { text: last.length < 2 ? 'NO RUNS YET' : `LAST ${last.length} RUNS: ${avg.toFixed(1)} YDS`, color: C.grey },
      ],
      right: [
        { text: mine ? `YOUR LINE ${e.line} VS ${e.front}` : `YOUR FRONT ${e.front} VS ${e.line}`, color: C.white },
        { text: good >= 5 ? 'YOU WIN UP FRONT' : good >= 2 ? 'AN EDGE UP FRONT' : good > -2 ? 'EVEN UP FRONT' : good > -5 ? 'THEY HAVE AN EDGE' : 'THEY WIN UP FRONT', color: good >= 2 ? C.green : good > -2 ? C.grey : C.orange },
      ],
    };
  }

  /** The CPU or your coach sends somebody else out: a punt, a kick, a knee (true), or runs a play (false). */
  private sendOut(): boolean {
    const m = this.match, q = m.quarter;
    const call = decide(m.drive, m.clockFor(m.offense));
    if (call === 'punt') { this.showPunt(); return true; }
    if (call === 'fg') { this.showFieldGoal(); return true; }
    if (call === 'kneel') { this.showResult(m.kneel(), q); return true; }
    return false;
  }

  /** At the line with the last seconds running: no time for the play any more, the kicker comes out (true). */
  private kickNow(): boolean {
    const m = this.match;
    if (this.screen !== 'play' || !m.clockRunning || m.clock > KICK_AT || !this.coached(m.offense) || !lastKick(m.drive, m.clockFor(m.offense))) return false;
    this.showFieldGoal();
    return true;
  }

  /** You snap it while the coach is still running the clock down: the rest goes at once. False if that ended the quarter (or it's time to kick). */
  private windDown(): boolean {
    if (!this.chewing) return true;
    const m = this.match, rest = PLAY_CLOCK - SNAP_AT - this.runoff, step = m.score[m.offense] > m.score[m.defense] ? rest : Math.min(rest, m.clock - KICK_AT + 0.1);
    this.runoff += step;
    const ev = m.tickBetween(step);
    if (ev === 'warning') this.showToast('TWO-MINUTE WARNING');
    if (ev === 'quarter') { this.quarterEndedBetweenPlays(); return false; }
    return !this.kickNow();
  }

  /** A field goal try (simulated). */
  private showFieldGoal(): void { const q = this.match.quarter; this.showResult(this.match.fieldGoal(), q); }

  private showPunt(): void { const q = this.match.quarter; this.showResult(this.match.punt(), q); }

  /** A kick's (or a try's) result. If you kick off next, the kickoff choice comes with it. */
  private showResult(b: Banner, q: number): void {
    const m = this.match;
    if (m.over) b.note = 'FINAL';
    else if (m.quarter !== q) b.note = m.ot && q === 4 ? 'TIED: OVERTIME!' : q === 2 ? 'HALFTIME' : `END OF Q${q}`;
    this.menu = null;
    this.runoff = 0;
    if (m.kickoffBy === 'you' && m.asks?.('you')) { this.showKickChoice(b); return; }
    this.banner = { ...b, kind: 'punt' };
    this.screen = 'banner';
    this.bannerAt = this.clock;
  }

  /** Your kickoff: KICK DEEP or ONSIDE (deep if you wait). prev: the result that led to it (the try, a safety). */
  private showKickChoice(prev?: Banner): void {
    const m = this.match;
    this.menu = null;
    this.banner = {
      headline: prev?.headline ?? 'KICKOFF', color: prev?.color ?? C.white,
      detail: prev ? prev.detail : `${m.names.you} ${m.score.you} - ${m.names.cpu} ${m.score.cpu}`,
      note: prev?.note ?? undefined, kind: 'kick',
    };
    this.screen = 'banner';
    this.bannerAt = this.clock;
  }

  /** The kickoff buttons on the kick banner. */
  get kickButtons(): { deep: Rect; onside: Rect } {
    const mid = this.view.w / 2, y = 86;
    return { deep: { x: mid - 68, y, w: 64, h: 16 }, onside: { x: mid + 4, y, w: 64, h: 16 } };
  }

  /** Kicks off (your choice). */
  kick(onside: boolean): void {
    const m = this.match;
    if (!m.kickoffBy) { this.afterBanner(); return; }
    const q = m.quarter, b = m.kickoff(onside);
    this.showResult(b, q);
    if (this.banner?.kind === 'kick') this.banner.kind = 'punt'; // (a return TD's try comes in the huddle)
  }

  /** Pick a play from code (tests) or the huddle. */
  pickPlay(play: Play): void {
    this.play = play;
    this.lastPlayId = play.id;
    if (this.onOffense && (this.screen === 'huddle' || (this.screen === 'play' && this.sim.phase === 'presnap'))) this.setupSnap();
  }

  private huddleAction(a: MenuAction): void {
    if (!a) return;
    if (this.practice) { this.practiceAction(this.practice, a); return; }
    switch (a.type) {
      case 'pick': this.pickPlay(a.play); break;
      case 'pickCall': this.defCall = a.call; this.lastCallId = a.call.id; this.setupSnap(); break;
      case 'auto': this.defCall = null; this.setupSnap(); break;
      case 'subs': { const l = ['auto', ...PACKS] as const; this.defPack = l[(l.indexOf(this.defPack) + 1) % l.length]; break; }
      case 'same':
        if (this.onOffense) { const p = PLAYS.find((x) => x.id === this.lastPlayId); if (p) this.pickPlay(p); }
        else this.setupSnap(); // keeps the last defensive call
        break;
      case 'flip': this.flipped = !this.flipped; break;
      case 'punt': this.showPunt(); break;
      case 'fg': this.showFieldGoal(); break;
      case 'xp': { const q = this.match.quarter; this.showResult(this.match.kickExtraPoint(), q); break; }
    }
  }

  // ---------- input ----------

  /** Where the ball would land (world coordinates) for the current drag, or null if the drag is too small. */
  target(): Vec | null {
    if (!this.drag) return null;
    const { start, cur } = this.drag;
    const qb = this.sim.qb;
    let t: Vec;
    if (this.mode === 'pull') {
      const dx = start.x - cur.x, dy = start.y - cur.y; // screen px
      if (Math.hypot(dx, dy) < 5) return null;
      // it goes the way your finger points on the screen (the field is seen at an angle), as far as you pull
      const at = this.stage.project(qb), len = Math.hypot(dx, dy), g = this.stage.ground({ x: at.x + (dx / len) * 10, y: at.y + (dy / len) * 10 }), n = dist(g, qb) || 1;
      t = { x: qb.x + ((g.x - qb.x) / n) * len * PULL_POWER, y: qb.y + ((g.y - qb.y) / n) * len * PULL_POWER };
    } else {
      t = this.stage.ground({ x: cur.x, y: cur.y - AIM_OFFSET }); // just above the finger
      if (dist(t, qb) < 12) return null;
    }
    const d = dist(t, qb);
    const max = this.sim.maxThrow; // your QB's arm
    if (d > max) {
      t.x = qb.x + ((t.x - qb.x) / d) * max;
      t.y = qb.y + ((t.y - qb.y) / d) * max;
    }
    t.x = clamp(t.x, FIELD_LEFT, FIELD_RIGHT);
    return t;
  }

  private canTimeout(): boolean {
    const live = this.sim.phase === 'live' || this.sim.phase === 'air' || this.sim.phase === 'run';
    return !(this.screen === 'play' && live) && this.screen !== 'final' && this.match.timeouts.you > 0;
  }

  /**
   * What a touch would land on (main.ts): when this changes, touches wait for a
   * moment, so the second half of a double tap doesn't press something on a page
   * you haven't seen yet. null: a play is going on, every touch counts at once.
   */
  get page(): string | null {
    if (this.rosterView) return `team${this.rosterView.confirmNew}`;
    if (this.screen === 'career') return this.careerScreens?.at ?? 'career';
    if (this.menu?.showSettings) return 'settings';
    if (this.pauseOpen) return `pause${this.confirmRestart}${this.confirmSim}`;
    if (this.screen === 'play') return this.onOffense && this.sim.phase === 'presnap' ? 'line' : null;
    return this.screen === 'title' ? `title${this.menu?.pickLevel}` : this.screen === 'huddle' ? `huddle${this.menu?.side}` : this.screen;
  }
  /** One of the pages that are a Book (the career, TEAM) is open. */
  get onBook(): boolean { return !!this.rosterView || this.screen === 'career'; }

  pointerDown(p: Vec): void {
    if (this.screen === 'career' && this.careerScreens && !this.rosterView) { this.careerScreens.down(p); return; } // (a touch counts when the finger lifts: a drag scrolls the page)
    if (this.rosterView) { this.rosterView.down(this.onPage(p)); return; } // the TEAM screen
    if (this.screen === 'intro') { this.intro?.skip(); return; } // tap to skip the pregame show
    if (this.screen === 'halftime') { if (this.clock - this.halftimeAt > 1) this.startHuddle(); return; } // on to the second half
    if (this.screen === 'drive') { this.drive?.tap(p, this.view); return; }
    if (this.screen === 'title' && this.menu) {
      const a = this.menu.tap(p, this.view);
      if (a?.type === 'settings') this.applySettings();
      if (a?.type === 'log') this.copyLog();
      if (a?.type === 'team') this.openRoster('title');
      if (a?.type === 'start') { this.applySettings(); this.level = a.level; this.newGame(); }
      if (a?.type === 'practice') { this.applySettings(); this.startPractice({ onDone: () => this.showTitle() }); }
      if (a?.type === 'career') { this.applySettings(); this.onCareer?.(); }
      return;
    }
    // settings opened from the pause menu
    if (this.menu?.showSettings) {
      const a = this.menu.tap(p, this.view);
      if (a?.type === 'settings') this.applySettings();
      if (a?.type === 'log') this.copyLog();
      if (a?.type === 'flag') this.log.flag();
      if (a?.type === 'close') { this.menu = this.huddleMenu; this.huddleMenu = null; }
      return;
    }
    if (this.pauseOpen) { this.pauseTap(p); return; }
    if (this.screen !== 'final' && hit(this.pauseButton, p)) { this.pauseOpen = true; this.confirmRestart = false; return; }

    const flag = this.flagButton;
    if (flag && hit(flag, p)) { if (!this.log.last?.flag) { this.log.flag(); this.showToast('FLAGGED! COPY THE LOG IN SETTINGS', C.orange); } return; } // (on the result the button turning orange says it: a toast would cover why it was incomplete)

    if (this.screen === 'huddle' && this.menu) { this.huddleAction(this.menu.tap(p, this.view)); return; }
    if (this.screen === 'final') { if (this.careerGame && !this.careerGame.exhibition) this.finishCareerGame(); else this.newGame(); return; }
    if (this.screen === 'banner') {
      if (this.banner?.kind === 'kick') { const k = this.kickButtons; if (hit(k.deep, p)) this.kick(false); else if (hit(k.onside, p)) this.kick(true); return; }
      this.afterBanner();
      return;
    }

    const phase = this.sim.phase;
    if (!this.onOffense) { this.stick = { origin: p, cur: p }; return; } // defense: joystick anywhere
    if (phase === 'run' || phase === 'air') { this.stick = { origin: p, cur: p }; this.touchedAt = this.clock; return; } // your man with the ball: drag to steer him, tap or flick for a move

    const change = this.playsButton;
    if (change && hit(change, p)) { const f = this.flipped; if (this.practice) this.practice.choosing = true; this.startHuddle(); this.flipped = f; return; } // back to the huddle to change the call
    // One touch does it all: the touch snaps the ball and starts the aim.
    if (phase === 'presnap') { if (!this.windDown()) return; this.snap(); }
    if (this.sim.phase === 'live' && this.play.run === 'hand') { this.stick = { origin: p, cur: p }; this.touchedAt = -9; } // a handoff: nothing to throw, the same finger steers the back once he has it
    else if (this.sim.phase === 'live') this.drag = { start: p, cur: p };
  }

  /** SETTINGS during a game: only what makes a difference in this one, over the field so you see what the camera does. */
  private openSettings(): void {
    const simmed = this.careerGame ? this.careerGame.simDefense : this.settings.defense === 'sim';
    this.huddleMenu = this.menu;
    this.pauseOpen = false;
    this.menu = new Menu({
      kind: 'offense', selectedId: null, settings: this.settings, settingsOnly: true,
      rows: ['camera', 'aim', 'speed', ...(simmed && !this.practice ? ['drives' as const] : []), ...(this.inCareer ? [] : ['difficulty' as const])],
      flag: () => (!this.log.last ? null : this.log.last.flag ? 'set' : 'can'),
    });
    if (this.screen !== 'huddle' && !this.drive) return;
    // nobody's lined up between plays: your next snap, to have something to look at (the real one is set up after the huddle)
    const d = this.match.drive, mine = this.onOffense;
    this.sim.reset(this.play, d.goalY, { teams: mine ? { off: this.yourTeam, def: this.cpuTeam } : { off: this.cpuTeam, def: this.yourTeam }, ballX: d.ballX, mirror: this.mirrored });
    this.stage.cut(this.sim);
  }

  private pauseTap(p: Vec): void {
    const b = this.pauseButtons;
    if (this.practice) { // resume, settings, team, leave
      if (hit(b.resume, p)) this.pauseOpen = false;
      else if (hit(b.timeout, p)) this.openSettings();
      else if (hit(b.settings, p)) this.openRoster('pause');
      else if (hit(b.team, p)) this.leavePractice();
      return;
    }
    if (hit(b.resume, p)) this.pauseOpen = false;
    else if (hit(b.timeout, p) && this.canTimeout()) {
      this.match.timeout('you');
      this.runoff = 0;
      this.showToast(`TIMEOUT (${this.match.timeouts.you} LEFT)`, C.blue);
      this.pauseOpen = false;
    } else if (hit(b.settings, p)) {
      this.openSettings();
    } else if (this.inCareer && hit(b.restart, p)) { // career: simulate the rest of the game
      if (this.confirmSim) this.simRestOfCareerGame();
      else this.confirmSim = true;
    } else if (hit(b.restart, p)) {
      if (this.confirmRestart) this.newGame();
      else this.confirmRestart = true;
    } else if (hit(b.title, p) && !this.inCareer) this.showTitle();
    else if (hit(b.team, p)) this.openRoster('pause');
  }

  /** A point on the page between the notch and the other side. */
  private onPage(p: Vec): Vec { return { x: p.x - this.view.left, y: p.y }; }

  pointerMove(p: Vec): void {
    if (this.rosterView) { this.rosterView.move(this.onPage(p)); return; }
    if (this.screen === 'career') { this.careerScreens?.move(p); return; }
    if (this.drag) this.drag.cur = p;
    if (this.stick) this.stick.cur = p;
  }

  pointerUp(p: Vec): void {
    const R = this.rosterView;
    if (R) { // the TEAM screen
      R.up(this.onPage(p), pageView(this.view));
      if (R.asked === 'new') { this.team = makeRoster('YOU'); saveRoster(this.team); R.team = this.team; }
      if (R.asked === 'back') { this.rosterView = null; if (this.rosterFrom === 'pause') this.pauseOpen = true; }
      R.asked = null;
      return;
    }
    if (this.screen === 'career') { this.careerScreens?.up(p, this.view); return; }
    const st = this.stick;
    this.stick = null;
    if (st && this.onOffense && this.clock - this.touchedAt < FLICK_SECS) { // a tap: his best move; a flick: juke that way, up: through or over him, down: spin
      const dx = p.x - st.origin.x, dy = p.y - st.origin.y, far = Math.hypot(dx, dy) > FLICK, side = Math.sign(dx);
      this.wantMove = { ask: !far ? 'best' : Math.abs(dx) > Math.abs(dy) ? 'juke' : dy < 0 ? 'power' : 'spin', side: far && Math.abs(dx) > Math.abs(dy) * 0.5 ? side : 0, at: this.clock };
    }
    if (!this.drag) return;
    this.drag.cur = p;
    const to = this.target();
    this.drag = null;
    if (!to) return;
    if (this.isScramble(to)) { this.scramble(); return; } // thrown straight back: tuck it and run
    if (!this.sim.canThrow) this.queuedThrow = to; // goes out as soon as he has the ball (and is done faking)
    else this.sim.throwTo(to);
  }

  /** How much the defense expects a run: -1 (you never do) .. +1 (all the time). About one in three is what it takes for granted. */
  get runLean(): number {
    const r = this.runs;
    return r.length < 4 ? 0 : clamp((r.filter((x) => x).length / r.length - 0.33) / 0.33, -1, 1) * Math.min(1, r.length / 8);
  }

  /** What the defense has seen from your last throws and runs (needs 4 throws to read anything into them). */
  tendency(): Tendency | undefined {
    const t = this.throws, run = this.runLean;
    if (t.length < 4) return run ? { short: 0, focus: null, focusShare: 0, run } : undefined;
    const short = t.filter((x) => x.depth <= 6).length / t.length;
    const last = t.slice(-6), count = new Map<string, number>();
    for (const x of last) if (x.who) count.set(x.who, (count.get(x.who) ?? 0) + 1);
    let focus: string | null = null, n = 0;
    for (const [k, v] of count) if (v > n) { focus = k; n = v; }
    return { short, focus, focusShare: n / last.length, run };
  }

  /** A "throw" aimed almost straight behind the QB means scramble (nobody is back there to throw to). */
  isScramble(to: Vec): boolean {
    const qb = this.sim.qb, back = to.y - qb.y;
    return back > 3 * YD && Math.abs(to.x - qb.x) < back; // within 45 degrees of straight back
  }

  /** Tuck it and run: drag anywhere to steer him (let go and he runs on his own). */
  scramble(): void {
    if (this.sim.phase !== 'live') return;
    this.queuedThrow = null;
    if (!this.sim.canThrow) { this.queuedScramble = true; return; } // he takes off as soon as he has the ball
    this.sim.keep();
    this.showToast('SCRAMBLE! DRAG TO STEER', C.yellow);
  }

  private snap(): void {
    this.sim.snap();
    this.runoff = 0;
    const on = this.onScript;
    if (on >= 0) this.careerGame!.script!.used[on]++;
    if (this.onOffense && !this.practice) { this.history = [...this.history, this.play.id].slice(-8); this.runs = [...this.runs, this.play.run === 'hand'].slice(-10); }
    if (!this.onOffense) this.cpuQb = new CpuQb(this.sim, this.tuning.qbPicky);
    else if (this.autoplay) this.cpuQb = new CpuQb(this.sim);
  }

  /** Career: leave the field; the rest of the game is simulated. */
  simRestOfCareerGame(): void {
    const cg = this.careerGame;
    if (!cg) return;
    const stint = { ...this.match.stats.you };
    this.finishCareerGame(stint);
  }

  private afterBanner(): void {
    const m = this.match, cg = this.careerGame;
    if (m.over) { this.screen = 'final'; this.banner = null; return; }
    if ((cg ? cg.crowd && !cg.endAtHalf : this.introEnabled) && !this.halfShown && m.quarter >= 3 && !m.ot) { // the halftime show
      this.half = null;
      this.halfShown = true;
      this.screen = 'halftime';
      this.banner = null;
      this.halftimeAt = this.clock;
      return;
    }
    this.startHuddle();
  }

  // ---------- loop ----------

  update(dt: number): void {
    this.clock += dt;
    if (this.screen === 'intro') {
      if (this.intro && !this.paused) this.intro.update(dt * SPEED_FACTOR[this.settings.speed]);
      if (!this.intro || this.intro.done) this.endIntro();
      return;
    }
    if (this.screen === 'drive') { if (!this.paused) this.drive?.update(dt); if (!this.drive || this.drive.over) this.endDrive(); return; }
    if (this.paused || this.pauseOpen || this.rosterView || (this.screen !== 'title' && this.menu?.showSettings)) return;
    if (this.screen === 'final' || this.screen === 'title' || this.screen === 'career') return;
    const sim = this.sim;

    // Between plays the clock keeps running (if it's running), up to the play clock.
    const between = this.screen === 'huddle' || this.screen === 'banner' || (this.screen === 'play' && sim.phase === 'presnap');
    if (between && this.match.clockRunning && this.runoff < PLAY_CLOCK) {
      const secs = this.bannerSecs, rate = this.screen === 'banner' ? (secs === HURRY_TIME ? HURRY_COST : BETWEEN_RATE * RESULT_TIME) / secs // (a short look at the result costs as much of the clock as a long one, except in a hurry)
        : this.screen === 'play' && this.chewing ? CHEW_RATE : BETWEEN_RATE;
      const step = Math.min(dt * rate, PLAY_CLOCK - this.runoff);
      this.runoff += step;
      const ev = this.match.tickBetween(step);
      if (ev === 'warning') this.showToast('TWO-MINUTE WARNING');
      if (ev === 'quarter') this.quarterEndedBetweenPlays();
      if (this.kickNow()) return;
    }

    if (this.screen === 'halftime') { if (this.clock - this.halftimeAt > HALFTIME_SECS) this.startHuddle(); return; }
    if (this.screen === 'banner') {
      if (this.banner?.kind === 'kick') { if (this.clock - this.bannerAt > RESULT_TIME * 3) this.kick(false); } // waited: kick it deep
      else if (this.clock - this.bannerAt > this.bannerSecs) this.afterBanner();
      return;
    }
    if (this.screen !== 'play') return;

    if (sim.phase === 'presnap') {
      if (!this.onOffense && this.clock >= this.snapAt && !this.chewing) this.snap();
      if (this.onOffense && this.autoplay && !this.chewing) this.snap();
    }

    // your linebacker follows the joystick
    if (this.stick) {
      const dx = this.stick.cur.x - this.stick.origin.x, dy = this.stick.cur.y - this.stick.origin.y;
      const len = Math.hypot(dx, dy);
      const mag = len < 3 ? 0 : Math.min(1, len / STICK_RANGE);
      sim.userMove = len ? { x: (dx / len) * mag, y: (dy / len) * mag } : { x: 0, y: 0 };
    } else sim.userMove = { x: 0, y: 0 };
    sim.userControl = !!this.stick; // let go and he plays his assignment

    if (this.wantMove && sim.phase === 'run') { if (sim.move(this.wantMove.ask, this.wantMove.side) || this.clock - this.wantMove.at > 0.35) this.wantMove = null; }
    else if (this.wantMove && this.clock - this.wantMove.at > 0.35) this.wantMove = null;

    const wasDone = sim.phase === 'done', hit = sim.hit, had = sim.handed;
    this.hitStop -= dt;
    sim.update(this.hitStop > 0 ? dt * 0.15 : dt);
    if (sim.beat !== this.lastBeat) { // somebody got beaten
      this.lastBeat = sim.beat;
      if (sim.beat && (sim.beat.kind === 'truck' || sim.beat.kind === 'pancake' || sim.beat.kind === 'hurdle')) this.hitStop = 0.07;
      if (sim.beat && this.onOffense) this.showToast(BEAT[sim.beat.kind], C.yellow);
    }
    if (sim.hit === 'big' && hit !== 'big') this.hitStop = 0.09;
    if (sim.handed && !had && !this.onOffense) this.showToast('RUN!', C.orange);
    if (this.cpuQb && sim.phase === 'live') {
      const to = this.cpuQb.update(sim);
      if (to) sim.throwTo(to);
    }
    if (this.queuedThrow && sim.canThrow) { sim.throwTo(this.queuedThrow); this.queuedThrow = null; }
    if (this.queuedScramble && sim.canThrow) { this.queuedScramble = false; this.scramble(); }
    // your QB took off (a draw) with your finger still down: that drag steers him now
    if (sim.phase === 'run' && sim.carrier === sim.qb && this.drag && this.onOffense) { this.stick = { origin: this.drag.cur, cur: this.drag.cur }; this.drag = null; }
    if (sim.phase !== 'live') { this.drag = null; this.queuedThrow = null; this.queuedScramble = false; } // sacked mid-drag
    if (!wasDone && sim.phase === 'done') {
      const q = this.match.quarter;
      const offenseBefore = this.match.offense;
      const spot = this.spotAfter(sim);
      if (this.onOffense && !this.practice && sim.ball && sim.result !== 'run' && sim.result !== 'sack') { // what the defense remembers about your throws
        this.throws = [...this.throws, { who: sim.target?.id ?? null, depth: (LOS_Y - sim.ball.aim.y) / YD }].slice(-8);
      }
      if (this.isSharp && !this.match.drive.isTry) { const t = this.careerGame!.script!.tally; t.n++; t.yds += sim.result === 'inc' || sim.result === 'int' ? 0 : Math.round((LOS_Y - sim.spotY) / YD); t.td += sim.touchdown && sim.result !== 'int' ? 1 : 0; }
      const b = this.match.afterPlay(rawFromSim(sim), this.practice ? 0 : sim.t / CLOCK_SCALE);
      if (sim.handed && !this.practice) { const side: Side = this.onOffense ? 'you' : 'cpu'; this.gains[side] = [...this.gains[side], (LOS_Y - sim.spotY) / YD].slice(-8); }
      if (b.headline === 'TACKLE FOR LOSS!' && sim.tackler) { const n = jerseyOf(sim.tackler.pl); b.detail = `${b.detail} - ${sim.tackler.user ? 'YOU GOT HIM' : n ? `#${n} IN THE BACKFIELD` : 'IN THE BACKFIELD'}`; }
      // next snap: where the play ended (on the hash if it ended outside it); the middle after a change of possession,
      // except an interception or turnover on downs, spotted from the other side's view
      const halftime = q === 2 && this.match.quarter === 3;
      if (!halftime && !this.match.ot) { // (overtime possessions start in the middle)
        if (this.match.offense === offenseBefore) this.match.drive.ballX = spot;
        else if (sim.result === 'int' || b.headline === 'TURNOVER ON DOWNS') this.match.drive.ballX = -spot; // their view is flipped
        // (after a touchdown the new drive starts in the middle)
      }
      if (sim.miss && b.headline === 'INCOMPLETE') b.detail = sim.miss.text; // why, so you know what to fix
      const how = sim.result === 'catch' || sim.result === 'int' ? howCaught(sim) : null;
      if (how && (b.headline === 'CATCH!' || b.headline === 'CAUGHT')) b.headline = `${how}!`; // a catch worth talking about
      else if (how && (sim.touchdown || sim.result === 'int')) b.detail = `${how} - ${b.detail}`;
      if (sim.phase === 'done' && this.onOffense) this.hintRuns -= sim.runT > 0.3 ? 1 : 0;
      if (sim.broken > 1 && !b.note && (sim.result === 'catch' || sim.result === 'run')) b.detail = `${b.detail} - BROKE ${sim.broken} TACKLES`;
      if (sim.hit === 'big' && b.headline === 'CATCH!') b.headline = 'BIG HIT!';
      if (this.match.drive.isTry) this.match.drive.ballX = 0; // the try is snapped from the middle
      if (this.practice) { const w = this.practice.after(sim.result!, (LOS_Y - sim.spotY) / YD, sim.touchdown); b.note = w?.text; b.headline = b.headline.replace('TURNOVER ON DOWNS', 'SHORT'); this.practice.place(); }
      else if (this.match.over) b.note = 'FINAL';
      else if (this.match.quarter !== q) b.note = this.match.ot ? 'TIED: OVERTIME!' : q === 2 ? 'HALFTIME' : `END OF Q${q}`;
      this.runoff = 0;
      if (this.match.kickoffBy === 'you' && this.match.asks?.('you')) this.showKickChoice(b); // your kickoff after a try or a safety
      else {
        this.banner = { ...b, kind: 'play' };
        this.screen = 'banner';
        this.bannerAt = this.clock;
        this.timeouts(); // (right after the whistle)
      }
    }

  }

  /** How long the result stays up: an ordinary play gets out of the way. */
  private get bannerSecs(): number {
    const b = this.banner, s = this.sim, big = s.touchdown || s.result === 'int' || s.result === 'sack' || !!b?.note || this.match.over || this.match.clock <= 0;
    if (this.practice) return b?.note ? 1.9 : PLAY_TIME;
    return b?.kind === 'play' && !big && b.headline !== 'TURNOVER ON DOWNS' ? (this.plan.tempo === 'hurry' ? HURRY_TIME : PLAY_TIME) : RESULT_TIME;
  }

  /** Where (across the field) the next snap goes after this play: the hash rule. */
  private spotAfter(sim: Sim): number {
    let px: number | null = null;
    if (sim.result === 'catch' || sim.result === 'int') px = sim.ball?.carrier?.x ?? null;
    else if (sim.result === 'sack' || sim.result === 'run') px = (sim.result === 'run' && sim.carrier ? sim.carrier : sim.qb).x;
    if (px === null) return this.match.drive.ballX; // incomplete: same spot
    const x = (px - CX) / YD;
    return Math.abs(x) > HASH_YD ? Math.sign(x) * HASH_YD : Math.round(x * 10) / 10;
  }

  /** The clock ran out while you were huddling: end of the quarter (or half, or game). */
  private quarterEndedBetweenPlays(): void {
    const m = this.match;
    const q = m.over ? 4 : m.quarter - 1;
    const headline = m.over ? 'FINAL' : m.ot ? 'OVERTIME' : q === 2 ? 'HALFTIME' : `END OF Q${q}`;
    this.menu = null;
    this.banner = { headline, color: C.yellow, detail: `${m.names.you} ${m.score.you} - ${m.names.cpu} ${m.score.cpu}`, kind: 'note' };
    if (m.ot) this.banner.note = `EACH TEAM GETS IT AT THE 25 - ${m.offense === 'you' ? 'YOU GO' : `${m.names.cpu} GOES`} FIRST`;
    this.screen = 'banner';
    this.bannerAt = this.clock;
    this.runoff = 0;
  }

  // ---------- drawing ----------

  render(ctx: CanvasRenderingContext2D): void {
    if (this.rosterView) { // (in a game the picture is the whole screen: the page goes between the notch and the other side)
      const v = this.view;
      ctx.save(); ctx.translate(v.left, 0); this.rosterView.render(ctx, pageView(v)); ctx.restore();
      return;
    }
    if (this.screen === 'career' && this.careerScreens) { this.careerScreens.render(ctx, this.view); return; }
    if (this.screen === 'title' && this.menu) {
      this.renderTitle(ctx, this.menu);
      return;
    }
    if (this.screen === 'intro' && this.intro) {
      const { theme, zones } = this.shot();
      this.intro.render(ctx, { view: this.view, theme, left: zones.near, right: zones.far, film: (draw) => this.film(draw) });
      return;
    }
    if (this.screen === 'halftime') { this.renderHalftime(ctx); return; }
    if (this.screen === 'drive' && this.drive) { this.renderDrive(ctx, this.drive); return; }
    if (this.menu?.showSettings) { // over the field
      ctx.clearRect(0, 0, this.view.w, this.view.h);
      if (this.fieldCtx) this.stage.draw(this.fieldCtx, { ...this.shot(), players: true });
      this.renderWeather(ctx);
      this.menu.render(ctx, this.view);
      return;
    }
    if (this.screen === 'huddle' && this.menu) {
      this.menu.render(ctx, this.view);
      this.renderPauseButton(ctx);
      this.renderFlag(ctx);
      this.renderToast(ctx);
      if (this.pauseOpen) this.renderPause(ctx);
      return;
    }
    ctx.clearRect(0, 0, this.view.w, this.view.h); // the field shows through from its own canvas
    if (this.screen === 'banner' && this.drive) this.drawDrive(this.drive);
    else if (this.fieldCtx) this.stage.draw(this.fieldCtx, this.shot());
    this.renderDrag(ctx);
    this.renderWeather(ctx);
    if (!this.pauseOpen) { // (it would show through the pause menu)
      this.renderHud(ctx);
      this.renderStick(ctx);
      this.renderToast(ctx);
      this.renderCard(ctx);
    }
    if (this.screen === 'final') this.renderFinal(ctx);
    if (this.pauseOpen) this.renderPause(ctx);
  }

  /** Their drive from beside the field. */
  private renderDrive(ctx: CanvasRenderingContext2D, show: DriveShow): void {
    ctx.clearRect(0, 0, this.view.w, this.view.h);
    this.drawDrive(show);
    this.renderWeather(ctx);
    show.render(ctx, this.view, this.clock);
  }
  private drawDrive(show: DriveShow): void {
    const { line, sim } = show, base = this.shot(), a = show.acting;
    this.film((side, field) => {
      side.way = -1; // (your end zone is the one on the left)
      if (sim && this.driveSim !== sim) { this.driveSim = sim; side.cut(sim); }
      side.draw(field, {
        ...base, clock: this.clock * PACE, sim: sim ?? this.sim, players: !!sim, onOffense: false, ballOn: line.ballOn, lineToGain: line.ballOn + line.toGo, still: this.paused, windup: !!a?.qb?.windup, aim: null, eyes: null, party: false,
        hype: a?.done ? (line.td ? 0.75 : 0.5) : a && a.secs > 0.8 ? 0.35 : 0.12,
      });
    }, sim !== this.driveSim);
  }
  /** A picture from the sideline camera on the field's canvas. A phone that needs too long for it gets a steady 30 a second. */
  film(draw: (side: Sideline, field: CanvasRenderingContext2D) => void, cut = false): void {
    if (!this.fieldCtx || (this.filmMs > 11.5 && (this.filmSkip = !this.filmSkip) && !cut)) return;
    const t0 = performance.now();
    this.sideline.size(this.stage.W, this.stage.H, this.stage.unit);
    this.sideline.sparing = this.stage.sparing;
    draw(this.sideline, this.fieldCtx);
    this.filmMs += (performance.now() - t0 - this.filmMs) / 60;
  }

  /** The title: two colleges are playing behind it. */
  private renderTitle(ctx: CanvasRenderingContext2D, menu: Menu): void {
    const v = this.view, dt = clamp(this.clock - this.titleAt, 0, 0.05);
    this.titleAt = this.clock;
    if (this.showTitleGame && !menu.showSettings) {
      this.title ??= (() => {
        const g = exhibitionSetup('college', 120, 0, false, () => undefined), k = g.kits!;
        const zone = (s: Side) => ({ name: g.schools![s].name, color: zoneColor(k[s]) }), light = (['sunset', 'night', 'day'] as const)[Math.floor(Math.random() * 3)];
        return new TitleShow({ teams: { off: g.you, def: g.opp }, kits: { off: k.you, def: k.cpu }, theme: makeTheme({ ...g.crowd!, big: true }, light, false), own: zone('you'), goal: zone('cpu') });
      })();
      this.title.update(dt);
      this.film((side, field) => this.title!.draw(side, field, v, this.clock));
    }
    ctx.clearRect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below);
    menu.render(ctx, v, this.showTitleGame ? this.title?.dark ?? 1 : null);
  }

  /** Both teams' numbers for the stats card. */
  private boxScore(): BoxScore {
    const m = this.match, kits = this.careerGame?.kits;
    return { names: { ...m.names }, chips: { you: kits ? [kits.you.jersey, kits.you.trim] : ['#2f7fe8', '#ffffff'], cpu: kits ? [kits.cpu.jersey, kits.cpu.trim] : ['#e2463f', '#ffd98a'] }, score: m.score, stats: m.stats };
  }

  /** The halftime show: the home band and the cheer squad, then the first half's stats. Tap to go on. */
  private renderHalftime(ctx: CanvasRenderingContext2D): void {
    const cc = this.careerGame?.crowd, kits = this.careerGame?.kits, home: Side = this.careerGame?.schools && cc?.homeName === this.careerGame.schools.cpu.mascot ? 'cpu' : 'you';
    this.half ??= new Halftime({ band: cc?.homeName ?? 'PIXEL BOWL', colors: cc?.home ?? [C.blue, '#ffffff'], kit: kits?.[home] ?? 'blue', big: !!cc?.big, ...this.boxScore() });
    const { theme, zones } = this.shot();
    this.half.render(ctx, { view: this.view, theme, left: zones.near, right: zones.far, film: (draw) => this.film(draw) }, this.clock - this.halftimeAt);
  }

  private cardEnd = 60; // where that card or the result ends (a toast goes under it)
  /** Career games: who's who as you take the field (both schools, which one is you), the storyline and the weather. */
  private renderCard(ctx: CanvasRenderingContext2D): void {
    const cg = this.careerGame;
    if (!cg?.schools || !cg.kits || this.practice || this.screen !== 'play') return;
    if (this.cardAt === null) this.cardAt = this.clock;
    const t = this.clock - this.cardAt;
    if (t > 4.5) return;
    const story = cg.card?.story, sky = cg.card?.weather, lines = [story, sky].filter((q): q is string => !!q), h = 31 + lines.length * 9;
    const N = { size: 7, face: 'show' as const }, name = (q: Side) => `${cg.schools![q].name} ${cg.schools![q].mascot}`;
    const { x: x0, y: y0, w } = this.topSpot(Math.max(widthOf(name('you'), N), widthOf(name('cpu'), N)) + 46), fade = t > 3.8 ? Math.max(0, (4.5 - t) / 0.7) : 1;
    ctx.globalAlpha = fade;
    fill(ctx, rect(x0, y0, w, h), PLATE);
    this.cardEnd = y0 + h;
    (['you', 'cpu'] as const).forEach((side, i) => {
      const k = cg.kits![side], y = y0 + i * 14;
      fill(ctx, rect(x0, y, w, 13.5), k.jersey);
      write(ctx, name(side), x0 + 8, y + 3.4, { ...N, color: inkOn(k.jersey), max: w - 36 });
      if (side === 'you') write(ctx, 'You', x0 + w - 7, y + 4.2, { face: 'bold', align: 'right', color: inkOn(k.jersey) });
    });
    lines.forEach((q, i) => write(ctx, nice(q), x0 + w / 2, y0 + 32 + i * 9, { align: 'center', color: i === 0 && /RIVAL/.test(q) ? C.orange : i === 0 && story ? C.yellow : C.grey, max: w - 8 }));
    ctx.globalAlpha = 1;
  }

  /** Career games: rain, snow or fog over the field. */
  private renderWeather(ctx: CanvasRenderingContext2D): void {
    const sky = this.careerGame?.weather?.sky;
    if (!sky || sky === 'CLEAR' || sky === 'CLOUDY' || sky === 'WIND') return;
    const v = this.view, t = this.clock;
    if (sky === 'FOG') { ctx.fillStyle = 'rgba(194,195,199,0.16)'; ctx.fillRect(0, 0, v.w, v.h); return; }
    const snow = sky === 'SNOW', n = snow ? 50 : 60;
    ctx.fillStyle = snow ? 'rgba(255,241,232,0.8)' : 'rgba(170,190,220,0.55)';
    for (let i = 0; i < n; i++) {
      const sp = snow ? 18 + (i % 5) * 4 : 170 + (i % 7) * 12;
      const x = (((i * 73.3 + (snow ? Math.sin(t + i) * 6 : t * 30)) % v.w) + v.w) % v.w;
      const y = (i * 97.1 + t * sp) % v.h;
      if (snow) ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      else ctx.fillRect(Math.round(x), Math.round(y), 1, 3);
    }
  }

  /** Where the next thing under the score strip goes. */
  private get under(): number { return this.packBelow ? 31 : 18; }
  /** Room for a w wide box in the middle, under the score. */
  private topSpot(w: number): { x: number; y: number; w: number } {
    const bw = Math.min(Math.max(w, 130), this.view.w - 20), mid = this.view.w / 2;
    return { x: Math.round(mid - bw / 2), y: this.under, w: bw };
  }

  private renderPauseButton(ctx: CanvasRenderingContext2D): void {
    const b = this.pauseButton;
    button(ctx, b, 'Pause');
  }

  private renderToast(ctx: CanvasRenderingContext2D): void {
    const t = this.toast;
    if (!t || this.clock > t.until) return;
    const v = this.view, text = t.text === t.text.toUpperCase() ? say(t.text) : t.text, tw = widthOf(text) + 14;
    const card = this.careerGame?.schools && this.cardAt !== null && this.clock - this.cardAt < 4.5; // under the who's-who card
    if (this.screen === 'huddle') { const y = v.landscape ? 13.5 : 21; fill(ctx, rect(v.w / 2 - Math.max(tw, 110) / 2, y - 1.5, Math.max(tw, 110), 8), T.page); write(ctx, text, v.w / 2, y, { align: 'center', color: t.color }); return; } // (in place of the line under the title)
    const mid = v.w / 2, y = (card || this.screen === 'banner' ? this.cardEnd : this.under) + 6;
    fill(ctx, rect(mid - tw / 2, y - 3.5, tw, 12), PLATE);
    write(ctx, text, mid, y, { align: 'center', color: t.color });
  }

  private renderPause(ctx: CanvasRenderingContext2D): void {
    const v = this.view, m = this.match;
    fill(ctx, rect(0, 0, v.w, v.h), 'rgba(16,18,24,0.94)');
    write(ctx, 'PAUSED', v.w / 2, 10, { size: 10, face: 'show', align: 'center' });
    write(ctx, this.practice ? 'Practice' : `${m.names.you} ${m.score.you}, ${m.names.cpu} ${m.score.cpu}   ${m.periodText}`, v.w / 2, 24, { align: 'center', color: C.grey });
    const b = this.pauseButtons;
    go(ctx, b.resume, 'RESUME');
    if (this.practice) { button(ctx, b.timeout, 'Settings'); button(ctx, b.settings, 'Team'); button(ctx, b.team, 'Leave practice'); return; }
    button(ctx, b.timeout, `Timeout (${m.timeouts.you} left)`, this.canTimeout() ? C.white : C.darkGrey);
    button(ctx, b.settings, 'Settings');
    button(ctx, b.team, 'Team');
    if (this.inCareer) {
      button(ctx, b.restart, this.confirmSim ? 'Sure? Sim the rest' : 'Sim the rest', this.confirmSim ? C.orange : C.white);
    } else {
      button(ctx, b.restart, this.confirmRestart ? 'Sure? Start over' : 'Start over', this.confirmRestart ? C.orange : C.white);
      button(ctx, b.title, 'Main menu');
    }
  }

  private hype = 0;
  private hypeClock = 0;
  /** The crowd: the home school's colours, and how loud it is (follows the play: a catch and run, a pick, a touchdown). */
  crowd(): { hype: number } {
    const sim = this.sim, done = sim.phase === 'done';
    const target = this.screen === 'intro' ? this.intro?.hype ?? 0 : !(this.screen === 'play' || this.screen === 'banner') ? 0
      : done && sim.touchdown ? 1 : done && sim.result === 'int' ? 0.7 : done && sim.result === 'catch' && howCaught(sim) ? 0.6 : sim.phase === 'run' ? 0.35 : sim.phase === 'air' ? 0.12 : 0;
    const dt = Math.max(0, this.clock - this.hypeClock);
    this.hypeClock = this.clock;
    this.hype += (target - this.hype) * Math.min(1, dt * (target > this.hype ? 6 : 0.8));
    return { hype: this.hype };
  }

  private themeOf: { cg: CareerGameSetup | null; light: Light; t: Theme } | null = null;
  /** The stadium this game is in. */
  private theme(): Theme {
    const cg = this.careerGame, c = cg?.crowd, w = cg?.weather;
    const empty = !!this.practice, light: Light = empty ? this.light : w ? (w.night ? 'night' : 'day') : cg && !c?.big ? 'night' : this.light; // high school is Friday night
    if (this.themeOf?.cg === cg && this.themeOf.light === light && !!this.themeOf.t.empty === empty) return this.themeOf.t;
    const t = { ...makeTheme(c, light, w?.sky === 'SNOW'), empty };
    this.themeOf = { cg, light, t };
    return t;
  }

  /** This moment of the game, for the stage to draw. */
  private shot(): Shot {
    const kits = this.careerGame?.kits, mine = !this.attackingYours, sim = this.sim; // (whose ball it was at the snap: the match may have moved on)
    const you: TeamColor = kits?.you ?? 'blue', cpu: TeamColor = kits?.cpu ?? 'red', qb = this.cpuQb;
    const zone = (side: Side) => {
      const k = kits?.[side], color = k ? zoneColor(k) : outfit(side === 'you' ? 'blue' : 'red').helmet;
      return { name: this.careerGame?.schools?.[side].name ?? this.match.names[side], color };
    };
    const play = this.screen === 'play', to = play && this.drag ? this.target() : null, throwing = !!to && !this.isScramble(to);
    let aim: Shot['aim'] = null;
    if (to && throwing) { // the ball comes down somewhere inside this oval: it stretches with distance and grows under pressure
      const from = { x: sim.qb.x, y: sim.qb.y - 3 }, sp = throwSpread(dist(from, to), sim.pressured, sim.armFactor, sim.poise);
      const k = sim.movingFactor * sim.accFactor; // throwing on the run spreads it; accuracy tightens it
      aim = { to, along: sp.along * k, lat: sp.lat * k, pressured: sim.pressured, inner: HALF_RING };
    }
    return {
      clock: this.clock, still: this.paused || this.pauseOpen || !!this.menu?.showSettings, sim,
      players: play || this.banner?.kind === 'play', onOffense: mine,
      ballOn: this.fieldBallOn, lineToGain: this.lineToGain,
      offKit: mine ? you : cpu, defKit: mine ? cpu : you,
      theme: this.theme(), zones: { far: zone(mine ? 'cpu' : 'you'), near: zone(mine ? 'you' : 'cpu') },
      hype: this.crowd().hype, windup: qb ? !!qb.windup : throwing, aim,
      eyes: !mine && qb?.eyes ? { angle: qb.eyeAngle, hot: !!qb.windup } : null,
      party: mine && sim.phase === 'done' && sim.touchdown && this.screen !== 'final',
    };
  }

  /** Your finger on a throw: the pull line, or RUN when it's aimed straight back. */
  private renderDrag(ctx: CanvasRenderingContext2D): void {
    const to = this.target();
    if (!to || !this.drag || this.screen !== 'play') return;
    if (this.mode === 'pull') {
      const { start, cur } = this.drag, n = Math.max(1, Math.floor(dist(start, cur) / 3));
      ctx.fillStyle = 'rgba(255,241,232,0.5)';
      for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(start.x + ((cur.x - start.x) * i) / n), Math.round(start.y + ((cur.y - start.y) * i) / n), 1, 1);
    }
    if (this.isScramble(to)) { const q = this.stage.project(this.sim.qb); write(ctx, 'Run', q.x, Math.min(q.y + 4, this.view.h - 8), { align: 'center', face: 'bold', color: C.yellow, outline: 'rgba(11,12,18,0.85)' }); }
  }

  /** The joystick under your thumb: your linebacker, or your man with the ball. */
  private renderStick(ctx: CanvasRenderingContext2D): void {
    if (!this.stick || (this.onOffense && (this.sim.phase !== 'run' || this.clock - this.touchedAt < 0.12))) return;
    const { origin: o, cur } = this.stick;
    ctx.fillStyle = 'rgba(255,241,232,0.45)';
    for (let i = 0; i < 24; i += 2) {
      const a = (i / 24) * Math.PI * 2;
      ctx.fillRect(Math.round(o.x + Math.cos(a) * STICK_RANGE), Math.round(o.y + Math.sin(a) * STICK_RANGE), 1, 1);
    }
    const dx = cur.x - o.x, dy = cur.y - o.y, len = Math.hypot(dx, dy) || 1;
    const k = Math.min(len, STICK_RANGE) / len;
    ctx.fillStyle = 'rgba(255,236,39,0.8)';
    ctx.fillRect(Math.round(o.x + dx * k) - 2, Math.round(o.y + dy * k) - 2, 5, 5);
  }

  /** Your assignment in the defensive call, shown before the snap. */
  private assignment(): string {
    const u = this.sim.user;
    if (!u) return '';
    if (u.job === 'rush') return 'BLITZ!';
    if (u.job === 'man' && u.man) return `MAN ON ${u.man.id === 'RB' ? 'THE RB' : u.man.kind === 'te' ? 'THE TE' : `#${u.man.id}`}`;
    if (u.job === 'zone' && u.zone) return `${u.zone.name} ZONE`;
    return '';
  }

  /** The score along the top, one thin strip (the deep routes run under it): both teams, the clock, then the down and where the ball is. */
  /** On the practice field: how far you are, what the coach wants from this one; or what you've done so far. */
  private renderPracticeStrip(ctx: CanvasRenderingContext2D, P: Practice): void {
    const y = 3, h = 11, s = P.o.script, t = this.practiceStats, rep = P.rep, before = this.screen === 'play';
    let x = this.edge.l;
    const part = (text: string, bg: string, color: string, o: TextOptions = {}) => { const w = widthOf(text, o) + 9; fill(ctx, rect(x, y, w, h), bg); write(ctx, text, x + 4.5, y + 3.2, { ...o, color }); x += w; };
    part('Practice', '#f7f2e6', C.ink, BOLD);
    if (s) {
      fill(ctx, rect(x, y, s.reps.length * 7 + 5, h), PLATE);
      s.reps.forEach((r, i) => fill(ctx, rect(x + 4 + i * 7, y + 3, 5, 5), r === 1 ? C.green : r === 2 ? C.orange : before && i === P.at ? C.white : T.line));
      x += s.reps.length * 7 + 5;
      if (before && rep) { part(nice(this.match.drive.downText), PLATE, C.yellow, BOLD); part(rep.need, PLATE, C.white); }
    } else {
      const ran = t.car + t.rush, done = [t.att ? `${t.cmp} of ${t.att}, ${t.yards} yards` : '', ran ? `${ran} ${ran === 1 ? 'run' : 'runs'}, ${t.cyds + t.ryds} yards` : ''].filter(Boolean);
      part(done.length ? done.join('. ') : P.spotName === 'GOAL LINE' ? 'Goal line' : nice(P.spotName), PLATE, C.white);
      if (P.call) part(`vs ${nice(P.call.name)}`, PLATE, C.yellow);
    }
    this.scoreEnd = x;
  }

  private renderScore(ctx: CanvasRenderingContext2D): void {
    if (this.practice) { this.renderPracticeStrip(ctx, this.practice); return; }
    const m = this.match, d = m.drive, cg = this.careerGame, y = 3, h = 11;
    let x = this.edge.l;
    for (const side of ['you', 'cpu'] as const) {
      const bg = cg?.kits ? cg.kits[side].jersey : outfit(side === 'you' ? 'blue' : 'red').jersey, ink = inkOn(bg), name = m.names[side], pts = String(m.score[side]), w = Math.max(16, widthOf(name, BOLD)) + Math.max(8, widthOf(pts, SCORE)) + 13;
      fill(ctx, rect(x, y, w, h), bg);
      write(ctx, name, x + 4, y + 2, { ...BOLD, color: ink });
      write(ctx, pts, x + w - 4, y + 2.2, { ...SCORE, align: 'right', color: ink });
      for (let i = 0; i < 3; i++) { ctx.globalAlpha = i < m.timeouts[side] ? 1 : 0.25; fill(ctx, rect(x + 4 + i * 4.5, y + 9, 3, 0.9), ink); } // timeouts left
      ctx.globalAlpha = 1;
      if (cg?.kits && side === 'you') fill(ctx, rect(x, y + h, w, 1.2), C.yellow); // which one is you
      x += w;
    }
    const time = m.over ? 'FINAL' : m.periodText, tw = widthOf(time, BOLD) + 9;
    fill(ctx, rect(x, y, tw, h), '#f7f2e6');
    label(ctx, rect(x, y, tw, h), time, C.ink, BOLD);
    x += tw;
    this.scoreEnd = x;
    if (this.screen !== 'play') return;
    const before = this.sim.phase === 'presnap', playClock = m.clockRunning && before ? Math.max(0, Math.ceil(PLAY_CLOCK - this.runoff)) : null, spot = nice(this.onOffense ? d.spotText : flipSpot(d.spotText)), down = nice(d.downText);
    const w1 = widthOf(down, BOLD), w = w1 + widthOf(spot) + 13 + (playClock !== null ? 15 : 0);
    fill(ctx, rect(x, y, w, h), PLATE);
    write(ctx, down, x + 4, y + 3.2, { ...BOLD, color: C.yellow });
    write(ctx, spot, x + 9 + w1, y + 3.2);
    if (playClock !== null) write(ctx, `:${String(playClock).padStart(2, '0')}`, x + w - 4, y + 3.2, { align: 'right', color: playClock <= 5 ? C.orange : C.grey });
    this.scoreEnd = x + w;
  }
  private scoreEnd = 0; // where the strip ends
  private packBelow = false; // the personnel sign is under it

  /** Before the snap: the defense's personnel, beside the score (under it where there's no room). Fewer linebackers = run at it; more = throw over it. */
  private renderPack(ctx: CanvasRenderingContext2D): void {
    this.packBelow = false;
    if (this.screen !== 'play' || this.sim.phase !== 'presnap') return;
    const p = this.sim.pack, text = { dime: 'Dime, 6 backs', nickel: 'Nickel, 5 backs', base: 'Base, 3 linebackers', heavy: 'Heavy, 4 linebackers' }[p], w = widthOf(text) + 8;
    const beside = this.scoreEnd + 4 + w < this.pauseButton.x - 3; this.packBelow = !beside;
    const x = beside ? this.scoreEnd + 4 : this.edge.l, y = beside ? 3 : 17;
    fill(ctx, rect(x, y, w, 11), PLATE);
    fill(ctx, rect(x, y, 1.5, 11), { dime: C.green, nickel: C.grey, base: C.grey, heavy: C.orange }[p]);
    write(ctx, text, x + 5, y + 3.2);
  }

  private renderHud(ctx: CanvasRenderingContext2D): void {
    const sim = this.sim, v = this.view, e = this.edge, offense = this.onOffense, fieldMid = v.w / 2;
    const before = this.screen === 'play' && sim.phase === 'presnap';
    this.renderScore(ctx);
    this.renderPack(ctx);
    if (this.screen !== 'final') this.renderPauseButton(ctx);
    const over = (t: string, x: number, y: number, color: string = C.white, align: 'center' | 'left' = 'center') => write(ctx, t, x, y, { face: 'bold', align, color, outline: 'rgba(11,12,18,0.85)' });
    if (this.screen === 'play' && offense) {
      const change = this.playsButton;
      if (change) button(ctx, change, 'Change play');
      const at = change ? change.x + change.w + 6 : e.l, wide = over(nice(this.play.name), at, e.b - 10, C.yellow, 'left');
      if (this.isSharp) over('Sharp', at + wide + 6, e.b - 10, C.green, 'left');
    }
    if (before && offense) {
      if (Math.floor(this.clock * 2.5) % 2 === 0) over(this.play.run === 'hand' ? 'Touch to snap, drag to run' : this.play.run ? 'Touch to snap' : 'Touch to snap and throw', fieldMid, e.b - 10);
      if (this.repeats(this.play) >= 3) over("They've seen this play", fieldMid, e.b - 20, C.orange);
    } else if (this.screen === 'play' && offense && sim.phase === 'run' && this.hintRuns > 0 && !this.stick && !this.autoplay) {
      over('Drag to steer, tap or flick for a move', fieldMid, e.b - 10);
    } else if (this.screen === 'play' && !offense && sim.phase !== 'done') {
      if (before) over(`${nice(sim.call.name)}. You: ${nice(this.assignment())}`, fieldMid, e.b - 20, C.yellow);
      if (!this.stick) over('You are the middle linebacker. Drag to take over', fieldMid, e.b - 10);
    }

    this.renderFlag(ctx);
    const b = this.banner;
    if (this.screen === 'banner' && b) {
      // up top under the score, so you still see the tackle or the celebration
      const call = b.kind === 'play' ? `${nice(sim.call.name)}, ${nice(rushLabel(sim.call)).toLowerCase()}` : '', H = { size: 9.5, face: 'show' as const }, calm = (t: string) => say(t).replace(/ - /g, ', '), rows: [string, string][] = [[calm(b.detail), C.white], ...(b.note ? [[calm(b.note), C.yellow] as [string, string]] : []), ...(call ? [[call, C.grey] as [string, string]] : [])];
      const wide = Math.max(widthOf(b.headline, H), ...rows.map(([t]) => widthOf(t))) + 18;
      const { x: bx, y: by, w: bw } = this.topSpot(wide), mid = bx + bw / 2, h = 17 + rows.length * 8.5;
      this.cardEnd = by + h;
      plate(ctx, rect(bx, by, bw, h), b.color, true);
      write(ctx, b.headline, mid, by + 5, { ...H, color: b.color, align: 'center', max: bw - 8 });
      rows.forEach(([t, color], i) => write(ctx, t, mid, by + 18 + i * 8.5, { align: 'center', color, max: bw - 8 }));
      if (b.kind === 'kick') {
        const k = this.kickButtons;
        fill(ctx, rect(k.deep.x - 8, k.deep.y - 13, k.onside.x + k.onside.w - k.deep.x + 16, 35), PLATE);
        write(ctx, 'Your kickoff', fieldMid, k.deep.y - 8.5, { align: 'center', color: C.grey });
        go(ctx, k.deep, 'KICK DEEP');
        button(ctx, k.onside, 'Onside');
      }
    }
  }

  private renderFinal(ctx: CanvasRenderingContext2D): void {
    const v = this.view, m = this.match, d = m.score.you - m.score.cpu;
    fill(ctx, rect(0, 0, v.w, v.h), 'rgba(11,12,18,0.5)');
    const [head, color] = d > 0 ? ['YOU WIN', C.green] : d < 0 ? [`${this.careerGame?.schools?.cpu.name ?? m.names.cpu} WIN${this.careerGame?.schools ? '' : 'S'}`, C.red] : [this.careerGame ? 'TIED, OVERTIME' : 'TIE GAME', C.grey];
    statsCard(ctx, v, this.boxScore(), Math.round(v.w / 2 - 94), m.ot ? `Final, ${m.periodText}` : 'Final', this.inCareer ? 'Tap to continue' : 'Tap for a new game', this.clock, { text: head, color });
  }
}

/** The drive's spot text is from the offense's side; flip it for the CPU's drives. */
function flipSpot(t: string): string {
  return t.startsWith('OWN') ? t.replace('OWN', 'CPU') : t.startsWith('OPP') ? t.replace('OPP', 'YOUR') : t;
}


