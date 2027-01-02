// The paper: news, schedules, standings, rankings and stats, the story of your game the morning after, and the ends of a
// season. Its pages have a folio line, a title with its tabs, tables in small print and stories in columns; what it's
// printed with (ink, rules, headlines, halftone photos) is in paper.ts, what it writes in stories.ts.
import type { TeamStats } from '../drive';
import type { View } from '../view';
import { letterGrade } from '../career/player';
import { type TeamLines, yds } from '../career/news';
import type { RatingKey } from '../ratings';
import type { Photo } from '../photo';
import { type TextOptions, lines, widthOf } from '../type';
import { type Rect, HELMET_W, fill, helmet, rect } from './kit';
import { P, ad, caption, kicker, newsprint, double, drawLines, fitHead, headline, leaders, notice, photo, print, setStory, story, storyHeight, thick, thin, upright } from './paper';
import { type Figure, figure } from './portrait';
import type { Story } from './stories';
import { type Block, type Book, colW, space } from './book';
import { SIDE, bottomButton, frame as plain } from './pages';
import { nice, say } from './words';

type Ctx = CanvasRenderingContext2D;
type Two = [string, string];

// ---------- the frame of a page ----------
/** What's printed at the top of every page: the paper, the day, the section. Set by the career before it draws a page. */
export const masthead = { paper: 'Foot Ball', day: '' };
/** Where things go: the line at the top, the title, the tabs, what the page is about (bar = false: no bar at the bottom). */
export function frame(v: View, bottomBar = true): { folio: number; title: number; tabs: number; top: number; bottom: number } {
  const bottom = plain(v, bottomBar).bottom;
  return v.landscape ? { folio: 3.5, title: 13.2, tabs: 12.5, top: 26, bottom } : { folio: 4, title: 16, tabs: 35, top: 49, bottom };
}
/** The window for a page's list. */
export function body(v: View, bottomBar = true): Rect { const F = frame(v, bottomBar); return rect(0, F.top, v.w, F.bottom - F.top); }
/** A page of the paper: newsprint, in the school's second colour. */
export function sheet(book: Book, ctx: Ctx, v: View): void { book.paper = true; newsprint(ctx, v); }
/** The line over every page: its number, the paper's name, the day. */
export function folio(ctx: Ctx, v: View, page: string): void {
  const y = frame(v).folio, w = v.w - 2 * SIDE;
  print(ctx, page, SIDE, y, { size: 4, face: 'agateb' });
  print(ctx, masthead.paper, v.w / 2, y - 0.4, { size: 4.6, face: 'plate', align: 'center' });
  print(ctx, masthead.day, v.w - SIDE, y, { size: 3.8, face: 'agate', align: 'right' });
  thin(ctx, SIDE, y + 7, w);
}
/** Folio and title; returns nothing: what follows starts at frame().top (or .tabs without tabs). */
export function title(ctx: Ctx, v: View, text: string, right = '', page = ''): void {
  const F = frame(v), size = v.landscape ? 8.6 : 13;
  folio(ctx, v, page);
  const w = right ? print(ctx, right, v.w - SIDE, F.title + size - 4.6, { size: 4.6, face: 'ital', align: 'right', max: v.w * 0.5 }) + 8 : 0;
  headline(ctx, fitHead(text, (v.landscape ? 120 : v.w - 2 * SIDE) - w, size, 1), SIDE, F.title);
}
/** The tabs under a title (beside it when the phone is sideways). */
export function tabRow(v: View, names: readonly string[]): Rect[] {
  const F = frame(v), ws = names.map((n) => widthOf(n, { size: 4.6, face: 'agateb' }) + 9), all = ws.reduce((a, b) => a + b, 0), room = v.landscape ? v.w - 140 : v.w - 2 * SIDE, k = Math.min(1, room / all);
  let x = v.landscape ? v.w - SIDE - all * k : SIDE;
  return ws.map((w) => { const r = rect(x, F.tabs, w * k, 12); x += w * k; return r; });
}
export function drawTabs(ctx: Ctx, v: View, names: readonly string[], on: number, live: (i: number) => boolean = () => true): void {
  const F = frame(v);
  tabRow(v, names).forEach((r, i) => {
    if (i === on) fill(ctx, r, P.ink); else if (i && i - 1 !== on) upright(ctx, r.x, r.y + 2.5, r.h - 5);
    print(ctx, names[i], r.x + r.w / 2, r.y + 3.7, { size: 4.6, face: 'agateb', align: 'center', max: r.w - 2, color: i === on ? P.paper : live(i) ? P.ink : P.pale });
  });
  thick(ctx, SIDE, F.tabs + 12, v.w - 2 * SIDE);
}
/** Title and tabs (plate: the paper's own name in place of a title). */
export function tabs(book: Book, ctx: Ctx, v: View, text: string, names: readonly string[], on: number, pick: (i: number) => void, right = '', page = ''): void {
  if (text) title(ctx, v, text, v.landscape ? '' : right, page); else plate(ctx, v, right);
  drawTabs(ctx, v, names, on);
  tabRow(v, names).forEach((r, i) => book.on(`tab${i}`, rect(r.x, r.y - 5, r.w, r.h + 9), () => pick(i)));
}
/** The paper's name over its first page, the day and the price under it. */
function plate(ctx: Ctx, v: View, right: string): void {
  const w = v.w - 2 * SIDE, land = v.landscape, f = fitHead(masthead.paper, land ? 128 : w, land ? 12 : 16, 1, 'plate');
  if (land) { headline(ctx, f, SIDE, 5 + (12 - f.size) / 2); print(ctx, masthead.day, v.w - SIDE, 3.5, { size: 3.8, face: 'agate', align: 'right' }); return; }
  headline(ctx, f, SIDE, 5 + (16 - f.size) / 2, { align: 'center', w });
  print(ctx, masthead.day, SIDE, 27.6, { size: 3.9, face: 'agate' });
  print(ctx, right, v.w - SIDE, 27.6, { size: 3.9, face: 'agateb', align: 'right', color: P.spot, max: w * 0.6 });
}
/** The way on, at the foot of a page. */
export function go(book: Book, ctx: Ctx, id: string, r: Rect, text: string, act: () => void): void { ad(ctx, book.on(id, r, act), text); }
export function button(book: Book, ctx: Ctx, id: string, r: Rect, text: string, act: () => void, o?: { color?: string; picked?: boolean; size?: number }): void { notice(ctx, book.on(id, r, act), text, o); }
/** The title with a way back at its left. */
export function back(book: Book, ctx: Ctx, v: View, text: string, act: () => void, right = ''): void {
  const F = frame(v), size = v.landscape ? 10 : 13;
  folio(ctx, v, '');
  ctx.fillStyle = P.ink; ctx.beginPath(); ctx.moveTo(SIDE, F.title + size / 2); ctx.lineTo(SIDE + 5, F.title + size / 2 - 4); ctx.lineTo(SIDE + 5, F.title + size / 2 + 4); ctx.fill();
  const w = right ? print(ctx, right, v.w - SIDE, F.title + size - 4.6, { size: 4.6, face: 'ital', align: 'right', max: v.w * 0.45 }) + 8 : 0;
  headline(ctx, fitHead(text, v.w - 2 * SIDE - w - 11, size, 1), SIDE + 10, F.title);
  book.on('back', rect(0, 0, 90, F.title + size + 8), act);
}

