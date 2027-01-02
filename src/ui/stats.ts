// Numbers in the game's own look: your season and your career (You), and your team's (Team). The box score of one game is
// the paper's (box.ts).
import { C } from '../config';
import { type Passer } from '../career/box';
import { type TeamLines, yds } from '../career/news';
import { CLASS_NAMES, type SeasonLine, letterGrade, passerRating } from '../career/player';
import type { TeamStats } from '../drive';
import { write } from '../type';
import type { View } from '../view';
import { type Block, type Book, head, para, row, space, together } from './book';
import { type Rect, HELMET_W, T, helmet, rect, rule, tab } from './kit';
import { type Cell, figures } from './pages';
import { some } from './stories';
import { nice, say } from './words';

type Ctx = CanvasRenderingContext2D;

/** The parts of a page under its picture; returns the window that's left for the list. */
export function parts(book: Book, ctx: Ctx, win: Rect, x: number, w: number, names: readonly string[], on: number, pick: (i: number) => void): Rect {
  const y = win.y + (win.y ? 0 : 4), h = 17, cw = Math.min(62, w / names.length);
  rule(ctx, x, y + h - 0.5, w);
  names.forEach((n, i) => { const r = rect(x + i * cw, y, cw, h); tab(ctx, r, n, i === on); book.on(`part${i}`, r, () => pick(i)); });
  return rect(win.x, y + h + 4, win.w, win.y + win.h - y - h - 4);
}

const pct = (s: TeamStats) => (s.att ? `${Math.round((100 * s.cmp) / s.att)}%` : '\u2013'), rating = (s: TeamStats) => (s.att ? passerRating(s).toFixed(1) : '\u2013');
const passing = (s: TeamStats): [string, string][] => [[yds(s.yards), 'Yards'], [`${s.tds}`, 'TD'], [`${s.int}`, 'INT'], [pct(s), 'Complete'], [rating(s), 'Rating']];
const running = (s: TeamStats) => (s.rush ? `${s.rush} ${s.rush === 1 ? 'run' : 'runs'}, ${yds(s.ryds ?? 0)} yards${s.rtd ? `, ${s.rtd} TD` : ''}` : '');
const numbers = (ctx: Ctx, list: [string, string][], size: number): Block => ({ h: size + 15, draw: (x, y, w) => { figures(ctx, x, y + 2, w, list, size); } });
const pair = (ctx: Ctx, a: string, b: string): Block => ({ h: 11, draw: (x, y, w) => { const n = write(ctx, a, x, y + 2.5, { color: T.dim }); write(ctx, b, x + w, y + 2.5, { align: 'right', max: w - n - 6 }); } });

export interface Night { lead: string; name: string; colors: [string, string]; us: number; them: number; line: TeamStats | null; grade: number | null }
/** This season: the totals, then every game; touching one opens its box score. */
export function seasonBlocks(book: Book, ctx: Ctx, w: number, total: TeamStats, log: Night[], open: (i: number) => void): Block[] {
  if (!log.length) return [para(ctx, 'No games yet this season.', w)];
  const played = log.filter((l) => l.line).length, run = running(total);
  return [
    ...(played ? [numbers(ctx, passing(total), 11), ...(run ? [pair(ctx, 'On the ground', run)] : [])] : [para(ctx, 'You have not played yet this season.', w)]),
    space(6), head(ctx, 'Game by game', [{ t: 'Score', w: 38 }, { t: 'Grade', w: 18 }]),
    ...log.map((l, i): Block => ({ h: 23, draw: (x, y, rw) => {
      const won = l.us > l.them, hs = 10, at = x + hs * HELMET_W + 6, g = l.grade !== null ? letterGrade(l.grade) : '';
      book.on(`night-${i}`, rect(x - 5, y, rw + 10, 23), () => open(i));
      helmet(ctx, x, y + 5.5, hs, l.colors);
      write(ctx, l.name, at, y + 4, { size: 5.2, face: 'bold', max: x + rw - at - 58 });
      write(ctx, `${won ? 'W' : 'L'} ${l.us}-${l.them}`, x + rw - 18, y + 4, { size: 5.2, align: 'right', color: won ? C.white : T.dim, face: won ? 'bold' : 'body' });
      write(ctx, g, x + rw, y + 4, { size: 5.2, align: 'right', face: 'bold', color: l.grade !== null && l.grade >= 74 ? C.green : C.white });
      write(ctx, l.line ? [`${l.line.cmp} of ${l.line.att}, ${yds(l.line.yards)} yards, ${l.line.tds} TD${l.line.int ? `, ${l.line.int} INT` : ''}`, l.line.rush ? `${l.line.rush} ${l.line.rush === 1 ? 'run' : 'runs'} for ${l.line.ryds ?? 0}` : ''].filter(Boolean).join('; ') : 'Did not play', at, y + 13, { size: 4.5, color: T.faint, max: x + rw - at });
      rule(ctx, x, y + 22.5, rw);
    } })),
    space(3), para(ctx, 'Touch a game for its box score.', w, T.faint, 4.6),
  ];
}

