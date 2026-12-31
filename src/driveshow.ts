// OFFENSE ONLY: the other team's drive is simulated, and this shows it like the highlights on TV: a few of its
// plays from beside the field, a bar with how far they got, and captions. A tap goes to the next play, SKIP to the result.
import { C, LOS_Y, YD } from './config';
import { drawText, textWidth } from './font';
import { Acting, Clip, type Teams, pickPlays } from './highlights';
import type { PlayLine } from './career/quicksim';
import { jerseyOf } from './ratings';
import type { Sim } from './sim';
import { type Rect, hit, inkOn } from './ui/kit';
import { type Vec, clamp, lerp } from './util';
import type { View } from './view';

const SET = 0.6, HOLD = 1.35, CARD = 1.15; // seconds: lined up, the caption, the card before the first play
const DARK = 'rgba(17,24,48,0.94)', LINE = '#23233a';

export interface DriveInfo {
  log: PlayLine[];
  teams: Teams;
  /** Who has the ball, and who you are: the full name, the short one on the scoreboard, and the jersey colour. */
  them: { name: string; abbr: string; color: string };
  you: { name: string; abbr: string; color: string };
}
type Part = 'card' | 'play' | 'between';

export class DriveShow {
  part: Part = 'card';
  acting: Acting | null = null;
  over = false;
  /** Seen to the end: the last picture can stay up under the result. */
  get stays(): boolean { return !!this.acting?.done; }
  t = 0; // in this part
  private clips: Clip[];
  private at = -1; // the clip that's on
  private seen = 0; // plays of the drive the bar shows so far
  private from = 0; // and how many when this wipe began
  private spots: number[]; // where each play started, and where the last one ended
  private owed = 0;
  private right = 0; // where the scoreboard ends
  private snapped = false;
  private doneAt = 0;

  constructor(readonly info: DriveInfo) {
    const { log } = info, plays = log.filter((l) => !l.isTry), scored = plays.some((l) => l.td || (l.kind === 'fg' && l.good));
    this.clips = pickPlays(plays, scored ? 3 : 2).map((l) => new Clip(l, info.teams, 0));
    this.spots = plays.map((l) => l.ballOn);
    const last = plays[plays.length - 1];
    if (last) this.spots.push(last.td ? 100 : clamp(last.ballOn + (last.kind === 'run' || last.kind === 'catch' || last.kind === 'sack' ? last.yards : 0), 0, 100));
    if (!this.clips.length) this.over = true;
  }

  private get plays(): PlayLine[] { return this.info.log.filter((l) => !l.isTry); }
  /** The play on the screen, or the one coming up. */
  get line(): PlayLine { return this.acting?.line ?? this.clips[Math.max(0, Math.min(this.at + (this.part === 'play' ? 0 : 1), this.clips.length - 1))].line; }
  get sim(): Sim | null { return this.acting?.sim ?? null; }

  tap(p: Vec, v: View): void {
    if (hit(this.skipButton(v), p)) { this.over = true; return; }
    if (this.part === 'card' && this.t > 0.2) this.t = CARD;
    else if (this.part === 'play') this.next();
  }

  update(dt: number): void {
    if (this.over) return;
    this.t += dt;
    if (this.part === 'card') { if (this.t >= CARD) this.begin(); return; }
    if (this.part === 'between') {
      const n = this.plays.indexOf(this.clips[this.at + 1].line);
      if (this.t > 0.25) this.seen = Math.min(n, this.seen + dt * 5); // the bar goes through the plays in between
      if (this.t > 0.55 && this.seen >= n) this.begin();
      return;
    }
    const a = this.acting;
    if (!a) return;
    if (!this.snapped) { if (this.t < SET) return; this.snapped = true; a.snap(); }
    this.owed += dt;
    while (this.owed > (1 / 60) * 0.7 && !a.done) { this.owed -= 1 / 60; a.step(); }
    if (!a.done) return;
    this.owed = 0;
    if (!this.doneAt) { this.doneAt = this.t; this.seen = this.plays.indexOf(a.line) + 1; }
    if (this.t - this.doneAt > (a.line.td || a.line.kind === 'int' ? HOLD + 0.9 : HOLD)) this.next();
  }

