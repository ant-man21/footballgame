import { FORMATIONS, type FormationKey } from './formations';
import type { RouteKey } from './routes';

// The playbook. Plays are grouped into categories so the menu can grow:
// add a category here and plays that use it, and the menu picks them up.

export type CategoryId = 'quick' | 'core' | 'crossers' | 'shots' | 'screen' | 'run' | 'action';
export const CATEGORIES: { id: CategoryId; name: string }[] = [
  { id: 'quick', name: 'QUICK' },
  { id: 'core', name: 'CORE' },
  { id: 'crossers', name: 'CROSS' },
  { id: 'shots', name: 'SHOTS' },
  { id: 'screen', name: 'SCREEN' },
  { id: 'run', name: 'RUN' },
  { id: 'action', name: 'PA' }, // play action
];

export interface PlayRoute {
  who: string; // formation spot id
  route: RouteKey | 'block' | 'stalk'; // stalk: block the defender over him
  flip?: boolean; // run the route toward the other side
}

export interface Play {
  id: string;
  name: string;
  category: CategoryId;
  formation: FormationKey;
  vs: string; // what it is good against, shown on the card
  routes: PlayRoute[];
  /** Screens: these linemen (0-4, left to right) let their man go and release downfield at `at` sim seconds. */
  screen?: { release: number[]; at: number };
  /** Rollouts: the QB sprints out to this side and throws on the move. */
  rollout?: 'left' | 'right';
  /** Runs: a QB sneak (under center, straight ahead), a QB draw (show pass, then run), or a handoff to the back. */
  run?: 'sneak' | 'draw' | 'hand';
  /** Handoffs: how it's blocked and where it goes. On a pass play: the run it fakes (play action). */
  hand?: Handoff;
}

/**
 * A run by the back. gap: where at the line it's aimed (yards across from the ball). pull: these linemen (0-4, left
 * to right) loop around and lead through the hole. zone = inside, read it and cut back; stretch = outside, bounce it
 * or cut it up; power = double teams and a puller; counter = a false step first; toss = a pitch to the edge;
 * draw = looks like a pass; trap = a lineman is let through on purpose, and the puller hits him from the side. lead: this
 * man (an H-back) goes through the hole ahead of the back.
 */
export interface Handoff { scheme: 'zone' | 'stretch' | 'power' | 'counter' | 'toss' | 'draw' | 'trap'; gap: number; pull?: number[]; lead?: string }

/** The back's way on a handoff (yards across from the ball, yards downfield), for the play card and the grass before the snap. */
export function runPath(play: Play): [number, number][] {
  const h = play.hand!, rb = FORMATIONS[play.formation].skill.find((q) => q.type === 'rb')!, side = Math.sign(h.gap), wide = h.scheme === 'toss' || h.scheme === 'stretch';
  if (h.scheme === 'toss') return [[rb.x, rb.d], [h.gap * 0.72, -4.2], [h.gap, 0.5], [h.gap + side, 9]];
  if (h.scheme === 'counter') return [[rb.x, rb.d], [rb.x - side * 1.6, -4.8], [h.gap, 0], [h.gap + side * 0.6, 9]];
  return [[rb.x, rb.d], [Math.sign(rb.x) * 0.9, -4.4], [h.gap, wide ? -0.5 : 0], [h.gap + side * (wide ? 1.4 : 0.4), 9]];
}

