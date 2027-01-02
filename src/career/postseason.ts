// The end of a college season: who's in the playoff and who plays whom, at any
// size from no playoff at all to 32 teams (the player picks it, for fun), and
// the bowl games (data/bowls.json): each picks the best teams left from the
// conferences it's tied to, not two from one conference and no rematches.
import data from '../data/bowls.json';
import { type CGame, type CRound, collegeStandings, confOrder, played, winnerOf } from './college';
import { STATES } from './hsnames';
import { COLLEGES, college } from './recruiting';
import { Rng } from './rng';
import { pairKey } from './schedule';

export const CCG_WEEK = 14;
export const POST_WEEK = 15; // the bowls; a big playoff starts here too

// ---------- the playoff ----------
/** The sizes to choose from: 0 = no playoff (the final ranking decides), 2 = just a title game. */
export const PLAYOFF_SIZES = [0, 2, 4, 8, 12, 16, 24, 32];
export const sizeName = (n: number): string => (n ? (n === 2 ? 'Title game only' : `${n} teams`) : 'No playoff');
export const sizeNote = (n: number): string => ({
  0: 'Bowls, and the last poll decides', 2: 'The top two play for it', 4: 'The best four, no free places', 8: 'Five champions and three more',
  12: 'The real one: the top four wait', 16: 'Everybody plays a first round', 24: 'Every champion is in, top eight wait', 32: 'Every champion is in, five rounds',
}[n] ?? '');
const LINES: CRound[] = ['R1', 'R2', 'QF', 'SF', 'F'];
/** The rounds of a playoff with `size` teams (R2 only exists in the big ones). */
export function roundsFor(size: number): CRound[] {
  const n = size < 2 ? 0 : Math.ceil(Math.log2(size));
  return n >= 5 ? LINES : n === 4 ? ['R1', 'QF', 'SF', 'F'] : LINES.slice(5 - n);
}
/** The week of the national championship. */
export const titleWeek = (size: number): number => (roundsFor(size).length > 4 ? 19 : 18);
/** How many conference champions get in whatever their ranking. */
const champsIn = (size: number) => (size >= 24 ? 10 : size >= 8 ? 5 : 0);
const CONFS = [...new Set(COLLEGES.filter((c) => c.division === 'FBS' && c.conference !== 'INDEPENDENT').map((c) => c.conference))];

/** Who's in, seeded by the ranking: the best conference champions and then the best of the rest. Before the title games: whoever leads his conference. */
export function playoffField(order: string[], games: CGame[], size = 12): string[] {
  const rank = new Map(order.map((id, i) => [id, i])), at = (id: string) => rank.get(id) ?? 999;
  let auto: string[] = [];
  if (champsIn(size)) {
    auto = CONFS.map((conf) => {
      const ccg = games.find((g) => g.ccg === conf && played(g));
      if (ccg) return winnerOf(ccg);
      const first = confOrder(conf, games)[0];
      return first.cw + first.cl ? first.id : order.find((id) => college(id)!.conference === conf)!;
    }).sort((a, b) => at(a) - at(b)).slice(0, champsIn(size));
  }
  const rest = order.filter((id) => !auto.includes(id)).slice(0, Math.max(0, size - auto.length));
  return [...auto, ...rest].sort((a, b) => at(a) - at(b));
}

/** The bracket from top to bottom, as seeds (0 = the best): 1 v 8, 4 v 5, 2 v 7, 3 v 6. */
function bracket(slots: number): number[] {
  let line = [0];
  while (line.length < slots) { const n = line.length * 2; line = line.flatMap((s) => [s, n - 1 - s]); }
  return line;
}
/** Where the semifinals are this year (the big six bowls take turns), and the quarterfinals. */
const BIG = [['FIESTA BOWL', 'PEACH BOWL'], ['ORANGE BOWL', 'COTTON BOWL'], ['ROSE BOWL', 'SUGAR BOWL']];
const semis = (year: number) => BIG[year % 3];
const quarters = (year: number) => [...BIG[(year + 2) % 3], ...BIG[(year + 1) % 3]];
const TITLE_SITES = ['LAS VEGAS', 'NEW ORLEANS', 'ATLANTA', 'HOUSTON', 'MIAMI', 'TAMPA'];
/** The bowls that host a playoff game in a year. */
export const hosting = (size: number, year: number): string[] => [...(size >= 8 ? quarters(year) : []), ...(size >= 4 ? semis(year) : [])];