  /** On to the next play worth showing, past the ones in between. */
  private next(): void {
    if (this.at >= this.clips.length - 1) { this.over = true; return; }
    this.seen = this.from = this.plays.indexOf(this.line) + 1;
    this.part = 'between';
    this.t = 0;
  }

  private begin(): void {
    const c = this.clips[this.at + 1];
    if (!c.ready && this.t < 3.5) return; // (still looking: the card stays up)
    this.at++;
    const a = c.take && c.take.off < 4 ? c.play() : null;
    if (!a) { if (this.at >= this.clips.length - 1) this.over = true; else { this.part = 'between'; this.t = 0; } return; }
    this.acting = a;
    this.part = 'play';
    this.t = this.owed = this.doneAt = 0;
    this.snapped = false;
    this.seen = this.plays.indexOf(c.line);
  }

  // ---------- on top of the picture ----------
  skipButton(v: View): Rect { return { x: v.w - v.right - 44, y: 4, w: 40, h: 15 }; }

  render(ctx: CanvasRenderingContext2D, v: View, clock: number): void {
    // the plays still to come are looked for a little every frame, so nothing stutters
    this.clips.find((c, i) => i > this.at && !c.ready)?.work(this.part === 'play' && this.snapped ? 2.5 : 6);
    this.score(ctx, v);
    const k = this.skipButton(v);
    ctx.fillStyle = LINE; ctx.fillRect(k.x - 1, k.y - 1, k.w + 2, k.h + 2);
    ctx.fillStyle = '#2f3f74'; ctx.fillRect(k.x, k.y, k.w, k.h);
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(k.x, k.y, k.w, 1);
    drawText(ctx, 'SKIP', k.x + k.w / 2, k.y + 5, { align: 'center', color: C.white });
    if (this.part === 'card') this.card(ctx, v);
    if (this.part === 'between' || (this.part === 'play' && this.t < 0.28)) this.wipe(ctx, v);
    this.bar(ctx, v);
    const a = this.acting;
    if (this.part === 'play' && a?.done) this.caption(ctx, v, a);
    else if (this.part === 'play' && this.at === 0 && !this.snapped && Math.floor(clock * 2.5) % 2 === 0) drawText(ctx, 'TAP: NEXT PLAY', v.w / 2, v.h - Math.min(v.bottom, 8) - 12, { align: 'center', color: C.white, shadow: '#000' });
  }

  private score(ctx: CanvasRenderingContext2D, v: View): void {
    const l = this.line, { them, you } = this.info, x0 = v.left + 4, a = this.acting, extra = a?.done && l.td && this.part === 'play' ? 6 : 0;
    const down = ['', '1ST', '2ND', '3RD', '4TH'][l.down] + ` & ${l.ballOn + l.toGo >= 100 ? 'GOAL' : l.toGo}`, spot = l.ballOn === 50 ? 'MIDFIELD' : l.ballOn < 50 ? `${them.abbr} ${l.ballOn}` : `${you.abbr} ${100 - l.ballOn}`;
    const when = l.ot ? 'OT' : `Q${l.quarter} ${Math.floor(l.clock / 60)}:${String(Math.floor(l.clock % 60)).padStart(2, '0')}`;
    let x = x0;
    const cell = (text: string, bg: string, ink: string, pad = 4) => { const w = textWidth(text) + pad * 2; ctx.fillStyle = bg; ctx.fillRect(x, 4, w, 13); drawText(ctx, text, x + pad, 8, { color: ink }); x += w; };
    const total = [you.abbr, `${l.score.you}`, them.abbr, `${l.score.cpu + extra}`, when, `${down}  ${spot}`].reduce((s, t) => s + textWidth(t) + 8, 0);
    this.right = x0 + total;
    ctx.fillStyle = LINE; ctx.fillRect(x0 - 1, 3, total + 2, 15);
    cell(you.abbr, you.color, inkOn(you.color)); cell(`${l.score.you}`, DARK, C.white);
    cell(them.abbr, them.color, inkOn(them.color)); cell(`${l.score.cpu + extra}`, DARK, C.white);
    cell(when, '#2f3f74', C.white);
    cell(`${down}  ${spot}`, DARK, C.yellow);
  }

