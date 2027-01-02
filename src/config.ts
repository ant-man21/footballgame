// Logical resolution: everything is drawn at this size and scaled up with
// nearest-neighbour filtering, which gives the chunky pixel-art look.
export const W = 180;
export const H = 320;

export const FIELD_LEFT = 6;
export const FIELD_RIGHT = W - 6;
export const CX = W / 2;
export const YD = 3.15; // pixels per yard: 168px field width ≈ 53.3 yards

export const LOS_Y = 210; // line of scrimmage (screen y; the field scrolls under it)
export const QB_DEPTH = 5; // shotgun, yards behind the line

/** Yards across (0 = middle of the field, + = right) to a pixel x. */
export const fx = (xYd: number) => CX + xYd * YD;
/** Yards downfield from the line of scrimmage (+ = toward the end zone) to a pixel y. */
export const fy = (dYd: number) => LOS_Y - dYd * YD;

// Game feel
export const TIME_SCALE = 1.34; // simulation runs this much faster than real time
export const CLOCK_SCALE = 1.2; // sim seconds to a second of the game clock (so a quicker game has as many plays in it)
export const MAX_THROW = 165; // longest throw, in pixels (~52 yards)
export const PULL_POWER = 2.2; // pull mode: target offset = drag distance * this
export const RESULT_TIME = 2.6; // seconds a big result stays up (a score, a turnover, a kick)
export const PLAY_TIME = 1.5; // and the result of an ordinary play

// Colours. Words and lines are neutral; gold is the way forward, green and red are for what went well or badly.
export const C = {
  white: '#f7f2e6', yellow: '#ffd23f', red: '#ff5d4d', green: '#56d364', grey: '#b3b6c0',
  darkGrey: '#858a97', navy: '#232733', blue: '#6cc0ff', ink: '#12141a', orange: '#ffa53d', pink: '#ff8fb8',
};
// One colour per receiver, used for routes on the field and in play art.
export const ROUTE_COLORS = ['#ffe14a', '#ff8fc0', '#ff9a3c', '#8ff0ff', '#ffffff'];
