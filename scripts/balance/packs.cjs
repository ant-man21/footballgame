// The defense's personnel packages (src/defense/subs.ts): what runs and passes gain against each one, by the offense's formation.
// node scripts/balance/packs.cjs [snaps a play] ; V=1 = by formation too      1st and 10 at your 30; runs on their own (no steering), passes thrown by the computer's QB
const { chromium } = require('playwright');
const N = +(process.argv[2] || 60);
(async () => {
  const b = await chromium.launch(), jobs = [], rows = {};
  for (const pack of ['dime', 'nickel', 'base', 'heavy']) for (const run of [true, false]) jobs.push({ pack, run });
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
    await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
    while (jobs.length) {
      const j = jobs.shift();
      rows[`${j.pack}-${j.run}`] = await p.evaluate(({ pack, run, N }) => {
        const g = window.__game, s = g.sim, { CpuQb } = window.__cpu, by = {}; g.update = () => {}; g.level = 'pro'; g.newGame();
        for (const play of window.__plays.filter((q) => (run ? q.run === 'hand' : !q.run))) for (let i = 0; i < N * (run ? 6 : 1); i++) {
          s.reset(play, 210 - 70 * 3.15, { mirror: i % 2 === 1, pack }); const box = s.box; s.snap(); const q = run ? null : new CpuQb(s);
          for (let k = 0; k < 1500 && s.phase !== 'done'; k++) { const to = q && s.phase === 'live' ? q.update(s) : null; if (to) s.throwTo(to); s.update(1 / 50); }
          const y = s.touchdown ? 70 : (210 - s.spotY) / 3.15;
          for (const key of ['ALL', play.formation]) { const o = (by[key] ??= { n: 0, y: 0, lost: 0, few: 0, ten: 0, twenty: 0, cmp: 0, int: 0, sack: 0, box: 0 }); o.n++; o.box += box; if (s.result === 'int' || s.result === 'inc') { o[s.result === 'int' ? 'int' : 'n0'] = (o[s.result === 'int' ? 'int' : 'n0'] || 0) + 1; o.few++; continue; } o.y += y; if (s.result === 'catch') o.cmp++; if (s.result === 'sack') o.sack++; if (y < -0.5) o.lost++; if (y < 2.5) o.few++; if (y >= 10) o.ten++; if (y >= 20) o.twenty++; }
        }
        return by;
      }, { ...j, N });
    }
  }));
  const pc = (a, n) => `${Math.round((100 * a) / Math.max(1, n))}%`.padStart(4);
  for (const run of [true, false]) {
    console.log(run ? '\nRUNS' : '\nPASSES');
    for (const f of ['ALL', 'spread', 'trips', 'ace', 'heavy']) if (f === 'ALL' || process.env.V) for (const pack of ['dime', 'nickel', 'base', 'heavy']) {
      const o = rows[`${pack}-${run}`][f]; if (!o) continue;
      console.log(`${f.padEnd(7)} vs ${pack.padEnd(7)} box ${(o.box / o.n).toFixed(1)}  ${(o.y / o.n).toFixed(1).padStart(5)} yds  lost${pc(o.lost, o.n)}  under 3${pc(o.few, o.n)}  10+${pc(o.ten, o.n)}  20+${pc(o.twenty, o.n)}${run ? '' : `  caught${pc(o.cmp, o.n - o.sack)}  picked${pc(o.int, o.n - o.sack)}  sacked${pc(o.sack, o.n)}`}`);
    }
  }
  await b.close();
})();