// ---------- the first page ----------
export interface Lead { over: string; story: Story; photo: (r: Rect) => void; caption: string }
/** The big story: what it's about, its headline, a photo, the text. */
export function lead(ctx: Ctx, v: View, l: Lead): Block[] {
  const w = colW(v), land = v.landscape, H = fitHead(l.story.head, w, land ? 15 : 20, 3), D = fitHead(l.story.deck, w, 5.4, 2, 'ital'), ph = Math.round(w * (land ? 0.5 : 0.56));
  return [
    { h: H.h + D.h + 22, draw: (x, y) => { kicker(ctx, l.over, x, y + 3, { max: w }); headline(ctx, D, x, headline(ctx, H, x, y + 10.5) + 7, { color: P.soft }); } },
    { h: ph + 13, draw: (x, y) => { l.photo(rect(x, y, w, ph)); caption(ctx, l.caption, x, y + ph + 3.2, w); } },
    { h: storyHeight(l.story.paras, w, land ? 1 : 2) + 5, draw: (x, y) => { story(ctx, l.story.paras, x, y + 1, w, land ? 1 : 2); } },
  ];
}

// ---------- the paper on the sideline ----------
/** The folded paper, lying a little crooked: its name, the headline, a photo. (x, y): its middle. */
export function folded(ctx: Ctx, x: number, y: number, w: number, h: number, turn: number, name: string, head: string, pic: (r: Rect) => void): void {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(turn);
  const r = rect(-w / 2, -h / 2, w, h), paper = (d: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(r.x + d * 0.8, r.y + d, w, h); };
  ctx.shadowColor = 'rgba(8,8,14,0.55)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6; paper(1.6, '#a7a296'); ctx.shadowColor = 'transparent'; // (the pages inside)
  paper(0.8, '#c2bdb0'); paper(0, P.paper);
  const in_ = w - 9, plateName = fitHead(name, in_, h * 0.13, 1, 'plate', 3);
  headline(ctx, plateName, r.x + 4.5, r.y + 4 + (h * 0.13 - plateName.size) / 2, { align: 'center', w: in_ });
  let at = r.y + h * 0.13 + 7;
  double(ctx, r.x + 4.5, at, in_); at += 5;
  const H = fitHead(head, in_, h * 0.18, 2), end = headline(ctx, H, r.x + 4.5, at) + 3.5, room = r.y + h - 3.5 - end, pw = in_ * 0.56;
  if (room > 9) {
    pic(rect(r.x + 4.5, end, pw, room));
    ctx.fillStyle = P.pale; // (too small to read: lines)
    for (let i = 0; i * 2.3 < room - 1; i++) ctx.fillRect(r.x + 4.5 + pw + 3, end + 0.5 + i * 2.3, (in_ - pw - 3) * (i % 7 === 6 ? 0.55 : 0.94 + 0.06 * ((i * 7) % 3 - 1)), 0.8);
  }
  const fold = ctx.createLinearGradient(0, r.y + h - h * 0.16, 0, r.y + h); fold.addColorStop(0, 'rgba(40,32,20,0)'); fold.addColorStop(1, 'rgba(40,32,20,0.2)'); // (where it's folded)
  ctx.fillStyle = fold; ctx.fillRect(r.x, r.y + h * 0.84, w, h * 0.16);
  ctx.restore();
}

