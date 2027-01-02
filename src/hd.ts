// How fine the HUD and the menus are drawn: canvas pixels per logical pixel. The phone's own screen pixels in the menus
// (about 6.5 on an iPhone), two thirds of that during a game (main.ts sets it, and the transform that goes with it).
export let HD = 3;
export const setHD = (n: number): void => { HD = n; };

/** A stable jersey number and skin tone for a player (from his name and position). */
export function identity(name: string, kind: string): { num: number; skin: number } {
  let h = 2166136261;
  for (const ch of name + kind) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const ranges: Record<string, [number, number]> = {
    qb: [1, 19], wr: [1, 19], rb: [20, 49], te: [80, 89], ol: [50, 79], dl: [90, 99], lb: [40, 59], db: [20, 39],
  };
  const [lo, hi] = ranges[kind] ?? [1, 99];
  return { num: lo + (h % (hi - lo + 1)), skin: (h >>> 8) % 5 };
}
