// Who's on the field: the defense's personnel packages, and when it changes them.
// Stop the run without an extra man and they can afford another corner; get gashed and a linebacker comes in for a safety.
import { clamp } from '../util';
import type { Call, DefId, DefKind } from './calls';
import { DEF_BASE } from './calls';

export type Pack = 'dime' | 'nickel' | 'base' | 'heavy';
export const PACKS: Pack[] = ['dime', 'nickel', 'base', 'heavy']; // lightest first

/** Who plays a spot in a package that isn't its usual man: the roster slot, or a man off the bench (DB, JACK). */
const SWAPS: Record<Pack, Partial<Record<DefId, { slot: 'NB' | 'DB' | 'JACK'; kind: DefKind }>>> = {
  dime: { SAM: { slot: 'NB', kind: 'db' }, WILL: { slot: 'DB', kind: 'db' } }, // six defensive backs: one linebacker left
  nickel: { SAM: { slot: 'NB', kind: 'db' } },
  base: {},
  heavy: { SS: { slot: 'JACK', kind: 'lb' } }, // a fourth linebacker for a safety: eight in the box
};
export const slotIn = (id: DefId, pack: Pack): string => SWAPS[pack][id]?.slot ?? id;
export const kindIn = (id: DefId, pack: Pack): DefKind => SWAPS[pack][id]?.kind ?? DEF_BASE[id].kind;

/** What they send out against this many wide receivers; shift = men lighter (-) or heavier (+) than that. */
export const packFor = (wideouts: number, shift = 0): Pack => PACKS[clamp((wideouts >= 3 ? 1 : 2) + shift, 0, 3)];

/** Calls that suit the people on the field: four linebackers don't play two deep; a light box needn't gamble. */
export const suits = (pack: Pack, c: Call): number =>
  pack === 'heavy' ? (c.shell === 'two' ? 0.15 : c.rush.length >= 5 ? 1.3 : 1) : pack === 'dime' ? (c.shell === 'two' ? 1.25 : c.shell === 'zero' ? 0.6 : 1) : 1;

export interface Situation {
  gains: number[]; // the offense's last carries (yards, newest last)
  down: number; toGo: number; room: number; // yards to the goal line
  late?: boolean; // the clock is running out: they have to throw
  lean?: number; // -1 (they never run) .. +1 (all the time)
}

/** What the last six carries tell the defense: -1 they're stuffing it (get lighter) .. +1 / +2 they're getting run over. */
export function runTrend(gains: number[]): number {
  const last = gains.slice(-6);
  if (last.length < 4) return 0;
  const mean = last.reduce((s, g) => s + Math.min(g, 15), 0) / last.length; // (one long one isn't a trend)
  return mean < 3 ? -1 : mean > 8.5 ? 2 : mean > 5.8 ? 1 : 0;
}

/** How many men lighter (-) or heavier (+) than usual they go for the next snap. */
export function subs(s: Situation): number {
  const t = runTrend(s.gains);
  if (s.late || (s.down >= 3 && s.toGo >= 7)) return Math.min(t, 0) - 1; // a throw is coming
  if (s.room <= 3 || (s.down >= 3 && s.toGo <= 1)) return Math.max(t, 0) + 1; // a pile is coming
  return t === 0 && (s.lean ?? 0) < -0.75 ? -1 : t; // (they never run: why keep a linebacker out there)
}
