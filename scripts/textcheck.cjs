// Looks at every menu and career screen on a few phones (with their notch and home bar) for text that runs off the page or
// into other text, and says where. The smoke test uses `watch` on a few screens; run this after changing a layout:
//   node scripts/textcheck.cjs [folder for pictures of the bad ones]      (needs the preview server; GAME_URL overrides)

/** In the page: window.__texts() draws the screen once and returns what's wrong with its text. Every run of small rectangles of one colour is a text. */
function watch() {
  window.__texts = () => {
    const g = window.__game, u = window.__careerUI, v = g.view, ctx = document.getElementById('game').getContext('2d');
    const P = CanvasRenderingContext2D.prototype, was = { fillRect: P.fillRect, clip: P.clip, save: P.save, restore: P.restore }, runs = [], stack = [];
    let cur = null, clipped = false;
    P.clip = function (...a) { clipped = true; return was.clip.apply(this, a); };
    P.save = function () { stack.push(clipped); return was.save.call(this); };
    P.restore = function () { clipped = stack.pop() ?? false; return was.restore.call(this); };
    P.fillRect = function (x, y, w, h) {
      was.fillRect.call(this, x, y, w, h);
      if (this !== ctx) return;
      const s = Math.abs(h - 2 / 3) < 0.03 ? 1 : Math.abs(h - 4 / 3) < 0.03 ? 2 : 0; // a row of a letter, at size 1 or 2
      if (!s || w > h * 5.1) { if (!s) cur = null; return; }
      x += this.getTransform().e / 3 - v.before;
      const same = cur && cur.c === this.fillStyle && cur.s === s && y >= cur.y1 - 7 * h - 0.01 && y + h <= cur.y0 + 7 * h + 0.01 && x > cur.last - 4 * s && x < cur.last + 22 * s;
      if (!same) runs.push(cur = { c: this.fillStyle, s, x0: x, x1: x, y0: y, y1: y, n: 0, clipped });
      Object.assign(cur, { x0: Math.min(cur.x0, x), x1: Math.max(cur.x1, x + w), y0: Math.min(cur.y0, y), y1: Math.max(cur.y1, y + h), last: x, n: cur.n + 1 });
    };
    try { g.render(ctx); } finally { Object.assign(P, was); }
    const news = g.screen === 'career' && u.screen === 'hub' ? u.hubLayout(v).ticker : null; // (it scrolls past the edge)
    const list = runs.filter((r) => r.n > 6 && !r.clipped && !(news && r.y0 > news.y - 1 && r.y1 < news.y + news.h + 1 && r.x0 < news.x + news.w));
    const n = (z) => Math.round(z * 10) / 10, at = (r) => `${n(r.x0)}-${n(r.x1)}, ${n(r.y0)}-${n(r.y1)}`, bad = [];
    for (const r of list) if (r.x0 < 1 || r.x1 > v.w - 1 || r.y0 < 0 || r.y1 > v.h + 1) bad.push(`off the ${v.w}x${v.h} page: ${at(r)}`);
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0), d = (a.s * 2) / 3;
      const shadow = Math.abs(Math.abs(b.x0 - a.x0) - d) < 0.2 && Math.abs(Math.abs(b.y0 - a.y0) - d) < 0.2;
      if (x > -1 && y > 0.05 && !shadow) bad.push(`into each other: ${at(a)} and ${at(b)}`);
    }));
    return [...new Set(bad)];
  };
}

/** Phones as the game sees them: width, height, and what the notch and the home bar take (top, right, bottom, left). */
const PHONES = { upright: [390, 797, '0 0 34px 0'], sideways: [844, 390, '0 47px 21px 47px'], small: [375, 667, '0'], 'small sideways': [667, 375, '0'] };
/** In the page: puts it on such a phone (its size is the viewport's). */
const notch = (page, inset) => page.addStyleTag({ content: `#safe { padding: ${inset} !important; }` }).then(() => page.evaluate(() => {
  Object.defineProperty(window, 'orientation', { value: innerWidth > innerHeight ? 90 : 0, configurable: true }); // (turned with its top to the left)
  window.dispatchEvent(new Event('resize'));
}));
module.exports = { watch, PHONES, notch };

