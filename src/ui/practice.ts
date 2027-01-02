// The practice page of a career: the coach's plays for this week (career/script.ts), which ones you have down, and the
// way onto the practice field. The same in high school and college.
import { type WeekScript, STYLES, playOf, sharpOnes, whenText } from '../career/script';
import { C } from '../config';
import { drawPlayArt } from '../playart';
import { write } from '../type';
import type { View } from '../view';
import type { Book } from './book';
import { T, box, label, rect, slant } from './kit';
import { SIDE, frame, prose } from './pages';
import { nice, say } from './words';

export interface PracticeDay {
  script: WeekScript;
  coach: string; // "Coach Holt"
  opp: string; // the other team's town or school
  backup: boolean;
  run: () => void; // the script
  free: () => void; // any play
  game: () => void;
  back: () => void;
}

export function practicePage(book: Book, ctx: CanvasRenderingContext2D, v: View, d: PracticeDay): void {
  const s = d.script, F = frame(v, false), land = v.landscape, done = !s.reps.includes(0), begun = s.reps.some((r) => r > 0), w = v.w - 2 * SIDE;
  book.back(ctx, v, 'PRACTICE', d.back, begun ? `${sharpOnes(s)} of ${s.plays.length} sharp` : '');
  const tell = `${d.coach}: \u201c${d.opp} ${STYLES[s.style].say.replace(/^(play|sit|keep|blitz)/, (m) => ({ play: 'plays', sit: 'sits', keep: 'keeps', blitz: 'blitzes' })[m]!)}. ${d.backup ? 'If you get in, we call these.' : 'We open with these.'}\u201d`;
  const y0 = land ? F.top : F.tabs + 4, y1 = prose(ctx, tell, SIDE, y0, w, { color: C.white, size: 5.2 }) + 3;
  const why = d.backup ? 'A play you run right is sharp when you get in, and the coach notices. Skip it and nothing is lost.' : 'A play you run right is sharp in the game: better blocks, better throws. Skip it and he still calls them.';
  const bh = land ? 22 : 28, by = v.h - bh - (land ? 7 : 10), foot = by - (land ? 5 : 24), cols = land ? 3 : 2, rows = 6 / cols, cw = (w - 4 * (cols - 1)) / cols, ch = (foot - y1 - 4 * (rows - 1)) / rows;
  s.plays.forEach((p, i) => {
    const play = playOf(p.id), r = rect(SIDE + (i % cols) * (cw + 4), y1 + Math.floor(i / cols) * (ch + 4), cw, ch), art = r.h - 20;
    box(ctx, r, T.raise);
    drawPlayArt(ctx, play, r.x + 2, r.y + 2, r.w - 4, art);
    write(ctx, nice(play.name), r.x + 5, r.y + art + 4.5, { size: 5.6, face: 'bold', max: r.w - 10 });
    const vs = write(ctx, say(play.vs).replace(/^Vs/, 'vs'), r.x + r.w - 5, r.y + art + 13, { size: 4.4, align: 'right', color: T.dim });
    write(ctx, whenText(s, i), r.x + 5, r.y + art + 13, { size: 4.4, color: T.dim, max: r.w - vs - 14 });
    if (s.reps[i]) { const q = rect(r.x + r.w - 30, r.y + 4, 26, 9); slant(ctx, q, s.reps[i] === 1 ? C.green : T.line, 2); label(ctx, q, s.reps[i] === 1 ? 'Sharp' : 'Missed', s.reps[i] === 1 ? C.ink : C.white, { face: 'bold', size: 4.8 }); }
  });
  const side = 62, gw = land ? 120 : w - side - 4, gx = v.w - SIDE - gw;
  prose(ctx, why, SIDE, land ? by + 3 : by - 19, land ? gx - side - 4 - SIDE - 8 : w, { size: 4.6 });
  book.button(ctx, 'free', rect(gx - side - 4, by, side, bh), 'Any play', d.free);
  book.go(ctx, 'run', rect(gx, by, gw, bh), done ? 'GAME DAY' : begun ? 'GO ON' : 'RUN THE SCRIPT', done ? d.game : d.run);
}