  private card(ctx: CanvasRenderingContext2D, v: View): void {
    const { them, log } = this.info, w = Math.max(150, textWidth(them.name, 2) + 40), slide = 1 - Math.pow(1 - clamp(this.t / 0.3, 0, 1), 3), x = Math.round(lerp(-w, v.w / 2 - w / 2, slide)), y = 62, l = log[0];
    ctx.fillStyle = LINE; ctx.fillRect(x - 1, y - 1, w + 2, 40);
    ctx.fillStyle = them.color; ctx.fillRect(x, y, w, 21);
    ctx.fillStyle = DARK; ctx.fillRect(x, y + 21, w, 17);
    drawText(ctx, them.name, x + w / 2, y + 6, { scale: 2, align: 'center', color: inkOn(them.color) });
    drawText(ctx, `BALL ON ${l.ballOn === 50 ? 'THE 50' : l.ballOn < 50 ? `THEIR ${l.ballOn}` : `YOUR ${100 - l.ballOn}`}`, x + w / 2, y + 27, { align: 'center', color: C.white });
  }

  /** From one play to the next: slanted bands in their colours. */
  private wipe(ctx: CanvasRenderingContext2D, v: View): void {
    const { them } = this.info, out = this.part === 'play', k = out ? clamp(this.t / 0.28, 0, 1) : clamp(this.t / 0.25, 0, 1), W = v.w + 90;
    const from = out ? k * W : 0, to = out ? W : k * W;
    for (const [lag, color] of [[0, LINE], [10, them.color], [16, '#18244a']] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      const a = from + (out ? lag : 0) - 45, b = to - (out ? 0 : lag) - 45;
      if (b <= a) continue;
      ctx.moveTo(a + 40, 0); ctx.lineTo(b + 40, 0); ctx.lineTo(b, v.h); ctx.lineTo(a, v.h); ctx.fill();
    }
    if (out || k < 1) return;
    ctx.fillStyle = 'rgba(255,255,255,0.035)'; // broad stripes, sliding along
    for (let i = -2; i < v.w / 44 + 2; i++) { const x = i * 44 + ((this.t * 26) % 44); ctx.beginPath(); ctx.moveTo(x + 60, 0); ctx.lineTo(x + 82, 0); ctx.lineTo(x + 22, v.h); ctx.lineTo(x, v.h); ctx.fill(); }
    ctx.fillStyle = them.color; ctx.fillRect(0, 60, v.w, 2); ctx.fillRect(0, 134, v.w, 2);
    const n = this.plays.indexOf(this.clips[this.at + 1].line) - this.from;
    drawText(ctx, n > 0 ? `${n} MORE PLAY${n > 1 ? 'S' : ''}` : 'NEXT PLAY', v.w / 2, 72, { scale: 2, align: 'center', color: C.white });
  }

  /** The drive so far on a little field: over the crowd during a play, big between plays. */
  private bar(ctx: CanvasRenderingContext2D, v: View): void {
    const { them, you } = this.info, big = this.part === 'between' && this.t > 0.2, left = this.right + 10, room = this.skipButton(v).x - 10 - left;
    const w = big ? Math.min(280, v.w - v.left - v.right - 40) : Math.min(170, room), x = Math.round(big ? v.w / 2 - w / 2 : left + (room - w) / 2), y = big ? 92 : 5, h = big ? 22 : 9, z = big ? 22 : 9, f = w - z * 2;
    const X = (yard: number) => x + w - z - (yard / 100) * f; // they go to the left
    const full = Math.floor(this.seen), part = this.seen - full, start = this.spots[0], now = lerp(this.spots[full] ?? start, this.spots[full + 1] ?? this.spots[full] ?? start, part);
    const n = Math.min(this.plays.length, Math.round(this.seen)), yds = Math.round((this.spots[Math.min(n, this.spots.length - 1)] ?? start) - start), sofar = `${n} PLAY${n === 1 ? '' : 'S'}, ${yds} YD${Math.abs(yds) === 1 ? '' : 'S'}`;
    if (w < 60) return; // (a very narrow screen)
    ctx.fillStyle = LINE; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = you.color; ctx.fillRect(x, y, z, h);
    ctx.fillStyle = them.color; ctx.fillRect(x + w - z, y, z, h);
    for (let i = 0; i < 10; i++) { ctx.fillStyle = i & 1 ? '#4ba85a' : '#55b563'; const r = Math.round(X(i * 10)), l = Math.round(X(i * 10 + 10)); ctx.fillRect(l, y, r - l, h); }
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(Math.round(X(50)), y, 1, h);
    const band = big ? 8 : 3, by = y + Math.round((h - band) / 2);
    for (let i = 0; i <= full && i < this.spots.length - 1; i++) { // a band for every play, gains in yellow, losses in red
      const a = this.spots[i], b = i < full ? this.spots[i + 1] : now; if (Math.abs(b - a) < 0.3) continue;
      ctx.fillStyle = b < a ? '#ff6b5e' : i & 1 ? '#ffd83d' : '#ffb52e';
      ctx.fillRect(Math.round(Math.min(X(a), X(b))), by, Math.max(1, Math.round(Math.abs(X(a) - X(b)))), band);
    }
    const a = this.acting, at = Math.round(X(this.part === 'play' && a && !a.done ? clamp(a.line.ballOn + (LOS_Y - (a.sim.carrier ?? a.sim.qb).y) / YD, 0, 100) : now)), r = big ? 6 : 3, my = y + Math.floor(h / 2); // the ball, live
    ctx.fillStyle = LINE; ctx.fillRect(at - r, my - r + 1, r * 2 + 1, r * 2 - 1); ctx.fillRect(at - r + 1, my - r, r * 2 - 1, r * 2 + 1);
    ctx.fillStyle = '#b5602c'; ctx.fillRect(at - r + 1, my - r + 1, r * 2 - 1, r * 2 - 1);
    ctx.fillStyle = C.white; ctx.fillRect(at - r + 2, my, r * 2 - 3, 1);
    if (big) drawText(ctx, sofar, x + w / 2, y + h + 8, { align: 'center', color: C.white, shadow: '#000' });
  }

