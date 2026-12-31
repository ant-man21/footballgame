// Ties everything together: a full game (Match), the huddle (calling plays on
// both sides of the ball), the clock between plays, timeouts, pause, input,
// aiming, the CPU quarterback when you're on defense, and drawing.
import { C, CLOCK_SCALE, CX, FIELD_LEFT, FIELD_RIGHT, LOS_Y, PLAY_TIME, PULL_POWER, RESULT_TIME, W, YD, fx } from './config';
import { CpuQb, FG_MAX, callPlay, fgDistance, fourthDownCall } from './cpu';
import { type Call, beats, rushLabel } from './defense/calls';
import { PACKS, type Pack, runTrend, subs } from './defense/subs';
import { drawText, textWidth } from './font';
import { type PlayLine, type Units, simDrive } from './career/quicksim';
import { type TeamStats, ground, rawFromSim } from './drive';
import { type Banner, Match, PLAY_CLOCK, type Side } from './match';
import { type Intel, Menu, type MenuAction } from './menu';
import { PLAYS, type Play } from './playbook/plays';
import { DIFFICULTY_TUNING, type Difficulty, SPEED_FACTOR, loadSettings, saveSettings } from './settings';
import { HASH_YD, type Move, Sim, type Tendency, throwSpread } from './sim';
import { HD, grassTile } from './hd';
import { type Kit, type TeamColor, shade } from './sprites';
import type { Light, Theme } from './arena';
import { INK, outfit } from './body';
import { PlayLog } from './playlog';
import { copyText } from './ui/export';
import { DriveShow } from './driveshow';
import { Sideline } from './sideline';
import { type Shot, Stage } from './stage';
import { type Crowd, drawEndStands, drawGoalpost, padColor } from './stadium';
import { drawBlimp } from './blimp';
import { Intro, type IntroInfo } from './intro';
import { type Level, exhibitionSetup } from './exhibition';
import { type Vec, clamp, dist } from './util';
import { type Roster, jerseyOf, loadRoster, makeRoster, rosterUnits, saveRoster, trenches } from './ratings';
import { RosterView } from './roster';
import { PORTRAIT, type View } from './view';
import { inkOn } from './ui/kit';

export type AimMode = 'pull' | 'aim';

/** Half of all throws land inside this fraction of the landing oval (the throw error is centre-weighted). */
const HALF_RING = 0.6;
const AIM_OFFSET = 10; // AIM mode: the landing spot sits this far above your finger (screen px)
const DEF_PRESNAP = 1.7; // seconds after you call your defense before the CPU snaps
const STICK_RANGE = 22; // joystick: drag this far (screen px) for full speed
const FLICK_SECS = 0.26, FLICK = 9; // a touch this short is a move, not steering; this far (screen px) and it has a direction
const BEAT = { juke: 'JUKED HIM!', spin: 'SPIN MOVE!', truck: 'RAN HIM OVER!', stiff: 'STIFF ARM!', hurdle: 'HURDLED HIM!', pancake: 'PANCAKE BLOCK!', broke: 'BROKE A TACKLE!' };
const BETWEEN_RATE = 1.5; // game seconds that run off per real second between plays (clock running)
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
  crowd?: { home: [string, string]; away: [string, string]; homeName: string; big?: boolean; abbr?: string }; // the schools' colours: the home crowd fills the stadium (big: a college stadium)
  intro?: IntroInfo; // the pregame show (only for a game from the opening kickoff)
  form?: number; // simulated defense: the opponent offense's form this game (rating points), set when the game starts
  difficulty?: Difficulty; // the career's difficulty (otherwise the settings')
  schools?: Record<Side, { name: string; mascot: string }>; // full names, for the end zones and the kickoff card
  card?: { story: string | null; weather: string }; // the who's-who card as you take the field: the storyline and the weather
  weather?: { sky: string; night: boolean }; // rain / snow / fog over the field, darker stands at night
  onDone: (m: Match, stint?: TeamStats) => void; // stint: your team's stats when your part ended early
  exhibition?: boolean; // PLAY NOW at high school / college level: random schools, no career behind it
}

/** The career screens (src/ui/career.ts) as the Game sees them. */
export interface Screens {
  tap(p: Vec, v: View): void;
  render(ctx: CanvasRenderingContext2D, v: View): void;
}

const SHOW_SECS = 6; // college halftime: the band on the field from the blimp before the stats
const HALFTIME_SECS = 25; // then the stats wait this long for a tap

/** What to call a catch (or a pick) that wasn't an ordinary one. */
function howCaught(sim: Sim): string | null {
  const tip = sim.ball?.tip?.kind, picked = sim.result === 'int';
  if (tip === 'bobble' && !picked) return 'JUGGLED IT';
  if (tip) return picked ? 'TIPPED' : sim.how === 'dive' ? 'DIVING, OFF A TIP' : 'OFF A TIP';
  if (sim.how === 'dive') return picked ? 'DIVING PICK' : 'DIVING CATCH';
  if (picked) return null;
  return sim.mossed ? 'OVER THE DEFENDER' : sim.how === 'onehand' ? 'ONE-HANDED' : sim.how === 'toe' ? 'TOE TAP' : null;
}