// ---------- tables ----------
export const ROW = (v: View) => (v.landscape ? 9.8 : 11);
export interface Cell { t: string; w: number; color?: string; bold?: boolean }
export interface Line { lead?: string; name: string; note?: string; cells?: Cell[]; mine?: boolean; quiet?: boolean; color?: string; bold?: boolean }
export const HEAD = 15;
/** A heading over a table, with the names of its columns. */
export function heading(ctx: Ctx, x: number, y: number, w: number, text: string, cols: Cell[] = [], ruled = true): void {
  if (ruled) thick(ctx, x, y, w);
  print(ctx, text, x, y + 3.8, { size: 6.4, face: 'head', max: w - cols.reduce((a, c) => a + c.w, 0) - 4 });
  let r = x + w;
  for (const c of [...cols].reverse()) { print(ctx, c.t, r, y + 6.2, { size: 3.6, face: 'agate', color: P.soft, align: 'right' }); r -= c.w; }
  thin(ctx, x, y + 12.6, w, P.hair);
}
/** One line of a table, in small print: a number or a week, a name, and its columns from the right. Yours is bold, on grey. */
export function listLine(ctx: Ctx, x: number, y: number, w: number, h: number, l: Line): void {
  if (l.mine) fill(ctx, rect(x - 3, y, w + 6, h), P.tint);
  const color = l.color ?? (l.quiet ? P.soft : P.ink), size = 4.7, ty = y + (h - size) / 2, strong = l.mine || l.bold, face = strong ? 'agateb' as const : 'agate' as const;
  let at = x, right = x + w;
  if (l.lead !== undefined) { print(ctx, l.lead, x + 9, ty, { size, face, color: l.mine ? P.ink : P.soft, align: 'right' }); at += 13; }
  for (const c of [...(l.cells ?? [])].reverse()) { print(ctx, c.t, right, ty, { size, color: c.color ?? color, align: 'right', face: c.bold ? 'agateb' : face }); right -= c.w; }
  const nw = print(ctx, l.name, at, ty, { size, color, face, max: right - at - 3 });
  if (l.note) print(ctx, l.note, at + nw + 4, ty + 0.4, { size: 4.2, face: 'ital', color: P.soft, max: right - at - nw - 7 });
}
/** Lines of reading text; returns where it ends. */
export function prose(ctx: Ctx, text: string, x: number, y: number, w: number, o: TextOptions & { gap?: number } = {}): number {
  const size = o.size ?? 4.7, face = o.face ?? 'text';
  for (const t of lines(text, w, { size, face })) { print(ctx, t, o.align === 'center' ? x + w / 2 : x, y, { ...o, face, size, max: undefined }); y += size * (o.gap ?? 1.6); }
  return y;
}
/** Numbers in a row, each with its name under it and a thin line between them. */
export function figures(ctx: Ctx, x: number, y: number, w: number, list: [string, string][], size = 9): number {
  const cw = w / list.length;
  list.forEach(([n, t], i) => { const mid = x + cw * (i + 0.5); print(ctx, n, mid, y, { size, face: 'head', align: 'center', max: cw - 3 }); print(ctx, t, mid, y + size + 3, { size: 3.7, face: 'agate', color: P.soft, align: 'center', max: cw - 2 }); if (i) upright(ctx, x + cw * i, y, size + 7); });
  return y + size + 13;
}
/** A table of two columns with dots between them: "Yards ..... 1,204". */
export function facts(ctx: Ctx, x: number, y: number, w: number, list: [string, string][], gap = 8): number {
  for (const [a, b] of list) { const size = 4.3, p = print(ctx, a, x, y, { size, face: 'agate' }), q = print(ctx, b, x + w, y, { size, face: 'agateb', align: 'right', max: w - p - 4 }); leaders(ctx, x + p, x + w - q, y + size - 0.6); y += gap; }
  return y;
}

