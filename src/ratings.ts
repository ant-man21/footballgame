// Player ratings (0-99) and team rosters.
//
// Every rating is judged against the norm for the player's position: a player
// rated exactly at his position's norm plays exactly like the game's base
// tuning, better players move away from that. So rosters change how players
// play without changing the overall balance.

import { DEF_BASE, type DefId } from './defense/calls';
import { type Pack, slotIn } from './defense/subs';

export interface Ratings {
  spd: number; // speed
  hnd: number; // hands: catch reach, contested catches
  rte: number; // route running: sharper cuts (harder for man coverage to stay with)
  blk: number; // blocking: pass protection and downfield blocks
  elu: number; // elusiveness: breaking tackles after the catch
  acc: number; // QB accuracy: how tight the landing oval is
  arm: number; // QB arm: max distance and ball speed
  dec: number; // QB decisions (CPU): how patient / how good his reads are
  rsh: number; // pass rush: beating blocks
  cov: number; // coverage: reaction to the throw, reading cuts
  bsk: number; // ball skills: turning contested balls into picks
  tkl: number; // tackling
}
export type RatingKey = keyof Ratings;
export const RATING_KEYS: RatingKey[] = ['spd', 'hnd', 'rte', 'blk', 'elu', 'acc', 'arm', 'dec', 'rsh', 'cov', 'bsk', 'tkl'];

export type Pos = 'QB' | 'WR' | 'TE' | 'RB' | 'OL' | 'DL' | 'LB' | 'CB' | 'S' | 'NB';

/** The norm for each position (an average starter). Missing keys don't matter for that position. */
const NORMS: Record<Pos, Partial<Ratings>> = {
  QB: { acc: 78, arm: 78, dec: 76, spd: 60 },
  WR: { spd: 86, hnd: 78, rte: 78, elu: 74, blk: 55 },
  TE: { spd: 74, hnd: 76, rte: 70, elu: 66, blk: 72 },
  RB: { spd: 84, hnd: 70, rte: 66, elu: 80, blk: 66 },
  OL: { blk: 78, spd: 50 },
  DL: { rsh: 76, tkl: 72, spd: 64 },
  LB: { cov: 70, tkl: 80, rsh: 70, spd: 74, bsk: 58 },
  CB: { spd: 87, cov: 80, bsk: 70, tkl: 66 },
  S: { spd: 84, cov: 77, bsk: 72, tkl: 76 },
  NB: { spd: 85, cov: 78, bsk: 68, tkl: 68 },
};
/** Which ratings matter for a position's overall, and how much. */
const OVR_WEIGHTS: Record<Pos, Partial<Record<RatingKey, number>>> = {
  QB: { acc: 4, arm: 2, dec: 3, spd: 1.2, elu: 0.4 }, // a QB who can run is worth more now there's a run game
  WR: { spd: 3, hnd: 3, rte: 3, elu: 1 },
  TE: { hnd: 3, blk: 3, rte: 2, spd: 1 },
  RB: { spd: 3, elu: 3, hnd: 2, blk: 1 },
  OL: { blk: 5, spd: 0.5 },
  DL: { rsh: 4, tkl: 2, spd: 1 },
  LB: { tkl: 3, cov: 3, rsh: 1, spd: 2 },
  CB: { cov: 4, spd: 3, bsk: 2, tkl: 1 },
  S: { cov: 3, spd: 2, bsk: 2, tkl: 2 },
  NB: { cov: 4, spd: 3, bsk: 2, tkl: 1 },
};

export interface Player { slot: string; pos: Pos; name: string; r: Ratings; ovr: number }
/**
 * tier: the level of play, as a shift of every position norm (0 = the base game,
 * high school is well below). Ratings are judged against the tier's norms on the
 * field, so an average high school starter plays like the base tuning there.
 */
export interface Roster { name: string; players: Player[]; tier?: number }

