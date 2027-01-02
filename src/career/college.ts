// The college career (phase 1): your QB arrives at the school he signed with
// and plays up to five years (four seasons of eligibility; a freshman who plays
// four games or fewer keeps the year: a redshirt). Every FBS school is in the
// league with its real conference; FCS schools are guests on FBS schedules.
// Each season: 12 games (schedule.ts: the rivalries, conference games, big and
// small ones outside the conference), a weekly top 25,
// conference championship games, then the playoff and the bowls (postseason.ts;
// the playoff's size is yours to choose). Your week works like high
// school: win the job (the QB battle), play your snaps, the rest is quick-simmed.
import type { TeamStats } from '../drive';
import { newStats } from '../drive';
import { Match } from '../match';
import { type RatingKey, type Roster, makeRoster } from '../ratings';
import type { Difficulty } from '../settings';
import { clamp } from '../util';
import type { Appearance, CareerSave, Role } from './career';
import {
  type CareerPlayer, type Focus, asRosterPlayer, checkAbility, displayName, gameXp, gradeGame, offseason, practice, qbNormOvr, qbOvr,
} from './player';
import { BATTLE_WEEK, type GameScript, type WeekScript, gameScript, makeScript, sharpShare, styleOf } from './script';
import { type Units, overtimeWinner, simGame, simToEnd, simUntil } from './quicksim';
import { COLLEGES, type College, college } from './recruiting';
import { type TeamLines, defenseSplit, dressBox, receivingSplit, rushingSplit, sumLines } from './news';
import { type Box, type Passer, addPassers, passers, writeBox } from './box';
import { Rng } from './rng';
import { CCG_WEEK, POST_WEEK, bowlOf, makeBowls, nextRound, playoffField, roundsFor, titleWeek } from './postseason';
import { P4_CONFS, REGULAR_WEEKS, RIVALRIES, RIVALRY_WEEK, type Rivalry, makeCollegeSchedule, rivalryOf, rivalsOf } from './schedule';
export { P4_CONFS, REGULAR_WEEKS, RIVALRIES, makeBowls, makeCollegeSchedule, playoffField };

export const COLLEGE_KEY = 'footballgame.college.v1';
export const COLLEGE_VERSION = 1;
/** A player's college seed from his high school one, and back. */
export const linked = (seed: number): number => (seed ^ 0x2c011e9e) | 0;
/** College norms sit this far below the base game's (a QB norm of about 70 overall). */
export const COLLEGE_TIER = -6;
/** The most a rating can grow to in college. */
export const COLLEGE_CAP = 94;

/** The playoff's rounds (R2: only with more than 16 teams). */
export type CRound = 'R1' | 'R2' | 'QF' | 'SF' | 'F';
export const CFP_NAMES: Record<CRound, string> = { R1: 'CFP FIRST ROUND', R2: 'CFP SECOND ROUND', QF: 'CFP QUARTERFINAL', SF: 'CFP SEMIFINAL', F: 'NATIONAL CHAMPIONSHIP' };
/** Where the conferences that have one play their title game; the others play at the first-place team's. */
const CCG_SITES: Record<string, string> = { SEC: 'ATLANTA', 'BIG TEN': 'INDIANAPOLIS', ACC: 'CHARLOTTE', 'BIG 12': 'DALLAS', MAC: 'DETROIT' };

/** A school's strength this season (rating points vs the college norm). */
export interface CTeam { id: string; off: number; def: number }

export interface CGame {
  week: number;
  home: string;
  away: string;
  hs?: number;
  as?: number;
  ot?: boolean;
  conf?: boolean; // a conference game
  ccg?: string; // a conference championship game (the conference)
  round?: CRound; // the playoff
  fcs?: boolean; // the FCS playoff (otherwise the College Football Playoff)
  bowl?: string; // the bowl's name (bowls and the playoff's quarterfinals / semifinals)
  neutral?: boolean;
  site?: string; // a neutral city
  series?: 1 | 2; // a home and home outside the conference: the first game, or the return game
  box?: { home: TeamStats; away: TeamStats };
}

/** One of your games. */
export interface CLog {
  week: number; opp: string; home: boolean; us: number; them: number; ot: boolean;
  kind: Appearance; label: string; title: string; // title: e.g. "SEC CHAMPIONSHIP", "WEEK 3"
  line: TeamStats; grade: number | null; battle: number | null;
  gains: Partial<Record<RatingKey, number>>; news: string[];
  script?: GameScript['tally']; // what the plays you had down from practice did
  team?: TeamLines; // your teammates' lines
  box?: Box; // the rest of the box score
  mvp?: boolean; // the best player of a bowl or the national championship
}

/** One season of your college career. */
export interface CSeason {
  year: number; cls: string; school: string; role: 'STARTER' | 'BACKUP'; gp: number; gs: number; stats: TeamStats;
  record: string; finish: string; rank: number | null; ovr: number; avg?: number; awards: string[]; redshirt: boolean;
  rivals?: { opp: string; won: boolean }[]; // the rivalry games his school played
}