export class Game {
  settings = loadSettings();
  sim = new Sim();
  match = new Match('you');
  play: Play = PLAYS[0]; // your current offensive call
  flipped = false; // you flipped the play at the line (the strong side otherwise goes to the field)
  lastPlayId: string | null = null; // for SAME PLAY
  defCall: Call | null = null; // your defensive call (null = let the coordinator pick)
  lastCallId: string | null = null;
  menu: Menu | null = null; // the huddle, or settings from pause
  private huddleMenu: Menu | null = null; // remembered while settings are open
  mode: AimMode = this.settings.aim;
  team: Roster = loadRoster(); // your team (saved on this device)
  rosterView: RosterView | null = null; // the TEAM screen
  private rosterFrom: 'title' | 'pause' | 'career' = 'title';
  cpuTeam: Roster = makeRoster('CPU', DIFFICULTY_TUNING[this.settings.difficulty].strength);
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
  camY = 0; // scrolls the flat field (the title screen and the pregame show)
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
    this.screen = 'title';
    this.pauseOpen = false;
    this.menu = new Menu({ kind: 'offense', selectedId: null, settings: this.settings, title: true });
  }

  applySettings(): void {
    this.mode = this.settings.aim;
    this.sim.speedFactor = SPEED_FACTOR[this.settings.speed];
    saveSettings(this.settings);
  }

  /** How many of your last 8 calls were this play. */
  repeats(play: Play): number { return this.history.filter((id) => id === play.id).length; }

  get onOffense(): boolean { return this.match.offense === 'you'; }
  /** Kept for tests and older callers: the huddle menu is the "playbook". */
  get menuOpen(): boolean { return this.screen === 'huddle' || this.screen === 'title' || !!(this.menu && this.menu.showSettings); }

  setView(v: View): void { this.view = v; this.drag = null; this.stick = null; }

  // world <-> screen on the flat field (the play itself goes through stage.project / stage.ground)
  sx = (x: number) => this.view.ox + x * this.view.s;
  sy = (y: number) => this.view.oy + (y + this.camY) * this.view.s;

  // buttons over the field, clear of the notch and the home bar
  private get edge() { const v = this.view; return { l: v.left + 4, r: v.w - v.right - 4, b: v.h - Math.min(v.bottom, 8) - 4 }; }
  get playsButton(): Rect { const e = this.edge; return { x: e.l, y: e.b - 16, w: 46, h: 16 }; }
  get flipButton(): Rect { const e = this.edge; return { x: e.l, y: e.b - 36, w: 46, h: 16 }; }
  get modeButton(): Rect { const e = this.edge; return { x: e.r - 46, y: e.b - 16, w: 46, h: 16 }; }
  get pauseButton(): Rect {
    const e = this.edge;
    return this.screen === 'huddle' ? { x: this.view.w - this.view.right - 45, y: 3, w: 42, h: 13 } : { x: e.r - 36, y: 4, w: 36, h: 15 };
  }
  /** FLAG PLAY: under the result, and in the huddle (the play before). */
  get flagButton(): Rect | null {
    const e = this.edge, w = 62;
    if (!this.log.last || this.pauseOpen) return null;
    if (this.screen === 'banner' && this.banner?.kind === 'play') return { x: e.r - w, y: e.b - 16, w, h: 16 };
    return this.screen === 'huddle' && this.view.landscape ? { x: this.view.left + 3, y: 3, w, h: 13 } : null;
  }
  private renderFlag(ctx: CanvasRenderingContext2D): void {
    const b = this.flagButton, done = !!this.log.last?.flag;
    if (b) button(ctx, b, done ? 'FLAGGED' : this.screen === 'huddle' ? 'FLAG LAST' : 'FLAG PLAY', done ? C.orange : C.grey);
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
    this.screen = 'career';
    this.menu = null;
    this.pauseOpen = false;
    this.banner = null;
  }

  /** Plays a career game: the coach calls the plays, you run them (and play the MIKE, unless the defense is simulated). */
  playCareerGame(setup: CareerGameSetup): void {
    this.careerGame = setup;
    setup.form ??= gauss() * SIM_DEF.formSd; // this week the other offense is hot, cold or in between
    this.match = setup.match;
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

  /** The pregame show, then `then` (the opening huddle). */
  startIntro(info: IntroInfo, then: () => void): void {
    if (!this.introEnabled) { then(); return; }
    const kits: Record<Side, TeamColor> = this.careerGame?.kits ?? { you: 'blue', cpu: 'red' };
    this.intro = new Intro(info, kits, this.match.offense);
    this.afterIntro = then;
    this.screen = 'intro';
    this.menu = null;
    this.camY = 0;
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
    this.match.asks = (side) => side === 'you' && !this.autoplay && !this.careerGame?.coachCalls;
  }

  newGame(): void {
    if (this.level !== 'pro') { // random schools at that level, in their colours and stadium
      this.playCareerGame(exhibitionSetup(this.level, Number(this.settings.quarter) * 60, DIFFICULTY_TUNING[this.settings.difficulty].strength, this.settings.defense === 'sim', () => this.newGame()));
      return;
    }
    this.careerGame = null;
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
      abbrs: { you: 'YOU', cpu: 'CPU' }, colors: { you: ['#29adff', '#1d2b53'], cpu: ['#ff004d', '#7e2553'] },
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
    this.camY = 0;
    this.drive = null;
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
    this.cpuTimeout();

    if (cg && !this.autoplay && this.careerHuddle(cg)) return;
    if (!cg && !this.autoplay && !this.onOffense && this.settings.defense === 'sim') { this.simTheirDrive({ you: rosterUnits(this.team), cpu: rosterUnits(this.cpuTeam) }, this.form); return; } // PRO, offense only
    if (this.onOffense) {
      if (this.autoplay) {
        if (d.down === 4 && this.cpuFourthDown(m.score.you - m.score.cpu)) return;
        this.play = callPlay(d, this.lateFor('you'), this.aheadFor('you'), this.subsAgainst('you'));
        this.setupSnap();
        return;
      }
      const fg = fgDistance(d.ballOn);
      this.menu = new Menu({
        kind: 'offense', selectedId: this.lastPlayId, settings: this.settings, subtitle: this.situation(),
        fourthDown: d.down === 4 && !m.ot && d.ballOn < 70, // no punting in their 30 (or in overtime)
        fieldGoal: d.down === 4 && m.ot < 3 && fg <= FG_MAX ? fg : null,
        extraPoint: m.tryChoice, // the try: KICK XP, or pick a play to go for 2
        intel: () => this.intel(),
      });
    } else {
      if (d.down === 4 && this.cpuFourthDown(m.score.cpu - m.score.you)) return;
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
      if (d.down === 4 && this.cpuFourthDown(m.score.you - m.score.cpu)) return true;
      const call = () => callPlay(d, this.lateFor('you'), this.aheadFor('you'), this.subsAgainst('you'));
      let play = call();
      for (let i = 0; i < 3 && play.id === this.lastPlayId; i++) play = call(); // coach mixes it up
      this.play = play;
      this.flipped = false;
      this.lastPlayId = play.id;
      this.setupSnap();
      this.showToast(`COACH: ${play.name}`, C.white);
      return true;
    }
    if (cg.simDefense) { this.simTheirDrive(cg.units, cg.form ?? 0); return true; }
    if (!cg.coachCalls) return false;
    if (d.down === 4 && this.cpuFourthDown(m.score.cpu - m.score.you)) return true;
    this.defCall = null; // the coordinator's call; you play the MIKE
    this.setupSnap();
    return true;
  }

  /** The other team's drive, simulated (you only play offense): what came of it goes on the banner. */
  private simTheirDrive(units: Record<Side, Units>, form: number): void {
    const m = this.match, before = m.score.cpu;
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
      note: m.score.cpu > before ? `${name} +${m.score.cpu - before}` : m.over ? 'FINAL' : undefined, kind: 'note',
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

  /** Late in a half, a trailing CPU uses its timeouts to save the clock. */
  private cpuTimeout(): void {
    const m = this.match;
    const late = (m.quarter === 2 || m.quarter === 4) && m.clock < 120 && m.clockRunning;
    const trailing = m.quarter === 4 ? m.score.cpu < m.score.you : !this.onOffense; // before half: only to drive
    if (late && trailing && m.timeouts.cpu > 0 && m.timeout('cpu')) {
      this.showToast(`CPU TIMEOUT (${m.timeouts.cpu} LEFT)`, C.red);
    }
  }

  /** Lines everyone up for the snap with the calls made in the huddle. */
  private setupSnap(keepCall = false): void {
    const d = this.match.drive;
    this.menu = null;
    this.screen = 'play';
    // Plays point their strong side to the field (the wide side of a hash); FLIP mirrors that.
    const toField = d.ballX > 0.5;
    if (this.onOffense) {
      // The defense adapts: the more you lean on a play, the more it calls
      // coverages that beat it, and the quicker it jumps it.
      const reps = this.repeats(this.play);
      const vs = this.play.vs, lean = this.runLean;
      this.sim.reset(this.play, d.goalY, {
        teams: { off: this.yourTeam, def: this.cpuTeam },
        cpuTeam: 'def', tuning: this.tuning,
        // run a lot and there's an extra man in the box (or a blitz); never run and they sit back
        callBias: reps >= 2 || lean ? (c) => (reps >= 2 && beats(vs, c) ? 1 / (1 + reps * 0.8) : 1) * (c.shell === 'two' ? 1 - 0.45 * lean : 1 + 0.45 * lean) : undefined,
        recognition: clamp((reps - 1) / 4, 0, 1),
        tendency: this.tendency(),
        ballX: d.ballX, mirror: toField !== this.flipped,
        call: keepCall ? this.sim.call : undefined,
        level: this.subsAgainst('you'),
      });
      this.tellSubs('you');
    } else {
      this.sim.reset(callPlay(d, this.lateFor('cpu'), this.aheadFor('cpu'), this.defLevel()), d.goalY, {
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
    return subs({ gains: this.gains[side], down: d.down, toGo: d.toGo, room: 100 - d.ballOn, late: this.lateFor(side), lean: side === 'you' ? this.runLean : 0 });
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
        { text: !mine && this.defPack !== 'auto' ? `YOUR PICK: ${this.defPack.toUpperCase()}` : level < 0 ? `${who} SUB IN A CORNER` : level > 0 ? `${who} SUB IN A LINEBACKER` : mine ? 'THEIR USUAL DEFENSE' : 'OUR USUAL DEFENSE', color: level && mine ? (level < 0 ? C.green : C.orange) : C.white },
        { text: last.length < 2 ? (mine ? 'RUN AND SEE WHAT THEY DO' : 'NO RUNS YET') : `LAST ${last.length} RUNS: ${avg.toFixed(1)} A CARRY`, color: C.grey },
      ],
      right: [
        { text: mine ? `YOUR LINE ${e.line} VS ${e.front}` : `YOUR FRONT ${e.front} VS ${e.line}`, color: C.white },
        { text: good >= 5 ? 'YOU WIN UP FRONT' : good >= 2 ? 'SMALL EDGE UP FRONT' : good > -2 ? 'EVEN UP FRONT' : good > -5 ? 'THEY HAVE A SMALL EDGE' : 'THEY WIN UP FRONT', color: good >= 2 ? C.green : good > -2 ? C.grey : C.orange },
      ],
    };
  }

  /** 4th down decided by the CPU or your coach: punts or kicks (true), or goes for it (false). */
  private cpuFourthDown(lead: number): boolean {
    const m = this.match;
    const call = fourthDownCall(m.drive, lead, m.quarter, m.clock, m.ot);
    if (call === 'punt') { this.showPunt(); return true; }
    if (call === 'fg') { this.showFieldGoal(); return true; }
    return false;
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
    this.flipped = false;
    this.lastPlayId = play.id;
    if (this.onOffense && (this.screen === 'huddle' || (this.screen === 'play' && this.sim.phase === 'presnap'))) this.setupSnap();
  }

  private huddleAction(a: MenuAction): void {
    if (!a) return;
    switch (a.type) {
      case 'pick': this.pickPlay(a.play); break;
      case 'pickCall': this.defCall = a.call; this.lastCallId = a.call.id; this.setupSnap(); break;
      case 'auto': this.defCall = null; this.setupSnap(); break;
      case 'subs': { const l = ['auto', ...PACKS] as const; this.defPack = l[(l.indexOf(this.defPack) + 1) % l.length]; break; }
      case 'same':
        if (this.onOffense) { const p = PLAYS.find((x) => x.id === this.lastPlayId); if (p) this.pickPlay(p); }
        else this.setupSnap(); // keeps the last defensive call
        break;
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

  pointerDown(p: Vec): void {
    if (this.screen === 'career' && this.careerScreens && !this.rosterView) { this.careerScreens.tap(p, this.view); return; }
    if (this.rosterView) { // the TEAM screen
      const a = this.rosterView.tap(p, this.view);
      if (a === 'new') { this.team = makeRoster('YOU'); saveRoster(this.team); this.rosterView.team = this.team; }
      if (a === 'back') { this.rosterView = null; if (this.rosterFrom === 'pause') this.pauseOpen = true; }
      return;
    }
    if (this.screen === 'intro') { this.intro?.skip(); return; } // tap to skip the pregame show
    if (this.screen === 'halftime') { if (this.clock - this.halftimeAt > 1) this.startHuddle(); return; } // on to the second half
    if (this.screen === 'drive') { this.drive?.tap(p, this.view); return; }
    if (this.screen === 'title' && this.menu) {
      const a = this.menu.tap(p, this.view);
      if (a?.type === 'settings') this.applySettings();
      if (a?.type === 'log') this.copyLog();
      if (a?.type === 'team') this.openRoster('title');
      if (a?.type === 'start') { this.applySettings(); this.level = a.level; this.newGame(); }
      if (a?.type === 'career') { this.applySettings(); this.onCareer?.(); }
      return;
    }
    // settings opened from the pause menu
    if (this.menu?.showSettings) {
      const a = this.menu.tap(p, this.view);
      if (a?.type === 'settings') this.applySettings();
      if (a?.type === 'log') this.copyLog();
      if (a?.type === 'close') { this.menu = this.huddleMenu; this.huddleMenu = null; }
      return;
    }
    if (this.pauseOpen) { this.pauseTap(p); return; }
    if (this.screen !== 'final' && hit(this.pauseButton, p)) { this.pauseOpen = true; this.confirmRestart = false; return; }

    const flag = this.flagButton;
    if (flag && hit(flag, p)) { if (!this.log.last?.flag) { this.log.flag(); if (this.screen === 'huddle') this.showToast('FLAGGED! COPY THE LOG IN SETTINGS', C.orange); } return; } // (on the result the button turning orange says it: a toast would cover why it was incomplete)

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

    const calm = phase === 'presnap' || phase === 'done'; // (the corner buttons are away while the play runs)
    if (calm && hit(this.modeButton, p)) { this.settings.aim = this.mode === 'pull' ? 'aim' : 'pull'; this.applySettings(); return; }
    if (calm && hit(this.playsButton, p) && !this.careerGame?.coachCalls) { // back to the huddle to change the call
      if (phase === 'presnap') this.startHuddle();
      return;
    }
    if (phase === 'presnap' && hit(this.flipButton, p)) { this.flipped = !this.flipped; this.setupSnap(true); return; }
    // One touch does it all: the touch snaps the ball and starts the aim.
    if (phase === 'presnap') this.snap();
    if (this.sim.phase === 'live' && this.play.run === 'hand') { this.stick = { origin: p, cur: p }; this.touchedAt = -9; } // a handoff: nothing to throw, the same finger steers the back once he has it
    else if (this.sim.phase === 'live') this.drag = { start: p, cur: p };
  }

  private pauseTap(p: Vec): void {
    const b = this.pauseButtons;
    if (hit(b.resume, p)) this.pauseOpen = false;
    else if (hit(b.timeout, p) && this.canTimeout()) {
      this.match.timeout('you');
      this.runoff = 0;
      this.showToast(`TIMEOUT (${this.match.timeouts.you} LEFT)`, C.blue);
      this.pauseOpen = false;
    } else if (hit(b.settings, p)) {
      this.huddleMenu = this.menu;
      this.menu = new Menu({ kind: 'offense', selectedId: null, settings: this.settings, settingsOnly: true });
      this.pauseOpen = false;
    } else if (this.inCareer && hit(b.restart, p)) { // career: simulate the rest of the game
      if (this.confirmSim) this.simRestOfCareerGame();
      else this.confirmSim = true;
    } else if (hit(b.restart, p)) {
      if (this.confirmRestart) this.newGame();
      else this.confirmRestart = true;
    } else if (hit(b.title, p) && !this.inCareer) this.showTitle();
    else if (hit(b.team, p)) this.openRoster('pause');
  }

  pointerMove(p: Vec): void {
    if (this.drag) this.drag.cur = p;
    if (this.stick) this.stick.cur = p;
  }

  pointerUp(p: Vec): void {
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

  /** The end of a half (or a trailing team late in the game): time for shots. */
  private lateFor(side: Side): boolean {
    const m = this.match, lead = m.score[side] - m.score[side === 'you' ? 'cpu' : 'you'];
    return !m.ot && ((m.quarter === 2 && m.clock < 12) || (m.quarter === 4 && m.clock < 20 && lead < 0 && lead >= -8));
  }

  /** A lead to protect in the fourth quarter: run the ball, run the clock. */
  private aheadFor(side: Side): boolean {
    const m = this.match, lead = m.score[side] - m.score[side === 'you' ? 'cpu' : 'you'];
    return !m.ot && m.quarter === 4 && lead > 0 && m.clock < m.quarterSeconds * 0.6;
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
    if (this.onOffense) { this.history = [...this.history, this.play.id].slice(-8); this.runs = [...this.runs, this.play.run === 'hand'].slice(-10); }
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
    if (cg?.crowd && !cg.endAtHalf && !this.halfShown && m.quarter >= 3 && !m.ot) { // school games: the halftime show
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
      const quick = this.screen === 'banner' ? RESULT_TIME / this.bannerSecs : 1; // (a short look at the result costs as much of the clock as a long one)
      const step = Math.min(dt * BETWEEN_RATE * quick, PLAY_CLOCK - this.runoff);
      this.runoff += step;
      const ev = this.match.tickBetween(step);
      if (ev === 'warning') this.showToast('TWO-MINUTE WARNING');
      if (ev === 'quarter') this.quarterEndedBetweenPlays();
    }

    if (this.screen === 'halftime') { if (this.clock - this.halftimeAt > HALFTIME_SECS) this.startHuddle(); return; }
    if (this.screen === 'banner') {
      if (this.banner?.kind === 'kick') { if (this.clock - this.bannerAt > RESULT_TIME * 3) this.kick(false); } // waited: kick it deep
      else if (this.clock - this.bannerAt > this.bannerSecs) this.afterBanner();
      return;
    }
    if (this.screen !== 'play') return;

    if (sim.phase === 'presnap') {
      if (!this.onOffense && this.clock >= this.snapAt) this.snap();
      if (this.onOffense && this.autoplay) this.snap();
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
      if (this.onOffense && sim.ball && sim.result !== 'run' && sim.result !== 'sack') { // what the defense remembers about your throws
        this.throws = [...this.throws, { who: sim.target?.id ?? null, depth: (LOS_Y - sim.ball.aim.y) / YD }].slice(-8);
      }
      const b = this.match.afterPlay(rawFromSim(sim), sim.t / CLOCK_SCALE);
      if (sim.handed) { const side: Side = this.onOffense ? 'you' : 'cpu'; this.gains[side] = [...this.gains[side], (LOS_Y - sim.spotY) / YD].slice(-8); }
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
      if (this.match.over) b.note = 'FINAL';
      else if (this.match.quarter !== q) b.note = this.match.ot ? 'TIED: OVERTIME!' : q === 2 ? 'HALFTIME' : `END OF Q${q}`;
      this.runoff = 0;
      if (this.match.kickoffBy === 'you' && this.match.asks?.('you')) this.showKickChoice(b); // your kickoff after a try or a safety
      else {
        this.banner = { ...b, kind: 'play' };
        this.screen = 'banner';
        this.bannerAt = this.clock;
      }
    }

  }

  /** How long the result stays up: an ordinary play gets out of the way. */
  private get bannerSecs(): number {
    const b = this.banner, s = this.sim, big = s.touchdown || s.result === 'int' || s.result === 'sack' || !!b?.note || this.match.over || this.match.clock <= 0;
    return b?.kind === 'play' && !big && b.headline !== 'TURNOVER ON DOWNS' ? PLAY_TIME : RESULT_TIME;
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
    if (this.rosterView) { this.rosterView.render(ctx, this.view); return; }
    if (this.screen === 'career' && this.careerScreens) { this.careerScreens.render(ctx, this.view); return; }
    if (this.screen === 'title' && this.menu) {
      drawField(ctx, this, 36, 200, false); // a field behind the title (between the end zones)
      this.menu.render(ctx, this.view);
      return;
    }
    if (this.screen === 'intro' && this.intro) {
      const { theme, zones } = this.shot();
      this.intro.render(ctx, { view: this.view, theme, left: zones.near, right: zones.far, film: (draw) => this.film(draw) });
      return;
    }
    if (this.screen === 'halftime') { this.renderHalftime(ctx); return; }
    if (this.screen === 'drive' && this.drive) { this.renderDrive(ctx, this.drive); return; }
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
    this.renderHud(ctx);
    this.renderStick(ctx);
    this.renderToast(ctx);
    this.renderCard(ctx);
    if (this.screen === 'final') this.renderFinal(ctx);
    if (this.pauseOpen) this.renderPause(ctx);
    if (this.menu?.showSettings) this.menu.render(ctx, this.view);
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
        ...base, sim: sim ?? this.sim, players: !!sim, onOffense: false, ballOn: line.ballOn, lineToGain: line.ballOn + line.toGo, still: this.paused, windup: !!a?.qb?.windup, aim: null, eyes: null, party: false,
        hype: a?.done ? (line.td ? 0.75 : 0.5) : a && a.secs > 0.8 ? 0.35 : 0.12,
      });
    }, sim !== this.driveSim);
  }
  /** A picture from the sideline camera on the field's canvas. A phone that needs too long for it gets a steady 30 a second. */
  private film(draw: (side: Sideline, field: CanvasRenderingContext2D) => void, cut = false): void {
    if (!this.fieldCtx || (this.filmMs > 11.5 && (this.filmSkip = !this.filmSkip) && !cut)) return;
    const t0 = performance.now();
    this.sideline.size(this.stage.W, this.stage.H, this.stage.unit);
    this.sideline.sparing = this.stage.sparing;
    draw(this.sideline, this.fieldCtx);
    this.filmMs += (performance.now() - t0 - this.filmMs) / 60;
  }

  /**
   * The halftime show (school games): college cuts to the blimp, the home band marches on and spells the
   * school's letters, then the first-half stats; high school shows the stats over the field. Tap to go on.
   */
  private renderHalftime(ctx: CanvasRenderingContext2D): void {
    const v = this.view, cg = this.careerGame!, cc = cg.crowd!, m = this.match, t = this.clock - this.halftimeAt;
    const mid = v.w / 2, big = !!cc.big;
    if (big) drawBlimp(ctx, v, { ...this.crowd(), stunt: false }, cc.abbr ?? cc.homeName.slice(0, 3), t, { band: true });
    else {
      this.camY = 0;
      drawField(ctx, this, 50, 200, true, false);
      ctx.fillStyle = 'rgba(17,29,43,0.45)'; ctx.fillRect(0, 0, v.w, v.h);
    }
    const score = `${m.names.you} ${m.score.you} - ${m.names.cpu} ${m.score.cpu}`;
    if (big && t < SHOW_SECS) { // the band's on: a TV lower third
      const y = v.h - (v.landscape ? 34 : 52);
      ctx.fillStyle = 'rgba(17,29,43,0.88)'; ctx.fillRect(0, y, v.w, 26);
      ctx.fillStyle = cc.home[0]; ctx.fillRect(0, y, v.w, 2);
      drawText(ctx, 'HALFTIME', 6, y + 5, { scale: 2, color: C.yellow, shadow: '#000' });
      drawText(ctx, score, v.w - 6, y + 5, { align: 'right', color: C.white });
      drawText(ctx, `THE ${cc.homeName} BAND TAKES THE FIELD`, v.w - 6, y + 15, { align: 'right', color: C.grey });
      return;
    }
    // the first-half stats
    const st = m.stats, w = Math.min(168, v.w - 16), x = Math.round(mid - w / 2);
    const rows: [string, (s: TeamStats) => string][] = [
      ['PASSING', (s) => `${s.cmp}/${s.att} ${s.yards}`],
      ['RUSHING', (s) => `${ground(s).n}-${ground(s).yds}`],
      ['TOTAL YARDS', (s) => `${s.yards + ground(s).yds}`],
      ['TOUCHDOWNS', (s) => `${s.tds + ground(s).td}`],
      ['TURNOVERS', (s) => `${s.int}`],
      ['SACKED', (s) => `${s.sacks}`],
    ];
    const rh = v.landscape ? 10 : 12, h = 52 + rows.length * rh;
    const y = Math.round((v.h - h) / 2) - (v.landscape ? 0 : 10);
    ctx.fillStyle = 'rgba(17,29,43,0.93)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = cc.home[0]; ctx.fillRect(x, y, w, 2);
    drawText(ctx, 'HALFTIME', mid, y + 7, { scale: 2, align: 'center', color: C.yellow, shadow: '#000' });
    const cy = y + 25, cx1 = x + w - 62, cx2 = x + w - 26;
    if (cg.kits) { this.teamChip(ctx, 'you', cx1 - 12, cy); this.teamChip(ctx, 'cpu', cx2 - 12, cy); }
    drawText(ctx, 'SCORE', x + 6, cy + 2, { color: C.grey });
    drawText(ctx, `${m.score.you}`, cx1, cy + 14, { align: 'center', color: C.white, scale: 2 });
    drawText(ctx, `${m.score.cpu}`, cx2, cy + 14, { align: 'center', color: C.white, scale: 2 });
    rows.forEach(([label, f], i) => {
      const ry = cy + 30 + i * rh;
      drawText(ctx, label, x + 6, ry, { color: C.grey });
      drawText(ctx, f(st.you), cx1, ry, { align: 'center', color: C.white });
      drawText(ctx, f(st.cpu), cx2, ry, { align: 'center', color: C.white });
    });
    if (t > 1 && Math.floor(this.clock * 2) % 2 === 0) drawText(ctx, 'TAP FOR THE SECOND HALF', mid, y + h + 6, { align: 'center', color: C.yellow, shadow: '#000' });
  }

  /** A team's abbreviation on its jersey colour (career games); yours outlined in yellow. */
  private teamChip(ctx: CanvasRenderingContext2D, side: Side, x: number, y: number): number {
    const k = this.careerGame!.kits![side], ab = this.match.names[side], w = textWidth(ab) + 6;
    if (side === 'you') { ctx.fillStyle = C.yellow; ctx.fillRect(x - 1, y - 1, w + 2, 11); }
    ctx.fillStyle = k.trim; ctx.fillRect(x, y, w, 9);
    ctx.fillStyle = k.jersey; ctx.fillRect(x + 1, y + 1, w - 2, 7);
    drawText(ctx, ab, x + 3, y + 2, { color: inkOn(k.jersey) });
    return w; // its width
  }

  private cardEnd = 60; // where that card ends (a toast goes under it)
  /** Career games: who's who as you take the field (both schools, which one is you), the storyline and the weather. */
  private renderCard(ctx: CanvasRenderingContext2D): void {
    const cg = this.careerGame;
    if (!cg?.schools || !cg.kits || this.screen !== 'play') return;
    if (this.cardAt === null) this.cardAt = this.clock;
    const t = this.clock - this.cardAt;
    if (t > 4.5) return;
    const story = cg.card?.story, h = story ? 56 : 46;
    const longest = Math.max(...(['you', 'cpu'] as const).map((q) => textWidth(`${cg.schools![q].name} ${cg.schools![q].mascot}`) + textWidth(this.match.names[q])));
    const { x: x0, y: y0, w } = this.topSpot(Math.max(longest + 34, 160)), mid = x0 + w / 2;
    ctx.globalAlpha = t > 3.8 ? Math.max(0, (4.5 - t) / 0.7) : 1;
    ctx.fillStyle = 'rgba(17,29,43,0.92)';
    ctx.fillRect(x0, y0, w, h);
    this.cardEnd = y0 + h;
    let y = y0 + 4;
    if (story) { drawText(ctx, story, mid, y, { align: 'center', color: /RIVAL/.test(story) ? C.orange : C.yellow }); y += 10; }
    const row = (side: Side) => {
      const chip = this.teamChip(ctx, side, x0 + 4, y);
      const sc = cg.schools![side];
      drawText(ctx, `${sc.name} ${sc.mascot}`, x0 + 8 + Math.max(chip, 18), y + 2, { color: C.white });
      if (side === 'you') drawText(ctx, 'YOU', x0 + w - 4, y + 2, { align: 'right', color: C.yellow });
      y += 13;
    };
    row('you');
    row('cpu');
    if (cg.card?.weather) drawText(ctx, cg.card.weather, mid, y + 1, { align: 'center', color: C.grey });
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

  /** Room for a w wide box between the score and PAUSE, as near the middle as it goes; under them if it doesn't fit. */
  private topSpot(w: number): { x: number; y: number; w: number } {
    const x0 = this.edge.l + 129, x1 = this.pauseButton.x - 5, mid = this.view.w / 2;
    if (w > x1 - x0) { const bw = Math.min(w, this.view.w - 20); return { x: Math.round(mid - bw / 2), y: 34, w: bw }; }
    const bw = Math.min(Math.max(w, 130), x1 - x0);
    return { x: Math.round(clamp(mid - bw / 2, x0, x1 - bw)), y: 4, w: bw };
  }

  private renderPauseButton(ctx: CanvasRenderingContext2D): void {
    const b = this.pauseButton;
    button(ctx, b, 'PAUSE', C.white);
  }

  private renderToast(ctx: CanvasRenderingContext2D): void {
    const t = this.toast;
    if (!t || this.clock > t.until) return;
    const v = this.view, tw = textWidth(t.text) + 10, clear = this.screen === 'huddle' ? 0 : this.edge.l + 130; // right of the score
    const card = this.careerGame?.schools && this.cardAt !== null && this.clock - this.cardAt < 4.5; // under the who's-who card
    const mid = Math.max(v.w / 2, clear + tw / 2), y = this.screen === 'huddle' ? 16 : card ? this.cardEnd + 7 : 24;
    ctx.fillStyle = 'rgba(17,29,43,0.92)';
    ctx.fillRect(Math.round(mid - tw / 2), y - 3, tw, 11);
    drawText(ctx, t.text, mid, y, { align: 'center', color: t.color });
  }

  private renderPause(ctx: CanvasRenderingContext2D): void {
    const v = this.view, m = this.match;
    ctx.fillStyle = 'rgba(17,29,43,0.93)';
    ctx.fillRect(0, 0, v.w, v.h);
    drawText(ctx, 'PAUSED', v.w / 2, v.landscape ? 10 : 60, { scale: 2, color: C.yellow, align: 'center' });
    drawText(ctx, `${m.names.you} ${m.score.you} - ${m.names.cpu} ${m.score.cpu}   ${m.periodText}`, v.w / 2, v.landscape ? 26 : 80, { align: 'center', color: C.grey });
    const b = this.pauseButtons;
    button(ctx, b.resume, 'RESUME', C.green);
    button(ctx, b.timeout, `TIMEOUT (${m.timeouts.you} LEFT)`, this.canTimeout() ? C.white : C.darkGrey);
    button(ctx, b.settings, 'SETTINGS', C.white);
    button(ctx, b.team, 'TEAM', C.blue);
    if (this.inCareer) {
      button(ctx, b.restart, this.confirmSim ? 'TAP AGAIN TO SIM' : 'SIM REST OF GAME', this.confirmSim ? C.orange : C.white);
    } else {
      button(ctx, b.restart, this.confirmRestart ? 'TAP AGAIN TO RESTART' : 'RESTART GAME', this.confirmRestart ? C.orange : C.white);
      button(ctx, b.title, 'MAIN MENU', C.white);
    }
  }

  private hype = 0;
  private hypeClock = 0;
  /** The crowd: the home school's colours, and how loud it is (follows the play: a catch and run, a pick, a touchdown). */
  crowd(): Crowd {
    const sim = this.sim, done = sim.phase === 'done';
    const target = this.screen === 'intro' ? this.intro?.hype ?? 0 : !(this.screen === 'play' || this.screen === 'banner') ? 0
      : done && sim.touchdown ? 1 : done && sim.result === 'int' ? 0.7 : done && sim.result === 'catch' && howCaught(sim) ? 0.6 : sim.phase === 'run' ? 0.35 : sim.phase === 'air' ? 0.12 : 0;
    const dt = Math.max(0, this.clock - this.hypeClock);
    this.hypeClock = this.clock;
    this.hype += (target - this.hype) * Math.min(1, dt * (target > this.hype ? 6 : 0.8));
    const cc = this.careerGame?.crowd;
    return {
      home: cc?.home ?? ['#29adff', '#1d2b53'], away: cc?.away ?? ['#ff004d', '#7e2553'], homeName: cc?.homeName ?? 'PIXEL BOWL',
      hype: this.hype, t: this.clock, big: cc?.big,
    };
  }

  private themeOf: { cg: CareerGameSetup | null; light: Light; t: Theme } | null = null;
  /** The stadium this game is in. */
  private theme(): Theme {
    const cg = this.careerGame, c = cg?.crowd, w = cg?.weather;
    const light: Light = w ? (w.night ? 'night' : 'day') : cg && !c?.big ? 'night' : this.light; // high school is Friday night
    if (this.themeOf?.cg === cg && this.themeOf.light === light) return this.themeOf.t;
    const t: Theme = {
      light, snow: w?.sky === 'SNOW', big: !!c?.big, logo: c?.abbr ?? (c ? c.homeName.slice(0, 1) : null),
      home: c?.home ?? ['#2f7fe8', '#24408f'], away: c?.away ?? ['#e2463f', '#8c2230'],
      signs: c ? [`GO ${c.homeName}`, 'DEFENSE!', c.homeName, 'HOT DOGS'] : ['GO TEAM', 'BIG GAME', 'HOT DOGS', 'DEFENSE!'],
    };
    this.themeOf = { cg, light, t };
    return t;
  }

  /** This moment of the game, for the stage to draw. */
  private shot(): Shot {
    const kits = this.careerGame?.kits, mine = !this.attackingYours, sim = this.sim; // (whose ball it was at the snap: the match may have moved on)
    const you: TeamColor = kits?.you ?? 'blue', cpu: TeamColor = kits?.cpu ?? 'red', qb = this.cpuQb;
    const zone = (side: Side) => {
      const k = kits?.[side], color = k ? shade(k.jersey === '#fff1e8' ? k.trim : k.jersey, -0.3) : outfit(side === 'you' ? 'blue' : 'red').helmet;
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
    if (this.isScramble(to)) { const q = this.stage.project(this.sim.qb); drawText(ctx, 'RUN', q.x, Math.min(q.y + 4, this.view.h - 8), { align: 'center', color: C.yellow, shadow: '#000' }); }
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

  /** The score in the corner: both teams, the clock, then the down and where the ball is. */
  private renderScore(ctx: CanvasRenderingContext2D): void {
    const m = this.match, d = m.drive, cg = this.careerGame, x0 = this.edge.l, y0 = 4, h = 15, w = 45, mid = 32;
    const plate = (x: number, y: number, pw: number, ph: number, f: string) => {
      ctx.fillStyle = INK; ctx.fillRect(x - 1, y - 1, pw + 2, ph + 2);
      ctx.fillStyle = f; ctx.fillRect(x, y, pw, ph);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x, y, pw, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x, y + ph - 1, pw, 1);
    };
    const team = (side: Side, x: number, left: boolean) => {
      const bg = cg?.kits ? cg.kits[side].jersey : outfit(side === 'you' ? 'blue' : 'red').jersey, ink = inkOn(bg), name = m.names[side];
      plate(x, y0, w, h, bg);
      drawText(ctx, name, left ? x + 3 : x + w - 3, y0 + 3, { align: left ? 'left' : 'right', color: ink });
      drawText(ctx, String(m.score[side]), left ? x + w - 3 : x + 3, y0 + 3, { scale: 2, align: left ? 'right' : 'left', color: ink });
      for (let i = 0; i < 3; i++) { // timeouts left
        ctx.globalAlpha = i < m.timeouts[side] ? 1 : 0.25; ctx.fillStyle = ink;
        ctx.fillRect(left ? x + 3 + i * 5 : x + w - 6 - i * 5, y0 + 11, 3, 1);
      }
      ctx.globalAlpha = 1;
    };
    team('you', x0, true);
    team('cpu', x0 + w + mid + 2, false);
    if (cg?.kits) { ctx.fillStyle = C.yellow; ctx.fillRect(x0, y0 + h, w, 1); } // which one is you
    plate(x0 + w + 1, y0, mid, h, '#f6f3ea');
    const cx = x0 + w + 1 + mid / 2, over = m.over ? 'FINAL' : null, [q, clock] = m.periodText.split(' ');
    drawText(ctx, over ?? q, cx, clock && !over ? y0 + 2 : y0 + 5, { align: 'center', color: INK });
    if (clock && !over) drawText(ctx, clock, cx, y0 + 8, { align: 'center', color: INK });
    if (this.screen !== 'play') return;
    const y = y0 + h + 2, bar = w * 2 + mid + 2, playClock = m.clockRunning ? Math.max(0, Math.ceil(PLAY_CLOCK - this.runoff)) : null;
    plate(x0, y, bar, 9, '#24305f');
    drawText(ctx, d.downText, x0 + 3, y + 2, { color: C.yellow });
    drawText(ctx, this.onOffense ? d.spotText : flipSpot(d.spotText), x0 + bar - 3, y + 2, { align: 'right', color: C.white });
    if (playClock !== null && this.sim.phase === 'presnap') drawText(ctx, `:${String(playClock).padStart(2, '0')}`, cx, y + 2, { align: 'center', color: playClock <= 5 ? C.orange : C.grey });
  }

  /** Before the snap: the defense's personnel, under the score. Fewer linebackers = run at it; more = throw over it. */
  private renderPack(ctx: CanvasRenderingContext2D): void {
    if (this.screen !== 'play' || this.sim.phase !== 'presnap') return;
    const p = this.sim.pack, text = { dime: 'DIME: 6 BACKS', nickel: 'NICKEL: 5 BACKS', base: 'BASE: 3 LINEBACKERS', heavy: 'HEAVY: 4 LINEBACKERS' }[p], x = this.edge.l, y = 33, w = textWidth(text) + 6;
    ctx.fillStyle = INK; ctx.fillRect(x - 1, y - 1, w + 2, 11);
    ctx.fillStyle = { dime: '#1f6b45', nickel: '#24305f', base: '#24305f', heavy: '#8c3a1c' }[p]; ctx.fillRect(x, y, w, 9);
    drawText(ctx, text, x + 3, y + 2, { color: C.white });
  }

  private renderHud(ctx: CanvasRenderingContext2D): void {
    const sim = this.sim, v = this.view, e = this.edge, offense = this.onOffense, fieldMid = v.w / 2;
    const live = sim.phase === 'live' || sim.phase === 'air' || sim.phase === 'run', before = this.screen === 'play' && sim.phase === 'presnap';
    this.renderScore(ctx);
    this.renderPack(ctx);
    if (this.screen !== 'final') this.renderPauseButton(ctx);
    if (this.screen === 'play' && offense) {
      const coach = !!this.careerGame?.coachCalls;
      if (!live) {
        button(ctx, this.playsButton, coach ? 'COACH' : 'PLAYS', coach ? C.darkGrey : C.white);
        if (before) button(ctx, this.flipButton, this.flipped ? 'FLIPPED' : 'FLIP', this.flipped ? C.yellow : C.white);
        button(ctx, this.modeButton, this.mode.toUpperCase(), C.white);
        drawText(ctx, 'THROW', this.modeButton.x + 23, this.modeButton.y - 7, { align: 'center', color: C.white, shadow: '#000' });
      }
      drawText(ctx, this.play.name, live ? e.l : this.playsButton.x + 50, e.b - 10, { color: C.yellow, shadow: '#000' });
    }
    if (before && offense) {
      if (Math.floor(this.clock * 2.5) % 2 === 0) drawText(ctx, this.play.run === 'hand' ? 'TOUCH TO SNAP - DRAG TO RUN' : this.play.run ? 'TOUCH TO SNAP' : 'TOUCH TO SNAP + THROW', fieldMid, e.b - 10, { align: 'center', color: C.white, shadow: '#000' });
      if (this.repeats(this.play) >= 3) drawText(ctx, "THEY'VE SEEN THIS PLAY", fieldMid, e.b - 20, { align: 'center', color: C.orange, shadow: '#000' });
    } else if (this.screen === 'play' && offense && sim.phase === 'run' && this.hintRuns > 0 && !this.stick && !this.autoplay) {
      drawText(ctx, 'DRAG: STEER - TAP OR FLICK: MOVES', fieldMid, e.b - 10, { align: 'center', color: C.white, shadow: '#000' });
    } else if (this.screen === 'play' && !offense && sim.phase !== 'done') {
      if (before) drawText(ctx, `${sim.call.name} - YOU: ${this.assignment()}`, fieldMid, e.b - 20, { align: 'center', color: C.yellow, shadow: '#000' });
      if (!this.stick) drawText(ctx, 'YOU: MIKE LB - DRAG TO TAKE OVER', fieldMid, e.b - 10, { align: 'center', color: C.white, shadow: '#000' });
    }

    this.renderFlag(ctx);
    const b = this.banner;
    if (this.screen === 'banner' && b) {
      // up top between the score and PAUSE, so you still see the tackle or the celebration; lower if it doesn't fit there
      const call = b.kind === 'play' ? `${sim.call.name} - ${rushLabel(sim.call)}` : '';
      const wide = Math.max(textWidth(b.headline) * 2, textWidth(b.detail), textWidth(b.note ?? ''), textWidth(call)) + 14;
      const { x: bx, y: by, w: bw } = this.topSpot(wide), mid = bx + Math.round(bw / 2), y = by + 4;
      const h = 27 + (b.note ? 9 : 0) + (call ? 9 : 0);
      ctx.fillStyle = INK; ctx.fillRect(bx - 1, y - 5, bw + 2, h + 2);
      ctx.fillStyle = 'rgba(24,36,74,0.94)'; ctx.fillRect(bx, y - 4, bw, h);
      ctx.fillStyle = b.color; ctx.fillRect(bx, y - 4, bw, 1);
      drawText(ctx, b.headline, mid, y, { scale: 2, color: b.color, shadow: '#000', align: 'center' });
      drawText(ctx, b.detail, mid, y + 15, { align: 'center', color: C.white });
      let ly = y + 24;
      if (b.note) { drawText(ctx, b.note, mid, ly, { align: 'center', color: C.yellow }); ly += 9; }
      if (call) drawText(ctx, call, mid, ly, { align: 'center', color: C.grey });
      if (b.kind === 'kick') {
        const k = this.kickButtons;
        ctx.fillStyle = 'rgba(17,29,43,0.9)';
        ctx.fillRect(k.deep.x - 6, k.deep.y - 12, k.onside.x + k.onside.w - k.deep.x + 12, 32);
        drawText(ctx, 'YOUR KICKOFF', fieldMid, k.deep.y - 9, { align: 'center', color: C.grey });
        button(ctx, k.deep, 'KICK DEEP', C.green);
        button(ctx, k.onside, 'ONSIDE', C.orange);
      }
    }
  }

  private renderFinal(ctx: CanvasRenderingContext2D): void {
    const v = this.view;
    const m = this.match;
    ctx.fillStyle = 'rgba(17,29,43,0.95)';
    ctx.fillRect(0, 0, v.w, v.h);
    const mid = v.w / 2;
    let y = v.landscape ? 14 : 70;
    drawText(ctx, m.ot ? `FINAL - ${m.periodText}` : 'FINAL', mid, y, { scale: 2, color: C.yellow, align: 'center' });
    y += 18;
    drawText(ctx, `${m.names.you} ${m.score.you}  -  ${m.names.cpu} ${m.score.cpu}`, mid, y, { scale: 2, align: 'center' });
    y += 18;
    const res = m.score.you > m.score.cpu ? ['YOU WIN!', C.green] : m.score.you < m.score.cpu ? [`${m.names.cpu} WINS`, C.red]
      : [this.careerGame ? 'TIED - OVERTIME' : 'TIE GAME', C.grey];
    drawText(ctx, res[0], mid, y, { align: 'center', color: res[1] });
    y += 16;
    for (const side of ['you', 'cpu'] as const) {
      const st = m.stats[side];
      const run = ground(st), tds = st.tds + run.td;
      const ypp = st.plays ? ((st.yards + run.yds) / st.plays).toFixed(1) : '0.0';
      const ppt = tds ? (st.plays / tds).toFixed(1) : '-';
      drawText(ctx, side === 'you' ? 'YOUR OFFENSE' : `${m.names.cpu} OFFENSE`, mid, y, { align: 'center', color: side === 'you' ? C.blue : C.red });
      drawText(ctx, `${st.cmp}/${st.att}  ${st.yards} YDS  ${st.tds} TD  ${st.int} INT`, mid, y + 8, { align: 'center' });
      drawText(ctx, `YDS/PLAY ${ypp}  PLAYS/TD ${ppt}  SACKS ${st.sacks}`, mid, y + 16, { align: 'center', color: C.grey });
      if (run.n) { drawText(ctx, `RUSHING ${run.n} FOR ${run.yds} YDS${run.td ? ` ${run.td} TD` : ''}${st.rush && st.car ? `  (QB ${st.rush} FOR ${st.ryds ?? 0})` : ''}`, mid, y + 24, { align: 'center', color: C.grey }); y += 8; }
      y += 28;
    }
    if (Math.floor(this.clock * 2) % 2 === 0) drawText(ctx, this.inCareer ? 'TAP TO CONTINUE' : 'TAP FOR A NEW GAME', mid, y + 4, { align: 'center', color: C.yellow });
  }
}

/** The drive's spot text is from the offense's side; flip it for the CPU's drives. */
function flipSpot(t: string): string {
  return t.startsWith('OWN') ? t.replace('OWN', 'CPU') : t.startsWith('OPP') ? t.replace('OPP', 'YOUR') : t;
}

function button(ctx: CanvasRenderingContext2D, b: Rect, label: string, color: string): void {
  ctx.fillStyle = 'rgba(17,29,43,0.8)';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = color;
  ctx.fillRect(b.x, b.y, b.w, 1); ctx.fillRect(b.x, b.y + b.h - 1, b.w, 1);
  ctx.fillRect(b.x, b.y, 1, b.h); ctx.fillRect(b.x + b.w - 1, b.y, 1, b.h);
  drawText(ctx, label, b.x + b.w / 2, b.y + Math.floor((b.h - 5) / 2), { align: 'center', color });
}

/**
 * Draws the visible part of a real 100-yard field. ballOn is the line of
 * scrimmage (yards from the offense's goal line), which sits at world y LOS_Y.
 * attackingYours: the CPU has the ball, so the end zone at the top is yours.
 */
let grassPattern: CanvasPattern | null = null;

function drawField(ctx: CanvasRenderingContext2D, g: Game, ballOn: number, lineToGain: number, attackingYours: boolean, lines = true): void {
  const v = g.view;
  const yOf = (yard: number) => Math.round(g.sy(LOS_Y - (yard - ballOn) * YD));
  const left = Math.round(g.sx(FIELD_LEFT)), right = Math.round(g.sx(FIELD_RIGHT));
  const fw = right - left;
  const kits = g.careerGame?.kits; // career games: the end zones in the schools' colours
  const zone = (k: Kit) => shade(k.jersey === '#fff1e8' ? k.trim : k.jersey, -0.45);
  const yourZone = kits ? zone(kits.you) : C.navy, cpuZone = kits ? zone(kits.cpu) : '#7e2553';
  ctx.fillStyle = g.careerGame?.weather?.night ? '#06301c' : '#0a5c36'; // night games: the lights are on the field
  ctx.fillRect(0, 0, v.w, v.h);

  // 5-yard mowing stripes and end zones
  for (let yard = -10; yard < 110; yard += 5) {
    const top = yOf(yard + 5), bottom = yOf(yard);
    if (bottom < 0 || top > v.h) continue;
    if (yard < 0) ctx.fillStyle = attackingYours ? cpuZone : yourZone;
    else if (yard >= 100) ctx.fillStyle = attackingYours ? yourZone : cpuZone;
    else ctx.fillStyle = Math.floor(yard / 5) % 2 ? '#00873f' : '#00954a';
    ctx.fillRect(left, top, fw, bottom - top);
  }
  // HD grass: a fine texture over the stripes, anchored to the field so it scrolls with it
  grassPattern ??= ctx.createPattern(grassTile(), 'repeat');
  if (grassPattern) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const t = grassTile();
    grassPattern.setTransform(new DOMMatrix([1, 0, 0, 1, 0, ((yOf(0) * HD) % t.height + t.height) % t.height]));
    ctx.fillStyle = grassPattern;
    ctx.fillRect(0, 0, v.w * HD, v.h * HD);
    ctx.restore();
  }
  // the stadium: stands behind each end line, the wall pads along the sidelines (portrait)
  const crowd = g.crowd();
  const far = yOf(110), near = yOf(-10);
  if (far > 0) drawEndStands(ctx, crowd, far, -1, v.w, v.h, v.s);
  if (near < v.h) drawEndStands(ctx, crowd, near, 1, v.w, v.h, v.s);
  if (!v.landscape) {
    const top = Math.max(0, far - Math.round(4 * YD)), bot = Math.min(v.h, near + Math.round(4 * YD));
    ctx.fillStyle = '#1d2b53'; // the low wall along each sideline, with a stripe in the home colour
    ctx.fillRect(0, top, 2, bot - top);
    ctx.fillRect(v.w - 2, top, 2, bot - top);
    ctx.fillStyle = padColor(crowd);
    ctx.fillRect(2 - 1 / HD, top, 1 / HD, bot - top);
    ctx.fillRect(v.w - 2, top, 1 / HD, bot - top);
  }
  const ez = yOf(105);
  if (ez > -10 && ez < v.h + 10) {
    const full = g.careerGame?.schools?.[attackingYours ? 'you' : 'cpu'].name; // career games: the school's name, like a real end zone
    const label = full ?? (attackingYours ? g.match.names.you : g.match.names.cpu);
    const sc = textWidth(label, 2) <= fw - 8 ? 2 : 1;
    drawText(ctx, label, g.sx(W / 2), ez - (sc === 2 ? 5 : 2), { scale: sc, color: full ? C.white : attackingYours ? C.blue : C.pink, align: 'center' });
  }

  // yard lines, numbers, hash marks
  ctx.fillStyle = C.white;
  for (let yard = 0; yard <= 100; yard += 5) {
    const y = yOf(yard);
    if (y < -8 || y > v.h + 8) continue;
    ctx.fillRect(left, y, fw, yard % 50 === 0 ? 2 : 1); // goal lines and midfield are thicker
    if (yard % 10 === 0 && yard > 0 && yard < 100) {
      const label = String(yard <= 50 ? yard : 100 - yard);
      const tw = textWidth(label);
      for (const x of [left + Math.round(12 * v.s), right - Math.round(12 * v.s) - tw]) {
        ctx.fillStyle = Math.floor(yard / 5) % 2 ? '#00873f' : '#00954a';
        ctx.fillRect(x - 1, y - 3, tw + 2, 7); // gap in the line behind the number
        drawText(ctx, label, x, y - 2, { color: C.white });
      }
      ctx.fillStyle = C.white;
    }
  }
  const hashL = Math.round(g.sx(fx(-HASH_YD))) - 1, hashR = Math.round(g.sx(fx(HASH_YD)));
  for (let yard = 1; yard < 100; yard++) {
    if (yard % 5 === 0) continue;
    const y = yOf(yard);
    if (y < 0 || y > v.h) continue;
    ctx.fillRect(hashL, y, 2, 1);
    ctx.fillRect(hashR, y, 2, 1);
    ctx.fillRect(left, y, 1, 1);
    ctx.fillRect(right - 1, y, 1, 1);
  }
  { // sidelines, end line to end line
    const top = Math.max(0, yOf(110)), bot = Math.min(v.h, yOf(-10) + 1);
    if (bot > top) { ctx.fillRect(left - 1, top, 1, bot - top); ctx.fillRect(right, top, 1, bot - top); }
  }

  // line of scrimmage (blue) and line to gain (yellow)
  ctx.fillStyle = C.blue;
  if (lines) ctx.fillRect(left, yOf(ballOn), fw, 1);
  if (lines && lineToGain < 100) {
    ctx.fillStyle = C.yellow;
    ctx.fillRect(left, yOf(lineToGain), fw, 1);
  }
  // goalposts on the end lines
  for (const y of [yOf(110), yOf(-10)]) if (y > -40 && y < v.h + 10) drawGoalpost(ctx, g.sx(CX), y, v.s);
}
