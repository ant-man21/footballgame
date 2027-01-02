// A set of pages the finger walks through (the high school career, the college career). Each page is drawn from
// top to bottom and says on the way what can be touched: on(). A touch counts when the finger lifts; a drag scrolls.
import { C } from '../config';
import type { Vec } from '../util';
import type { View } from '../view';
import { type CareerPlayer, type Focus, RATING_NAMES, abilityOf, hasAbility } from '../career/player';
import { type Player, type Pos, type RatingKey, type Roster } from '../ratings';
import { type Choice, ROW, SIDE, Scroll, type Cell, type Line, choiceRows, drawChoices, drawNav, drawTabs, frame, heading, listLine, navBar, prose, tabRow, title } from './pages';
import { type Rect, T, button, fill, go, hit, meter, rect, rule, slant } from './kit';
import { write } from '../type';
import { P, caption } from './paper';
import { nice, say } from './words';

type Ctx = CanvasRenderingContext2D;
/** A piece of a page: how high it is and how it's drawn (top: it's the first thing in its column). head: never the last thing in a column. */
export interface Block { h: number; draw(x: number, y: number, w: number, top: boolean): void; head?: boolean; gap?: boolean; turn?: boolean } // (turn: the next column starts here, if there is one)
/** A picture for the room that's left under a list. */
export interface Filler { draw(r: Rect): void; text: string }

export abstract class Book {
  protected spots: { id: string; r: Rect; act: () => void }[] = [];
  private window: Rect | null = null;
  private pressed: string | null = null;
  readonly scroll = new Scroll();
  private shown = '';
  flash: { text: string; color: string; until: number } | null = null;
  /** The page that's open is the newspaper (press.ts sets it). */
  paper = false;

  /** Draws the page that's open. */
  protected abstract page(ctx: Ctx, v: View): void;
  /** Which page (and tab) it is: another one starts at its top. */
  protected abstract where(): string;

  render(ctx: Ctx, v: View): void {
    const at = this.where();
    if (at !== this.shown) { this.shown = at; this.scroll.reset(); this.pressed = null; }
    this.spots = [];
    this.window = null;
    this.paper = false;
    this.page(ctx, v);
    const p = this.pressed && !this.scroll.moved ? this.spots.find((s) => s.id === this.pressed) : null;
    if (p) { if (this.paper && !/^nav/.test(p.id)) fill(ctx, p.r, 'rgba(31,28,26,0.14)'); else slant(ctx, p.r, 'rgba(255,255,255,0.1)', Math.min(3, p.r.h * 0.1)); }
  }
  /** Touching here does this. */
  on(id: string, r: Rect, act: () => void): Rect {
    const w = this.window, q = w ? rect(r.x, Math.max(r.y, w.y), r.w, Math.min(r.y + r.h, w.y + w.h) - Math.max(r.y, w.y)) : r;
    if (q.h > 2) this.spots.push({ id, r: q, act });
    return r;
  }
  private find(p: Vec) { for (let i = this.spots.length - 1; i >= 0; i--) if (hit(this.spots[i].r, p)) return this.spots[i]; return null; }
  down(p: Vec): void { this.scroll.down(p); this.pressed = this.find(p)?.id ?? null; }
  move(p: Vec): void { this.scroll.move(p); }
  up(p: Vec, v: View): void {
    const was = this.pressed;
    this.scroll.up();
    this.pressed = null;
    if (was && !this.scroll.moved && this.where() === this.shown && this.find(p)?.id === was) this.tap(p, v); // (the finger went down and up on the same thing, on this page: never the end of a touch that opened it)
  }
  /** A touch at p (tests call it straight away: the page is drawn first if it's another one by now). */
  tap(p: Vec, v: View): void {
    if (this.where() !== this.shown) this.measure(v);
    this.find(p)?.act();
  }
  private measure(v: View): void { this.render(document.createElement('canvas').getContext('2d')!, v); }
  /** Tests: where something is on the page that's open. */
  spot(id: string, v: View): Rect | null { this.measure(v); return this.spots.find((s) => s.id === id)?.r ?? null; }
  press(id: string, v: View): boolean { this.measure(v); const s = this.spots.find((q) => q.id === id); s?.act(); return !!s; }