export interface CollegeSave {
  v: number;
  seed: number;
  schoolId: string;
  walkOn: boolean;
  hs: { school: string; state: string; stars: number }; // where he came from
  player: CareerPlayer; // ratings carry over (player.seasons are his high school seasons)
  teams: Record<string, CTeam>;
  year: number; // 0 = his first year on campus
  elig: number; // seasons of eligibility used (4 at most)
  redshirted: boolean;
  week: number; // the next week to play (1-18)
  games: CGame[];
  focus: Focus;
  role: Role;
  battle: number; // the QB battle meter (0-100) while a backup
  starter: { name: string; ovr: number } | null;
  script?: WeekScript; // the coach's plays for this week, and how practice went
  dry: number; // weeks in a row a backup didn't get in
  log: CLog[];
  poll: string[]; // the top 25 (school ids), after the latest week
  pollPrev?: string[];
  field?: string[]; // the playoff's seeds, once it's set (none: no playoff this year)
  fcsField?: string[]; // the FCS playoff's
  playoff?: number; // how many teams your division's playoff has (not set: 12, FCS 8); changed on the options page
  phase: 'season' | 'summary' | 'done';
  roster: Roster;
  defense: 'play' | 'sim';
  calls: 'coach' | 'you';
  quarter: number;
  difficulty: Difficulty;
  seasons: CSeason[];
  awards: string[];
  headlines: string[]; // the latest week's news from around the country (yours first)
}

/** A game day ready to play. */
export interface CPlan {
  kind: Appearance; label: string; detail: string; title: string;
  match: Match; rec: CGame; opp: College; pre: TeamStats; endAtHalf: boolean;
  units: { you: Units; cpu: Units }; oppRoster: Roster;
  script: GameScript; // the coach's plays for this week
}

const FBS = () => COLLEGES.filter((c) => c.division === 'FBS');
export const played = (g: CGame) => g.hs !== undefined && g.as !== undefined;
export const winnerOf = (g: CGame) => (g.hs! > g.as! ? g.home : g.away);

/** A school's strength for the season: pulled toward its prestige, with turnover. */
function rollStrength(t: CTeam, c: College, rng: Rng, fresh: boolean): void {
  const target = (c.prestige - 55) / 6 - (c.division === 'FCS' ? 5 : 0);
  const base = fresh ? target + rng.range(-2.5, 2.5) : ((t.off + t.def) / 2) * 0.35 + target * 0.65 + rng.range(-2.5, 2.5);
  t.off = Math.round((base + rng.range(-2, 2)) * 10) / 10;
  t.def = Math.round((base + rng.range(-2, 2)) * 10) / 10;
}

export interface CStanding { id: string; w: number; l: number; cw: number; cl: number; pf: number; pa: number }

/** Records from every game played (overall) and conference games. */
export function collegeStandings(games: CGame[]): Map<string, CStanding> {
  const out = new Map<string, CStanding>();
  const get = (id: string) => { let s = out.get(id); if (!s) out.set(id, s = { id, w: 0, l: 0, cw: 0, cl: 0, pf: 0, pa: 0 }); return s; };
  for (const g of games) {
    if (!played(g)) continue;
    const h = get(g.home), a = get(g.away), hw = g.hs! > g.as!;
    h.pf += g.hs!; h.pa += g.as!; a.pf += g.as!; a.pa += g.hs!;
    if (hw) { h.w++; a.l++; } else { a.w++; h.l++; }
    if (g.conf) { if (hw) { h.cw++; a.cl++; } else { a.cw++; h.cl++; } }
  }
  return out;
}

const pct = (w: number, l: number) => (w + l ? w / (w + l) : 0);

/** A conference's table: conference record, overall record, head to head, point differential. */
export function confOrder(conf: string, games: CGame[]): CStanding[] {
  const st = collegeStandings(games.filter((g) => !g.round && !g.bowl && !g.ccg));
  const ids = COLLEGES.filter((c) => c.conference === conf).map((c) => c.id);
  const rows = ids.map((id) => st.get(id) ?? { id, w: 0, l: 0, cw: 0, cl: 0, pf: 0, pa: 0 });
  const h2h = (a: string, b: string) => {
    let n = 0;
    for (const g of games) {
      if (!played(g) || !g.conf) continue;
      if ((g.home === a && g.away === b) || (g.home === b && g.away === a)) n += winnerOf(g) === a ? 1 : -1;
    }
    return n;
  };
  return rows.sort((a, b) => pct(b.cw, b.cl) - pct(a.cw, a.cl) || pct(b.w, b.l) - pct(a.w, a.l) || h2h(b.id, a.id)
    || (b.pf - b.pa) - (a.pf - a.pa) || a.id.localeCompare(b.id));
}

/**
 * The top 25 (and the full order, for the playoff): winning above all, then
 * margin, how good the team is, the schedule it played, and a Power 4 and
 * conference title bump. Preseason: strength and prestige.
 */
export function collegePoll(teams: Record<string, CTeam>, games: CGame[], division: 'FBS' | 'FCS' = 'FBS'): string[] {
  const list = COLLEGES.filter((c) => c.division === division);
  const st = collegeStandings(games);
  const strength = (id: string) => (teams[id] ? (teams[id].off + teams[id].def) / 2 : -6);
  const titles = new Map<string, number>();
  for (const g of games) if ((g.ccg || (g.fcs && g.round === 'F')) && played(g)) titles.set(winnerOf(g), 1);
  const sos = new Map<string, number>();
  for (const c of list) {
    const opps = games.filter((g) => played(g) && (g.home === c.id || g.away === c.id)).map((g) => (g.home === c.id ? g.away : g.home));
    if (!opps.length) { sos.set(c.id, 0); continue; }
    sos.set(c.id, opps.reduce((t, o) => { const s = st.get(o); return t + (s ? pct(s.w, s.l) * 8 : 0) + strength(o) * 0.4; }, 0) / opps.length);
  }
  const score = (c: College) => {
    const s = st.get(c.id), gp = s ? s.w + s.l : 0;
    if (!gp) return strength(c.id) + (c.tier === 'P4' ? 1.5 : 0) + c.prestige * 0.02;
    const margin = clamp((s!.pf - s!.pa) / gp, -24, 24);
    return pct(s!.w, s!.l) * 26 + margin * 0.18 + strength(c.id) * 0.45 + sos.get(c.id)! * 0.5 + (c.tier === 'P4' ? 1.5 : 0) + (titles.get(c.id) ?? 0) * 2.5;
  };
  return list.map((c) => ({ id: c.id, v: score(c) })).sort((a, b) => b.v - a.v).map((x) => x.id);
}