const NUMBERS: Record<Pos, [number, number][]> = { // what each position may wear, the usual range first
  NB: [[20, 39], [1, 19]], QB: [[1, 19]], WR: [[1, 19], [80, 89]], RB: [[20, 49], [1, 19]], TE: [[80, 89], [40, 49]], OL: [[50, 79]], DL: [[90, 99], [50, 79]], LB: [[40, 59], [1, 39]], CB: [[20, 39], [1, 19]], S: [[20, 49], [1, 19]],
};
const jerseys = new WeakMap<Player, number>();
/** Hands out the jerseys: everybody on a team has his own number, the same one every time (it comes from his name). */
export function dress(team: Roster): void {
  if (!team.players[0] || jerseys.has(team.players[0])) return;
  const taken = new Set<number>();
  for (const p of [...team.players, ...(['DB', 'JACK'] as const).map((s) => bench(team, s)).filter((p): p is Player => !!p)]) {
    let h = 2166136261;
    for (const c of p.name + p.pos) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const free = NUMBERS[p.pos].map(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((n) => !taken.has(n))).find((l) => l.length) ?? [h % 100];
    const n = free[h % free.length];
    taken.add(n);
    jerseys.set(p, n);
  }
}
export const jerseyOf = (p: Player | undefined): number | undefined => p && jerseys.get(p);

/** Slots on the field and their positions. Offense: QB, line, X/H/Y/Z/RB. Defense: the DEF_BASE ids plus a nickel. */
const OFF_SLOTS: [string, Pos][] = [
  ['QB', 'QB'], ['X', 'WR'], ['Z', 'WR'], ['H', 'WR'], ['Y', 'WR'], ['TE', 'TE'], ['RB', 'RB'],
  ['OL0', 'OL'], ['OL1', 'OL'], ['OL2', 'OL'], ['OL3', 'OL'], ['OL4', 'OL'],
];
const DEF_POS: Record<DefId, Pos> = {
  DE_L: 'DL', DT_L: 'DL', DT_R: 'DL', DE_R: 'DL', WILL: 'LB', MIKE: 'LB', SAM: 'LB', CB_L: 'CB', CB_R: 'CB', FS: 'S', SS: 'S',
};

const FIRST = 'ABCDEFGHJKLMNPRSTVW';
const LAST = ['MOORE', 'HAYES', 'PRICE', 'BROOKS', 'WARD', 'FOSTER', 'GRAY', 'BELL', 'REED', 'COLE', 'LANE', 'WEST', 'PAGE',
  'STONE', 'NASH', 'BURKE', 'HALE', 'CROSS', 'FORD', 'DEAN', 'MARSH', 'POPE', 'HART', 'RHODES', 'BOONE', 'CASH', 'DRAKE',
  'FROST', 'GAINES', 'HOLT', 'KNOX', 'LOWE', 'MAYS', 'NOLAN', 'OWENS', 'PRUITT', 'QUINN', 'RIDLEY', 'SHAW', 'TATE', 'VANCE',
  'WADE', 'YATES', 'ZANE', 'BLAKE', 'CRUZ', 'DIAZ', 'ELLIS', 'FLYNN', 'GREER'];

const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const clampR = (v: number, tier = 0) => Math.max(40 + Math.min(0, tier), Math.min(99, Math.round(v)));

export function overall(pos: Pos, r: Ratings): number {
  const w = OVR_WEIGHTS[pos];
  let s = 0, n = 0;
  for (const [k, wt] of Object.entries(w) as [RatingKey, number][]) { s += r[k] * wt; n += wt; }
  return Math.round(s / n);
}

export function makePlayer(slot: string, pos: Pos, strength: number, used: Set<string>, tier = 0): Player {
  const norm = NORMS[pos];
  const r = {} as Ratings;
  const talent = rnd(-6, 6); // some players are just better
  for (const k of RATING_KEYS) r[k] = clampR((norm[k] ?? 55) + tier + strength + talent + rnd(-6, 6), tier);
  let name = '';
  do { name = `${FIRST[Math.floor(Math.random() * FIRST.length)]}.${LAST[Math.floor(Math.random() * LAST.length)]}`; } while (used.has(name));
  used.add(name);
  return { slot, pos, name, r, ovr: overall(pos, r) };
}

/** A new roster. strength shifts every rating (0 = league average starters); tier is the level of play (see Roster). */
export function makeRoster(name: string, strength = 0, tier = 0): Roster {
  const used = new Set<string>();
  const players = [
    ...OFF_SLOTS.map(([slot, pos]) => makePlayer(slot, pos, strength, used, tier)),
    ...(Object.keys(DEF_BASE) as DefId[]).map((id) => makePlayer(id, DEF_POS[id], strength, used, tier)),
    makePlayer('NB', 'NB', strength, used, tier),
  ];
  return tier ? { name, players, tier } : { name, players };
}