export const PLAYS: Play[] = [
  {
    id: 'slant-flat', name: 'SLANT FLAT', category: 'quick', formation: 'spread', vs: 'VS BLITZ',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'H', route: 'flat' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'slant' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'curl-flat', name: 'CURL FLAT', category: 'quick', formation: 'ace', vs: 'VS ZONE',
    routes: [
      { who: 'X', route: 'curl' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'mesh', name: 'MESH', category: 'crossers', formation: 'spread', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'corner' }, { who: 'H', route: 'drag' },
      { who: 'Y', route: 'dragHigh' }, { who: 'Z', route: 'dig' },
      { who: 'RB', route: 'swing' },
    ],
  },
  {
    id: 'smash', name: 'SMASH', category: 'core', formation: 'spread', vs: 'VS COVER 2',
    routes: [
      { who: 'X', route: 'hitch' }, { who: 'H', route: 'corner' },
      { who: 'Y', route: 'corner' }, { who: 'Z', route: 'hitch' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'stick', name: 'STICK', category: 'quick', formation: 'trips', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'stick' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'quick-outs', name: 'QUICK OUTS', category: 'quick', formation: 'spread', vs: 'VS SOFT',
    routes: [
      { who: 'X', route: 'speedOut' }, { who: 'H', route: 'snag' },
      { who: 'Y', route: 'snag' }, { who: 'Z', route: 'speedOut' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'flood', name: 'FLOOD', category: 'core', formation: 'trips', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'dig' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'sail' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'y-cross', name: 'Y CROSS', category: 'crossers', formation: 'ace', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'go' }, { who: 'Y', route: 'cross' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'levels', name: 'LEVELS', category: 'core', formation: 'trips', vs: 'VS ZONE',
    routes: [
      { who: 'X', route: 'curl' }, { who: 'Y', route: 'in5' },
      { who: 'H', route: 'dig' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'yankee', name: 'YANKEE', category: 'shots', formation: 'ace', vs: 'VS COVER 1',
    routes: [
      { who: 'X', route: 'post' }, { who: 'Y', route: 'block' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'deepOver' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'post-wheel', name: 'POST WHEEL', category: 'shots', formation: 'spread', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'post' }, { who: 'H', route: 'wheel' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'spacing', name: 'SPACING', category: 'quick', formation: 'trips', vs: 'VS ZONE',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'snag' }, { who: 'Z', route: 'hitch' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'snag', name: 'SNAG', category: 'quick', formation: 'trips', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'hitch' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'snag' }, { who: 'Z', route: 'corner' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'dagger', name: 'DAGGER', category: 'core', formation: 'spread', vs: 'VS COVER 1',
    routes: [
      { who: 'X', route: 'deepDig' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'drive', name: 'DRIVE', category: 'crossers', formation: 'ace', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'go' }, { who: 'Y', route: 'shallow' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'dig' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'double-post', name: 'DOUBLE POST', category: 'shots', formation: 'spread', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'post' }, { who: 'H', route: 'skinnyPost' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'sluggo', name: 'SLUGGO', category: 'shots', formation: 'spread', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'sluggo' }, { who: 'H', route: 'flat' },
      { who: 'Y', route: 'curl' }, { who: 'Z', route: 'sluggo' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'out-and-up', name: 'OUT AND UP', category: 'shots', formation: 'trips', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'outAndUp' }, { who: 'Y', route: 'drag' },
      { who: 'H', route: 'curl' }, { who: 'Z', route: 'outAndUp' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'scissors', name: 'SCISSORS', category: 'shots', formation: 'spread', vs: 'VS COVER 4',
    routes: [
      { who: 'X', route: 'post' }, { who: 'H', route: 'corner' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'hail-mary', name: 'HAIL MARY', category: 'shots', formation: 'spread', vs: 'LAST PLAY',
    routes: [
      { who: 'X', route: 'bomb' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'seam' }, { who: 'Z', route: 'bomb' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'hitch-seam', name: 'HITCH SEAM', category: 'quick', formation: 'spread', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'hitch' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'seam' }, { who: 'Z', route: 'hitch' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'mills', name: 'MILLS', category: 'core', formation: 'spread', vs: 'VS COVER 4',
    routes: [
      { who: 'X', route: 'dig' }, { who: 'H', route: 'post' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'shallow', name: 'SHALLOW', category: 'crossers', formation: 'trips', vs: 'VS ZONE',
    routes: [
      { who: 'X', route: 'go' }, { who: 'Y', route: 'shallow' },
      { who: 'H', route: 'dig' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'texas', name: 'TEXAS', category: 'crossers', formation: 'ace', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'go' }, { who: 'Y', route: 'seam' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'dig' },
      { who: 'RB', route: 'angle' },
    ],
  },
  {
    id: 'corner-post', name: 'CORNER POST', category: 'shots', formation: 'spread', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'cornerPost' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'deep-cross', name: 'DEEP CROSS', category: 'shots', formation: 'trips', vs: 'VS COVER 1',
    routes: [
      { who: 'X', route: 'post' }, { who: 'Y', route: 'deepOver' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'rb-screen', name: 'RB SCREEN', category: 'screen', formation: 'spread', vs: 'VS BLITZ',
    screen: { release: [2, 3, 4], at: 0.75 },
    routes: [
      { who: 'X', route: 'go' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'seam' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'screenRB' },
    ],
  },
  {
    id: 'bubble', name: 'BUBBLE', category: 'screen', formation: 'trips', vs: 'VS SOFT',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'Y', route: 'bubble' },
      { who: 'H', route: 'stalk' }, { who: 'Z', route: 'stalk' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'tunnel', name: 'TUNNEL', category: 'screen', formation: 'spread', vs: 'VS MAN',
    screen: { release: [3, 4], at: 0.6 },
    routes: [
      { who: 'X', route: 'go' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'tunnel' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'swing', name: 'SWING SCREEN', category: 'screen', formation: 'spread', vs: 'VS BLITZ',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
      { who: 'RB', route: 'swingOut' },
    ],
  },
  {
    id: 'te-screen', name: 'TE SCREEN', category: 'screen', formation: 'ace', vs: 'VS ZONE',
    screen: { release: [0, 1], at: 0.55 },
    routes: [
      { who: 'X', route: 'go' }, { who: 'Y', route: 'slip' },
      { who: 'H', route: 'drag' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'sprint-out', name: 'SPRINT OUT', category: 'core', formation: 'trips', vs: 'VS ZONE', rollout: 'right',
    routes: [
      { who: 'X', route: 'dig' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'sail' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'roll-cross', name: 'ROLL CROSS', category: 'core', formation: 'ace', vs: 'VS MAN', rollout: 'left',
    routes: [
      { who: 'X', route: 'go' }, { who: 'Y', route: 'flat' },
      { who: 'H', route: 'drag' }, { who: 'Z', route: 'deepOver' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'four-verts', name: 'FOUR VERTS', category: 'shots', formation: 'spread', vs: 'VS COVER 3',
    routes: [
      { who: 'X', route: 'go' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'seam' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'slants', name: 'SLANTS', category: 'quick', formation: 'spread', vs: 'VS MAN',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'H', route: 'slant' },
      { who: 'Y', route: 'slant' }, { who: 'Z', route: 'slant' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'all-curls', name: 'ALL CURLS', category: 'core', formation: 'spread', vs: 'VS COVER 2',
    routes: [
      { who: 'X', route: 'curl' }, { who: 'H', route: 'curl' },
      { who: 'Y', route: 'curl' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'comebacks', name: 'COMEBACKS', category: 'core', formation: 'spread', vs: 'VS COVER 2',
    routes: [
      { who: 'X', route: 'comeback' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'flat' }, { who: 'Z', route: 'comeback' },
      { who: 'RB', route: 'checkdown' },
    ],
  },
  {
    id: 'whip', name: 'WHIP', category: 'quick', formation: 'trips', vs: 'VS BLITZ',
    routes: [
      { who: 'X', route: 'slant' }, { who: 'Y', route: 'whip' },
      { who: 'H', route: 'seam' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'slot-fade', name: 'SLOT FADE', category: 'shots', formation: 'spread', vs: 'VS COVER 1',
    routes: [
      { who: 'X', route: 'hitch' }, { who: 'H', route: 'fade' },
      { who: 'Y', route: 'snag' }, { who: 'Z', route: 'post' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'inside-zone', name: 'INSIDE ZONE', category: 'run', formation: 'spread', vs: 'VS MAN', run: 'hand', hand: { scheme: 'zone', gap: -3 },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'power', name: 'POWER', category: 'run', formation: 'ace', vs: 'SHORT YARDAGE', run: 'hand', hand: { scheme: 'power', gap: -4.6, pull: [3] },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'block' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'stretch', name: 'STRETCH', category: 'run', formation: 'ace', vs: 'VS COVER 4', run: 'hand', hand: { scheme: 'stretch', gap: -8.5 },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'block' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'counter', name: 'COUNTER', category: 'run', formation: 'trips', vs: 'VS COVER 2', run: 'hand', hand: { scheme: 'counter', gap: 4.4, pull: [1] },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'toss', name: 'TOSS', category: 'run', formation: 'spread', vs: 'VS BLITZ', run: 'hand', hand: { scheme: 'toss', gap: 11, pull: [4] },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'hb-draw', name: 'HB DRAW', category: 'run', formation: 'spread', vs: 'VS ZONE', run: 'hand', hand: { scheme: 'draw', gap: -0.8 },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'outside-zone', name: 'OUTSIDE ZONE', category: 'run', formation: 'spread', vs: 'VS ZONE', run: 'hand', hand: { scheme: 'stretch', gap: -7.4 },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'trap', name: 'TRAP', category: 'run', formation: 'spread', vs: 'VS MAN', run: 'hand', hand: { scheme: 'trap', gap: -0.4, pull: [3] },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'iso', name: 'ISO', category: 'run', formation: 'heavy', vs: 'SHORT YARDAGE', run: 'hand', hand: { scheme: 'power', gap: -3, lead: 'H' },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'Y', route: 'block' },
      { who: 'H', route: 'block' }, { who: 'Z', route: 'stalk' },
    ],
  },
  {
    id: 'sweep', name: 'SWEEP', category: 'run', formation: 'heavy', vs: 'VS COVER 4', run: 'hand', hand: { scheme: 'toss', gap: -11, pull: [1] },
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'Y', route: 'block' },
      { who: 'H', route: 'block' }, { who: 'Z', route: 'stalk' },
    ],
  },
  // play action: a run is faked first, so the linebackers step up; the ball can't go out until the fake is done
  {
    id: 'pa-cross', name: 'PA CROSS', category: 'action', formation: 'ace', vs: 'VS ZONE', hand: { scheme: 'zone', gap: -3 },
    routes: [
      { who: 'X', route: 'post' }, { who: 'Y', route: 'cross' },
      { who: 'H', route: 'dig' }, { who: 'Z', route: 'curl' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'pa-boot', name: 'BOOTLEG', category: 'action', formation: 'ace', vs: 'VS ZONE', rollout: 'right', hand: { scheme: 'stretch', gap: -8.5 },
    routes: [
      { who: 'Y', route: 'cross' }, { who: 'Z', route: 'corner' },
      { who: 'H', route: 'flat' }, { who: 'X', route: 'deepOver' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'pa-seams', name: 'PA SEAMS', category: 'action', formation: 'spread', vs: 'VS COVER 3', hand: { scheme: 'zone', gap: -3 },
    routes: [
      { who: 'X', route: 'hitch' }, { who: 'H', route: 'seam' },
      { who: 'Y', route: 'seam' }, { who: 'Z', route: 'hitch' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'pa-post', name: 'PA POST', category: 'action', formation: 'ace', vs: 'VS COVER 1', hand: { scheme: 'power', gap: -4.6 },
    routes: [
      { who: 'X', route: 'post' }, { who: 'Y', route: 'block' },
      { who: 'H', route: 'sail' }, { who: 'Z', route: 'deepDig' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'pa-flat', name: 'PA FLAT', category: 'action', formation: 'heavy', vs: 'SHORT YARDAGE', hand: { scheme: 'power', gap: -3 },
    routes: [
      { who: 'X', route: 'post' }, { who: 'Y', route: 'corner' },
      { who: 'H', route: 'flat' }, { who: 'Z', route: 'dig' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'pa-wheel', name: 'PA WHEEL', category: 'action', formation: 'spread', vs: 'VS COVER 2', hand: { scheme: 'zone', gap: -3 },
    routes: [
      { who: 'X', route: 'curl' }, { who: 'H', route: 'wheel' },
      { who: 'Y', route: 'hitch' }, { who: 'Z', route: 'dig' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'qb-sneak', name: 'QB SNEAK', category: 'run', formation: 'ace', vs: 'SHORT YARDAGE', run: 'sneak',
    routes: [
      { who: 'X', route: 'stalk' }, { who: 'Y', route: 'block' },
      { who: 'H', route: 'stalk' }, { who: 'Z', route: 'stalk' },
      { who: 'RB', route: 'block' },
    ],
  },
  {
    id: 'qb-draw', name: 'QB DRAW', category: 'run', formation: 'spread', vs: 'VS DEEP ZONE', run: 'draw',
    routes: [
      { who: 'X', route: 'go' }, { who: 'H', route: 'stalk' },
      { who: 'Y', route: 'stalk' }, { who: 'Z', route: 'go' },
      { who: 'RB', route: 'block' },
    ],
  },
];