/** Conference championship games: the top two of each conference (not the independents). */
export function makeChampionships(games: CGame[]): CGame[] {
  const confs = [...new Set(FBS().map((c) => c.conference))].filter((x) => x !== 'INDEPENDENT'); // (FCS conferences have no title game)
  return confs.map((conf) => {
    const [a, b] = confOrder(conf, games);
    return { week: CCG_WEEK, home: a.id, away: b.id, conf: true, ccg: conf, ...(CCG_SITES[conf] ? { neutral: true, site: CCG_SITES[conf] } : {}) };
  });
}

/** The rivalry a regular-season game belongs to (null: just a game). */
export const rivalryGame = (g: CGame): Rivalry | null => (g.round || g.bowl || g.ccg ? null : rivalryOf(g.home, g.away));

/** A game's name for the screens. */
export function gameTitle(g: CGame): string {
  if (g.fcs) return g.round === 'F' ? 'FCS NATIONAL CHAMPIONSHIP' : CFP_NAMES[g.round!].replace('CFP', 'FCS PLAYOFF');
  if (g.round === 'F') return CFP_NAMES.F;
  if (g.round) return `${CFP_NAMES[g.round]}${g.bowl ? ` - ${g.bowl}` : ''}`;
  if (g.bowl) return g.bowl;
  if (g.ccg) return `${g.ccg} CHAMPIONSHIP`;
  const r = rivalryGame(g);
  if (r) return r.name ?? (g.week === RIVALRY_WEEK ? 'RIVALRY WEEK' : 'RIVALRY GAME');
  return `WEEK ${g.week}${g.conf ? '' : ' - NON-CONFERENCE'}`;
}

const CLASS = ['FR', 'SO', 'JR', 'SR'];
const STARTER_FIRST = 'ABCDEFGHJKLMNPRSTW';
const STARTER_LAST = ['ALLEN', 'BRADY', 'COOK', 'DIXON', 'ELLIOTT', 'FIELDS', 'GRANT', 'HOWARD', 'IRVING', 'JORDAN', 'KING', 'LEWIS', 'MASON', 'NOLAN', 'PAYNE', 'REESE', 'SANDERS', 'TURNER', 'WALLACE', 'YOUNG'];

/** "SO", "RS JR". */
export const classOf = (s: CollegeSave): string => `${s.redshirted ? 'RS ' : ''}${CLASS[Math.min(3, s.elig)]}`;

export class CollegeCareer {
  constructor(public s: CollegeSave) {
    // saves from before the playoff had sizes: the FCS field from its first games
    const q = s.games.filter((g) => g.fcs && g.round === 'QF');
    if (s.field && !s.fcsField && q.length === 4) s.fcsField = [q[0], q[2], q[3], q[1]].map((g) => g.home).concat([q[1], q[3], q[2], q[0]].map((g) => g.away));
    // games from before your teammates had lines: split from what the team did
    const old = s.log.filter((l) => !l.team && this.boxOf(l));
    for (const l of old) { const b = this.boxOf(l)!; l.team = { rec: receivingSplit(s.roster, b.us), run: rushingSplit(s.roster, b.us), def: defenseSplit(s.roster, dressBox(b.them, 0)) }; }
    if (old.length) saveCollege(s);
  }

  /** A graduated high school career signs in: his first year on campus. */
  static fromHighSchool(hs: CareerSave): CollegeCareer {
    const id = hs.recruit.signed!;
    const seed = linked(hs.seed);
    const rng = new Rng(seed);
    const teams: Record<string, CTeam> = {};
    for (const c of COLLEGES) { const t = { id: c.id, off: 0, def: 0 }; rollStrength(t, c, rng, true); teams[c.id] = t; }
    const player = JSON.parse(JSON.stringify(hs.player)) as CareerPlayer;
    const s: CollegeSave = {
      v: COLLEGE_VERSION, seed, schoolId: id, walkOn: !hs.recruit.offers.includes(id),
      hs: { school: hs.teams[hs.schoolId].name, state: hs.state, stars: hs.recruit.stars },
      player, teams, year: 0, elig: 0, redshirted: false, week: 1, games: [], focus: 'acc', role: 'backup', battle: 0,
      starter: null, dry: 0, log: [], poll: [], phase: 'season', roster: makeRoster(college(id)!.name, 0, COLLEGE_TIER),
      defense: hs.defense, calls: hs.calls, quarter: hs.quarter, difficulty: hs.difficulty ?? 'pro', seasons: [], awards: [], headlines: [],
    };
    const c = new CollegeCareer(s);
    c.startSeason(new Rng(seed + 1));
    saveCollege(s);
    return c;
  }