// ---------- photos ----------
/** The stands behind somebody, out of focus: a dark bank of people, the lights over it. */
export function stands(g: Ctx, w: number, h: number, colors: Two, seed: number, night = true): void {
  let s = Math.abs(seed * 7919 + 13) % 2147483646 + 1;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, night ? '#23252b' : '#b9c2c9'); sky.addColorStop(0.35, night ? '#3a3d45' : '#d6dadb'); sky.addColorStop(1, '#4a4d52');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const top = h * 0.2, many = Math.round((w * h) / 26);
  g.fillStyle = '#34363d'; g.fillRect(0, top, w, h * 0.56);
  for (let i = 0; i < many; i++) {
    const y = top + r() * h * 0.56, q = 1.1 + ((y - top) / h) * 2.4, a = r();
    g.fillStyle = a < 0.28 ? colors[0] : a < 0.4 ? colors[1] : a < 0.6 ? '#8a8378' : a < 0.75 ? '#c9b8a4' : '#1f2126';
    g.globalAlpha = 0.55; g.beginPath(); g.arc(r() * w, y, q, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  const grass = g.createLinearGradient(0, h * 0.76, 0, h);
  grass.addColorStop(0, '#8b9a76'); grass.addColorStop(0.3, '#64784f'); grass.addColorStop(1, '#3c4a31');
  g.fillStyle = grass; g.fillRect(0, h * 0.76, w, h * 0.24);
  const edge = g.createLinearGradient(0, h * 0.73, 0, h * 0.8); // (the sideline, and the people along it, soft)
  edge.addColorStop(0, 'rgba(30,31,36,0)'); edge.addColorStop(0.45, 'rgba(30,31,36,0.85)'); edge.addColorStop(0.5, 'rgba(226,226,216,0.9)'); edge.addColorStop(0.8, 'rgba(226,226,216,0.8)'); edge.addColorStop(1, 'rgba(226,226,216,0)');
  g.fillStyle = edge; g.fillRect(0, h * 0.73, w, h * 0.07);
  if (night) for (const x of [0.14, 0.86]) { const l = g.createRadialGradient(w * x, h * 0.06, 0, w * x, h * 0.06, h * 0.34); l.addColorStop(0, 'rgba(255,252,236,1)'); l.addColorStop(0.16, 'rgba(255,250,230,0.75)'); l.addColorStop(1, 'rgba(255,250,230,0)'); g.fillStyle = l; g.fillRect(0, 0, w, h); }
}
/** A portrait for the paper: him from the waist up, in front of the stands. */
export function portrait(ctx: Ctx, r: Rect, f: Figure, colors: Two, seed: number, o: { x?: number; big?: number; night?: boolean } = {}): void {
  photo(ctx, r, JSON.stringify([f.look, f.pose, f.yaw, colors, seed, o]), (g, w, h) => {
    stands(g, w, h, colors, seed, o.night);
    const tall = h * (o.big ?? 1.55);
    figure(g, f, w * (o.x ?? 0.5), h * 0.06 + tall, tall);
  }, 0.55);
}

/** A team's helmet on the grass, for a page that has room: it's the story's picture when nobody in it has one. */
export function still(ctx: Ctx, r: Rect, colors: Two, seed: number): void {
  photo(ctx, r, `still${colors.join()}${seed}`, (g, w, h) => {
    stands(g, w, h * 0.92, colors, seed, seed % 2 === 0);
    const size = Math.min(h * 0.62, w * 0.36), x = w * (seed % 3 === 0 ? 0.34 : seed % 3 === 1 ? 0.5 : 0.64) - (size * HELMET_W) / 2, y = h * 0.9 - size;
    g.fillStyle = 'rgba(20,24,16,0.45)'; g.beginPath(); g.ellipse(x + size * 0.58, y + size * 0.93, size * 0.56, size * 0.07, 0, 0, 7); g.fill();
    helmet(g, x, y, size, colors, seed % 2 ? -1 : 1);
  }, 0.55);
}

// ---------- the story after the game ----------
export interface Outcome { over: string; story: Story; us: { name: string; pts: number }; them: { name: string; pts: number }; ot: boolean; photo: (r: Rect) => void; caption: string }
/** The score as the small print has it: both teams, one over the other, in a box. */
export function scoreBox(ctx: Ctx, r: Rect, o: Pick<Outcome, 'us' | 'them' | 'ot'>): void {
  const h = r.h / 2;
  [o.us, o.them].sort((a, b) => b.pts - a.pts).forEach((t, i) => {
    const y = r.y + i * h, won = !i;
    print(ctx, t.name, r.x, y + (h - 6.4) / 2, { size: 6.4, face: 'head', max: r.w - (won && o.ot ? 42 : 26), color: won ? P.ink : P.soft });
    print(ctx, `${t.pts}`, r.x + r.w, y + (h - 9) / 2, { size: 9, face: 'head', align: 'right', color: won ? P.ink : P.soft });
    thin(ctx, r.x, y, r.w, i ? P.hair : P.ink);
  });
  thin(ctx, r.x, r.y + r.h, r.w);
  if (o.ot) print(ctx, 'in overtime', r.x + r.w - 15, r.y + (h - 3.8) / 2 + 0.6, { size: 3.8, face: 'agate', align: 'right', color: P.soft });
}

/** The paper's name across the top of a page, two rules under it; returns where the page starts. */
export function nameplate(ctx: Ctx, v: View, left: string, right = '', size = v.landscape ? 12 : 16): number {
  const w = v.w - 2 * SIDE, f = fitHead(masthead.paper, w, size, 1, 'plate'), y = v.landscape ? 4 : 6, ty = y + size * 1.06 + 4.6;
  headline(ctx, f, SIDE, y + (size - f.size) / 2, { align: 'center', w });
  thin(ctx, SIDE, ty, w); print(ctx, left, SIDE, ty + 3.2, { size: 3.9, face: 'agate' }); print(ctx, right, v.w - SIDE, ty + 3.2, { size: 3.9, face: 'agateb', align: 'right', color: P.spot, max: w * 0.6 });
  double(ctx, SIDE, ty + 10, w);
  return ty + 17;
}
/** "Sept. 5". */
export const dayText = (d: Date): string => `${['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'][d.getMonth()]} ${d.getDate()}`;
export const weekday = (d: Date): string => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()];

