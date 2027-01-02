// Your player: a quarterback with a career. Ratings use the same 0-99 scale as
// every roster (ratings.ts); high school is a lower tier (HS_TIER), so a
// sophomore starts in the 50s and an average high school starter sits ~62.
import type { TeamStats } from '../drive';
import { type Player, type RatingKey, type Ratings, RATING_KEYS, normFor, overall } from '../ratings';
import { clamp, rand } from '../util';

export const HS_TIER = -16; // high school norms sit this far below the base game's
export const HS_CAP = 86; // the most a rating can grow to in high school
export const CLASS_NAMES = ['SOPHOMORE', 'JUNIOR', 'SENIOR'];
export const CLASS_SHORT = ['SO', 'JR', 'SR'];

export type Archetype = 'pocket' | 'gunslinger' | 'manager' | 'dual';
export const ARCHETYPES: { id: Archetype; name: string; note: string; base: Partial<Ratings> }[] = [
  { id: 'pocket', name: 'POCKET PASSER', note: 'ACCURATE, READS THE FIELD', base: { acc: 60, dec: 58, arm: 54, spd: 50 } },
  { id: 'gunslinger', name: 'GUNSLINGER', note: 'BIG ARM, TAKES CHANCES', base: { arm: 62, acc: 55, dec: 52, spd: 53 } },
  { id: 'manager', name: 'GAME MANAGER', note: 'SMART, PROTECTS THE BALL', base: { dec: 62, acc: 57, arm: 52, spd: 50 } },
  { id: 'dual', name: 'DUAL THREAT', note: 'FAST, BEATS YOU WITH HIS LEGS', base: { spd: 64, elu: 58, arm: 58, acc: 55, dec: 54 } },
];

/**
 * Special abilities: one per archetype, earned when its rating reaches a mark
 * (nobody starts with one). Placeholders for now: unlocking shows on the hub,
 * STATS and in the news, but they don't change play yet.
 */
export interface Ability { id: string; name: string; note: string; archetype: Archetype; key: RatingKey; at: number }
export const ABILITIES: Ability[] = [
  { id: 'presnap', name: 'PRE-SNAP READ', note: 'SEE THE COVERAGE AND THE BLITZ BEFORE THE SNAP', archetype: 'pocket', key: 'acc', at: 76 },
  { id: 'fastball', name: 'FASTBALL', note: 'EXTRA ZIP: FIT IT INTO TIGHT WINDOWS', archetype: 'gunslinger', key: 'arm', at: 75 },
  { id: 'sackalert', name: 'SACK ALERT', note: 'A WARNING BEFORE A FREE RUSHER GETS THERE', archetype: 'manager', key: 'dec', at: 75 },
  { id: 'escape', name: 'ESCAPE ARTIST', note: 'SHAKE OFF THE FIRST SACK ATTEMPT', archetype: 'dual', key: 'spd', at: 73 },
];
export const RATING_NAMES: Partial<Record<RatingKey, string>> = { acc: 'ACC', arm: 'ARM', dec: 'DEC', spd: 'SPD', elu: 'ELU' };
/** Your archetype's ability. */
export const abilityOf = (p: { archetype: Archetype }) => ABILITIES.find((a) => a.archetype === p.archetype)!;
/** Has he earned it? */
export const hasAbility = (p: CareerPlayer) => { const a = abilityOf(p); return p.r[a.key] >= a.at; };
/** Checks for a newly earned ability (once): its news line, or null. */
export function checkAbility(p: CareerPlayer): string | null {
  const a = abilityOf(p);
  if (!hasAbility(p) || (p.unlocked ?? []).includes(a.id)) return null;
  p.unlocked = [...(p.unlocked ?? []), a.id];
  return `ABILITY UNLOCKED: ${a.name}!`;
}

export type Focus = 'acc' | 'arm' | 'dec' | 'spd';
export const FOCUSES: { id: Focus; name: string }[] = [
  { id: 'acc', name: 'ACCURACY' }, { id: 'arm', name: 'ARM' }, { id: 'dec', name: 'READS' }, { id: 'spd', name: 'MOBILITY' },
];

/** One season of your career. */
export interface SeasonLine {
  year: number; // 0 = sophomore
  school: string;
  role: 'BACKUP' | 'STARTER';
  gp: number; // games you played in
  gs: number; // games you started
  stats: TeamStats; // your passing line
  record: string; // the team's record, e.g. "9-1"
  finish: string; // e.g. "STATE CHAMPIONS", "LOST IN SEMIFINAL", "MISSED PLAYOFFS"
  ovr: number; // your overall at season's end
  stars: number;
  prod?: number; // recruiting production at the season's end (see production()); older saves estimate it
  signees?: { name: string; pos: string; school: string }[]; // teammates (seniors) who signed with colleges
  avg?: number; // average game grade
  balls?: { grade: number; label: string }[]; // game balls: games graded A or better
  rival?: 'W' | 'L'; // the rivalry game
  banquet?: import('./news').Banquet; // the end-of-season awards
  team?: import('./news').TeamLines; // your teammates' season: receiving and defense
}

