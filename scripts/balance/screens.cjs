// What each screen gains, thrown early the way a person does and steered after the catch: node scripts/balance/screens.cjs [N] ; AT=0.7 when it's thrown (sim s = 1.34x), STEER=0 = he runs on his own
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
  console.log(await p.evaluate(({ N, at, steer }) => {
    const g = window.__game, s = g.sim, YD = 3.15, out = [], gauss = () => Math.random() + Math.random() + Math.random() - 1.5; g.update = () => {}; g.newGame();
    for (const play of window.__plays.filter((q) => q.category === 'screen')) {
      const y = [], by = {}, end = { inc: 0, int: 0, sack: 0 }; let yac = 0, caught = 0;
      for (let i = 0; i < N; i++) {
        s.reset(play, 210 - 65 * YD, { ballX: 0, mirror: i % 2 === 1 }); s.snap(); const when = at * 1.34 + gauss() * 0.12; let next = 0, aim = null, pend = null, from = null;
        for (let k = 0; k < 1500 && s.phase !== 'done'; k++) {
          if (s.phase === 'live' && s.t >= when && s.canThrow) { const r = window.__cpu.readReceiver(s, s.screenTarget); s.throwTo(r.to); }
          const c = s.phase === 'run' ? s.carrier : null; if (c && from === null) from = c.y;
          if (c && steer) { if (s.t >= next) { next = s.t + 0.24; const d = s.defense.filter((q) => q.y < c.y + 4 && c.y - q.y < 26 && Math.abs(q.x - c.x) < 14 && !s.held(q) && s.t >= q.stunUntil).sort((p, q) => q.y - p.y)[0]; const a = Math.atan2(d ? Math.sign(c.x - d.x || 1) * 0.9 : 0, 1) + gauss() * 0.2; aim = pend; pend = { x: Math.sin(a), y: -Math.cos(a) }; if (!aim) aim = pend; } s.userMove = aim; s.userControl = true; }
          s.update(1 / 60);
        }
        s.userControl = false; if (end[s.result] !== undefined) end[s.result]++;
        const gain = s.result === 'inc' ? 0 : s.touchdown ? 65 : s.result === 'int' ? 0 : (210 - s.spotY) / YD; y.push(gain); if (from !== null && s.result === 'catch') { caught++; yac += (from - s.spotY) / YD; }
        const k = s.call.rush.length >= 5 ? 'blitz' : s.call.family; (by[k] ??= []).push(gain);
      }
      y.sort((a, q) => a - q); const pc = (f) => Math.round((100 * y.filter(f).length) / N), mean = (a) => (a.reduce((t, v) => t + v, 0) / a.length).toFixed(1);
      out.push(`${play.name.padEnd(12)} mean ${mean(y)}  median ${y[N >> 1].toFixed(1)}  lost ${pc((v) => v < -0.5)}%  under 2 ${pc((v) => v < 2)}%  10+ ${pc((v) => v >= 10)}%  20+ ${pc((v) => v >= 20)}%  caught ${Math.round(100 * caught / N)}% int ${pc(() => false) + Math.round(100 * end.int / N)}% sack ${Math.round(100 * end.sack / N)}%  after the catch ${(yac / Math.max(1, caught)).toFixed(1)}  ${Object.entries(by).map(([k, v]) => `${k} ${mean(v)}`).join('  ')}`);
    }
    return out.join('\n');
  }, { N: +(process.argv[2] || 300), at: +(process.env.AT || 0.7), steer: process.env.STEER !== '0' }));
  await b.close();
})();
