// The paper's photographer. He's at every game you play and takes a picture when something happens: the catch, a beaten
// tackler, the ball crossing the line. The best one of the game is printed with the story the next morning.
import type { Game } from './game';
import type { Actor, Sim } from './sim';
import type { Stage } from './stage';
import { LOS_Y, YD } from './config';

/** A photo: `w` by `h` dots, as the field was drawn. */
export interface Shot { w: number; h: number; dots: Uint32Array }
export interface Photo { c: HTMLCanvasElement; id: number; what: string; worth: number }

const SHAPE = 1.62; // as wide as it's high
let count = 0;
const paper = (s: Shot): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = s.w; c.height = s.h;
  const img = new ImageData(s.w, s.h);
  new Uint32Array(img.data.buffer).set(s.dots);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
};

export class Photographer {
  best: Photo | null = null;
  private sim: Sim | null = null;
  private roll: { at: 'catch' | 'beat' | 'end'; shot: Shot }[] = [];
  private was = '';
  private beaten: Sim['beat'] = null;
  private due: { at: 'catch' | 'beat' | 'end'; in: number } | null = null; // in so many frames
  private printed = false;

  /** A new game: an empty roll. */
  load(): void { this.best = null; this.roll = []; this.sim = null; }

  /** After every frame of a game. */
  tick(g: Game): void {
    const s = g.sim;
    if ((g.screen !== 'play' && g.screen !== 'banner') || g.pauseOpen || g.paused || g.autoplay || !g.onOffense) { this.roll = []; this.was = s.phase; return; }
    if (s !== this.sim || s.phase === 'presnap') { this.sim = s; this.roll = []; this.was = s.phase; this.beaten = s.beat; this.due = null; this.printed = false; return; }
    const now = s.phase;
    if (this.was === 'air' && (now === 'run' || (now === 'done' && s.result === 'catch'))) this.due = { at: 'catch', in: 2 };
    else if (now === 'run' && s.beat && s.beat !== this.beaten && s.beat.kind !== 'pancake') this.due = { at: 'beat', in: 6 };
    else if (now === 'done' && this.was === 'run' && s.touchdown) this.due = { at: 'end', in: 1 };
    this.beaten = s.beat; this.was = now;
    const who = s.carrier ?? s.ball?.carrier ?? null;
    if (this.due && who && --this.due.in <= 0) { this.take(g.stage, who, this.due.at); this.due = null; }
    else if (now === 'done' && !this.due && !this.printed) { this.printed = true; this.pick(s); }
  }
  private take(stage: Stage, p: Actor, at: 'catch' | 'beat' | 'end'): void {
    const roll = this.roll;
    stage.shutter = { p, yards: at === 'end' ? 10.5 : 9, shape: SHAPE, got: (shot) => { roll.push({ at, shot }); } };
  }
  /** The play is over: is it worth the front page, and which picture of it? */
  private pick(s: Sim): void {
    if (!this.roll.length || (s.result !== 'catch' && s.result !== 'run')) return;
    const fancy = !!s.how && s.how !== 'stride', gain = Math.round((LOS_Y - s.spotY) / YD);
    const worth = gain + (s.touchdown ? 45 : 0) + (fancy ? 18 : 0) + (s.mossed ? 12 : 0) + s.broken * 6;
    if (worth < 14 || (this.best && worth <= this.best.worth)) return;
    const get = (at: string) => this.roll.filter((q) => q.at === at).at(-1), c = s.ball?.carrier, name = (a: Actor | null | undefined) => a?.pl?.name ?? '';
    const shot = (fancy ? get('catch') : undefined) ?? get('beat') ?? (s.touchdown ? get('end') : undefined) ?? get('catch') ?? this.roll[0], qb = c === s.qb;
    const far = `${gain} yard${gain === 1 ? '' : 's'}${s.touchdown ? ' and a touchdown' : ''}`;
    this.best = { c: paper(shot.shot), id: ++count, worth, what: s.result === 'catch' ? `|${name(c)}| ${s.mossed ? 'goes over everybody for' : s.how === 'dive' ? 'lays out for' : s.how === 'onehand' ? 'needs one hand for' : s.how === 'toe' ? 'stays in bounds for' : 'takes this one for'} ${far}.` : qb ? `@ runs for ${far}.` : `|${name(c)}| runs for ${far}.` };
  }
}