export interface CareerPlayer {
  first: string;
  last: string;
  archetype: Archetype;
  r: Ratings;
  xp: Partial<Record<RatingKey, number>>; // progress toward the next point in each rating
  growth: number; // hidden: how fast this player develops (0.85-1.15)
  seasons: SeasonLine[];
  awards: string[];
  unlocked?: string[]; // abilities earned (ids)
}

export function createPlayer(first: string, last: string, archetype: Archetype): CareerPlayer {
  const a = ARCHETYPES.find((x) => x.id === archetype)!;
  const r = {} as Ratings;
  for (const k of RATING_KEYS) r[k] = Math.round((a.base[k] ?? 45) + rand(-2, 2));
  return { first, last, archetype, r, xp: {}, growth: rand(0.85, 1.15), seasons: [], awards: [] };
}

export const displayName = (p: CareerPlayer) => `${p.first[0]}.${p.last}`;
export const qbOvr = (p: CareerPlayer) => overall('QB', p.r);
/** Your jersey number (from your name, so it never changes). */
export const jerseyNo = (p: CareerPlayer) => [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19][[...(p.first + p.last)].reduce((t, ch) => (t * 31 + ch.charCodeAt(0)) % 100003, 7) % 18];

/** Your player as a roster player (the QB slot). */
export const asRosterPlayer = (p: CareerPlayer): Player => ({ slot: 'QB', pos: 'QB', name: displayName(p), r: { ...p.r }, ovr: qbOvr(p) });

/** The overall of an average QB at a tier. */
export const qbNormOvr = (tier: number) => {
  const r = {} as Ratings;
  for (const k of RATING_KEYS) r[k] = normFor('QB', k, tier);
  return overall('QB', r);
};

/** Adds progress to a rating; whole points roll over into the rating. Growth slows near the cap. */
export function addXp(p: CareerPlayer, k: RatingKey, amount: number, cap = HS_CAP): number {
  const slow = clamp((cap - p.r[k]) / 20, 0.15, 1);
  let x = (p.xp[k] ?? 0) + amount * p.growth * slow;
  let gained = 0;
  while (x >= 1 && p.r[k] < cap) { p.r[k]++; x -= 1; gained++; }
  p.xp[k] = p.r[k] >= cap ? 0 : x;
  return gained;
}

/**
 * A week of practice: most of it goes into the focus. ran: how much of the coach's script you ran and got right (0-1),
 * which is worth a little more. Returns the points gained per rating.
 */
export function practice(p: CareerPlayer, focus: Focus, cap = HS_CAP, ran = 0): Partial<Record<RatingKey, number>> {
  const out: Partial<Record<RatingKey, number>> = {};
  for (const k of ['acc', 'arm', 'dec', 'spd', 'elu'] as RatingKey[]) {
    const on = k === focus || (focus === 'spd' && k === 'elu'); // MOBILITY works on speed and elusiveness
    const n = addXp(p, k, on ? (rand(0.35, 0.6) + 0.12 * ran) * (focus === 'spd' ? 0.75 : 1) : k === 'spd' || k === 'elu' ? rand(0, 0.04) : rand(0.05, 0.12), cap);
    if (n) out[k] = n;
  }
  return out;
}

/** Playing time teaches too: a good game more than a bad one. */
export function gameXp(p: CareerPlayer, grade: number, snaps: number, runs = 0, cap = HS_CAP): Partial<Record<RatingKey, number>> {
  const out: Partial<Record<RatingKey, number>> = {};
  const w = clamp(snaps / 25, 0.2, 1) * (0.25 + grade / 200);
  for (const k of ['acc', 'dec'] as RatingKey[]) { const n = addXp(p, k, w * rand(0.4, 0.7), cap); if (n) out[k] = n; }
  if (runs >= 3) { const n = addXp(p, 'elu', clamp(runs / 8, 0, 1) * rand(0.2, 0.4), cap); if (n) out.elu = n; } // running teaches running
  return out;
}

/** Off-season: a year older, stronger, better. */
export function offseason(p: CareerPlayer, cap = HS_CAP): void {
  for (const k of ['acc', 'arm', 'dec'] as RatingKey[]) addXp(p, k, rand(1, 3), cap);
  addXp(p, 'spd', rand(0, 1.5) + (p.archetype === 'dual' ? 1 : 0), cap);
  if (p.archetype === 'dual') addXp(p, 'elu', rand(0.5, 1.5), cap);
}

/** Recruiting score per win as the starter (see production). */
export const WIN_VALUE = 1.2;

/** Grade points a sack costs (see gradeGame). */
export const SACK_COST = 1;

/**
 * A game grade as a letter. An average game in this game grades ~60, a B-; a
 * strong one (75) an A-; 90+ an A+; below ~40 a D or worse.
 */
