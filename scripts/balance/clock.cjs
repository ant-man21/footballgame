// How many plays a person gets in a game, and how long a drive on the ground takes off the clock:
// node scripts/balance/clock.cjs [games] ; offense only, high school, 2:30 quarters, at the pace of the owner's play log (about 3 real seconds between plays)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:4173/'); await p.waitForFunction(() => window.__game);
  console.log(await p.evaluate((N) => {
    const g = window.__game, P = Object.getPrototypeOf(g).update, out = []; g.update = () => {}; g.settings.defense = 'sim'; g.settings.quarter = '2.5';
    const runs = window.__plays.filter((q) => q.run === 'hand'), passes = window.__plays.filter((q) => !q.run && q.category !== 'shots');
    for (const [name, share] of [['half runs', 0.5], ['all runs', 1]]) {
      let mine = 0, used = 0, snaps = 0, real = 0, you = 0, cpu = 0, poss = 0, theirs = 0; const drives = [];
      for (let k = 0; k < N; k++) {
        g.level = 'hs'; g.newGame(); let wait = 0, guard = 0, t0 = null, d0 = null, brain = null; const T = () => (g.match.quarter - 1) * 150 + 150 - g.match.clock;
        while (g.screen !== 'final' && !g.match.over && !g.match.ot && guard++ < 200000) {
          const before = g.screen, off = g.match.offense;
          if (g.screen === 'halftime' || g.screen === 'intro') { g.screen === 'intro' ? g.endIntro() : (g.halftimeAt = -99); }
          if (g.screen === 'huddle') { wait += 1 / 30; if (wait > 1.0) { wait = 0; if (g.match.kickoffBy) g.match.autoDecide(); if (g.match.tryFor) { const b = g.match.kickExtraPoint(); if (g.match.kickoffBy) g.match.autoDecide(); g.startHuddle(); continue; } const dn = g.match.drive.down, call = dn === 4 && g.match.drive.toGo > 3 ? 'punt' : null; if (call && g.match.drive.ballOn < 70) { g.match.punt(); g.startHuddle(); continue; } const list = Math.random() < share ? runs : passes; g.pickPlay(list[Math.floor(Math.random() * list.length)]); snaps++; brain = null; } }
          else if (g.screen === 'play' && g.sim.phase === 'presnap') { wait += 1 / 30; if (wait > 0.6) { wait = 0; g.snap(); brain = new window.__cpu.CpuQb(g.sim); } }
          else if (g.screen === 'play' && g.sim.phase === 'live' && brain && !g.sim.play.run) { const to = brain.update(g.sim); if (to) g.sim.throwTo(to); }
          if (g.banner?.kind === 'kick') g.kick(false);
          P.call(g, 1 / 60); if (g.screen === 'play' || g.screen === 'huddle' || g.screen === 'banner') real += 1 / 60;
        }
        you += g.match.score.you; cpu += g.match.score.cpu;
      }
      out.push(`${name}: you get ${(snaps / N).toFixed(0)} snaps a game, ${(real / N / 60).toFixed(1)} minutes to play, ${(you / N).toFixed(0)}-${(cpu / N).toFixed(0)}`);
    }
    return out.join('\n');
  }, +(process.argv[2] || 6)));
  await b.close();
})();
