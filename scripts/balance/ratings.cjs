// How much ratings matter on the ground: the same runs with one part of a team 10 points better or worse than an average one.
// node scripts/balance/ratings.cjs [N runs a line] ; BY=12 = that many points ; LEVEL=-1..2 = the defense's personnel (see Personnel in defense/calls.ts)
const { chromium } = require('playwright');
const N = +(process.argv[2] || 500), BY = +(process.env.BY || 10);
const LINES = [
  ['even', {}], ['line +', { OL: 1, TE: 1 }], ['line -', { OL: -1, TE: -1 }], ['back +', { RB: 1 }], ['back -', { RB: -1 }],
  ['their front +', { DL: 1 }], ['their front -', { DL: -1 }], ['their backers +', { LB: 1 }], ['their backers -', { LB: -1 }],
  ['whole offense +', { OL: 1, TE: 1, RB: 1, WR: 1 }], ['whole defense +', { DL: 1, LB: 1, CB: 1, S: 1, NB: 1 }], ['mismatch for you', { OL: 1, TE: 1, RB: 1, WR: 1, DL: -1, LB: -1, CB: -1, S: -1, NB: -1 }], ['mismatch for them', { OL: -1, TE: -1, RB: -1, WR: -1, DL: 1, LB: 1, CB: 1, S: 1, NB: 1 }],
];
(async () => {
  const b = await chromium.launch(), out = new Array(LINES.length);
  let next = 0;
  await Promise.all([0, 1, 2].map(async () => { // three pages at once
    const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
    await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
    while (next < LINES.length) {
      const k = next++, [name, up] = LINES[k];
      out[k] = await p.evaluate(({ N, BY, name, up, level }) => {
        const g = window.__game, s = g.sim, plays = window.__plays.filter((q) => q.run === 'hand'), y = []; g.update = () => {}; g.newGame();
        const norm = { QB: { acc: 78, arm: 78, dec: 76, spd: 60 }, WR: { spd: 86, hnd: 78, rte: 78, elu: 74, blk: 55 }, TE: { spd: 74, hnd: 76, rte: 70, elu: 66, blk: 72 }, RB: { spd: 84, hnd: 70, rte: 66, elu: 80, blk: 66 }, OL: { blk: 78, spd: 50 }, DL: { rsh: 76, tkl: 72, spd: 64 }, LB: { cov: 70, tkl: 80, rsh: 70, spd: 74, bsk: 58 }, CB: { spd: 87, cov: 80, bsk: 70, tkl: 66 }, S: { spd: 84, cov: 77, bsk: 72, tkl: 76 }, NB: { spd: 85, cov: 78, bsk: 68, tkl: 68 } };
        const team = (t) => ({ ...t, tier: 0, players: t.players.map((q) => ({ ...q, r: Object.fromEntries(Object.keys(q.r).map((r) => [r, (norm[q.pos][r] ?? 55) + (up[q.pos] || 0) * BY])) })) });
        const teams = { off: team(g.yourTeam), def: team(g.cpuTeam) }; let broke = 0, pan = 0;
        for (let i = 0; i < N; i++) {
          s.reset(plays[i % plays.length], 210 - 65 * 3.15, { ballX: 0, mirror: i % 2 === 1, teams, level }); s.snap();
          for (let j = 0; j < 1500 && s.phase !== 'done'; j++) s.update(1 / 60);
          y.push(s.touchdown ? 65 : (210 - s.spotY) / 3.15); broke += s.broken; pan += s.pancakes;
        }
        y.sort((a, b) => a - b); const pc = (f) => String(Math.round((100 * y.filter(f).length) / N)).padStart(3) + '%';
        return `${name.padEnd(18)} mean ${(y.reduce((t, v) => t + v, 0) / N).toFixed(1).padStart(4)}  median ${y[N >> 1].toFixed(1).padStart(4)}  lost${pc((v) => v < -0.5)}  under 3${pc((v) => v < 2.5)}  10+${pc((v) => v >= 10)}  20+${pc((v) => v >= 20)}  broken ${(broke / N).toFixed(2)}  pancakes ${(pan / N).toFixed(2)}`;
      }, { N, BY, name, up, level: process.env.LEVEL ? +process.env.LEVEL : undefined });
    }
  }));
  console.log(out.join('\n')); await b.close();
})();
