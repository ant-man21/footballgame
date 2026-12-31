// The highlights of simulated drives: node highlights.cjs [drives]
// How long it takes to find a real play that matches each simulated one, and how close it comes.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 844, height: 390 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
  console.log(await p.evaluate((N) => {
    const g = window.__game, Q = window.__quicksim, H = window.__highlights; g.update = () => {}; g.level = 'college'; g.newGame(); g.menuOpen = false;
    const teams = { off: g.cpuTeam, def: g.yourTeam }, R = {}, bad = []; let drives = 0, shown = 0;
    while (drives < N) {
      g.match.offense = 'cpu'; g.match.kickoffBy = null; g.match.tryFor = null; Object.assign(g.match, { quarter: 1, clock: 150, over: false }); Object.assign(g.match.drive, { ballOn: 25, ballX: 0, down: 1, toGo: 10 });
      const log = []; Q.simDrive(g.match, { you: { off: 0, def: 4 }, cpu: { off: 0, def: 0 } }, { runoff: 8, log }); drives++;
      for (const line of H.pickPlays(log)) {
        const c = new H.Clip(line, teams, 0), t0 = performance.now(); while (!c.ready) c.work(50);
        const ms = performance.now() - t0; shown++; const key = line.kind + (line.td ? ' TD' : line.yards >= 20 ? ' 20+' : ''); const r = (R[key] ??= { n: 0, ms: [], tries: [], off: [], none: 0, same: 0, secs: [] }); r.n++; r.ms.push(ms); r.tries.push(c.tries);
        if (!c.take) { r.none++; bad.push(`${line.kind} ${line.yards.toFixed(1)} td ${line.td} from ${line.ballOn}`); continue; }
        r.off.push(c.take.off); const a = c.play(); a.snap(); while (!a.done && a.secs < 16) a.step(); r.secs.push(a.secs);
        if (a.sim.result === line.kind && a.sim.touchdown === line.td && (line.kind === 'inc' || line.td || Math.abs(a.yards - line.yards) <= c.take.off + 0.81)) r.same++;
      }
    }
    const q = (v, f) => { v = [...v].sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * f))].toFixed(1) : '-'; };
    return `${shown / drives} clips a drive\n` + Object.entries(R).map(([k, r]) => `${k.padEnd(10)} ${String(r.n).padStart(3)}  tries ${q(r.tries, 0.5)} (90% ${q(r.tries, 0.9)})  ms ${q(r.ms, 0.5)} (90% ${q(r.ms, 0.9)}, worst ${q(r.ms, 1)})  yards off beyond 0.8: ${q(r.off, 0.5)} (worst ${q(r.off, 1)})  the replay is the same: ${r.same}/${r.n - r.none}  none found ${r.none}  ${q(r.secs, 0.5)} s long`).join('\n') + (bad.length ? '\nnone for: ' + bad.join('; ') : '');
  }, +(process.argv[2] || 40))); await b.close();
})();
