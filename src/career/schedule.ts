// The college regular season: 12 games in 13 weeks for every FBS school (11 for
// the FCS), built the way the real one is:
// - The rivalries (data/rivalries.json) come first: most of them in rivalry
//   week (13, the last one), the others where they belong in the year, home and
//   away in turn, a few on neutral ground.
// - Non-conference games in weeks 1-3: big schools play another big one (most
//   of them home and home: the return game is next year's; some open the season
//   in a neutral city), a small one that comes for the cheque, and an FCS team.
//   Notre Dame has no conference: USC, Navy, Stanford, four more from the ACC
//   and two big games in September.
// - Conference games from week 4 on, with one week off somewhere in the middle.
//   Who played each other last year mostly doesn't this year.
import data from '../data/rivalries.json';
import type { CGame } from './college';
import { STATES } from './hsnames';
import { COLLEGES, type College, college } from './recruiting';
import { Rng } from './rng';

export const P4_CONFS = new Set(['SEC', 'BIG TEN', 'ACC', 'BIG 12']);
export const REGULAR_WEEKS = 13;
/** The week the big rivalries are played. */
export const RIVALRY_WEEK = 13;
const CONF_START = 4; // conference play starts (a few games are played in week 3 or 2)

export interface Rivalry {
  teams: [string, string];
  name?: string; // the game's name ("THE IRON BOWL")
  prize?: string; // what they play for
  week: number | null; // when it's usually played (null = any week)
  site: string | null; // a neutral city
  play: number; // how likely it is to be on in a year
}
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const RIVALRIES: Rivalry[] = (data.rivalries as { teams: string[]; name?: string; prize?: string; week?: number; site?: string; play?: number }[])
  .map((r) => ({ teams: [r.teams[0], r.teams[1]], name: r.name, prize: r.prize, week: r.week ?? null, site: r.site ?? null, play: r.play ?? 1 }));
const BY_PAIR = new Map(RIVALRIES.map((r) => [pairKey(...r.teams), r]));
/** The rivalry between two schools, if there is one. */
export const rivalryOf = (a: string, b: string): Rivalry | null => BY_PAIR.get(pairKey(a, b)) ?? null;
/** A school's rivalries, its biggest first (every year, in rivalry week, with a name). */
export function rivalsOf(id: string): Rivalry[] {
  const big = (r: Rivalry) => r.play * 4 + (r.week === RIVALRY_WEEK ? 2 : 0) + (r.name ? 1 : 0) + (r.prize ? 0.5 : 0);
  return RIVALRIES.filter((r) => r.teams.includes(id)).sort((a, b) => big(b) - big(a));
}

const REGION_OF = new Map(STATES.map((st) => [st.id, st.region]));
const near = (a: College, b: College) => (a.state === b.state ? 2 : REGION_OF.get(a.state) === REGION_OF.get(b.state) ? 1 : 0);
/** Where big schools open the season when neither is at home. */
export const KICKOFF_SITES = ['ATLANTA', 'DALLAS', 'CHARLOTTE', 'LAS VEGAS', 'HOUSTON', 'ORLANDO', 'NASHVILLE'];

/** Pairs up everybody in `ids` with somebody he may play (`ok`), the best fits first; null if it can't be done. */
function pairUp(ids: string[], ok: (a: string, b: string) => boolean, cost: (a: string, b: string) => number): [string, string][] | null {
  let steps = 0;
  const go = (left: string[]): [string, string][] | null => {
    if (!left.length) return [];
    if (++steps > 400) return null;
    // whoever has the fewest possible opponents picks first
    let who = left[0], opts: string[] = [], fewest = Infinity;
    for (const a of left) {
      const o = left.filter((b) => b !== a && ok(a, b));
      if (o.length < fewest) { fewest = o.length; who = a; opts = o; }
      if (!fewest) return null;
    }
    const ranked = opts.map((b) => ({ b, c: cost(who, b) })).sort((x, y) => x.c - y.c);
    for (const { b } of ranked) {
      const rest = go(left.filter((x) => x !== who && x !== b));
      if (rest) return [[who, b], ...rest];
    }
    return null;
  };
  return go(ids);
}

