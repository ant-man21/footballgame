// The college career's pages: home, the season (schedule, top 25, your conference, the playoff), you, your team,
// game day, the result, the season's end and the end of college. The games run through Game.playCareerGame, exactly
// like high school, and the pages are made of the same parts (book.ts, pages.ts; the paper: press.ts).
import {
  type CGame, type CLog, type CPlan, type CRound, type CSeason, type CollegeCareer, collegePoll, confOrder, played, rivalryGame, saveCollege, winnerOf,
} from '../career/college';
import { PLAYOFF_SIZES, bowlOf, makeBowls, playoffField, roundsFor, sizeName, sizeNote } from '../career/postseason';
import { Rng } from '../career/rng';
import { RIVALRY_WEEK, rivalsOf } from '../career/schedule';
import { ARCHETYPES, displayName, jerseyNo, letterGrade, passerRating, qbOvr } from '../career/player';
import { type TeamStats, ground, newStats } from '../drive';
import type { Game } from '../game';
import type { IntroInfo } from '../intro';
import { DIFFICULTIES, type Difficulty, cycle, quarterName, stepQuarter } from '../settings';
import { type Kit, kitsFor } from '../sprites';
import type { Photo } from '../photo';
import type { View } from '../view';
import { type Rect, T, rect, screenBg, theme } from './kit';
import { type Choice, SIDE, bottomButton, drawDuel, drawHome, frame, homeLayout, personTop, teamTop, title } from './pages';
import { type Block, Book, type Filler, colW, menuRow, nice, ratingBlocks, rosterBlocks, say, space, together } from './book';
import { P, caption, edition, fitHead, headline, spinIn } from './paper';
import * as press from './press';
import { dayText, masthead, weekday } from './press';
import { type Side, type Story, after, before, cap, num, some } from './stories';
import { line, nth, surname } from './words';
import { type Figure, passer } from './portrait';
import { Backdrop } from './backdrop';
import { practicePage } from './practice';
import { Match } from '../match';
import { clamp } from '../util';
import { type Game as BoxGame, boxBlocks, picker } from './box';
import { careerBlocks, highSchoolYears, parts, seasonBlocks, teamBlocks } from './stats';
import { write } from '../type';
import { coachOf, paperName, yds } from '../career/news';

type Screen = 'hub' | 'paper' | 'you' | 'team' | 'plan' | 'gameday' | 'result' | 'summary' | 'done' | 'practice';
type Ctx = CanvasRenderingContext2D;
const NAV = ['Home', 'Paper', 'You', 'Team'] as const, NAV_SCREENS: Screen[] = ['hub', 'paper', 'you', 'team'];
/** The screens that are newspaper pages. */
const PRINTED: Screen[] = ['paper', 'result', 'summary', 'done'];
const PAPER = ['News', 'Schedule', 'Standings', 'Top 25', 'Playoff', 'Box score'] as const, BOX = 5;
const CLASSES: Record<string, string> = { FR: 'Freshman', SO: 'Sophomore', JR: 'Junior', SR: 'Senior' };
export const classText = (c: string) => (c.startsWith('RS ') ? `Redshirt ${CLASSES[c.slice(3)].toLowerCase()}` : CLASSES[c] ?? c);
const DIFF_NOTE: Record<Difficulty, string> = { rookie: 'Weaker teams', pro: 'The standard career', allpro: 'Better teams' };

/** His college seasons in the paper, the latest first. */
export const collegeYears = (ctx: Ctx, seasons: CSeason[]): Block[] => seasons.slice().reverse().flatMap((q): Block[] => [
  press.head(ctx, `${classText(q.cls)}, ${q.record}`, [{ t: `${say(q.finish)}${q.rank ? `, No. ${q.rank}` : ''}`, w: 90 }]),
  press.fact(ctx, 'Passing', q.gp ? press.passLine(q.stats) : q.redshirt ? 'Redshirt year' : 'Did not play'), ...(press.runLine(q.stats) ? [press.fact(ctx, 'Running', press.runLine(q.stats))] : []),
  press.fact(ctx, `${nice(q.role)}, ${some(q.gp, 'game')}`, `${q.avg !== undefined ? `grade ${letterGrade(q.avg)}, ` : ''}${q.ovr} overall`), space(6),
]);

export class CollegeScreens extends Book {
  career: CollegeCareer | null = null;
  screen: Screen = 'hub';
  paperTab = 0; // NEWS / SCHEDULE / STANDINGS / TOP 25 / PLAYOFF / BOX SCORE
  boxAt: number | null = null; // the box score that's open: which of this season's games (null: the last one)
  youPart = 0; // RATINGS / SEASON / CAREER
  teamPart = 0; // ROSTER / STATS
  plan: CPlan | null = null;
  lastLog: CLog | null = null;
  battleBefore: number | null = null;
  private picture: Photo | null = null; // from your last game
  private printedAt = 0; // when the paper with your last game came out

  private backdrop: Backdrop;
  /** before: the career's other pages (career.ts): his high school years, EXPORT SAVE. */
  constructor(private game: Game, private before: { career: unknown; exportNote: { text: string; color: string; until: number } | null; exportSave(): void; showHighSchool(): void }) { super(); this.backdrop = new Backdrop(game); }

  /** Opens a college career (the hub, or the screen for its phase). */
  open(c: CollegeCareer): void {
    if (c.s.seed !== this.career?.s.seed) this.picture = null;
    this.career = c;
    this.toHub();
  }

  toHub(): void {
    const c = this.career!;
    this.screen = c.s.phase === 'summary' ? 'summary' : c.s.phase === 'done' ? 'done' : 'hub';
    this.game.showCareer(this);
  }

  // ---------- game day ----------

  gameDay(): void {
    const c = this.career!;
    this.battleBefore = c.s.role === 'backup' ? c.s.battle : null;
    const plan = c.prepareGame();
    if (!plan) { this.toHub(); return; }
    this.plan = plan;
    if (plan.kind === 'none') { this.finish(); return; }
    this.screen = 'gameday';
  }

  play(): void {
    const c = this.career!, plan = this.plan!, sc = c.school, o = plan.opp, s = c.s;
    const home = plan.rec.home === s.schoolId && !plan.rec.neutral;
    const k = home || plan.rec.neutral ? kitsFor(sc.colors, o.colors) : kitsFor(o.colors, sc.colors);
    const kits: { you: Kit; cpu: Kit } = home || plan.rec.neutral ? { you: k.home, cpu: k.away } : { you: k.away, cpu: k.home };
    const shift = c.oppShift;
    this.game.playCareerGame({
      difficulty: s.difficulty,
      schools: { you: { name: sc.name, mascot: sc.mascot }, cpu: { name: o.name, mascot: o.mascot } },
      card: { story: plan.title, weather: plan.rec.site ?? 'SATURDAY' },
      match: plan.match, you: c.rosterWithYou(), opp: plan.oppRoster,
      units: { you: plan.units.you, cpu: { off: plan.units.cpu.off + shift, def: plan.units.cpu.def + shift } },
      kits,
      crowd: home || plan.rec.neutral ? { home: sc.colors, away: o.colors, homeName: sc.mascot, big: true, abbr: sc.abbr, event: plan.rec.neutral ? this.event(plan) : undefined } : { home: o.colors, away: sc.colors, homeName: o.mascot, big: true, abbr: o.abbr },
      intro: this.introFor(plan, home), script: plan.script,
      simDefense: s.defense === 'sim', coachCalls: s.calls !== 'you', endAtHalf: plan.endAtHalf, label: plan.label,
      onDone: (_m, stint) => this.finish(stint),
    });
  }