/** The next round of a playoff (none while one is still being played, or after the title game). `last` = the title game's week. */
export function nextRound(games: CGame[], field: string[], last: number, year: number, fcs = false): CGame[] {
  const rounds = roundsFor(field.length), mine = games.filter((g) => g.round && !!g.fcs === fcs);
  let line: (string | null)[] = bracket(2 ** rounds.length).map((s) => field[s] ?? null); // null: nobody, so the other one has a bye
  const seed = (id: string) => field.indexOf(id);
  for (const [i, round] of rounds.entries()) {
    const pairs = Array.from({ length: line.length / 2 }, (_, k) => [line[k * 2], line[k * 2 + 1]] as const), these = mine.filter((g) => g.round === round);
    if (!these.length) {
      const before = Math.max(0, ...mine.map((g) => g.week));
      const week = before ? before + 1 : last - (rounds.length - 1 - i);
      return pairs.flatMap(([a, b], k): CGame[] => {
        if (!a || !b) return [];
        const [home, away] = seed(a) < seed(b) ? [a, b] : [b, a], g: CGame = { week, home, away, round };
        if (fcs) { g.fcs = true; if (round === 'F') { g.neutral = true; g.site = 'NASHVILLE'; } return [g]; }
        if (round === 'F') { g.neutral = true; g.site = TITLE_SITES[year % TITLE_SITES.length]; }
        else if (round === 'QF' || round === 'SF') { g.neutral = true; g.bowl = (round === 'QF' ? quarters(year) : semis(year))[k]; g.site = bowlOf(g.bowl)?.city; }
        return [g]; // (the early rounds are at the better team's place)
      });
    }
    if (!these.every(played)) return [];
    line = pairs.map(([a, b]) => (!a ? b : !b ? a : winnerOf(these.find((g) => g.home === a || g.away === a)!)));
  }
  return [];
}

// ---------- the bowls ----------
export interface Bowl { name: string; short: string; city: string; date: string; takes: [string[], string[]]; big?: boolean }
export const BOWLS = data.bowls as unknown as Bowl[];
const BOWL_OF = new Map(BOWLS.map((b) => [b.name, b]));
export const bowlOf = (name?: string): Bowl | null => (name ? BOWL_OF.get(name) ?? null : null);
const REGION_OF = new Map(STATES.map((st) => [st.id, st.region]));
const CITY_STATE: Record<string, string> = {
  PASADENA: 'CA', 'NEW ORLEANS': 'LA', MIAMI: 'FL', DALLAS: 'TX', PHOENIX: 'AZ', ATLANTA: 'GA', ORLANDO: 'FL', 'SAN ANTONIO': 'TX', TAMPA: 'FL', JACKSONVILLE: 'FL', 'LAS VEGAS': 'NV', 'SAN DIEGO': 'CA', HOUSTON: 'TX',
  NASHVILLE: 'TN', CHARLOTTE: 'NC', 'EL PASO': 'TX', MEMPHIS: 'TN', 'NEW YORK': 'NY', BOSTON: 'MA', ANNAPOLIS: 'MD', BIRMINGHAM: 'AL', 'FORT WORTH': 'TX', SHREVEPORT: 'LA', DETROIT: 'MI', 'LOS ANGELES': 'CA', HONOLULU: 'HI',
  FRISCO: 'TX', ALBUQUERQUE: 'NM', TUCSON: 'AZ', 'BOCA RATON': 'FL', BOISE: 'ID', 'MYRTLE BEACH': 'SC', MONTGOMERY: 'AL', MOBILE: 'AL',
};

/** The bowl games: for everybody with six wins who isn't in the playoff, best bowls and best teams first. `need` = how many wins it takes. */
export function makeBowls(order: string[], field: string[], games: CGame[], year: number, rng: Rng, need = 6): CGame[] {
  const st = collegeStandings(games), met = new Set(games.filter((g) => !g.ccg).map((g) => pairKey(g.home, g.away)));
  const left = order.filter((id) => !field.includes(id) && (st.get(id)?.w ?? 0) >= need && st.get(id)!.w >= st.get(id)!.l);
  const busy = hosting(field.length, year), open = BOWLS.filter((b) => !busy.includes(b.name));
  const n = Math.min(open.length, Math.floor(left.length / 2)), list = open.slice(0, n);
  left.length = n * 2; // (the last ones in the ranking stay home)
  const top = list.filter((b) => b.big).length * 2, conf = (id: string) => college(id)!.conference, best = left.slice(0, top);
  const pairs: string[][] = list.map(() => []);
  const fits = (id: string, mate?: string) => !mate || (conf(mate) !== conf(id) && !met.has(pairKey(mate, id)));
  const take = (k: number, ids: string[], loose = false) => {
    const b = list[k], mate = pairs[k][0], home = CITY_STATE[b.city];
    let who: string | null = null, bestS = -Infinity;
    for (const [i, id] of ids.entries()) {
      if (!left.includes(id) || (!loose && !fits(id, mate))) continue;
      const c = college(id)!, near = c.state === home ? 3 : REGION_OF.get(c.state) === REGION_OF.get(home) ? 1.5 : 0;
      const s = -i * (b.big ? 2 : 1.2) + near + rng.next() * 2.5;
      if (s > bestS) { bestS = s; who = id; }
    }
    if (!who) return false;
    pairs[k].push(who); left.splice(left.indexOf(who), 1);
    return true;
  };
  // the conferences first, a side at a time (the big bowls only look at the best teams), then whoever is left
  for (const [k, b] of list.entries()) for (const side of b.takes) for (const c of side) if (take(k, (b.big ? best : left).filter((id) => conf(id) === c))) break;
  for (const loose of [false, true]) for (const k of list.keys()) while (pairs[k].length < 2 && take(k, k * 2 < top && !loose ? best : left.slice(), loose));
  return pairs.flatMap((p, k) => (p.length === 2 ? [{ week: POST_WEEK, home: p[0], away: p[1], bowl: list[k].name, neutral: true, site: list[k].city }] : []));
}
