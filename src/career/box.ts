// The box score of one of your games, for both careers: both teams' lines, and what every player did. Snaps played on the
// field count for the men who really caught them and made the tackles (Match.men); the simulated rest is split among the
// players by how good they are.
import { type TeamStats, newStats } from '../drive';
import type { Match, Points, Side } from '../match';
import type { Roster } from '../ratings';
import { type TeamLines, defenseSplit, dressBox, receivingSplit, rushingSplit, sumLines } from './news';

const sum = (a: TeamStats, b: TeamStats, k: 1 | -1): TeamStats => { const t = newStats(); for (const q of Object.keys(t) as (keyof TeamStats)[]) t[q] = (a[q] ?? 0) + k * (b[q] ?? 0); return t; };

/** What's kept of a game. qbs: your team's other quarterback, and theirs. */
export interface Box { theirs: TeamLines; pts: Points[]; qbs: [string, string] }

/** After the final whistle. edge: their offense against your defense, in rating points. their: their line as it's printed. */
export function writeBox(m: Match, me: Roster, opp: Roster, edge: number, names: [string, string, string]): { their: TeamStats; team: TeamLines; box: Box } {
  const rest = sum(m.stats.cpu, m.live.cpu, -1), part = m.stats.cpu.plays ? rest.plays / m.stats.cpu.plays : 0;
  const their = part > 0.05 ? sum(m.live.cpu, dressBox(rest, edge, part), 1) : { ...m.stats.cpu };
  const [you, other, qb] = names, pts = m.points.map((p) => ({ ...p })), scores: Record<Side, TeamLines> = { you: { rec: [], def: [] }, cpu: { rec: [], def: [] } };
  for (const p of pts) { // who scored in the simulated part: his touchdown is in his line with its yards
    if (p.who) continue;
    const r = p.side === 'you' ? me : opp;
    if (p.kind === 'pass') { const c = receivingSplit(r, { ...newStats(), cmp: 1, yards: p.yds, tds: 1 }); p.who = c[0]?.name; scores[p.side] = sumLines([scores[p.side], { rec: c, def: [] }]); }
    else if (p.kind === 'run') p.who = r.players.find((q) => q.slot === 'RB')?.name;
    else if (p.kind === 'keep') p.who = p.side === 'you' ? you : qb;
  }
  const side = (r: Roster, s: Side, own: TeamStats, against: TeamStats): TeamLines => {
    const left = sum(own, m.live[s], -1);
    for (const c of scores[s].rec) { left.cmp -= c.rec; left.yards -= c.yds; left.tds -= c.td; }
    return sumLines([m.men[s], scores[s], { rec: receivingSplit(r, left), run: rushingSplit(r, own), def: defenseSplit(r, sum(against, m.live[s === 'you' ? 'cpu' : 'you'], -1)) }]);
  };
  const team = side(me, 'you', m.stats.you, their), theirs = side(opp, 'cpu', their, m.stats.you);
  return { their, team, box: { theirs: { ...theirs, rec: theirs.rec.slice(0, 5), def: theirs.def.slice(0, 6) }, pts, qbs: [other, qb] } };
}

/** A quarterback's numbers, and everybody who threw for your team this season. */
export interface Passer { name: string; you: boolean; cmp: number; att: number; int: number; yds: number; td: number; runs: number; ryds: number; rtd: number }
export const passer = (name: string, s: TeamStats, you = false): Passer => ({ name, you, cmp: s.cmp, att: s.att, int: s.int, yds: s.yards, td: s.tds, runs: s.rush ?? 0, ryds: s.ryds ?? 0, rtd: s.rtd ?? 0 });
/** You and whoever else played for your team in a game: team is its whole line, mine yours. */
export function passers(me: string, other: string, team: TeamStats, mine: TeamStats): Passer[] {
  return [passer(me, mine, true), passer(other, sum(team, mine, -1))].filter((p) => p.att > 0 || p.runs > 0);
}
export function addPassers(games: Passer[][]): Passer[] {
  const out = new Map<string, Passer>();
  for (const p of games.flat()) { const t = out.get(p.name); if (!t) out.set(p.name, { ...p }); else for (const k of ['cmp', 'att', 'int', 'yds', 'td', 'runs', 'ryds', 'rtd'] as const) t[k] += p[k]; }
  return [...out.values()].sort((a, b) => b.att - a.att);
}
