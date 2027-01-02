// The high school career's pages: start (continue / new), create your QB, home, the season, you, your team,
// recruiting, game day, the result, and the end of a season (awards night, the yearbook, signing day, the trophy case).
// What the pages are made of is in book.ts (touch, lists) and pages.ts (the frame, home, game day). News, schedule,
// standings, rankings and stats, the morning after a game and the end of a season are the paper: press.ts.
import { C } from '../config';
import { Career, type GamePlan, HS_YEARS, type WeekLog } from '../career/career';
import { STATES, randomName } from '../career/hsnames';
import { type GameRec, REGION_NAMES, ROUND_NAMES, playoffRounds, played, regionCount, regionOrder, standings, winnerOf } from '../career/league';
import { natRow } from '../career/nation';
import { ARCHETYPES, type Archetype, CLASS_NAMES, CLASS_SHORT, abilityOf, displayName, jerseyNo, letterGrade, passerRating, qbOvr } from '../career/player';
import { type College, MAX_VISITS, TIER_NAMES, board, college, offerList, toNextStar, walkOns } from '../career/recruiting';
import { type Saved, MAX_CAREERS, careerId, eraseCareer, isOver, openCareer, otherCareers, switchTo, tidyCareers } from '../career/careers';
import { loadCareer, saveCareer } from '../career/save';
import { type CareerRecord, archive, archiveCollege, growthLabel, loadHistory, recordFrom, recordFromText } from '../career/history';
import { coachOf, paperName, pollRank, rivalOf, rivalTrophy, statePoll, storyline, weatherFor, weatherText, yds } from '../career/news';
import { copyText, exportText } from './export';
import { CollegeCareer, classOf, linked, loadCollege } from '../career/college';
import { CollegeScreens, classText, collegeYears } from './college';
import { type Kit, kitsFor } from '../sprites';
import { type TeamStats, newStats } from '../drive';
import type { Game } from '../game';
import type { IntroInfo } from '../intro';
import { DIFFICULTIES, type Difficulty, cycle, quarterName, stepQuarter } from '../settings';
import { clamp, lerp } from '../util';
import type { Photo } from '../photo';
import type { View } from '../view';
import { widthOf, write } from '../type';
import { type Rect, HELMET_W, T, accentOn, fill, helmet, inkOn, meter, rect, screenBg, slant, stars, starsWidth, theme } from './kit';
import { type Choice, ROW, SIDE, bottomButton, drawDuel, drawHome, figures, frame, homeLayout, personTop, poster, prose, teamTop, title } from './pages';
import { type Block, Book, type Filler, colW, head, menuRow, nice, para, ratingBlocks, rosterBlocks, say, space, together } from './book';
import { P, caption, edition, fitHead, headline, kicker, photo, print, spinIn, starRow, thin } from './paper';
import * as press from './press';
import { dayText, masthead } from './press';
import { type Side, type Story, after, before, cap, some } from './stories';
import { know, line, nth, surname } from './words';
import { type Figure, figure, passer } from './portrait';
import { Backdrop } from './backdrop';
import { practicePage } from './practice';
import { Match } from '../match';
import { ball, cup, framed, medal, plaque, statue } from './art';
import { type Game as BoxGame, boxBlocks, picker } from './box';
import { careerBlocks, highSchoolYears, parts, seasonBlocks, teamBlocks } from './stats';

const WOOD = '#8a5a34', WOOD_DARK = '#5f3b22'; // (signing day's table)
type Screen = 'start' | 'create' | 'hub' | 'paper' | 'you' | 'team' | 'recruiting' | 'gameplan' | 'banquet' | 'ceremony' | 'history' | 'record' | 'gameday' | 'result' | 'summary' | 'signing' | 'done' | 'practice';
type Ctx = CanvasRenderingContext2D;
const NAV = ['Home', 'Paper', 'You', 'Team', 'Recruiting'] as const, NAV_SCREENS: Screen[] = ['hub', 'paper', 'you', 'team', 'recruiting'];
/** The screens that are newspaper pages. */
const PRINTED: Screen[] = ['paper', 'banquet', 'history', 'record', 'result', 'summary', 'done'];
const PAPER = ['News', 'Schedule', 'Standings', 'Rankings', 'Box score'] as const, BOX = 4;