/** The regular season. `year` turns home and away around in the rivalries; `last` is last year's games (return games, new opponents). */
export function makeCollegeSchedule(rng: Rng, year = 0, last: CGame[] = []): CGame[] {
  const all = COLLEGES, fbs = all.filter((c) => c.division === 'FBS'), fcs = all.filter((c) => c.division === 'FCS');
  const games: CGame[] = [];
  const busy = new Map(all.map((c) => [c.id, new Set<number>()]));
  const homes = new Map(all.map((c) => [c.id, 0])), aways = new Map(all.map((c) => [c.id, 0]));
  const met = new Set<string>();
  const metLast = new Map(last.filter((g) => !g.round && !g.bowl && !g.ccg).map((g) => [pairKey(g.home, g.away), g]));
  const count = (id: string) => busy.get(id)!.size;
  const open = (id: string, week: number) => !busy.get(id)!.has(week);
  const target = (c: College) => (c.division === 'FBS' ? 12 : 11);
  const indie = (c: College) => c.conference === 'INDEPENDENT';
  const mates = (a: College, b: College) => a.conference === b.conference && !indie(a);

  // how many conference games everybody plays, and so how many others
  const members = new Map<string, College[]>();
  for (const c of all) if (!indie(c)) members.set(c.conference, [...(members.get(c.conference) ?? []), c]);
  const confGames = (conf: string) => Math.min(P4_CONFS.has(conf) ? 9 : 8, members.get(conf)!.length - 1);
  const outside = (c: College) => target(c) - (indie(c) ? 0 : confGames(c.conference));
  const away = new Map(all.map((c) => [c.id, 0])); // non-conference games so far
  const room = (c: College) => away.get(c.id)! < outside(c);

  const book = (g: CGame) => {
    games.push(g);
    for (const id of [g.home, g.away]) busy.get(id)!.add(g.week);
    if (!g.neutral) { homes.set(g.home, homes.get(g.home)! + 1); aways.set(g.away, aways.get(g.away)! + 1); }
    met.add(pairKey(g.home, g.away));
    if (!g.conf) for (const id of [g.home, g.away]) away.set(id, away.get(id)! + 1);
    return g;
  };
  /** Whoever has had fewer home games. */
  const host = (a: string, b: string) => {
    const d = (homes.get(a)! - aways.get(a)!) - (homes.get(b)! - aways.get(b)!);
    return d < 0 ? a : d > 0 ? b : rng.next() < 0.5 ? a : b;
  };
  /** A rivalry's host: last year's visitor, or by the year. */
  const turn = (a: string, b: string) => {
    const g = metLast.get(pairKey(a, b));
    if (g) return g.away;
    const [x, y] = [a, b].sort();
    return (x.charCodeAt(0) + y.charCodeAt(1) + year) % 2 ? x : y;
  };
  const rivalGame = (r: Rivalry, week: number, conf: boolean) => {
    const home = turn(...r.teams), other = r.teams[home === r.teams[0] ? 1 : 0];
    return book({ week, home, away: other, conf: conf || undefined, neutral: r.site ? true : undefined, site: r.site ?? undefined });
  };
  const freeWeek = (a: string, b: string, weeks: number[]) => weeks.find((w) => open(a, w) && open(b, w)) ?? null;
  const early = () => rng.shuffle([1, 2, 3]);

  // ---------- 1. rivalries outside the conference ----------
  const on = RIVALRIES.filter((r) => r.play >= 1 || rng.next() < r.play);
  const outer = on.filter((r) => !mates(college(r.teams[0])!, college(r.teams[1])!)).sort((a, b) => (b.week ?? 0) - (a.week ?? 0) || b.play - a.play);
  for (const r of outer) {
    const [a, b] = r.teams.map((id) => college(id)!);
    if (!room(a) || !room(b)) continue;
    // in its own week; else another early one
    const w = freeWeek(a.id, b.id, [...(r.week ? [r.week] : []), ...early()]);
    if (w) rivalGame(r, w, false);
  }

  // ---------- 2. big schools against big schools ----------
  const p4 = fbs.filter((c) => c.tier === 'P4'), nd = college('notre-dame');
  const bigGames = (c: College) => games.filter((g) => !g.conf && (g.home === c.id || g.away === c.id) && college(g.home === c.id ? g.away : g.home)!.tier === 'P4').length;
  if (nd) {
    // Notre Dame: five ACC schools a year (Stanford in), the rest of its big games in September
    const acc = () => games.filter((g) => (g.home === nd.id || g.away === nd.id) && college(g.home === nd.id ? g.away : g.home)!.conference === 'ACC').length;
    const weeks = rng.shuffle([5, 6, 8, 9, 11, 12].filter((w) => open(nd.id, w)));
    for (const c of rng.shuffle(p4.filter((x) => x.conference === 'ACC'))) {
      if (acc() >= 5 || !weeks.length) break;
      // (somebody with a rival outside the conference on his schedule already has a full one)
      if (met.has(pairKey(nd.id, c.id)) || metLast.has(pairKey(nd.id, c.id)) || away.get(c.id)! > 0) continue;
      const w = weeks.pop()!;
      book({ week: w, ...vs(nd.id, c.id) });
    }
  }
  // the return games of last year's home and homes
  for (const g of last) {
    if (g.series !== 1 || met.has(pairKey(g.home, g.away))) continue;
    const a = college(g.home), b = college(g.away);
    if (!a || !b || mates(a, b) || !room(a) || !room(b)) continue;
    const w = freeWeek(a.id, b.id, [g.week, ...early()].filter((x) => x <= 3));
    if (w) book({ week: w, home: g.away, away: g.home, series: 2 });
  }
  function vs(a: string, b: string): { home: string; away: string } { const h = host(a, b); return { home: h, away: h === a ? b : a }; }
  for (const a of [...(nd ? [nd] : []), ...rng.shuffle(p4.filter((c) => !indie(c)))]) {
    const want = a === nd ? 99 : 1;
    while (room(a) && bigGames(a) < want && (a === nd || rng.next() < 0.85)) {
      let best: College | null = null, bestS = -Infinity, bestW = 0;
      for (const b of p4) {
        if (b === a || mates(a, b) || met.has(pairKey(a.id, b.id)) || metLast.has(pairKey(a.id, b.id)) || !room(b) || (bigGames(b) >= 1 && a !== nd) || bigGames(b) >= 2) continue;
        const w = freeWeek(a.id, b.id, early());
        if (!w) continue;
        const s = near(a, b) * 0.7 - Math.abs(a.prestige - b.prestige) / 14 + rng.next() * 3;
        if (s > bestS) { best = b; bestS = s; bestW = w; }
      }
      if (!best) break;
      const both = Math.min(a.prestige, best.prestige);
      const neutral = a !== nd && both >= 72 && open(a.id, 1) && open(best.id, 1) && rng.next() < 0.4;
      if (neutral) book({ week: 1, ...vs(a.id, best.id), neutral: true, site: rng.pick(KICKOFF_SITES) });
      else book({ week: bestW, ...vs(a.id, best.id), series: 1 });
    }
  }

  // ---------- 3. conference games ----------
  for (const [conf, list] of members) {
    const k = confGames(conf), ids = list.map((c) => c.id);
    const inner = on.filter((r) => ids.includes(r.teams[0]) && ids.includes(r.teams[1]));
    // (a few tries: now and then the last weeks don't work out)
    let best: { week: number; a: string; b: string; r?: Rivalry }[] = [];
    for (let attempt = 0; attempt < 60; attempt++) {
      const out = confSeason(ids, k, inner);
      if (out.length > best.length) best = out;
      if (best.length >= Math.floor((ids.length * k) / 2)) break;
    }
    const plain: CGame[] = [];
    for (const g of best) {
      if (g.r) rivalGame(g.r, g.week, true);
      else plain.push(book({ week: g.week, ...vs(g.a, g.b), conf: true }));
    }
    // home and away evened out
    const edge = new Map(ids.map((id) => [id, 0]));
    for (const g of games) if (g.conf && !g.neutral && edge.has(g.home)) { edge.set(g.home, edge.get(g.home)! + 1); edge.set(g.away, edge.get(g.away)! - 1); }
    for (let pass = 0; pass < 6; pass++) {
      for (const g of rng.shuffle([...plain])) {
        if (edge.get(g.home)! - edge.get(g.away)! < 2) continue;
        for (const [id, d] of [[g.home, -1], [g.away, 1]] as const) {
          edge.set(id, edge.get(id)! + d * 2);
          homes.set(id, homes.get(id)! + d); aways.set(id, aways.get(id)! - d);
        }
        [g.home, g.away] = [g.away, g.home];
      }
    }
  }

  /** One conference's games: rivalries in their weeks, everybody paired up week by week, one week off each in the middle. */
  function confSeason(ids: string[], k: number, inner: Rivalry[]): { week: number; a: string; b: string; r?: Rivalry }[] {
    const out: { week: number; a: string; b: string; r?: Rivalry }[] = [];
    const taken = new Map(ids.map((id) => [id, new Set(busy.get(id)!)]));
    const need = new Map(ids.map((id) => [id, k]));
    const seen = new Set<string>();
    const put = (week: number, a: string, b: string, r?: Rivalry) => {
      out.push({ week, a, b, r });
      for (const id of [a, b]) { taken.get(id)!.add(week); need.set(id, need.get(id)! - 1); }
      seen.add(pairKey(a, b));
    };
    const can = (a: string, b: string, w: number) => !taken.get(a)!.has(w) && !taken.get(b)!.has(w) && need.get(a)! > 0 && need.get(b)! > 0 && !seen.has(pairKey(a, b));
    const mid = () => rng.shuffle(Array.from({ length: RIVALRY_WEEK - 1 - CONF_START }, (_, i) => CONF_START + 1 + i));
    // the rivalries first
    for (const r of [...inner].sort((a, b) => (b.week ?? 0) - (a.week ?? 0))) {
      const [a, b] = r.teams, w = [...(r.week ? [r.week] : []), ...mid()].find((x) => can(a, b, x));
      if (w) put(w, a, b, r);
    }
    const cost = (a: string, b: string) => rng.next() + (metLast.has(pairKey(a, b)) ? 0.6 : 0);
    // rivalry week is filled first, then the first week, then the ones in the middle (that's where the weeks off go)
    const weeks = [RIVALRY_WEEK, CONF_START, ...mid()];
    const weeksLeft = (id: string, from: number) => { let n = 0; for (let i = from; i < weeks.length; i++) if (!taken.get(id)!.has(weeks[i])) n++; return n; };
    // whoever has a big game outside the conference later on (and so no week off) starts early, against each other
    for (const w of [3, 2]) {
      const tight = rng.shuffle(ids.filter((id) => need.get(id)! > 0 && weeksLeft(id, 0) <= need.get(id)! && !taken.get(id)!.has(w)));
      while (tight.length > 1) {
        const a = tight.pop()!, j = tight.findIndex((b) => can(a, b, w));
        if (j >= 0) { put(w, a, tight[j]); tight.splice(j, 1); }
      }
    }
    for (let i = 0; i < weeks.length; i++) {
      const w = weeks[i];
      const free = ids.filter((id) => need.get(id)! > 0 && !taken.get(id)!.has(w));
      // some sit out: the ones with weeks to spare, about the same number every week, none in rivalry week
      const spare = (id: string) => weeksLeft(id, i) - need.get(id)!;
      const total = free.reduce((t, id) => t + Math.max(0, spare(id)), 0);
      let sit = i < 2 ? 0 : Math.round(total / (weeks.length - i));
      if ((free.length - sit) % 2) sit++;
      const order = rng.shuffle([...free]).sort((a, b) => spare(b) - spare(a));
      let pairs: [string, string][] | null = null;
      for (let extra = 0; extra < 3 && !pairs && sit + extra * 2 <= free.length; extra++) {
        const play = order.slice(sit + extra * 2);
        pairs = pairUp(play, (a, b) => !seen.has(pairKey(a, b)), cost);
      }
      for (const [a, b] of pairs ?? []) put(w, a, b);
    }
    // somebody still a game short: any week both are free
    for (const a of ids) for (const b of ids) {
      if (a >= b || need.get(a)! <= 0 || need.get(b)! <= 0 || seen.has(pairKey(a, b))) continue;
      const w = [3, ...mid(), 2].find((x) => can(a, b, x));
      if (w) put(w, a, b);
    }
    return out;
  }

  // ---------- 4. the rest of the non-conference games ----------
  const fcsGames = new Map(fbs.map((c) => [c.id, 0])), buys = new Map(fbs.map((c) => [c.id, 0]));
  const playFcs = (week: number, a: College): boolean => {
    const may = fcs.filter((c) => open(c.id, week) && !met.has(pairKey(a.id, c.id)));
    const pool = may.filter((c) => count(c.id) < target(c) && room(c));
    const from = pool.length ? pool : may.filter((c) => count(c.id) < target(c) + 1);
    let best: College | null = null, bestS = -Infinity;
    for (const c of from) { const s = near(a, c) + (metLast.has(pairKey(a.id, c.id)) ? -2 : 0) + rng.next() * 1.5; if (s > bestS) { best = c; bestS = s; } }
    if (!best) return false;
    book({ week, home: a.id, away: best.id });
    fcsGames.set(a.id, fcsGames.get(a.id)! + 1);
    return true;
  };
  const short = (c: College) => count(c.id) < 12;
  // most big schools host an FCS team early
  for (const a of rng.shuffle(p4.filter((c) => !indie(c)))) {
    if (!short(a) || rng.next() < 0.2) continue;
    const w = [...(rng.next() < 0.6 ? [1, 2] : [2, 1]), 3].find((x) => open(a.id, x));
    if (w) playFcs(w, a);
  }
  // the independents fill the middle of their year first, against small schools with a week to spare
  for (const a of fbs.filter(indie)) {
    for (const week of rng.shuffle([4, 5, 6, 7, 8, 9, 10, 11, 12]).filter((w) => open(a.id, w)).slice(1)) {
      let best: College | null = null, bestS = -Infinity;
      for (const b of fbs) {
        if (b.tier === 'P4' || indie(b) || !short(b) || !room(b) || !open(b.id, week) || met.has(pairKey(a.id, b.id)) || buys.get(b.id)! >= 2) continue;
        const s = near(a, b) * 1.2 - (metLast.has(pairKey(a.id, b.id)) ? 1.5 : 0) + b.prestige / 40 + rng.next() * 2;
        if (s > bestS) { best = b; bestS = s; }
      }
      if (!best || !short(a)) continue;
      if (a.tier === 'P4') { buys.set(best.id, buys.get(best.id)! + 1); book({ week, home: a.id, away: best.id }); }
      else book({ week, ...vs(a.id, best.id) });
    }
  }
  for (const week of [1, 2, 3, ...rng.shuffle([4, 5, 6, 7, 8, 9, 10, 11, 12]), 13]) {
    // the independents choose first, then the big schools
    const rank = (c: College) => (indie(c) ? 2 : c.tier === 'P4' ? 1 : 0);
    const pool = rng.shuffle(fbs.filter((c) => short(c) && open(c.id, week))).sort((a, b) => rank(b) - rank(a));
    while (pool.length) {
      const a = pool.shift()!;
      // a small school hosts an FCS team once, early
      if (week <= 3 && a.tier !== 'P4' && fcsGames.get(a.id)! === 0 && rng.next() < 0.35 && playFcs(week, a)) continue;
      let best = -1, bestS = -Infinity;
      pool.forEach((b, i) => {
        if (mates(a, b) || met.has(pairKey(a.id, b.id))) return;
        const big = a.tier === 'P4' ? a : b.tier === 'P4' ? b : null, small = big === a ? b : a;
        if (big && small.tier !== 'P4' && buys.get(small.id)! >= 2) return; // nobody small travels more than twice
        const fit = a.tier === b.tier ? (big ? 0.5 : 1.5) : 2.5;
        const s = fit + near(a, b) * 1.2 - Math.abs(a.prestige - b.prestige) / 40 - (metLast.has(pairKey(a.id, b.id)) ? 1.5 : 0) + rng.next() * 2;
        if (s > bestS) { bestS = s; best = i; }
      });
      if (best >= 0) {
        const b = pool.splice(best, 1)[0];
        if (a.tier === b.tier) book({ week, ...vs(a.id, b.id), series: a.tier === 'P4' ? 1 : undefined });
        else {
          // the big school hosts, and pays for it
          const big = a.tier === 'P4' ? a : b, small = big === a ? b : a;
          buys.set(small.id, buys.get(small.id)! + 1);
          book({ week, home: big.id, away: small.id });
        }
      } else if (fcsGames.get(a.id)! < (a.id === nd?.id ? 0 : 1)) playFcs(week, a);
    }
  }
  // somebody still a game short: an FCS team in a free week
  for (const week of [3, 2, 1, 12, 11, 10, 9, 8, 7, 6, 5, 4, 13]) for (const c of fbs) if (short(c) && open(c.id, week)) playFcs(week, c);
  // the FCS schools fill up against each other, nearby first
  for (const week of [1, 2, 3, 12, 11, 10, 9, 8, 7, 6, 5, 4, 13]) {
    const pool = rng.shuffle(fcs.filter((c) => count(c.id) < 11 && open(c.id, week)));
    while (pool.length) {
      const a = pool.shift()!;
      let best = -1, bestS = -Infinity;
      pool.forEach((b, i) => {
        if (mates(a, b) || met.has(pairKey(a.id, b.id))) return;
        const s = near(a, b) * 2 - Math.abs(a.prestige - b.prestige) / 30 + rng.next() * 2;
        if (s > bestS) { bestS = s; best = i; }
      });
      if (best >= 0) book({ week, ...vs(a.id, pool.splice(best, 1)[0].id) });
    }
  }
  return games.sort((x, y) => x.week - y.week);
}
