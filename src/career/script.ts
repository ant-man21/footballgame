// The coach's script for the week: a few plays picked for what the other defense likes to do. You run them in practice
// (src/practice.ts), and in the game the coach opens with them if you start. A play you got right in practice is sharp:
// your offense executes it better (SHARP). Skip practice and he calls the same plays, just not sharp.
import { callPlay, PROFILE } from '../cpu';
import type { Call } from '../defense/calls';
import { Drive } from '../drive';
import { PLAYS, type Play } from '../playbook/plays';

/** What a defense likes to do. */
export type Style = 'man' | 'three' | 'two' | 'blitz';
/** say: how the coach puts it ("They ..."); suits: what the plays that beat it say on their cards. */
export const STYLES: Record<Style, { say: string; short: string; suits: string[]; likes: (c: Call) => boolean }> = {
  man: { say: 'play a lot of man to man', short: 'THEY LIKE MAN', suits: ['VS MAN', 'VS COVER 1'], likes: (c) => c.family === 'man' && c.rush.length < 5 },
  three: { say: 'sit in Cover 3 a lot', short: 'THEY LIKE COVER 3', suits: ['VS COVER 3', 'VS ZONE', 'VS SOFT'], likes: (c) => c.coverage === 'COVER 3' },
  two: { say: 'keep two safeties deep', short: 'THEY LIKE TWO DEEP', suits: ['VS COVER 2', 'VS COVER 4', 'VS ZONE'], likes: (c) => c.shell === 'two' },
  blitz: { say: 'blitz a lot', short: 'THEY LIKE TO BLITZ', suits: ['VS BLITZ', 'VS MAN'], likes: (c) => c.rush.length >= 5 },
};
/** How much more often a defense makes the calls it likes. */
const LEAN = 1.8;
export const leanOf = (style: Style) => (c: Call): number => (STYLES[style].likes(c) ? LEAN : 1);
/** The same for a team all season. */
export function styleOf(key: string): Style {
  let h = 7;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (['man', 'three', 'two', 'blitz'] as const)[(h >>> 16) % 4];
}

/** When it's meant to be called: to open the game, on third down, close to the goal line. */
export type When = 'open' | 'third' | 'red';
export interface ScriptPlay { id: string; when: When }
/** This week's script in the save. reps: 0 not run yet, 1 run right (sharp), 2 run, but not right. */
export interface WeekScript { key: string; style: Style; plays: ScriptPlay[]; reps: number[] }
/** Rating points your whole offense gains on a play it has down. */
export const SHARP = 4;

export const playOf = (id: string): Play => PLAYS.find((p) => p.id === id) ?? PLAYS[0];
export const sharpOnes = (s: WeekScript): number => s.reps.filter((r) => r === 1).length;
/** How much of it you got right, 0-1. */
export const sharpShare = (s: WeekScript | undefined, key: string): number => (s?.key === key ? s.reps.filter((r) => r === 1).length / s.reps.length : 0);
/** What a backup's good week of practice does for the QB battle (points of 100). */
export const BATTLE_WEEK = 3;

/** Four to open with (a run, something short, play action, something over the middle), one for third down, one for the goal line. */
export function makeScript(key: string, style: Style): WeekScript {
  const suits = STYLES[style].suits, taken = new Set<string>();
  const weight = (p: Play) => (suits.includes(p.vs) ? 4 : 1) * (style === 'blitz' && p.category === 'quick' ? 1.6 : 1);
  const pick = (pool: Play[]): string => {
    const list = pool.filter((p) => !taken.has(p.id));
    let x = Math.random() * list.reduce((t, p) => t + weight(p), 0);
    const got = list.find((p) => (x -= weight(p)) <= 0) ?? list[0];
    taken.add(got.id);
    return got.id;
  };
  const cat = (...c: string[]) => PLAYS.filter((p) => c.includes(p.category));
  /** What he'd call there anyway, tried a few times. */
  const there = (down: number, ballOn: number, toGo: number, ok: (p: Play) => boolean): Play[] => {
    const d = new Drive(ballOn), list = new Set<Play>();
    d.down = down; d.toGo = toGo;
    for (let i = 0; i < 60; i++) { const p = callPlay(d); if (ok(p) && !taken.has(p.id)) list.add(p); }
    return list.size ? [...list] : cat('quick');
  };
  const first = [pick(PLAYS.filter((p) => p.run === 'hand')), pick(cat('quick', 'core'))];
  if (Math.random() < 0.4) first.reverse();
  const open = [...first, pick(cat('action')), pick(cat('crossers', 'core', 'screen'))];
  const third = pick(there(3, 45, 6, (p) => !p.run && (PROFILE.get(p.id) ?? []).filter((d) => d >= 6 && d <= 16).length >= 2));
  const red = pick(there(1, 94, 6, (p) => p.run !== 'sneak' && p.category !== 'shots' && p.category !== 'screen'));
  return { key, style, plays: [...open.map((id): ScriptPlay => ({ id, when: 'open' })), { id: third, when: 'third' }, { id: red, when: 'red' }], reps: [0, 0, 0, 0, 0, 0] };
}

/** The script as a game uses it. open: you start, so the coach opens with it; used: how often each was called; tally: what the sharp ones did. */
export interface GameScript { style: Style; plays: ScriptPlay[]; sharp: boolean[]; open: boolean; used: number[]; tally: { n: number; yds: number; td: number } }
export const gameScript = (w: WeekScript, open: boolean): GameScript => ({ style: w.style, plays: w.plays, sharp: w.reps.map((r) => r === 1), open, used: w.plays.map(() => 0), tally: { n: 0, yds: 0, td: 0 } });

/** Does this play suit the situation? */
function fits(when: When, d: Drive): boolean {
  const room = 100 - d.ballOn;
  if (when === 'third') return d.down >= 3 && d.toGo >= 4 && d.toGo <= 10 && room > d.toGo;
  if (when === 'red') return room <= 10 && d.down <= 3;
  return d.down <= 2 && d.toGo >= 2 && d.toGo <= 12 && room > 12;
}
/** The next one on the script here (its number), or -1: everything for this situation has been called. */
export function nextOn(s: GameScript, d: Drive): number {
  return s.plays.findIndex((p, i) => !s.used[i] && (p.when !== 'open' || s.open) && fits(p.when, d));
}
/** What the coach calls from the script: the next one, later now and then a sharp one again. Null: he calls something else. */
export function coachScript(s: GameScript, d: Drive, last: string | null): Play | null {
  const n = nextOn(s, d);
  if (n >= 0) return playOf(s.plays[n].id);
  const again = s.plays.filter((p, i) => s.sharp[i] && p.id !== last && fits(p.when, d));
  return again.length && Math.random() < 0.3 ? playOf(again[Math.floor(Math.random() * again.length)].id) : null;
}
export const whenText = (s: { plays: ScriptPlay[] }, i: number): string => ({ open: `Opener ${i + 1}`, third: '3rd and 6', red: 'Goal line' })[s.plays[i].when];