  // ---------- parts ----------
  button(ctx: Ctx, id: string, r: Rect, text: string, act: () => void, color?: string, solid?: string): void { button(ctx, this.on(id, r, act), text, color, solid); }
  go(ctx: Ctx, id: string, r: Rect, text: string, act: () => void): void { go(ctx, this.on(id, r, act), text); }
  /** The title with a way back at its left. */
  back(ctx: Ctx, v: View, text: string, act: () => void, right = ''): void {
    const F = frame(v), size = v.landscape ? 9 : 10.5;
    ctx.strokeStyle = T.dim; ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(SIDE + 4, F.title + size / 2 - 3.6); ctx.lineTo(SIDE, F.title + size / 2); ctx.lineTo(SIDE + 4, F.title + size / 2 + 3.6); ctx.stroke();
    write(ctx, text, SIDE + 11, F.title, { size, face: 'show', max: v.w - 2 * SIDE - 60 });
    if (right) write(ctx, right, v.w - SIDE, F.title + size - 5.4, { size: 5.4, color: T.dim, align: 'right' });
    this.on('back', rect(0, 0, 90, F.title + size + 6), act);
  }
  /** Title and tabs. */
  tabs(ctx: Ctx, v: View, text: string, names: readonly string[], on: number, pick: (i: number) => void, right = '', live?: (i: number) => boolean): void {
    title(ctx, v, text, v.landscape ? '' : right);
    drawTabs(ctx, v, names, on, live);
    tabRow(v, names).forEach((r, i) => this.on(`tab${i}`, rect(r.x - 3, r.y - 4, r.w + 6, r.h + 7), () => { if (!live || live(i)) pick(i); }));
  }
  nav(ctx: Ctx, v: View, names: readonly string[], on: number, pick: (i: number) => void, dots?: (string | undefined)[]): void {
    drawNav(ctx, v, names, on, dots);
    navBar(v, names.length).forEach((r, i) => this.on(`nav${i}`, r, () => pick(i)));
  }
  /** The part of the page that scrolls, made of blocks: one under the other, in two columns when the phone is sideways. */
  flow(ctx: Ctx, v: View, win: Rect, blocks: Block[], fill: Filler | null = null, cols = v.landscape ? 2 : 1, x0 = SIDE, room = v.w - 2 * SIDE): void {
    this.scroll.show(ctx, v, win, (top) => {
      this.window = win;
      const total = blocks.reduce((a, b) => a + b.h, 0), gap = 20, w = (room - (cols - 1) * gap) / cols;
      let col = 0, y = 2, high = 0;
      const turns = cols > 1 && blocks.some((b) => b.turn);
      blocks.forEach((b, i) => {
        if (b.gap && y === 2) return; // (nothing above a column's first line)
        if (turns ? b.turn && col < cols - 1 : col < cols - 1 && y > 2 && !b.gap && (y + b.h / 2 > total / cols + 1 || (b.head && y + b.h + (blocks[i + 1]?.h ?? 0) > total / cols + 4))) { col++; y = 2; }
        const at = top + y;
        if (at < win.y + win.h && at + b.h > win.y) b.draw(x0 + col * (w + gap), at, w, y === 2 && (col > 0 || this.scroll.y < 1));
        y += b.h;
        high = Math.max(high, y);
      });
      this.window = null;
      if (fill && high <= win.h) { // (the last column, or the one nothing came to)
        if (col < cols - 1) { col++; y = 2; }
        const at = y > 2 ? y + 7 : y + 2, h = Math.min(win.h - at - 12, w * 0.68), x = x0 + col * (w + gap);
        if (h > 34) { fill.draw(rect(x, top + at, w, h)); caption(ctx, fill.text, x, top + at + h + 3.2, w); }
      }
      return high + 6;
    }, this.paper ? P.pale : undefined);
  }
  /** < value > rows: what each arrow does. */
  protected choices(ctx: Ctx, v: View, list: Choice[], top: number, step: (id: string, dir: 1 | -1) => void, cols?: number): void {
    drawChoices(ctx, v, list, top, cols);
    choiceRows(v, list.length, top, cols).forEach(({ left, right }, i) => { this.on(`${list[i].id}-`, left, () => step(list[i].id, -1)); this.on(`${list[i].id}+`, right, () => step(list[i].id, 1)); });
  }
  /** What the last touch came to. */
  protected note(ctx: Ctx, x: number, y: number, w: number, n: { text: string; color: string; until: number } | null): void {
    if (n && performance.now() < n.until) write(ctx, n.text, x, y, { size: 5, color: n.color, max: w });
  }
  /** The window for a page's list. */
  body(v: View, bottomBar = true): Rect { const F = frame(v, bottomBar); return rect(0, F.top, v.w, F.bottom - F.top); }
}

