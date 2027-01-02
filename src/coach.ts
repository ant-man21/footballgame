// What a coach makes of the clock and the score: how fast to go, run or pass,
// when to stop the clock, when to send the kicker out, when to take a knee. The
// same for your coach, the other team and the simulated games. Pure: it looks
// at a drive and a `Clock` (Match.clockFor) and says what it would do.
import type { Drive } from './drive';
import { clamp } from './util';

/** Field goal distance (yards) from a yard line: the end zone plus the hold, 7 yards back. */
export const fgDistance = (ballOn: number) => Math.round(100 - ballOn + 17);
/** The longest field goal anyone tries. */
export const FG_MAX = 55;
/** Chance a field goal is good: ~95% from 20 yards, ~75% from 30, ~55% from 40, ~35% from 50. */
export const fgOdds = (dist: number) => clamp(0.95 - (dist - 20) * 0.019, 0.05, 0.97);

/** The time, the score and the timeouts from one team's side. */
export interface Clock {
  quarter: number; clock: number; full: number; // full: how long a quarter is
  ot: number; last: boolean; // last: overtime, and the other team has had its turn
  running: boolean; lead: number; mine: number; theirs: number; // mine / theirs: timeouts left
}

/** hurry: no time to lose. chew: a lead (or the winning kick) to protect, let the play clock run down. */
export type Tempo = 'hurry' | 'usual' | 'chew';
export interface Plan {
  tempo: Tempo;
  /** How often to run the ball, if the clock has a say in it. */
  run?: number;
  /** In a hurry: how many yards a play it takes to get there in time. */
  push: number;
}
export const USUAL: Plan = { tempo: 'usual', push: 0 };

const HURRIED_PLAY = 8; // what a play costs in a hurry, the walk back to the line included (game seconds)
const KICK_SPOT = 72; // a kick from here is worth trying (45 yards)
/** Chewing the clock, he snaps it with this much on the play clock. */
export const SNAP_AT = 5;

/** The plan for the team with the ball. */
export function planFor(d: Drive, c: Clock): Plan {
  const { quarter: q, clock: t, lead } = c, room = 100 - d.ballOn;
  if (c.ot || d.isTry || (q !== 2 && q !== 4)) return USUAL;
  const inches = d.toGo <= 1 || room <= 2;
  if (q === 4 && lead > 0) {
    if (t >= c.full * 0.6) return USUAL;
    if (t >= 45) return { tempo: 'chew', push: 0 };
    return { tempo: 'chew', run: d.down >= 3 && d.toGo > 3 ? 0.55 : 0.92, push: 0 }; // an incompletion stops the clock
  }
  // close enough for a kick that wins it: the other team shouldn't get the ball back
  if (q === 4 && lead >= -2 && fgDistance(d.ballOn) <= 37 && t < 60) return { tempo: 'chew', run: 0.6, push: 0 };
  const scores = Math.ceil(-lead / 8);
  if (t >= (q === 2 || !lead ? 50 : 15 + 55 * scores)) return USUAL; // (a drive takes ~40 s: sooner only leaves the other team time)
  const need = (q === 2 || lead >= -3) && d.ballOn < KICK_SPOT ? KICK_SPOT - d.ballOn : room;
  const plays = Math.max(1, Math.floor((t + c.mine * 5) / HURRIED_PLAY / Math.max(1, scores)));
  return { tempo: 'hurry', run: inches && t + c.mine * 15 > 45 ? 0.3 : 0, push: need / plays };
}

/** Between plays with the clock running: does this team stop it? ball: it's their ball. */
export function wantsTimeout(d: Drive, c: Clock, ball: boolean): boolean {
  if (!c.running || c.mine <= 0 || c.ot || c.lead < -16) return false;
  const { quarter: q, clock: t, lead } = c;
  if (ball) return t < 40 && (q === 4 ? lead <= 0 : q === 2 && d.ballOn >= 40) && planFor(d, c).tempo === 'hurry';
  return q === 4 && t > 10 && ((lead < 0 && t < 110) || (!lead && d.ballOn >= 70 && t < 60)); // to get the ball back (with time left to do something)
}

/** The QB can take a knee until it's over: the other team can't stop the clock often enough. */
function kneels(d: Drive, c: Clock): boolean {
  if (c.quarter !== 4 || c.ot || c.lead <= 0) return false;
  const snaps = 5 - d.down, waits = Math.max(0, snaps - 1 + (c.running ? 1 : 0) - c.theirs);
  return c.clock <= Math.min(40, snaps * 2 + waits * 20);
}

/** The half is about to run out and a kick is worth something: no time for another play, whatever the down. */
export function lastKick(d: Drive, c: Clock): boolean {
  if (c.ot || d.isTry || fgDistance(d.ballOn) > FG_MAX) return false;
  if (c.quarter === 4 ? c.lead > 0 || c.lead < -3 : c.quarter !== 2) return false;
  return c.clock <= (c.mine > 0 ? 6 : 9); // (a snap takes 4 or 5 seconds; without a timeout the walk back to the line as well)
}

/**
 * What the coach does now: run a play ('go'), or send out the kicker or the
 * punter, or take a knee. Before 4th down only the clock can make him kick.
 */
export function decide(d: Drive, c: Clock): 'go' | 'fg' | 'punt' | 'kneel' {
  if (d.isTry) return 'go';
  if (kneels(d, c)) return 'kneel';
  if (lastKick(d, c)) return 'fg';
  return d.down === 4 ? fourthDownCall(d, c) : 'go';
}

/**
 * 4th down: go for it, kick a field goal or punt. No punting inside the other
 * team's 30. Late in the game, trailing, only kick if 3 points ties or wins it;
 * tied in the last minute, take the 3 that win it. In overtime there's no
 * punting, and more than 3 down a field goal loses: go (tied with the other
 * team done, 3 points win it). From the third overtime (the two-point
 * shootout) it's go only.
 */
function fourthDownCall(d: Drive, c: Clock): 'go' | 'fg' | 'punt' {
  const { lead, ot } = c, inRange = fgDistance(d.ballOn) <= 50;
  if (ot >= 3) return 'go';
  if (ot) return inRange && lead >= -3 && (c.last || d.toGo > 2) ? 'fg' : 'go';
  if (c.quarter === 4 && lead < 0 && c.clock < 150) return lead >= -3 && inRange ? 'fg' : 'go'; // need points now
  if (c.quarter === 4 && lead === 0 && c.clock < 60 && inRange) return 'fg'; // to win it
  if (d.ballOn >= 70) return d.toGo <= 2 && Math.random() < 0.5 ? 'go' : inRange ? 'fg' : 'go'; // no punting in their 30
  if (inRange && d.toGo > 2) return 'fg';
  if (d.toGo <= 2 && d.ballOn >= 45) return 'go';
  if (d.toGo <= 4 && d.ballOn >= 65) return 'go';
  return 'punt';
}
