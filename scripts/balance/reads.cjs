// Are the plays samey? For every pass play, who is the most open man 1.8 s after the snap:
//   node scripts/balance/reads.cjs [snaps]     over many snaps against whatever the defense calls, and against one call
//   V=1 lists every play (most open at 1.8 s, and how often each man is open by a yard or more)
const { chromium } = require('playwright');
const N = +process.argv[2] || 40;
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/');
  await p.waitForFunction(() => window.__game);
  const rows = await p.evaluate((N) => {
    const g = window.__game, { readReceiver } = window.__cpu; g.level = 'pro'; g.newGame();
    const look = (play, call) => { // one snap: how open everybody is, in yards
      g.history = []; g.throws = []; g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.quarter = 1;
      Object.assign(g.match.drive, { ballOn: 35, ballX: 0, down: 1, toGo: 10 });
      g.sim.forceCall = call; g.startHuddle(); g.pickPlay(play);
      const s = g.sim; s.snap();
      while (s.phase === 'live' && s.t < 1.8) s.update(1 / 40);
      return s.phase === 'live' ? s.receivers.map((r) => [r.id, readReceiver(s, r).margin / 3.15]).sort((x, y) => y[1] - x[1]) : null;
    };
    const tally = (play, call, n) => { const top = {}, open = {}; let k = 0; for (let i = 0; i < n; i++) { const m = look(play, call); if (!m) continue; k++; top[m[0][0]] = (top[m[0][0]] || 0) + 1; for (const [id, v] of m) if (v > 1) open[id] = (open[id] || 0) + 1; } return { k, top, open }; };
    const out = window.__plays.filter((q) => !q.run).map((play) => ({ id: play.id, any: tally(play, null, N), one: ['c1', 'c3', 'c2', 'c4'].map((c) => tally(play, c, Math.ceil(N / 2))) }));
    g.sim.forceCall = null;
    return out;
  }, N);
  const share = (t) => Math.max(0, ...Object.values(t.top)) / (t.k || 1), avg = (a) => a.reduce((x, y) => x + y, 0) / a.length, list = (o, k) => Object.entries(o).sort((x, y) => y[1] - x[1]).map(([id, n]) => `${id} ${Math.round((100 * n) / k)}%`).join(' ');
  if (process.env.V) for (const r of rows) console.log(r.id.padEnd(13), `most open: ${list(r.any.top, r.any.k)}`.padEnd(52), `open by a yard: ${list(r.any.open, r.any.k)}`);
  const s = rows.map((r) => share(r.any));
  console.log(`${rows.length} plays. The same man is the most open one on ${Math.round(100 * avg(s))}% of snaps (${s.filter((v) => v >= 0.6).length} plays with one man at 60%+, ${s.filter((v) => v >= 0.75).length} at 75%+); against one and the same call, ${Math.round(100 * avg(rows.flatMap((r) => r.one.filter((t) => t.k).map(share))))}%`);
  await b.close();
})();