/** His high school seasons, for You > Career (in college too). */
export const highSchoolYears = (seasons: SeasonLine[]): Year[] => seasons.map((q) => ({ name: nice(CLASS_NAMES[q.year]), record: q.record, finish: say(q.finish), stats: q.stats, games: q.gp, note: `${nice(q.role)}, ${q.gp ? some(q.gp, 'game') : 'did not play'}. ${q.avg !== undefined ? `Grade ${letterGrade(q.avg)}, ` : ''}${q.ovr} overall, ${some(q.stars, 'star')}.` }));

export interface Year { name: string; record: string; finish: string; stats: TeamStats; games: number; note: string }
/** Every season so far, the latest first, under what they come to. */
export function careerBlocks(ctx: Ctx, w: number, years: Year[], honors: string[], empty: string, more: [string, string][] = []): Block[] {
  const all = years.reduce<TeamStats | null>((t, y) => { if (!t) return { ...y.stats }; for (const k of Object.keys(t) as (keyof TeamStats)[]) t[k] = (t[k] ?? 0) + (y.stats[k] ?? 0); return t; }, null);
  return [
    ...(all && years.length > 1 ? [numbers(ctx, passing(all), 11), ...(running(all) ? [pair(ctx, 'On the ground', running(all))] : []), space(5)] : []),
    ...(years.length ? years.slice().reverse().flatMap((y): Block[] => [
      head(ctx, `${y.name}, ${y.record}`, [{ t: y.finish, w: 84 }]),
      ...(y.games ? [numbers(ctx, passing(y.stats), 7.5), ...(running(y.stats) ? [pair(ctx, 'On the ground', running(y.stats))] : [])] : []),
      para(ctx, y.note, w, T.faint, 4.6), space(5),
    ]) : [para(ctx, empty, w), space(4)]),
    ...more.map(([a, b]) => pair(ctx, a, b)), ...(more.length ? [space(5)] : []),
    ...(honors.length ? [head(ctx, 'Honors'), ...honors.slice().reverse().map((a) => para(ctx, nice(a), w, C.white))] : []),
  ];
}

export interface Measure { name: string; value: string; rank?: string; good?: boolean }
/** Your team this season: what it does in a game (and how that compares), then who does it. */
export function teamBlocks(ctx: Ctx, v: View, games: number, list: Measure[], where: string, qbs: Passer[], t: TeamLines, w: number): Block[] {
  if (!games) return [para(ctx, 'No games yet this season.', w)];
  const cols = (...n: string[]): Cell[] => n.map((q, i) => ({ t: q, w: i === n.length - 1 ? 18 : 25 }));
  const table = (h: Block, rows: Block[], gap = 8): Block[] => (rows.length ? [space(gap), together([h, ...rows])] : []), line = (pos: string, name: string, n: (number | string)[], mine = false) => row(ctx, v, { lead: pos, name: nice(name), mine, cells: cols(...n.map(String)) });
  return [
    ...table(head(ctx, 'A game', list.some((m) => m.rank) ? [{ t: where, w: 40 }] : []), list.map((m) => row(ctx, v, { name: m.name, cells: [{ t: m.value, w: 40, bold: true }, { t: m.rank ?? '', w: 26, color: m.good ? C.green : T.dim }] })), 0),
    ...table(head(ctx, 'Passing', cols('C-A', 'Yards', 'TD', 'INT')), qbs.filter((q) => q.att).map((q) => line('QB', q.name, [`${q.cmp}-${q.att}`, yds(q.yds), q.td, q.int], q.you))),
    ...table(head(ctx, 'Rushing', cols('Runs', 'Yards', 'TD')), [...(t.run ?? []).slice(0, 3).map((q) => line(q.pos, q.name, [q.car, yds(q.yds), q.td])), ...qbs.filter((q) => q.runs).map((q) => line('QB', q.name, [q.runs, yds(q.ryds), q.rtd], q.you))]),
    ...table(head(ctx, 'Receiving', cols('Catches', 'Yards', 'TD')), t.rec.slice(0, 8).map((q) => line(q.pos, q.name, [q.rec, yds(q.yds), q.td]))),
    ...table(head(ctx, 'Defense', cols('Tackles', 'Sacks', 'INT')), t.def.slice(0, 12).map((q) => line(q.pos, q.name, [q.tkl, q.sacks, q.int]))),
  ];
}
