// The halftime show, from beside the field: the home band marches on from both sides and plays, the cheer squad out
// front; then the first half's stats on a TV plate next to it. A tap starts the second half.
import type { Theme } from './arena';
import type { Look } from './body';
import { C } from './config';
import { type TeamStats, ground } from './drive';
import { drawText, textWidth } from './font';
import { bandsman, cheerer, flashes } from './intro';
import type { Side } from './match';
import { type Extra, type Sideline, type Zone, marched } from './sideline';
import type { TeamColor } from './sprites';
import { badge, lowerThird, plate, swoosh, wipe } from './ui/tv';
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
  ['TOTAL YARDS', (s) => `${s.yards + ground(s).yds}`, (s) => s.yards + ground(s).yds],
  ['PASSING', (s) => `${s.cmp}/${s.att} ${s.yards}`, (s) => s.yards],
  ['RUSHING', (s) => `${ground(s).n}-${ground(s).yds}`, (s) => ground(s).yds],
  ['TOUCHDOWNS', (s) => `${s.tds + ground(s).td}`, (s) => s.tds + ground(s).td],
  ['TURNOVERS', (s) => `${s.int}`, (s) => -s.int],
  ['SACKED', (s) => `${s.sacks}`, (s) => -s.sacks],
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
    if (t < STATS) lowerThird(ctx, v, 'HALFTIME', `THE ${info.band} BAND TAKES THE FIELD`, info.colors[0], C.yellow, t - 0.3);
    else statsCard(ctx, v, info, Math.round(lerp(v.w + 6, v.w - v.right - 8 - 188, side)), 'HALFTIME', 'TAP FOR THE SECOND HALF', t);
  }
}

/** Both teams' numbers on a TV plate, the better one of each line in yellow. */
export function statsCard(ctx: CanvasRenderingContext2D, v: View, info: BoxScore, x: number, title: string, foot: string, t: number, result?: { text: string; color: string }): void {
  const w = 188, h = 142 + (result ? 14 : 0), y = Math.round((v.h - h) / 2) + 2, mid = x + w / 2, tw = Math.max(64, textWidth(title) + 14);
  plate(ctx, { x, y, w, h });
  ctx.fillStyle = '#23233a'; ctx.fillRect(Math.round(mid - tw / 2) - 1, y - 7, tw + 2, 13);
  ctx.fillStyle = '#ffd83d'; ctx.fillRect(Math.round(mid - tw / 2), y - 6, tw, 11);
  drawText(ctx, title, mid, y - 3, { align: 'center', color: '#23233a' });
  badge(ctx, { x: x + 7, y: y + 11, w: 48, h: 19 }, info.names.you, info.chips.you, 2);
  badge(ctx, { x: x + w - 55, y: y + 11, w: 48, h: 19 }, info.names.cpu, info.chips.cpu, 2);
  const ahead = info.score.you - info.score.cpu;
  drawText(ctx, `${info.score.you}`, mid - 19, y + 13, { scale: 3, align: 'center', color: ahead >= 0 ? C.white : C.grey });
  drawText(ctx, `${info.score.cpu}`, mid + 19, y + 13, { scale: 3, align: 'center', color: ahead <= 0 ? C.white : C.grey });
  const top = y + 38 + (result ? 14 : 0);
  if (result) drawText(ctx, result.text, mid, y + 37, { scale: textWidth(result.text, 2) < w - 10 ? 2 : 1, align: 'center', color: result.color });
  ROWS.forEach(([label, text, worth], i) => {
    const ry = top + i * 14, a = worth(info.stats.you), b = worth(info.stats.cpu);
    if (!(i & 1)) { ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(x, ry, w, 14); }
    drawText(ctx, label, mid, ry + 5, { align: 'center', color: C.grey });
    drawText(ctx, text(info.stats.you), x + 31, ry + 5, { align: 'center', color: a > b ? C.yellow : C.white });
    drawText(ctx, text(info.stats.cpu), x + w - 31, ry + 5, { align: 'center', color: b > a ? C.yellow : C.white });
  });
  if (Math.floor(t * 2) % 2 === 0) drawText(ctx, foot, mid, y + h - 12, { align: 'center', color: C.yellow });
}