// ---------- pieces that both careers use ----------
export const head = (ctx: Ctx, text: string, cols?: Cell[]): Block => ({ h: HEAD, head: true, draw: (x, y, w, top) => { heading(ctx, x, y, w, text, cols, !top); } });
export const row = (ctx: Ctx, v: View, l: Line): Block => ({ h: ROW(v), draw: (x, y, w) => listLine(ctx, x, y, w, ROW(v), l) });
/** A paragraph of a story (w: how wide the column is). */
export const para = (ctx: Ctx, text: string, w: number, color: string = P.ink, size = 4.6): Block => {
  const list = setStory([text], w, size), h = list.length * size * 1.6;
  return { h: h + 3, draw: (x, y) => { if (color === P.ink) drawLines(ctx, list, x, y + 1, size, size * 1.6); else prose(ctx, text, x, y + 1, w, { size, color }); } };
};
/** Small slanted writing: what something means, where there's nothing yet. */
export const aside = (ctx: Ctx, text: string, w: number): Block => { const n = setStory([text], w, 4.4).length; return { h: n * 7 + 3, draw: (x, y) => { prose(ctx, text, x, y + 1, w, { size: 4.4, face: 'ital', color: P.soft }); } }; };
/** A small story at the end of a page: its headline, then the text in two columns (one, sideways). */
export const feature = (ctx: Ctx, v: View, text: string, paras: string[]): Block[] => {
  const w = colW(v), n = v.landscape ? 1 : 2, H = fitHead(text, w, 10, 2);
  return [{ h: H.h + 12 + storyHeight(paras, w, n), draw: (x, y, _w, top) => { if (!top) thin(ctx, x, y, w); story(ctx, paras, x, headline(ctx, H, x, y + 5) + 6, w, n); } }];
};
/** A line of a table with dots: "Yards ..... 1,204". */
export const fact = (ctx: Ctx, a: string, b: string): Block => ({ h: 9.4, draw: (x, y, w) => { const p = print(ctx, a, x, y + 2, { size: 4.7, face: 'agate' }), q = print(ctx, b, x + w, y + 2, { size: 4.7, face: 'agateb', align: 'right', max: w - p - 6 }); leaders(ctx, x + p, x + w - q, y + 6.2); } });
/** A game with a name: the name and where it is, then who plays or who won under it. Yours is on grey. */
export const event = (ctx: Ctx, name: string, where: string, text: string, mine = false): Block => ({ h: 17.5, draw: (x, y, w) => {
  if (mine) fill(ctx, rect(x - 3, y, w + 6, 16.5), P.tint);
  const q = print(ctx, where, x + w, y + 3, { size: 4, face: 'agate', color: P.soft, align: 'right' });
  print(ctx, name, x, y + 2.6, { size: 4.7, face: 'agateb', max: w - q - 6 });
  print(ctx, text, x, y + 9.6, { size: 4.7, face: 'agate', max: w });
} });
/** How far a team moved in a ranking (out: how long the ranking is). */
export function moveCell(was: number, now: number, out: number): Cell { const d = was - now; return was < 1 || was > out ? { t: 'new', w: 17, color: P.spot } : { t: d > 0 ? `+${d}` : d < 0 ? `\u2013${-d}` : '', w: 17, color: P.soft }; }
/** "W 35-14": a win is what stands out. */
export const score = (us: number, them: number, ot = false, w = 40): Cell => ({ t: `${us > them ? 'W' : 'L'} ${us}-${them}${ot ? ' OT' : ''}`, w, bold: us > them, color: us > them ? P.ink : P.soft });

