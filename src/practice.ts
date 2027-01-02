// Practice: one play after another, no clock, no score (Game.practice). Either any play you like against any defense, as
// often as you like, or the coach's script for the week (career/script.ts): each play once, and once more if it didn't work.
import { type ScriptPlay, type Style, playOf } from './career/script';
import type { Call } from './defense/calls';
import { PLAYS, type Play } from './playbook/plays';
import { HASH_YD } from './sim';

export interface PracticeSetup {
  script?: { plays: ScriptPlay[]; reps: number[] }; // the coach's (reps is filled in as you go); otherwise you pick
  style?: Style; // the defense plays like this week's opponent
  onRep?: () => void; // a play of the script is settled
  onDone: () => void;
}
/** One snap: where, what has to come of it. */
export interface Rep { play: Play; ballOn: number; down: number; toGo: number; ballX: number; need: string }

const SPOTS = [{ name: 'OWN 30', ballOn: 30 }, { name: 'MIDFIELD', ballOn: 50 }, { name: 'THEIR 20', ballOn: 80 }, { name: 'GOAL LINE', ballOn: 95 }];
const OPENERS = [30, 42, 35, 55]; // where the first plays of the script are run from
const any = <T>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)];

export class Practice {
  play: Play = PLAYS[0];
  random = false; // another play every time
  call: Call | null = null; // the defense you asked for
  spot = 0;
  choosing: boolean; // the play selection is open
  private tries = 0; // at the script play you're on
  private hash = 0;
  constructor(readonly o: PracticeSetup) { this.choosing = !o.script; }

  /** The script play you're on, -1 when you're through. */
  get at(): number { return this.o.script ? this.o.script.reps.indexOf(0) : -1; }
  get spotName(): string { return SPOTS[this.spot].name; }
  nextSpot(): void { this.spot = (this.spot + 1) % SPOTS.length; }
  /** The ball goes somewhere else across the field. */
  place(): void { this.hash = any([-HASH_YD, 0, HASH_YD]); if (this.random) this.play = any(PLAYS.filter((p) => p.id !== this.play.id && p.id !== 'hail-mary')); }

  /** The next snap; null: the script is done. */
  get rep(): Rep | null {
    const s = this.o.script;
    if (!s) { const { ballOn } = SPOTS[this.spot]; return { play: this.play, ballOn, down: 1, toGo: Math.min(10, 100 - ballOn), ballX: this.hash, need: '' }; }
    const i = this.at;
    if (i < 0) return null;
    const p = s.plays[i], play = playOf(p.id);
    if (p.when === 'third') return { play, ballOn: 45, down: 3, toGo: 6, ballX: HASH_YD, need: 'Move the chains' };
    if (p.when === 'red') return { play, ballOn: 94, down: 1, toGo: 6, ballX: 0, need: 'Score, or get to the 2' };
    return { play, ballOn: OPENERS[i % 4], down: 1, toGo: 10, ballX: [0, -HASH_YD, HASH_YD, 0][i % 4], need: 'Get 4 yards' };
  }

  /** A play is over: was it what the coach wanted? Returns what he says. */
  after(result: string, yards: number, td: boolean): { text: string; ok: boolean } | null {
    const s = this.o.script, i = this.at;
    if (!s || i < 0) return null;
    const when = s.plays[i].when, ok = td || (result !== 'int' && yards >= (when === 'third' ? 6 : 4));
    if (!ok && ++this.tries < 2) return { text: 'Once more', ok };
    this.tries = 0;
    s.reps[i] = ok ? 1 : 2;
    this.o.onRep?.();
    return { text: ok ? 'Good. That one is sharp' : 'Not there yet. Next one', ok };
  }
}
