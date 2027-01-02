// The quick-sim: plays a game (or part of one) in milliseconds from two teams'
// unit ratings. It drives a real Match with made-up play outcomes, so the clock
// rules, downs, punts, possession and stats are exactly the played game's.
// Calibrated against auto-played games (scripts/balance/quicksim.cjs).
import { type Tempo, SNAP_AT, decide, planFor, wantsTimeout } from '../coach';
import { runShare } from '../cpu';
import { ground } from '../drive';
import type { PlayRaw } from '../drive';
import { type Side, Match, PLAY_CLOCK } from '../match';
import type { Result } from '../sim';
import { clamp, rand } from '../util';

/** A team's strength in rating points vs the norm for its tier (0 = an average team). */
export interface Units { off: number; def: number }

export interface SimOptions {
  /** Average game seconds that run off between plays while the clock runs. Auto-play ~6; people huddle longer. */
  runoff?: number;
  /** Every snap is written down here, so it can be shown (highlights.ts). */
  log?: PlayLine[];
}
/** One simulated snap: the situation, and what came of it. */
export interface PlayLine {
  team: Side; quarter: number; clock: number; ot: number; score: Record<Side, number>;
  ballOn: number; down: number; toGo: number; isTry: boolean;
  kind: Result | 'punt' | 'fg';
  yards: number; td: boolean; first: boolean; good: boolean; // first: it moved the chains; good: the kick went through
}
/** What a person playing tends to burn between plays (coach-called plays, no huddle screen). */
export const HUMAN_RUNOFF = 8;

const EDGE_MAX = 15;

/**
 * One play by the team with the ball. edge: its offense minus the defense it
 * faces, in rating points. Returns false if the game is over.
 */
export function simPlay(m: Match, u: Record<Side, Units>, o: SimOptions = {}): boolean {
  if (m.over) return false;
  if (m.tryChoice || m.kickoffBy) { m.autoDecide(); return !m.over; } // nobody to ask here: the charts decide
  const off = m.offense, def = m.defense, d = m.drive;
  const c = m.clockFor(off), call = decide(d, c), plan = planFor(d, c);
  if (call === 'kneel') { m.kneel(); return false; }
  if (call === 'punt') { note(m, o, 'punt', 0, false); m.punt(); return !m.over; }
  if (call === 'fg') { const l = note(m, o, 'fg', 0, false), was = m.score[off]; m.fieldGoal(); if (l) l.good = m.score[off] > was; return !m.over; }
  const e = clamp(u[off].off - u[def].def, -EDGE_MAX, EDGE_MAX);
  const toGoal = 100 - d.ballOn;
  const r = Math.random();
  const pSack = 0.006 * clamp(1 - e * 0.05, 0.4, 2);
  const pInt = 0.018 * clamp(1 - e * 0.07, 0.35, 2.2);
  const pCmp = clamp(0.7 + e * 0.011, 0.45, 0.86);
  let secs: number;
  const play = (p: PlayRaw, took: number) => { note(m, o, p.result, p.result === 'int' ? p.yards : Math.min(p.yards, toGoal), p.touchdown); m.afterPlay(p, took); };
  if (Math.random() < runShare(d, plan)) { // a handoff
    const k = Math.random();
    let yds = k < 0.05 ? -rand(0.5, 3) : k < 0.3 ? rand(0, 2.5) : k < 0.72 ? rand(2.5, 6) : k < 0.9 ? rand(6, 10) : k < 0.975 ? rand(10, 20) : rand(20, 60);
    if (yds > 0) yds *= 0.95 * clamp(1 + e * 0.022, 0.6, 1.4);
    const td = yds >= toGoal;
    play({ result: 'run', back: true, yards: td ? toGoal : yds, touchdown: td, outOfBounds: !td && Math.random() < 0.06 }, 2 + Math.max(0, Math.min(yds, toGoal)) * 0.1);
  } else if (r < pSack) {
    play({ result: 'sack', yards: -rand(3, 8), touchdown: false, outOfBounds: false }, rand(3, 4.5));
  } else if (r < pSack + pInt) {
    play({ result: 'int', yards: Math.min(toGoal + 5, rand(6, 28)), touchdown: false, outOfBounds: false }, rand(3, 5));
  } else if (Math.random() < pCmp) {
    const k = Math.random();
    let yds = k < 0.5 ? rand(2, 10) : k < 0.85 ? rand(8, 19) : k < 0.96 ? rand(17, 34) : rand(30, 70);
    yds *= 1.05 * clamp(1 + e * 0.018, 0.65, 1.35);
    const td = yds >= toGoal;
    secs = 2.6 + Math.min(yds, toGoal) * 0.08;
    play({ result: 'catch', yards: td ? toGoal : yds, touchdown: td, outOfBounds: !td && Math.random() < (plan.tempo === 'hurry' ? 0.3 : 0.18) }, secs);
  } else {
    play({ result: 'inc', yards: 0, touchdown: false, outOfBounds: false }, rand(2.2, 3.4));
  }
  if (m.clockRunning && !m.over) between(m, o.runoff ?? HUMAN_RUNOFF);
  return !m.over;
}