  // ---------- lookups ----------
  get player(): CareerPlayer { return this.s.player; }
  get school(): College { return college(this.s.schoolId)!; }
  get conf(): string { return this.school.conference; }
  get fcs(): boolean { return this.school.division === 'FCS'; }
  /** How many teams your division's playoff has: this year's once it's set (`now`), or the one you chose. */
  size(now = false): number { const f = this.fcs ? this.s.fcsField : this.s.field; return now && f ? f.length : this.s.playoff ?? (this.fcs ? 8 : 12); }
  /** The week of the last game of the season. */
  get lastWeek(): number { const s = this.s; return Math.max(titleWeek(s.field?.length ?? (this.fcs ? 12 : this.size())), POST_WEEK + Math.max(0, roundsFor(s.fcsField?.length ?? (this.fcs ? this.size() : 8)).length - 1)); }
  /** The national champion of your division, once there is one (without a playoff: the last poll's No. 1). */
  get champion(): string | null {
    const f = this.s.games.find((g) => g.round === 'F' && !!g.fcs === this.fcs);
    if (f) return played(f) ? winnerOf(f) : null;
    return this.s.phase !== 'season' && (this.fcs ? this.s.fcsField : this.s.field)?.length === 0 ? this.s.poll[0] : null;
  }
  /** The ranking for your division (FBS or FCS). */
  private poll(): string[] { return collegePoll(this.s.teams, this.s.games, this.fcs ? 'FCS' : 'FBS'); }
  team(id: string): College { return college(id)!; }
  get oppShift(): number { return { rookie: -3, pro: 0, allpro: 3 }[this.s.difficulty] ?? 0; }
  /** FR / RS FR / SO ... */
  get classLabel(): string { return classOf(this.s); }
  get nextGame(): CGame | null {
    if (this.s.phase !== 'season') return null;
    return this.s.games.find((g) => g.week === this.s.week && this.mine(g) && !played(g)) ?? null;
  }
  mine(g: CGame): boolean { return g.home === this.s.schoolId || g.away === this.s.schoolId; }
  opponentOf(g: CGame): string { return g.home === this.s.schoolId ? g.away : g.home; }
  record(id = this.s.schoolId): { w: number; l: number; cw: number; cl: number; text: string } {
    const st = collegeStandings(this.s.games).get(id) ?? { w: 0, l: 0, cw: 0, cl: 0 };
    return { w: st.w, l: st.l, cw: st.cw, cl: st.cl, text: `${st.w}-${st.l}` };
  }
  /** Your school's rivalry games against another one while you've been there (this season's included once it's played). */
  rivalSeries(opp: string): { w: number; l: number; last: 'W' | 'L' | undefined } {
    const past = this.s.seasons.flatMap((q) => q.rivals ?? []).filter((q) => q.opp === opp).map((q) => q.won);
    const now = this.s.phase === 'season' ? this.rivalGames().filter((q) => q.opp === opp).map((q) => q.won) : [];
    const res = [...past, ...now];
    return { w: res.filter((x) => x).length, l: res.filter((x) => !x).length, last: past.length ? (past[past.length - 1] ? 'W' : 'L') : undefined };
  }
  /** This season's rivalry games that are over. */
  rivalGames(): { opp: string; won: boolean }[] {
    return this.s.games.filter((g) => this.mine(g) && played(g) && rivalryGame(g)).map((g) => ({ opp: this.opponentOf(g), won: winnerOf(g) === this.s.schoolId }));
  }
  /** The school's biggest rival (null if it has none). */
  get rivalId(): string | null { const r = rivalsOf(this.s.schoolId)[0]; return r ? r.teams[r.teams[0] === this.s.schoolId ? 1 : 0] : null; }
  /** A school's place in the top 25 (null if unranked). */
  rank(id: string): number | null { const i = this.s.poll.indexOf(id); return i >= 0 && i < 25 ? i + 1 : null; }
  /** A team's name with its ranking: "NO.4 ALABAMA". */
  label(id: string): string { const r = this.rank(id); return `${r ? `NO.${r} ` : ''}${this.team(id).name}`; }
  units(id: string, qb?: number): Units {
    const t = this.s.teams[id], edge = qb === undefined ? 0 : (qb - qbNormOvr(COLLEGE_TIER)) * 0.5;
    return { off: t.off + edge, def: t.def };
  }
  get starterOvr(): number { return this.s.role === 'starter' || !this.s.starter ? qbOvr(this.player) : this.s.starter.ovr; }
  rosterWithYou(): Roster {
    const r = this.s.roster;
    return { ...r, players: r.players.map((p) => (p.slot === 'QB' ? asRosterPlayer(this.player) : p)) };
  }

  // ---------- the season ----------

  private startSeason(rng: Rng): void {
    const s = this.s, sc = this.school;
    s.games = makeCollegeSchedule(rng, s.year, s.games);
    s.week = 1; s.log = []; s.dry = 0; s.field = undefined; s.fcsField = undefined; s.pollPrev = undefined;
    s.poll = this.poll();
    s.phase = 'season';
    const me = s.teams[sc.id];
    s.roster = makeRoster(sc.name, (me.off + me.def) / 2, COLLEGE_TIER);
    const mine = displayName(this.player);
    for (const pl of s.roster.players) if (pl.name === mine) pl.name = `${pl.name[0]}.${rng.pick(STARTER_LAST)}`;
    if (s.role !== 'starter') {
      // the QB ahead of you: better at a better program; a returning starter if you were behind him last year
      const norm = qbNormOvr(COLLEGE_TIER), prog = (sc.prestige - 60) / 12;
      const returning = s.starter && rng.next() < 0.5;
      const ovr = returning ? s.starter!.ovr + rng.int(1, 3) : Math.round(norm + prog + rng.range(0, 4));
      const name = returning ? s.starter!.name : `${STARTER_FIRST[rng.int(0, STARTER_FIRST.length - 1)]}.${rng.pick(STARTER_LAST)}`;
      s.starter = { name, ovr };
      s.battle = s.year === 0 ? (s.walkOn ? 5 : 20) : Math.round(clamp(s.battle * 0.7 + 15, 15, 75));
      if (qbOvr(this.player) >= ovr + 4 && s.year > 0) { s.role = 'starter'; s.starter = null; } // you've passed him in the off-season
    }
    s.headlines = [`${sc.name} OPENS NO.${s.poll.indexOf(sc.id) + 1} IN THE PRESEASON POLL`, ...this.bigDates()];
    this.skipByes([]);
  }

