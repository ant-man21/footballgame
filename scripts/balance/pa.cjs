// Play action against ordinary passes, thrown by the computer's QB on 1st and 10:
//   node scripts/balance/pa.cjs [snaps]      LEAN=1 the defense expects a run (you run a lot), LEAN=-1 it doesn't (you never do)
const { chromium } = require('playwright');
const N = +process.argv[2] || 200, LEAN = +(process.env.LEAN || 0);
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/');
  await p.waitForFunction(() => window.__game);
  const rows = await p.evaluate(([N, LEAN]) => {
    const g = window.__game; g.level = 'pro'; g.newGame();
    const runs = { '-1': Array(10).fill(false), 0: [], 1: Array(10).fill(true) }[LEAN];
    const { CpuQb } = window.__cpu;
    return window.__plays.filter((q) => !q.run && q.category !== 'screen').map((play) => {
      const o = { id: play.id, pa: !!play.hand, n: 0, cmp: 0, att: 0, yds: 0, int: 0, sack: 0, big: 0 };
      for (let i = 0; i < N; i++) {
        g.history = []; g.throws = []; g.runs = runs; g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.quarter = 1;
        Object.assign(g.match.drive, { ballOn: 30, ballX: 0, down: 1, toGo: 10 });
        g.startHuddle(); g.pickPlay(play);
        const s = g.sim; s.snap(); const q = new CpuQb(s);
        while (s.phase !== 'done' && s.t < 20) { const to = s.phase === 'live' ? q.update(s) : null; if (to) s.throwTo(to); s.update(1 / 40); }
        const y = (210 - s.spotY) / 3.15; o.n++;
        if (s.result === 'sack') { o.sack++; o.yds += y; } else { o.att++; if (s.result === 'int') o.int++; if (s.result === 'catch') { o.cmp++; o.yds += y; if (y >= 20) o.big++; } }
      }
      return o;
    });
  }, [N, LEAN]);
  const pc = (a, n) => `${Math.round((100 * a) / Math.max(1, n))}%`.padStart(4), line = (id, o) => console.log(`${id.padEnd(14)} ${(o.yds / o.n).toFixed(1).padStart(5)} yds a play  caught ${pc(o.cmp, o.att)}  20+ ${pc(o.big, o.n)}  picked ${pc(o.int, o.att)}  sacked ${pc(o.sack, o.n)}`);
  const sum = (l) => l.reduce((t, r) => { for (const k of ['n', 'cmp', 'att', 'yds', 'int', 'sack', 'big']) t[k] = (t[k] || 0) + r[k]; return t; }, {});
  for (const r of rows.filter((x) => x.pa || process.env.V)) line(r.id, r);
  line('ALL PA', sum(rows.filter((r) => r.pa))); line('OTHER PASSES', sum(rows.filter((r) => !r.pa)));
  await b.close();
})();