if (require.main === module) (async () => {
  const { chromium } = require('playwright');
  const out = process.argv[2];
  let seen = 0, faults = 0;
  const phone = async ([name, [width, height, inset]]) => {
    const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width, height } }); // (a browser each: pages of one browser take turns)
    await page.addInitScript(() => { window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 1000); }); // (each screen is drawn when it's looked at: the frames in between only take time)
    page.on('pageerror', (e) => { faults++; console.log(`${name}: ERROR ${e.message}`); });
    await page.goto(process.env.GAME_URL || 'http://localhost:4173/');
    await page.waitForFunction(() => window.__game);
    await notch(page, inset);
    await page.evaluate(watch);
    const look = async (what, fn, arg) => {
      await page.evaluate(fn, arg);
      const bad = await page.evaluate(() => window.__texts());
      seen++;
      if (!bad.length) return;
      faults++;
      console.log(`${name}, ${what}:\n  ${bad.slice(0, 5).join('\n  ')}`);
      if (out) await page.screenshot({ path: `${out}/${name}-${what}.png`.replace(/ /g, '-') });
    };
    const career = (o) => { Object.assign(window.__careerUI, o); }, college = (o) => { Object.assign(window.__careerUI.college, o); };
    await look('title', () => { window.__game.showTitle(); });
    await look('levels', () => { window.__game.menu.pickLevel = true; });
    await look('settings', () => { window.__game.showTitle(); window.__game.menu.showSettings = true; });
    await look('huddle', () => { const g = window.__game; g.settings.defense = 'sim'; g.newGame(); g.match.offense = 'you'; Object.assign(g.match.drive, { ballOn: 60, down: 4, toGo: 3 }); g.lastPlayId = 'flood'; g.startHuddle(); });
    await look('at the line', () => { const g = window.__game; g.pickPlay(window.__plays.find((q) => q.id === 'flood')); });
    for (const camera of ['close', 'normal', 'wide']) await look(`settings in a game ${camera}`, (c) => { const g = window.__game; if (!g.menu) { g.log.data.rows.push({ n: 1 }); g.pauseOpen = true; const b = g.pauseButtons.settings, P = { x: b.x + 5, y: b.y + 5 }; g.pointerDown(P); g.pointerUp(P); } g.settings.camera = c; g.applySettings(); }, camera);
    await page.evaluate(() => { const g = window.__game; g.settings.camera = 'normal'; g.settings.defense = 'play'; g.applySettings(); });
    await look('start', () => { window.__game.showTitle(); window.__careerUI.open(); });
    await look('create', () => { const u = window.__careerUI, L = u.startLayout(window.__game.view); u.tap({ x: L.fresh.x + 5, y: L.fresh.y + 5 }, window.__game.view); });
    for (const arch of ['gunslinger', 'manager', 'dual']) await look(`create ${arch}`, career, { arch });
    await page.evaluate(() => {
      window.__weeks = (c, n) => { for (let i = 0; i < n && c.s.phase === 'season'; i++) { const p = c.prepareGame(); if (!p) return; if (p.kind !== 'none') window.__quicksim.simToEnd(p.match, p.units); c.finishGame(p); } };
      window.__careerUI.create(); window.__careerUI.toHubForTest();
    });
    for (let year = 0; year < 3; year++) {
      for (const week of [1, 4, 9]) {
        const when = `year ${year + 1} week ${week}`;
        await page.evaluate((n) => window.__weeks(window.__careerUI.career, n), { 1: 0, 4: 3, 9: 5 }[week]);
        await look(`hub ${when}`, () => { const u = window.__careerUI; u.toHubForTest(); u.screen = 'hub'; if (u.career.s.year) u.career.s.role = 'starter'; });
        for (const screen of ['schedule', 'recruiting', 'gameplan']) await look(`${screen} ${when}`, career, { screen });
        for (const standingsTab of ['regions', 'top10', 'nation']) await look(`standings ${standingsTab} ${when}`, career, { screen: 'standings', standingsTab });
        for (const statsTab of ['you', 'team', 'state']) await look(`stats ${statsTab} ${when}`, career, { screen: 'stats', statsTab });
        await look(`game day ${when}`, () => { const u = window.__careerUI; u.screen = 'hub'; u.gameDay(); });
      }
      await page.evaluate(() => window.__weeks(window.__careerUI.career, 20));
      for (const screen of ['banquet', 'summary', 'schedule', 'stats', 'hub']) await look(`${screen} after year ${year + 1}`, career, { screen });
      await look(`playoffs after year ${year + 1}`, career, { screen: 'standings', standingsTab: 'playoffs' });
      await page.evaluate(() => { window.__careerUI.career.nextSeason(); });
    }
    await look('signing', career, { screen: 'signing' });
    await look('trophy case', () => { const u = window.__careerUI; u.career.sign(u.signingRows(window.__game.view)[0].c.id); u.screen = 'done'; });
    await look('start again', career, { screen: 'start' });
    await look('past careers', career, { screen: 'history' });
    await page.evaluate(() => { window.__careerUI.goToCollege(true); });
    for (const week of [1, 7, 13, 25]) {
      await page.evaluate((n) => window.__weeks(window.__careerUI.college.career, n), week === 1 ? 0 : week === 25 ? 12 : 6);
      for (const screen of ['hub', 'schedule', 'stats', 'plan']) await look(`college ${screen} week ${week}`, college, { screen });
      for (const tab of ['top25', 'conf', 'cfp']) await look(`college ${tab} week ${week}`, college, { screen: 'rankings', tab });
      await look(`college game day week ${week}`, () => { const u = window.__careerUI.college; u.screen = 'hub'; if (u.career.s.phase === 'season') u.gameDay(); });
    }
    await look('college summary', () => { const u = window.__careerUI.college; u.screen = u.career.s.phase === 'season' ? 'hub' : 'summary'; });
    await browser.close();
  };
  await Promise.all(Object.entries(PHONES).map(phone));
  console.log(faults ? `${faults} of ${seen} screens have a fault` : `TEXT OK (${seen} screens)`);
  process.exit(faults ? 1 : 0);
})();