  /** The season's games to look forward to outside the conference: a big school on neutral ground, a home and home. */
  private bigDates(): string[] {
    const s = this.s, out: string[] = [];
    for (const g of s.games) {
      if (!this.mine(g) || g.conf || rivalryGame(g)) continue;
      const o = this.team(this.opponentOf(g)), home = g.home === s.schoolId;
      if (g.site) out.push(`${this.school.name} AND ${o.name} MEET IN ${g.site} IN WEEK ${g.week}`);
      else if (g.series === 1) out.push(`${home ? `${o.name} COMES TO ${this.school.name}` : `${this.school.name} GOES TO ${o.name}`} IN WEEK ${g.week}, WITH THE RETURN GAME NEXT YEAR`);
      else if (g.series === 2) out.push(`${o.name} AGAIN: THIS YEAR'S GAME IS AT ${home ? this.school.name : o.name}`);
    }
    return out.slice(0, 2);
  }

  /** The QB who plays when you don't: the starter ahead of you, or the one behind you. */
  get otherQb(): string { return this.s.starter?.name ?? this.s.roster.players.find((p) => p.slot === 'QB')!.name; }
  /** Both teams' lines in one of your games: yours and theirs. */
  boxOf(l: CLog): { us: TeamStats; them: TeamStats } | null {
    const g = this.s.games.find((q) => q.week === l.week && this.mine(q) && played(q));
    return g?.box ? (l.home ? { us: g.box.home, them: g.box.away } : { us: g.box.away, them: g.box.home }) : null;
  }
  /** Everybody who has thrown a pass for your team this season. */
  passers(): Passer[] { return addPassers(this.s.log.map((l) => { const b = this.boxOf(l); return b ? passers(displayName(this.player), l.box?.qbs[0] ?? this.otherQb, b.us, l.line) : []; })); }
  /** Your teammates' season so far. */
  teamTotals(): TeamLines { return sumLines(this.s.log.map((l) => l.team)); }

  /** Their players, as good as the difficulty makes them. */
  opponentRoster(id: string): Roster { const t = this.s.teams[id]; return makeRoster(this.team(id).name, (t.off + t.def) / 2 + this.oppShift, COLLEGE_TIER); }

  /** The coach's script for the next game (made the first time somebody asks). */
  weekScript(): WeekScript | null {
    const g = this.nextGame, s = this.s;
    if (!g) return null;
    if (s.script?.key !== this.scriptKey(g)) s.script = makeScript(this.scriptKey(g), styleOf(`${s.seed}:${s.year}:${this.opponentOf(g)}`));
    return s.script;
  }
  /** You ran all of it. */
  get practiced(): boolean { const g = this.nextGame, w = this.s.script; return !!g && w?.key === this.scriptKey(g) && !w.reps.includes(0); }
  private scriptKey(g: CGame): string { return `${this.s.year}:${g.week}`; }

  /** Sets up this week's game: a starter plays it all; a backup watches until a moment he's needed. */
  prepareGame(): CPlan | null {
    const rec = this.nextGame;
    if (!rec) return null;
    const s = this.s, oppId = this.opponentOf(rec), opp = this.team(oppId);
    const youU = this.units(s.schoolId, qbOvr(this.player)), oppU = this.units(oppId);
    const m = new Match(Math.random() < 0.5 ? 'you' : 'cpu', s.quarter);
    m.names = { you: this.school.abbr, cpu: opp.abbr };
    const oppRoster = this.opponentRoster(oppId);
    const title = gameTitle(rec);
    const plan = (kind: Appearance, label: string, detail: string, endAtHalf = false): CPlan =>
      ({ kind, label, detail, title, match: m, rec, opp, pre: { ...m.stats.you }, endAtHalf, units: { you: youU, cpu: oppU }, oppRoster, script: gameScript(this.weekScript()!, kind === 'full') });
    if (s.role === 'starter') return plan('full', 'YOU START', `${this.school.mascot} VS ${opp.mascot}`);
    const withStarter = { you: this.units(s.schoolId, this.starterOvr), cpu: oppU };
    const meter = s.battle / 100;
    simUntil(m, withStarter, (x) => x.quarter >= 3 || (x.quarter === 2 && x.clock <= 120));
    if (!m.over && m.quarter === 2 && Math.random() < 0.05 + meter * 0.06) return plan('scenario', 'TWO-MINUTE DRILL', 'THE STARTER IS SHAKEN UP. FINISH THE HALF', true);
    simUntil(m, withStarter, (x) => x.quarter >= 3);
    const lead = () => m.score.you - m.score.cpu;
    if (!m.over && Math.random() < 0.04 + (lead() <= -14 ? 0.15 : 0) + meter * 0.12) {
      return plan('scenario', 'RELIEF', lead() < 0 ? 'THE STARTER IS STRUGGLING. THE 2ND HALF IS YOURS' : 'COACH WANTS A LOOK AT YOU. THE 2ND HALF IS YOURS');
    }
    simUntil(m, withStarter, (x) => x.quarter >= 4);
    if (!m.over && (Math.abs(lead()) >= 21 || (s.dry >= 3 && Math.random() < 0.5))) {
      return plan('scenario', 'MOP-UP DUTY', Math.abs(lead()) >= 21 ? 'THE GAME IS DECIDED. THE 4TH QUARTER IS YOURS' : 'COACH WANTS TO SEE YOU IN THE 4TH QUARTER');
    }
    simToEnd(m, withStarter);
    return plan('none', 'ON THE SIDELINE', 'YOU DID NOT GET IN THIS WEEK');
  }

