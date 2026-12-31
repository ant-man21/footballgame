// What each run play gains: node scripts/balance/runs.cjs [N per play] ; STEER=1 = a simple human (runs to the open side), CALL=c3 = against one call, LEAN=1 = a defense that expects it
const { chromium } = require('playwright');
const N = +(process.argv[2] || 300);
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/');
  await p.waitForFunction(() => window.__game);
  const rows = await p.evaluate(({ N, steer, call, lean }) => {
    const g = window.__game, s = g.sim, plays = window.__plays.filter((q) => q.run && q.run !== 'sneak'), out = [];
    g.update = () => {}; g.newGame();
    const defaults = { ballX: 0, teams: g.rosters ? undefined : undefined };
    for (const play of plays) {
      const y = [], by = {}; let secs = 0, moves = 0, broke = 0, late = 0;
      for (let i = 0; i < N; i++) {
        s.forceCall = call || null;
        s.reset(play, 210 - 65 * 3.15, { ...defaults, mirror: i % 2 === 1, tendency: lean ? { short: 0.4, focus: null, focusShare: 0, run: lean } : undefined });
        s.snap();
        for (let k = 0; k < 1500 && s.phase !== 'done'; k++) {
          const c = s.carrier;
          if (steer && s.phase === 'run') { // heads upfield, away from the nearest free man in front
            let x = 0, wall = 0; for (const d of s.defense) { const q = Math.hypot(d.x - c.x, d.y - c.y); if (q < 24 && d.y < c.y + 3 && s.t >= d.stunUntil) { x += Math.sign(c.x - d.x || 1) * (24 - q) / 24 * (s.held(d) ? 0.6 : 1); wall += 1; } }
            const l = Math.hypot(x, 1); s.userMove = { x: x / l, y: -1 / l }; s.userControl = wall > 0 && Math.abs(x) > 0.25;
          }
          s.update(1 / 60);
        }
        s.userControl = false;
        const gain = s.touchdown ? 65 : (210 - s.spotY) / 3.15; y.push(gain); secs += s.t; moves += s.moves.length; broke += s.broken;
        if (s.phase !== 'done') late++;
        const k = `${s.call.rush.length >= 5 ? 'blitz' : s.call.family}`; (by[k] ??= []).push(gain); (by[`${s.call.shell}-high`] ??= []).push(gain); (by[s.call.coverage] ??= []).push(gain);
      }
      y.sort((a, b) => a - b);
      const pc = (f) => Math.round((100 * y.filter(f).length) / y.length), mean = (a) => (a.reduce((t, v) => t + v, 0) / a.length).toFixed(1);
      out.push(`${play.name.padEnd(12)} mean ${mean(y)}  median ${y[y.length >> 1].toFixed(1)}  lost ${pc((v) => v < -0.5)}%  0-2 ${pc((v) => v >= -0.5 && v < 2.5)}%  10+ ${pc((v) => v >= 10)}%  20+ ${pc((v) => v >= 20)}%  65 ${pc((v) => v >= 65)}%  secs ${(secs / N).toFixed(1)}  moves ${(moves / N).toFixed(1)} broke ${(broke / N).toFixed(1)}  ${Object.entries(by).map(([k, v]) => `${k} ${mean(v)}`).join('  ')}${late ? `  STUCK ${late}` : ''}`);
    }
    return out;
  }, { N, steer: !!process.env.STEER, call: process.env.CALL || '', lean: +(process.env.LEAN || 0) });
  console.log(rows.join('\n'));
  await b.close();
})();