/** The clock between two plays: a timeout, a hurry, the usual, or the play clock run down. */
function between(m: Match, usual: number): void {
  const off = m.offense, d = m.drive;
  for (const side of [m.defense, off]) if (wantsTimeout(d, m.clockFor(side), side === off) && m.timeout(side)) return;
  const c = m.clockFor(off), secs: Record<Tempo, number> = { hurry: usual * rand(0.4, 0.8), usual: usual * rand(0.6, 1.4), chew: PLAY_CLOCK - SNAP_AT - rand(0, 4) }, t = planFor(d, c).tempo;
  m.tickBetween(t === 'chew' && c.lead <= 0 ? Math.min(secs.chew, c.clock - 3) : secs[t]); // (waiting for the last kick: he keeps time for it)
}

function note(m: Match, o: SimOptions, kind: PlayLine['kind'], yards: number, td: boolean): PlayLine | null {
  if (!o.log) return null;
  const d = m.drive, line: PlayLine = {
    team: m.offense, quarter: m.quarter, clock: m.clock, ot: m.ot, score: { ...m.score }, ballOn: d.ballOn, down: d.down, toGo: d.toGo, isTry: d.isTry,
    kind, yards, td, first: (kind === 'run' || kind === 'catch') && (td || Math.round(yards) >= d.toGo), good: false,
  };
  o.log.push(line);
  return line;
}

/** Plays on until the game is over. */
export function simToEnd(m: Match, u: Record<Side, Units>, o: SimOptions = {}): void {
  let guard = 0;
  while (!m.over && guard++ < 2000) simPlay(m, u, o);
}

/** Plays on until stop() says so (checked before every play) or the game ends. */
export function simUntil(m: Match, u: Record<Side, Units>, stop: (m: Match) => boolean, o: SimOptions = {}): void {
  let guard = 0;
  while (!m.over && !stop(m) && guard++ < 2000) simPlay(m, u, o);
}

/** All a team's yards so far, through the air and on the ground. */
const gained = (m: Match, team: Side) => m.stats[team].yards + ground(m.stats[team]).yds;

export type DriveEnd = 'td' | 'safety' | 'fg' | 'fgmiss' | 'punt' | 'int' | 'downs' | 'half' | 'end';
export interface DriveSummary { team: Side; end: DriveEnd; plays: number; yards: number; secs: number; startOn: number }

/** Simulates the rest of the current drive: until the ball changes hands, the half ends or the game ends. */
export function simDrive(m: Match, u: Record<Side, Units>, o: SimOptions = {}): DriveSummary {
  const team = m.offense, startOn = m.drive.ballOn, half = m.quarter <= 2 ? 1 : 2;
  const opp0 = m.score[team === 'you' ? 'cpu' : 'you'];
  const t0 = elapsed(m), score0 = m.score[team], int0 = m.stats[team].int, yds0 = gained(m, team), plays0 = m.stats[team].plays;
  const log = o.log ?? [];
  let kick: 'punt' | 'fg' | null = null;
  let guard = 0;
  while (!m.over && m.offense === team && (m.quarter <= 2 ? 1 : 2) === half && guard++ < 200) {
    const n = log.length;
    simPlay(m, u, { ...o, log });
    const k = log[n]?.kind;
    if (k === 'fg' || k === 'punt') kick = k;
  }
  const halfOver = (m.quarter <= 2 ? 1 : 2) !== half;
  const pts = m.score[team] - score0;
  const end: DriveEnd = pts >= 6 || (pts > 0 && m.ot >= 3) ? 'td' : pts === 3 ? 'fg' : m.score[team === 'you' ? 'cpu' : 'you'] - opp0 === 2 ? 'safety' : m.stats[team].int > int0 ? 'int'
    : kick === 'fg' ? 'fgmiss' : kick === 'punt' ? 'punt' : m.over ? 'end' : halfOver ? 'half' : 'downs';
  return { team, end, plays: m.stats[team].plays - plays0, yards: gained(m, team) - yds0, secs: elapsed(m) - t0, startOn };
}

/** Game seconds played so far. */
export const elapsed = (m: Match) => (m.quarter - 1) * m.quarterSeconds + (m.quarterSeconds - m.clock);

/** A whole game between two teams ('you' = home here). Ties are left to the caller (overtime). */
export function simGame(home: Units, away: Units, quarterSeconds: number, o: SimOptions = {}): Match {
  const m = new Match(Math.random() < 0.5 ? 'you' : 'cpu', quarterSeconds);
  simToEnd(m, { you: home, cpu: away }, o);
  return m;
}

/** Overtime for a tie (no kicks, so a coin flip weighted by strength): returns the winner. */
export function overtimeWinner(a: Units, b: Units): 'a' | 'b' {
  const edge = (a.off - b.def) - (b.off - a.def);
  return Math.random() < clamp(0.5 + edge * 0.02, 0.2, 0.8) ? 'a' : 'b';
}