  /** After your part: finish the game, record it, run the rest of the week and move on. */
  finishGame(plan: CPlan, stint?: TeamStats): CLog {
    const s = this.s, m = plan.match, rec = plan.rec;
    const after = stint ? { ...stint } : { ...m.stats.you };
    if (!m.over) simToEnd(m, { you: this.units(s.schoolId, this.starterOvr), cpu: plan.units.cpu });
    let us = m.score.you, them = m.score.cpu, ot = m.ot > 0;
    if (us === them) { ot = true; if (overtimeWinner(plan.units.you, plan.units.cpu) === 'a') us += 7; else them += 7; }
    const home = rec.home === s.schoolId, second = this.otherQb;
    rec.hs = home ? us : them; rec.as = home ? them : us; rec.ot = ot;
    const { their, team, box } = writeBox(m, s.roster, plan.oppRoster, plan.units.cpu.off - plan.units.you.def, [s.role === 'backup' ? second : displayName(this.player), second, plan.oppRoster.players.find((p) => p.slot === 'QB')!.name]);
    rec.box = home ? { home: { ...m.stats.you }, away: their } : { home: their, away: { ...m.stats.you } };
    const line = plan.kind === 'none' ? newStats() : diffStats(after, plan.pre);
    const won = us > them;
    const grade = plan.kind === 'none' ? null : gradeGame(line, plan.kind === 'full' ? won : null);
    const gains: Partial<Record<RatingKey, number>> = {};
    const add = (g: Partial<Record<RatingKey, number>>) => { for (const [k, n] of Object.entries(g) as [RatingKey, number][]) gains[k] = (gains[k] ?? 0) + n; };
    const ran = sharpShare(s.script, this.scriptKey(rec));
    add(practice(this.player, s.focus, COLLEGE_CAP, ran));
    if (grade !== null) add(gameXp(this.player, grade, line.att + line.sacks + (line.rush ?? 0), line.rush ?? 0, COLLEGE_CAP));
    const news: string[] = [];
    const earned = checkAbility(this.player);
    if (earned) news.push(earned);
    let battle: number | null = null;
    if (s.role === 'backup' && s.starter) {
      const w = grade === null ? 0 : clamp((line.att + line.sacks + (line.rush ?? 0)) / 10, 0.3, 1.2);
      const delta = (grade === null ? 0 : (grade - 50) * 0.7 * w) + 4 + (qbOvr(this.player) - s.starter.ovr) * 0.5 + ran * BATTLE_WEEK;
      s.battle = Math.round(clamp(s.battle + delta, 0, 100));
      battle = s.battle;
      if (s.battle >= 100) { s.role = 'starter'; news.push('YOU WON THE STARTING JOB!'); s.starter = null; }
      s.dry = plan.kind === 'none' ? s.dry + 1 : 0;
    }
    const log: CLog = { week: rec.week, opp: plan.opp.id, home, us, them, ot, kind: plan.kind, label: plan.label, title: plan.title, line, grade, battle, gains, news, team, box, script: plan.script.tally.n ? plan.script.tally : undefined };
    s.log.push(log);
    const mvp = won && grade !== null && grade >= 72 && plan.kind === 'full';
    if (rec.round === 'F' && won) news.push('NATIONAL CHAMPIONS!');
    else if (rec.ccg && won) news.push(`${rec.ccg} CHAMPIONS!`);
    else if (rec.bowl && !rec.round && won) news.push(`${rec.bowl} CHAMPIONS!`);
    if (mvp && (rec.round === 'F' || (rec.bowl && !rec.round))) { log.mvp = true; news.push(`YOU ARE THE MVP OF THE ${rec.bowl ?? CFP_NAMES.F}`); }
    this.simWeek(rec.week);
    this.advance(news);
    saveCollege(s);
    return log;
  }

  private simGameRec(g: CGame): void {
    const uh = this.units(g.home, g.home === this.s.schoolId ? this.starterOvr : undefined);
    const ua = this.units(g.away, g.away === this.s.schoolId ? this.starterOvr : undefined);
    const m = simGame(uh, ua, this.s.quarter);
    let hs = m.score.you, as = m.score.cpu;
    g.ot = m.ot > 0 || hs === as;
    if (hs === as) { if (overtimeWinner(uh, ua) === 'a') hs += 7; else as += 7; }
    g.hs = hs; g.as = as;
  }

  /** Every other game of the week. */
  private simWeek(week: number): void {
    for (const g of this.s.games) if (g.week === week && !played(g)) this.simGameRec(g);
  }

  /**
   * On to the next week: championship week after the regular season, the
   * playoff field and the bowls after that, the next playoff rounds. Weeks
   * without a game for you (a bye, or your season is over) are simulated.
   */
  private advance(news: string[]): void {
    const s = this.s;
    s.week++;
    this.addPostseason(news);
    this.skipByes(news);
    s.pollPrev = s.poll;
    s.poll = this.poll();
    s.headlines = [...news, ...this.aroundTheCountry()].slice(0, 6);
  }