export function letterGrade(g: number): string {
  const steps: [number, string][] = [[90, 'A+'], [80, 'A'], [74, 'A-'], [69, 'B+'], [64, 'B'], [59, 'B-'], [55, 'C+'], [50, 'C'], [45, 'C-'], [40, 'D+'], [35, 'D'], [30, 'D-']];
  for (const [min, l] of steps) if (g >= min) return l;
  return 'F';
}

/** NFL-style passer rating (0-158.3). */
export function passerRating(s: TeamStats): number {
  if (!s.att) return 0;
  const c = (x: number) => clamp(x, 0, 2.375);
  const a = c((s.cmp / s.att - 0.3) * 5), b = c((s.yards / s.att - 3) * 0.25), t = c((s.tds / s.att) * 20), i = c(2.375 - (s.int / s.att) * 25);
  return ((a + b + t + i) / 6) * 100;
}

/**
 * A game grade (0-100) from your line. An average line in this game (70%, 8 a
 * throw, a TD every dozen attempts, few picks) grades about 60. Few attempts
 * pull the grade toward 50; sacks and a loss cost a little, a win helps.
 * A sack costs 1 point (its lost yards already lower yards per throw in the
 * passer rating; at 3 a sack outweighed 4 points of completion percentage).
 * Running counts as much as throwing: a touchdown on his legs is worth one
 * through the air, yards past 3 a carry add up, and the more of his plays were
 * runs, the less a poor passing day counts (a good one never counts for less).
 */
export function gradeGame(s: TeamStats, won: boolean | null): number {
  if (!s.att && !s.sacks && !(s.rush ?? 0)) return 50;
  let g = clamp((passerRating(s) - 40) * 0.85, 0, 100);
  const rush = s.rush ?? 0, ryds = s.ryds ?? 0, rtd = s.rtd ?? 0, throws = s.att + s.sacks;
  if (rush && g < 50) g = 50 - ((50 - g) * throws) / (throws + rush);
  g -= s.sacks * SACK_COST;
  if (rush) g += clamp((ryds - rush * 3) * 0.2 + rtd * 9, -8, 40);
  if (won !== null) g += won ? 5 : -3;
  const weight = clamp((s.att + s.sacks + (s.rush ?? 0)) / 12, 0, 1);
  return Math.round(clamp(50 + (g - 50) * weight, 0, 100));
}

/** What a solid QB of your class looks like (overall), rising through the year (year 0 = sophomore, week 1-14). */
export const classNorm = (year: number, week = 1) => qbNormOvr(HS_TIER) - 4 + (year + clamp((week - 1) / 14, 0, 1)) * 4;

/**
 * Production for recruiting: how you played (grades count fully once you've
 * started 5 games), wins as the starter, playoff wins and a state title.
 */
export function production(avgGrade: number, starts: number, winsAsStarter: number, playoffWins: number, champion: boolean): number {
  // wins count as a winning rate on a 10-game pace: 7-0 reads like 10-0, not like 7 of 10
  const seen = clamp(starts / 5, 0.3, 1);
  const pace = starts ? (winsAsStarter / starts) * 10 : 0;
  return (avgGrade - 55) * 0.5 * seen + pace * WIN_VALUE * seen + playoffWins * 1.5 + (champion ? 4 : 0);
}

/** A finished season's production (for saves from before recruiting tracked it week by week). */
export function seasonProduction(sl: SeasonLine): number {
  if (sl.prod !== undefined) return sl.prod;
  // An estimate from the season summary (saves from before seasons stored it): the playoffs are
  // read from the finish, and a mid-season starter is assumed to have started the playoff games.
  const [w, l] = sl.record.split('-').map(Number);
  const games = Math.max(1, w + l);
  const poWins = sl.finish === 'STATE CHAMPIONS' ? 3 : sl.finish === 'STATE RUNNER-UP' ? 2 : sl.finish === 'LOST IN THE SEMIFINAL' ? 1 : 0;
  const poGames = sl.finish === 'MISSED THE PLAYOFFS' ? 0 : sl.finish === 'LOST IN THE QUARTERFINAL' ? 1 : sl.finish === 'LOST IN THE SEMIFINAL' ? 2 : 3;
  const poStarts = Math.min(poGames, sl.gs);
  const regWins = Math.round(w * clamp((sl.gs - poStarts) / games, 0, 1));
  const poWinsStarted = Math.min(poWins, poStarts);
  // a season's average game grade: the season's passer rating, sacks spread over the games, the win bonus
  const perGameSacks = sl.stats.sacks / Math.max(1, sl.gp);
  const winBonus = (5 * (w + poWins) - 3 * (l + poGames - poWins)) / Math.max(1, games + poGames);
  const grade = sl.stats.att ? clamp((passerRating(sl.stats) - 40) * 0.85, 0, 100) - perGameSacks * SACK_COST + winBonus : 55;
  return production(grade, sl.gs, regWins + poWinsStarted, poWinsStarted, sl.finish === 'STATE CHAMPIONS' && sl.gs >= 5);
}
