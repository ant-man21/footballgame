// Looks at every menu and career screen on a few phones (with their notch and home bar) for text that runs off the page or
// into other text, and says where. The smoke test uses `watch` on a few screens; run this after changing a layout:
//   node scripts/textcheck.cjs [folder for pictures of the bad ones]      (needs the preview server; GAME_URL overrides)

/** In the page: window.__texts() draws the screen once and returns what's wrong with its text (off the page, or two texts on top of each other). */
function watch() {
  window.__texts = () => {
    const g = window.__game, v = g.view, ctx = document.getElementById('game').getContext('2d'), hd = ctx.canvas.width / (v.before + v.w + v.after);
    const P = CanvasRenderingContext2D.prototype, names = ['fillText', 'beginPath', 'rect', 'moveTo', 'lineTo', 'clip', 'save', 'restore', 'fillRect'], was = {}, texts = [], stack = [], ALL = [-1e9, -1e9, 1e9, 1e9];
    for (const n of names) was[n] = P[n];
    let path = null, clipped = ALL;
    const at = (x, y) => { const m = ctx.getTransform(); return [(m.a * x + m.c * y + m.e) / hd - v.before, (m.b * x + m.d * y + m.f) / hd - v.top]; };
    const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
    const grow = (x, y) => { const [X, Y] = at(x, y); path = path ? [Math.min(path[0], X), Math.min(path[1], Y), Math.max(path[2], X), Math.max(path[3], Y)] : [X, Y, X, Y]; };
    const on = (name, f) => { P[name] = function (...a) { if (this === ctx) f(...a); return was[name].apply(this, a); }; };
    on('beginPath', () => { path = null; });
    on('rect', (x, y, w, h) => { grow(x, y); grow(x + w, y + h); });
    on('moveTo', grow); on('lineTo', grow);
    on('clip', () => { if (path) clipped = cut(clipped, path); });
    on('save', () => { stack.push(clipped); });
    on('restore', () => { clipped = stack.pop() ?? ALL; });
    // (something solid painted over a text hides it: that's a new page or a panel, not a fault)
    on('fillRect', (x, y, w, h) => {
      const m = ctx.getTransform(); if (m.b || !/^#/.test(ctx.fillStyle) || ctx.globalAlpha < 1) return;
      const [X, Y] = at(x, y), [X2, Y2] = at(x + w, y + h);
      for (let i = texts.length - 1; i >= 0; i--) { const t = texts[i].box; if (t[0] >= X - 0.5 && t[2] <= X2 + 0.5 && t[1] >= Y - 0.5 && t[3] <= Y2 + 0.5) texts.splice(i, 1); }
    });
    on('fillText', (t, x, y) => {
      const m = ctx.getTransform(), size = parseFloat(ctx.font.match(/([\d.]+)px/)[1]) * (m.d / hd);
      if (Math.abs(m.b) > 1e-3 || size > 32 || !t.trim()) return; // (the folded paper lies crooked; a poster's faint letters are its ground)
      const q = ctx.measureText(t), [x0, y0] = at(x - q.actualBoundingBoxLeft, y - q.actualBoundingBoxAscent), [x1, y1] = at(x + q.actualBoundingBoxRight, y + q.actualBoundingBoxDescent);
      const whole = [Math.min(x0, x1), y0, Math.max(x0, x1), y1], box = cut(whole, clipped);
      if (box[2] - box[0] > 0.5 && box[3] - box[1] > 0.5) texts.push({ t, whole, box, size });
    });
    ctx.setTransform(hd, 0, 0, hd, v.before * hd, v.top * hd); // (what every frame starts with)
    try { g.render(ctx); } finally { Object.assign(P, was); }
    const n = (z) => Math.round(z * 10) / 10, say = (r) => `"${r.t}" (${r.box.map(n).join(' ')})`, bad = [], L = v.landscape ? -v.before : 0, R = v.landscape ? v.w + v.after : v.w;
    for (const r of texts) if (r.whole[0] < L + 1 || r.whole[2] > R - 1 || r.box[1] < (v.landscape ? 0 : -1) || r.box[3] > v.h + 1) bad.push(`off the ${n(v.w)}x${n(v.h)} page: ${say(r)}`);
    texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => {
      const x = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]), y = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]);
      const line = Math.abs(a.whole[3] - b.whole[3]) < Math.min(a.size, b.size) * 0.5, big = Math.min(a.size, b.size); // (words of one line may touch, and a tail may reach into the next line's capitals)
      if (x > (line ? 0.18 * big : 0.3) && y > (line ? 0.45 : Math.max(0.45, 0.26 * big)) && !(a.t === b.t && Math.abs(a.whole[0] - b.whole[0]) < 1.5)) bad.push(`into each other: ${say(a)} and ${say(b)}`); // (the same text twice, a little off: its shadow)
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
    await look('practice', () => { const g = window.__game; g.startPractice({ onDone: () => g.showTitle() }); });
    await look('practice against', () => { const g = window.__game; g.practiceAction(g.practice, { type: 'against' }); });
    await look('practice snap', () => { const g = window.__game; Object.assign(g.practiceStats, { cmp: 12, att: 18, yards: 164, car: 7, cyds: 41 }); g.practice.call = g.menu.layout(g.view).cards[1].it.call; g.practiceAction(g.practice, { type: 'pick', play: window.__plays.find((q) => q.id === 'pa-seams') }); });
    await look('practice pause', () => { window.__game.pauseOpen = true; });
    await look('practice script', () => { const g = window.__game, w = window.__script.makeScript('x', 'three'); w.reps = [1, 2, 1, 1, 1, 0]; g.pauseOpen = false; g.startPractice({ script: w, style: w.style, onDone: () => g.showTitle() }); });
    await look('huddle with a script', () => { const g = window.__game, w = window.__script.makeScript('x', 'three'); w.reps = [1, 2, 1, 1, 1, 0]; g.level = 'hs'; g.newGame(); g.endIntro(); g.careerGame.script = window.__script.gameScript(w, true); g.match.offense = 'you'; g.match.kickoffBy = null; g.startHuddle(); });
    await look('sharp at the line', () => { const g = window.__game; g.pickPlay(window.__plays.find((q) => q.id === g.careerGame.script.plays[0].id)); });
    await page.evaluate(() => { const g = window.__game; g.level = 'pro'; g.newGame(); g.match.offense = 'you'; g.startHuddle(); g.pickPlay(window.__plays.find((q) => q.id === 'flood')); });
    for (const camera of ['close', 'normal', 'wide']) await look(`settings in a game ${camera}`, (c) => { const g = window.__game; if (!g.menu) { g.log.data.rows.push({ n: 1 }); g.pauseOpen = true; const b = g.pauseButtons.settings, P = { x: b.x + 5, y: b.y + 5 }; g.pointerDown(P); g.pointerUp(P); } g.settings.camera = c; g.applySettings(); }, camera);
    await page.evaluate(() => { const g = window.__game; g.settings.camera = 'normal'; g.settings.defense = 'play'; g.applySettings(); });
    await look('start', () => { window.__game.showTitle(); window.__careerUI.open(); });
    await look('create', () => { const u = window.__careerUI; if (u.screen === 'start') u.press('new', window.__game.view); });
    for (const arch of ['gunslinger', 'manager', 'dual']) await look(`create ${arch}`, career, { arch });
    await page.evaluate(() => {
      window.__weeks = (c, n) => { for (let i = 0; i < n && c.s.phase === 'season'; i++) { const p = c.prepareGame(); if (!p) return; if (p.kind !== 'none') window.__quicksim.simToEnd(p.match, p.units); c.finishGame(p, p.match ? { ...p.match.stats.you } : undefined); } };
      window.__careerUI.create(); window.__careerUI.toHubForTest();
    });
    // a page that scrolls is looked at from the top and from the bottom
    const pages = async (what, set, o) => { await look(what, set, o); if (await page.evaluate((c) => { const u = c ? window.__careerUI.college : window.__careerUI; if (u.scroll.max <= 0) return false; u.scroll.y = u.scroll.max; return true; }, set === college)) await look(`${what}, further down`, () => {}); };
    for (let year = 0; year < 3; year++) {
      for (const week of [1, 4, 9]) {
        const when = `year ${year + 1} week ${week}`;
        await page.evaluate((n) => window.__weeks(window.__careerUI.career, n), { 1: 0, 4: 3, 9: 5 }[week]);
        await look(`home ${when}`, () => { const u = window.__careerUI; u.toHubForTest(); u.screen = 'hub'; if (u.career.s.year) u.career.s.role = 'starter'; });
        for (const screen of ['recruiting', 'gameplan', 'practice']) await pages(`${screen} ${when}`, career, { screen });
        for (let i = 0; i < 3; i++) await pages(`you ${i} ${when}`, career, { screen: 'you', youPart: i });
        for (let i = 0; i < 2; i++) await pages(`team ${i} ${when}`, career, { screen: 'team', teamPart: i });
        for (let paperTab = 0; paperTab < 5; paperTab++) await pages(`paper ${paperTab} ${when}`, career, { screen: 'paper', paperTab });
        await look(`game day ${when}`, () => { const u = window.__careerUI; u.screen = 'hub'; u.gameDay(); });
        await pages(`result ${when}`, () => { const u = window.__careerUI, q = u.plan; if (q && u.screen === 'gameday') { window.__quicksim.simToEnd(q.match, q.units); u.finish({ ...q.match.stats.you }); } u.printedAt = -1e9; });
      }
      await page.evaluate(() => window.__weeks(window.__careerUI.career, 20));
      for (const screen of ['banquet', 'summary', 'you', 'hub']) await pages(`${screen} after year ${year + 1}`, career, { screen });
      for (let paperTab = 0; paperTab < 5; paperTab++) await pages(`paper ${paperTab} after year ${year + 1}`, career, { screen: 'paper', paperTab });
      await page.evaluate(() => { window.__careerUI.career.nextSeason(); });
    }
    await pages('signing', career, { screen: 'signing' });
    await pages('trophy case', () => { const u = window.__careerUI, r = u.career.s.recruit; u.career.sign(r.offers[0] ?? window.__recruiting.walkOns(r, u.career.s.state)[0].id); u.screen = 'done'; });
    await look('start again', career, { screen: 'start' });
    await pages('past careers', () => { window.__careerUI.openHistory(); });
    await page.evaluate(() => { window.__careerUI.goToCollege(); });
    for (const week of [1, 7, 13, 25]) {
      await page.evaluate((n) => window.__weeks(window.__careerUI.college.career, n), week === 1 ? 0 : week === 25 ? 12 : 6);
      for (let i = 0; i < 3; i++) await pages(`college you ${i} week ${week}`, college, { screen: 'you', youPart: i });
      for (let i = 0; i < 2; i++) await pages(`college team ${i} week ${week}`, college, { screen: 'team', teamPart: i });
      for (const screen of ['hub', 'plan', ...(week < 25 ? ['practice'] : [])]) await pages(`college ${screen} week ${week}`, college, { screen });
      for (let paperTab = 0; paperTab < 6; paperTab++) await pages(`college paper ${paperTab} week ${week}`, college, { screen: 'paper', paperTab });
      await look(`college game day week ${week}`, () => { const u = window.__careerUI.college; u.screen = 'hub'; if (u.career.s.phase === 'season') u.gameDay(); });
      await pages(`college result week ${week}`, () => { const u = window.__careerUI.college, q = u.plan; if (q && u.screen === 'gameday') { window.__quicksim.simToEnd(q.match, q.units); u.finish({ ...q.match.stats.you }); } u.printedAt = -1e9; });
    }
    await pages('college summary', () => { const u = window.__careerUI.college; window.__weeks(u.career, 20); u.screen = 'summary'; });
    await pages('the end of college', college, { screen: 'done' });
    // the start page with more than one career on it
    await pages('start from college', () => { window.__careerUI.open(); });
    await look('erase from college', () => { window.__careerUI.press('wipe', window.__game.view); });
    await pages('past career with college', () => { const u = window.__careerUI; u.openHistory(); u.press('career0', window.__game.view); });
    await pages('start with four', () => { const u = window.__careerUI, q = u.college.career.s; if (q.phase === 'done') { q.phase = 'season'; u.college.career.save?.(); } for (const [a, b] of [['CHRISTOPHER', 'WASHINGTON'], ['ELI', 'FITZGERALD'], ['MASON', 'REED']]) u.create(a, b, 'GA', 'dual'); u.open(); u.press('new', window.__game.view); });
    await look('erase a career', () => { window.__careerUI.press('wipe', window.__game.view); });
    await browser.close();
  };
  await Promise.all(Object.entries(PHONES).map(phone));
  console.log(faults ? `${faults} of ${seen} screens have a fault` : `TEXT OK (${seen} screens)`);
  process.exit(faults ? 1 : 0);
})();