  /** Builds the postseason games when their week comes. */
  private addPostseason(news: string[]): void {
    const s = this.s, me = s.schoolId;
    if (s.week === CCG_WEEK && !s.games.some((g) => g.ccg)) {
      const ccg = makeChampionships(s.games);
      s.games.push(...ccg);
      const mine = ccg.find((g) => this.mine(g));
      if (mine) news.push(`YOU'RE IN THE ${mine.ccg} CHAMPIONSHIP!`);
    }
    if (s.week === POST_WEEK && !s.field) {
      const order = collegePoll(s.teams, s.games, 'FBS'), size = this.fcs ? 12 : this.size();
      s.field = playoffField(order, s.games, size);
      s.fcsField = collegePoll(s.teams, s.games, 'FCS').slice(0, this.fcs ? this.size() : 8);
      s.games.push(...makeBowls(order, s.field, s.games, s.year, new Rng(s.seed + s.year * 31 + 7)));
      const mine = this.fcs ? s.fcsField : s.field, seed = mine.indexOf(me), rounds = roundsFor(mine.length).length, bye = seed >= 0 && seed < 2 ** rounds - mine.length;
      if (seed >= 0) news.push(mine.length === 2 ? 'PLAYING FOR THE NATIONAL CHAMPIONSHIP!' : `IN THE ${this.fcs ? 'FCS PLAYOFF' : 'COLLEGE FOOTBALL PLAYOFF'}: NO.${seed + 1} SEED${bye ? ' (A BYE)' : ''}!`);
      else if (!this.fcs) {
        const b = s.games.find((g) => g.bowl && !g.round && this.mine(g));
        news.push(b ? `BOWL BID: THE ${b.bowl} IN ${b.site}, AGAINST ${this.team(this.opponentOf(b)).name}` : 'NO BOWL THIS YEAR');
      }
    }
    if (s.week >= POST_WEEK && s.field) {
      s.games.push(...nextRound(s.games, s.field, titleWeek(s.field.length), s.year));
      if (s.fcsField?.length) s.games.push(...nextRound(s.games, s.fcsField, POST_WEEK + roundsFor(s.fcsField.length).length - 1, s.year, true));
    }
  }

  /** Simulates weeks with no game for you (byes, or once your season is over) and ends the season after the title game. */
  private skipByes(news: string[]): void {
    const s = this.s;
    let guard = 0;
    while (s.phase === 'season' && !this.nextGame && guard++ < 30) {
      if (s.week > this.lastWeek) { this.endSeason(news); return; }
      const hasGames = s.games.some((g) => g.week === s.week);
      if (s.week <= REGULAR_WEEKS && hasGames && !news.includes('BYE WEEK')) news.push('BYE WEEK');
      this.simWeek(s.week);
      s.week++;
      this.addPostseason(news);
    }
  }

  /** The week's notable results: ranked teams losing, the playoff, the title. */
  private aroundTheCountry(): string[] {
    const s = this.s, wk = s.week - 1, out: string[] = [];
    const prev = s.pollPrev ?? s.poll;
    const rk = (id: string) => { const i = prev.indexOf(id); return i >= 0 && i < 25 ? i + 1 : null; };
    for (const g of s.games) {
      if (g.week !== wk || !played(g) || this.mine(g)) continue;
      const w = winnerOf(g), l = w === g.home ? g.away : g.home, score = `${Math.max(g.hs!, g.as!)}-${Math.min(g.hs!, g.as!)}`;
      if (g.round === 'F') out.push(`${this.team(w).name} WINS THE ${g.fcs ? 'FCS' : 'NATIONAL'} TITLE, ${score}`);
      else if (g.bowl && !g.round && bowlOf(g.bowl)?.big) out.push(`${this.team(w).name} WINS THE ${g.bowl}, ${score}`);
      else if (g.ccg) out.push(`${this.team(w).name} WINS THE ${g.ccg}, ${score}`);
      else if (rk(l) && (!rk(w) || rk(w)! > rk(l)! + 5)) out.push(`UPSET: ${this.team(w).name} STUNS NO.${rk(l)} ${this.team(l).name}, ${score}`);
    }
    // the rivalries with a ranked team in them, the best ones first
    const best = (g: CGame) => Math.min(rk(g.home) ?? 99, rk(g.away) ?? 99);
    const rivals = s.games.filter((g) => g.week === wk && played(g) && !this.mine(g) && rivalryGame(g) && best(g) <= 25).sort((a, b) => best(a) - best(b)).map((g) => {
      const r = rivalryGame(g)!, w = winnerOf(g), l = w === g.home ? g.away : g.home;
      return { l, t: `${this.team(w).name} ${r.prize ? `TAKES ${r.prize} FROM ${this.team(l).name}` : r.name && r.name !== 'THE GAME' ? `BEATS ${this.team(l).name} IN ${r.name}` : `BEATS RIVAL ${this.team(l).name}`}, ${Math.max(g.hs!, g.as!)}-${Math.min(g.hs!, g.as!)}` };
    }).filter((x) => !out.some((t) => t.includes(`STUNS NO.${rk(x.l)} `))).map((x) => x.t);
    return [...out.slice(0, wk === RIVALRY_WEEK ? 2 : 3), ...rivals].slice(0, 4);
  }

  /** How your season ended, in words. */
  finish(): string {
    const s = this.s, mine = s.games.filter((g) => this.mine(g) && played(g));
    const f = mine.find((g) => g.round === 'F');
    if (f) return winnerOf(f) === s.schoolId ? `${f.fcs ? 'FCS ' : ''}NATIONAL CHAMPIONS` : `${f.fcs ? 'FCS ' : ''}NATIONAL RUNNER-UP`;
    if (this.champion === s.schoolId) return `${this.fcs ? 'FCS ' : ''}NATIONAL CHAMPIONS`; // (by the last poll)
    const po = mine.filter((g) => g.round);
    if (po.length) return `LOST IN THE ${gameTitle(po[po.length - 1]).replace(/ - .*/, '')}`;
    const bowl = mine.find((g) => g.bowl);
    if (bowl) return winnerOf(bowl) === s.schoolId ? `WON THE ${bowl.bowl}` : `LOST THE ${bowl.bowl}`;
    const ccg = mine.find((g) => g.ccg);
    if (ccg) return winnerOf(ccg) === s.schoolId ? `${ccg.ccg} CHAMPIONS` : `LOST THE ${ccg.ccg} TITLE GAME`;
    if (this.fcs) return 'MISSED THE FCS PLAYOFF';
    return this.record().w >= 6 ? 'NO BOWL' : 'MISSED A BOWL';
  }