export const passLine = (s: TeamStats) => `${s.cmp}-${s.att}-${s.int}, ${yds(s.yards)} yds, ${s.tds} TD`;
export const runLine = (s: TeamStats) => (s.rush ? `${s.rush} runs, ${yds(s.ryds ?? 0)} yds${s.rtd ? `, ${s.rtd} TD` : ''}` : '');

const RATING: Partial<Record<RatingKey, string>> = { acc: 'accuracy', arm: 'arm', dec: 'reads', spd: 'speed', elu: 'elusiveness' };
export interface LogRow { lead: string; name: string; home: boolean; us: number; them: number; line: TeamStats | null; grade: number | null }
/** This season: the totals, then game by game. */
export function gameBlocks(ctx: Ctx, v: View, total: TeamStats, rating: string, log: LogRow[]): Block[] {
  const w = colW(v), run = runLine(total);
  if (!log.length) return [aside(ctx, 'No games yet.', w)];
  return [
    { h: 26, draw: (x, y, rw) => { figures(ctx, x, y + 2, rw, [[yds(total.yards), 'Yards'], [`${total.tds}`, 'TD'], [`${total.int}`, 'INT'], [total.att ? `${Math.round((100 * total.cmp) / total.att)}%` : '\u2013', 'Complete'], [total.att ? rating : '\u2013', 'Rating']], 10); } },
    ...(run ? [fact(ctx, 'On the ground', run)] : []),
    space(5), head(ctx, 'Game by game', [{ t: 'Score', w: 36 }, { t: 'Grade', w: 18 }]),
    ...log.map((l): Block => ({ h: 19, draw: (x, y, rw) => {
      listLine(ctx, x, y, rw, 11, { lead: l.lead, name: `${l.home ? '' : 'at '}${l.name}`, bold: l.us > l.them, cells: [score(l.us, l.them, false, 36), { t: l.grade !== null ? letterGrade(l.grade) : '', w: 18, bold: true }] });
      print(ctx, l.line ? [passLine(l.line), runLine(l.line)].filter(Boolean).join('; ') : 'Did not play', x + 13, y + 10.6, { size: 4.1, face: 'agate', color: P.soft, max: rw - 13 });
    } })),
  ];
}