  private caption(ctx: CanvasRenderingContext2D, v: View, a: Acting): void {
    const { line, sim } = a, n = Math.round(line.yards), who = (p: typeof sim.carrier) => (p?.pl ? `#${jerseyOf(p.pl)} ${p.pl.name}` : ''), yd = (k: number) => `${k} YD${k === 1 ? '' : 'S'}`;
    let head = '', detail = '', color: string = C.white;
    if (line.td) { head = 'TOUCHDOWN'; color = C.red; detail = `${who(sim.carrier)} - ${yd(n)}`; }
    else if (line.kind === 'int') { head = 'PICKED OFF!'; color = C.green; detail = who(sim.ball?.carrier ?? null); }
    else if (line.kind === 'sack') { head = 'SACKED!'; color = C.green; detail = `${sim.tackler ? `${who(sim.tackler)} - ` : ''}LOSS OF ${yd(-n)}`; }
    else if (line.kind === 'inc') { head = line.down === 4 ? 'STOPPED!' : 'INCOMPLETE'; color = C.green; detail = sim.miss?.text ?? 'NOBODY THERE'; }
    else if (line.kind === 'run' && n < 0) { head = 'TACKLE FOR LOSS!'; color = C.green; detail = `${sim.tackler ? who(sim.tackler) : who(sim.carrier)} - LOSS OF ${yd(-n)}`; }
    else { head = line.first ? 'FIRST DOWN' : line.down === 4 ? 'STOPPED SHORT!' : line.down === 3 ? 'SHORT ON 3RD DOWN' : `${line.kind === 'run' ? 'RUN' : 'CATCH'} FOR ${n}`; color = line.first ? C.orange : line.down >= 3 ? C.green : C.white; detail = `${who(sim.carrier)} ${line.kind === 'run' ? 'RUNS' : 'CATCHES IT'} FOR ${yd(n)}`; }
    const w = Math.max(textWidth(head, 2), textWidth(detail)) + 18, since = this.t - this.doneAt, x = Math.round(lerp(-w, v.left + 4, 1 - Math.pow(1 - clamp(since / 0.22, 0, 1), 3))), y = v.h - Math.min(v.bottom, 8) - 38;
    ctx.fillStyle = LINE; ctx.fillRect(x - 1, y - 1, w + 2, 30);
    ctx.fillStyle = DARK; ctx.fillRect(x, y, w, 28);
    ctx.fillStyle = color; ctx.fillRect(x, y, 3, 28);
    drawText(ctx, head, x + 9, y + 4, { scale: 2, color });
    drawText(ctx, detail, x + 9, y + 19, { color: C.white });
  }
}
