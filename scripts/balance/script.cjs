// The coach's weekly script (src/career/script.ts): what each kind of play on it gains, skipped and sharp, against defenses with habits;
// how many reps come off in practice; and what a defense's habits do to everything else a team calls.
// node scripts/balance/script.cjs [scripts a style]      thrown by the computer's QB, runs on their own (a person does better); SHARP=6 tries another size
const { chromium } = require('playwright');
const N = +(process.argv[2] || 60);
(async () => {
  const b = await chromium.launch(), jobs = [], rows = {};
  for (const style of ['man', 'three', 'two', 'blitz']) for (const kind of ['cold', 'sharp', 'usual', 'nohabit']) jobs.push({ style, kind });
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
    await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
    while (jobs.length) {
      const j = jobs.shift();
      rows[`${j.style}-${j.kind}`] = await p.evaluate(({ style, kind, N, SHARP }) => {
        const g = window.__game, s = g.sim, { CpuQb, callPlay } = window.__cpu, M = window.__script, by = {}; g.update = () => {}; g.level = 'pro'; g.newGame();
        const spot = { open: { on: 30, toGo: 10, down: 1, good: 4 }, third: { on: 45, toGo: 6, down: 3, good: 6 }, red: { on: 94, toGo: 6, down: 1, good: 4 } };
        const snap = (play, when) => {
          const q = spot[when], goal = 210 - (100 - q.on) * 3.15, room = 100 - q.on;
          s.reset(play, goal, { mirror: Math.random() < 0.5, teams: { off: g.yourTeam, def: g.cpuTeam }, callBias: kind === 'nohabit' ? undefined : M.leanOf(style), sharp: kind === 'sharp' ? SHARP || M.SHARP : 0 }); s.snap(); const cpu = play.run ? null : new CpuQb(s);
          for (let k = 0; k < 1500 && s.phase !== 'done'; k++) { const to = cpu && s.phase === 'live' ? cpu.update(s) : null; if (to) s.throwTo(to); s.update(1 / 50); }
          const y = s.result === 'inc' || s.result === 'int' ? 0 : s.touchdown ? room : (210 - s.spotY) / 3.15, o = (by[when + (play.run ? ' run' : ' pass')] ??= { n: 0, y: 0, ok: 0, td: 0, int: 0 });
          o.n++; o.y += y; if (s.result !== 'int' && (s.touchdown || y >= q.good)) o.ok++; if (s.touchdown) o.td++; if (s.result === 'int') o.int++;
        };
        for (let i = 0; i < N; i++) for (const sp of M.makeScript('x', style).plays) for (let k = 0; k < 4; k++) {
          if (kind === 'cold' || kind === 'sharp') { snap(M.playOf(sp.id), sp.when); continue; }
          const d = Object.assign(Object.create(Object.getPrototypeOf(g.match.drive)), g.match.drive, { ballOn: spot[sp.when].on, down: spot[sp.when].down, toGo: spot[sp.when].toGo });
          snap(callPlay(d), sp.when);
        }
        return by;
      }, { ...j, N, SHARP: +(process.env.SHARP || 0) });
    }
  }));
  const pc = (a, n) => `${Math.round((100 * a) / Math.max(1, n))}%`.padStart(4), name = { cold: 'on the script, skipped', sharp: 'on the script, sharp', usual: 'his usual calls', nohabit: 'usual calls, no habits' };
  for (const style of ['all', 'man', 'three', 'two', 'blitz']) {
    console.log(`\n${style.toUpperCase()}`);
    for (const kind of ['cold', 'sharp', 'usual', 'nohabit']) {
      const sum = {}, add = (k, o) => { const t = (sum[k] ??= { n: 0, y: 0, ok: 0, td: 0, int: 0 }); for (const q in o) t[q] += o[q]; };
      for (const st of style === 'all' ? ['man', 'three', 'two', 'blitz'] : [style]) for (const [k, o] of Object.entries(rows[`${st}-${kind}`])) { add(k, o); add('all', o); }
      const cell = (k) => { const o = sum[k]; return o ? `${k} ${(o.y / o.n).toFixed(1).padStart(4)} yds${pc(o.ok, o.n)} good${k.startsWith('red') ? `${pc(o.td, o.n)} TD` : ''}${pc(o.int, o.n)} int` : ''; };
      console.log(`${name[kind].padEnd(24)} ${(style === 'all' ? ['all', 'open run', 'open pass', 'third pass', 'red pass', 'red run'] : ['all']).map(cell).filter(Boolean).join('  |  ')}`);
    }
  }
  await b.close();
})();