  private endSeason(news: string[]): void {
    const s = this.s, p = this.player;
    const line = newStats();
    let gp = 0, gs = 0, sum = 0, n = 0;
    for (const l of s.log) {
      if (l.kind !== 'none') gp++;
      if (l.kind === 'full') gs++;
      for (const k of Object.keys(line) as (keyof TeamStats)[]) line[k] += l.line[k] ?? 0;
      if (l.grade !== null) { sum += l.grade; n++; }
    }
    const avg = n ? sum / n : 50;
    const finalOrder = this.poll();
    const rank = finalOrder.indexOf(s.schoolId) + 1;
    s.poll = finalOrder;
    s.phase = 'summary';
    const awards: string[] = [];
    const mine = s.games.filter((g) => this.mine(g) && played(g));
    const fin = this.finish();
    if (fin.endsWith('NATIONAL CHAMPIONS')) awards.push(fin.replace('CHAMPIONS', 'CHAMPION'));
    if (mine.some((g) => g.ccg && winnerOf(g) === s.schoolId) || (this.fcs && confOrder(this.conf, s.games)[0]?.id === s.schoolId)) awards.push(`${this.conf} CHAMPION`);
    if (mine.some((g) => g.round)) awards.push(this.fcs ? 'FCS PLAYOFF' : 'COLLEGE FOOTBALL PLAYOFF');
    const bowl = mine.find((g) => g.bowl && !g.round && winnerOf(g) === s.schoolId);
    if (bowl) awards.push(`${bowl.bowl} CHAMPION`);
    for (const l of s.log) if (l.mvp) awards.push(`${l.title.replace(/ - .*/, '')} MVP`);
    if (this.fcs) { if (gs >= 9 && avg >= 80 && rank <= 10) awards.push('WALTER PAYTON AWARD'); } // the FCS player of the year
    else if (gs >= 11 && avg >= 86 && rank <= 6) awards.push('HEISMAN TROPHY');
    else if (gs >= 10 && avg >= 80 && rank <= 12) awards.push('HEISMAN FINALIST');
    if (gs >= 10 && avg >= 82) awards.push('ALL-AMERICAN');
    if (gs >= 6 && avg >= 76) awards.push(`1ST TEAM ALL-${this.conf}`);
    else if (gs >= 6 && avg >= 68) awards.push(`2ND TEAM ALL-${this.conf}`);
    // a freshman who played four games or fewer keeps the year
    const redshirt = !s.redshirted && gp <= 4;
    const cls = this.classLabel;
    s.seasons.push({
      year: s.year, cls, school: this.school.name, role: gs >= 5 ? 'STARTER' : 'BACKUP', gp, gs, stats: line, record: this.record().text,
      finish: fin, rank: rank <= 25 ? rank : null, ovr: qbOvr(p), avg: n ? Math.round(avg) : undefined, awards, redshirt, rivals: this.rivalGames(),
    });
    s.awards.push(...awards.map((a) => `${a} (${cls})`));
    if (redshirt) { s.redshirted = true; news.push('REDSHIRT YEAR: YOU KEEP YOUR ELIGIBILITY'); } else s.elig++;
    news.push(`SEASON OVER: ${fin}`);
  }

  /** From the season summary: the off-season, then the next season (or the end of college). */
  nextSeason(): void {
    const s = this.s;
    if (s.phase !== 'summary') return;
    if (s.elig >= 4 || s.year >= 4) { s.phase = 'done'; saveCollege(s); return; }
    const rng = new Rng(s.seed + 100 * (s.year + 2));
    offseason(this.player, COLLEGE_CAP);
    const earned = checkAbility(this.player);
    const st = collegeStandings(s.games);
    for (const c of COLLEGES) {
      const t = s.teams[c.id], r = st.get(c.id);
      // winning programs lift their level a little (prestige stays the data's)
      const lift = r ? (pct(r.w, r.l) - 0.5) * 2 : 0;
      rollStrength(t, c, rng, false);
      t.off = Math.round((t.off + lift) * 10) / 10; t.def = Math.round((t.def + lift) * 10) / 10;
    }
    s.year++;
    this.startSeason(rng);
    if (earned) s.headlines.unshift(earned);
    saveCollege(s);
  }
}

function diffStats(a: TeamStats, b: TeamStats): TeamStats {
  const out = newStats();
  for (const k of Object.keys(out) as (keyof TeamStats)[]) out[k] = Math.max(0, (a[k] ?? 0) - (b[k] ?? 0));
  return out;
}

// ---------- the save ----------

export function loadCollege(): CollegeSave | null {
  try {
    const raw = localStorage.getItem(COLLEGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as CollegeSave;
    return s && s.v === COLLEGE_VERSION && s.player && s.teams && Array.isArray(s.games) ? s : null;
  } catch { return null; }
}
export function saveCollege(s: CollegeSave): void {
  try { localStorage.setItem(COLLEGE_KEY, JSON.stringify(s)); } catch { /* private mode / full */ }
}