  /** What's painted at midfield and on the wall when nobody is at home: the bowl, the title game, the rivalry's city. */
  private event(plan: CPlan): { logo: string; awayName: string; name: string } {
    const g = plan.rec, logo = bowlOf(g.bowl)?.short ?? (g.round ? (g.fcs ? 'FCS' : 'CFP') : g.ccg ?? g.site ?? 'KICKOFF');
    return { logo, awayName: plan.opp.mascot, name: g.bowl ?? (g.round ? 'PLAYOFF' : g.ccg ? `${g.ccg} TITLE` : g.site ?? 'KICKOFF') };
  }
  private introFor(plan: CPlan, home: boolean): IntroInfo | undefined {
    const c = this.career!, m = plan.match, sc = c.school, o = plan.opp;
    if (m.quarter > 1 || m.clock < m.quarterSeconds || m.score.you + m.score.cpu > 0) return undefined;
    const big = !!(plan.rec.round || plan.rec.ccg || plan.rec.bowl || (c.rank(o.id) && c.rank(sc.id)));
    const tag = (id: string) => `${c.rank(id) ? `NO.${c.rank(id)} ` : ''}${c.record(id).text}`;
    return {
      home: home || plan.rec.neutral ? 'you' : 'cpu', top: plan.title, big, college: true, neutral: !!plan.rec.neutral,
      names: { you: sc.name, cpu: o.name }, mascots: { you: sc.mascot, cpu: o.mascot }, abbrs: { you: sc.abbr, cpu: o.abbr },
      colors: { you: sc.colors, cpu: o.colors }, tags: { you: tag(sc.id), cpu: tag(o.id) },
    };
  }

  finish(stint?: TeamStats): void {
    const c = this.career!;
    this.lastLog = c.finishGame(this.plan!, stint);
    this.plan = null;
    this.screen = 'result';
    this.boxAt = null;
    this.printedAt = performance.now();
    this.picture = stint || this.lastLog.kind !== 'none' ? this.game.photos.best : null;
    this.game.photos.load();
    this.game.showCareer(this);
  }

  // ---------- pages ----------

  get at(): string { return `college,${this.screen}`; }
  protected where(): string { return [this.screen, this.paperTab, this.boxAt, this.youPart, this.teamPart].join(); }

  /** Saturdays from the first weekend of September; the title games on the first one of December, then the bowls. */
  private date(week: number, off = 0): Date {
    const last = this.career!.lastWeek; // (the title game is on the 19th of January, whatever the playoff's size)
    return week <= 14 ? new Date(2026, 8, 5 + 7 * (week - 1) + off) : new Date(2026, 11, [50, 40, 32, 19, 12][Math.max(0, Math.min(4, last - week))] + off);
  }
  /** When a game is played (the bowls have their own dates). */
  private when(g: CGame, off = 0): Date {
    const b = g.round ? null : bowlOf(g.bowl), m = b?.date.match(/(Dec|Jan) (\d+)/);
    return m ? new Date(2026, m[1] === 'Dec' ? 11 : 12, +m[2] + off) : this.date(g.week, off);
  }
  private day(d: Date): string { return `${weekday(d)}, ${dayText(d)}`; }
  protected page(ctx: Ctx, v: View): void {
    const c = this.career;
    if (!c) return;
    theme(c.school.colors);
    if (PRINTED.includes(this.screen)) this.setType();
    else if (this.screen !== 'hub') screenBg(ctx, v);
    switch (this.screen) {
      case 'hub': this.renderHub(ctx, v); break;
      case 'paper': press.sheet(this, ctx, v); this.renderPaper(ctx, v); break;
      case 'you': this.renderYou(ctx, v); break;
      case 'team': this.renderTeam(ctx, v); break;
      case 'plan': this.renderPlan(ctx, v); break;
      case 'practice': this.renderPractice(ctx, v); break;
      case 'gameday': this.renderGameday(ctx, v); break;
      case 'result': spinIn(ctx, v, (performance.now() - this.printedAt) / 1000, () => { press.sheet(this, ctx, v); this.renderResult(ctx, v); }); break;
      case 'summary': press.sheet(this, ctx, v); this.renderSummary(ctx, v); break;
      case 'done': press.sheet(this, ctx, v); this.renderDone(ctx, v); break;
    }
    if (NAV_SCREENS.includes(this.screen) || this.screen === 'plan') this.nav(ctx, v, NAV, NAV_SCREENS.indexOf(this.screen), (i) => { this.screen = NAV_SCREENS[i]; });
  }
  /** The campus paper, today's date, and the second colour it's printed in. */
  private setType(): void {
    const c = this.career!, sc = c.school;
    edition(sc.colors);
    Object.assign(masthead, { paper: nice(paperName(sc.name, sc.name.length + sc.mascot.length)), day: c.s.phase === 'season' ? this.day(c.nextGame ? this.when(c.nextGame) : this.date(c.s.week)) : 'January' });
  }

  // ---------- home ----------

  private passer(pose?: Figure['pose'], yaw?: number): Figure { const c = this.career!; return passer(displayName(c.player), kitsFor(c.school.colors, ['#ffffff', '#222222']).home, jerseyNo(c.player), pose, yaw); }
  /** "6-1 (4-0)". */
  private standing(id: string): string { const q = this.career!.record(id); return `${q.text}${q.cw + q.cl ? ` (${q.cw}-${q.cl})` : ''}`; }
  private side(id: string): Side { const c = this.career!, t = c.team(id); return { town: nice(t.name), mascot: nice(t.mascot), rec: c.record(id).text, rank: c.rank(id) ?? 0 }; }
  private totals(): TeamStats { return this.career!.s.log.reduce((t, l) => { for (const k of Object.keys(t) as (keyof TeamStats)[]) t[k] += l.line[k] ?? 0; return t; }, newStats()); }
  /** What a big game is called in a sentence: "the Rose Bowl", "the SEC title game", "the playoff semifinal". */
  private big(g: CGame): string | null {
    const fin = g.fcs ? 'the FCS' : 'the playoff';
    if (g.round) return g.round === 'F' ? 'the national championship' : `${fin} ${{ R1: 'first round', R2: 'second round', QF: 'quarterfinal', SF: 'semifinal' }[g.round]}`;
    return g.bowl ? `the ${nice(g.bowl)}` : g.ccg ? `the ${nice(g.ccg)} title game` : null;
  }
  /** A rivalry game in words: what it's called, what they play for, how you've done in it. */
  private rival(g: CGame | null | undefined): { name: string | null; prize: string | null; w: number; l: number; kept?: 'W' | 'L' } | null {
    const r = g ? rivalryGame(g) : null, c = this.career!, the = (t?: string) => (t ? (t === 'THE GAME' ? 'The Game' : nice(t).replace(/^The /, 'the ')) : null);
    if (!g || !r) return null;
    const q = c.rivalSeries(c.opponentOf(g));
    return { name: the(r.name), prize: the(r.prize), w: q.w, l: q.l, kept: q.last };
  }
  /** What's over a game: the title game, the rivalry, or just the week. */
  private billing(g: CGame): { text: string; hot: boolean } {
    const big = this.big(g), r = this.rival(g), week = g.week === RIVALRY_WEEK ? 'Rivalry week' : `Week ${g.week}`;
    return big ? { text: cap(big.replace(/^the /, '')) + (g.round && g.bowl ? `: ${nice(g.bowl)}` : ''), hot: true } : r ? { text: r.name || r.prize ? `${week}: ${r.name ?? r.prize}` : g.week === RIVALRY_WEEK ? week : `${week}: a rivalry game`, hot: true } : { text: `Week ${g.week}${g.conf ? `: ${nice(this.career!.conf)}` : ''}`, hot: false };
  }
  /** Where a game is: "at home", "on the road", "in Dallas". */
  private place(g: CGame): string { return g.site ? `in ${nice(g.site)}` : g.neutral ? 'on a neutral field' : g.home === this.career!.s.schoolId ? 'at home' : 'on the road'; }
  private preview(g: CGame): Story {
    const c = this.career!, s = c.s, p = c.player, o = c.team(c.opponentOf(g)), l = s.log.at(-1);
    let streak = 0;
    for (const q of s.log.slice().reverse()) { const won = q.us > q.them; if (streak && won !== streak > 0) break; streak += won ? 1 : -1; }
    return before({
      first: nice(p.first), last: nice(p.last), cls: classText(c.classLabel).toLowerCase(), style: say(ARCHETYPES.find((a) => a.id === p.archetype)!.name).toLowerCase(), seed: s.seed + s.week,
      backup: s.role === 'backup' ? { starter: surname(s.starter?.name ?? 'A SENIOR'), battle: s.battle } : null,
      us: this.side(s.schoolId), opp: this.side(o.id), at: g.neutral ? 'neutral' : g.home === s.schoolId ? 'home' : 'away', when: weekday(this.when(g)),
      game: this.big(g), left: g.round ? (({ R2: 4, QF: 3, SF: 2, F: 1 } as Partial<Record<CRound, number>>)[g.round] ?? roundsFor(c.size(true)).length) : 0, title: 'a national title', rival: this.rival(g),
      tag: g.conf && !s.log.some((q) => s.games.some((x) => x.week === q.week && x.conf && c.mine(x))) ? `${nice(c.conf)} play starts ${g.home === s.schoolId ? 'with' : 'at'} ${nice(o.name)}` : null,
      season: this.totals(), games: s.log.filter((x) => x.kind !== 'none').length, streak, was: l ? { opp: nice(c.team(l.opp).name), us: l.us, them: l.them } : null,
      more: [...(g.site ? [`The game is in ${nice(g.site)}, so nobody is at home.`] : []), ...(s.headlines.includes('BYE WEEK') ? [`The ${nice(c.school.mascot)} had last week off.`] : []), ...(g.conf ? [`It counts in the ${nice(c.conf)}, where ${nice(c.school.name)} is ${c.record().cw}-${c.record().cl}.`] : [])],
    });
  }

