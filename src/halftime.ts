// The halftime show, from beside the field: the home band marches on from both sides and plays, the cheer squad out
// front; then the first half's stats on a TV plate next to it. A tap starts the second half.
import type { Theme } from './arena';
import type { Look } from './body';
import { C } from './config';
import { type TeamStats, ground } from './drive';
import { write } from './type';
import { bandsman, cheerer, flashes } from './intro';
import type { Side } from './match';
import { type Extra, type Sideline, type Zone, marched } from './sideline';
import type { TeamColor } from './sprites';
import { fill, inkOn, rect, rule } from './ui/kit';
import { lowerThird, plate, swoosh, wipe } from './ui/tv';
import { nice } from './ui/words';
import { clamp, lerp } from './util';
import type { View } from './view';

export interface BoxScore {
  names: Record<Side, string>; chips: Record<Side, [string, string]>; // the short names, and the colours behind them
  score: Record<Side, number>; stats: Record<Side, TeamStats>;
}
export interface HalftimeInfo extends BoxScore {
  band: string; // whose band: the mascot
  colors: [string, string]; kit: TeamColor;
  big: boolean; // a college band
}
export interface HalftimeHost {
  view: View; theme: Theme; left: Zone; right: Zone;
  film(draw: (side: Sideline, field: CanvasRenderingContext2D) => void): void;
}

const ON = 5.5, STATS = 7.4, BEAT = 2.1 * Math.PI; // seconds: until they stand, until the stats come; two steps a second
const ROWS: [string, (s: TeamStats) => string, (s: TeamStats) => number][] = [
  ['Total yards', (s) => `${s.yards + ground(s).yds}`, (s) => s.yards + ground(s).yds],
  ['Passing', (s) => `${s.cmp}/${s.att} ${s.yards}`, (s) => s.yards],
  ['Rushing', (s) => `${ground(s).n}-${ground(s).yds}`, (s) => ground(s).yds],
  ['Touchdowns', (s) => `${s.tds + ground(s).td}`, (s) => s.tds + ground(s).td],
  ['Turnovers', (s) => `${s.int}`, (s) => -s.int],
  ['Sacked', (s) => `${s.sacks}`, (s) => -s.sacks],
];

export class Halftime {
  private band: { look: Look; x: number; f: number; from: number }[] = [];
  private squad: Look[] = [];

  constructor(readonly info: HalftimeInfo) {
    const rows = info.big ? 4 : 3, cols = info.big ? 10 : 7;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) this.band.push({ look: bandsman(r * cols + c, info.kit, info.colors), x: 50 + (c - (cols - 1) / 2) * 3.1 + (r & 1 ? 1.5 : 0), f: 13 - r * 4.6, from: r & 1 ? 1 : -1 });
    for (let i = 0; i < 6; i++) this.squad.push(cheerer(i, info.colors));
  }

  render(ctx: CanvasRenderingContext2D, host: HalftimeHost, t: number): void {
    const v = host.view, { info } = this, beat = t * BEAT, side = swoosh((t - STATS) / 2);
    ctx.clearRect(0, 0, v.w, v.h);
    host.film((cam, field) => {
      const people: Extra[] = [], to = clamp(t / ON, 0, 1), turn = clamp((t - ON) / 0.5, 0, 1), play = t - ON;
      this.band.forEach((b, i) => {
        const away = b.from * (1 - to) * marched(ON * BEAT), sway = play > 0.6 ? Math.sin(beat / 2 + (b.from > 0 ? Math.PI : 0)) : 0, step = (Math.floor(beat / Math.PI) + i) & 1;
        people.push({ look: b.look, x: b.x + away + sway * 0.45, f: b.f, yaw: lerp((-b.from * Math.PI) / 2 + (b.from > 0 ? Math.PI * 2 : 0), Math.PI, turn) + sway * 0.3, z: play > 0 && step ? 0.12 : 0, pose: to < 1 ? 'run' : 'horn', march: beat, arms: 'horn' });
      });
      this.squad.forEach((look, i) => { const up = Math.sin(beat / 2 + i * 0.5); people.push({ look, x: 50 + (i - 2.5) * 3.6, f: -7.5, z: Math.max(0, up) * 0.45, yaw: Math.PI + up * 0.5, pose: up > 0.2 ? 'cheer' : up < -0.4 ? 'hips' : 'spread' }); });
      cam.scene(field, {
        clock: t, theme: host.theme, left: host.left, right: host.right, hype: 0.35, shot: 20, people,
        cam: { x: lerp(lerp(46, 50, swoosh(t / 7)), 61, side), f: lerp(5, 3, swoosh(t / 7)), zoom: lerp(1, 1.2, swoosh(t / 7)) }, over: (g, s) => flashes(g, s, 2),
      });
    });
    if (t < 0.28) wipe(ctx, v, info.colors[0], t / 0.28, true);
    if (t < STATS) lowerThird(ctx, v, 'HALFTIME', `The ${nice(info.band)} band takes the field`, info.colors[0], C.yellow, t - 0.3);
    else statsCard(ctx, v, info, Math.round(lerp(v.w + 6, v.w - v.right - 8 - 188, side)), 'Halftime', 'Tap for the second half', t);
  }
}

/** Both teams' numbers on a TV plate, the better one of each line in yellow. */
export function statsCard(ctx: CanvasRenderingContext2D, v: View, info: BoxScore, x: number, title: string, foot: string, t: number, result?: { text: string; color: string }): void {
  const w = 188, h = 138 + (result ? 15 : 0), y = Math.round((v.h - h) / 2), mid = x + w / 2, half = w / 2, top = y + 42 + (result ? 15 : 0);
  plate(ctx, rect(x, y, w, h));
  write(ctx, title, mid, y + 5, { size: 5, align: 'center', color: C.grey });
  (['you', 'cpu'] as const).forEach((s, i) => {
    const [bg] = info.chips[s], X = x + i * half, ink = inkOn(bg), other = info.score[s === 'you' ? 'cpu' : 'you'];
    fill(ctx, rect(X, y + 14, half, 22), bg);
    write(ctx, info.names[s], i ? X + half - 8 : X + 8, y + 20.5, { size: 9, face: 'show', color: ink, align: i ? 'right' : 'left', max: half - 40 });
    ctx.globalAlpha = info.score[s] < other ? 0.7 : 1;
    write(ctx, `${info.score[s]}`, i ? X + 8 : X + half - 8, y + 18.5, { size: 13, face: 'show', color: ink, align: i ? 'left' : 'right' });
    ctx.globalAlpha = 1;
  });
  if (result) write(ctx, result.text, mid, y + 42, { size: 9, face: 'show', align: 'center', color: result.color, max: w - 12 });
  ROWS.forEach(([name, text, worth], i) => {
    const ry = top + i * 13.4, a = worth(info.stats.you), b = worth(info.stats.cpu), cell = (q: string, right: boolean, best: boolean) => write(ctx, q, right ? x + w - 10 : x + 10, ry + 3.6, { size: 5.6, face: best ? 'bold' : 'body', align: right ? 'right' : 'left', color: best ? C.white : C.grey });
    write(ctx, name, mid, ry + 4, { align: 'center', color: C.grey });
    cell(text(info.stats.you), false, a > b); cell(text(info.stats.cpu), true, b > a);
    if (i) rule(ctx, x + 10, ry - 0.5, w - 20, 'rgba(255,255,255,0.1)');
  });
  if (Math.floor(t * 2) % 2 === 0) write(ctx, foot, mid, y + h - 11, { align: 'center', face: 'bold', color: C.yellow });
}