const cleanName = (s: string) => s.toUpperCase().replace(/[^A-Z' -]/g, '').trim().slice(0, 10);
/** A stable pick from a list, by a string (so a screen redrawn every frame doesn't flicker). */
const pickBy = <T>(key: string, list: T[]): T => list[[...key].reduce((t, ch) => (t * 31 + ch.charCodeAt(0)) % 100003, 11) % list.length];
const HOUSE: [string, string] = ['#1d2b53', '#ffd23f'];
const DIFF_NOTE: Record<Difficulty, string> = { rookie: 'Weaker teams, easier stars', pro: 'The standard career', allpro: 'Better teams, stars are hard' };
const diffName = (d: string) => nice(DIFFICULTIES.find((x) => x.id === d)?.name ?? 'PRO');
const archName = (a: string) => nice(ARCHETYPES.find((x) => x.id === a)?.name ?? a.toUpperCase());

/** "150 TKL 7 SACKS" -> "150 tackles, 7 sacks". */
const statLine = (t: string): string => t.replace(/(\d+)\/(\d+) /, '$1 of $2, ').replace(/ RUSH YDS/, ' yards rushing,').replace(/ YDS/, ' yards,').replace(/ REC/, ' catches,').replace(/(TKL|SACKS) (?=\d)/, '$1, ').replace('TKL', 'tackles').replace('SACKS', 'sacks').replace(/ TD$/, ' touchdowns');

export class CareerScreens extends Book {
  screen: Screen = 'start';
  career: Career | null = null;
  plan: GamePlan | null = null;
  lastLog: WeekLog | null = null;
  battleBefore: number | null = null;
  erasing = false; // ERASE THIS CAREER was touched: keep him, or not
  noNew = ''; // why there can't be a new career right now
  now: CollegeCareer | null = null; // where he is, once he's in college (the start page)
  others: Saved[] = []; // your other careers (the start page)
  pick: string | null = null; // recruiting / signing day: the school tapped once (tap again to confirm)
  exportNote: { text: string; color: string; until: number } | null = null; // EXPORT SAVE feedback
  paperTab = 0; // NEWS / SCHEDULE / STANDINGS / RANKINGS / BOX SCORE
  boxAt: number | null = null; // the box score that's open: which of this season's games (null: the last one)
  youPart = 0; // RATINGS / SEASON / CAREER
  teamPart = 0; // ROSTER / STATS
  private storyCache: { key: string; story: string | null } | null = null; // the hub's storyline for the next game
  // character creation
  first = 'JAKE';
  last = 'MOORE';
  stateIdx = STATES.findIndex((s) => s.id === 'TX');
  arch: Archetype = 'pocket';
  diff: Difficulty = 'pro';
  banquetSeen = -1; // the season whose awards night you've seen (it comes before the yearbook)
  ceremonyAt = 0; // signing day: when the hats went on the table
  history: CareerRecord[] = []; // PAST CAREERS (loaded when opened)
  private picture: Photo | null = null; // from your last game
  private printedAt = 0; // when the paper with your last game came out
  private met = 0; // whose schools' names the texts know
  recordIdx = 0; // the past career being looked at

  college: CollegeScreens;
  private backdrop: Backdrop;
  constructor(private game: Game) { super(); this.backdrop = new Backdrop(game); this.college = new CollegeScreens(game, this); }

  /** Is he in college already? */
  private get inCollege(): boolean { const cs = loadCollege(), c = this.career; return !!cs && !!c && linked(cs.seed) === (c.s.seed | 0); }

  /** GO TO COLLEGE (the trophy case): his college career, started from his high school one, or where he is in it. Tests call it too. */
  goToCollege(): CollegeCareer | null {
    const c = this.career;
    if (!c || c.s.phase !== 'done' || !c.s.recruit.signed) return null;
    tidyCareers(); // (somebody else's college save gets its own place)
    const cs = loadCollege(), cc = cs && this.inCollege ? new CollegeCareer(cs) : CollegeCareer.fromHighSchool(c.s);
    this.college.open(cc);
    return cc;
  }

  /** From the title screen's CAREER button: your careers. */
  open(): void {
    tidyCareers();
    const saved = loadCareer(), cs = loadCollege();
    if (saved?.seed !== this.career?.s.seed) this.picture = null;
    this.career = saved ? new Career(saved) : null;
    this.now = cs ? new CollegeCareer(cs) : null;
    this.others = otherCareers();
    this.erasing = false;
    this.noNew = '';
    if (this.career?.s.phase === 'done') archive(recordFrom(this.career.s)); // a career that graduated before PAST CAREERS existed
    if (cs) archiveCollege(cs);
    if (!this.career && !cs && !this.others.length && !loadHistory().length) this.newCreate();
    else this.screen = 'start';
    this.game.showCareer(this);
  }

  /** CONTINUE: where he is now. */
  private resume(): void { if (this.now) this.college.open(this.now); else this.toHub(); }
  /** Another one of your careers: he's the open one now. */
  private change(id: number): void { if (switchTo(id)) this.open(); }
  /** NEW CAREER: the ones you have are kept, up to a few. */
  private another(): void {
    const open = openCareer();
    if (this.others.length + (open && !isOver(open) ? 1 : 0) >= MAX_CAREERS) { this.noNew = `${MAX_CAREERS} at most: erase one first`; this.screen = 'start'; return; }
    this.newCreate();
  }
  private erase(): void {
    const cs = loadCollege();
    if (this.career) archive(recordFrom(this.career.s)); // (kept if he finished high school)
    if (cs) archiveCollege(cs, true);
    eraseCareer();
    const next = otherCareers()[0];
    if (next) switchTo(careerId(next));
    this.open();
  }
  /** One of the others, in a line. */
  private about(o: Saved): { name: string; note: string; colors: [string, string] } {
    const p = (o.college ?? o.hs!).player, name = nice(`${p.first} ${p.last}`);
    if (o.college) { const sc = college(o.college.schoolId)!; return { name, note: `${classText(classOf(o.college))}, ${nice(sc.name)}`, colors: sc.colors }; }
    const s = o.hs!, sc = s.teams[s.schoolId], to = s.phase === 'done' && s.recruit.signed ? college(s.recruit.signed) : null;
    return { name, note: to ? `Signed with ${nice(to.name)}` : `${nice(CLASS_NAMES[s.year])}, ${nice(sc.name)}`, colors: (to ?? sc).colors };
  }
  /** From college: back to the page with his high school years. */
  showHighSchool(): void { if (this.career) { this.screen = 'done'; this.game.showCareer(this); } }
  /** Which page a touch lands on (Game.page). */
  get at(): string { return ['career', this.screen, this.pick, this.erasing, this.career?.s.seed, this.now?.s.seed].join(); }

  private newCreate(): void {
    const n = randomName();
    this.first = n.first; this.last = n.last;
    this.diff = this.game.settings.difficulty;
    this.screen = 'create';
  }

  /** Tests: go to the screen for the career's phase. */
  toHubForTest(): void { this.toHub(); }

  private toHub(): void {
    const c = this.career!;
    const last = c.player.seasons[c.player.seasons.length - 1];
    this.screen = c.s.phase === 'summary' ? (last?.banquet && this.banquetSeen !== last.year ? 'banquet' : 'summary') : c.s.phase === 'signing' ? 'signing' : c.s.phase === 'done' ? 'done' : 'hub';
    this.pick = null;
    this.game.showCareer(this);
  }

  // ---------- actions ----------

  /** Creates the career (tests call this directly). */
  create(first = this.first, last = this.last, stateId = STATES[this.stateIdx].id, arch = this.arch): Career {
    const cs = loadCollege();
    if (this.career) archive(recordFrom(this.career.s));
    if (cs) archiveCollege(cs);
    if (!switchTo(null)) { this.noNew = 'No room left on this phone'; this.screen = 'start'; return this.career!; } // (the career that was open waits in the list)
    this.now = null;
    this.career = Career.create(first, last, stateId, arch, Number(this.game.settings.quarter) * 60, this.diff);
    this.screen = 'hub';
    return this.career;
  }

  /** GAME DAY: sets up the week's game; a week on the sideline goes straight to its result. */
  gameDay(): void {
    const c = this.career!;
    this.battleBefore = c.s.role === 'backup' ? c.s.battle : null;
    const plan = c.prepareGame();
    if (!plan) { this.toHub(); return; }
    this.plan = plan;
    if (plan.kind === 'none') { this.finish(); return; }
    this.screen = 'gameday';
  }

  /** TAKE THE FIELD */
  play(): void {
    const c = this.career!, plan = this.plan!, sc = c.school;
    const shift = c.oppShift; // difficulty: how good the other teams play
    this.game.playCareerGame({
      difficulty: c.difficulty,
      schools: { you: { name: sc.name, mascot: sc.mascot }, cpu: { name: plan.opp.name, mascot: plan.opp.mascot } },
      card: { story: plan.rival ? `RIVALRY WEEK: ${c.trophy}` : plan.story, weather: weatherText(plan.weather) },
      weather: { sky: plan.weather.sky, night: plan.weather.night },
      match: plan.match, you: c.rosterWithYou(), opp: plan.oppRoster,
      units: { you: plan.units.you, cpu: { off: plan.units.cpu.off + shift, def: plan.units.cpu.def + shift } },
      kits: this.kits(plan),
      crowd: plan.rec.home === c.s.schoolId
        ? { home: c.school.colors, away: plan.opp.colors, homeName: c.school.mascot }
        : { home: plan.opp.colors, away: c.school.colors, homeName: plan.opp.mascot },
      intro: this.introFor(plan), script: plan.script,
      simDefense: c.s.defense === 'sim', coachCalls: c.s.calls !== 'you', endAtHalf: plan.endAtHalf, label: plan.label,
      onDone: (_m, stint) => this.finish(stint),
    });
  }

  /** The pregame show: only for a game you start from the opening kickoff. */
  private introFor(plan: GamePlan): IntroInfo | undefined {
    const c = this.career!, m = plan.match, sc = c.school, o = plan.opp;
    if (m.quarter > 1 || m.clock < m.quarterSeconds || m.score.you + m.score.cpu > 0) return undefined;
    const ev = c.eventText(plan.rec);
    const story = plan.rival ? `RIVALRY WEEK: ${c.trophy}` : plan.story ?? (ev?.tag === 'ON TV' ? 'FRIDAY NIGHT LIVE' : null);
    return {
      home: plan.rec.home === c.s.schoolId ? 'you' : 'cpu', top: story ?? (plan.rec.round ? 'STATE PLAYOFFS' : `WEEK ${plan.rec.week}`), big: !!story,
      names: { you: sc.name, cpu: o.name }, mascots: { you: sc.mascot, cpu: o.mascot }, abbrs: { you: sc.abbr, cpu: o.abbr },
      colors: { you: sc.colors, cpu: o.colors },
    };
  }

  /** Uniforms: the home team in its colours, the visitors in white. */
  private kits(plan: GamePlan): { you: Kit; cpu: Kit } {
    const me = this.career!.school, home = plan.rec.home === this.career!.s.schoolId;
    const k = home ? kitsFor(me.colors, plan.opp.colors) : kitsFor(plan.opp.colors, me.colors);
    return home ? { you: k.home, cpu: k.away } : { you: k.away, cpu: k.home };
  }

  /** The game is over (or your part of it): record it and show the week's result. */
  finish(stint?: TeamStats): void {
    const c = this.career!, plan = this.plan!;
    this.lastLog = c.finishGame(plan, stint);
    this.plan = null;
    this.screen = 'result';
    this.boxAt = null;
    this.printedAt = performance.now();
    this.picture = stint || this.lastLog.kind !== 'none' ? this.game.photos.best : null;
    this.game.photos.load();
    this.game.showCareer(this);
  }


  private save(): void {
    // the career saves itself after every week; small changes (focus, defense) save here
    if (this.career) saveCareer(this.career.s);
  }

  /** EXPORT SAVE: copies the save as text (runs on the finger lifting, for the clipboard). */
  exportSave(): void {
    const text = exportText();
    copyText(text).then((ok) => {
      this.exportNote = ok
        ? { text: `Copied (${Math.ceil(text.length / 1024)} KB): paste it into your chat`, color: P.ink, until: performance.now() + 6000 }
        : { text: 'Copy it from the box', color: P.ink, until: performance.now() + 4000 };
    });
  }

  private editName(): void {
    try {
      const raw = window.prompt('Your name (first last)', `${this.first} ${this.last}`);
      if (!raw) return;
      const parts = raw.trim().split(/\s+/);
      const f = cleanName(parts[0] ?? ''), l = cleanName(parts.slice(1).join(' '));
      if (f) this.first = f;
      if (l) this.last = l;
    } catch { /* no prompt available */ }
  }

  // ---------- past careers ----------

  openHistory(): void {
    this.history = loadHistory();
    const c = this.career;
    if (c && c.s.phase !== 'done') this.history.unshift({ ...recordFrom(c.s), status: 'active' }); // the career in progress, live
    this.screen = 'history';
  }

  /** IMPORT: a pasted EXPORT SAVE goes into PAST CAREERS (read from the clipboard, or typed into a box). */
  importCareer(): void {
    const done = (text: string | null) => {
      const rec = text ? recordFromText(text) : null;
      const ok = rec?.status === 'graduated';
      if (ok) { archive(rec!); this.openHistory(); }
      this.flash = ok ? { text: `Added ${nice(rec!.first)} ${nice(rec!.last)}`, color: P.ink, until: performance.now() + 4000 }
        : { text: rec ? 'Only finished careers are kept' : text ? "That isn't a career save" : 'Nothing to import', color: P.spot, until: performance.now() + 4000 };
    };
    const ask = () => { try { done(window.prompt('Paste an exported save', '')); } catch { done(null); } };
    const clip = navigator.clipboard as Clipboard | undefined;
    if (clip?.readText) clip.readText().then((t) => (recordFromText(t) ? done(t) : ask()), ask);
    else ask();
  }


  // ---------- the pages ----------

  protected where(): string { return [this.screen, this.paperTab, this.boxAt, this.youPart, this.teamPart].join(); }

  /** "Aug. 28": high school plays on Fridays, from the end of August. */
  private date(week: number, off = 0): string { return dayText(new Date(2026, 7, 28 + 7 * (week - 1) + off)); }
  private paperOf(name: string, id: number): string { return nice(paperName(name, id)); }

  protected page(ctx: Ctx, v: View): void {
    const c = this.career;
    if (c && c.s.seed !== this.met) { this.met = c.s.seed; know([...c.s.teams.flatMap((t) => [t.name, t.mascot]), ...(c.s.nation?.teams ?? []).map((t) => t.name), c.player.first, c.player.last, c.trophy]); }
    const mine = c && !['start', 'create', 'history', 'record'].includes(this.screen);
    theme(mine ? c.school.colors : undefined);
    if (PRINTED.includes(this.screen)) this.setType(mine ? c : null);
    else if (this.screen !== 'hub') screenBg(ctx, v);
    switch (this.screen) {
      case 'start': this.renderStart(ctx, v); break;
      case 'create': this.renderCreate(ctx, v); break;
      case 'hub': this.renderHub(ctx, v); break;
      case 'paper': press.sheet(this, ctx, v); this.renderPaper(ctx, v); break;
      case 'you': this.renderYou(ctx, v); break;
      case 'team': this.renderTeam(ctx, v); break;
      case 'recruiting': this.renderRecruiting(ctx, v); break;
      case 'gameplan': this.renderGamePlan(ctx, v); break;
      case 'practice': this.renderPractice(ctx, v); break;
      case 'banquet': press.sheet(this, ctx, v); this.renderBanquet(ctx, v); break;
      case 'history': press.sheet(this, ctx, v); this.renderHistory(ctx, v); break;
      case 'record': press.sheet(this, ctx, v); this.renderRecord(ctx, v); break;
      case 'ceremony': this.renderCeremony(ctx, v); break;
      case 'gameday': this.renderGameday(ctx, v); break;
      case 'result': spinIn(ctx, v, (performance.now() - this.printedAt) / 1000, () => { press.sheet(this, ctx, v); this.renderResult(ctx, v); }); break;
      case 'summary': press.sheet(this, ctx, v); this.renderSummary(ctx, v); break;
      case 'signing': this.renderSigning(ctx, v); break;
      case 'done': press.sheet(this, ctx, v); this.renderDone(ctx, v); break;
    }
    if (c && (NAV_SCREENS.includes(this.screen) || this.screen === 'gameplan')) {
      const rs = c.s.recruit, n = rs.offers.length;
      this.nav(ctx, v, NAV, NAV_SCREENS.indexOf(this.screen), (i) => { this.screen = NAV_SCREENS[i]; this.pick = null; }, [, , , , rs.committed ? undefined : n ? `${n}` : undefined]);
    }
  }
  /** The town's paper, today's date, and the second colour it's printed in. */
  private setType(c: Career | null): void {
    edition(c?.school.colors);
    Object.assign(masthead, { paper: c ? this.paperOf(c.school.name, c.school.id) : 'Pig Skin', day: !c ? '' : c.s.phase === 'season' ? `Friday, ${this.date(Math.min(c.s.week, 15))}` : c.s.phase === 'signing' || c.s.phase === 'done' ? 'Signing day' : 'December' });
  }

  // ---------- before a career ----------

  /** Your careers: the one that's open (who he is, where he is now, CONTINUE), the others, a new one. */
  private renderStart(ctx: Ctx, v: View): void {
    const c = this.career, cc = this.now, p = cc?.player ?? c?.player, sc = cc?.school ?? c?.school, land = v.landscape;
    const ph = land ? v.h : 150, pw = land ? Math.round(v.w * 0.44) : v.w, colors = sc?.colors ?? HOUSE, P = rect(-v.before, -v.top, land ? pw + v.before : v.w + v.before + v.after, land ? ph + v.top + v.below : ph + v.top);
    poster(ctx, P, colors, sc?.abbr);
    ctx.save(); ctx.beginPath(); ctx.rect(P.x, P.y, P.w, P.h); ctx.clip();
    const tall = land ? 168 : 140;
    figure(ctx, passer(p ? displayName(p) : 'QB', kitsFor(colors, ['#ffffff', '#222222']).home, p ? jerseyNo(p) : 12), pw - (land ? 42 : 48), (land ? v.h : ph) + tall * 0.17, tall);
    ctx.restore();
    this.onPoster(ctx, v, colors, () => { if (this.erasing) this.erasing = false; else this.game.showTitle(); });
    const ink = inkOn(colors[0]);
    write(ctx, 'CAREER', SIDE, land ? 30 : 32, { size: 14, face: 'show', color: ink });
    if (p && sc) {
      const y = land ? 96 : 98, signed = c?.s.recruit.signed ? college(c.s.recruit.signed) : null;
      const [where, when] = cc ? [`${classText(cc.classLabel)}, ${nice(sc.name)}`, cc.s.phase === 'done' ? 'College complete' : cc.nextGame ? `Week ${cc.nextGame.week}, ${cc.record().text}` : `${cc.record().text}, ${say(cc.finish()).toLowerCase()}`]
        : [`${nice(CLASS_NAMES[c!.s.year])}, ${nice(sc.name)}`, c!.s.phase === 'done' ? (signed ? `Signed with ${nice(signed.name)}` : 'High school complete') : `${nice(c!.weekName)}, ${c!.record().text}`];
      write(ctx, nice(`${p.first} ${p.last}`), SIDE, y, { size: 7, face: 'bold', color: ink, max: pw - 90 });
      write(ctx, where, SIDE, y + 12, { size: 5, color: ink, max: pw - 90 });
      write(ctx, when, SIDE, y + 21, { size: 5, color: ink, max: pw - 90 });
    }
    const x = land ? pw + 14 : SIDE, w = v.w - x - SIDE, gold = land ? 25 : 30, h = land ? 21 : 25;
    let y = land ? 14 : ph + 12;
    if (this.erasing && p) { // (KEEP is where the finger isn't going: the way to erase him is further down)
      const name = nice(`${p.first} ${p.last}`), left = c?.s.phase === 'done' ? " What he's done so far stays in Past careers." : '';
      y = prose(ctx, `Erase ${name}'s career? It can't be brought back.${left}`, x, y, w, { size: 5.4, color: C.white }) + 6;
      this.go(ctx, 'keep', rect(x, y, w, gold), `KEEP ${p.first}`, () => { this.erasing = false; });
      this.button(ctx, 'erase', rect(x, y + gold + 8, w, h), `Erase ${name}`, () => this.erase(), C.orange);
      return;
    }
    const over = cc?.s.phase === 'done';
    if (p && !over) { this.go(ctx, 'continue', rect(x, y, w, gold), 'CONTINUE', () => this.resume()); y += gold + (land ? 6 : 7); }
    else { this.go(ctx, 'new', rect(x, y, w, gold), 'NEW CAREER', () => this.another()); y += gold + (land ? 6 : 7); }
    const note = this.exportNote && performance.now() < this.exportNote.until ? this.exportNote.text : 'Copies it as text';
    const item = (id: string, text: string, n: string, act: () => void, color?: string): Block => ({ h, draw: (bx, by, bw) => menuRow(this, ctx, id, rect(bx, by, bw, h), text, n, act, color) });
    this.flow(ctx, v, rect(0, y - 2, v.w, v.h - y + 2), [
      ...this.others.map((o): Block => { const who = this.about(o); return { h, draw: (bx, by, bw) => {
        menuRow(this, ctx, `other-${careerId(o)}`, rect(bx, by, bw, h), who.name, who.note, () => this.change(careerId(o)), C.white, 11 * HELMET_W + 5);
        helmet(ctx, bx, by + h / 2 - 5.5, 11, who.colors);
      } }; }),
      ...(over && p ? [item('continue', 'Look back', `${nice(p.first)}'s whole career`, () => this.resume())] : []),
      ...(p && !over ? [item('new', 'New career', this.noNew || (this.others.length ? '' : `${nice(p.first)}'s is kept`), () => this.another(), this.noNew ? C.orange : C.white)] : []),
      item('history', 'Past careers', '', () => this.openHistory()),
      ...(p ? [item('export', 'Export save', note, () => { this.game.afterTap = () => this.exportSave(); }), item('wipe', 'Erase this career', '', () => { this.erasing = true; }, T.dim)] : []),
    ], null, 1, x, w);
  }

  private createChoices(): Choice[] {
    const a = ARCHETYPES.find((x) => x.id === this.arch)!;
    return [
      { id: 'state', name: 'Home state', value: nice(STATES[this.stateIdx].name) },
      { id: 'arch', name: 'Style', value: nice(a.name), hint: `${say(a.note)}` },
      { id: 'diff', name: 'Difficulty', value: diffName(this.diff), hint: DIFF_NOTE[this.diff] },
    ];
  }
  /** A way back at the top of a poster page. */
  private onPoster(ctx: Ctx, v: View, colors: [string, string], act: () => void): void {
    ctx.strokeStyle = inkOn(colors[0]); ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const y = v.landscape ? 14 : 16;
    ctx.beginPath(); ctx.moveTo(SIDE + 4, y - 3.8); ctx.lineTo(SIDE, y); ctx.lineTo(SIDE + 4, y + 3.8); ctx.stroke();
    this.on('back', rect(0, 0, 60, y + 14), act);
  }
  private renderCreate(ctx: Ctx, v: View): void {
    const land = v.landscape, a = ARCHETYPES.find((x) => x.id === this.arch)!, ab = abilityOf({ archetype: this.arch });
    const ph = land ? 74 : 116, P = rect(-v.before, -v.top, v.w + v.before + v.after, ph + v.top);
    poster(ctx, P, HOUSE);
    ctx.save(); ctx.beginPath(); ctx.rect(P.x, P.y, P.w, P.h); ctx.clip();
    const tall = land ? 104 : 128;
    figure(ctx, passer(`${this.first[0]}.${this.last}`, kitsFor(HOUSE, ['#ffffff', '#222222']).home, 12, this.arch === 'dual' ? 'idle' : this.arch === 'gunslinger' ? 'cock' : 'hold', this.arch === 'gunslinger' ? 2.3 : 2.7), v.w - 46, ph + tall * 0.3, tall);
    ctx.restore();
    this.onPoster(ctx, v, HOUSE, () => { if (this.career || this.now || this.others.length) this.screen = 'start'; else this.game.showTitle(); });
    write(ctx, 'Your quarterback', SIDE, land ? 24 : 32, { size: 5, color: T.dim });
    write(ctx, `${this.first} ${this.last}`, SIDE, land ? 34 : 43, { size: land ? 11 : 12, face: 'show', max: v.w - (land ? 100 : 84) });
    const by = land ? 53 : 68, bh = land ? 15 : 18;
    this.button(ctx, 'reroll', rect(SIDE, by, 50, bh), 'New name', () => { const n = randomName(); this.first = n.first; this.last = n.last; });
    this.button(ctx, 'rename', rect(SIDE + 53, by, 38, bh), 'Type it', () => this.editName());
    const top = ph + (land ? 4 : 8), B = bottomButton(v);
    this.choices(ctx, v, this.createChoices(), top, (id, dir) => {
      if (id === 'state') this.stateIdx = (this.stateIdx + dir + STATES.length) % STATES.length;
      if (id === 'arch') this.arch = cycle(ARCHETYPES, this.arch, dir) as Archetype;
      if (id === 'diff') this.diff = cycle(DIFFICULTIES, this.diff, dir) as Difficulty;
    });
    const nums: [string, string][] = [['acc', 'Accuracy'], ['arm', 'Arm'], ['dec', 'Reads'], ['spd', 'Speed']].map(([k, n]) => [`${a.base[k as 'acc']}`, n]);
    if (land) { const cw = (v.w - 2 * SIDE - 16) / 2; figures(ctx, SIDE + cw + 16, top + 29, cw, nums, 8); this.go(ctx, 'start', B, 'START CAREER', () => { this.create(); }); return; }
    let y = figures(ctx, SIDE, top + 3 * 29 + 6, v.w - 2 * SIDE, nums, 9) + 2;
    if (y + 24 < B.y) y = prose(ctx, `He unlocks ${nice(ab.name)} at ${{ acc: 'accuracy', arm: 'arm', dec: 'reads', spd: 'speed' }[ab.key as 'acc']} ${ab.at}.`, SIDE, y, v.w - 2 * SIDE, { size: 5 }) + 2;
    if (y + 24 < B.y) prose(ctx, 'You start as a sophomore backup. Win the job, win state, get recruited.', SIDE, y, v.w - 2 * SIDE, { size: 5, color: T.faint });
    this.go(ctx, 'start', B, 'START CAREER', () => { this.create(); });
  }

  // ---------- the front page ----------

  private passer(pose?: Figure['pose'], yaw?: number): Figure { const c = this.career; return c ? passer(displayName(c.player), kitsFor(c.school.colors, ['#ffffff', '#222222']).home, jerseyNo(c.player), pose, yaw) : passer('QB', kitsFor(HOUSE, ['#ffffff', '#222222']).home, 12, pose, yaw); }
  private side(id: number): Side { const c = this.career!, t = c.team(id); return { town: nice(t.name), mascot: nice(t.mascot), rec: c.record(id).text, rank: pollRank(c.s.poll, id) ?? 0 }; }
  /** "Friday night". */
  private when(week: number, round?: GameRec['round']): string { const c = this.career!, q = weatherFor(c.s.seed, c.s.year, week, STATES.find((x) => x.id === c.s.state)!.region, round); return `${nice(q.time.split(' ')[0])} ${q.night ? 'night' : 'afternoon'}`; }
  /** The lead story before the next game. */
  private preview(g: GameRec): Story {
    const c = this.career!, s = c.s, p = c.player, o = c.opponentOf(g), rival = c.isRival(g), ser = c.rivalSeries(), l = s.log.at(-1);
    let streak = 0;
    for (const q of s.log.slice().reverse()) { const won = q.us > q.them; if (streak && won !== streak > 0) break; streak += won ? 1 : -1; }
    const tag = this.storyOf(g), ev = c.eventText(g), round = g.round, mascot = nice(c.school.mascot), town = nice(c.school.name), q = weatherFor(s.seed, s.year, g.week, STATES.find((x) => x.id === s.state)!.region, round);
    const tot = this.seasonTotals();
    return before({
      first: nice(p.first), last: nice(p.last), cls: CLASS_NAMES[s.year].toLowerCase(), style: archName(p.archetype).toLowerCase(), seed: s.seed + s.week,
      backup: s.role === 'backup' ? { starter: surname(s.starter?.name ?? 'A SENIOR'), battle: s.battle } : null,
      us: this.side(s.schoolId), opp: this.side(o.id), at: g.home === s.schoolId ? 'home' : 'away', when: this.when(g.week, round),
      game: round ? { R1: 'the first round', QF: 'the state quarterfinal', SF: 'the state semifinal', F: 'the state championship' }[round] : null, left: round ? { R1: 4, QF: 3, SF: 2, F: 1 }[round] : 0, title: 'a state title',
      rival: rival ? { prize: this.prize(), w: ser.w, l: ser.l } : null,
      tag: tag === 'HOMECOMING' ? `Homecoming brings ${nice(o.name)} to ${town}` : tag === 'SENIOR NIGHT' ? `Last home game for ${town} seniors` : tag === 'UNDEFEATED SHOWDOWN' ? `Somebody's first loss: ${mascot} face ${nice(o.name)}` : null,
      season: tot, games: s.log.filter((x) => x.kind !== 'none').length, streak, was: l ? { opp: nice(c.team(l.opp).name), us: l.us, them: l.them } : null,
      more: [...(ev ? [`${say(ev.text).replace('evaluate you', `look at ${nice(p.last)}`)}.`] : []), `Expect ${{ CLEAR: 'clear skies', CLOUDY: 'clouds', RAIN: 'rain', WIND: 'wind', FOG: 'fog', SNOW: 'snow' }[q.sky]} and ${q.temp} degrees at kickoff.`],
    });
  }
  /** "the Old Oak Bucket". */
  private prize(seed = this.career!.s.seed): string { return nice(rivalTrophy(seed)).replace(/^The/, 'the'); }

  /** Home: the school's field on game night, you on it, the next game; the paper lies there with what's new. */
  private renderHub(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, sc = c.school, g = c.nextGame, backup = s.role === 'backup', L = homeLayout(v), us = this.side(s.schoolId), rival = !!g && c.isRival(g);
    const kit = kitsFor(sc.colors, ['#ffffff', '#222222']).home, q = weatherFor(s.seed, s.year, g?.week ?? 14, STATES.find((x) => x.id === s.state)!.region, g?.round);
    ctx.clearRect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below);
    this.backdrop.draw(v, { name: sc.name, mascot: sc.mascot, colors: sc.colors, kit, big: false, light: q.night ? 'night' : 'day', snow: q.sky === 'SNOW' });
    const team = (id: number) => { const t = c.team(id), k = pollRank(s.poll, id); return { name: t.name, note: `${k ? `No. ${k}, ` : ''}${c.record(id).text}`, colors: t.colors, you: id === s.schoolId }; };
    const story = g ? this.storyOf(g) : null, ev = g ? c.eventText(g) : null;
    drawHome(ctx, v, {
      school: sc, record: `${us.rec}${us.rank ? `, No. ${us.rank} in the state` : ''}`, you: `${p.first} ${p.last}`, ovr: qbOvr(p), what: backup ? `${nice(CLASS_NAMES[s.year])}, backup` : nice(CLASS_NAMES[s.year]), figure: this.passer(backup ? 'hips' : 'hold', 2.75),
      stars: backup ? undefined : s.recruit.stars, battle: backup ? { value: s.battle, starter: surname(s.starter?.name ?? 'THE STARTER') } : undefined,
      next: g ? {
        over: rival ? `Rivalry week: ${this.prize()}` : g.round ? nice(ROUND_NAMES[g.round]) : story ? `${nice(c.weekName)}: ${say(story)}` : nice(c.weekName), hot: rival || !!g.round,
        teams: [team(g.away), team(g.home)], middle: 'at', line: ev ? say(ev.text) : `${this.when(g.week, g.round)}, ${g.home === s.schoolId ? 'at home' : 'on the road'}`,
      } : null,
      done: say(c.finish()), play: 'PLAY', practice: g ? { text: 'Practice', on: c.practiced } : null,
    });
    this.setType(c);
    const l = this.leadStory(ctx), N = L.paper;
    press.folded(ctx, N.x, N.y, N.w, N.h, v.landscape ? -0.07 : -0.09, masthead.paper, l.story.head, l.photo);
    this.on('paper', rect(N.x - N.w / 2, N.y - N.h / 2, N.w, N.h), () => { this.screen = 'paper'; this.paperTab = 0; });
    this.on('gear', L.gear, () => { this.screen = 'gameplan'; });
    if (g) { this.on('practice', L.practice, () => { this.screen = 'practice'; }); this.on('play', L.play, () => this.gameDay()); }
  }
  /** What's special about the next game, if anything (worked out once a week). */
  private storyOf(g: GameRec): string | null {
    const s = this.career!.s, key = `${s.year}:${s.week}:${s.log.length}`;
    if (this.storyCache?.key !== key) this.storyCache = { key, story: storyline({ rec: g, teams: s.teams, games: s.games, mySchool: s.schoolId, seed: s.seed, year: s.year, poll: s.poll, natPoll: s.nation?.poll }) };
    return this.storyCache.story;
  }

  private renderPractice(ctx: Ctx, v: View): void {
    const c = this.career!, script = c.weekScript(), g = c.nextGame;
    if (!script || !g) { this.screen = 'hub'; return; }
    practicePage(this, ctx, v, {
      script, coach: nice(coachOf(c.school.name)), opp: nice(c.opponentOf(g).name), backup: c.s.role === 'backup',
      run: () => this.practice(true), free: () => this.practice(false), game: () => this.gameDay(), back: () => { this.screen = 'hub'; },
    });
  }
  /** Onto the practice field: your team in its colours against the second team, who play like this week's opponent. */
  practice(scripted: boolean): void {
    const c = this.career!, sc = c.school, w = c.weekScript(), g = c.nextGame, k = kitsFor(sc.colors, sc.colors);
    if (!w || !g) return;
    const opp = c.opponentRoster(c.opponentOf(g), c.oppShift), match = new Match('you', 900);
    match.names.you = sc.abbr;
    this.game.startPractice({ script: scripted ? w : undefined, style: w.style, onRep: () => this.save(), onDone: () => { this.screen = 'practice'; this.game.showCareer(this); } }, {
      difficulty: c.difficulty, match, you: c.rosterWithYou(), opp, units: { you: { off: 0, def: 0 }, cpu: { off: 0, def: 0 } }, simDefense: true, coachCalls: false, endAtHalf: false, label: '',
      schools: { you: { name: sc.name, mascot: sc.mascot }, cpu: { name: sc.mascot, mascot: sc.mascot } }, kits: { you: k.home, cpu: k.away },
      crowd: { home: sc.colors, away: sc.colors, homeName: sc.mascot }, onDone: () => undefined,
    });
  }

  /** How you play career games, and the way out. */
  private renderGamePlan(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, F = frame(v);
    title(ctx, v, 'OPTIONS');
    const list: Choice[] = [
      { id: 'calls', name: 'Play calling', value: s.calls === 'you' ? 'You' : 'Coach', hint: s.calls === 'you' ? 'You pick every play' : 'Coach calls, you run it' },
      { id: 'defense', name: 'Defense', value: s.defense === 'play' ? 'You play' : 'Simulated', hint: s.defense === 'play' ? "You're the middle linebacker" : 'You only play offense' },
      { id: 'diff', name: 'Difficulty', value: diffName(c.difficulty), hint: DIFF_NOTE[c.difficulty] },
      { id: 'quarter', name: 'Quarters', value: nice(quarterName(s.quarter)).toLowerCase(), hint: 'From your next game on' },
    ];
    const top = v.landscape ? F.top : 32;
    this.choices(ctx, v, list, top, (id, dir) => {
      if (id === 'calls') s.calls = s.calls === 'you' ? 'coach' : 'you';
      if (id === 'defense') s.defense = s.defense === 'play' ? 'sim' : 'play';
      if (id === 'diff') c.setDifficulty(cycle(DIFFICULTIES, c.difficulty, dir) as Difficulty);
      if (id === 'quarter') s.quarter = stepQuarter(s.quarter, dir);
      this.save();
    });
    const y = top + (v.landscape ? 2 * 25 : 4 * 29) + 6, h = v.landscape ? 20 : 25, w = v.w - 2 * SIDE;
    menuRow(this, ctx, 'export', rect(SIDE, y, w, h), 'Export save', 'Copies it as text', () => { this.game.afterTap = () => this.exportSave(); });
    menuRow(this, ctx, 'quit', rect(SIDE, y + h, w, h), 'Main menu', 'Your career is saved', () => this.game.showTitle());
    this.note(ctx, SIDE, y + 2 * h + 6, w, this.exportNote);
  }

  // ---------- the season ----------

  /** The paper: the news, the schedule, standings, rankings, the box score of any game. */
  private renderPaper(ctx: Ctx, v: View): void {
    const c = this.career!, i = this.paperTab, us = this.side(c.s.schoolId);
    press.tabs(this, ctx, v, ['', 'Schedule', 'Standings', 'Rankings', 'Box score'][i], PAPER, i, (k) => { this.paperTab = k; this.boxAt = null; }, i ? `${us.mascot}, ${us.rec}` : `${us.mascot} ${us.rec}${us.rank ? `, No. ${us.rank}` : ''}`, `C${i + 1}`);
    this.flow(ctx, v, press.body(v), [() => this.newsBlocks(ctx, v), () => this.scheduleBlocks(ctx, v), () => [...this.bracketBlocks(ctx, v), ...this.standingBlocks(ctx, v)], () => [...this.pollBlocks(ctx, v), space(8), ...this.stateBlocks(ctx, v), ...this.nationBlocks(ctx, v)], () => this.boxPage(ctx, v)][i](), this.seasonPhoto(ctx));
  }
  /** What the front page is about: your last game, or the next one before there was any. */
  private leadStory(ctx: Ctx): press.Lead {
    const c = this.career!, s = c.s, p = c.player, l = s.log.at(-1), g = c.nextGame, last = nice(p.last), pic = this.picture, backup = s.role === 'backup';
    const who = (r: Rect, pose: Figure['pose'], seed = s.week) => press.portrait(ctx, r, this.passer(pose, 2.95), c.school.colors, seed, { x: seed % 2 ? 0.38 : 0.62 });
    if (l) {
      const won = l.us > l.them;
      return { over: l.round ? nice(ROUND_NAMES[l.round]) : `Week ${l.week}`, story: this.report(l), photo: (r) => (pic ? press.gamePhoto(ctx, r, pic) : who(r, won ? (['point', 'flex', 'cheer'] as const)[l.week % 3] : 'sad', l.week)), caption: pic ? press.photoText(pic, last) : l.kind === 'none' ? `${nice(p.first)} ${last} did not play.` : `${nice(p.first)} ${last} after the ${Math.max(l.us, l.them)}-${Math.min(l.us, l.them)} ${won ? 'win' : 'loss'}.` };
    }
    const story: Story = g ? this.preview(g) : { head: `${nice(c.school.mascot)}: ${say(c.finish()).toLowerCase()}`, deck: `${nice(c.school.name)} finishes ${c.record().text}`, paras: [] };
    return { over: 'The season starts', story, photo: (r) => who(r, backup ? 'idle' : 'hold'), caption: backup ? `${nice(p.first)} ${last} (${jerseyNo(p)}) waits on the sideline.` : `${nice(p.first)} ${last} (${jerseyNo(p)}) leads the ${nice(c.school.mascot)}.` };
  }
  private newsBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, w = colW(v), g = c.nextGame, l = s.log.at(-1), next = g && l ? this.preview(g) : null, about = s.recruitFeed.filter((q, i, all) => !/\bSTARS?\b/.test(q) || all.findIndex((r) => /\bSTARS?\b/.test(r)) === i).slice(0, 5); // (how many stars: only the latest word)
    const others = l ? s.games.filter((q) => q.week === l.week && played(q) && q.home !== s.schoolId && q.away !== s.schoolId) : [];
    return [
      ...press.lead(ctx, v, this.leadStory(ctx)),
      ...(s.headlines?.length ? [space(3), press.head(ctx, 'Around the state'), ...s.headlines.map((q) => press.para(ctx, line(q), w))] : []),
      ...(next ? [space(6), ...press.feature(ctx, v, next.head, next.paras)] : []),
      ...(about.length ? [space(6), press.head(ctx, `About ${nice(c.player.last)}`), ...about.map((q) => press.para(ctx, press.item(q), w))] : []),
      ...(others.length ? [space(6), press.head(ctx, 'Scores'), ...others.map((q) => { const win = winnerOf(q), at = (id: number) => nice(c.team(id).name); return press.row(ctx, v, { name: `${at(win)} ${Math.max(q.hs!, q.as!)}, ${at(q.home === win ? q.away : q.home)} ${Math.min(q.hs!, q.as!)}`, note: q.ot ? 'overtime' : '' }); })] : []),
    ];
  }
  /** One of this season's games, as the box score wants it. */
  private boxGame(l: WeekLog): BoxGame | null {
    const c = this.career!, b = c.boxOf(l), o = c.team(l.opp), sc = c.school;
    if (!b) return null;
    const sky = l.weather ? say(l.weather).replace(/ - /g, ', ').replace(/([ap])m\b/gi, (_, a: string) => `${a.toUpperCase()}M`) : '';
    return {
      over: l.round ? nice(ROUND_NAMES[l.round]) : `Week ${l.week}`, note: [l.home ? 'At home' : 'On the road', sky].filter(Boolean).join('. '), ot: l.ot, me: displayName(c.player), mine: l.line, team: l.team, box: l.box,
      us: { town: nice(sc.name), abbr: sc.abbr, pts: l.us, stats: b.us }, them: { town: nice(o.name), abbr: o.abbr, pts: l.them, stats: b.them }, other: l.box?.qbs[0] ?? c.otherQb, qb: l.box?.qbs[1] ?? c.qbOf(o.id),
    };
  }
  private openBox(i: number): void { this.screen = 'paper'; this.paperTab = BOX; this.boxAt = i; }
  /** The box score of your last game, or any other one of this season. */
  private boxPage(ctx: Ctx, v: View): Block[] {
    const c = this.career!, log = c.s.log, i = clamp(this.boxAt ?? log.length - 1, 0, Math.max(0, log.length - 1)), l = log[i], g = l && this.boxGame(l), w = colW(v), name = (q: WeekLog) => (q.round ? { R1: '1st round', QF: 'Quarterfinal', SF: 'Semifinal', F: 'Final' }[q.round] : `Week ${q.week}`);
    if (!g) { const o = c.nextGame ? nice(c.opponentOf(c.nextGame).name) : ''; return [together([press.head(ctx, 'No games yet'), press.para(ctx, o ? `The first box score of the season is in here the morning after ${o}.` : 'The season is over.', w)])]; }
    const go = (k: number): [string, () => void] | null => (log[k] ? [name(log[k]), () => { this.boxAt = k; }] : null);
    return [picker(this, ctx, g, go(i - 1), go(i + 1)), ...boxBlocks(ctx, v, g, w)];
  }
  /** What's under the schedule: who's next. Under the rankings: who's first. */
  private seasonPhoto(ctx: Ctx): Filler | null {
    const c = this.career!, s = c.s, g = c.nextGame, first = s.poll?.[0];
    if (this.paperTab === 1 && g) { const o = c.opponentOf(g); return { draw: (r) => press.still(ctx, r, o.colors, o.id), text: `${nice(o.name)} (${c.record(o.id).text}) is next, ${g.home === s.schoolId ? 'at home' : 'on the road'} ${this.date(g.week)}.` }; }
    if (this.paperTab === 3 && first !== undefined) { const t = c.team(first); return { draw: (r) => press.still(ctx, r, t.colors, t.id), text: `No. 1 ${nice(t.name)} (${c.record(t.id).text}).` }; }
    return { draw: (r) => press.still(ctx, r, c.school.colors, this.paperTab), text: `${nice(c.school.name)} (${c.record().text}).` };
  }
  private scheduleBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, mine = s.games.filter((g) => g.home === s.schoolId || g.away === s.schoolId);
    const line = (g: GameRec) => {
      const o = c.opponentOf(g), home = g.home === s.schoolId, done = played(g), us = home ? g.hs : g.as, them = home ? g.as : g.hs, region = o.region === c.school.region && !g.round && g.week > 3, now = g.week === s.week && !done;
      const at = s.log.findIndex((l) => l.week === g.week), r = press.row(ctx, v, {
        lead: g.round ? '' : `${g.week}`, name: `${home ? '' : 'at '}${nice(o.name)}`, note: g.round ? nice(ROUND_NAMES[g.round]) : c.isRival(g) ? 'rival' : region ? 'region' : '', mine: now, bold: done && us! > them!,
        cells: [done ? press.score(us!, them!, g.ot) : { t: `${this.date(g.week)}   ${c.record(o.id).text}`, w: 44, color: P.soft }],
      });
      return at < 0 ? r : { ...r, draw: (x: number, y: number, w: number, top: boolean) => { this.on(`game-${g.week}`, rect(x - 3, y, w + 6, r.h), () => this.openBox(at)); r.draw(x, y, w, top); } };
    };
    const reg = mine.filter((g) => !g.round), po = mine.filter((g) => g.round);
    return [press.head(ctx, `${nice(c.school.name)} schedule`), ...reg.map(line), ...(po.length ? [space(6), press.head(ctx, 'Playoffs'), ...po.map(line)] : []), ...(s.log.length ? [space(3), press.aside(ctx, 'Touch a game for its box score.', colW(v))] : []), space(8), ...this.rivalStory(ctx, v)];
  }
  /** What the rivalry is about, under the schedule. */
  private rivalStory(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, o = c.team(c.rivalId), ser = c.rivalSeries(), g = s.games.find((q) => !q.round && (q.home === s.schoolId || q.away === s.schoolId) && c.opponentOf(q).id === o.id), town = nice(c.school.name), last = nice(c.player.last);
    const when = !g ? '' : played(g) ? ` This year ${winnerOf(g) === s.schoolId ? town : nice(o.name)} took it, ${Math.max(g.hs!, g.as!)}-${Math.min(g.hs!, g.as!)}.` : ` This year's game is on ${this.date(g.week)}${g.home === s.schoolId ? ' at home' : ` at ${nice(o.name)}`}.`;
    return press.feature(ctx, v, `Every year, ${this.prize()}`, [`${town} and ${nice(o.name)} play for ${this.prize()}, and it stays with the winner until the next one.${when}`, ser.w + ser.l === 1 ? `${last} ${ser.w ? 'won' : 'lost'} the only game played against the ${nice(o.mascot)} so far.` : ser.w + ser.l ? `${last} has won ${ser.w === 0 ? 'none' : ser.w} of ${some(ser.w + ser.l, 'game')} against the ${nice(o.mascot)}.` : `${last} has not played against the ${nice(o.mascot)} yet.`]);
  }
  private standingBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, regular = s.games.filter((g) => !g.round), n = regionCount(s.teams), mine = c.school.region;
    const order = [mine, ...Array.from({ length: n }, (_, i) => i).filter((i) => i !== mine)];
    return [...order.flatMap((reg) => [
      press.head(ctx, `${nice(REGION_NAMES[reg])} region`, [{ t: 'Region', w: 22 }, { t: 'All', w: 20 }]),
      ...regionOrder(s.teams, regular, reg).map((st, i) => { const t = c.team(st.id); return press.row(ctx, v, { lead: `${i + 1}`, name: nice(t.name), mine: st.id === s.schoolId, quiet: i >= 4, cells: [{ t: `${st.rw}-${st.rl}`, w: 22 }, { t: `${st.w}-${st.l}${st.t ? `-${st.t}` : ''}`, w: 20 }] }); }),
      space(8),
    ]), press.aside(ctx, `The top four of each region go to the ${n * 4}-team playoff.`, colW(v))];
  }
  private after(): string { const w = this.career!.s.log.at(-1); return w ? `After ${w.round ? `the ${say(ROUND_NAMES[w.round]).toLowerCase()}` : `week ${w.week}`}` : 'Before the season'; }
  private pollBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, poll = s.poll ?? statePoll(s.teams, s.games), prev = s.pollPrev, mine = poll.indexOf(s.schoolId) + 1;
    return [press.head(ctx, `The state, ${this.after().toLowerCase()}`, [{ t: 'Record', w: 24 }, { t: '', w: 17 }]), ...poll.slice(0, 10).map((id, i) => press.row(ctx, v, { lead: `${i + 1}`, name: nice(c.team(id).name), mine: id === s.schoolId, cells: [{ t: c.record(id).text, w: 24 }, prev ? press.moveCell(prev.indexOf(id) + 1, i + 1, 10) : { t: '', w: 17 }] })),
      ...(mine > 10 ? [space(5), press.aside(ctx, `${nice(c.school.name)} is ${nth(mine)} of ${poll.length}.`, colW(v))] : []),
    ];
  }
  private nationBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, n = s.nation;
    if (!n?.poll) return [press.aside(ctx, 'No national poll yet.', colW(v))];
    return [press.head(ctx, `The nation, ${this.after().toLowerCase()}`, [{ t: 'Record', w: 24 }, { t: '', w: 17 }]), ...n.poll.map((key, i) => {
      const t = natRow(key, n, s.teams, s.games, s.state);
      return press.row(ctx, v, { lead: `${i + 1}`, name: nice(t.name), note: t.state, mine: t.id === s.schoolId, bold: t.local, cells: [{ t: t.record, w: 24 }, n.prev ? press.moveCell(n.prev.indexOf(key) + 1, i + 1, 25) : { t: '', w: 17 }] });
    })];
  }
  private bracketBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, champ = c.champion, side = (g: GameRec, home: boolean) => {
      const t = c.team(home ? g.home : g.away), pts = home ? g.hs : g.as, done = played(g), won = done && winnerOf(g) === t.id;
      return press.row(ctx, v, { name: nice(t.name), mine: t.id === s.schoolId, quiet: done && !won, bold: won, cells: [{ t: done ? `${pts}${g.ot && won ? ' OT' : ''}` : c.record(t.id).text, w: 26 }] });
    };
    return [...(champ ? [{ h: 27, draw: (x: number, y: number, w: number) => { kicker(ctx, 'State champions', x, y + 1); headline(ctx, fitHead(nice(`${champ.name} ${champ.mascot}`), w, 11, 1), x, y + 8.5); } }] : []),
      ...playoffRounds(s.teams).filter((rd) => s.games.some((g) => g.round === rd)).reverse().flatMap((rd) => [press.head(ctx, nice(ROUND_NAMES[rd])), ...s.games.filter((g) => g.round === rd).flatMap((g) => [side(g, true), side(g, false), space(4)]), space(4)])];
  }

  // ---------- you and your team ----------

  private seasonTotals(): TeamStats { return this.career!.s.log.reduce((t, l) => { for (const k of Object.keys(t) as (keyof TeamStats)[]) t[k] += l.line[k] ?? 0; return t; }, newStats()); }

  /** You: how good you are and what you work on, this season's numbers, and the seasons before it. */
  private renderYou(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, B = personTop(ctx, v, c.school.colors, c.school.abbr, this.passer('cock', 2.8), `${p.first} ${p.last}`, `No. ${jerseyNo(p)}, ${say(CLASS_NAMES[s.year]).toLowerCase()}, ${archName(p.archetype).toLowerCase()}`, qbOvr(p));
    const win = parts(this, ctx, B.win, B.x, B.w, ['Ratings', 'Season', 'Career'], this.youPart, (i) => { this.youPart = i; });
    this.flow(ctx, v, win, [
      () => ratingBlocks(this, ctx, v, p, s.focus, (f) => { s.focus = f; this.save(); }, B.w),
      () => seasonBlocks(this, ctx, B.w, this.seasonTotals(), s.log.map((l) => { const o = c.team(l.opp); return { lead: '', name: `${l.home ? '' : 'at '}${nice(o.name)}`, colors: o.colors, us: l.us, them: l.them, line: l.kind === 'none' ? null : l.line, grade: l.grade }; }), (i) => this.openBox(i)),
      () => careerBlocks(ctx, B.w, highSchoolYears(p.seasons), p.awards, 'Your first season is under way. It goes here when it ends.'),
    ][this.youPart](), null, 1, B.x, B.w);
  }
  private careerBlocks(ctx: Ctx, v: View, seasons: CareerRecord['seasons'], awards: string[]): Block[] {
    const w = colW(v);
    if (!seasons.length) return [{ h: 104, draw: (x, y, rw) => { press.portrait(ctx, rect(x, y + 1, rw, 92), this.passer('idle', 2.9), this.career!.school.colors, 12); caption(ctx, 'His first season is under way.', x, y + 96, rw); } }, space(6), ...press.feature(ctx, v, 'Three years to get noticed', ['A sophomore usually sits and learns. Good snaps win the job, and the starter plays for the region, the state and the scouts in the stands.', 'Each season ends up here: the numbers, the grades and what he won.'])];
    return [...seasons.slice().reverse().flatMap((sl): Block[] => [
      press.head(ctx, `${nice(CLASS_NAMES[sl.year])}, ${sl.record}`, [{ t: say(sl.finish), w: 90 }]),
      press.fact(ctx, 'Passing', sl.gp ? press.passLine(sl.stats) : 'Did not play'), ...(press.runLine(sl.stats) ? [press.fact(ctx, 'Running', press.runLine(sl.stats))] : []),
      press.fact(ctx, `${nice(sl.role)}, ${sl.gp} game${sl.gp === 1 ? '' : 's'}`, `${sl.avg !== undefined ? `grade ${letterGrade(sl.avg)}, ` : ''}${sl.ovr} overall, ${sl.stars} star${sl.stars === 1 ? '' : 's'}`), space(6),
    ]), ...(awards.length ? [press.head(ctx, 'Honors'), ...awards.map((a) => press.para(ctx, nice(a), w))] : [])];
  }
  private renderTeam(ctx: Ctx, v: View): void {
    const c = this.career!, us = this.side(c.s.schoolId), top = teamTop(ctx, v, c.school, `${nice(c.school.mascot)}, ${us.rec}${us.rank ? `, No. ${us.rank} in the state` : ''}`);
    const win = parts(this, ctx, rect(0, top, v.w, frame(v).bottom - top), SIDE, v.w - 2 * SIDE, ['Roster', 'Stats'], this.teamPart, (i) => { this.teamPart = i; });
    this.flow(ctx, v, win, this.teamPart ? this.teamStats(ctx, v) : rosterBlocks(ctx, v, c.rosterWithYou(), displayName(c.player)));
  }
  /** What your team does in a game and where that puts it in the state, and who does it. */
  private teamStats(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, gp = s.log.length, all = c.teamAverages(), me = all.get(s.schoolId);
    const at = (name: string, k: keyof NonNullable<typeof me>, best: 1 | -1) => { const n = me?.[k] ?? 0, place = 1 + [...all.values()].filter((t) => best * (t[k] - n) > 0.001).length; return { name, value: k === 'pf' || k === 'pa' ? n.toFixed(1) : `${Math.round(n)}`, rank: nth(place), good: place <= 3 }; };
    return teamBlocks(ctx, v, gp, me ? [at('Points', 'pf', 1), at('Points allowed', 'pa', -1), at('Yards', 'yf', 1), at('Yards allowed', 'ya', -1), at('Passing yards', 'pass', 1), at('Rushing yards', 'rush', 1)] : [], `Of ${s.teams.length} in the state`, c.passers(), c.teamTotals(), colW(v));
  }
  private stateBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, L = c.leaders();
    if (!L.length) return [];
    const list = (text: string, k: 'pf' | 'pa', best: 1 | -1) => [press.head(ctx, text, [{ t: 'A game', w: 24 }]), ...s.teams.map((t) => t.id).sort((a, b) => best * (this.perGame(b, k) - this.perGame(a, k))).slice(0, 5).map((id, i) => press.row(ctx, v, { lead: `${i + 1}`, name: nice(c.team(id).name), mine: id === s.schoolId, cells: [{ t: this.perGame(id, k).toFixed(1), w: 24 }] })), space(7)];
    return [press.head(ctx, 'Passing leaders', [{ t: 'Yards', w: 26 }, { t: 'TD', w: 16 }]), ...L.slice(0, 10).map((l, i) => press.row(ctx, v, { lead: `${i + 1}`, name: nice(l.name), note: nice(c.team(l.school).name), mine: l.you, cells: [{ t: yds(l.yds), w: 26 }, { t: `${l.td}`, w: 16 }] })), space(7),
      ...list('Best offenses', 'pf', 1), ...list('Best defenses', 'pa', -1)];
  }
  /** Points a team scores (pf) or gives up (pa) a game. */
  private perGame(id: number, k: 'pf' | 'pa'): number { const t = standings(this.career!.s.teams, this.career!.s.games).get(id)!, gp = t.w + t.l + t.t; return gp ? t[k] / gp : 0; }

  // ---------- recruiting ----------

  private renderRecruiting(ctx: Ctx, v: View): void {
    const c = this.career!, rs = c.s.recruit, land = v.landscape, F = frame(v), rk = c.rank(), left = MAX_VISITS - rs.visits.length;
    title(ctx, v, 'RECRUITING');
    let y = land ? 22 : 30;
    stars(ctx, SIDE, y, rs.stars, 10);
    const sx = SIDE + starsWidth(10) + 9;
    if (rs.stars < 5) { write(ctx, `To ${rs.stars + 1} stars`, sx, y, { size: 4.6, color: T.faint }); meter(ctx, rect(sx, y + 8, 48, 2), toNextStar(rs.score), C.yellow); }
    const rank = !rk ? '' : rk.national > 999 ? 'Not ranked yet' : `No. ${rk.national} QB, No. ${rk.state} in ${c.s.state}`;
    const line = rs.committed ? `Committed to ${nice(college(rs.committed)!.name)}` : c.s.year === 0 ? 'Offers can come in your junior year' : `${rs.offers.length} offer${rs.offers.length === 1 ? '' : 's'}, ${left} visit${left === 1 ? '' : 's'} left`;
    if (land) { write(ctx, [line, rank].filter(Boolean).join('   '), v.w - SIDE, y + 3, { color: rs.committed ? C.green : T.dim, align: 'right', max: v.w - sx - 70 }); y += 15; }
    else { y += 17; const n = write(ctx, line, SIDE, y, { color: rs.committed ? C.green : C.white }); if (rank) write(ctx, rank, v.w - SIDE, y, { color: T.dim, align: 'right', max: v.w - 2 * SIDE - n - 6 }); y += 12; }
    const A = this.pick ? (land ? 22 : 40) : 0, win = rect(0, y, v.w, F.bottom - y - A), list = board(rs, 999);
    const offered = (q: College) => rs.offers.includes(q.id) || rs.committed === q.id, big = list.filter(offered), top = big.length ? big : list.slice(0, 3), rest = list.filter((q) => !top.includes(q));
    const toggle = (q: College) => () => { this.pick = this.pick === q.id ? null : q.id; }, note = (q: College): string => rs.committed === q.id ? 'Committed' : rs.offers.includes(q.id) ? (rs.visits.includes(q.id) ? 'Offer, visited' : 'Offer') : rs.visits.includes(q.id) ? 'Visited' : '';
    this.flow(ctx, v, win, list.length ? [
      head(ctx, big.length ? 'Offers' : 'They want you most'), ...top.map((q) => this.collegeCard(ctx, v, q, this.pick === q.id, toggle(q), note(q), rs.interest[q.id] ?? 0)),
      ...(rest.length ? [space(5), { ...head(ctx, 'Also watching', [{ t: 'Interest', w: 40 }]), turn: true }, ...rest.map((q) => this.collegeRow(ctx, v, q, this.pick === q.id, toggle(q), note(q) ? [note(q), T.dim] : rs.interest[q.id] ?? 0))] : []),
    ] : [para(ctx, 'No colleges are watching yet.', colW(v), T.faint)]);
    const a = this.recruitActions(v);
    if (a && this.pick) {
      const id = this.pick, col = college(id)!, blocked = c.visitBlocked(id);
      fill(ctx, rect(-v.before, F.bottom - A, v.w + v.before + v.after, A), T.raise);
      const f = this.flash && performance.now() < this.flash.until ? this.flash : null;
      write(ctx, f ? f.text : `${nice(col.name)} ${nice(col.mascot)}, ${nice(TIER_NAMES[col.tier])}`, SIDE, F.bottom - A + (land ? 8.5 : 6), { size: 5, color: f ? f.color : C.white, max: land ? a.visit.x - SIDE - 8 : v.w - 2 * SIDE });
      this.button(ctx, 'visit', a.visit, 'Visit', () => {
        if (blocked) this.flash = { text: say(blocked), color: C.orange, until: performance.now() + 2500 };
        else { const news = c.visit(id)!; this.flash = { text: say(news[news.length - 1]), color: news.some((n) => n.startsWith('OFFER')) ? C.green : C.white, until: performance.now() + 3500 }; }
      }, blocked ? C.darkGrey : C.white, T.line);
      if (a.commit) this.button(ctx, 'commit', a.commit, rs.committed === id ? 'Decommit' : 'Commit', () => { c.commit(rs.committed === id ? null : id); this.pick = null; }, C.white, rs.committed === id ? C.orange : C.yellow);
    }
  }
  /** VISIT, and COMMIT / DECOMMIT if it offered, for the school you touched. */
  private recruitActions(v: View): { visit: Rect; commit: Rect | null } | null {
    if (!this.pick || this.screen !== 'recruiting') return null;
    const offered = this.career!.s.recruit.offers.includes(this.pick), F = frame(v), w = v.landscape ? 62 : (v.w - 2 * SIDE - 4) / 2, y = F.bottom - (v.landscape ? 20 : 24), h = v.landscape ? 18 : 20;
    return v.landscape ? { visit: rect(v.w - SIDE - (offered ? 2 * w + 4 : w), y, w, h), commit: offered ? rect(v.w - SIDE - w, y, w, h) : null } : { visit: rect(SIDE, y, offered ? w : 2 * w + 4, h), commit: offered ? rect(SIDE + w + 4, y, w, h) : null };
  }
  /** A college that wants you: a flag in its colours with its helmet. */
  private collegeCard(ctx: Ctx, v: View, c: College, picked: boolean, act: () => void, note: string, interest: number): Block {
    const h = v.landscape ? 27 : 31;
    return { h, draw: (x, y, w) => {
      const r = rect(x, y + 1, w, h - 4), ink = inkOn(c.colors[0]), s = r.h - 5;
      this.on(`school-${c.id}`, r, act);
      if (picked) slant(ctx, rect(r.x - 1.5, r.y - 1.5, r.w + 3, r.h + 3), C.yellow, 5);
      ctx.save(); ctx.beginPath(); ctx.moveTo(r.x + 5, r.y); ctx.lineTo(r.x + r.w, r.y); ctx.lineTo(r.x + r.w - 5, r.y + r.h); ctx.lineTo(r.x, r.y + r.h); ctx.closePath(); ctx.clip();
      poster(ctx, r, c.colors);
      ctx.restore();
      helmet(ctx, x + w - 12 - s * HELMET_W, r.y + 2.5, s, c.colors, -1);
      const room = w - s * HELMET_W - 34, name = c.name, size = clamp((9 * room) / widthOf(name, { size: 9, face: 'show' }), 6, 9);
      write(ctx, name, x + 10, r.y + r.h / 2 - 3.5 - size / 2, { size, face: 'show', color: ink, max: room });
      const n = write(ctx, note || (c.tier === 'FCS' ? 'FCS' : nice(c.conference)), x + 10, r.y + r.h / 2 + 3.6, { size: 4.8, face: note ? 'bold' : 'body', color: ink, max: room });
      if (!note) meter(ctx, rect(x + 16 + n, r.y + r.h / 2 + 5.2, 34, 2), interest, ink);
    } };
  }
  /** A college: its helmet, name and level, and how it stands with you (a word, or how interested it is). */
  private collegeRow(ctx: Ctx, v: View, c: College, picked: boolean, act: () => void, tag: [string, string] | number): Block {
    const h = ROW(v) + 1;
    return { h, draw: (x, y, w) => {
      this.on(`school-${c.id}`, rect(x - 5, y, w + 10, h), act);
      if (picked) { fill(ctx, rect(x - 5, y, w + 10, h), T.line); fill(ctx, rect(x - 5, y, 1.5, h), C.yellow); }
      const s = h - 4, ty = y + (h - 5.2) / 2;
      helmet(ctx, x, y + 2, s, c.colors);
      const n = write(ctx, nice(c.name), x + s * HELMET_W + 5, ty, { size: 5.2, face: picked ? 'bold' : 'body', max: w - 90 });
      write(ctx, c.tier === 'FCS' ? 'FCS' : nice(c.conference), x + s * HELMET_W + 10 + n, ty + 0.8, { size: 4.4, color: T.faint, max: w - 62 - n - s * HELMET_W });
      if (typeof tag === 'number') meter(ctx, rect(x + w - 34, y + h / 2 - 1, 34, 2), tag, T.dim); else write(ctx, tag[0], x + w, ty, { size: 5, face: 'bold', color: tag[1], align: 'right' });
    } };
  }
  private signingList(): College[] {
    const c = this.career!, rs = c.s.recruit, list = rs.offers.length ? offerList(rs) : walkOns(rs, c.s.state);
    if (rs.committed) list.sort((a, b) => Number(b.id === rs.committed) - Number(a.id === rs.committed));
    return list;
  }
  private renderSigning(ctx: Ctx, v: View): void {
    const c = this.career!, rs = c.s.recruit, F = frame(v, false), B = bottomButton(v), land = v.landscape;
    title(ctx, v, 'SIGNING DAY');
    stars(ctx, land ? v.w - SIDE - starsWidth(8) : SIDE, land ? 6 : 27, rs.stars, 8);
    const text = rs.offers.length ? `${rs.offers.length} offer${rs.offers.length === 1 ? '' : 's'}. Where are you going?` : 'No offers, but these schools have a walk-on spot for you.';
    const y = land ? 19 : prose(ctx, text, SIDE, 42, v.w - 2 * SIDE, { size: 5.4, color: C.white }) + 2;
    if (land) write(ctx, text, SIDE, y, { size: 5, color: T.dim });
    this.flow(ctx, v, rect(0, land ? 30 : y, v.w, (this.pick ? B.y - 4 : F.bottom) - (land ? 30 : y)), this.signingList().map((col) => this.collegeRow(ctx, v, col, this.pick === col.id, () => { this.pick = col.id; }, col.id === rs.committed ? ['Committed', C.yellow] : rs.offers.length ? ['Offer', C.green] : ['Walk-on', T.dim])));
    const id = this.pick;
    if (id) this.go(ctx, 'sign', B, `SIGN WITH ${college(id)!.name}`, () => { c.sign(id); this.pick = null; this.screen = 'ceremony'; this.ceremonyAt = performance.now(); });
  }

  // ---------- game day and the result ----------

  private renderGameday(ctx: Ctx, v: View): void {
    const c = this.career!, plan = this.plan!, m = plan.match, sc = c.school, o = plan.opp, s = c.s, home = plan.rec.home === s.schoolId;
    const ev = plan.kind !== 'none' ? c.eventText(plan.rec) : null, started = m.quarter > 1 || m.clock < m.quarterSeconds, ser = plan.rival ? c.rivalSeries() : null;
    const note = (id: number) => { const k = pollRank(s.poll, id); return `${k ? `No. ${k}, ` : ''}${c.record(id).text}`; };
    const us = { name: sc.name, note: note(sc.id), colors: sc.colors, you: true }, them = { name: o.name, note: note(o.id), colors: o.colors, you: false };
    const lines: string[] = [];
    if (started) lines.push(`${say(plan.detail)}.`, `${nice(m.periodText)}, ${m.offense === 'you' ? 'your' : 'their'} ball, ${m.drive.downText.toLowerCase().replace('&', 'and')}.`);
    else {
      if (plan.rival) lines.push(`For ${nice(c.trophy).replace(/^The/, 'the')}${ser && ser.w + ser.l ? `. You are ${ser.w}-${ser.l} against them` : ''}.`);
      if (plan.talk) lines.push(say(plan.talk));
    }
    if (ev) lines.push(`${say(ev.text)}.`);
    if (!started) lines.push(say(weatherText(plan.weather)).replace(/ - /g, ', ').replace(/([ap])m\b/gi, (_, a: string) => `${a.toUpperCase()}M`));
    drawDuel(ctx, v, {
      over: started ? say(plan.label) : plan.rival ? 'Rivalry week' : plan.story ? say(plan.story) : `${nice(c.weekName)}, ${home ? 'at home' : 'on the road'}`, hot: plan.rival,
      teams: home ? [them, us] : [us, them], middle: started ? (home ? `${m.score.cpu} - ${m.score.you}` : `${m.score.you} - ${m.score.cpu}`) : 'AT', lines, keys: plan.keys.map((k) => say(k.text)),
      foot: plan.endAtHalf ? 'You play to halftime.' : '', button: plan.kind === 'full' ? 'KICKOFF' : 'TAKE THE FIELD',
    });
    this.on('go', bottomButton(v), () => this.play());
  }

  /** The story of a game you've played. */
  private report(l: WeekLog): Story {
    const c = this.career!, p = c.player, last = nice(p.last), us = this.side(c.s.schoolId), them = this.side(l.opp), sat = l.kind === 'none';
    const before = c.player.seasons.length && c.s.phase === 'season' ? c.player.seasons[c.player.seasons.length - 1].rival : undefined, t = l.target, rb = l.team?.run?.[0];
    return after({
      first: nice(p.first), last, us, opp: them, pts: l.us, their: l.them, ot: l.ot, when: this.when(l.week, l.round), game: '', line: sat ? null : l.line, part: l.kind === 'scenario' ? 'off the bench' : '',
      rival: l.rival ? this.prize() : null, kept: before, final: l.round === 'F', title: 'the state title', target: t && t.rec ? `${nice(t.name)} caught ${some(t.rec, 'pass', 'passes')} for ${t.yds} yards` : '', run: rb && rb.car >= 4 ? `${nice(rb.name)} ran ${rb.car} times for ${yds(rb.yds)}` : '', seed: c.s.seed + l.week, drilled: l.script,
    });
  }
  private renderResult(ctx: Ctx, v: View): void {
    const c = this.career!, l = this.lastLog!, o = c.team(l.opp), won = l.us > l.them, p = c.player, last = nice(p.last), us = this.side(c.s.schoolId), them = this.side(o.id), sat = l.kind === 'none';
    const text = this.report(l);
    const pic = this.picture, shot = (r: Rect) => pic ? press.gamePhoto(ctx, r, pic) : press.portrait(ctx, r, this.passer(won ? (['point', 'flex', 'cheer'] as const)[l.week % 3] : 'sad', 2.95), c.school.colors, l.week, { x: l.week % 2 ? 0.38 : 0.62, big: won ? 1.5 : 1.6 });
    const others = c.s.games.filter((g) => g.week === l.week && played(g) && g.home !== c.s.schoolId && g.away !== c.s.schoolId);
    press.morningPage(this, ctx, v, {
      left: `Saturday, ${this.date(l.week, 1)}`, right: l.round ? nice(ROUND_NAMES[l.round]) : `Week ${l.week}`, story: text, us: { name: us.town, pts: l.us }, them: { name: them.town, pts: l.them }, ot: l.ot, photo: shot,
      under: pic ? press.photoText(pic, last) : sat ? `${nice(p.first)} ${last} did not play.` : `${nice(p.first)} ${last} after the ${Math.max(l.us, l.them)}-${Math.min(l.us, l.them)} ${won ? 'win' : 'loss'}.`,
      report: sat ? null : { label: say(l.label || 'The quarterback'), grade: l.grade, line: l.line, keys: l.keys ?? [] }, battle: l.battle !== null && this.battleBefore !== null ? [this.battleBefore, l.battle] : null, gains: l.gains, potg: l.potg ? nice(l.potg) : null,
      about: `About ${last}`, news: l.news.map(press.item), elsewhere: { name: 'Around the state', items: (c.s.headlines ?? []).map(line) },
      scores: { name: 'Scores', list: others.map((g) => { const win = winnerOf(g); return { win: nice(c.team(win).name), lose: nice(c.team(g.home === win ? g.away : g.home).name), a: Math.max(g.hs!, g.as!), b: Math.min(g.hs!, g.as!), ot: !!g.ot }; }) },
      box: (w) => { const g = this.boxGame(l); return g ? boxBlocks(ctx, v, g, w, 'The box score') : []; },
    }, () => this.toHub());
  }

  // ---------- the end of a season ----------

  private honorsOf(year: number): string[] { return this.career!.player.awards.filter((a) => a.endsWith(`(${CLASS_SHORT[year]})`)).map((a) => a.replace(/ \(..\)$/, '')); }

  /** Awards night: the state's honors at the end of a season (before the season in review). */
  private renderBanquet(ctx: Ctx, v: View): void {
    const c = this.career!, p = c.player, sl = p.seasons[p.seasons.length - 1], b = sl.banquet!, land = v.landscape, B = bottomButton(v), w = colW(v), all = v.w - 2 * SIDE, mf = b.mrFootball;
    press.folio(ctx, v, 'C1');
    const H = fitHead(mf.you ? `${nice(p.last)} is Mr. Football` : `${nice(mf.name)} of ${nice(mf.school)} is Mr. Football`, all, land ? 13 : 20, land ? 1 : 2), top = headline(ctx, H, SIDE, 16) + 7;
    const person = (text: string, h: { name: string; pos: string; school: string; you: boolean; line?: string }): Block[] => [press.head(ctx, text), press.para(ctx, `*${nice(h.name)}*, ${h.pos}, ${nice(h.school)}${h.line ? `. ${statLine(h.line)}` : ''}.${h.you ? " That's you." : ''}`, w), space(4)];
    const mine = this.honorsOf(sl.year), list = (text: string, items: string[]) => [press.head(ctx, text), ...items.map((t) => press.para(ctx, t, w)), space(4)], a = b.allAmerican;
    const blocks: Block[] = [
      { h: 82, draw: (x, y, rw) => { photo(ctx, rect(x, y, rw, 70), `statue${c.s.seed}`, (g, W, hh) => { const k = g.createRadialGradient(W / 2, hh * 0.45, 4, W / 2, hh * 0.5, W * 0.6); k.addColorStop(0, '#c9b48c'); k.addColorStop(1, '#2a221c'); g.fillStyle = k; g.fillRect(0, 0, W, hh); statue(g as Ctx, W / 2, hh - 4, hh - 10); }); caption(ctx, `The Mr. Football trophy, ${nice(STATES.find((q) => q.id === c.s.state)!.name)}.`, x, y + 73.2, rw); } },
      ...person('Mr. Football', mf), ...person('All-state quarterback', b.allStateQb),
      ...list(`${nice(p.last)}'s honors`, mine.length ? mine.map(nice) : ['None this year.']), ...(b.teammates.length ? list('All-state teammates', [`${b.teammates.map(nice).join(', ')}.`]) : []), ...(b.coach ? list('Coach of the year', [nice(b.coach)]) : []),
      ...(a ? list('All-American Bowl', [`${nice(p.last)} played for the ${nice(a.team)}: ${say(a.line)}. ${nice(a.team)} ${a.us > a.them ? 'won' : 'lost'} ${Math.max(a.us, a.them)}-${Math.min(a.us, a.them)}${a.mvp ? `, and ${nice(p.last)} was the MVP` : ''}.`]) : []),
    ];
    this.flow(ctx, v, rect(0, top, v.w, B.y - 4 - top), blocks);
    press.go(this, ctx, 'next', B, 'The season in review', () => { this.banquetSeen = sl.year; this.screen = 'summary'; });
  }

  /** The season in review. */
  private renderSummary(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, sl = p.seasons[p.seasons.length - 1], sc = c.school, land = v.landscape, B = bottomButton(v), w = colW(v), all = v.w - 2 * SIDE, last = nice(p.last), mascot = nice(sc.mascot);
    press.folio(ctx, v, 'C1');
    const fin = sl.finish, text = fin === 'STATE CHAMPIONS' ? `${mascot} finish ${sl.record} as state champions` : /^LOST IN THE /.test(fin) ? `${mascot} go ${sl.record}, fall in ${say(fin.replace('LOST IN ', '')).toLowerCase()}` : fin === 'STATE RUNNER-UP' ? `${mascot} go ${sl.record}, one win short` : `${mascot} finish ${sl.record}, miss playoffs`;
    const top = headline(ctx, fitHead(text, all, land ? 13 : 20, land ? 1 : 2), SIDE, 16) + 7;
    const awards = this.honorsOf(sl.year), st = sl.stats, graded = s.log.filter((l) => l.grade !== null), best = graded.length ? graded.reduce((a, b) => (b.grade! > a.grade! ? b : a)) : null, tt = sl.team?.rec[0];
    const honors = awards.map(nice);
    if (sl.rival === 'W') honors.push(`Beat the rival for ${this.prize()}`);
    const potg = s.log.filter((l) => l.potg?.endsWith('(QB)')).length;
    if (potg) honors.push(`Player of the game ${potg === 1 ? 'once' : potg === 2 ? 'twice' : some(potg, 'time')}`);
    const committed = s.recruit.committed ? nice(college(s.recruit.committed)!.name) : null;
    const coachNote = sl.year === 0 ? (sl.role === 'BACKUP' ? 'His time is coming. He just has to keep working.' : 'Not bad for a sophomore.') : sl.year === 1 ? (sl.finish === 'STATE CHAMPIONS' ? 'Now we run it back.' : 'Next year is his.') : committed ? `I'm proud of him. They're getting a good one at ${committed}.` : "I'm proud of that kid.";
    const notes = [{ who: nice(coachOf(sc.name)), text: coachNote }, ...(sl.signees ?? []).slice(0, 2).map((t) => ({ who: `${nice(t.name)}, signing with ${nice(t.school)}`, text: pickBy(t.name, ['WR', 'TE', 'RB'].includes(t.pos) ? [`All I had to do was run. ${last} put it there.`, `I'll miss ${last}'s spirals.`, 'Best quarterback in the state.'] : ['We had his back all year.', 'Best quarterback in the state.', `Nobody was touching ${last} on my watch.`]) }))];
    const blocks: Block[] = [
      { h: 90, draw: (x, y, rw) => { press.portrait(ctx, rect(x, y, rw, 78), this.passer('idle', 2.9), sc.colors, 90 + sl.year, { x: 0.5 }); caption(ctx, `${nice(p.first)} ${last}, ${sl.gp ? `${say(sl.role).toLowerCase()}, ${some(sl.gp, 'game')}` : 'who did not play'}.`, x, y + 81.2, rw); } },
      ...(sl.gp ? [press.head(ctx, `${last}'s season`), press.fact(ctx, 'Passing', `${st.cmp}-${st.att}-${st.int}, ${yds(st.yards)} yards`), press.fact(ctx, 'Touchdown passes', `${st.tds}`), ...(press.runLine(st) ? [press.fact(ctx, 'Running', press.runLine(st))] : []), press.fact(ctx, 'Passer rating', passerRating(st).toFixed(1)), ...(sl.avg !== undefined ? [press.fact(ctx, 'Average grade', letterGrade(sl.avg))] : [])] : []),
      ...(tt ? [press.fact(ctx, 'Top target', `${nice(tt.name)}, ${yds(tt.yds)} yards`)] : []), ...(best ? [press.fact(ctx, 'Best game', `${letterGrade(best.grade!)} ${best.home ? 'vs.' : 'at'} ${nice(c.team(best.opp).name)}`)] : []), press.fact(ctx, 'Recruiting', `${sl.stars} star${sl.stars === 1 ? '' : 's'}`), space(5),
      ...(honors.length ? [press.head(ctx, 'Honors'), ...honors.map((h) => press.para(ctx, h, w)), space(4)] : []), press.head(ctx, 'What they said'), ...notes.map((n) => press.para(ctx, `"${n.text}" *${n.who}*`, w)),
    ];
    this.flow(ctx, v, rect(0, top, v.w, B.y - 4 - top), blocks);
    press.go(this, ctx, 'next', B, sl.year >= HS_YEARS - 1 ? 'Signing day' : 'Next season', () => { c.nextSeason(); this.picture = null; this.toHub(); });
  }

  /** Signing day: the helmets on the table, and the one you put on. */
  private renderCeremony(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, land = v.landscape, B = bottomButton(v), signed = college(s.recruit.signed!)!;
    const hats = s.recruit.offers.filter((id) => id !== signed.id).map((id) => college(id)!).sort((a, b) => b.prestige - a.prestige).slice(0, 2);
    hats.splice(Math.min(1, hats.length), 0, signed); // the pick sits in the middle (or first)
    const t = (performance.now() - this.ceremonyAt) / 1000, done = t > 2.6, mid = land ? v.w * 0.72 : v.w / 2, k = clamp((t - 1.5) / 1.1, 0, 1), ease = k * k * (3 - 2 * k);
    if (done) {
      const col = signed.colors, ink = inkOn(col[0]), P = rect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below);
      poster(ctx, P, col, signed.abbr);
      const tall = land ? 170 : 215;
      figure(ctx, passer(displayName(p), kitsFor(col, ['#ffffff', '#222222']).home, jerseyNo(p), 'hips', 2.9), mid, (land ? v.h + 12 : v.h - 20), tall);
      write(ctx, `${nice(p.first)} ${nice(p.last)} signs with`, SIDE, land ? 30 : 16, { size: 6, face: 'bold', color: accentOn(col) });
      write(ctx, signed.name, SIDE, land ? 43 : 28, { size: land ? 17 : 20, face: 'show', color: ink, max: land ? v.w * 0.58 : v.w - 2 * SIDE });
      write(ctx, `${nice(signed.mascot)}, ${nice(signed.conference)}`, SIDE, land ? 67 : 55, { size: 5.6, color: ink });
      for (let i = 0; i < 60; i++) { const a = i * 2.4 + t * 3, fx = (i * 47.3 + t * 9) % (v.w + 20) - 10, fy = ((i * 31.7 + (t - 2.5) * (34 + (i % 5) * 9)) % (v.h + 20)) - 10; ctx.fillStyle = [C.yellow, C.white, col[1]][i % 3]; ctx.fillRect(fx, fy, 1 + 1.6 * Math.abs(Math.cos(a)), 2.6); }
    } else {
      title(ctx, v, 'SIGNING DAY');
      const hs = land ? 46 : 42, gap = land ? 74 : 56, ty = land ? 118 : v.h * 0.62;
      fill(ctx, rect(-v.before, ty, v.w + v.before + v.after, 7), WOOD); fill(ctx, rect(-v.before, ty + 7, v.w + v.before + v.after, v.h - ty + v.below), WOOD_DARK);
      hats.forEach((h, i) => {
        const x0 = v.w / 2 + (i - (hats.length - 1) / 2) * gap, pick = h.id === signed.id, size = pick ? lerp(hs, hs * 1.9, ease) : hs, x = pick ? lerp(x0, v.w / 2, ease) : x0, y = pick ? lerp(ty + 1, ty - 14, ease) : ty + 1;
        if (!pick && k) ctx.globalAlpha = 1 - 0.6 * ease;
        helmet(ctx, x - (size * HELMET_W) / 2, y - size, size, h.colors);
        if (!pick || !k) write(ctx, nice(h.name), x0, ty + 13, { size: 5, align: 'center', max: gap - 4 });
        ctx.globalAlpha = 1;
      });
      if (!land) prose(ctx, `${nice(p.first)} ${nice(p.last)} has made a decision.`, SIDE, 32, v.w - 2 * SIDE, { size: 6, color: C.white });
    }
    if (done) this.go(ctx, 'next', land ? rect(SIDE, B.y, 110, B.h) : B, 'CONTINUE', () => { this.screen = 'done'; }); else this.button(ctx, 'next', land ? rect(SIDE, B.y, 110, B.h) : B, 'Skip', () => { this.screen = 'done'; });
  }

  /** The special section: what he won, his best games, and where he's going. */
  private renderDone(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, land = v.landscape, cw = colW(v), all = v.w - 2 * SIDE, last = nice(p.last), signed = s.recruit.signed ? college(s.recruit.signed) : null;
    press.folio(ctx, v, 'Special section');
    const top = headline(ctx, fitHead(`${nice(p.first)} ${last}: The high school years`, all, land ? 12 : 17, land ? 1 : 2), SIDE, land ? 14 : 16) + 6;
    const awards = p.awards.filter((a) => !a.startsWith('SIGNED')), years = (name: string) => awards.filter((a) => a.startsWith(name)).map((a) => a.slice(-3, -1));
    const mrFb = years('MR. FOOTBALL'), titles = years('STATE CHAMPION'), allAm = years('ALL-AMERICAN'), allState = years('ALL-STATE QB'), allRegion = years('ALL-REGION QB'), regions = years('REGION CHAMPION'), tds = p.seasons.reduce((t, sl) => t + sl.stats.tds, 0);
    const when = (ys: string[]) => (ys.length > 1 ? `${some(ys.length, 'time')}` : { SO: 'sophomore', JR: 'junior', SR: 'senior' }[ys[0]] ?? ys[0]);
    const items: { art: (g: Ctx, x: number, y: number, h: number) => void; text: string }[] = [];
    if (mrFb.length || allAm.length || titles.length || tds >= 65) items.push({ art: (g, x, y, h) => framed(g, x, y, h, c.school.colors, jerseyNo(p)), text: `No. ${jerseyNo(p)}, retired` });
    if (mrFb.length) items.push({ art: (g, x, y, h) => statue(g, x, y, h + 3), text: `Mr. Football (${when(mrFb)})` });
    if (titles.length) items.push({ art: (g, x, y, h) => cup(g, x, y, h), text: `state title (${when(titles)})` });
    if (allAm.length) items.push({ art: (g, x, y, h) => medal(g, x, y, h - 4), text: `All-American (${when(allAm)})` });
    else if (allState.length) items.push({ art: (g, x, y, h) => medal(g, x, y, h - 4), text: `all-state (${when(allState)})` });
    else if (allRegion.length) items.push({ art: (g, x, y, h) => medal(g, x, y, h - 4, '#2b59c3'), text: `all-region (${when(allRegion)})` });
    if (regions.length) items.push({ art: (g, x, y, h) => plaque(g, x, y, h - 4), text: `region title (${when(regions)})` });
    const balls = p.seasons.flatMap((sl) => (sl.balls ?? []).map((b) => ({ ...b, yr: CLASS_SHORT[sl.year] }))).sort((a, b) => b.grade - a.grade).slice(0, 4);
    const ballName = (t: string) => t.toLowerCase().replace(/^(vs|at) (.*)/, (_, a: string, q: string) => `${a === 'vs' ? 'against' : 'at'} ${nice(s.teams.find((o) => o.abbr === q.toUpperCase())?.name ?? q.toUpperCase())}`);
    if (items.length < 3) for (const b of balls.slice(0, 3 - items.length)) items.push({ art: (g, x, y, h) => ball(g, x, y, h * 0.5), text: `the ball from the game ${ballName(b.label)}` });
    items.splice(5);
    const tot = { plays: 0, yards: 0, tds: 0, cmp: 0, att: 0, int: 0, sacks: 0 } as TeamStats;
    let wins = 0;
    for (const sl of p.seasons) { for (const k of Object.keys(tot) as (keyof TeamStats)[]) tot[k] += sl.stats[k] ?? 0; wins += +sl.record.split('-')[0]; }
    const rv = p.seasons.filter((sl) => sl.rival), rw = rv.filter((sl) => sl.rival === 'W').length;
    const blocks: Block[] = [
      { h: items.length ? 78 : 88, draw: (x, y, W) => {
        if (!items.length) { press.portrait(ctx, rect(x, y, W, 74), this.passer('idle', 2.9), c.school.colors, 4); caption(ctx, `${last} in his last game for ${nice(c.school.name)}.`, x, y + 77.2, W); return; }
        photo(ctx, rect(x, y, W, 62), `shelf${s.seed}${items.map((i) => i.text).join()}`, (g, gw, gh) => { const k = g.createLinearGradient(0, 0, 0, gh); k.addColorStop(0, '#5b5046'); k.addColorStop(1, '#241d18'); g.fillStyle = k; g.fillRect(0, 0, gw, gh); g.fillStyle = '#a98a63'; g.fillRect(0, gh - 9, gw, 9); g.fillStyle = '#6d5236'; g.fillRect(0, gh - 9, gw, 1.5); items.forEach((it, i) => it.art(g, (gw * (i + 0.5)) / items.length, gh - 7, 38)); }, 0.55);
        press.prose(ctx, `From left: ${items.map((i) => i.text).join(', ')}.`, x, y + 65.2, W, { size: 3.8, face: 'agate', color: P.soft });
      } },
      press.head(ctx, 'The numbers'), { h: 27, draw: (x, y, W) => { press.figures(ctx, x, y + 2, W, [[yds(tot.yards), 'Yards'], [`${tot.tds}`, 'TD'], [`${wins}`, 'Wins'], [tot.att ? passerRating(tot).toFixed(0) : '\u2013', 'Rating']], 10); } },
      ...(signed ? [press.fact(ctx, s.recruit.offers.includes(signed.id) ? 'Signed with' : 'Walking on at', nice(signed.name))] : []),
      ...(rv.length ? [press.fact(ctx, `Against ${nice(c.team(rivalOf(s.teams, s.schoolId, s.seed)).name)}`, `${rw}-${rv.length - rw}`)] : []), space(5),
      press.head(ctx, 'Game balls'), ...(balls.length ? balls.map((b) => press.fact(ctx, cap(ballName(b.label)), letterGrade(b.grade))) : [press.aside(ctx, 'They come with an A game.', cw)]), space(5),
      ...this.careerBlocks(ctx, v, p.seasons, awards),
    ];
    const B = bottomButton(v), by = land ? B.y : v.h - 30 - 24, half = (all - 4) / 2, small = land ? { a: rect(SIDE, by + 1, 70, 19), b: rect(SIDE + 74, by + 1, 62, 19) } : { a: rect(SIDE, v.h - 24, half, 19), b: rect(SIDE + half + 4, v.h - 24, half, 19) };
    this.flow(ctx, v, rect(0, top, v.w, by - 4 - top), blocks);
    if (signed) press.go(this, ctx, 'college', land ? rect(v.w - SIDE - 180, by, 180, 21) : rect(SIDE, by, all, 26), this.inCollege ? 'Back to college' : `On to ${nice(signed.name)}`, () => { this.goToCollege(); });
    press.button(this, ctx, 'fresh', small.a, 'New career', () => { this.others = otherCareers(); this.another(); });
    press.button(this, ctx, 'menu', small.b, 'Main menu', () => this.game.showTitle());
  }

  private renderHistory(ctx: Ctx, v: View): void {
    press.back(this, ctx, v, 'The archive', () => { this.screen = 'start'; }, 'Past careers');
    const B = bottomButton(v), top = v.landscape ? 30 : 36;
    const blocks = this.history.length ? this.history.map((h, i): Block => ({ h: 34, draw: (x, y, w) => {
      const signed = h.signed ? college(h.signed.id) : null, last = h.seasons.at(-1);
      this.on(`career${i}`, rect(x - 3, y, w + 6, 34), () => { this.recordIdx = i; this.screen = 'record'; });
      thin(ctx, x, y, w);
      headline(ctx, fitHead(nice(`${h.first} ${h.last}`), w - 48, 9, 1), x, y + 5);
      const co = h.college, at = co ? nice(college(co.id)!.name) : '';
      print(ctx, h.status === 'active' ? `Playing now for ${nice(h.school.name)}` : co ? `${nice(h.school.name)}; ${co.over ? `${co.seasons.length ? some(co.seasons.length, 'year') : 'signed'} at ${at}` : `now a ${classText(co.cls).toLowerCase()} at ${at}`}` : `${nice(h.school.name)}${last ? `; ${say(last.finish).toLowerCase()}` : ''}${signed ? `; signed with ${nice(signed.name)}` : ''}`, x, y + 20, { size: 4.5, max: w });
      starRow(ctx, x + w - 34, y + 6.5, h.stars, 6);
    } })) : [press.para(ctx, 'A career is kept here once he signs with a college. What he does there goes in as well. You can also import a save you exported.', colW(v))];
    this.flow(ctx, v, rect(0, top, v.w, B.y - 14 - top), blocks);
    this.note(ctx, SIDE, B.y - 9, v.w - 2 * SIDE, this.flash);
    press.button(this, ctx, 'import', B, 'Import a save', () => { this.game.afterTap = () => this.importCareer(); });
  }

  /** One past career: who he was, his seasons, honors, where he signed. */
  private renderRecord(ctx: Ctx, v: View): void {
    const h = this.history[this.recordIdx], w = colW(v);
    if (!h) { this.screen = 'history'; return; }
    press.back(this, ctx, v, nice(`${h.first} ${h.last}`), () => { this.screen = 'history'; });
    const part = (text: string): Block => ({ h: 17, head: true, draw: (x, y, rw) => headline(ctx, fitHead(text, rw, 9, 1), x, y + 3) });
    const signed = h.signed ? college(h.signed.id) : null, top = v.landscape ? 30 : 36, tot = h.seasons.reduce((t, sl) => ({ y: t.y + sl.stats.yards, td: t.td + sl.stats.tds, int: t.int + sl.stats.int }), { y: 0, td: 0, int: 0 });
    this.flow(ctx, v, rect(0, top, v.w, v.h - top), [
      press.head(ctx, `${nice(h.school.name)} ${nice(h.school.mascot)}`), press.para(ctx, `${archName(h.archetype)}, ${h.ovr} overall, on ${diffName(h.difficulty)}.`, w),
      { h: 27, draw: (x, y, rw) => { press.figures(ctx, x, y + 2, rw, [[yds(tot.y), 'Yards'], [`${tot.td}`, 'TD'], [`${tot.int}`, 'INT']], 10); } },
      ...(signed ? [press.fact(ctx, h.signed!.walkOn ? 'Walked on at' : 'Signed with', nice(signed.name))] : []),
      ...(h.status === 'graduated' ? [press.fact(ctx, 'Development', say(growthLabel(h.growth)).toLowerCase())] : []),
      ...(h.rival ? [press.fact(ctx, `Against ${nice(h.rival.vs)}`, `${h.rival.w}-${h.rival.l}`)] : []),
      ...(h.offers.length ? [press.para(ctx, `${cap(some(h.offers.length, 'offer'))}, from ${h.offers.map((id) => college(id)).filter((q): q is College => !!q).sort((a, b) => b.prestige - a.prestige).slice(0, 4).map((q) => nice(q.name)).join(', ')}.`, w)] : []),
      space(6),
      ...(h.college?.seasons.length ? [part(`At ${nice(college(h.college.id)!.name)}`), ...collegeYears(ctx, h.college.seasons), ...(h.college.awards.length ? [press.head(ctx, 'College honors'), ...h.college.awards.map((a) => press.para(ctx, nice(a), w)), space(6)] : []), part('In high school')] : []),
      ...this.careerBlocks(ctx, v, h.seasons, h.awards),
    ]);
  }
}