// ---------- pieces that both careers use ----------
export const space = (h: number): Block => ({ h, gap: true, draw: () => undefined });
/** Blocks that stay in one column: a table with its heading. */
export const together = (list: Block[]): Block => ({ h: list.reduce((a, b) => a + b.h, 0), draw: (x, y, w, top) => { list.forEach((b, i) => { b.draw(x, y, w, top && !i); y += b.h; }); } });
export const head = (ctx: Ctx, text: string, cols?: Cell[]): Block => ({ h: 13, head: true, draw: (x, y, w) => { heading(ctx, x, y, w, text, cols); } });
export const row = (ctx: Ctx, v: View, l: Line): Block => ({ h: ROW(v), draw: (x, y, w) => listLine(ctx, x, y, w, ROW(v), l) });
export const para = (ctx: Ctx, text: string, w: number, color = T.dim, size = 5): Block => { // (measured once to know how high it is)
  const c = document.createElement('canvas').getContext('2d')!, h = prose(c, text, 0, 0, w, { size });
  return { h: h + 3, draw: (x, y) => { prose(ctx, text, x, y, w, { size, color }); } };
};
export const colW = (v: View) => (v.landscape ? (v.w - 2 * SIDE - 20) / 2 : v.w - 2 * SIDE);
/** How good a rating is for the level he plays at. */
const ovrColor = (n: number) => (n >= 85 ? C.green : n >= 78 ? C.white : T.dim);


const LONG: Partial<Record<RatingKey, string>> = { acc: 'Accuracy', arm: 'Arm', dec: 'Reads', spd: 'Speed', elu: 'Elusiveness' };
/** Your ratings in a column w wide; touching one trains it between games. */
const DOES: Partial<Record<RatingKey, string>> = { acc: 'Throws land closer to where you aim', arm: 'Faster throws, and farther', dec: 'Steady when the rush gets close, fewer picks', spd: 'How fast you run', elu: 'Breaks more tackles' };
export function ratingBlocks(book: Book, ctx: Ctx, v: View, p: CareerPlayer, focus: Focus, train: (f: Focus) => void, w: number): Block[] {
  const ab = abilityOf(p), got = hasAbility(p), tall = !v.landscape, step = tall ? 27 : 18;
  return [
    para(ctx, 'Touch a rating to train it between games.', w, T.faint, 4.6), ...(tall ? [space(2)] : []),
    ...(['acc', 'arm', 'dec', 'spd', 'elu'] as const).map((k): Block => {
      const f: Focus = k === 'elu' ? 'spd' : k, on = focus === f;
      return { h: step, draw: (x, y, rw) => {
        book.on(`train-${k}`, rect(x - 5, y, rw + 10, step), () => train(f));
        if (on) fill(ctx, rect(x - 5, y, rw + 10, step - 1), T.raise);
        write(ctx, LONG[k]!, x, y + 4, { size: 5.6, face: on ? 'bold' : 'body' });
        if (tall) write(ctx, DOES[k]!, x, y + 12.6, { size: 4.5, color: T.faint });
        if (on) write(ctx, 'Training', x + rw - 22, y + 4.6, { size: 4.6, color: T.accent, align: 'right' });
        write(ctx, `${p.r[k]}`, x + rw, y + 2.6, { size: 7.6, face: 'show', align: 'right' });
        meter(ctx, rect(x, y + (tall ? 20.5 : 13), rw, 1.6), ((p.r[k] - 40) / 59) * 100, on ? T.accent : T.dim);
      } };
    }),
    space(7),
    head(ctx, 'Ability'),
    { h: 13, draw: (x, y, rw) => {
      write(ctx, nice(ab.name), x, y + 3, { size: 6.4, face: 'bold', color: got ? C.green : C.white });
      write(ctx, got ? 'Unlocked' : `${LONG[ab.key] ?? RATING_NAMES[ab.key]} ${p.r[ab.key]} of ${ab.at}`, x + rw, y + 4, { color: got ? C.green : T.dim, align: 'right' });
    } },
    para(ctx, `${say(ab.note)}.`, w, T.faint),
  ];
}