  /** Home: your school's stadium on game day, you on the sideline, the next game; the paper lies there with what's new. */
  private renderHub(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, sc = c.school, g = c.nextGame, backup = s.role === 'backup', L = homeLayout(v), rk = c.rank(s.schoolId), kit = kitsFor(sc.colors, ['#ffffff', '#222222']).home, bill = g ? this.billing(g) : null;
    ctx.clearRect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below);
    this.backdrop.draw(v, { name: sc.name, mascot: sc.mascot, colors: sc.colors, kit, big: true, light: (['day', 'sunset', 'night'] as const)[(s.seed + (g?.week ?? 0)) % 3], snow: false });
    const team = (id: string) => { const t = c.team(id), k = c.rank(id); return { name: t.name, note: `${k ? `No. ${k}, ` : ''}${c.record(id).text}`, colors: t.colors, you: id === s.schoolId }; }, rec = c.record();
    drawHome(ctx, v, {
      school: sc, record: `${rec.text}${rec.cw + rec.cl ? `, ${rec.cw}-${rec.cl} in the ${nice(c.conf)}` : ''}${rk ? `, No. ${rk}` : ''}`, you: `${p.first} ${p.last}`, ovr: qbOvr(p), what: `${classText(c.classLabel)}${backup ? ', backup' : ''}`, figure: this.passer(backup ? 'hips' : 'hold', 2.75),
      battle: backup ? { value: s.battle, starter: surname(s.starter?.name ?? 'THE STARTER') } : undefined,
      next: g && bill ? { over: bill.text, hot: bill.hot, teams: [team(g.away), team(g.home)], middle: g.neutral ? 'vs' : 'at', line: `${this.day(this.when(g))}, ${this.place(g)}` } : null,
      done: say(c.finish()), play: 'PLAY', practice: g ? { text: 'Practice', on: c.practiced } : null,
    });
    this.setType();
    const l = this.leadStory(ctx), N = L.paper;
    press.folded(ctx, N.x, N.y, N.w, N.h, v.landscape ? -0.07 : -0.09, masthead.paper, l.story.head, l.photo);
    this.on('paper', rect(N.x - N.w / 2, N.y - N.h / 2, N.w, N.h), () => { this.screen = 'paper'; this.paperTab = 0; });
    this.on('gear', L.gear, () => { this.screen = 'plan'; });
    if (g) { this.on('practice', L.practice, () => { this.screen = 'practice'; }); this.on('play', L.play, () => this.gameDay()); }
  }

  private renderPractice(ctx: Ctx, v: View): void {
    const c = this.career!, script = c.weekScript(), g = c.nextGame;
    if (!script || !g) { this.screen = 'hub'; return; }
    practicePage(this, ctx, v, {
      script, coach: nice(coachOf(c.school.name)), opp: nice(c.team(c.opponentOf(g)).name), backup: c.s.role === 'backup',
      run: () => this.practice(true), free: () => this.practice(false), game: () => this.gameDay(), back: () => { this.screen = 'hub'; },
    });
  }
  /** Onto the practice field: your team in its colours against the scout team, who play like this week's opponent. */
  practice(scripted: boolean): void {
    const c = this.career!, sc = c.school, w = c.weekScript(), g = c.nextGame, k = kitsFor(sc.colors, sc.colors);
    if (!w || !g) return;
    const match = new Match('you', 900);
    match.names.you = sc.abbr;
    this.game.startPractice({ script: scripted ? w : undefined, style: w.style, onRep: () => saveCollege(c.s), onDone: () => { this.screen = 'practice'; this.game.showCareer(this); } }, {
      difficulty: c.s.difficulty, match, you: c.rosterWithYou(), opp: c.opponentRoster(c.opponentOf(g)), units: { you: { off: 0, def: 0 }, cpu: { off: 0, def: 0 } }, simDefense: true, coachCalls: false, endAtHalf: false, label: '',
      schools: { you: { name: sc.name, mascot: sc.mascot }, cpu: { name: sc.mascot, mascot: sc.mascot } }, kits: { you: k.home, cpu: k.away },
      crowd: { home: sc.colors, away: sc.colors, homeName: sc.mascot, big: true, abbr: sc.abbr }, onDone: () => undefined,
    });
  }

  private renderPlan(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, F = frame(v), top = v.landscape ? F.top : 32, set = !!s.field && s.phase === 'season'; // (this year's playoff is already drawn up)
    title(ctx, v, 'OPTIONS');
    const list: Choice[] = [
      { id: 'calls', name: 'Play calling', value: s.calls === 'you' ? 'You' : 'Coach', hint: s.calls === 'you' ? 'You pick every play' : 'Coach calls, you run it' },
      { id: 'defense', name: 'Defense', value: s.defense === 'play' ? 'You play' : 'Simulated', hint: s.defense === 'play' ? "You're the middle linebacker" : 'You only play offense' },
      { id: 'diff', name: 'Difficulty', value: nice(DIFFICULTIES.find((d) => d.id === s.difficulty)!.name), hint: DIFF_NOTE[s.difficulty] },
      { id: 'playoff', name: c.fcs ? 'FCS playoff' : 'Playoff', value: sizeName(c.size()), hint: set ? 'From next season on' : sizeNote(c.size()) },
      { id: 'quarter', name: 'Quarters', value: nice(quarterName(s.quarter)).toLowerCase(), hint: 'From your next game on' },
    ];
    this.choices(ctx, v, list, top, (id, dir) => {
      if (id === 'calls') s.calls = s.calls === 'you' ? 'coach' : 'you';
      if (id === 'defense') s.defense = s.defense === 'play' ? 'sim' : 'play';
      if (id === 'diff') s.difficulty = cycle(DIFFICULTIES, s.difficulty, dir) as Difficulty;
      if (id === 'quarter') s.quarter = stepQuarter(s.quarter, dir);
      if (id === 'playoff') s.playoff = PLAYOFF_SIZES[(PLAYOFF_SIZES.indexOf(c.size()) + dir + PLAYOFF_SIZES.length) % PLAYOFF_SIZES.length];
      saveCollege(s);
    });
    const y = top + (v.landscape ? Math.ceil(list.length / 2) * 25 : list.length * 29) + 6, h = v.landscape ? 20 : 25;
    const all = v.w - 2 * SIDE, half = (all - 20) / 2, a = v.landscape ? rect(SIDE, y, half, h) : rect(SIDE, y, all, h), b = v.landscape ? rect(SIDE + half + 20, y, half, h) : rect(SIDE, y + h, all, h);
    menuRow(this, ctx, 'export', a, 'Export save', 'Copies it as text', () => { this.game.afterTap = () => this.before.exportSave(); });
    menuRow(this, ctx, 'quit', b, 'Main menu', 'Your career is saved', () => this.game.showTitle());
    this.note(ctx, SIDE, b.y + h + 6, all, this.before.exportNote);
  }

  // ---------- the season ----------

  /** The paper: the news, the schedule, your conference, the top 25, the playoff, the box score of any game. */
  private renderPaper(ctx: Ctx, v: View): void {
    const c = this.career!, i = this.paperTab, us = this.side(c.s.schoolId);
    press.tabs(this, ctx, v, ['', 'Schedule', c.conf === 'INDEPENDENT' ? 'Independents' : nice(c.conf), 'Top 25', 'Playoff', 'Box score'][i], PAPER, i, (k) => { this.paperTab = k; this.boxAt = null; }, i ? `${us.mascot}, ${us.rec}` : `${us.mascot} ${us.rec}${us.rank ? `, No. ${us.rank}` : ''}`, `C${i + 1}`);
    this.flow(ctx, v, press.body(v), [() => this.newsBlocks(ctx, v), () => this.scheduleBlocks(ctx, v), () => this.confBlocks(ctx, v), () => this.pollBlocks(ctx, v), () => this.playoffBlocks(ctx, v), () => this.boxPage(ctx, v)][i](), this.seasonPhoto(ctx));
  }
  /** What the front page is about: your last game, or the next one before there was any. */
  private leadStory(ctx: Ctx): press.Lead {
    const c = this.career!, s = c.s, p = c.player, l = s.log.at(-1), g = c.nextGame, last = nice(p.last), pic = this.picture, backup = s.role === 'backup';
    const who = (r: Rect, pose: Figure['pose'], seed: number) => press.portrait(ctx, r, this.passer(pose, 2.95), c.school.colors, seed + 40, { x: seed % 2 ? 0.38 : 0.62 });
    if (l) {
      const won = l.us > l.them, q = s.games.find((x) => x.week === l.week && c.mine(x)), bill = q ? this.billing(q) : null;
      return { over: bill?.hot ? bill.text : `Week ${l.week}`, story: this.report(l), photo: (r) => (pic ? press.gamePhoto(ctx, r, pic) : who(r, won ? (['point', 'flex', 'cheer'] as const)[l.week % 3] : 'sad', l.week)), caption: pic ? press.photoText(pic, last) : l.kind === 'none' ? `${nice(p.first)} ${last} did not play.` : `${nice(p.first)} ${last} after the ${Math.max(l.us, l.them)}-${Math.min(l.us, l.them)} ${won ? 'win' : 'loss'}.` };
    }
    const story: Story = g ? this.preview(g) : { head: `${nice(c.school.mascot)}: ${say(c.finish()).toLowerCase()}`, deck: `${nice(c.school.name)} finishes ${c.record().text}`, paras: [] };
    return { over: 'The season starts', story, photo: (r) => who(r, backup ? 'idle' : 'hold', s.year), caption: backup ? `${nice(p.first)} ${last} (${jerseyNo(p)}) waits on the sideline.` : `${nice(p.first)} ${last} (${jerseyNo(p)}), ${classText(c.classLabel).toLowerCase()} quarterback.` };
  }
  private newsBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, w = colW(v), g = c.nextGame, next = g && s.log.length ? this.preview(g) : null, news = s.headlines.filter((h) => h !== 'BYE WEEK');
    return [
      ...press.lead(ctx, v, this.leadStory(ctx)),
      ...(news.length ? [space(3), press.head(ctx, 'Around the country'), ...news.map((h) => press.para(ctx, line(h), w))] : []),
      ...(next ? [space(6), ...press.feature(ctx, v, next.head, next.paras)] : []),
    ];
  }
  /** One of this season's games, as the box score wants it. */
  private boxGame(l: CLog): BoxGame | null {
    const c = this.career!, b = c.boxOf(l), o = c.team(l.opp), sc = c.school, g = c.s.games.find((q) => q.week === l.week && c.mine(q));
    if (!b || !g) return null;
    const big = this.big(g);
    return {
      over: big ? cap(big.replace(/^the /, '')) : `Week ${l.week}`, note: `${cap(this.place(g))}, ${dayText(this.when(g))}`, ot: l.ot, me: displayName(c.player), mine: l.line, team: l.team, box: l.box,
      us: { town: nice(sc.name), abbr: sc.abbr, pts: l.us, stats: b.us }, them: { town: nice(o.name), abbr: o.abbr, pts: l.them, stats: b.them }, other: l.box?.qbs[0] ?? c.otherQb, qb: l.box?.qbs[1] ?? 'QUARTERBACK',
    };
  }
  private openBox(i: number): void { this.screen = 'paper'; this.paperTab = BOX; this.boxAt = i; }
  /** The box score of your last game, or any other one of this season. */
  private boxPage(ctx: Ctx, v: View): Block[] {
    const c = this.career!, log = c.s.log, i = clamp(this.boxAt ?? log.length - 1, 0, Math.max(0, log.length - 1)), l = log[i], g = l && this.boxGame(l), w = colW(v), name = (q: CLog) => { const r = c.s.games.find((x) => x.week === q.week && c.mine(x)); return r?.round ? { R1: '1st round', R2: '2nd round', QF: 'Quarterfinal', SF: 'Semifinal', F: 'Final' }[r.round] : r?.bowl ? 'The bowl' : r?.ccg ? 'Title game' : `Week ${q.week}`; };
    if (!g) { const o = c.nextGame ? nice(c.team(c.opponentOf(c.nextGame)).name) : ''; return [together([press.head(ctx, 'No games yet'), press.para(ctx, o ? `The first box score of the season is in here the morning after ${o}.` : 'The season is over.', w)])]; }
    const go = (k: number): [string, () => void] | null => (log[k] ? [name(log[k]), () => { this.boxAt = k; }] : null);
    return [picker(this, ctx, g, go(i - 1), go(i + 1)), ...boxBlocks(ctx, v, g, w)];
  }
  /** Who's next, under the schedule; your helmet under the rest. */
  private seasonPhoto(ctx: Ctx): Filler {
    const c = this.career!, g = c.nextGame, sc = c.school, n = (id: string) => [...id].reduce((t, q) => t + q.charCodeAt(0), 0);
    if (this.paperTab === 1 && g) { const o = c.team(c.opponentOf(g)); return { draw: (r) => press.still(ctx, r, o.colors, n(o.id)), text: `${nice(o.name)} (${c.record(o.id).text}) is next, ${this.place(g)} ${dayText(this.when(g))}.` }; }
    return { draw: (r) => press.still(ctx, r, sc.colors, n(sc.id)), text: `${nice(sc.name)} (${c.record().text}).` };
  }
  private scheduleBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, mine = s.games.filter((g) => c.mine(g)).sort((a, b) => a.week - b.week);
    const line = (g: CGame) => {
      const o = c.team(c.opponentOf(g)), home = g.home === s.schoolId, done = played(g), us = home ? g.hs! : g.as!, them = home ? g.as! : g.hs!, k = c.rank(o.id), now = g.week === s.week && !done;
      const at = s.log.findIndex((l) => l.week === g.week), r = press.row(ctx, v, {
        lead: g.week <= 13 ? `${g.week}` : '', name: `${home || g.neutral ? '' : 'at '}${k ? `No. ${k} ` : ''}${nice(o.name)}`, mine: now, bold: done && us > them,
        note: g.ccg ? 'title game' : g.round || g.bowl ? cap(this.big(g)!.replace(/^the /, '')) : [this.rival(g) ? 'rival' : g.conf ? '' : 'non-conference', g.site ? nice(g.site) : ''].filter(Boolean).join(', '),
        cells: [done ? press.score(us, them, g.ot) : { t: `${dayText(this.when(g))}   ${c.record(o.id).text}`, w: 46, color: P.soft }],
      });
      return at < 0 ? r : { ...r, draw: (x: number, y: number, w: number, top: boolean) => { this.on(`game-${g.week}`, rect(x - 3, y, w + 6, r.h), () => this.openBox(at)); r.draw(x, y, w, top); } };
    };
    const reg = mine.filter((g) => g.week <= 13), post = mine.filter((g) => g.week > 13), off = Array.from({ length: 13 }, (_, i) => i + 1).filter((w) => !reg.some((g) => g.week === w));
    return [press.head(ctx, `${nice(c.school.name)}, year ${s.year + 1}`), ...reg.map(line), ...(off.length ? [press.aside(ctx, `Off in week${off.length > 1 ? 's' : ''} ${off.join(', ').replace(/, (\d+)$/, ' and $1')}.`, colW(v))] : []), ...(post.length ? [space(6), press.head(ctx, 'After the season'), ...post.map(line)] : []), ...(s.log.length ? [space(3), press.aside(ctx, 'Touch a game for its box score.', colW(v))] : []), ...this.datesBlocks(ctx, v, mine)];
  }
  /** Under the schedule: the rivalry of the year, and the big schools that come back next year. */
  private datesBlocks(ctx: Ctx, v: View, mine: CGame[]): Block[] {
    const c = this.career!, sc = c.school, last = nice(c.player.last), town = nice(sc.name), out: Block[] = [];
    const big = rivalsOf(sc.id).flatMap((r) => mine.filter((g) => rivalryGame(g) === r))[0], r = this.rival(big);
    if (big && r) {
      const o = c.team(c.opponentOf(big)), won = played(big) ? winnerOf(big) === sc.id : null, score = played(big) ? `${Math.max(big.hs!, big.as!)}-${Math.min(big.hs!, big.as!)}` : '';
      out.push(space(8), ...press.feature(ctx, v, r.prize ? `Every year, ${r.prize}` : r.name ? cap(r.name) : `${town} and ${nice(o.name)}, every year`, [
        `${town} and ${nice(o.name)} ${r.prize ? `play for ${r.prize}${r.name ? ` in ${r.name}` : ''}, and it stays with the winner until the next one` : 'meet every year'}. ${won === null ? `This year's game is on ${dayText(this.when(big))}, ${this.place(big)}.` : `This year ${won ? town : nice(o.name)} won it, ${score}.`}`,
        r.w + r.l ? `${town} is ${r.w}-${r.l} in it since ${last} got there.` : `It will be ${last}'s first.`]));
    }
    const back = mine.find((g) => g.series === 1);
    if (back) { const o = nice(c.team(c.opponentOf(back)).name); out.push(space(6), press.aside(ctx, `${back.home === sc.id ? `${town} goes to ${o}` : `${o} comes to ${town}`} next year: it's a home and home.`, colW(v))); }
    return out;
  }
  private pollBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, mine = s.poll.indexOf(s.schoolId) + 1, last = s.games.filter(played).reduce((w, g) => Math.max(w, g.week), 0);
    return [press.head(ctx, `${c.fcs ? 'FCS' : 'The nation'}, ${last ? (last > 13 ? 'after the season' : `after week ${last}`) : 'before the season'}`, [{ t: 'Record', w: 24 }, { t: '', w: 17 }]), ...s.poll.slice(0, 25).map((id, i) => {
      const t = c.team(id);
      return press.row(ctx, v, { lead: `${i + 1}`, name: nice(t.name), note: nice(t.conference), mine: id === s.schoolId, cells: [{ t: c.record(id).text, w: 24 }, s.pollPrev ? press.moveCell(s.pollPrev.indexOf(id) + 1, i + 1, 25) : { t: '', w: 17 }] });
    }), ...(mine > 25 ? [space(5), press.aside(ctx, `${nice(c.school.name)} is No. ${mine} of ${s.poll.length}.`, colW(v))] : [])];
  }
  private confBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, ind = c.conf === 'INDEPENDENT';
    return [press.head(ctx, ind ? 'Independents' : nice(c.conf), ind ? [{ t: 'All', w: 22 }] : [{ t: 'Conf.', w: 26 }, { t: 'All', w: 22 }]), ...confOrder(c.conf, s.games).map((st, i) => {
      const t = c.team(st.id), k = c.rank(st.id);
      return press.row(ctx, v, { lead: `${i + 1}`, name: nice(t.name), note: k ? `No. ${k}` : '', mine: st.id === s.schoolId, quiet: !ind && !c.fcs && i >= 2, cells: [...(ind ? [] : [{ t: `${st.cw}-${st.cl}`, w: 26 }]), { t: `${st.w}-${st.l}`, w: 22 }] });
    }), ...(ind || c.fcs ? [] : [space(4), press.aside(ctx, 'The top two play for the title.', colW(v))])];
  }
  /** One game of a bracket: both teams, one over the other. */
  private pair(ctx: Ctx, v: View, g: CGame, seeds: string[] = []): Block[] {
    const c = this.career!, side = (id: string, pts: number | undefined) => {
      const t = c.team(id), done = played(g), won = done && winnerOf(g) === id, seed = seeds.indexOf(id) + 1;
      return press.row(ctx, v, { lead: seed ? `${seed}` : c.rank(id) ? `${c.rank(id)}` : '', name: nice(t.name), mine: id === c.s.schoolId, quiet: done && !won, bold: won, cells: [{ t: done ? `${pts}${g.ot && won ? ' OT' : ''}` : c.record(id).text, w: 26 }] });
    };
    return [side(g.home, g.hs), side(g.away, g.as), space(5)];
  }
  private playoffBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, w = colW(v), field = c.fcs ? s.fcsField : s.field;
    if (!field) return this.ifToday(ctx, v);
    const name: Record<CRound, string> = { R1: 'First round', R2: 'Second round', QF: 'Quarterfinals', SF: 'Semifinals', F: 'National championship' };
    const games = (rd: CRound) => s.games.filter((g) => g.round === rd && !!g.fcs === c.fcs), champ = c.champion;
    const own = s.games.filter((g) => g.bowl && !g.round && c.mine(g));
    return [
      ...(own.length ? [press.head(ctx, 'Your bowl'), this.bowlBlock(ctx, own[0]), space(6)] : []),
      ...(field.length ? [] : [press.head(ctx, 'No playoff this year'), press.para(ctx, champ ? `${nice(c.team(champ).name)} finished No. 1 in the last ranking and is the national champion.` : 'Whoever is No. 1 after the bowls is the national champion.', w), space(4)]),
      ...roundsFor(field.length).filter((rd) => games(rd).length).reverse().flatMap((rd) => [press.head(ctx, name[rd]), ...games(rd).flatMap((g) => [...(g.site ? [press.aside(ctx, g.bowl ? `${nice(g.bowl)}, ${nice(g.site)}` : nice(g.site), w)] : []), ...this.pair(ctx, v, g, field)]), space(4)]),
      ...this.bowlBlocks(ctx),
    ];
  }
  /** One bowl: where it is, and who plays or who won. */
  private bowlBlock(ctx: Ctx, g: CGame): Block {
    const c = this.career!, done = played(g), win = done ? winnerOf(g) : '', lose = win === g.home ? g.away : g.home;
    const who = (id: string) => `${c.rank(id) ? `No. ${c.rank(id)} ` : ''}${nice(c.team(id).name)}`, rec = (id: string) => `${who(id)} (${c.record(id).text})`;
    return press.event(ctx, nice(g.bowl!), `${g.site ? `${nice(g.site)}, ` : ''}${dayText(this.when(g))}`, done ? `${who(win)} ${Math.max(g.hs!, g.as!)}, ${who(lose)} ${Math.min(g.hs!, g.as!)}${g.ot ? ', overtime' : ''}` : `${rec(g.home)} and ${rec(g.away)}`, c.mine(g));
  }
  /** The bowls, from the best to the smallest. */
  private bowlBlocks(ctx: Ctx): Block[] {
    const games = this.career!.s.games.filter((g) => g.bowl && !g.round);
    return games.length ? [press.head(ctx, 'The bowls'), ...games.map((g) => this.bowlBlock(ctx, g))] : [];
  }
  private today: { key: string; field: string[]; bowl: CGame | null } = { key: '', field: [], bowl: null };
  /** Before it's set: who'd be in the playoff now, and where you'd be going. */
  private ifToday(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, w = colW(v), size = c.size(), week = s.log.length + s.week * 50, key = `${s.seed}.${s.year}.${week}.${size}`;
    if (this.today.key !== key) { // (once a week is enough)
      const order = collegePoll(s.teams, s.games, c.fcs ? 'FCS' : 'FBS'), field = c.fcs ? order.slice(0, size) : playoffField(order, s.games, size);
      const wins = Math.max(1, Math.ceil(Math.max(...[...s.games].filter((g) => c.mine(g) && played(g)).map((g) => g.week), 0) * 0.45));
      this.today = { key, field, bowl: c.fcs || s.week < 6 || field.includes(s.schoolId) ? null : makeBowls(order, field, s.games, s.year, new Rng(s.seed + s.week), wins).find((g) => c.mine(g)) ?? null };
    }
    const { field, bowl } = this.today, o = bowl ? c.team(c.opponentOf(bowl)) : null;
    return [
      ...(bowl && o ? [press.head(ctx, 'Where you would go'), press.para(ctx, `The ${nice(bowl.bowl!)} in ${nice(bowl.site!)}, against ${nice(o.name)} (${c.record(o.id).text}), if the season ended now.`, w), space(4)] : []),
      ...(size ? [press.head(ctx, 'If it started today', [{ t: 'Record', w: 24 }]), ...field.map((id, i) => { const t = c.team(id); return press.row(ctx, v, { lead: `${i + 1}`, name: nice(t.name), note: nice(t.conference), mine: id === s.schoolId, cells: [{ t: c.record(id).text, w: 24 }] }); }), space(4)] : [press.head(ctx, 'No playoff this year')]),
      press.aside(ctx, size === 0 ? 'Everybody plays a bowl, and whoever is No. 1 in the last ranking is the national champion.'
        : c.fcs ? `The top ${size} of the FCS ranking play for the title.`
        : size < 8 ? `The top ${size === 2 ? 'two' : 'four'} of the ranking, and nobody else.`
        : `The ${size >= 24 ? 'ten' : 'five best'} conference champions and the next ${num(size - (size >= 24 ? 10 : 5))} in the ranking.${2 ** roundsFor(size).length > size ? ` The top ${num(2 ** roundsFor(size).length - size)} skip the first round.` : ''}`, w),
    ];
  }

  // ---------- you and your team ----------

  /** You: how good you are and what you work on, this season's numbers, and the seasons before it. */
  private renderYou(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, B = personTop(ctx, v, c.school.colors, c.school.abbr, this.passer('cock', 2.8), `${p.first} ${p.last}`, `No. ${jerseyNo(p)}, ${classText(c.classLabel).toLowerCase()}, ${say(ARCHETYPES.find((a) => a.id === p.archetype)!.name).toLowerCase()}`, qbOvr(p));
    const win = parts(this, ctx, B.win, B.x, B.w, ['Ratings', 'Season', 'Career'], this.youPart, (i) => { this.youPart = i; }), rid = c.rivalId, ser = rid ? c.rivalSeries(rid) : { w: 0, l: 0 };
    this.flow(ctx, v, win, [
      () => ratingBlocks(this, ctx, v, p, s.focus, (f) => { s.focus = f; saveCollege(s); }, B.w),
      () => seasonBlocks(this, ctx, B.w, this.totals(), s.log.map((l) => { const o = c.team(l.opp); return { lead: '', name: `${l.home ? '' : 'at '}${nice(o.name)}`, colors: o.colors, us: l.us, them: l.them, line: l.kind === 'none' ? null : l.line, grade: l.grade }; }), (i) => this.openBox(i)),
      () => [...careerBlocks(ctx, B.w, s.seasons.map((q) => ({ name: classText(q.cls), record: q.record, finish: `${say(q.finish)}${q.rank ? `, No. ${q.rank}` : ''}`, stats: q.stats, games: q.gp, note: `${nice(q.role)}, ${q.gp ? some(q.gp, 'game') : q.redshirt ? 'redshirt year' : 'did not play'}. ${q.avg !== undefined ? `Grade ${letterGrade(q.avg)}, ` : ''}${q.ovr} overall.` })), s.awards, 'Your first season is under way. It goes here when it ends.', [
        ['Eligibility used', `${s.elig} of 4 seasons${s.redshirted ? ', redshirted' : ''}`], ...(rid && ser.w + ser.l ? [[`Against ${nice(c.team(rid).name)}`, `${ser.w}-${ser.l}`] as [string, string]] : []),
      ]), space(10), { h: 20, head: true, draw: (x: number, y: number, w: number) => { const n = write(ctx, 'HIGH SCHOOL', x, y + 4, { size: 8.5, face: 'show' }); write(ctx, `${nice(s.hs.school)}, ${some(s.hs.stars, 'star')}`, x + w, y + 7, { color: T.dim, align: 'right', max: w - n - 8 }); } },
      ...(this.before.career ? [{ h: 22, draw: (x: number, y: number, w: number) => menuRow(this, ctx, 'highschool', rect(x, y, w, 20), 'Trophy case', 'What he won there', () => this.before.showHighSchool()) } as Block] : []),
      ...careerBlocks(ctx, B.w, highSchoolYears(p.seasons), p.awards.filter((a) => !a.startsWith('SIGNED')), '')],
    ][this.youPart](), null, 1, B.x, B.w);
  }
  /** What your team does in a game, and who does it. */
  private teamStats(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, gp = s.log.length, n = (f: (l: CLog) => number) => (gp ? s.log.reduce((t, l) => t + f(l), 0) / gp : 0), div = c.school.division;
    const pts = new Map<string, { n: number; pf: number; pa: number }>();
    for (const g of s.games) if (played(g)) for (const [id, a, b] of [[g.home, g.hs!, g.as!], [g.away, g.as!, g.hs!]] as const) if (c.team(id).division === div) { const t = pts.get(id) ?? { n: 0, pf: 0, pa: 0 }; t.n++; t.pf += a; t.pa += b; pts.set(id, t); }
    const at = (k: 'pf' | 'pa', best: 1 | -1) => { const me = pts.get(s.schoolId); if (!me) return {}; const place = 1 + [...pts.values()].filter((t) => best * (t[k] / t.n - me[k] / me.n) > 0.001).length; return { rank: nth(place), good: place <= 10 }; };
    const box = (f: (b: { us: TeamStats; them: TeamStats }) => number) => `${Math.round(n((l) => { const b = c.boxOf(l); return b ? f(b) : 0; }))}`, all = (t: TeamStats) => t.yards + ground(t).yds;
    return teamBlocks(ctx, v, gp, [
      { name: 'Points', value: n((l) => l.us).toFixed(1), ...at('pf', 1) }, { name: 'Points allowed', value: n((l) => l.them).toFixed(1), ...at('pa', -1) }, { name: 'Yards', value: box((b) => all(b.us)) }, { name: 'Yards allowed', value: box((b) => all(b.them)) },
      { name: 'Passing yards', value: box((b) => b.us.yards) }, { name: 'Rushing yards', value: box((b) => ground(b.us).yds) },
    ], `Of ${pts.size} in the ${div}`, c.passers(), c.teamTotals(), colW(v));
  }
  /** His college career on the paper's last page. */
  private careerBlocks(ctx: Ctx, v: View): Block[] {
    const c = this.career!, s = c.s, w = colW(v);
    const rid = c.rivalId, ser = rid ? c.rivalSeries(rid) : { w: 0, l: 0 };
    const tot = s.seasons.reduce((t, q) => { for (const k of Object.keys(t) as (keyof TeamStats)[]) t[k] += q.stats[k] ?? 0; return t; }, newStats());
    return [
      ...(s.seasons.length ? [{ h: 27, draw: (x: number, y: number, rw: number) => { press.figures(ctx, x, y + 2, rw, [[yds(tot.yards), 'Yards'], [`${tot.tds}`, 'TD'], [`${tot.int}`, 'INT'], [tot.att ? passerRating(tot).toFixed(1) : '\u2013', 'Rating']], 10); } } as Block] : []),
      press.para(ctx, `${s.elig ? cap(some(s.elig, 'season')) : 'None'} of his four seasons of eligibility used${s.redshirted ? ', with a redshirt year' : ''}.`, w), space(3),
      ...collegeYears(ctx, s.seasons),
      ...(s.awards.length ? [press.head(ctx, 'Honors'), ...s.awards.map((a) => press.para(ctx, nice(a), w)), space(4)] : []),
      ...(rid && ser.w + ser.l ? [press.fact(ctx, `Against ${nice(c.team(rid).name)}`, `${ser.w}-${ser.l}`), space(4)] : []),
      press.head(ctx, 'Before college'), press.para(ctx, `${nice(s.hs.school)} High School, ${s.hs.stars}-star recruit${s.walkOn ? ', walked on here' : ''}.`, w),
    ];
  }
  private renderTeam(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, sc = c.school, t = s.teams[sc.id], rk = c.rank(sc.id), lead = (k: 'off' | 'def') => 1 + Object.values(s.teams).filter((q) => c.team(q.id).division === sc.division && q[k] > t[k]).length;
    const top = teamTop(ctx, v, sc, `${nice(sc.mascot)}, ${c.record().text}${rk ? `, No. ${rk}` : ''}`, `${v.landscape ? '' : `${nice(sc.conference)}. `}Offense No. ${lead('off')}, defense No. ${lead('def')}`);
    const win = parts(this, ctx, rect(0, top, v.w, frame(v).bottom - top), SIDE, v.w - 2 * SIDE, ['Roster', 'Stats'], this.teamPart, (i) => { this.teamPart = i; });
    this.flow(ctx, v, win, this.teamPart ? this.teamStats(ctx, v) : rosterBlocks(ctx, v, c.rosterWithYou(), displayName(c.player)));
  }

  // ---------- game day and the result ----------

  private renderGameday(ctx: Ctx, v: View): void {
    const c = this.career!, plan = this.plan!, m = plan.match, sc = c.school, o = plan.opp, home = plan.rec.home === c.s.schoolId, started = m.quarter > 1 || m.clock < m.quarterSeconds;
    const us = { name: sc.name, note: this.standing(sc.id), colors: sc.colors, you: true }, them = { name: o.name, note: this.standing(o.id), colors: o.colors, you: false };
    const qb = plan.oppRoster.players.find((p) => p.slot === 'QB')!, d = plan.oppRoster.players.filter((p) => ['DL', 'LB', 'CB', 'S', 'NB'].includes(p.pos)).sort((a, b) => b.ovr - a.ovr)[0];
    const lines = started ? [`${say(plan.detail)}.`, `${nice(m.periodText)}, ${m.offense === 'you' ? 'your' : 'their'} ball, ${m.drive.downText.toLowerCase().replace('&', 'and')}.`]
      : [`Their quarterback is ${nice(qb.name)} (${qb.ovr}). Watch ${d.pos} ${nice(d.name)} (${d.ovr}) on defense.`];
    const r = this.rival(plan.rec);
    if (!started && r) lines.unshift(`${r.prize && r.name ? `For ${r.prize}. ` : ''}${r.w + r.l ? `You are ${r.w}-${r.l} against them.` : 'Your first game against them.'}`);
    drawDuel(ctx, v, {
      over: started ? say(plan.label) : this.billing(plan.rec).text, hot: this.billing(plan.rec).hot, teams: home ? [them, us] : [us, them], middle: started ? (home ? `${m.score.cpu} - ${m.score.you}` : `${m.score.you} - ${m.score.cpu}`) : plan.rec.neutral ? 'VS' : 'AT',
      lines, keys: [], foot: plan.endAtHalf ? 'You play to halftime.' : '', button: plan.kind === 'full' ? 'KICKOFF' : 'TAKE THE FIELD',
    });
    this.on('go', bottomButton(v), () => this.play());
  }

  /** The story of a game you've played. */
  private report(l: CLog): Story {
    const c = this.career!, p = c.player, last = nice(p.last), us = this.side(c.s.schoolId), them = this.side(l.opp), sat = l.kind === 'none', g = c.s.games.find((q) => q.week === l.week && c.mine(q)), big = g ? this.big(g) : null, final = g?.round === 'F', r = this.rival(g);
    return after({ first: nice(p.first), last, us, opp: them, pts: l.us, their: l.them, ot: l.ot, when: `on ${weekday(g ? this.when(g) : this.date(l.week))}`, game: big && !final ? big : r?.name ?? '', line: sat ? null : l.line, part: l.kind === 'scenario' ? 'off the bench' : '', rival: r?.prize ?? null, duel: r && !r.prize ? r.name ?? 'the rivalry game' : null, kept: r?.kept, final, title: 'the national title', target: '', run: '', seed: c.s.seed + l.week, drilled: l.script });
  }
  private renderResult(ctx: Ctx, v: View): void {
    const c = this.career!, l = this.lastLog!, sc = c.school, won = l.us > l.them, p = c.player, last = nice(p.last), us = this.side(sc.id), them = this.side(l.opp), sat = l.kind === 'none', g = c.s.games.find((q) => q.week === l.week && c.mine(q));
    const bill = g ? this.billing(g) : null;
    const text = this.report(l);
    const conf = c.s.games.filter((q) => q.week === l.week && played(q) && !c.mine(q) && (c.team(q.home).conference === c.conf || c.team(q.away).conference === c.conf || (l.week > 13 && !q.fcs === !c.fcs)));
    press.morningPage(this, ctx, v, {
      left: this.day(g ? this.when(g, 1) : this.date(l.week, 1)), right: bill?.hot ? bill.text : `Week ${l.week}`, story: text, us: { name: us.town, pts: l.us }, them: { name: them.town, pts: l.them }, ot: l.ot,
      photo: (r) => this.picture ? press.gamePhoto(ctx, r, this.picture) : press.portrait(ctx, r, this.passer(won ? (['point', 'flex', 'cheer'] as const)[l.week % 3] : 'sad', 2.95), sc.colors, l.week + 40, { x: l.week % 2 ? 0.38 : 0.62, big: won ? 1.5 : 1.6 }),
      under: this.picture ? press.photoText(this.picture, last) : sat ? `${nice(p.first)} ${last} did not play.` : `${nice(p.first)} ${last} after the ${Math.max(l.us, l.them)}-${Math.min(l.us, l.them)} ${won ? 'win' : 'loss'}.`,
      report: sat ? null : { label: say(l.label || 'The quarterback'), grade: l.grade, line: l.line, keys: [] }, battle: l.battle !== null && this.battleBefore !== null ? [this.battleBefore, l.battle] : null, gains: l.gains, potg: null,
      box: (w) => { const g = this.boxGame(l); return g ? boxBlocks(ctx, v, g, w, 'The box score') : []; },
      about: `About ${last}`, news: l.news.map(press.item), elsewhere: { name: 'Around the country', items: c.s.headlines.filter((q) => !l.news.includes(q) && q !== 'BYE WEEK').map(line) },
      scores: { name: l.week > 13 ? 'Other scores' : `${nice(c.conf)} scores`, list: conf.map((q) => { const win = winnerOf(q); return { win: nice(c.team(win).name), lose: nice(c.team(win === q.home ? q.away : q.home).name), a: Math.max(q.hs!, q.as!), b: Math.min(q.hs!, q.as!), ot: !!q.ot }; }) },
    }, () => this.toHub());
  }

  // ---------- the end ----------

  /** A page with one big story: the headline, his picture, what it came to; returns where the lists start. */
  private cover(ctx: Ctx, v: View, text: string, under: string): { top: number; photo: Block } {
    press.folio(ctx, v, 'C1');
    const land = v.landscape, top = headline(ctx, fitHead(text, v.w - 2 * SIDE, land ? 13 : 20, land ? 1 : 2), SIDE, 16) + 7;
    return { top, photo: { h: 92, draw: (x, y, rw) => { press.portrait(ctx, rect(x, y, rw, 80) as Rect, this.passer('idle', 2.9), this.career!.school.colors, 90 + this.career!.s.year, {}); caption(ctx, under, x, y + 83.2, rw); } } };
  }
  /** The season in review. */
  private renderSummary(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, q = s.seasons[s.seasons.length - 1], sc = c.school, B = bottomButton(v), last = s.elig >= 4 || s.year >= 4, w = colW(v), name = nice(c.player.last), mascot = nice(sc.mascot);
    const fin = say(q.finish), text = /NATIONAL CHAMPION/.test(q.finish) ? `${mascot} are national champions` : /^LOST IN THE /.test(q.finish) ? `${mascot} go ${q.record}, fall in ${fin.replace(/^Lost in /, '')}` : /^WON THE /.test(q.finish) ? `${mascot} go ${q.record} and win ${fin.replace(/^Won /, '')}` : `${mascot} finish ${q.record}`;
    const { top, photo } = this.cover(ctx, v, text, `${nice(c.player.first)} ${name}, ${classText(q.cls).toLowerCase()}, ${q.gp ? some(q.gp, 'game') : 'did not play'}.`);
    const champ = c.champion, blocks: Block[] = [photo,
      ...(q.gp ? [press.head(ctx, `${name}'s season`, [{ t: q.avg !== undefined ? `Grade ${letterGrade(q.avg)}` : '', w: 40 }]), { h: 27, draw: (x: number, y: number, rw: number) => { press.figures(ctx, x, y + 2, rw, [[yds(q.stats.yards), 'Yards'], [`${q.stats.tds}`, 'TD'], [`${q.stats.int}`, 'INT'], [q.stats.att ? passerRating(q.stats).toFixed(0) : '\u2013', 'Rating']], 10); } } as Block] : [press.para(ctx, `${name} did not play this season.`, w)]),
      ...(press.runLine(q.stats) ? [press.fact(ctx, 'Running', press.runLine(q.stats))] : []),
      press.fact(ctx, 'How it ended', fin), ...(q.rivals ?? []).map((x) => press.fact(ctx, `Against ${nice(c.team(x.opp).name)}`, x.won ? 'Won' : 'Lost')), ...(q.rank ? [press.fact(ctx, 'Final ranking', `No. ${q.rank}`)] : []),
      ...(q.redshirt ? [press.para(ctx, `This was ${name}'s redshirt year: he keeps the season of eligibility.`, w)] : []),
      ...(q.awards.length ? [space(4), press.head(ctx, 'Honors'), ...q.awards.map((a) => press.para(ctx, nice(a), w))] : []),
      ...(champ && champ !== s.schoolId ? [space(4), press.para(ctx, `${nice(c.team(champ).name)} ${c.size(true) ? 'won the national title' : 'finished No. 1 and is the national champion'}.`, w)] : []),
      space(5), press.head(ctx, 'Game by game'), ...s.games.filter((g) => c.mine(g) && played(g)).sort((a, b) => a.week - b.week).map((g) => { const home = g.home === s.schoolId, us = home ? g.hs! : g.as!, them = home ? g.as! : g.hs!, big = this.big(g); return press.row(ctx, v, { lead: '', name: `${home || g.neutral ? '' : 'at '}${nice(c.team(c.opponentOf(g)).name)}`, note: big ? cap(big.replace(/^the /, '')) : rivalryGame(g) ? 'rival' : '', bold: us > them, cells: [press.score(us, them, g.ot)] }); }),
    ];
    this.flow(ctx, v, rect(0, top, v.w, B.y - 4 - top), blocks);
    press.go(this, ctx, 'next', B, last ? 'The end of college' : 'Next season', () => { c.nextSeason(); this.picture = null; this.toHub(); });
  }

  private renderDone(ctx: Ctx, v: View): void {
    const c = this.career!, s = c.s, p = c.player, B = bottomButton(v), wins = s.seasons.reduce((t, q) => t + +q.record.split('-')[0], 0), last = nice(p.last);
    const { top, photo } = this.cover(ctx, v, `${last} says goodbye to ${nice(c.school.name)}`, `${nice(p.first)} ${last}: ${some(s.seasons.length, 'year')}, ${wins} wins.`);
    this.flow(ctx, v, rect(0, top, v.w, B.y - 4 - top), [photo, press.para(ctx, 'College is over. The draft is not built yet, so his story stops here for now.', colW(v)), space(3), ...this.careerBlocks(ctx, v)]);
    press.go(this, ctx, 'menu', B, 'Main menu', () => this.game.showTitle());
  }
}