/** What your teammates have done this season. */
export function teamStatBlocks(ctx: Ctx, v: View, t: TeamLines): Block[] {
  if (!t.rec.length && !t.def.length) return [aside(ctx, 'No games yet.', colW(v))];
  const cols = (a: string, b: string, c: string): Cell[] => [{ t: a, w: 22 }, { t: b, w: 24 }, { t: c, w: 18 }];
  const line = (pos: string, name: string, n: (string | number)[], hi: boolean) => row(ctx, v, { lead: pos, name: nice(name), cells: cols(`${n[0]}`, `${n[1]}`, `${n[2]}`), bold: hi });
  return [
    ...(t.run?.length ? [head(ctx, 'Rushing', cols('Runs', 'Yards', 'TD')), ...t.run.slice(0, 2).map((q, i) => line(q.pos, q.name, [q.car, yds(q.yds), q.td], !i)), space(6)] : []),
    head(ctx, 'Receiving', cols('Catches', 'Yards', 'TD')), ...t.rec.slice(0, 8).map((q, i) => line(q.pos, q.name, [q.rec, yds(q.yds), q.td], !i)), space(6),
    head(ctx, 'Defense', cols('Tackles', 'Sacks', 'INT')), ...t.def.slice(0, 11).map((q, i) => line(q.pos, q.name, [q.tkl, q.sacks, q.int], !i)),
  ];
}
// ---------- the paper the morning after ----------
/** A photo from the field (photo.ts), printed: the whole width of it, the middle of its height. */
export const gamePhoto = (ctx: Ctx, r: Rect, p: Photo): void => photo(ctx, r, `game${p.id}`, (g, w, h) => {
  const k = Math.max(w / p.c.width, h / p.c.height), pw = p.c.width * k, ph = p.c.height * k;
  g.imageSmoothingEnabled = false;
  g.drawImage(p.c, (w - pw) / 2, (h - ph) * 0.55, pw, ph);
}, 0.5);
/** What's under it: the quarterback's name goes where the @ is. */
export const photoText = (p: Photo, qb: string): string => p.what.replace('@', qb).replace(/\|(.*?)\|/, (_, n: string) => nice(n));
export interface Morning {
  left: string; right: string; story: Story; us: { name: string; pts: number }; them: { name: string; pts: number }; ot: boolean;
  photo: (r: Rect) => void; under: string;
  report: { label: string; grade: number | null; line: TeamStats; keys: { text: string; ok: boolean }[] } | null; // null: you didn't play
  battle: [number, number] | null; gains: Partial<Record<RatingKey, number>>; potg: string | null;
  about: string; news: string[]; // about you
  elsewhere: { name: string; items: string[] }; scores: { name: string; list: { win: string; lose: string; a: number; b: number; ot: boolean }[] };
}
/** The story of your game, the score, your grades, the other results. */
export function morningPage(book: Book, ctx: Ctx, v: View, m: Morning, next: () => void): void {
  const y0 = nameplate(ctx, v, m.left, m.right), land = v.landscape, w = v.w - 2 * SIDE, pw = land ? Math.round(w * 0.4) : w, x0 = land ? SIDE + pw + 14 : SIDE, cw = land ? w - pw - 14 : w;
  const B = land ? rect(x0, v.h - 25, cw, 21) : bottomButton(v), blocks: Block[] = [], H = fitHead(m.story.head, cw, land ? 14 : 19, land ? 2 : 3), D = fitHead(m.story.deck, cw, 5.4, 1, 'ital');
  blocks.push({ h: H.h + D.h + 15, draw: (x, y) => { headline(ctx, D, x, headline(ctx, H, x, y) + 7.5, { color: P.soft }); } });
  if (land) { const ph = v.h - y0 - 38; m.photo(rect(SIDE, y0, pw, ph)); caption(ctx, m.under, SIDE, y0 + ph + 3, pw); scoreBox(ctx, rect(SIDE, v.h - 26, pw, 22), m); }
  else { const ph = Math.max(70, Math.min(100, v.h * 0.26)); blocks.push({ h: ph + 12, draw: (x, y, rw) => { m.photo(rect(x, y, rw, ph)); caption(ctx, m.under, x, y + ph + 3.2, rw); } }, { h: 30, draw: (x, y, rw) => scoreBox(ctx, rect(x, y, rw, 24), m) }); }
  const cols = land ? 1 : 2;
  blocks.push({ h: storyHeight(m.story.paras, cw, cols) + 4, draw: (x, y, rw) => { story(ctx, m.story.paras, x, y + 1, rw, cols); } });
  if (m.report) {
    const { label, grade, line: st, keys } = m.report, rows: [string, string][] = [['Passing', `${st.cmp}-${st.att}-${st.int}, ${yds(st.yards)} yards`], ['Touchdowns', `${st.tds + (st.rtd ?? 0)}`], ...(runLine(st) ? [['Running', runLine(st)] as [string, string]] : [])];
    blocks.push(head(ctx, 'Report card', [{ t: label, w: 70 }]), { h: 29, draw: (x, y, rw) => { print(ctx, grade !== null ? letterGrade(grade) : '\u2013', x + 14, y + 3, { size: 17, face: 'head', align: 'center', color: P.spot }); facts(ctx, x + 34, y + (rows.length > 2 ? 2 : 6), rw - 34, rows, 8.4); } });
    for (const k of keys) blocks.push(fact(ctx, say(k.text), k.ok ? 'Yes' : 'No'));
  }
  if (m.battle) { const d = m.battle[1] - m.battle[0]; blocks.push(fact(ctx, 'Quarterback battle (the job is his at 100)', `${m.battle[1]}${d ? ` (${d > 0 ? '+' : '\u2013'}${Math.abs(d)})` : ''}`)); }
  const gains = Object.entries(m.gains).filter(([, n]) => n).map(([k, n]) => `${RATING[k as RatingKey] ?? k} +${n}`);
  if (gains.length) blocks.push(fact(ctx, 'He got better', gains.join(', ')));
  if (m.potg) blocks.push(fact(ctx, 'Player of the game', m.potg));
  if (m.news.length) blocks.push(space(5), head(ctx, m.about), ...m.news.map((n) => para(ctx, n, cw)));
  if (m.elsewhere.items.length) blocks.push(space(5), head(ctx, m.elsewhere.name), ...m.elsewhere.items.map((n) => para(ctx, n, cw)));
  if (m.scores.list.length) blocks.push(space(5), head(ctx, m.scores.name), ...m.scores.list.map((g) => row(ctx, v, { name: `${g.win} ${g.a}, ${g.lose} ${g.b}`, note: g.ot ? 'overtime' : '' })));
  book.flow(ctx, v, rect(0, y0, v.w, B.y - 4 - y0), blocks, null, 1, x0, cw);
  go(book, ctx, 'continue', B, 'Turn the page', next);
}
/** News in capitals, as the paper prints it: what kind of news it is in bold. */
export const item = (n: string): string => (/^(OFFER|COMMIT|[A-Z ]+ SCOUT):/.test(n) ? `*${say(n).replace(': ', ':* ')}` : say(n));
