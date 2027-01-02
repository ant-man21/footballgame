// The box score, as the paper prints it: the score by quarters, how the points were scored, both teams' totals, and what
// the players did. For both careers: the box score page (any game of the season) and the end of the morning paper.
import type { TeamLines } from '../career/news';
import { yds } from '../career/news';
import { type Passer, passer, passers } from '../career/box';
import { type TeamStats, ground } from '../drive';
import type { Points, Side } from '../match';
import type { Box } from '../career/box';
import { type Block, type Book, space, together } from './book';
import { rect } from './kit';
import { P, fitHead, headline, kicker, print } from './paper';
import { type Cell, aside, head, heading, listLine, row } from './press';
import type { View } from '../view';
import { nice } from './words';

type Ctx = CanvasRenderingContext2D;

/** One of your games, with everything that's known about it (old saves lack the scores and their players). */
export interface Game {
  over: string; // "Week 6", "State semifinal"
  note: string; // when, where, the weather
  us: { town: string; abbr: string; pts: number; stats: TeamStats }; them: { town: string; abbr: string; pts: number; stats: TeamStats };
  me: string; mine: TeamStats; ot: boolean; team?: TeamLines; box?: Box; other: string; qb: string;
}
export const QUARTERS = ['', '1st', '2nd', '3rd', '4th', 'OT'];
const HOW: Record<Points['kind'], (p: Points) => string> = {
  pass: (p) => `${p.yds}-yard catch`, run: (p) => `${p.yds}-yard run`, keep: (p) => `${p.yds}-yard run`, fg: (p) => `${p.yds}-yard field goal`, kick: () => 'Kickoff return', punt: () => 'Punt return', safety: () => 'Safety', shootout: () => 'Two points',
};
/** What came after the touchdown, when it wasn't the usual kick. */
const extra = (p: Points) => (p.kind === 'fg' || p.kind === 'safety' || p.kind === 'shootout' ? '' : p.two ? (p.n > 6 ? 'two points' : 'two points no good') : p.n === 6 ? 'kick no good' : '');

/** The game before and the game after this one, on both sides of what's open. */
export function picker(book: Book, ctx: Ctx, g: Game, before: [string, () => void] | null, after: [string, () => void] | null): Block {
  return { h: 46, draw: (x, y, w) => {
    const arrow = (at: number, way: 1 | -1) => { ctx.fillStyle = P.ink; ctx.beginPath(); ctx.moveTo(at, y + 5.4); ctx.lineTo(at - way * 4, y + 2); ctx.lineTo(at - way * 4, y + 8.8); ctx.fill(); };
    if (before) { arrow(x, -1); print(ctx, before[0], x + 7, y + 3, { size: 4.6, face: 'agateb' }); book.on('game-', rect(x - 6, y - 4, 62, 20), before[1]); }
    if (after) { arrow(x + w, 1); print(ctx, after[0], x + w - 7, y + 3, { size: 4.6, face: 'agateb', align: 'right' }); book.on('game+', rect(x + w - 56, y - 4, 62, 20), after[1]); }
    kicker(ctx, g.over, x + w / 2, y + 3.4, { align: 'center', max: w - 100 });
    const won = g.us.pts > g.them.pts, a = won ? g.us : g.them, b = won ? g.them : g.us;
    headline(ctx, fitHead(`${a.town} ${a.pts}, ${b.town} ${b.pts}`, w, 13, 1), x, y + 16, { align: 'center', w });
    print(ctx, g.note, x + w / 2, y + 35, { size: 4.3, face: 'ital', color: P.soft, align: 'center', max: w });
  } };
}

