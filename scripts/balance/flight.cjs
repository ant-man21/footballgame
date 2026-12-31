// How the drawn ball flies: node flight.cjs [throws]
// A thrown ball goes straight: how far it strays from the line it was thrown on, how hard it swerves, how fast its
// nose swings on the screen, and how far it still is from the hands when it's caught.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3 }); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
  console.log(await p.evaluate((N) => {
    const g = window.__game, st = g.stage, YD = 3.15; g.update = () => {}; g.level = 'college'; g.newGame(); g.menuOpen = false;
    const plays = window.__plays.filter((q) => !q.run && !q.hand), out = [], turn = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d) * 57.3; };
    for (let n = 0; n < N; n++) {
      g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryFor = null; Object.assign(g.match.drive, { ballOn: 35, ballX: 0, down: 1, toGo: 10 }); g.startHuddle(); g.pickPlay(plays[n % plays.length]); const s = g.sim; s.snap();
      const step = () => { s.update((1 / 60) * 1.34); g.clock += 1 / 60; const h = g.shot(); st.follow(h.sim, h.ballOn, 1 / 60); st.clock = g.clock; st.move(h, 1 / 60); };
      const at = 0.9 + (n % 5) * 0.35; while (s.phase === 'live' && s.t < at) step(); if (s.phase !== 'live') continue;
      const r = s.receivers[n % s.receivers.length]; let secs = 0.8; for (let i = 0; i < 3; i++) { const to = s.routeAhead(r, secs); secs = 0.35 + Math.hypot(to.x - s.qb.x, to.y - s.qb.y) / 150; } s.throwTo(s.routeAhead(r, secs)); if (!s.ball) continue;
      const ball = s.ball, U = (x) => (x - 90) / YD, D = (y) => (210 - y) / YD, a = [U(ball.from.x), D(ball.from.y)], z = [U(ball.to.x), D(ball.to.y)], L = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1, nx = -(z[1] - a[1]) / L, ny = (z[0] - a[0]) / L;
      const side = [], nose = [], len = []; while (s.phase === 'air' && s.ball === ball) { step(); if (s.phase !== 'air' || s.ball !== ball) break; const q = st.last; side.push((q.u - a[0]) * nx + (q.d - a[1]) * ny); const h = st.nose ? st.nose(ball) : null; let ang; if (h) { ang = h.angle; len.push(h.long); } else { const f = Math.min(1, ball.t / ball.dur), w = f > 0.97 ? st.flight(ball, f - 0.03) : q, e = f > 0.97 ? q : st.flight(ball, Math.min(1, f + 0.03)); ang = Math.atan2(w.y - e.y, e.x - w.x); } nose.push(ang); }
      const k = 0.6 + side.length * 0; const base = side[2] || 0; const dev = side.map((v, i) => v - base * (1 - i / side.length)), acc = side.slice(4).map((v, i) => Math.abs(v - 2 * side[i + 3] + side[i + 2]) * 3600);
      let gap = null; const who = ball.carrier; if (who && s.result !== 'int') { const m = st.bodies.get(who), h = st.hands(m), l = st.last; gap = Math.hypot(h.u - l.u, h.d - l.d, h.z - l.z); }
      out.push({ dev: Math.max(...dev.map(Math.abs)), acc: Math.max(0, ...acc), whip: Math.max(0, ...nose.slice(1).map((v, i) => turn(nose[i], v))), gap, L });
    }
    const q = (k, f, o = out) => { const v = o.map((x) => x[k]).filter((x) => x !== null).sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.floor(v.length * f))]?.toFixed(1); };
    const line = (name, o) => `${name.padEnd(14)} ${String(o.length).padStart(3)} throws | strays from its line: median ${q('dev', 0.5, o)} yds, 90% ${q('dev', 0.9, o)}, worst ${q('dev', 1, o)} | swerve (yd/s2): ${q('acc', 0.5, o)}, 90% ${q('acc', 0.9, o)} | nose swings in a frame: ${q('whip', 0.5, o)} deg, 90% ${q('whip', 0.9, o)}, worst ${q('whip', 1, o)} | from the hands when caught: ${q('gap', 0.5, o)} yds, 90% ${q('gap', 0.9, o)}, worst ${q('gap', 1, o)}`;
    return [line('all', out), line('under 10 yds', out.filter((x) => x.L < 14)), line('10-20', out.filter((x) => x.L >= 14 && x.L < 25)), line('deep', out.filter((x) => x.L >= 25))].join('\n');
  }, +(process.argv[2] || 300))); await b.close();
})();
