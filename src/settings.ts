// Player settings, remembered on this device.

export type Difficulty = 'rookie' | 'pro' | 'allpro';
export type Speed = 'slow' | 'normal' | 'fast';
export type AimPref = 'pull' | 'aim';
export type Camera = 'close' | 'normal' | 'wide';
export type QuarterLen = '1' | '1.5' | '2' | '2.5' | '3' | '3.5' | '4'; // minutes

/** defense: in PLAY NOW games you play both sides, or offense only (the other team's drives are simulated; a career has its own choice). */
/** drives: how a simulated drive of theirs is shown. */
export interface Settings { difficulty: Difficulty; speed: Speed; aim: AimPref; quarter: QuarterLen; defense: 'play' | 'sim'; drives: 'show' | 'result'; camera: Camera }

export const DIFFICULTIES: { id: Difficulty; name: string }[] = [
  { id: 'rookie', name: 'ROOKIE' }, { id: 'pro', name: 'PRO' }, { id: 'allpro', name: 'ALL-PRO' },
];
export const QUARTERS: { id: QuarterLen; name: string }[] = (['1', '1.5', '2', '2.5', '3', '3.5', '4'] as QuarterLen[])
  .map((id) => { const s = Math.round(Number(id) * 60); return { id, name: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }; });
export const CAMERAS: { id: Camera; name: string }[] = [{ id: 'close', name: 'CLOSE' }, { id: 'normal', name: 'NORMAL' }, { id: 'wide', name: 'WIDE' }];
/** How much closer than the look that just fits every receiver (`Stage.frame`). */
export const CAMERA_LOOK: Record<Camera, number> = { close: 1.16, normal: 1, wide: 0.87 };
export const AIMS: { id: AimPref; name: string }[] = [{ id: 'pull', name: 'PULL' }, { id: 'aim', name: 'AIM' }];
export const SIDES: { id: Settings['defense']; name: string }[] = [{ id: 'play', name: 'BOTH SIDES' }, { id: 'sim', name: 'OFFENSE ONLY' }];
export const DRIVES: { id: Settings['drives']; name: string }[] = [{ id: 'show', name: 'HIGHLIGHTS' }, { id: 'result', name: 'RESULT ONLY' }];
export const SPEEDS: { id: Speed; name: string }[] = [
  { id: 'slow', name: 'SLOW' }, { id: 'normal', name: 'NORMAL' }, { id: 'fast', name: 'FAST' },
];

/**
 * How the CPU-controlled team plays at each difficulty. Mostly it's the CPU
 * roster's strength (rating points vs an average team); a little help on
 * contested catches and a pickier CPU quarterback on the easier levels.
 */
export const DIFFICULTY_TUNING: Record<Difficulty, { strength: number; speed: number; react: number; catchBonus: number; qbPicky: number }> = {
  rookie: { strength: -6, speed: 1, react: 0, catchBonus: 0.05, qbPicky: 5 },
  pro: { strength: 0, speed: 1, react: 0, catchBonus: 0.01, qbPicky: 2 },
  allpro: { strength: 5, speed: 1, react: 0, catchBonus: 0, qbPicky: 0 },
};

/** Game speed scales the whole simulation together, so timing feels the same, just slower or faster. */
export const SPEED_FACTOR: Record<Speed, number> = { slow: 0.82, normal: 1, fast: 1.15 };

const KEY = 'footballgame.settings';
const DEFAULTS: Settings = { difficulty: 'pro', speed: 'normal', aim: 'pull', quarter: '2.5', defense: 'play', drives: 'show', camera: 'normal' };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULTS, ...JSON.parse(raw) } as Settings;
      const lists = { difficulty: DIFFICULTIES, speed: SPEEDS, aim: AIMS, quarter: QUARTERS, defense: SIDES, drives: DRIVES, camera: CAMERAS };
      for (const k of Object.keys(lists) as (keyof typeof lists)[]) if (!lists[k].some((o) => o.id === s[k])) Object.assign(s, { [k]: DEFAULTS[k] }); // (older saves: 5 or 8 minute quarters)
      return s;
    }
  } catch { /* private mode etc. */ }
  return { ...DEFAULTS };
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function cycle<T extends { id: string }>(list: T[], cur: string, dir: number): T['id'] {
  const i = list.findIndex((x) => x.id === cur);
  return list[(i + dir + list.length) % list.length].id;
}

/** A career's quarter length is kept in seconds: its name (2:30), and the next one up or down. */
export const quarterName = (secs: number): string => `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')}`;
export function stepQuarter(secs: number, dir: number): number {
  const near = QUARTERS.reduce((a, b) => (Math.abs(Number(b.id) * 60 - secs) < Math.abs(Number(a.id) * 60 - secs) ? b : a));
  return Number(cycle(QUARTERS, near.id, dir)) * 60;
}
