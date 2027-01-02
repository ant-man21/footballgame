// How the career's pages are put together, high school and college alike: a title with tabs under it, a list that
// scrolls under the finger, the bar along the bottom; and the big pictures: home, game day, the result.
import { C } from '../config';
import type { Vec } from '../util';
import { clamp } from '../util';
import type { View } from '../view';
import { type TextOptions, lines, widthOf, write } from '../type';
import { type Figure, figure } from './portrait';
import { type Rect, HELMET_W, T, accentOn, band, bar, button, contrast, fill, go, helmet, inkOn, label, meter, middle, mix, rect, rule, slant, stars, starsWidth, stepper, tab } from './kit';

type Ctx = CanvasRenderingContext2D;
type Two = [string, string];
/** The room at the sides of a page. */
export const SIDE = 9;

// ---------- scrolling ----------
/** A list longer than the page: it follows the finger and glides on. */
export class Scroll {
  y = 0;
  private v = 0;
  private max = 0;
  private from: { p: Vec; y: number } | null = null;
  private at = 0;
  /** The finger moved far enough to be a drag: letting go isn't a tap. */
  moved = false;
  reset(): void { this.y = this.v = 0; this.from = null; }
  down(p: Vec): void { this.from = { p, y: this.y }; this.v = 0; this.moved = false; this.at = performance.now(); }
  move(p: Vec): void {
    const f = this.from;
    if (!f) return;
    if (!this.moved && Math.hypot(p.x - f.p.x, p.y - f.p.y) < 5) return;
    this.moved = true;
    const was = this.y, now = performance.now();
    this.y = clamp(f.y + f.p.y - p.y, -14, this.max + 14);
    this.v = this.v * 0.5 + ((this.y - was) / Math.max(8, now - this.at)) * 500;
    this.at = now;
  }
  up(): void { this.from = null; if (performance.now() - this.at > 90) this.v = 0; }
  /** Draws what's in the window, moved up by how far you are; draw returns how high it all is. */
  show(ctx: Ctx, v: View, win: Rect, draw: (top: number) => number, line = T.line): void {
    if (!this.from) {
      this.y += this.v / 60; this.v *= 0.94;
      if (this.y < 0 || this.y > this.max) { this.y += (clamp(this.y, 0, this.max) - this.y) * 0.25; this.v *= 0.6; }
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(-v.before, win.y, v.w + v.before + v.after, win.h); ctx.clip();
    const high = draw(win.y - this.y);
    ctx.restore();
    this.max = Math.max(0, high - win.h);
    if (this.max > 1) { // how much more there is: a thin line at the edge
      const len = Math.max(12, (win.h * win.h) / high), at = win.y + (win.h - len) * clamp(this.y / this.max, 0, 1);
      fill(ctx, rect(v.w - 2, at, 1, len), line);
    } else if (!this.from) this.y = 0;
  }
}

// ---------- the frame of a page ----------
/** Where things go: the title, the tabs, what the page is about, the bar at the bottom (bar = false: none). */
export function frame(v: View, bottomBar = true): { title: number; tabs: number; top: number; bottom: number; nav: number } {
  const nav = v.landscape ? 19 : 25;
  return v.landscape ? { title: 6, tabs: 4, top: 25, bottom: v.h - (bottomBar ? nav : 0), nav } : { title: 10, tabs: 27, top: 49, bottom: v.h - (bottomBar ? nav : 0), nav };
}
export function title(ctx: Ctx, v: View, text: string, right = ''): void {
  const F = frame(v), size = v.landscape ? 9 : 10.5;
  const w = right ? write(ctx, right, v.w - SIDE, F.title + size - 5.4, { size: 5.4, color: T.dim, align: 'right' }) + 8 : 0;
  write(ctx, text, SIDE, F.title, { size, face: 'show', max: (v.landscape ? 130 : v.w - 2 * SIDE) - w });
}
/** The tabs under a title (beside it when the phone is sideways). */
export function tabRow(v: View, names: readonly string[]): Rect[] {
  const F = frame(v), ws = names.map((n) => widthOf(n, { size: 5.2, face: 'bold' }) + 10), all = ws.reduce((a, b) => a + b, 0), room = v.landscape ? v.w - 150 : v.w - 2 * SIDE + 8, gap = clamp((room - all) / Math.max(1, names.length - 1), 0, 8);
  const k = Math.min(1, room / all);
  let x = v.landscape ? v.w - SIDE + 4 - (all * k + gap * (names.length - 1)) : SIDE - 5;
  return ws.map((w) => { const r = rect(x, F.tabs, w * k, 16); x += w * k + gap; return r; });
}
export function drawTabs(ctx: Ctx, v: View, names: readonly string[], on: number, live: (i: number) => boolean = () => true): void {
  if (!v.landscape) rule(ctx, 0, frame(v).tabs + 15.5, v.w);
  tabRow(v, names).forEach((r, i) => tab(ctx, r, names[i], i === on, live(i)));
}
/** The bar along the bottom: where you are in the career. */
export function navBar(v: View, n: number): Rect[] {
  const F = frame(v), w = Math.min(64, v.w / n), x0 = (v.w - w * n) / 2;
  return Array.from({ length: n }, (_, i) => rect(x0 + i * w, F.bottom, w, v.h - F.bottom + v.below));
}
export function drawNav(ctx: Ctx, v: View, names: readonly string[], on: number, dots: (string | undefined)[] = []): void {
  const F = frame(v);
  band(ctx, v, F.bottom, v.h - F.bottom + v.below, mix(T.page, '#000000', 0.3));
  navBar(v, names.length).forEach((r, i) => {
    const q = rect(r.x, r.y, r.w, F.nav);
    write(ctx, names[i], q.x + q.w / 2, middle(q, 5), { face: 'bold', size: 5, align: 'center', color: i === on ? C.white : T.faint, max: r.w - 2 });
    if (i === on) fill(ctx, rect(q.x + q.w * 0.18, q.y, q.w * 0.64, 1.5), T.accent);
    const d = dots[i];
    if (d) { const w = widthOf(d, { size: 4, face: 'bold' }) + 5, x = Math.min(q.x + q.w / 2 + widthOf(names[i], { size: 5, face: 'bold' }) / 2 - 1, v.w - w - 1), b = rect(x, q.y + 2, w, 7); fill(ctx, b, C.yellow); label(ctx, b, d, C.ink, { face: 'bold', size: 4, max: w }); }
  });
}
/** The one button at the bottom of a page that has no bar. */
export const bottomButton = (v: View): Rect => (v.landscape ? rect(v.w / 2 - 65, v.h - 25, 130, 21) : rect(SIDE, v.h - 32, v.w - 2 * SIDE, 27));

// ---------- lists ----------
export const ROW = (v: View) => (v.landscape ? 12 : 14);
export interface Cell { t: string; w: number; color?: string; bold?: boolean }
export interface Line { lead?: string; leadColor?: string; team?: Two; name: string; note?: string; cells?: Cell[]; mine?: boolean; quiet?: boolean; color?: string }
/** A heading over a list, with the names of its columns. */
export function heading(ctx: Ctx, x: number, y: number, w: number, text: string, cols: Cell[] = []): number {
  write(ctx, text, x, y, { size: 5.6, face: 'bold', max: w - cols.reduce((a, c) => a + c.w, 0) - 4 });
  let r = x + w;
  for (const c of [...cols].reverse()) { write(ctx, c.t, r, y + 1, { size: 4.2, color: T.faint, align: 'right' }); r -= c.w; }
  rule(ctx, x, y + 9, w);
  return y + 11;
}
/** One line of a list: a number or a week, the team's helmet, a name, and its columns from the right. Yours is lit. */
export function listLine(ctx: Ctx, x: number, y: number, w: number, h: number, l: Line): void {
  if (l.mine) { fill(ctx, rect(x - 5, y, w + 10, h), T.raise); fill(ctx, rect(x - 5, y, 1.5, h), T.accent); }
  const color = l.color ?? (l.mine ? C.white : l.quiet ? T.dim : C.white), size = 5.2, ty = y + (h - size) / 2, face = l.mine ? 'bold' : 'body';
  let at = x, right = x + w;
  if (l.lead !== undefined) { write(ctx, l.lead, at, ty, { size, color: l.leadColor ?? T.faint }); at += 15; }
  if (l.team) { const s = Math.min(9.5, h - 2.5); helmet(ctx, at, y + (h - s) / 2, s, l.team); at += s * HELMET_W + 5; }
  for (const c of [...(l.cells ?? [])].reverse()) { write(ctx, c.t, right, ty, { size, color: c.color ?? color, align: 'right', face: c.bold ? 'bold' : face }); right -= c.w; }
  const nw = write(ctx, l.name, at, ty, { size, color, face, max: right - at - 3 });
  if (l.note) write(ctx, l.note, at + nw + 5, ty + 0.8, { size: 4.4, color: T.faint, max: right - at - nw - 8 });
}
/** Lines of reading text; returns where it ends. */
export function prose(ctx: Ctx, text: string, x: number, y: number, w: number, o: TextOptions & { gap?: number } = {}): number {
  const size = o.size ?? 5;
  for (const t of lines(text, w, { size, face: o.face })) { write(ctx, t, o.align === 'center' ? x + w / 2 : x, y, { color: T.dim, ...o, size, max: undefined }); y += size * (o.gap ?? 1.65); }
  return y;
}
/** Numbers in a row, each with its name under it. */
export function figures(ctx: Ctx, x: number, y: number, w: number, list: [string, string][], size = 9, color: string = C.white): number {
  const ws = list.map(([n, t]) => Math.max(widthOf(n, { size, face: 'show' }), widthOf(t, { size: 4.2 }))), all = ws.reduce((a, b) => a + b, 0), gap = Math.min(16, (w - all) / Math.max(1, list.length - 1));
  list.forEach(([n, t], i) => { write(ctx, n, x, y, { size, face: 'show', color }); write(ctx, t, x, y + size + 3.5, { size: 4.2, color: T.faint }); x += ws[i] + gap; });
  return y + size + 13;
}

// ---------- settings ----------
export interface Choice { id: string; name: string; value: string; hint?: string; live?: boolean }
/** A list of choices: what it is and what it does on the left, < value > on the right. */
export function choiceRows(v: View, n: number, top: number, cols = v.landscape ? 2 : 1): { r: Rect; left: Rect; right: Rect }[] {
  const w = (v.w - 2 * SIDE - (cols - 1) * 16) / cols, per = Math.ceil(n / cols), h = v.landscape ? 25 : 29, bw = Math.min(78, w * 0.5);
  return Array.from({ length: n }, (_, i) => { const x = SIDE + Math.floor(i / per) * (w + 16), y = top + (i % per) * h; return { r: rect(x, y, w, h), left: rect(x + w - bw, y + 4, bw / 2, 17), right: rect(x + w - bw / 2, y + 4, bw / 2, 17) }; });
}
export function drawChoices(ctx: Ctx, v: View, list: Choice[], top: number, cols?: number): void {
  choiceRows(v, list.length, top, cols).forEach(({ r, left, right }, i) => {
    const c = list[i], room = left.x - r.x - 5;
    write(ctx, c.name, r.x, r.y + 6, { size: 5.6, face: 'bold', max: room });
    if (c.hint) write(ctx, c.hint, r.x, r.y + 15, { size: 4.4, color: T.faint, max: room });
    stepper(ctx, left, right, c.value, c.live === false ? T.faint : C.white);
    if (!v.landscape) rule(ctx, r.x, r.y + r.h - 3.5, r.w);
  });
}

// ---------- home ----------
export interface Team { name: string; note: string; colors: Two; you: boolean }
export interface Home {
  school: { name: string; colors: Two }; record: string;
  you: string; what: string; ovr: number; stars?: number; figure: Figure;
  battle?: { value: number; starter: string }; // you're the backup: how close you are
  next: { over: string; hot: boolean; teams: [Team, Team]; middle: string; line: string } | null; // (the visitors first)
  done: string; // no game: what the season came to
  play: string; practice: { text: string; on: boolean } | null; // on: you did this week's
}
/** Where the home screen's things are; paper: the middle and the size of the folded newspaper. */
export function homeLayout(v: View) {
  const F = frame(v), land = v.landscape;
  if (land) {
    const w = 168, x = v.w - SIDE - w, by = F.bottom - 30;
    return { card: rect(x, by - 52, w, 46), practice: rect(x, by, 58, 25), play: rect(x + 62, by, w - 62, 25), gear: rect(v.w - 28, 2, 26, 22), paper: { x: x - 46, y: F.bottom - 49, w: 72, h: 78 }, foot: F.bottom };
  }
  const by = F.bottom - 36, w = v.w - 2 * SIDE;
  return { card: rect(SIDE, by - 52, w, 46), practice: rect(SIDE, by, 58, 28), play: rect(SIDE + 62, by, w - 62, 28), gear: rect(v.w - 28, 2, 26, 24), paper: { x: 52, y: by - 105, w: 78, h: 84 }, foot: F.bottom };
}
function gear(ctx: Ctx, r: Rect, color: string): void {
  const x = r.x + r.w / 2, y = r.y + r.h / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, q = i % 4 < 2 ? 5.4 : 4; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
  ctx.closePath(); ctx.moveTo(x + 1.9, y); ctx.arc(x, y, 1.9, 0, Math.PI * 2, true); ctx.fill('evenodd');
}
/** A poster's ground in a school's colours: its colour, a broad leaning stripe, its letters very big and faint. */
export function poster(ctx: Ctx, r: Rect, [main, second]: Two, word = ''): void {
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  fill(ctx, r, main);
  const stripe = contrast(main, second) > 1.3 ? second : inkOn(main);
  slant(ctx, rect(r.x + r.w * 0.5, r.y - 2, r.w * 0.42, r.h + 4), mix(main, stripe, 0.16), r.h * 0.24);
  slant(ctx, rect(r.x + r.w * 0.96, r.y - 2, r.w * 0.05, r.h + 4), mix(main, stripe, 0.7), r.h * 0.24);
  if (word) write(ctx, word, r.x + r.w - 6, r.y + r.h - r.h * 0.34, { size: r.h * 0.36, face: 'show', align: 'right', color: mix(main, inkOn(main), 0.07) });
  ctx.restore();
}
const SHADE = 'rgba(247,242,230,0.84)';
/** Darker toward one edge, so what's written there reads over a picture. */
function shadeIn(ctx: Ctx, r: Rect, k: number, up = false, side = false): void {
  const g = side ? ctx.createLinearGradient(r.x, 0, r.x + r.w, 0) : ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(up ? 1 : 0, `rgba(8,9,14,${k})`); g.addColorStop(up ? 0 : 1, 'rgba(8,9,14,0)');
  ctx.fillStyle = g; ctx.fillRect(r.x, r.y, r.w, r.h);
}
/** The next game as the broadcast shows it: both schools in their colours, what week it is over them. */
export function matchCard(ctx: Ctx, r: Rect, n: NonNullable<Home['next']>): void {
  const half = r.w / 2, mid = r.x + half, top = 11.5, foot = n.line ? 10.5 : 0, h = r.h - top - foot;
  fill(ctx, r, 'rgba(14,16,22,0.94)');
  write(ctx, n.over, mid, r.y + 3.4, { size: 5, face: 'bold', align: 'center', color: n.hot ? C.orange : C.yellow, max: r.w - 10 });
  n.teams.forEach((t, i) => {
    const X = r.x + i * half, ink = inkOn(t.colors[0]), hs = h * 0.72, left = !i, at = left ? X + 5 + hs * HELMET_W + 4 : X + half - 5 - hs * HELMET_W - 4, align = left ? 'left' as const : 'right' as const, room = half - hs * HELMET_W - 18;
    fill(ctx, rect(X, r.y + top, half, h), t.colors[0]);
    helmet(ctx, left ? X + 4 : X + half - 4 - hs * HELMET_W, r.y + top + (h - hs) / 2, hs, t.colors, left ? 1 : -1);
    const name = t.name.toUpperCase(), size = clamp((7.4 * room) / widthOf(name, { size: 7.4, face: 'show' }), 5.2, 7.4);
    write(ctx, name, at, r.y + top + h / 2 - 3.7 - size / 2, { size, face: 'show', color: ink, align, max: room });
    write(ctx, t.note, at, r.y + top + h / 2 + 3, { size: 4.7, color: ink, align, max: room });
  });
  slant(ctx, rect(mid - 7, r.y + top + h / 2 - 5.5, 14, 11), 'rgba(14,16,22,1)', 2);
  label(ctx, rect(mid - 7, r.y + top + h / 2 - 5.5, 14, 11), n.middle, C.yellow, { face: 'bold', size: 4.8 });
  if (n.line) write(ctx, n.line, mid, r.y + r.h - 7.8, { size: 4.6, align: 'center', color: SHADE, max: r.w - 10 });
}
/** Everything on the home screen over the picture: the school, who you are, the next game. */
export function drawHome(ctx: Ctx, v: View, h: Home): void {
  const L = homeLayout(v), { colors } = h.school, land = v.landscape, x0 = -v.before, all = v.w + v.before + v.after, N = h.next;
  bar.color = '#0c0e14';
  shadeIn(ctx, rect(x0, -v.top, all, v.top + (land ? 40 : 74)), land ? 0.94 : 0.86);
  const F = land ? { x: SIDE + 50, y: L.foot + 52, tall: 186 } : { x: v.w - 52, y: L.card.y + 34, tall: clamp(L.card.y - 20, 150, 200) };
  ctx.save(); ctx.beginPath(); ctx.rect(x0, -v.top, all, L.foot + v.top); ctx.clip();
  figure(ctx, h.figure, F.x, F.y, F.tall);
  ctx.restore();
  shadeIn(ctx, rect(x0, L.card.y - 78, all, L.foot - L.card.y + 78), 0.86, true);
  let y = land ? 8 : 10;
  slant(ctx, rect(SIDE, y, 3.4, land ? 13 : 25), contrast(colors[0], '#12141a') > 1.6 ? colors[0] : colors[1], 1.2);
  const ns = land ? 12 : 15;
  const named = write(ctx, h.school.name.toUpperCase(), SIDE + 7, y, { size: ns, face: 'show', max: land ? 200 : v.w - 48 });
  if (!land) y += ns + 4.2;
  write(ctx, h.record, land ? SIDE + 14 + named : SIDE + 7, land ? y + 5.2 : y, { size: 5.6, face: 'bold', color: SHADE, max: v.w - 60 });
  // who you are
  const lines: [string, string][] = [[h.what, SHADE]];
  let b = land ? L.foot - (h.battle ? 41 : h.stars ? 33 : 25) : L.card.y - (h.battle ? 41 : h.stars ? 33 : 25);
  const right = !land, X = right ? v.w - SIDE : SIDE, align = right ? 'right' as const : 'left' as const;
  write(ctx, h.you.toUpperCase(), X, b, { size: 8.6, face: 'show', align, max: land ? 110 : v.w - 104 }); b += 12;
  for (const [t, c] of lines) { write(ctx, `${h.ovr}  ${t}`, X, b, { size: 5, color: c, align, max: land ? 120 : v.w - 104 }); b += 8.5; }
  if (h.battle) { write(ctx, `QB battle with ${h.battle.starter}`, X, b, { size: 4.6, color: SHADE, align, max: land ? 120 : 84 }); b += 7.5; meter(ctx, rect(right ? X - 62 : X, b, 62, 2.4), h.battle.value, C.yellow); }
  else if (h.stars) stars(ctx, right ? X - starsWidth(6.5) : X, b - 0.5, h.stars, 6.5, 'rgba(255,255,255,0.25)');
  gear(ctx, L.gear, C.white);
  if (N) matchCard(ctx, L.card, N);
  else { fill(ctx, L.card, 'rgba(14,16,22,0.94)'); write(ctx, 'SEASON OVER', L.card.x + L.card.w / 2, L.card.y + 11, { size: 10, face: 'show', align: 'center' }); write(ctx, h.done, L.card.x + L.card.w / 2, L.card.y + 27, { size: 5.4, color: SHADE, align: 'center', max: L.card.w - 10 }); }
  if (h.practice) { button(ctx, L.practice, h.practice.text); if (h.practice.on) fill(ctx, rect(L.practice.x + 2, L.practice.y + L.practice.h - 1.5, L.practice.w - 7, 1.5), C.green); }
  if (N) go(ctx, h.practice ? L.play : rect(L.practice.x, L.play.y, L.play.x + L.play.w - L.practice.x, L.play.h), h.play);
}

// ---------- game day ----------
/** How far apart two colours are (0 = the same, 441 = black and white). */
function apart(a: string, b: string): number { const n = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16); return Math.hypot(n(a, 1) - n(b, 1), n(a, 3) - n(b, 3), n(a, 5) - n(b, 5)); }
export interface Duel { over: string; hot: boolean; teams: { name: string; note: string; colors: Two; you: boolean }[]; middle: string; lines: string[]; keys: string[]; foot: string; button: string }
/** Two schools, one over the other (side by side on a wide page), their helmets nose to nose. */
export function drawDuel(ctx: Ctx, v: View, d: Duel): void {
  const [a, b] = d.teams; // (two schools in nearly the same colour: the other one goes on its second colour, or a shade of its own)
  const other = a.you ? b : a, mine = a.you ? a : b, near = (p: string, q: string) => apart(p, q) < 90;
  if (near(other.colors[0], mine.colors[0])) other.colors = [near(other.colors[1], mine.colors[0]) ? mix(other.colors[0], '#8a90a0', 0.5) : other.colors[1], other.colors[0]];
  const land = v.landscape, B = bottomButton(v), all = rect(-v.before, -v.top, v.w + v.before + v.after, v.h + v.top + v.below);
  if (land) {
    const h = 88, mid = v.w / 2, lean = 26;
    for (const [i, t] of d.teams.entries()) {
      const x0 = i ? mid : all.x, x1 = i ? all.x + all.w : mid;
      ctx.fillStyle = t.colors[0]; ctx.beginPath();
      if (i) { ctx.moveTo(x0 + lean / 2, all.y); ctx.lineTo(x1, all.y); ctx.lineTo(x1, h); ctx.lineTo(x0 - lean / 2, h); } else { ctx.moveTo(x0, all.y); ctx.lineTo(x1 + lean / 2, all.y); ctx.lineTo(x1 - lean / 2, h); ctx.lineTo(x0, h); }
      ctx.fill();
      const ink = inkOn(t.colors[0]), cx = i ? v.w * 0.77 : v.w * 0.23;
      helmet(ctx, cx - 22, 8, 38, t.colors, i ? -1 : 1);
      write(ctx, t.name.toUpperCase(), cx, 54, { size: 10, face: 'show', align: 'center', color: ink, max: v.w * 0.42 });
      write(ctx, t.you ? `${t.note}. This is you` : t.note, cx, 71, { size: 5, align: 'center', color: ink });
    }
    bar.color = d.teams[0].colors[0]; write(ctx, d.middle, mid, 22, { size: 12, face: 'show', align: 'center', outline: C.ink });
    write(ctx, d.over, SIDE, h + 7, { size: 5.6, face: 'bold', color: d.hot ? C.orange : T.accent });
    let y = h + 17;
    for (const t of d.lines.slice(0, 3)) { write(ctx, t, SIDE, y, { size: 5, color: T.dim, max: v.w / 2 - 14 }); y += 8.5; }
    y = h + 7;
    for (const [i, k] of d.keys.entries()) { write(ctx, `${i + 1}  ${k}`, v.w / 2 + 8, y + (i + 1) * 9, { size: 5, max: v.w / 2 - 16 }); }
    if (d.keys.length) write(ctx, "Coach's keys", v.w / 2 + 8, y, { size: 5, color: T.faint });
    go(ctx, B, d.button);
    return;
  }
  const h = Math.round(v.h * 0.6), cut = h / 2, lean = 24;
  for (const [i, t] of d.teams.entries()) {
    ctx.fillStyle = t.colors[0]; ctx.beginPath();
    if (i) { ctx.moveTo(all.x, cut + lean / 2); ctx.lineTo(all.x + all.w, cut - lean / 2); ctx.lineTo(all.x + all.w, h); ctx.lineTo(all.x, h); } else { ctx.moveTo(all.x, all.y); ctx.lineTo(all.x + all.w, all.y); ctx.lineTo(all.x + all.w, cut - lean / 2); ctx.lineTo(all.x, cut + lean / 2); }
    ctx.fill();
    const ink = inkOn(t.colors[0]), y0 = i ? cut + 12 : 8, hs = Math.min(58, cut * 0.52);
    helmet(ctx, i ? v.w - SIDE - hs * HELMET_W : SIDE, y0 + (i ? 2 : 4), hs, t.colors, i ? -1 : 1);
    const ty = y0 + hs + 13, x = i ? v.w - SIDE : SIDE, align = i ? 'right' as const : 'left' as const;
    write(ctx, t.name.toUpperCase(), x, ty, { size: 12, face: 'show', align, color: ink, max: v.w - 2 * SIDE });
    write(ctx, t.you ? `${t.note}. This is you` : t.note, x, ty + 17, { size: 5.2, align, color: ink });
  }
  bar.color = d.teams[0].colors[0];
  write(ctx, d.middle, v.w / 2, cut - 6.5, { size: 13, face: 'show', align: 'center', outline: C.ink });
  let y = h + 10;
  write(ctx, d.over, SIDE, y, { size: 5.8, face: 'bold', color: d.hot ? C.orange : T.accent, max: v.w - 2 * SIDE }); y += 11;
  for (const t of d.lines) { if (y > B.y - 14) break; y = prose(ctx, t, SIDE, y, v.w - 2 * SIDE, { size: 5 }); }
  y += 5;
  for (const [i, k] of d.keys.entries()) { if (y > B.y - 9) break; const w = write(ctx, `${i + 1}`, SIDE, y, { size: 5.2, face: 'bold', color: T.accent }); write(ctx, k, SIDE + w + 5, y, { size: 5.2, max: v.w - 2 * SIDE - 12 }); y += 9; }
  if (d.foot && y + 4 < B.y - 8) write(ctx, d.foot, SIDE, B.y - 9, { size: 4.4, color: T.faint, max: v.w - 2 * SIDE });
  go(ctx, B, d.button);
}