/** Makes everybody on a team this much better (or worse): the difficulty changed during a game. */
export function shiftRoster(t: Roster, by: number): void {
  for (const p of t.players) { for (const k of RATING_KEYS) p.r[k] = clampR(p.r[k] + by, t.tier); p.ovr = overall(p.pos, p.r); }
}

/** The norm for a position and rating at a tier. */
export const normFor = (pos: Pos, k: RatingKey, tier = 0) => (NORMS[pos][k] ?? 55) + tier;

/** How strong a roster's offense and defense are next to an average one of its level (rating points), for the quick-sim. */
export function rosterUnits(t: Roster): { off: number; def: number } {
  const mean = (d: boolean) => {
    const l = t.players.filter((p) => ['DL', 'LB', 'CB', 'S', 'NB'].includes(p.pos) === d);
    const norm = (pos: Pos) => overall(pos, Object.fromEntries(RATING_KEYS.map((k) => [k, normFor(pos, k, t.tier)])) as unknown as Ratings);
    return l.reduce((s, p) => s + p.ovr - norm(p.pos), 0) / Math.max(1, l.length);
  };
  return { off: mean(false), def: mean(true) };
}
export const teamOvr = (t: Roster) => Math.round(t.players.reduce((s, p) => s + p.ovr, 0) / t.players.length);

/** How far a rating is from the norm for this player's position (in rating points). */
export function delta(p: Player | undefined, k: RatingKey): number {
  if (!p) return 0;
  return p.r[k] - (NORMS[p.pos][k] ?? 55);
}

/**
 * The player in a given spot on the field. Offense: the formation spot id
 * (X/H/Y/Z/RB; an in-line Y is the tight end) or OLn / QB. Defense: the DEF id,
 * or whoever plays that spot in a personnel package (defense/subs.ts).
 */
export function playerFor(t: Roster, side: 'off' | 'def', id: string, opts: { te?: boolean; pack?: Pack } = {}): Player | undefined {
  let slot = id;
  if (side === 'off' && id === 'Y' && opts.te) slot = 'TE';
  if (side === 'def' && opts.pack) slot = slotIn(id as DefId, opts.pack);
  if (slot === 'DB' || slot === 'JACK') return bench(t, slot);
  return t.players.find((p) => p.slot === slot);
}

/**
 * Two men off the bench who only play in some packages: a sixth defensive back and a fourth linebacker. They aren't on
 * the 24-man roster; each is a step behind the man he backs up (the nickel, the SAM), so he grows with him.
 */
const benched = new WeakMap<Player, Player>();
export function bench(t: Roster, slot: 'DB' | 'JACK'): Player | undefined {
  const of = t.players.find((p) => p.slot === (slot === 'DB' ? 'NB' : 'SAM'));
  if (!of) return undefined;
  let p = benched.get(of);
  if (!p) {
    let h = 7;
    for (const c of of.name) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    p = { slot, pos: of.pos, name: `${FIRST[h % FIRST.length]}.${LAST[(h >>> 8) % LAST.length]}`, r: { ...of.r }, ovr: 0 };
    benched.set(of, p);
  }
  for (const k of RATING_KEYS) p.r[k] = Math.max(30, of.r[k] - 4);
  p.ovr = overall(of.pos, p.r);
  return p;
}

/** Up front, on one scale (an average line or front of this level = 78 + the tier): the blockers of one team against the front seven of another. */
export function trenches(off: Roster, def: Roster): { line: number; front: number } {
  const mean = (t: Roster, pick: (p: Player) => number | null) => { const l = t.players.map(pick).filter((v): v is number => v !== null); return l.reduce((s, v) => s + v, 0) / Math.max(1, l.length) - (t.tier ?? 0); };
  const line = mean(off, (p) => (p.pos === 'OL' || p.pos === 'TE' ? delta(p, 'blk') : null));
  const front = mean(def, (p) => (p.pos === 'DL' ? (delta(p, 'rsh') + delta(p, 'tkl')) / 2 : p.pos === 'LB' ? delta(p, 'tkl') : null));
  return { line: Math.round(78 + (off.tier ?? 0) + line), front: Math.round(78 + (def.tier ?? 0) + front) };
}

const KEY = 'footballgame.roster';
export function loadRoster(): Roster {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const t = JSON.parse(raw) as Roster;
      if (t.players?.length === 24) return t;
    }
  } catch { /* fall through */ }
  const t = makeRoster('YOU');
  saveRoster(t);
  return t;
}
export function saveRoster(t: Roster): void {
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* ignore */ }
}