/** Everything about the game, from the quarters to the tackles. w: how wide the column is. */
export function boxBlocks(ctx: Ctx, v: View, g: Game, w: number, title = ''): Block[] {
  const sides = [['you', g.us], ['cpu', g.them]] as const, pts = g.box?.pts ?? [], adds = (s: Side, q?: number) => pts.reduce((t, p) => t + (p.side === s && (!q || p.q === q) ? p.n : 0), 0);
  const whole = pts.length > 0 && adds('you') === g.us.pts && adds('cpu') === g.them.pts, qs = [1, 2, 3, 4, ...(g.ot ? [5] : [])], cw = 14;
  const score: Cell[] = [...(whole ? qs.map((q) => ({ t: q === 5 ? 'OT' : `${q}`, w: cw })) : []), { t: 'Final', w: 20 }];
  const run: Record<Side, number> = { you: 0, cpu: 0 }, lines: Block[] = [];
  let q = 0;
  if (whole) for (const p of pts) { // the score after every one of them
    run[p.side] += p.n;
    const lead = p.q === q ? '' : QUARTERS[p.q] ?? '', now = `${run.you}-${run.cpu}`, who = p.who && p.kind !== 'fg' ? nice(p.who) : '', how = HOW[p.kind](p), note = [who ? how : '', extra(p)].filter(Boolean).join(', ');
    q = p.q;
    lines.push(row(ctx, v, { lead, name: who || how, note, cells: [{ t: p.side === 'you' ? g.us.abbr : g.them.abbr, w: 20, color: P.soft }, { t: now, w: 24, bold: true }] }));
  }
  const a = g.us.stats, b = g.them.stats, ga = ground(a), gb = ground(b), totals: [string, string, string][] = [
    ['Total yards', yds(a.yards + ga.yds), yds(b.yards + gb.yds)], ['Passing yards', yds(a.yards), yds(b.yards)], ['Rushing yards', yds(ga.yds), yds(gb.yds)],
    ['Runs', `${ga.n}`, `${gb.n}`], ['Passes completed', `${a.cmp} of ${a.att}`, `${b.cmp} of ${b.att}`], ['Intercepted', `${a.int}`, `${b.int}`], ['Sacked', `${a.sacks}`, `${b.sacks}`],
  ];
  const ours = passers(g.me, g.other, a, g.mine), theirs = passer(g.qb, b), T = g.team, U = g.box?.theirs, town = nice(g.them.town);
  const cols = (...t: string[]): Cell[] => t.map((q, i) => ({ t: q, w: i === t.length - 1 ? 17 : 23 }));
  type Row = [string, string, string[], boolean?]; // position, name, numbers, you
  const list = (title: string, names: string[], us: Row[], them: Row[]): Block[] => {
    if (!us.length && !them.length) return [];
    const line = ([pos, name, n, me]: Row, note = '') => row(ctx, v, { lead: pos, name: nice(name), note, mine: me, cells: cols(...n) });
    return [space(5), together([head(ctx, title, cols(...names)), ...us.map((r) => line(r)), ...(them.length ? [...(us.length ? [space(2.5)] : []), { h: 8, draw: (x: number, y: number) => { print(ctx, town, x, y + 2.4, { size: 4.2, face: 'ital', color: P.soft }); } } as Block, ...them.map((r) => line(r))] : [])])];
  };
  const threw = (p: Passer): Row => ['QB', p.name, [`${p.cmp}-${p.att}`, yds(p.yds), `${p.td}`, `${p.int}`], p.you], ran = (p: Passer): Row => ['QB', p.name, [`${p.runs}`, yds(p.ryds), `${p.rtd}`], p.you];
  const carried = (t?: TeamLines): Row[] => (t?.run ?? []).map((r) => [r.pos, r.name, [`${r.car}`, yds(r.yds), `${r.td}`]]), caught = (t: TeamLines | undefined, n: number): Row[] => (t?.rec ?? []).slice(0, n).map((r) => [r.pos, r.name, [`${r.rec}`, yds(r.yds), `${r.td}`]]), hit = (t: TeamLines | undefined, n: number): Row[] => (t?.def ?? []).slice(0, n).map((d) => [d.pos, d.name, [`${d.tkl}`, `${d.sacks}`, `${d.int}`]]);
  return [
    { h: 15 + 2 * 11, draw: (x, y, rw) => {
      heading(ctx, x, y, rw, title || (score.length > 1 ? 'By quarters' : 'Score'), score, !!title);
      sides.forEach(([s, t], i) => listLine(ctx, x, y + 14 + i * 11, rw, 11, { name: nice(t.town), bold: t.pts === Math.max(g.us.pts, g.them.pts), cells: [...(whole ? qs.map((q) => ({ t: `${adds(s, q)}`, w: cw })) : []), { t: `${t.pts}`, w: 20, bold: true }] }));
    } },
    ...(lines.length ? [space(5), together([head(ctx, 'How they scored'), ...lines])] : []),
    space(5), together([head(ctx, 'The teams', [{ t: g.us.abbr, w: 30 }, { t: g.them.abbr, w: 30 }]), ...totals.map(([name, p, q]) => row(ctx, v, { name, cells: [{ t: p, w: 30 }, { t: q, w: 30 }] }))]),
    ...list('Passing', ['C-A', 'Yards', 'TD', 'INT'], ours.filter((p) => p.att).map(threw), theirs.att ? [threw(theirs)] : []),
    ...list('Rushing', ['Runs', 'Yards', 'TD'], [...carried(T), ...ours.filter((p) => p.runs).map(ran)], [...carried(U), ...(theirs.runs ? [ran(theirs)] : [])]),
    ...list('Receiving', ['Catches', 'Yards', 'TD'], caught(T, 6), caught(U, 4)),
    ...list('Defense', ['Tackles', 'Sacks', 'INT'], hit(T, 6), hit(U, 4)),
    ...(U ? [] : [space(4), aside(ctx, 'The paper kept fewer numbers back then.', w)]),
  ];
}