// ---------- you, your team ----------
/** You on a poster in your school's colours: at the top of the page, or on its left half. Returns where the rest of the page goes. */
export function personTop(ctx: Ctx, v: View, colors: Two, abbr: string, f: Figure, name: string, what: string, ovr: number): { win: Rect; x: number; w: number } {
  const land = v.landscape, F = frame(v), pw = land ? Math.round(v.w * 0.42) : v.w, ph = land ? F.bottom : Math.round(clamp(v.h * 0.3, 92, 112)), r = rect(-v.before, -v.top, land ? pw + v.before : v.w + v.before + v.after, ph + v.top), ink = inkOn(colors[0]);
  bar.color = colors[0];
  poster(ctx, r, colors, abbr);
  ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  const tall = ph * (land ? 1.08 : 1.24);
  figure(ctx, f, pw - (land ? 48 : 50), ph + tall * 0.26, tall);
  ctx.restore();
  const room = pw - SIDE - (land ? 66 : 82);
  const n = write(ctx, `${ovr}`, SIDE, land ? 14 : 16, { size: 26, face: 'show', color: accentOn(colors) });
  write(ctx, 'overall', SIDE + n + 4, land ? 35 : 37, { size: 5, face: 'bold', color: ink });
  const y = ph - (land ? 42 : 36), ns = Math.min(12, (12 * room) / widthOf(name.toUpperCase(), { size: 12, face: 'show' }) * 1.3), parts = name.toUpperCase().split(' ');
  if (widthOf(name.toUpperCase(), { size: 11, face: 'show' }) > room) { write(ctx, parts[0], SIDE, y - 11, { size: 11, face: 'show', color: ink, max: room }); write(ctx, parts.slice(1).join(' '), SIDE, y + 3, { size: 11, face: 'show', color: ink, max: room }); } else write(ctx, name.toUpperCase(), SIDE, y + 3, { size: Math.min(11, ns), face: 'show', color: ink, max: room });
  prose(ctx, what, SIDE, y + 18, room + 6, { size: 4.8, color: ink, gap: 1.5 });
  return land ? { win: rect(0, 0, v.w, F.bottom), x: pw + 12, w: v.w - pw - 12 - SIDE } : { win: rect(0, ph + 3, v.w, F.bottom - ph - 3), x: SIDE, w: v.w - 2 * SIDE };
}
/** A school across the top of a page: its name on its colours and a big helmet. Returns where the page goes on. */
export function teamTop(ctx: Ctx, v: View, t: { name: string; colors: Two; abbr: string }, note: string, more = ''): number {
  const h = v.landscape ? 36 : 62, r = rect(-v.before, -v.top, v.w + v.before + v.after, h + v.top), ink = inkOn(t.colors[0]), hs = v.landscape ? 30 : 44, room = v.w - 2 * SIDE - hs * HELMET_W - 8;
  bar.color = t.colors[0];
  poster(ctx, r, t.colors);
  helmet(ctx, v.w - SIDE - hs * HELMET_W, (h - hs) / 2, hs, t.colors, -1);
  const size = Math.min(v.landscape ? 12 : 15, (v.landscape ? 12 : 15) * (room / widthOf(t.name.toUpperCase(), { size: v.landscape ? 12 : 15, face: 'show' })));
  write(ctx, t.name.toUpperCase(), SIDE, v.landscape ? 7 : 13, { size, face: 'show', color: ink, max: room });
  write(ctx, note, SIDE, v.landscape ? 23 : 33, { size: 5.2, face: 'bold', color: accentOn(t.colors), max: room });
  if (more) write(ctx, more, v.landscape ? SIDE + widthOf(note, { size: 5.2, face: 'bold' }) + 8 : SIDE, v.landscape ? 23 : 42.5, { size: 4.8, color: ink, max: room });
  return h + 3;
}