const KEYS: Record<Pos, RatingKey[]> = {
  QB: ['acc', 'arm', 'dec'], WR: ['spd', 'hnd', 'rte'], TE: ['hnd', 'blk', 'rte'], RB: ['spd', 'elu', 'hnd'],
  OL: ['blk'], DL: ['rsh', 'tkl', 'spd'], LB: ['tkl', 'cov', 'spd'], CB: ['cov', 'spd', 'bsk'], S: ['cov', 'tkl', 'bsk'], NB: ['cov', 'spd', 'bsk'],
};
const SKILL: Record<RatingKey, string> = { spd: 'speed', hnd: 'hands', rte: 'routes', blk: 'block', elu: 'elusive', acc: 'accuracy', arm: 'arm', dec: 'reads', rsh: 'rush', cov: 'cover', bsk: 'ball', tkl: 'tackle' };
/** The players, offense and defense. */
export function rosterBlocks(ctx: Ctx, v: View, team: Roster, me?: string): Block[] {
  const off: Pos[] = ['QB', 'WR', 'TE', 'RB', 'OL'], tier = team.tier ?? 0;
  const line = (p: Player): Block => row(ctx, v, {
    lead: p.pos, name: nice(p.name), note: KEYS[p.pos].slice(0, v.landscape ? 2 : 3).map((k) => `${SKILL[k]} ${p.r[k]}`).join('  '),
    cells: [{ t: `${p.ovr}`, w: 14, color: ovrColor(p.ovr - tier), bold: true }], mine: !!me && p.name === me,
  });
  return [
    head(ctx, 'Offense', [{ t: 'Overall', w: 20 }]), ...team.players.filter((p) => off.includes(p.pos)).map(line),
    space(8), head(ctx, 'Defense', [{ t: 'Overall', w: 20 }]), ...team.players.filter((p) => !off.includes(p.pos)).map(line),
  ];
}
/** A row of a menu: its name, something small beside it, an arrow. lead: room before the name (for a helmet). */
export function menuRow(book: Book, ctx: Ctx, id: string, r: Rect, text: string, note: string, act: () => void, color: string = C.white, lead = 0): void {
  book.on(id, r, act);
  const nw = lead + write(ctx, text, r.x + lead, r.y + r.h / 2 - 3, { size: 6, face: 'bold', color, max: r.w - lead - 50 });
  write(ctx, note, r.x + r.w - 10, r.y + r.h / 2 - 2.3, { size: 4.6, color: T.faint, align: 'right', max: r.w - nw - 16 });
  ctx.strokeStyle = T.faint; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(r.x + r.w - 4, r.y + r.h / 2 - 2.4); ctx.lineTo(r.x + r.w - 1.6, r.y + r.h / 2); ctx.lineTo(r.x + r.w - 4, r.y + r.h / 2 + 2.4); ctx.stroke();
  rule(ctx, r.x, r.y + r.h - 0.5, r.w);
}
export { nice, say };
