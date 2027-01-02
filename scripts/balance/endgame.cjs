// What the coach makes of the end of a half: plays the last minute of a game (both teams by the computer, on the field)
// from a few situations. node scripts/balance/endgame.cjs [games each] ; ONLY=3 one of them; WAIT=1.5 seconds you take at the line; GAME_URL another build
const { chromium } = require('playwright');
const N = +(process.argv[2] || 60), ONLY = process.env.ONLY, WAIT = +(process.env.WAIT || 0);
const S = [ // q, seconds left, you-them, ball on (yards from your goal line), down, to go, timeouts you / them, offense
  ['down 4, 0:30 left, own 45, no timeouts', 4, 30, 17, 21, 45, 1, 10, 0, 1],
  ['down 7, 1:20 left, own 30, two timeouts', 4, 80, 14, 21, 30, 1, 10, 2, 1],
  ['down 2, 0:20 left, their 32, 2nd down, no timeouts', 4, 20, 19, 21, 68, 2, 8, 0, 1],
  ['tied, 0:12 left, their 25, 2nd down, no timeouts', 4, 12, 21, 21, 75, 2, 6, 0, 1],
  ['tied, 0:50 left, their 15, 1st down', 4, 50, 21, 21, 85, 1, 10, 1, 1],
  ['up 3, 1:15 left, own 40, they have one timeout', 4, 75, 24, 21, 40, 1, 10, 2, 1],
  ['up 3, 0:35 left, own 40, they have no timeouts', 4, 35, 24, 21, 40, 1, 10, 2, 0],
  ['before the half, 0:10 left, their 22, no timeouts', 2, 10, 14, 14, 78, 1, 10, 0, 1],
  ['up 3 on defense, 1:15 left, their ball on their 30', 4, 75, 24, 21, 30, 1, 10, 2, 2, 'cpu'],
  ['down 3 on defense, 1:15 left, their ball on their 30', 4, 75, 21, 24, 30, 1, 10, 3, 2, 'cpu'],
].map((s, i) => [i, ...s]).filter((s) => ONLY === undefined || +ONLY === s[0]);
(async () => {
  const b = await chromium.launch(), url = process.env.GAME_URL || 'http://localhost:4173/', out = [];
  const one = async () => { const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto(url); await p.waitForFunction(() => window.__game); await p.evaluate(() => { const g = window.__game; window.__upd = Object.getPrototypeOf(g).update; g.update = () => {}; });
    for (let s; (s = S.shift());) out.push([s[0], await p.evaluate(({ s, N, W }) => { const [, name, q, t, us, them, on, down, toGo, tu, tt, ball] = s, g = window.__game, r = { win: 0, reg: 0, plays: 0, runs: 0, kicks: 0, early: 0, pts: 0, got: 0, left: 0, first: 0 };
      for (let i = 0; i < N; i++) { g.level = 'pro'; g.autoplay = true; g.newGame(); g.autoplay = true; const m = g.match; Object.assign(m, { quarter: q, clock: t, score: { you: us, cpu: them }, offense: ball || 'you', clockRunning: true, timeouts: { you: tu, cpu: tt } }); Object.assign(m.drive, { ballOn: on, down, toGo }); m.warned?.add(q);
        const fg = m.fieldGoal; m.fieldGoal = function () { if (this.offense === 'you' && this.quarter === q) { r.kicks++; if (this.drive.down < 4) r.early++; } return fg.call(this); };
        let mine = 0, at = -1; g.snap = function () { if (W && this.match.offense === 'you') { if (at < 0) at = this.clock; if (this.clock - at < W) return; at = -1; } if (this.match.offense === 'you' && this.match.quarter === q) { mine++; r.plays++; if (this.play.run) r.runs++; } return Object.getPrototypeOf(g).snap.call(this); };
        g.startHuddle(); let n = 0, theirs = false; while (!m.over && m.quarter === q && n++ < 60000) { window.__upd.call(g, 1 / 60); if (!ball && !theirs && m.offense === 'cpu' && !m.pending) { theirs = true; r.left += m.clock; if (m.score.you > us) r.first++; } }
        delete g.snap; if (ball && mine) r.got++; r.pts += m.score.you - us; if (m.score.you > m.score.cpu) r.reg++; if (!ball && !theirs && m.score.you > us) r.first++; if (q === 4) { while (!m.over && n++ < 120000) window.__upd.call(g, 1 / 60); if (m.score.you > m.score.cpu) r.win++; } }
      const pc = (x, of = N) => `${Math.round((100 * x) / Math.max(1, of))}%`;
      return `${name}: ${q === 4 ? `win ${pc(r.win)} (before overtime ${pc(r.reg)})` : `${(r.pts / N).toFixed(1)} points`}, ${(r.plays / N).toFixed(1)} snaps, ${pc(r.runs, r.plays)} runs, ${pc(r.kicks)} kicked (${pc(r.early)} before 4th down)${ball ? '' : `, this drive scored ${pc(r.first)}`}${ball ? `, got the ball back ${pc(r.got)}` : ''}`; }, { s, N, W: WAIT })]);
    await p.close(); };
  await Promise.all([one(), one(), one()]);
  for (const [, l] of out.sort((a, c) => a[0] - c[0])) console.log(l);
  await b.close();
})();
