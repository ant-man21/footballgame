// Smoke test: loads the built game on an emulated phone and drives it with
// real touch events (Chrome DevTools): call a play in the huddle, snap and
// throw in one touch (both aim modes), get sacked, run after the catch, punt on
// 4th down, call a defense and play a snap with the linebacker joystick, pause
// (timeout, settings, restart), the clock between plays and the two-minute
// warning, auto-play a whole game, and check every call fields 11 players.
// Usage: npm run build && npx vite preview --port 4173 &  then  npm run test:smoke
// It runs in parts, side by side, each with a browser of its own (about a minute); PART=game runs one of them alone.
const { chromium, devices } = require('playwright');
const fs = require('fs'), os = require('os');
const { watch, PHONES, notch } = require('./textcheck.cjs');

const URL = process.env.GAME_URL || 'http://localhost:4173/';
const OUT = process.env.SHOT_DIR || '.', LOGFILE = `${os.tmpdir()}/smoke-playlog.json`;

const PARTS = ['title', 'game', 'rules', 'career'];

/** All the parts at once; their output one after the other, and SMOKE OK at the end if all of them are. */
async function everything() {
  const { spawn } = require('child_process');
  const runs = PARTS.map((part) => new Promise((done) => {
    const p = spawn(process.execPath, [__filename], { env: { ...process.env, PART: part } }); let text = '';
    p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; });
    p.on('close', (code) => { console.log(`--- ${part}\n${text.trimEnd()}`); done(code === 0 && text.trimEnd().endsWith('PART OK')); });
  }));
  const ok = await Promise.all(runs);
  if (ok.every(Boolean)) console.log('SMOKE OK'); else { console.error(`SMOKE FAIL: ${PARTS.filter((_, i) => !ok[i]).join(', ')}`); process.exit(1); }
}

async function smoke(part) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  const cdp = await context.newCDPSession(page);

  const G = (fn, arg) => page.evaluate(fn, arg);
  const toScreen = (p) => G((p) => window.__toPage(p), p); // logical -> page pixels (a game is turned sideways on an upright phone)
  const finger = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const touch = async (type, pts) => { if (type === 'touchStart') await settle(); await finger(type, pts); };
  const settle = () => page.waitForFunction(() => window.__settled(), null, { polling: 20 }); // (right after the page changes a touch on the same spot doesn't count)
  const tap = async (p) => { await touch('touchStart', [await toScreen(p)]); await touch('touchEnd', []); };
  const phase = () => G(() => window.__game.sim.phase);
  const waitPhase = (ph, timeout = 10000) =>
    page.waitForFunction((ph) => window.__game.sim.phase === ph, ph, { timeout });
  const check = (cond, msg) => { if (!cond) throw new Error(msg); console.log('ok  ' + msg); };

  const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  // the career's pages know where everything on them is: touch it by its name, with a real finger
  const spot = (id) => G((id) => window.__careerUI.spot(id, window.__game.view), id);
  const press = async (id) => { const r = await spot(id); if (!r) throw new Error(`nothing called ${id} on this page (${await G(() => window.__careerUI.screen)})`); await tap(mid(r)); };
  const tt = await G(() => { const g = window.__game; return g.menu.titleLayout(g.view); });
  // (what the parts share)
  const offense = `const g = window.__game; g.match.offense = 'you'; g.match.drive.down = 1; g.match.drive.toGo = 10; g.match.drive.ballOn = 25; g.match.clockRunning = false;`;

  if (part === 'title') {
  // 0. Title screen: PLAY NOW / CAREER / TEAM / SETTINGS; the game options live in SETTINGS.
  check(await G(() => window.__game.screen === 'title' && !window.__game.menu.showSettings && document.title === 'Pig Skin'), 'the game opens on the title screen (no settings on it), and it\'s called Pig Skin');
  await page.screenshot({ path: `${OUT}/smoke-title.png` });
  // behind it a game goes on, seen from the sideline; the page fills a tall phone, and the buttons are where they look
  const live = await G(() => {
    const g = window.__game, h = document.getElementById('game').getContext('2d'), f = document.getElementById('field'), upd = g.update, seen = new Set(), v = g.view, grass = []; g.showTitleGame = true; g.showTitle(); g.update = () => {};
    // how much of a strip across the picture is grass: each play's best moment (after a touchdown the painted end zone fills it)
    const look = () => { const d = f.getContext('2d').getImageData(0, Math.floor(f.height * 0.35), f.width, 60).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 10 && d[i + 1] > d[i + 2] + 10) n++; return n / (f.width * 60); };
    let frames = 0; for (; frames < 60 * 25 && seen.size < 3; frames++) { upd.call(g, 1 / 60); g.filmMs = 0; if (frames % 6 === 0 || !g.title?.on) g.render(h); else { g.title.update(1 / 60); g.titleAt = g.clock; } if (g.title.on) seen.add(g.title.acting); if (frames % 30 === 0 && g.title.on && g.title.t > 0.5) grass[seen.size - 1] = Math.max(grass[seen.size - 1] ?? 0, look()); }
    const box = document.getElementById('screen').getBoundingClientRect();
    g.showTitleGame = false; g.showTitle(); g.update = upd; delete g.update; return { plays: seen.size, green: grass.length < 2 ? 0 : Math.min(grass[0], grass[1]), full: box.height / innerHeight, more: v.top + v.below };
  });
  check(live.plays >= 3 && live.green > 0.25 && live.full > 0.98 && live.more > 0, `title: plays go on behind the buttons (${live.plays} seen, ${Math.round(live.green * 100)}% grass), all over the screen`);
  await tap(mid(tt.settings));
  const tl = await G(() => { const g = window.__game; const L = g.menu.settingsLayout(g.view); const q = L.rows.find((r) => r.row.key === 'quarter'); return q && { right: q.right, done: L.done, open: g.menu.showSettings }; });
  check(tl && tl.open, 'SETTINGS opens the settings menu, with the quarter length');
  check(await G(() => window.__game.settings.quarter === '2.5'), 'settings: quarters default to 2:30');
  await tap(mid(tl.right)); // 2:30 -> 3:00
  check(await G(() => window.__game.settings.quarter === '3' && JSON.parse(localStorage.getItem('footballgame.settings')).quarter === '3'), 'settings: quarter length steps by 30 seconds (3:00) and saves');
  await tap(mid(tl.done));
  check(await G(() => window.__game.screen === 'title' && !window.__game.menu.showSettings), 'DONE goes back to the title screen');
  // TEAM: your roster, NEW TEAM rolls a fresh one (tap twice), BACK returns
  const tb = tt.team;
  await tap({ x: tb.x + tb.w / 2, y: tb.y + tb.h / 2 });
  const rv = await G(() => { const g = window.__game; const r = g.rosterView; return r && { fresh: r.spot('new', g.view), back: r.spot('back', g.view), n: g.team.players.length, first: g.team.players[0].name }; });
  check(!!rv && rv.n === 24, `TEAM shows your roster (${rv && rv.n} players)`);
  await tap({ x: rv.fresh.x + rv.fresh.w / 2, y: rv.fresh.y + rv.fresh.h / 2 });
  await tap({ x: rv.fresh.x + rv.fresh.w / 2, y: rv.fresh.y + rv.fresh.h / 2 });
  check(await G(() => window.__game.team.players.length === 24 && JSON.parse(localStorage.getItem('footballgame.roster')).players.length === 24), 'NEW TEAM (tap twice) rolls and saves a new roster');
  await page.screenshot({ path: `${OUT}/smoke-roster.png` });
  await tap({ x: rv.back.x + rv.back.w / 2, y: rv.back.y + rv.back.h / 2 });
  check(await G(() => !window.__game.rosterView && window.__game.screen === 'title'), 'BACK returns to the title screen');
  // PRACTICE: any play against any defense, over and over, no clock and no score
  await tap(mid(tt.practice));
  const quick = (type) => G((t) => window.__game.menu.layout(window.__game.view).quick.find((q) => q.type === t)?.r, type), cardAt = (i) => G((i) => { const c = window.__game.menu.layout(window.__game.view).cards[i]; return { ...c.r, id: c.it.id }; }, i);
  check(await G(() => !!window.__game.practice && window.__game.screen === 'huddle'), 'PRACTICE opens the play selection on the practice field');
  await tap(mid(await quick('spot')));
  await tap(mid(await quick('against')));
  const against = await cardAt(2);
  await tap(mid(against));
  const rep = await cardAt(1);
  await tap(mid(rep));
  const pr1 = await G(() => { const g = window.__game; return { play: g.play.id, call: g.sim.call.id, on: g.match.drive.ballOn, screen: g.screen, empty: g.theme().empty, change: !!g.playsButton }; });
  check(pr1.screen === 'play' && pr1.play === rep.id && pr1.call === against.id && pr1.on === 50 && pr1.empty && pr1.change, `practice: ${pr1.play} against ${pr1.call} from midfield, nobody in the stands`);
  const prThrow = mid(await G(() => { const v = window.__game.view; return { x: v.w * 0.5, y: v.h * 0.55, w: 0, h: 0 }; }));
  await touch('touchStart', [await toScreen(prThrow)]);
  await page.waitForFunction(() => window.__game.sim.canThrow || window.__game.sim.phase !== 'live');
  await touch('touchMove', [await toScreen({ x: prThrow.x + 4, y: prThrow.y + 26 })]);
  await touch('touchEnd', []);
  await page.waitForFunction(() => window.__game.screen === 'play' && window.__game.sim.phase === 'presnap' && window.__game.practiceStats.plays > 0, null, { timeout: 15000 });
  const pr2 = await G(() => { const g = window.__game; return { play: g.play.id, call: g.sim.call.id, n: g.practiceStats.plays, clock: g.match.clock, seen: g.history.length + g.throws.length, log: g.match.score.you }; });
  check(pr2.play === rep.id && pr2.call === against.id && pr2.n === 1 && pr2.clock === 900 && pr2.seen === 0, `...then the same again straight away (${pr2.n} snap, the clock stands, the defense doesn't learn it)`);
  const pr3 = await G(() => { const g = window.__game, ids = new Set(); g.practiceAction(g.practice, { type: 'random' }); for (let i = 0; i < 12; i++) { ids.add(g.play.id); g.practice.place(); g.startHuddle(); } g.pauseOpen = true; const b = g.pauseButtons.team; return { n: ids.size, b }; });
  await tap(mid(pr3.b));
  check(pr3.n >= 8 && await G(() => window.__game.screen === 'title' && !window.__game.practice), `RANDOM PLAYS: ${pr3.n} different ones in 12 snaps; PAUSE > LEAVE PRACTICE goes back to the title`);
  await tap(mid(tt.play));
  const lv = await G(() => { const g = window.__game; return g.menu.pickLevel && g.menu.levelLayout(g.view); });
  check(!!lv, 'PLAY NOW asks for a level (HIGH SCHOOL / COLLEGE / PRO)');
  await tap(mid(lv.college));
  const exg = await G(() => { const g = window.__game, cg = g.careerGame; return cg && { ex: cg.exhibition, big: cg.crowd.big, tier: cg.you.tier, opp: cg.opp.tier, screen: g.screen, you: g.match.names.you, cpu: g.match.names.cpu, coach: cg.coachCalls, sim: cg.simDefense }; });
  check(exg && exg.ex && exg.big && exg.tier === -6 && exg.opp === -6 && exg.screen === 'huddle' && exg.you !== exg.cpu && !exg.coach && !exg.sim, `COLLEGE: random schools at college level, you call the plays (${exg && exg.you} vs ${exg && exg.cpu})`);
  check(await G(() => { const g = window.__game; g.match.quarter = 3; g.afterBanner(); const on = g.screen === 'halftime'; g.render(g.ctx ?? document.getElementById('game').getContext('2d')); g.halftimeAt -= 2; g.pointerDown({ x: 90, y: 160 }); g.pointerUp({ x: 90, y: 160 }); return on && g.screen === 'huddle'; }), 'COLLEGE: the half brings the halftime show (band, cheer squad, stats); a tap starts the second half');
  check(await G(() => { const g = window.__game; g.pauseOpen = true; const b = g.pauseButtons; g.pointerDown({ x: b.title.x + 5, y: b.title.y + 5 }); g.pointerUp({ x: b.title.x + 5, y: b.title.y + 5 }); return g.screen === 'title' && !g.careerGame; }), 'exhibition: MAIN MENU from pause returns to the title');
  await tap(mid(tt.play));
  await tap(mid(lv.hs));
  check(await G(() => { const g = window.__game, cg = g.careerGame; return !!cg && cg.exhibition && !cg.crowd.big && cg.you.tier === -16 && g.screen === 'huddle'; }), 'HIGH SCHOOL: random high schools at high school level');
  await G(() => window.__game.showTitle());
  const edges = await G(() => { const g = window.__game, d0 = g.settings.difficulty, out = []; for (const d of ['rookie', 'allpro']) { g.settings.difficulty = d; g.applySettings(); let t = 0; for (let i = 0; i < 8; i++) { g.level = 'hs'; g.newGame(); t += g.careerGame.units.cpu.off / 8; } out.push(t); g.showTitle(); } g.settings.difficulty = d0; g.applySettings(); g.level = 'pro'; return out; });
  check(edges[0] < -3 && edges[1] > 2.5, `DIFFICULTY counts in their simulated drives too (their offense ${edges.map((e) => e.toFixed(1)).join(' on ROOKIE, ')} on ALL-PRO)`);
  // OFFENSE ONLY: the other team's drives are simulated, in every PLAY NOW game
  await tap(mid(tt.play));
  await tap(mid(lv.side));
  await tap(mid(lv.pro));
  const only = await G(() => { const g = window.__game, out = []; for (let i = 0; i < 6; i++) { g.match.offense = 'cpu'; g.match.kickoffBy = null; g.match.tryChoice = false; g.startHuddle(); out.push(g.screen === 'banner' && g.banner.headline); } g.level = 'hs'; g.newGame(); const hs = g.careerGame.simDefense, kept = JSON.parse(localStorage.getItem('footballgame.settings')).defense; g.showTitle(); return { out, hs, kept }; });
  check(only.out.every((h) => h === 'CPU DRIVE') && only.hs && only.kept === 'sim', `OFFENSE ONLY: their drives are simulated (${only.out.length} in a row), at every level, and it's remembered`);
  // ...and shown from the sideline: real plays that end the way the simulation did
  const show = await G(() => {
    const g = window.__game, C = CanvasRenderingContext2D.prototype, put = C.putImageData, pic = C.drawImage, out = { shows: 0, plays: 0, wrong: [], frames: 0, puts: 0, pics: 0, secs: [], ends: 0, skip: null, tap: 0, off: null };
    const h = document.getElementById('game').getContext('2d'), step = () => { g.update(1 / 60); g.filmMs = 0; g.render(h); out.frames++; }; // (filmMs: a slow phone draws every other picture)
    C.putImageData = function (...a) { if (this === g.fieldCtx) out.puts++; return put.apply(this, a); };
    C.drawImage = function (...a) { if (this === g.fieldCtx) out.pics++; return pic.apply(this, a); };
    const drive = () => { g.match.offense = 'cpu'; g.match.kickoffBy = null; g.match.tryFor = null; g.match.tryChoice = false; Object.assign(g.match, { quarter: 1, clock: 150, over: false }); Object.assign(g.match.drive, { ballOn: 25, ballX: 0, down: 1, toGo: 10 }); g.startHuddle(); };
    g.level = 'college'; g.newGame(); if (g.intro) g.intro = null; g.showDrives = true;
    for (let i = 0; i < 5; i++) {
      drive(); if (g.screen !== 'drive') continue;
      out.shows++; const seen = new Set(); let n = 0;
      while (g.screen === 'drive' && n++ < 3600) {
        const a = g.drive.acting; if (a && a.done && !seen.has(a)) { seen.add(a); out.plays++; if (a.sim.t > a.secs * 1.05) out.wrong.push(`too fast: ${a.sim.t.toFixed(1)} s of football in ${a.secs.toFixed(1)}`); if (a.sim.result !== a.line.kind || a.sim.touchdown !== a.line.td || (a.line.kind !== 'inc' && !a.line.td && Math.abs(a.yards - a.line.yards) > 5)) out.wrong.push(`${a.line.kind} ${a.line.yards.toFixed(1)}: ${a.sim.result} ${a.yards.toFixed(1)}`); }
        step();
      }
      out.secs.push(Math.round(n / 60)); if (g.screen === 'banner' && / DRIVE$/.test(g.banner.headline)) out.ends++;
    }
    const f = [out.frames, out.puts, out.pics];
    for (let i = 0; i < 9 && g.screen !== 'drive'; i++) drive();
    for (let i = 0; i < 300 && g.drive.part !== 'play'; i++) step(); // (the card is up for 1.5 s, longer while the play is still looked for) a tap: on to the next play; SKIP: to the result
    if (g.drive) { const at = g.drive.acting; g.drive.tap({ x: 200, y: 120 }, g.view); step(); out.tap = !g.drive || g.drive.part === 'between' || g.drive.over || g.drive.acting !== at; }
    for (let i = 0; i < 9 && g.screen !== 'drive'; i++) drive();
    const k = g.drive.skipButton(g.view); g.drive.tap({ x: k.x + 5, y: k.y + 5 }, g.view); step(); out.skip = g.screen;
    g.settings.drives = 'result'; drive(); out.off = g.screen; g.settings.drives = 'show'; g.showDrives = false;
    C.putImageData = put; C.drawImage = pic; g.careerGame = null; g.level = 'pro'; g.showTitle(); [out.frames, out.puts, out.pics] = f; return out;
  });
  check(show.shows >= 3 && show.ends === show.shows && show.plays >= show.shows && !show.wrong.length, `their drives are shown from the sideline: ${show.plays} plays in ${show.shows} drives end as simulated (${show.secs.join(', ')} s)${show.wrong.length ? ' WRONG ' + show.wrong.join('; ') : ''}`);
  check(show.puts === show.frames && show.pics === 0 && show.tap && show.skip === 'banner' && show.off === 'banner', `the sideline picture goes out in one piece (${show.puts} for ${show.frames} frames); tap = next play, SKIP and RESULT ONLY go to the result`);
  await tap(mid(tt.play));
  await tap(mid(lv.side));
  await tap(mid(lv.pro));
  check(await G(() => window.__game.screen === 'huddle' && window.__game.match.clockText === '3:00' && !window.__game.careerGame), 'PRO starts the classic game with 3:00 quarters');
  // the pregame show (off by default under automation): it plays, the crowd is up, a tap skips to the huddle
  check(await G(() => { const g = window.__game; g.introEnabled = true; g.newGame(); return g.screen === 'intro' && !!g.intro; }), 'a new game opens with the pregame show');
  // the phone is turned while the camera flies in, and like an iPhone it tells its new size late and without saying so:
  // the picture ends up straight, all over the screen and as close as before, and the show waits while it's dark
  const look = () => G(() => { const g = window.__game, el = document.getElementById('screen'), r = el.getBoundingClientRect(), d = document.documentElement; return { yard: g.sideline.f / g.sideline.W, dark: el.style.opacity === '0', turned: !!el.style.transform, fits: Math.abs(r.width - d.clientWidth) < 3 && Math.abs(r.height - d.clientHeight) < 3 && Math.abs(r.x) < 3 && Math.abs(r.y) < 3, t: g.intro.t }; });
  await page.waitForFunction(() => window.__game.intro.t > 0.4);
  const upright = page.viewportSize(), held = await look();
  await G(() => { const d = document.documentElement, was = [innerWidth, innerHeight]; window.__late = true; window.__own = ['innerWidth', 'innerHeight'].map((k) => Object.getOwnPropertyDescriptor(window, k)); ['innerWidth', 'innerHeight'].forEach((k, i) => Object.defineProperty(window, k, { configurable: true, get: () => (window.__late ? was[i] : i ? d.clientHeight : d.clientWidth) })); });
  await page.setViewportSize({ width: upright.height, height: upright.width });
  await page.waitForTimeout(200);
  await G(() => { window.__late = false; });
  await page.waitForFunction(() => document.getElementById('screen').style.opacity === '0', null, { timeout: 2000 });
  const mid1 = await look(); await page.waitForTimeout(120); const mid2 = await look();
  await page.waitForFunction(() => document.getElementById('screen').style.opacity === '1', null, { timeout: 3000 });
  await page.waitForTimeout(100);
  const level = await look();
  await G(() => ['innerWidth', 'innerHeight'].forEach((k, i) => Object.defineProperty(window, k, window.__own[i])));
  await page.setViewportSize(upright);
  await page.waitForTimeout(800);
  const back = await look();
  check(held.turned && !level.turned && level.fits && back.turned && back.fits && !back.dark && mid2.t === mid1.t && [level, back].every((q) => Math.abs(q.yard / held.yard - 1) < 0.02), `turning the phone in the pregame show: straight, full screen, no closer than before (${(held.yard * 100).toFixed(0)} / ${(level.yard * 100).toFixed(0)} / ${(back.yard * 100).toFixed(0)}), and it waits meanwhile`);
  await page.waitForFunction(() => window.__game.intro.t > 5.2, null, { timeout: 15000 });
  check(await G(() => window.__game.screen === 'intro' && window.__game.crowd().hype > 0.3), 'pregame: the team runs out, the crowd is on its feet');
  await page.screenshot({ path: `${OUT}/smoke-intro.png` });
  // wherever the sideline camera goes, the grass stays grass (nothing from behind the camera flips over the picture)
  const lawn = await G(() => {
    const g = window.__game, h = document.getElementById('game').getContext('2d'), it = g.intro, { theme, zones } = g.shot(), was = it.t;
    const green = () => { const s = g.sideline.scr, d = s.d; let n = 0, m = 0; for (let y = Math.floor(s.h / 2); y < s.h; y += 9) for (let x = 0; x < s.w; x += 9) { const c = d[y * s.w + x], r = c & 255, q = (c >> 8) & 255; m++; if (q > r + 10 && q > ((c >> 16) & 255) + 10) n++; } return n / m; };
    let show = 1, any = 1; for (let t = 0.1; t < 14.3; t += 0.45) { it.t = t; g.filmMs = 0; g.render(h); show = Math.min(show, green()); }
    for (let f = -20; f <= 20; f += 4) for (const x of [2, 50, 98]) { g.sideline.scene(g.fieldCtx, { clock: 1, theme, left: zones.near, right: zones.far, hype: 0, cam: { x, f, zoom: 1.3 }, shot: 9, people: [] }); any = Math.min(any, green()); }
    it.t = was; return { show, any };
  });
  check(lawn.show > 0.3 && lawn.any > 0.45, `pregame: the picture is a field from start to end (at least ${Math.round(lawn.show * 100)}% grass below, ${Math.round(lawn.any * 100)}% from any spot)`);
  await tap({ x: 90, y: 160 });
  await page.waitForTimeout(100);
  check(await G(() => { const g = window.__game; const ok = g.screen === 'huddle' && !g.intro && g.match.clockText === '3:00'; g.introEnabled = false; return ok; }), 'pregame: a tap skips to the opening huddle');
  check(await G(() => { const g = window.__game; g.pickPlay(window.__plays[0]); const ok = g.sim.actors.every((a) => a.pl && a.pl.ovr > 0); g.startHuddle(); return ok; }), 'every player on the field has ratings');

  }

  const pro = async () => { // PLAY NOW > PRO with 3:00 quarters
    await G(() => { const g = window.__game; g.settings.quarter = '3'; localStorage.setItem('footballgame.settings', JSON.stringify(g.settings)); });
    await tap(mid(tt.play));
    await tap(mid(await G(() => { const g = window.__game; return g.menu.levelLayout(g.view).pro; })));
  };

  if (part === 'game') {
  await pro();
  // 1. Every defensive call accounts for all 11 defenders, for every play.
  const bad = await G(() => {
    const g = window.__game; const out = [];
    for (const call of ['c0', 'c1-blitz', 'c1', 'c2', 'c2-drop', 'c3', 'c3-fire', 'c4', 'c4-drop', 'c2-man', 'c6', 'tampa2', 'c1-press', 'c1-lurk', 'c3-buzz', 'nickel-fire', 'c4-blitz', 'c1-spy', 'sim-pressure']) {
      for (const play of window.__plays) {
        g.sim.forceCall = call; g.sim.reset(play);
        const d = g.sim.defense;
        const n = d.filter((x) => ['rush', 'man', 'zone'].includes(x.job)).length;
        if (d.length !== 11 || n !== 11 || g.sim.offense.length !== 11) out.push(`${call}/${play.id}`);
      }
    }
    g.sim.forceCall = null; g.match.offense = 'you'; g.startHuddle();
    return out;
  });
  check(bad.length === 0, `all calls field 11 v 11 for all ${await G(() => window.__plays.length)} plays ${bad.join(' ')}`);

  // 1b. The defense adapts: after 8 straight Smash calls (built to beat Cover 2), it calls Cover 2 / Tampa 2 less.
  const adapt = await G(() => {
    const g = window.__game; const smash = window.__plays.find((p) => p.id === 'smash');
    const rate = (hist) => { let n = 0; g.history = hist; for (let i = 0; i < 400; i++) { g.match.offense = 'you'; g.match.drive.down = 1; g.startHuddle(); g.pickPlay(smash); if (['COVER 2', 'TAMPA 2'].includes(g.sim.call.coverage)) n++; } return n / 400; };
    const base = rate([]), seen = rate(Array(8).fill('smash'));
    g.history = []; g.lastPlayId = null; g.startHuddle();
    return { base, seen };
  });
  check(adapt.seen < adapt.base * 0.6, `defense adapts: Cover 2 looks vs Smash ${Math.round(adapt.base * 100)}% fresh -> ${Math.round(adapt.seen * 100)}% after 8 straight calls`);

  // 1c. Boundaries: a runner who steps out at the 1 is out of bounds there (no touchdown); one who breaks the plane
  // before stepping out scores; a ball thrown past the end line is incomplete.
  const lines = await G(() => {
    const g = window.__game, out = {};
    const setup = () => {
      g.paused = true; g.match.offense = 'you'; g.match.drive.ballOn = 95; g.match.drive.down = 1;
      g.startHuddle(); g.pickPlay(window.__plays.find((q) => q.id === 'mesh')); g.paused = true;
      const sim = g.sim; sim.snap(); for (let i = 0; i < 20; i++) sim.update(0.02);
      return sim;
    };
    const run = (x, toGoal, vel) => {
      const sim = setup(), c = sim.receivers[0];
      sim.ball = { aim: c, from: c, to: c, t: 1, dur: 1, peak: 0, carrier: c }; sim.carrier = c; sim.phase = 'run'; sim.result = 'catch'; sim.runT = 1; sim.runStart = 1;
      c.x = x; c.y = sim.goalY + toGoal; c.vel = vel;
      for (let i = 0; i < 40 && sim.phase === 'run'; i++) sim.update(0.02);
      return { td: sim.touchdown, oob: sim.outOfBounds, x: c.x };
    };
    out.side = run(7.4, 3, { x: -60, y: -12 });
    out.pylon = run(9, 1, { x: -10, y: -60 });
    out.back = 0;
    for (let k = 0; k < 10; k++) {
      const sim = setup(), c = sim.receivers[0];
      sim.throwTo({ x: 90, y: sim.endLineY - 6 });
      for (let i = 0; i < 200 && sim.phase === 'air'; i++) { c.x = 90; c.y = sim.endLineY + 2; sim.update(0.02); }
      if (sim.result === 'inc') out.back++;
    }
    g.paused = false; g.match.drive.ballOn = 25; g.startHuddle();
    return out;
  });
  check(!lines.side.td && lines.side.oob && lines.side.x >= 7 && lines.pylon.td && lines.back === 10,
    `boundaries: out at the 1 is no TD (stopped on the line), breaking the plane first is, past the end line is incomplete (${JSON.stringify(lines)})`);

  // 2. Drive starts at our own 25, 1st & 10.
  check(await G(() => window.__game.match.drive.spotText === 'OWN 25' && window.__game.match.drive.downText === '1ST & 10' && window.__game.match.quarter === 1), 'game starts in Q1, 1ST & 10 at OWN 25');
  // keep the tests below on offense regardless of what happens (e.g. an interception)

  // 3. Playbook menu: opens on launch; switch tab and pick a play by touch.
  check(await G(() => window.__game.screen === 'huddle' && window.__game.menuOpen), 'the game opens in the huddle: call a play');
  await page.screenshot({ path: `${OUT}/smoke-menu.png` });
  const tabs = await G(() => window.__game.menu.layout(window.__game.view).tabs.map((t) => ({ id: t.cat.id, x: t.r.x + t.r.w / 2, y: t.r.y + t.r.h / 2 })));
  const crossers = tabs.find((t) => t.id === 'crossers');
  await tap(crossers); // CROSSERS tab
  const card0 = await G(() => window.__game.menu.layout(window.__game.view).cards[0].r);
  await tap(mid(card0)); // first card
  check(await G(() => !window.__game.menuOpen && window.__game.play.id === 'mesh'), 'picked MESH from the CROSSERS tab');

  // 3b. A game is played sideways: on a phone held upright the picture is turned, and touches turn with it.
  const turn = await G(() => {
    const g = window.__game, v = g.view, r = document.getElementById('game').getBoundingClientRect();
    const a = window.__toPage({ x: 0, y: 0 }), b = window.__toPage({ x: v.w, y: 0 });
    return { landscape: v.landscape, fills: r.height > r.width && r.height > innerHeight * 0.9, down: Math.abs(b.x - a.x) < 1 && b.y - a.y > 300, corner: a.x > innerWidth / 2 };
  });
  check(turn.landscape && turn.fills && turn.down && turn.corner, 'on an upright phone the game is turned sideways and fills the screen');

  // 3c. The play camera: a spot on the grass goes to the screen and back; the field and the players are drawn.
  const cam = await G(async () => {
    const g = window.__game, st = g.stage, frame = () => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
    await frame();
    let worst = 0;
    for (const x of [30, 90, 150]) for (const d of [-7, 0, 12, 30, 50]) { const p = { x, y: 230 - d * 3.15 }, q = st.ground(st.project(p)); worst = Math.max(worst, Math.hypot(q.x - p.x, q.y - p.y)); }
    const off = g.sim.actors.filter((a) => a.team === 'off').map((a) => st.project(a)), v = g.view;
    const c = document.getElementById('field'), px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set();
    for (let i = 0; i < px.length; i += 4 * 97) seen.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    const far = st.project({ x: 90, y: 230 - 40 * 3.15 }), near = st.project({ x: 90, y: 230 });
    return { worst, inView: off.every((p) => p.x > 2 && p.x < v.w - 2 && p.y > 20 && p.y < v.h), colours: seen.size, up: far.y < near.y - 40, w: c.width, h: c.height };
  });
  check(cam.worst < 0.01 && cam.up, `the camera maps the field to the screen and back (off by ${cam.worst.toExponential(0)} px)`);
  check(cam.inView && cam.colours > 60, `the whole offense is in the picture (${cam.w}x${cam.h}, ${cam.colours} colours)`);
  // from the middle and from both hashes, on a phone with a notch: every receiver stays where you can see him, beside the notch and under the score strip
  const sees = await G(() => {
    const g = window.__game, v0 = g.view, d = g.match.drive, was = { off: g.match.offense, ballOn: d.ballOn, ballX: d.ballX, play: g.play }; let n = 0, out = 0, score = 0, wide = 0; g.paused = true;
    g.setView({ ...v0, left: 22, right: 10 }); const v = g.view;
    for (const X of [-6.67, 0, 6.67]) for (const play of window.__plays.filter((p) => !p.run)) {
      g.history = []; g.throws = []; g.match.offense = 'you'; Object.assign(d, { ballOn: 40, ballX: X, down: 1, toGo: 10 }); g.sim.forceCall = 'c3'; g.startHuddle(); g.pickPlay(play);
      const s = g.sim; s.snap(); wide = Math.max(wide, g.stage.cam.zoom);
      while (s.phase === 'live' && s.t < 2.8) { s.update(1 / 30); for (const r of s.receivers) { const q = g.stage.project(r, 1); n++; if (q.x < v.left || q.x > v.w - v.right) out++; else if (q.y < 15) score++; } }
    }
    g.setView(v0); g.paused = false; g.sim.forceCall = null; g.match.offense = was.off; Object.assign(d, { ballOn: was.ballOn, ballX: was.ballX }); g.startHuddle(); g.pickPlay(was.play);
    return { out: (100 * out) / n, score: (100 * score) / n, n };
  });
  check(sees.out < 1.5 && sees.score < 1, `from the middle and both hashes the receivers stay in the picture (${sees.out.toFixed(1)}% of the time outside it, ${sees.score.toFixed(1)}% under the score)`);

  // 3d. Throwing: a pull goes where the finger points, a ball nobody catches comes down on the grass, a caught
  // one ends up in his hands, and the field still goes to the screen in one piece (that's what keeps it smooth).
  const fly = await G(() => {
    const g = window.__game, st = g.stage, ctx = g.fieldCtx, C = CanvasRenderingContext2D.prototype, put = C.putImageData, pic = C.drawImage, out = { off: 0, pulls: 0, puts: 0, pics: 0, frames: 0, falls: [], gaps: [], swerve: [] };
    const mode = g.mode; g.mode = 'pull';
    for (const [x, y] of [[0, 30], [25, 30], [-25, 30], [40, 12], [-8, 45]]) {
      g.drag = { start: { x: 200, y: 60 }, cur: { x: 200 + x, y: 60 + y } };
      const t = g.target(), q = st.project(g.sim.qb), p = t && st.project(t); if (!p) continue;
      const k = Math.abs(Math.atan2(p.y - q.y, p.x - q.x) - Math.atan2(-y, -x)); out.off = Math.max(out.off, Math.min(k, Math.PI * 2 - k)); out.pulls++;
    }
    g.drag = null; g.mode = mode;
    C.putImageData = function (...a) { if (this === ctx) out.puts++; return put.apply(this, a); };
    C.drawImage = function (...a) { if (this === ctx) out.pics++; return pic.apply(this, a); };
    const h = document.getElementById('game').getContext('2d'), step = () => { g.update(1 / 60); g.render(h); out.frames++; };
    for (let n = 0; n < 40 && (out.falls.length < 3 || out.gaps.length < 4); n++) {
      g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.sim.forceCall = 'c3'; g.startHuddle(); g.pickPlay(window.__plays[n % 8]); g.sim.snap();
      while (g.sim.phase === 'live' && g.sim.t < 1.3) step();
      if (g.sim.phase !== 'live') continue;
      const away = out.falls.length < 3 && n % 2 === 0, w = g.sim.receivers[n % g.sim.receivers.length];
      let to = g.sim.routeAhead(w, 0.9), room = -1e9;
      if (away) for (let x = 15; x <= 165; x += 10) for (let d = 2; d < 40; d += 3) { // the emptiest patch of grass
        const q = { x, y: 230 - d * 3.15 }, secs = (0.35 + Math.hypot(x - g.sim.qb.x, q.y - g.sim.qb.y) / 150) * 1.2;
        const r = Math.min(...g.sim.actors.map((a) => Math.hypot(a.x - x, a.y - q.y) - a.speed * secs)); if (r > room) { room = r; to = q; }
      }
      g.sim.throwTo(to, true);
      let last = null, jump = 0, swerve = 0; const way = [], thrown = g.sim.ball; while (g.sim.phase === 'air') { last = st.last; if (last && g.sim.ball === thrown) way.push(last); step(); }
      for (let i = 5; i < way.length; i++) swerve = Math.max(swerve, 3600 * Math.hypot(way[i].u - 2 * way[i - 1].u + way[i - 2].u, way[i].d - 2 * way[i - 1].d + way[i - 2].d)); // (yards a second, every second, sideways or along: a ball in the air has none)
      out.swerve.push(swerve);
      const who = g.sim.ball.carrier;
      if (who) { // from the last frame in the air until he has it: never more than a frame's flight at a time
        const b = st.bodies.get(who);
        for (let i = 0; i < 12; i++) { const at = st.ballAt(g.shot()) || st.hands(b); if (last) jump = Math.max(jump, Math.hypot(at.x - last.x, at.y - last.y) / st.scale(b.d)); if (b.ball) break; last = at; step(); }
        out.gaps.push(jump);
      }
      if (!away || g.sim.result !== 'inc') continue;
      let down = 0; for (let i = 0; i < 84; i++) { step(); if (!down && st.loose.z < 0.25) down = i + 1; } // (frames until it hits the grass)
      out.falls.push([down, st.loose.z, Math.hypot(st.loose.vu, st.loose.vd)]);
    }
    C.putImageData = put; C.drawImage = pic; g.sim.forceCall = null; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh'));
    return out;
  });
  // 3e. Running: the foot that's down stays put on the grass, nobody is at full speed at once, everybody has his own number.
  const legs = await G(() => {
    const g = window.__game, h = document.getElementById('game').getContext('2d'), T = 2.9 / 80; let slid = 0, ran = 0, twice = 0; const first = [];
    for (const id of ['four-verts', 'y-cross', 'dagger', 'slants', 'levels']) {
      g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.drive.ballOn = 35; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === id)); g.sim.snap(); const was = new Map(), y0 = new Map(g.sim.receivers.map((r) => [r, r.y]));
      for (let i = 0; i < 110 && g.sim.phase === 'live'; i++) {
        const y = new Map(g.sim.receivers.map((r) => [r, { x: r.x, y: r.y }])); g.paused = false; g.update(1 / 60); g.render(h); g.paused = true;
        if (i === 1 || i === 60) for (const r of g.sim.receivers) if (!r.delay && r.leg === 0) first.push([i, Math.hypot(r.x - y.get(r).x, r.y - y.get(r).y) * 60 / 3.15]);
        for (const a of g.sim.receivers) { const m = g.stage.bodies.get(a), v = Math.hypot(m.vu, m.vd), key = { u: m.u + (m.b[7] * Math.sin(m.yaw) + m.b[18] * Math.cos(m.yaw)) * T, d: m.d + (m.b[7] * Math.cos(m.yaw) - m.b[18] * Math.sin(m.yaw)) * T, on: m.pose === 'run' && v > 7 && m.b[8] < 0.5 }, o = was.get(a); was.set(a, key); if (o && o.on && key.on) { slid += Math.hypot(key.u - o.u, key.d - o.d); ran += v / 60; } }
      }
      for (const t of ['off', 'def']) { const n = g.sim.actors.filter((x) => x.team === t).map((x) => g.stage.bodies.get(x).look.num); if (new Set(n).size < 11) twice++; }
    }
    g.paused = false; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh'));
    const mean = (k) => { const l = first.filter((q) => q[0] === k).map((q) => q[1]); return l.reduce((a, b) => a + b, 0) / l.length; };
    return { slide: slid / ran, twice, start: mean(1), full: mean(60) };
  });
  check(legs.slide < 0.2, `running: the foot that's down stays put (slides ${legs.slide.toFixed(2)} yds a yard run)`);
  check(legs.start < legs.full * 0.6, `running: receivers build up speed (${legs.start.toFixed(1)} yds/s off the line, ${legs.full.toFixed(1)} a second later)`);
  check(legs.twice === 0, 'jerseys: no two men of a team on the field wear the same number');
  check(fly.pulls >= 4 && fly.off < 0.01, `a pull throws where your finger points on the screen (off by ${fly.off.toExponential(0)} rad)`);
  check(fly.falls.length === 3 && fly.falls.every(([down, z, v]) => down > 0 && down < 30 && z < 0.2 && v < 0.5), `a ball nobody can reach lands on the grass and comes to rest (${fly.falls.map((f) => f.map((v) => v.toFixed(1)).join('/')).join(' ')})`);
  check(fly.gaps.length >= 4 && fly.gaps.every((v) => v < 1.2), `a catch is made with the hands (the ball moves ${fly.gaps.map((v) => v.toFixed(1)).join(' ')} yds a frame at most)`);
  { const sw = fly.swerve.slice().sort((a, b) => a - b); check(sw.length >= 6 && sw[sw.length - 1] < 160, `a thrown ball flies straight: nobody pulls it in (at most ${Math.round(sw[sw.length - 1])} yds/s2 of swerve in ${sw.length} throws)`); }
  check(fly.puts === fly.frames && fly.pics === 0, `the field is sent to the screen in one piece, thrown ball or not (${fly.puts} pictures in ${fly.frames} frames)`);

  // 4. One touch snaps and starts the aim; release throws.
  async function throwPlay(mode, fromL, toL, shot) {
    await G(new Function('m', offense + " g.mode = m; g.sim.forceCall = 'c3'; g.startHuddle(); g.pickPlay(g.play);"), mode);
    const a = await toScreen(fromL), b = await toScreen(toL);
    await touch('touchStart', [a]);
    check((await phase()) === 'live', `${mode}: the first touch snaps the ball`);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }]);
    if (shot) await page.screenshot({ path: `${OUT}/${shot}` });
    check(!!(await G(() => window.__game.target())), `${mode}: same touch draws the aim arc`);
    await touch('touchEnd', []);
    await waitPhase('air', 2000);
    check(true, `${mode}: ball flies on release`);
    await page.waitForFunction(() => window.__game.screen === 'banner', null, { timeout: 10000 });
    const r = await G(() => ({ result: window.__game.sim.result, cov: window.__game.sim.call.coverage, s: window.__game.banner }));
    check(r.cov === 'COVER 3' && r.s, `${mode}: ${r.result} vs ${r.cov} -> "${r.s.headline} ${r.s.detail}"`);
  }
  await throwPlay('pull', { x: 200, y: 100 }, { x: 206, y: 130 }, 'smoke-pull.png');
  // 4b. The play log: every play is written down; FLAG LAST (in the huddle) keeps a recording; the text can be read back.
  await page.screenshot({ path: `${OUT}/smoke-result.png` });
  check(await G(() => !window.__game.flagButton), 'the result has no buttons on it');
  await tap({ x: 90, y: 150 });
  check((await G(() => window.__game.screen)) === 'huddle', 'tap after the result goes back to the huddle');
  await G(() => { const g = window.__game; g.match.kickoffBy = null; g.match.tryFor = null; g.match.tryChoice = false; g.match.drive.isTry = false; g.match.offense = 'you'; g.match.drive.down = 1; g.startHuddle(); });
  await tap(mid(await G(() => window.__game.flagButton)));
  const plog = await G(() => { const g = window.__game, still = g.screen, last = g.log.last; return { still, flag: last.flag, res: last.result, sim: g.sim.result, thrown: last.throwAt, text: g.log.text(g) }; });
  check(plog.still === 'huddle' && plog.flag === 1 && plog.res === plog.sim && plog.thrown > 0, `play log: that throw is in it (${plog.res}, let go after ${plog.thrown} s), and FLAG LAST marks it`);
  fs.writeFileSync(LOGFILE, plog.text);
  const readLog = (...a) => require('child_process').execFileSync('node', [`${__dirname}/playlog.cjs`, LOGFILE, ...a], { encoding: 'utf8' });
  const flagged = JSON.parse(plog.text).tapes.at(-1);
  check(/FLAGGED 1\n/.test(readLog()) && / air /.test(readLog(String(flagged.n))), `play log: scripts/playlog.cjs reads it, with the recording of the flagged play (${plog.text.length} characters)`);
  // (if that throw happened to be picked off, the CPU has the ball: put us back on offense)
  await G(new Function(offense + ' g.startHuddle();'));
  const same = await G(() => { const q = window.__game.menu.layout(window.__game.view).quick.find((b) => b.type === 'same'); return q && { x: q.r.x + q.r.w / 2, y: q.r.y + q.r.h / 2 }; });
  await tap(same);
  check(await G(() => window.__game.screen === 'play' && window.__game.play.id === 'mesh'), 'SAME PLAY lines up the last call');
  await throwPlay('aim', { x: 200, y: 130 }, { x: 150, y: 105 }, 'smoke-aim.png');

  // 4b2. No two snaps are the same: the same play against the same call doesn't always leave the same man open.
  // (one call from the middle, one from each hash: the defense has to hold up on the wide side too)
  const vary = await G(() => {
    const g = window.__game, { readReceiver } = window.__cpu; g.paused = true; let top = 0, all = 0, jammed = 0, snaps = 0; const keyed = new Set();
    for (const id of ['smash', 'y-cross', 'flood', 'double-post', 'slants', 'four-verts']) for (const call of ['c3', 'c1-press', 'c4']) {
      const by = {}; let n = 0;
      for (let i = 0; i < 16; i++) {
        g.history = []; g.throws = []; g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.drive.ballOn = 35; g.match.drive.ballX = call === 'c3' ? 6.67 : call === 'c4' ? -6.67 : 0; g.match.drive.down = 1; g.sim.forceCall = call; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === id));
        const s = g.sim; s.snap(); snaps++; if (s.keyed) keyed.add(s.keyed.id); if (s.receivers.some((r) => r.jam > 0)) jammed++; while (s.phase === 'live' && s.t < 1.8) s.update(1 / 40); if (s.phase !== 'live') continue;
        const best = s.receivers.map((q) => [readReceiver(s, q).margin, q.id]).sort((a, b) => b[0] - a[0])[0][1]; by[best] = (by[best] || 0) + 1; n++;
      }
      top += Math.max(...Object.values(by)); all += n;
    }
    g.sim.forceCall = null; g.paused = false; g.match.offense = 'you'; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh'));
    return { same: top / all, keyed: keyed.size, jam: jammed / snaps };
  });
  check(vary.same < 0.76 && vary.keyed >= 4 && vary.jam > 0.03, `reads: the same play against the same call opens the same man ${Math.round(vary.same * 100)}% of the time (they took away ${vary.keyed} different men; ${Math.round(vary.jam * 100)}% of snaps somebody got jammed)`);

  // 4c. Ways to catch it: laid out for a ball he can't reach on his feet, a toe tap at the sideline, one hand, over a
  // defender; a drop that pops up, a tip anybody can grab, a ball batted at the line. Each says so on the screen.
  const ways = await G(() => {
    const g = window.__game, h = document.getElementById('game').getContext('2d'), Y = 3.15, out = {}; g.paused = false; const real = g.update.bind(g);
    // gap: how far past where he can run to it comes down; edge: at the sideline; guard: a defender where it lands
    const pass = (name, o) => {
      g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.drive.isTry = false; g.match.drive.down = 1; g.match.drive.toGo = 10; g.match.drive.ballOn = 30; g.sim.forceCall = 'c3'; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh'));
      const s = g.sim; s.snap(); real(1 / 60); const r = s.receivers.find((x) => x.id === 'X'), d = s.defense.find((x) => x.job === 'zone' && x.kind === 'db');
      for (const q of s.defense) if (q !== d) { q.x = 90; q.y = s.qb.y - 60; q.speed = 0; q.job = 'rush'; q.engagedBy = s.blockers[0]; }
      for (const q of s.receivers) if (q !== r) { q.x = 90; q.y = s.qb.y + 10; q.speed = 0; q.path = []; }
      s.t = 1; const at = o.edge ? { x: 5 + 0.2 * Y, y: 170 } : { x: 60, y: 170 }; r.path = [o.edge ? { x: 5, y: 170 } : { x: 60, y: 60 }]; r.leg = 0; r.end = 'stop'; r.x = o.edge ? 30 : 60; r.y = o.edge ? 170 : 215; d.speed = 0; d.x = o.guard ? at.x : 160; d.y = o.guard ? at.y - Y * 0.3 : 40; d.job = 'zone'; d.react = 9;
      s.throwTo(at, true); const b = s.ball; b.to = { ...at }; r.x = o.edge ? at.x + 1.2 * Y + r.speed * b.dur : 60; r.y = o.edge ? at.y : at.y + (o.gap ?? 0) * Y + r.speed * b.dur; b.dice = [...o.dice]; s.intended = s.target = r;
      if (o.bat) b.bat = { p: s.rushers[0], at: b.dur * 0.2 };
      let air = 0, n = 0, second = false; for (; n < 400 && s.phase === 'air'; n++) { real(1 / 60); g.render(h); if (s.ball !== b && !second) { second = true; s.ball.dice = [...(o.then ?? o.dice)]; if (o.to) { s.ball.to = { x: d.x, y: d.y }; } } air++; }
      if (s.phase === 'run') { r.stunUntil = 0; d.x = s.carrier.x; d.y = s.carrier.y; for (let i = 0; i < 200 && s.phase === 'run'; i++) { s.defense.forEach((q) => { q.stunUntil = 0; q.x = s.carrier.x; q.y = s.carrier.y; q.engagedBy = null; }); real(1 / 60); } }
      real(1 / 60); out[name] = { res: s.result, how: s.how, second, said: `${g.banner?.headline} ${g.banner?.detail}`, oob: s.outOfBounds, down: g.stage.bodies.get(r)?.pose };
    };
    pass('dive', { gap: 2, dice: [0.05, 0.9, 0.9, 0.9] }); pass('short', { gap: 2, dice: [0.97, 0.9, 0.9, 0.9] }); pass('gone', { gap: 5, dice: [0.05, 0.9, 0.9, 0.9] });
    pass('toe', { edge: true, dice: [0.05, 0.9, 0.9, 0.1] }); pass('hand', { gap: 0.9, dice: [0.05, 0.9, 0.9, 0.9] }); pass('bobble', { dice: [0.99, 0.9, 0.1, 0.9], then: [0.01, 0.9, 0.9, 0.9] });
    pass('tipped', { guard: true, dice: [0.99, 0.9, 0.1, 0.9], then: [0.01, 0.9, 0.9, 0.9], to: true }); pass('batted', { bat: true, dice: [0.5, 0.9, 0.9, 0.9] }); pass('up', { bat: true, dice: [0.5, 0.9, 0.1, 0.9], then: [0.999, 0.9, 0.9, 0.9] });
    g.sim.forceCall = null; g.match.offense = 'you'; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh'));
    return out;
  });
  const W = ways, said = (k) => `${W[k].res} "${W[k].said}"`;
  check(W.dive.res === 'catch' && W.dive.how === 'dive' && /DIVING CATCH/.test(W.dive.said) && /layout|dive/.test(W.dive.down), `catches: he lays out for one two yards too far and he's down there (${said('dive')})`);
  check(W.short.res === 'inc' && /FINGERTIPS/.test(W.short.said) && W.gone.res === 'inc' && W.gone.how === null, `catches: not every dive comes off (${said('short')}), and five yards is too far (${said('gone')})`);
  check(W.toe.res === 'catch' && W.toe.oob && /TOE TAP/.test(W.toe.said), `catches: toe tap on the sideline (${said('toe')})`);
  check(W.hand.res === 'catch' && /ONE-HANDED|TOUCHDOWN/.test(W.hand.said), `catches: one hand for a ball just in reach (${said('hand')})`);
  check(W.bobble.res === 'catch' && W.bobble.second && /JUGGLED/.test(W.bobble.said), `catches: it pops up off his hands and he gets it back (${said('bobble')})`);
  check(W.tipped.res === 'int' && W.tipped.second && /TIPPED/.test(W.tipped.said), `deflections: a tipped ball can be picked off (${said('tipped')})`);
  check(W.batted.res === 'inc' && !W.batted.second && /BATTED/.test(W.batted.said) && W.up.second && W.up.res === 'inc', `deflections: batted at the line, into the ground or up for grabs (${said('batted')})`);

  // 4d. With the ball in his hands: every move is drawn and can beat a man, tackles come in kinds, blockers put people
  // on their backs, and your finger steers him (drag) and makes the moves (tap, flick).
  await G(() => {
    const g = window.__game, Y = 3.15; window.__realUpdate = g.update.bind(g);
    window.__ballCarrier = (who = 'X') => { // he has just caught it in the open; nobody else is near
      g.paused = false; g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.drive.isTry = false; g.match.drive.down = 1; g.match.drive.toGo = 10; g.match.drive.ballOn = 20; g.sim.forceCall = 'c3'; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh'));
      const s = g.sim; s.snap(); window.__realUpdate(1 / 60); const c = s.receivers.find((x) => x.id === who);
      s.defense.forEach((q, i) => { q.x = 20 + i * 14; q.y = 310; q.speed = 0; }); s.receivers.forEach((q) => { if (q !== c) { q.x = 90; q.y = 300; q.speed = 0; } });
      c.x = 90; c.y = 215; c.vel = { x: 0, y: -c.speed }; s.t = 1; s.throwTo({ x: 90, y: 215 }, true); s.ball.dice = [0.01, 0.9, 0.9, 0.9]; s.ball.bat = undefined; s.ball.to = { x: 90, y: 215 }; s.ball.t = s.ball.dur;
      for (let i = 0; i < 8; i++) window.__realUpdate(1 / 60);
      return [s, c, s.defense.find((q) => q.kind === 'db'), Y];
    };
  });
  const run = await G(() => {
    const g = window.__game, h = document.getElementById('game').getContext('2d'), real = window.__realUpdate, dice = Math.random, out = {};
    const go = (name, luck, kind, o = {}) => {
      const [s, c, d, Y] = window.__ballCarrier(o.who); d.x = c.x + (o.side ?? 0) * Y; d.y = c.y - (o.ahead ?? 3) * Y; d.speed = o.speed ?? 14; d.mv = { x: 0, y: 14 }; d.tested = true; d.react = 0; s.trickAgain = 0;
      const seen = new Set(), his = new Set(); let z = 0, turn = 0, was = null, beat = null, said = ''; Math.random = () => luck;
      const did = kind ? s.move(kind, o.way ?? 0) : null; for (const q of s.defense) if (q !== d) q.tested = true; if (!kind) s.trickAgain = 99;
      for (let i = 0; i < 90 && s.phase === 'run' && !(beat && !(s.trick && s.t < s.trick.until)); i++) { real(1 / 60); g.render(h); const m = g.stage.bodies.get(c); seen.add(m.pose); z = Math.max(z, m.z); if (was !== null) turn += Math.abs(Math.atan2(Math.sin(m.yaw - was), Math.cos(m.yaw - was))); was = m.yaw; beat ??= s.beat; if (beat && !said) said = g.toast?.text; his.add(g.stage.bodies.get(d).pose); }
      for (let i = 0; i < 24; i++) { real(1 / 60); g.render(h); his.add(g.stage.bodies.get(d).pose); if (s.phase === 'done') seen.add(g.stage.bodies.get(c).pose); }
      Math.random = dice; out[name] = { did, beat: beat && beat.who === d && beat.kind, hit: s.hit, by: s.tackler === d, seen: [...seen].join(' '), his: [...his].join(' '), z, turn, end: s.phase, yds: (215 - c.y) / Y, said };
    };
    go('juke', 0.01, 'juke', { way: 1 }); go('spin', 0.01, 'spin'); go('truck', 0.01, 'truck'); go('stiff', 0.01, 'stiff', { side: 1.5, ahead: 1 }); go('hurdle', 0.01, 'hurdle');
    go('wrap', 0.6, null); go('big', 0.3, null, { speed: 45 }); go('caught', 0.99, 'truck'); go('trip', 0.6, null, { ahead: -1.8, side: 0.2, speed: 45 });
    // a teammate puts a man on his back
    const [s, c, d, Y] = window.__ballCarrier(), b = s.receivers.find((q) => q !== c); b.x = c.x + 2 * Y; b.y = c.y - 6 * Y; b.speed = 20; b.leadReadyAt = 0; d.x = b.x; d.y = b.y - 1.6 * Y; Math.random = () => 0.01; for (let i = 0; i < 30 && !s.pancakes; i++) real(1 / 60); Math.random = dice; for (let i = 0; i < 12; i++) { real(1 / 60); g.render(h); }
    out.pancake = { n: s.pancakes, his: g.stage.bodies.get(d).pose };
    return out;
  });
  const beats = ['juke', 'spin', 'truck', 'stiff', 'hurdle'];
  check(beats.every((k) => run[k].did === k && run[k].beat === k), `moves: each one can beat a man (${beats.map((k) => run[k].said).join(' ')})`);
  check(/juke/.test(run.juke.seen) && run.spin.turn > 5 && /runtruck/.test(run.truck.seen) && /runstiff/.test(run.stiff.seen) && /hurdle/.test(run.hurdle.seen) && run.hurdle.z > 0.7, `moves: and each one looks like it (he turns ${run.spin.turn.toFixed(1)} radians, he's ${run.hurdle.z.toFixed(1)} yards up)`);
  check(/stumble/.test(run.juke.his) && /back/.test(run.truck.his) && run.pancake.n === 1 && run.pancake.his === 'back', 'moves: a man who bites stumbles, a man run over or pancaked is on his back');
  check(run.wrap.hit === 'wrap' && run.big.hit === 'big' && run.trip.hit === 'trip' && ['wrap', 'big', 'trip'].every((k) => run[k].by && run[k].end === 'done') && /back/.test(run.big.seen) && !run.caught.beat && run.caught.end === 'done', `tackles: wrapped up, knocked on his back, tripped from behind; a truck doesn't always work (${['wrap', 'big', 'trip', 'caught'].map((k) => `${k}: ${run[k].hit}/${run[k].by}/${run[k].end}${run[k].beat ? ' beat ' + run[k].beat : ''}`).join(', ')})`);
  const thumb = async (dx, dy, hold) => { // a real touch while he runs: flick or drag from the middle of the screen
    const at = await G(() => { const g = window.__game, [s, c] = window.__ballCarrier(); g.update = () => {}; s.trickAgain = 0; s.trick = null; window.__was = c.x; return { x: g.view.w / 2, y: g.view.h * 0.6 }; });
    await touch('touchStart', [await toScreen(at)]); if (dx || dy) await touch('touchMove', [await toScreen({ x: at.x + dx, y: at.y + dy })]);
    if (hold) await G(() => { for (let i = 0; i < 30; i++) window.__realUpdate(1 / 60); });
    await touch('touchEnd', []);
    return G(() => { const g = window.__game, s = g.sim; for (let i = 0; i < 2; i++) window.__realUpdate(1 / 60); return { kind: s.trick && s.trick.kind, side: s.trick && s.trick.side, moved: (s.carrier.x - window.__was) / 3.15 }; });
  };
  const T = { tap: await thumb(0, 0), left: await thumb(-24, 2), right: await thumb(24, -2), up: await thumb(2, -24), down: await thumb(1, 24), dragL: await thumb(-24, -4, true), dragR: await thumb(24, -4, true) };
  check(!!T.tap.kind && T.left.kind === 'juke' && T.left.side === -1 && T.right.side === 1 && /truck|hurdle|stiff/.test(T.up.kind) && T.down.kind === 'spin', `touch: tap = ${T.tap.kind}, flick across = juke that way, up = ${T.up.kind}, down = spin`);
  check(T.dragL.moved < -1 && T.dragR.moved > 1 && !T.dragL.kind, `touch: drag steers him (${T.dragL.moved.toFixed(1)} and ${T.dragR.moved.toFixed(1)} yards across in half a second)`);
  await G(() => { const g = window.__game; g.update = window.__realUpdate; delete g.update; g.sim.forceCall = null; g.match.offense = 'you'; g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'mesh')); });

  // 5. Run after the catch: the receiver keeps going until tackled, out, or in.
  const yac = await G(() => {
    const g = window.__game; g.paused = true; const sim = g.sim; g.match.offense = 'you'; g.match.drive.down = 1;
    sim.forceCall = 'c3'; g.startHuddle(); g.pickPlay(g.play); sim.snap();
    for (let i = 0; i < 60; i++) sim.update(1 / 60);
    const r = sim.receivers.find((x) => x.id === 'X');
    sim.throwTo({ x: r.x, y: r.y }, true); sim.ball.dice = [0.01, 0.9, 0.9, 0.9]; // (he holds on to it)
    sim.ball.t = sim.ball.dur; // land it on him now
    const caughtAt = r.y;
    sim.ball.to = { x: r.x, y: r.y };
    const seenRun = [];
    for (let i = 0; i < 1200 && sim.phase !== 'done'; i++) { sim.update(1 / 60); seenRun.push(sim.phase); }
    g.paused = false;
    return { ran: seenRun.includes('run'), result: sim.result, yac: (caughtAt - sim.spotY) / 3.15, phase: sim.phase };
  });
  check(yac.ran && yac.phase === 'done', `run after catch: ${yac.result}, ${yac.yac.toFixed(1)} yds after the catch`);
  await G(() => window.__game.startHuddle());

  // 5b. Hashes: a play that ends wide spots the next snap on the hash; strength goes to the field; FLIP mirrors it.
  const hashes = await G(() => {
    const g = window.__game; g.paused = true; const sim = g.sim;
    for (let k = 0; k < 12; k++) { // (about one in eight goes all the way, and a score is spotted in the middle: then again)
      g.paused = true; g.match.tryFor = null; g.match.tryChoice = false; g.match.kickoffBy = null; g.match.drive.isTry = false;
      g.match.offense = 'you'; g.match.drive.down = 1; g.match.drive.toGo = 10; g.match.drive.ballOn = 30; g.match.drive.ballX = 0;
      g.startHuddle(); g.pickPlay(window.__plays.find((x) => x.id === 'flood')); sim.snap();
      for (let i = 0; i < 30; i++) sim.update(1 / 60);
      const r = sim.receivers.find((x) => x.id === 'Y');
      r.x = 90 + 22 * 3.15; // catch it out wide on the right
      sim.throwTo({ x: r.x, y: r.y }, true); sim.ball.to = { x: r.x, y: r.y }; sim.ball.t = sim.ball.dur; sim.ball.dice = [0.01, 0.9, 0.9, 0.9];
      g.paused = false;
      for (let i = 0; i < 3000 && g.screen !== 'banner'; i++) g.update(1 / 60); // the game sees the play end
      if (!sim.touchdown) break;
    }
    const spot = g.match.offense === 'you' ? g.match.drive.ballX : null;
    g.match.offense = 'you'; g.match.drive.ballX = 6.67; g.startHuddle(); g.pickPlay(window.__plays.find((x) => x.id === 'flood'));
    const toField = g.sim.mirror, call = g.sim.call.id, qbX = Math.round((g.sim.qb.x - 90) / 3.15 * 10) / 10;
    return { spot, toField, call, qbX };
  });
  check(hashes.spot === 6.67, `a catch out wide spots the next snap on the hash (${hashes.spot})`);
  check(hashes.toField && hashes.qbX === 6.7, `on the right hash the QB lines up there and Flood goes to the field (mirrored=${hashes.toField})`);
  await tap(mid(await G(() => window.__game.playsButton)));
  const fb = await G(() => { const g = window.__game, q = g.menu.layout(g.view).quick.find((b) => b.type === 'flip'); return g.screen === 'huddle' && q && q.r; });
  check(!!fb, 'CHANGE PLAY goes back to the play selection, and FLIP is there');
  const cols = () => G(() => { // how much is drawn in each of 40 strips across the second card's diagram
    const g = window.__game, h = document.getElementById('game').getContext('2d'); g.render(h);
    const c = g.menu.layout(g.view).cards[1].r, k = h.getTransform(), w = Math.round(k.a * (c.w - 8)), d = h.getImageData(k.a * (c.x + 4) + k.e, k.d * (c.y + 4) + k.f, w, k.d * 30).data, out = Array(40).fill(0);
    for (let i = 0; i < d.length; i += 4) if (d[i] > 150) out[Math.floor(((i / 4) % w) / w * 40)]++;
    return out;
  });
  const cardA = await cols(); await tap(mid(fb)); const cardB = await cols(), apart = (a, b) => a.reduce((t, x, i) => t + Math.abs(x - b[i]), 0) / a.reduce((t, x) => t + x, 1);
  const turned = apart([...cardA].reverse(), cardB), as = apart(cardA, cardB);
  check(turned < 0.25 && as > turned * 2, `FLIP turns the cards round: they show which way the play goes (${turned.toFixed(2)} off its mirror image, ${as.toFixed(2)} off what it was)`);
  await G(() => { const g = window.__game; g.pickPlay(window.__plays.find((x) => x.id === 'flood')); });
  check(await G(() => !window.__game.sim.mirror && window.__game.flipped), 'the flipped play lines up the other way round');
  check(await G(() => { const g = window.__game; g.startHuddle(); return !g.flipped; }), 'FLIP is for one snap');
  const strong = await G(() => { // the nickel back and the strong safety play the side where most receivers are, whichever that is
    const g = window.__game, keep = { X: g.match.drive.ballX, play: g.play, call: g.sim.forceCall }, out = [];
    for (const X of [-6.67, 6.67]) { g.match.drive.ballX = X; g.sim.forceCall = 'c3'; let n = 0; for (let i = 0; i < 12; i++) { g.startHuddle(); g.pickPlay(window.__plays.find((p) => p.id === 'flood')); const s = g.sim, z = s.actors.find((a) => a.id === 'SS').zone; if (Math.sign(z.x) === -Math.sign(X)) n++; } out.push(n); }
    g.match.drive.ballX = keep.X; g.sim.forceCall = keep.call; g.startHuddle(); g.pickPlay(keep.play); return out;
  });
  check(strong[0] === 12 && strong[1] === 12, `on either hash the strong safety plays the wide side, where the receivers are (${strong.join(' and ')} of 12)`);
  await G(new Function(offense + ' g.match.drive.ballX = 0; g.startHuddle();'));

  // 6. Hold the ball against an all-out blitz: should get sacked (a tap with no drag just snaps).
  const sacksBefore = await G(() => window.__game.match.stats.you.sacks);
  await G(new Function(offense + " g.mode = 'pull'; g.sim.forceCall = 'c0'; g.startHuddle(); g.pickPlay(g.play);"));
  await tap({ x: 90, y: 150 });
  await waitPhase('done');
  const sackRes = await G(() => window.__game.sim.result + ' ' + window.__game.sim.call.id + ' ball:' + !!window.__game.sim.ball);
  check(sackRes.startsWith('sack'), 'tap without a drag snaps; holding vs COVER 0 ends in a sack (' + sackRes + ')');
  check(await G((n) => window.__game.match.stats.you.sacks === n + 1, sacksBefore), 'the sack counted in your stats');
  await page.waitForFunction(() => window.__game.screen === 'banner');
  await tap({ x: 90, y: 150 });

  // 7. CHANGE PLAY reopens the playbook between snaps; settings during a game: over the field, and each one works at once.
  await G(new Function(offense + ' g.startHuddle(); g.pickPlay(g.play);')); // at the line
  const live0 = await G(() => { const g = window.__game; g.pauseOpen = true; const b = g.pauseButtons.settings, P = { x: b.x + 5, y: b.y + 5 }; g.pointerDown(P); g.pointerUp(P); return { mode: g.mode, zoom: g.stage.cam.zoom, ovr: g.cpuTeam.players.reduce((s, q) => s + q.ovr, 0) / g.cpuTeam.players.length, rows: g.menu.settingsLayout(g.view).rows.map((r) => r.row.key) }; });
  const setting = async (key) => tap(mid(await G((k) => { const g = window.__game; return g.menu.settingsLayout(g.view).rows.find((r) => r.row.key === k).right; }, key)));
  const now = () => G(() => { const g = window.__game; return { mode: g.mode, zoom: g.stage.cam.zoom, ovr: g.cpuTeam.players.reduce((s, q) => s + q.ovr, 0) / g.cpuTeam.players.length, set: { ...g.settings } }; });
  check(live0.rows.join() === 'camera,aim,speed,difficulty', `settings in a game: only what matters in it (${live0.rows.join(', ')})`);
  await setting('camera'); const wide = await now(); await page.screenshot({ path: `${OUT}/smoke-settings.png` });
  await setting('camera'); const near = await now(); await setting('camera'); const usual = await now();
  check(wide.set.camera === 'wide' && near.set.camera === 'close' && usual.set.camera === 'normal' && wide.zoom < live0.zoom * 0.9 && near.zoom > live0.zoom * 1.1 && Math.abs(usual.zoom - live0.zoom) < 0.001, `CAMERA: wide, close and back to normal, at once (zoom ${[live0.zoom, wide.zoom, near.zoom, usual.zoom].map((z) => z.toFixed(2)).join(' ')})`);
  await setting('aim'); check((await now()).mode !== live0.mode, 'THROWING changes how you aim'); await setting('aim');
  await setting('difficulty'); const hard = await now(); await setting('difficulty'); const easy = await now(); await setting('difficulty'); const again = await now();
  check(hard.set.difficulty === 'allpro' && hard.ovr > live0.ovr + 3.5 && easy.ovr < live0.ovr - 4 && Math.abs(again.ovr - live0.ovr) < 0.8, `DIFFICULTY changes their team during a game (${[live0.ovr, hard.ovr, easy.ovr, again.ovr].map((o) => o.toFixed(1)).join(' ')})`);
  await tap(mid(await G(() => window.__game.menu.settingsLayout(window.__game.view).done)));
  check(await G(() => { const g = window.__game; return g.screen === 'play' && g.sim.phase === 'presnap' && !g.menu; }), 'DONE goes back to the play');
  await G(new Function(offense + ' g.startHuddle(); g.pickPlay(g.play);'));
  await tap(mid(await G(() => window.__game.playsButton)));
  check(await G(() => window.__game.screen === 'huddle'), 'CHANGE PLAY goes back to the huddle before the snap');

  // 8. 4th down: you choose GO FOR IT or PUNT.
  await G(new Function(offense + ' g.match.drive.down = 4; g.match.drive.toGo = 7; g.match.drive.ballOn = 30; g.startHuddle();'));
  const pb = await G(() => { const q = window.__game.menu.layout(window.__game.view).quick.find((b) => b.type === 'punt'); return q && q.r; });
  check(!!pb, '4th down: the huddle offers PUNT (or pick a play to go for it)');
  await G(() => { window.__rnd = Math.random; Math.random = () => 0.5; }); // (no freak return for a touchdown)
  await tap({ x: pb.x + pb.w / 2, y: pb.y + pb.h / 2 });
  await G(() => { Math.random = window.__rnd; });
  const punt = await G(() => ({ kind: window.__game.banner && window.__game.banner.kind, head: window.__game.banner && window.__game.banner.headline, note: window.__game.banner && window.__game.banner.note, off: window.__game.match.offense }));
  check(punt.kind === 'punt' && punt.off === 'cpu', `punt: "${punt.head}" ${punt.note}, CPU ball`);

  // 9. Defense: the CPU snaps, its QB's eyes show, and you can take over the MIKE.
  await tap({ x: 90, y: 150 }); // past the punt banner -> CPU offense: call your defense
  check(await G(() => window.__game.screen === 'huddle' && window.__game.match.offense === 'cpu'), 'defense: the huddle asks for a defensive call');
  const dcard = await G(() => { const g = window.__game; const t = g.menu.layout(g.view).tabs.find((x) => x.cat.id === 'blitz'); return { x: t.r.x + t.r.w / 2, y: t.r.y + t.r.h / 2 }; });
  await tap(dcard); // BLITZ tab
  const blitz = await G(() => { const g = window.__game; const c = g.menu.layout(g.view).cards[0]; return { x: c.r.x + c.r.w / 2, y: c.r.y + c.r.h / 2, name: c.it.call.name }; });
  await tap(blitz);
  check(await G((n) => window.__game.screen === 'play' && window.__game.sim.call.name === n && window.__game.sim.user.id === 'MIKE', blitz.name), `defense: called ${blitz.name}; you are the MIKE`);
  await G(() => { const g = window.__game; for (let i = 0; i < 200 && (g.sim.play.run || g.sim.play.hand); i++) g.setupSnap(); }); // (a pass, for this one: on a run the QB reads nobody)
  await page.screenshot({ path: `${OUT}/smoke-defense-presnap.png` });
  await page.waitForFunction(() => window.__game.sim.phase === 'live', null, { timeout: 5000 });
  check(await G(() => !!window.__game.cpuQb), 'defense: the CPU snapped the ball on its own');
  await page.waitForFunction(() => window.__game.cpuQb && window.__game.cpuQb.eyes, null, { timeout: 3000 });
  const start = await G(() => ({ x: window.__game.sim.user.x, y: window.__game.sim.user.y }));
  await touch('touchStart', [await toScreen({ x: 200, y: 120 })]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [await toScreen({ x: 200 + i * 5, y: 120 })]); // drag right
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/smoke-defense-live.png` });
  const moved = await G((s) => window.__game.sim.user.x - s.x, start);
  await touch('touchEnd', []);
  check(moved > 3, `defense: joystick moved your linebacker right (${moved.toFixed(1)}px)`);
  await page.waitForFunction(() => window.__game.screen === 'banner', null, { timeout: 15000 });
  check(true, `defense: CPU play resolved -> "${await G(() => window.__game.banner.headline)}"`);

  // 10. A whole game, auto-played: four quarters to a final score; tap starts a new game.
  const fg = await G(() => {
    const g = window.__game; g.sim.forceCall = null; g.autoplay = true; g.newGame(); g.autoplay = true;
    let n = 0; while (g.screen !== 'final' && n < 200000) { g.update(1 / 30); n++; }
    g.autoplay = false;
    const m = g.match;
    return { final: g.screen === 'final', q: m.quarter, ot: m.ot, score: `${m.score.you}-${m.score.cpu}`, plays: m.stats.you.plays + m.stats.cpu.plays,
      // the box score: the points by who scored them and the catches by who made them come to the same as the game's
      box: ['you', 'cpu'].map((s) => { const t = (f) => m.men[s].rec.reduce((a, r) => a + f(r), 0), p = m.points.filter((q) => q.side === s); return p.reduce((a, q) => a + q.n, 0) === m.score[s] && t((r) => r.rec) === m.stats[s].cmp && m.live[s].yards === m.stats[s].yards && p.every((q) => !['pass', 'run', 'keep'].includes(q.kind) || q.who); }), men: m.men.you.rec.length + m.men.cpu.rec.length, hit: m.men.you.def.reduce((a, d) => a + d.tkl, 0), scores: m.points.length };
  });
  check(fg.box.every(Boolean) && fg.men >= 4 && fg.hit >= 5, `the box score of a game on the field: ${fg.scores} scores with the men who made them, ${fg.men} men with catches, ${fg.hit} tackles`);
  check(fg.final && (fg.q === 4 || fg.ot > 0), `full game: FINAL ${fg.score}${fg.ot ? ' (OT)' : ''} after ${fg.plays} plays`); // a tie goes to overtime
  await page.screenshot({ path: `${OUT}/smoke-final.png` });
  await tap({ x: 90, y: 150 });
  check(await G(() => window.__game.screen === 'huddle' && window.__game.match.quarter === 1 && window.__game.match.score.you === 0), 'tap on the final screen starts a new game');

  // 11. Pause: timeout, settings, restart.
  await G(new Function(offense + ' g.match.clockRunning = true; g.startHuddle();'));
  const pbtn = await G(() => window.__game.pauseButton);
  await tap({ x: pbtn.x + pbtn.w / 2, y: pbtn.y + pbtn.h / 2 });
  check(await G(() => window.__game.pauseOpen), 'pause button opens the pause menu');
  const pz = await G(() => window.__game.pauseButtons);
  const c = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  await tap(c(pz.timeout));
  check(await G(() => window.__game.match.timeouts.you === 2 && !window.__game.match.clockRunning && !window.__game.pauseOpen), 'TIMEOUT stops the clock (2 left)');
  await tap({ x: pbtn.x + pbtn.w / 2, y: pbtn.y + pbtn.h / 2 });
  await tap(c(pz.settings));
  check(await G(() => window.__game.menu && window.__game.menu.showSettings), 'SETTINGS opens from pause');
  const done = await G(() => window.__game.menu.settingsLayout(window.__game.view).done);
  await tap(c(done));
  check(await G(() => window.__game.screen === 'huddle' && !window.__game.menu.showSettings), 'DONE returns to the huddle');
  await tap({ x: pbtn.x + pbtn.w / 2, y: pbtn.y + pbtn.h / 2 });
  await tap(c(pz.restart));
  check(await G(() => window.__game.pauseOpen), 'RESTART asks for a second tap');
  await G(() => { window.__game.match.score.you = 7; });
  await tap(c(pz.restart));
  check(await G(() => !window.__game.pauseOpen && window.__game.match.score.you === 0 && window.__game.match.quarter === 1), 'second tap restarts the game');
  await tap({ x: pbtn.x + pbtn.w / 2, y: pbtn.y + pbtn.h / 2 });
  await tap(c(pz.title));
  check(await G(() => window.__game.screen === 'title'), 'MAIN MENU goes back to the title screen');
  await tap(mid(await G(() => window.__game.menu.settingsLayout(window.__game.view).done)));

  // 12. Clock: it runs between plays when it's running, and stops at the two-minute warning.
  const clk = await G(() => {
    const g = window.__game; g.match.quarter = 2; g.match.clock = 123; g.match.clockRunning = true; g.runoff = 0; g.startHuddle();
    for (let i = 0; i < 90; i++) g.update(1 / 30); // 3 real seconds in the huddle (the clock runs 1.5x)
    return { clock: g.match.clock, running: g.match.clockRunning, toast: g.toast && g.toast.text };
  });
  check(clk.clock === 120 && !clk.running && clk.toast === 'TWO-MINUTE WARNING', `clock ran in the huddle and stopped at the two-minute warning (${clk.clock}s, "${clk.toast}")`);

  await G(() => { const g = window.__game; g.autoplay = false; g.level = 'pro'; g.newGame(); });
  { // the line has only just come up: a tap there is the rest of a double tap (on the play card), a throw counts
    const q = await toScreen({ x: 160, y: 110 }), line = () => G(() => { const g = window.__game; g.match.offense = 'you'; g.match.clockRunning = false; g.startHuddle(); g.pickPlay(window.__plays.find((x) => x.id === 'mesh')); });
    await line(); await finger('touchStart', [q]); await finger('touchEnd', []); await page.waitForTimeout(80); const tapped = await phase();
    await settle(); await line(); await finger('touchStart', [q]); for (let i = 1; i <= 4; i++) await finger('touchMove', [{ x: q.x - 12 * i, y: q.y }]); const pulled = await phase(); await finger('touchEnd', []);
    check(tapped === 'presnap' && pulled !== 'presnap', `the second tap of a double tap on a play doesn't snap the ball, a quick throw does (${tapped}, ${pulled})`);
  }
  }

  if (part === 'rules') {
  await pro();
  // 8b. Overtime: tied after four quarters -> possessions from the 25, no clock, no punting, until someone wins
  const ot = await G(() => {
    const g = window.__game, Q = window.__quicksim;
    g.autoplay = false; g.newGame();
    const m = g.match;
    m.quarter = 4; m.clock = 2; m.score = { you: 14, cpu: 14 }; m.offense = 'you'; m.drive.down = 1;
    m.afterPlay({ result: 'inc', yards: 0, touchdown: false, outOfBounds: false }, 4); // the clock runs out, tied
    const start = { ot: m.ot, period: m.periodText, ballOn: m.drive.ballOn, over: m.over };
    // 4th down in overtime: no PUNT in your huddle
    m.offense = 'you'; m.drive.down = 4; g.startHuddle();
    const punt = g.menu ? g.menu.layout(g.view).quick.some((q) => q.type === 'punt') : null;
    // first possession ends on downs: the other team gets its turn at the 25
    const first = m.offense; m.drive.down = 4; m.drive.toGo = 10;
    m.afterPlay({ result: 'inc', yards: 0, touchdown: false, outOfBounds: false }, 4);
    const second = { off: m.offense, ballOn: m.drive.ballOn, over: m.over };
    // second team scores: game over
    m.afterPlay({ result: 'catch', yards: 25, touchdown: true, outOfBounds: false }, 4);
    const end = { over: m.over, you: m.score.you, cpu: m.score.cpu };
    // 4th and 8 on their 15, the other team has had its turn: more than 3 down your coach goes for it, otherwise he kicks (4th and 1 too)
    const coach = (down, toGo) => { let kicks = 0; for (let i = 0; i < 12; i++) { g.newGame(); g.autoplay = true; const q = g.match; Object.assign(q, { quarter: 5, ot: 1, otPoss: 1, clock: 0, offense: 'you', score: { you: 20 - down, cpu: 20 } }); Object.assign(q.drive, { ballOn: 85, down: 4, toGo }); const was = q.fieldGoal; q.fieldGoal = function () { kicks++; return was.call(this); }; g.startHuddle(); } g.autoplay = false; return kicks; };
    const fourth = { d7: coach(7, 8), d4: coach(4, 8), d3: coach(3, 1), d0: coach(0, 1) };
    // down 8 in the first overtime (they went for two): a touchdown needs two more, the extra point would lose by one
    let byOne = 0; for (let i = 0; i < 40; i++) { const q = new m.constructor('you', 150); Object.assign(q, { quarter: 5, ot: 1, otPoss: 1, clock: 0, offense: 'you', score: { you: 14, cpu: 22 } }); q.drive.ballOn = 75; q.afterPlay({ result: 'catch', yards: 25, touchdown: true, outOfBounds: false }, 4); if (q.over || q.tryFor !== 'you') byOne++; }
    // and the quick-sim always finishes overtime with a winner
    let ties = 0, ots = 0, maxOt = 0;
    for (let i = 0; i < 400; i++) {
      const q = new m.constructor('you', 150); q.quarter = 4; q.clock = 1; q.score = { you: 7, cpu: 7 };
      Q.simToEnd(q, { you: { off: 0, def: 0 }, cpu: { off: 0, def: 0 } });
      if (q.ot) ots++; if (q.score.you === q.score.cpu) ties++; maxOt = Math.max(maxOt, q.ot);
    }
    // simulated defense (career): an even opponent's drive from its 25 scores at a football rate
    const S = window.__simDef; let td = 0;
    for (let i = 0; i < 600; i++) {
      const q = new m.constructor('cpu', 240); q.drive.ballOn = 25;
      if (Q.simDrive(q, { you: { off: 0, def: S.bonus }, cpu: { off: 0, def: 0 } }, { runoff: S.runoff }).end === 'td') td++;
    }
    const simTd = Math.round((100 * td) / 600);
    g.newGame();
    return { start, punt, first, second, end, fourth, byOne, ties, ots, maxOt, simTd };
  });
  check(ot.start.ot === 1 && ot.start.period === 'OT' && ot.start.ballOn === 75 && !ot.start.over, `tied after four quarters: overtime from the 25 (${ot.start.period})`);
  check(ot.punt === false, 'no PUNT on 4th down in overtime');
  check(ot.second.off !== ot.first && ot.second.ballOn === 75 && !ot.second.over, 'a stop on downs: the other team gets its turn at the 25');
  check(ot.end.over && ot.end.you !== ot.end.cpu, `a score on the second possession wins it (${ot.end.you}-${ot.end.cpu})`);
  check(ot.fourth.d7 === 0 && ot.fourth.d4 === 0 && ot.fourth.d3 === 12 && ot.fourth.d0 === 12 && ot.byOne === 0, `overtime: the coach never kicks when 3 points lose it (down 7: ${ot.fourth.d7} of 12, down 4: ${ot.fourth.d4}), kicks to tie or win (${ot.fourth.d3}, ${ot.fourth.d0}), goes for 2 when he needs it`);
  check(ot.ots >= 380 && ot.ties === 0 && ot.maxOt <= 20, `quick-simmed overtimes always end with a winner (${ot.ots}/400 went to OT, ${ot.ties} ties, longest OT${ot.maxOt}: one-play shootouts from OT3)`);
  check(ot.simTd >= 20 && ot.simTd <= 48, `simulated defense: an even opponent scores a TD on ${ot.simTd}% of drives from its 25 (target ~35%, before the game's form)`);

  // 8b. Scoring rules: a safety, the try (kick or go for 2), kickoffs (deep / onside), returns, the CPU's charts
  const rules = await G(() => {
    const g = window.__game, M = g.match.constructor, out = {};
    g.autoplay = false;
    const mk = () => { const m = new M('you', 180); m.asks = (sd) => sd === 'you'; return m; };
    // a safety: sacked in your own end zone -> CPU +2, you free kick (your choice)
    let m = mk(); m.drive.ballOn = 3;
    m.afterPlay({ result: 'sack', yards: -6, touchdown: false, outOfBounds: false }, 3);
    out.safety = m.score.cpu === 2 && m.kickoffBy === 'you';
    let b = m.kickoff(false);
    out.freeKick = m.offense === 'cpu' && m.kickoffBy === null && m.drive.ballOn >= 20 && /FREE KICK/.test(b.headline);
    // your touchdown: 6 points, then your choice; KICK XP or a play for 2
    m = mk(); m.drive.ballOn = 90;
    b = m.afterPlay({ result: 'catch', yards: 10, touchdown: true, outOfBounds: false }, 4);
    out.td6 = m.score.you === 6 && m.tryFor === 'you' && m.tryChoice && m.drive.ballOn === 97 && m.drive.downText === '2-PT TRY';
    m.afterPlay({ result: 'catch', yards: 3, touchdown: true, outOfBounds: false }, 3);
    out.two = m.score.you === 8 && m.tryFor === null && m.kickoffBy === 'you' && m.stats.you.tds === 1;
    b = m.kickoff(true);
    out.onside = /ONSIDE/.test(b.headline) && (m.drive.ballOn === 51 || m.drive.ballOn === 49);
    // the CPU scores: its chart decides, then it kicks off to you
    m = mk(); m.offense = 'cpu'; m.drive.ballOn = 95;
    m.afterPlay({ result: 'catch', yards: 5, touchdown: true, outOfBounds: false }, 4);
    out.cpuTd = m.score.cpu >= 6 && m.score.cpu <= 7 && m.offense === 'you' && !m.pending;
    // the clock runs out on a touchdown: the try still happens, then halftime (no kickoff)
    m = mk(); m.quarter = 2; m.clock = 2; m.drive.ballOn = 80;
    m.afterPlay({ result: 'catch', yards: 20, touchdown: true, outOfBounds: false }, 4);
    const held = m.quarter === 2 && m.tryChoice;
    m.kickExtraPoint();
    out.half = held && m.quarter === 3 && m.kickoffBy === null && !m.pending;
    // a punt returned / fair caught: the other team's ball somewhere sensible
    let ok = 0;
    for (let i = 0; i < 300; i++) { const p = new M('you', 180); p.drive.ballOn = 30; p.drive.down = 4; p.punt(); if (p.score.cpu > 0 || p.offense === 'cpu' ? p.drive.ballOn >= 1 && p.drive.ballOn <= 95 : p.drive.ballOn > 30 || p.pending) ok++; }
    out.punts = ok;
    // charts: 2 down 8 late -> go for 2 (trailing by 2 after the TD); a two-score deficit late -> onside
    const C = window.__cpu;
    out.charts = C.twoPointCall(-2, 4, 0) && !C.twoPointCall(-1, 4, 0) && !C.twoPointCall(-2, 2, 0) && C.twoPointCall(0, 1, 2) && C.onsideCall(-8, 4, 60, 180);
    return out;
  });
  check(rules.safety && rules.freeKick, 'SAFETY: sacked in your own end zone is 2 points, then you free kick');
  check(rules.td6 && rules.two, 'a touchdown is 6, then the try: a play from the 3 is worth 2 (not in the passing stats)');
  check(rules.onside, 'an onside kick: recovered at the 51 or lost at the 49');
  check(rules.cpuTd, 'the CPU decides its own try and kicks off to you');
  check(rules.half, 'a touchdown as the half ends: the try first, then halftime with no kickoff');
  check(rules.punts === 300, `punts: returns, fair catches, muffs and blocks land sensibly (${rules.punts}/300)`);
  check(rules.charts, 'the two-point chart (late, down 2 -> go) and onside kicks when down two scores late');
  // on the field: the XP button in your huddle after a touchdown, then your kickoff choice
  const xpUi = await G(() => {
    const g = window.__game, m = g.match;
    m.offense = 'you'; m.drive.ballOn = 90; m.drive.down = 1; m.tryFor = null; m.tryChoice = false; m.kickoffBy = null;
    m.afterPlay({ result: 'catch', yards: 10, touchdown: true, outOfBounds: false }, 4);
    g.startHuddle();
    const L = g.menu && g.menu.layout(g.view), xp = L && L.quick.find((q) => q.type === 'xp');
    return { scr: g.screen, xp: xp && { x: xp.r.x + xp.r.w / 2, y: xp.r.y + xp.r.h / 2 } };
  });
  check(xpUi.scr === 'huddle' && !!xpUi.xp, 'after your touchdown the huddle offers KICK XP (or pick a play for 2)');
  await tap(xpUi.xp);
  const kc = await G(() => { const g = window.__game; return { kind: g.banner && g.banner.kind, k: g.kickButtons }; });
  check(kc.kind === 'kick', 'then your kickoff: KICK DEEP or ONSIDE');
  await G(() => { window.__rnd = Math.random; Math.random = () => 0.5; }); // (no freak return for a touchdown)
  await tap({ x: kc.k.deep.x + 20, y: kc.k.deep.y + 8 });
  await G(() => { Math.random = window.__rnd; });
  check(await G(() => { const g = window.__game; return g.match.offense === 'cpu' && !g.match.pending && g.banner && g.banner.kind === 'punt'; }), 'KICK DEEP: the CPU gets the ball after the return');
  await G(() => { const g = window.__game; g.newGame(); });

  // 8c. Gameplay: the receiver you throw to has the right of way; QB runs (sneak, draw, scramble); the coach's calls
  const gp = await G(() => {
    const g = window.__game, P = window.__plays, sim = g.sim, out = { thrown: 0, wrong: 0, caught: 0 };
    g.autoplay = false; g.match.offense = 'you'; g.match.drive.ballOn = 30; g.match.drive.down = 1; g.match.drive.toGo = 10;
    g.match.tryFor = null; g.match.tryChoice = false; g.match.kickoffBy = null;
    const step = (secs) => { for (let i = 0; i < secs * 60 && sim.phase !== 'done'; i++) sim.update(1 / 60); };
    for (const id of ['flood', 'stick', 'quick-outs', 'smash', 'levels', 'drive']) {
      for (let k = 0; k < 25; k++) {
        g.startHuddle(); g.pickPlay(P.find((p) => p.id === id)); sim.snap(); step(0.9);
        if (sim.phase !== 'live') continue;
        const short = sim.receivers.filter((r) => r.path.length).sort((a, b) => Math.max(...a.path.map((q) => q.y)) < Math.max(...b.path.map((q) => q.y)) ? 1 : -1);
        const r = short[k % short.length];
        let aim = sim.routeAhead(r, 0.6);
        for (let j = 0; j < 3; j++) aim = sim.routeAhead(r, 0.35 + Math.hypot(aim.x - sim.qb.x, aim.y - sim.qb.y) / 150 * 1.2);
        sim.throwTo(aim, true); out.thrown++;
        if (sim.target !== r) out.wrong++;
        step(4);
        if (sim.result === 'catch') { out.caught++; if (sim.carrier !== r && !sim.ball.tip) out.wrong++; }
      }
    }
    // QB sneak: a yard or two most of the time
    const gains = [];
    for (let k = 0; k < 40; k++) { g.startHuddle(); g.pickPlay(P.find((p) => p.id === 'qb-sneak')); sim.snap(); step(4); gains.push(sim.result === 'run' ? (sim.spotY - 0) : null); }
    const LOS = sim.qb ? null : null;
    out.sneak = gains.filter((x) => x !== null).length;
    // a draw: the QB keeps it after showing pass
    g.startHuddle(); g.pickPlay(P.find((p) => p.id === 'qb-draw')); sim.snap(); step(1.2);
    out.draw = sim.phase === 'run' && sim.carrier === sim.qb;
    step(8); out.drawDone = sim.result === 'run';
    // scramble: aim straight back -> the QB runs; steering moves him
    g.startHuddle(); g.pickPlay(P.find((p) => p.id === 'smash')); sim.snap(); step(0.5);
    out.isScr = g.isScramble({ x: sim.qb.x + 3, y: sim.qb.y + 40 }) && !g.isScramble({ x: sim.qb.x + 60, y: sim.qb.y + 10 }) && !g.isScramble({ x: sim.qb.x, y: sim.qb.y - 60 });
    g.scramble();
    const x0 = sim.qb.x; sim.userControl = true; sim.userMove = { x: 1, y: 0 }; step(0.4); sim.userControl = false;
    out.scr = sim.carrier === sim.qb && sim.result === 'run' && (sim.phase === 'done' || sim.qb.x > x0 + 5);
    // the coach: 3rd and 15 -> no quick game or screens; 3rd and 1 -> no deep shots
    const C = window.__cpu, d = { ballOn: 40, down: 3, toGo: 15 };
    let bad = 0;
    for (let i = 0; i < 300; i++) { const p = C.callPlay(d); if (p.category === 'quick' || p.category === 'screen' || p.category === 'run') bad++; }
    const d1 = { ballOn: 40, down: 3, toGo: 1 };
    for (let i = 0; i < 300; i++) { const p = C.callPlay(d1); if (p.category === 'shots') bad++; }
    out.coach = bad;
    // the defense reads you: a run of check-downs and they sit on them
    g.throws = Array.from({ length: 8 }, () => ({ who: 'RB', depth: 3 }));
    const t = g.tendency(); g.startHuddle(); g.pickPlay(P.find((p) => p.id === 'smash'));
    out.squat = sim.squat; out.focus = sim.focusId; out.tend = t;
    g.throws = [];
    return out;
  });
  check(gp.thrown >= 100 && gp.wrong <= 2, `the receiver you throw to gets the ball (${gp.caught} caught of ${gp.thrown} on-the-money throws, ${gp.wrong} to the wrong man)`);
  check(gp.sneak >= 38, `QB SNEAK: the QB keeps it (${gp.sneak}/40 runs)`);
  check(gp.draw && gp.drawDone, 'QB DRAW: shows pass, then the QB runs');
  check(gp.isScr && gp.scr, 'SCRAMBLE: a throw aimed straight back tucks it and runs; you steer him');
  check(gp.coach === 0, `the coach: no quick game or screens on 3rd and 15, no deep shots on 3rd and 1 (${gp.coach} bad calls)`);
  check(gp.squat === 1 && gp.focus === 'RB', `the defense reads you: 8 check-downs and they sit on them (squat ${gp.squat}, keying on ${gp.focus})`);

  // 8c2. The run game: handoffs, the same finger steers the back, his own stats, play action, who calls runs
  const rg = await G(() => {
    const g = window.__game, P = window.__plays, sim = g.sim, C = window.__cpu, out = { ids: new Set(P.map((p) => p.id)).size === P.length };
    const set = (id) => { g.autoplay = false; g.match.offense = 'you'; g.match.tryFor = null; g.match.tryChoice = false; g.match.kickoffBy = null; g.history = []; g.runs = []; Object.assign(g.match.drive, { ballOn: 30, ballX: 0, down: 1, toGo: 10 }); g.startHuddle(); g.pickPlay(P.find((p) => p.id === id)); };
    const spot = { x: g.view.w / 2, y: g.view.h * 0.6 };
    // every handoff: the back gets it, and a finger that's down from the snap on throws nothing
    const got = [];
    for (const p of P.filter((q) => q.run === 'hand')) {
      set(p.id); g.pointerDown(spot);
      for (let i = 0; i < 90 && sim.phase === 'live'; i++) g.update(1 / 60);
      if (sim.carrier?.kind === 'rb' && sim.handed && g.stick && !g.drag) got.push(p.id);
      g.pointerUp(spot);
    }
    out.got = got.length === P.filter((q) => q.run === 'hand').length && got.length >= 10 ? 'all' : got.join(' ');
    // steering: the same run dragged left and right ends up apart
    const steer = (side) => { let x = 0; for (let k = 0; k < 12; k++) { set('hb-draw'); g.pointerDown(spot); for (let i = 0; i < 90 && sim.phase === 'live'; i++) g.update(1 / 60); g.pointerMove({ x: spot.x + side * 60, y: spot.y }); for (let i = 0; i < 24 && sim.phase === 'run'; i++) g.update(1 / 60); x += sim.actors.find((a) => a.kind === 'rb').x / 12; g.pointerUp(spot); } return x; };
    out.apart = steer(1) - steer(-1);
    // he runs like a man: nobody on the field ever jumps, and left alone he doesn't zigzag
    let worst = 0, back = 0, n = 0;
    const hands = P.filter((q) => q.run === 'hand');
    for (let k = 0; k < 60; k++) {
      set(hands[k % hands.length].id); sim.snap(); let dir = 0; n++;
      for (let i = 0; i < 400 && sim.phase !== 'done'; i++) {
        const was = sim.actors.map((a) => [a.x, a.y]), t = sim.t, c = sim.carrier, x = c && c.x; sim.update(1 / 60); const dt = sim.t - t; if (sim.phase === 'done' || !dt) continue;
        sim.actors.forEach((a, j) => { worst = Math.max(worst, Math.hypot(a.x - was[j][0], a.y - was[j][1]) / 3.15 / dt); });
        if (c && c === sim.carrier) { const v = (c.x - x) / 3.15 / dt, s = Math.abs(v) > 1 ? Math.sign(v) : 0; if (s && dir && s !== dir) back++; if (s) dir = s; }
      }
    }
    out.worst = worst; out.zig = back / n;
    // blocks move people: a man who is double-teamed goes back further than one who isn't, and the guard who pulls hits somebody
    const push = { two: 0, one: 0, n2: 0, n1: 0, hits: 0 };
    for (let k = 0; k < 40; k++) {
      for (const [team, pos] of [[g.cpuTeam, 'DL'], [g.team, 'OL']]) { const line = team.players.filter((q) => q.pos === pos), r = line.map((q) => q.r); line.forEach((q, i) => { q.r = r[(i + 1) % r.length]; }); } // everybody gets his turn at every spot (40 plays: twice round): one great lineman says nothing
      sim.forceCall = 'c3'; set('counter'); sim.snap(); const dl = sim.defense.filter((d) => d.kind === 'dl'), y0 = dl.map((d) => d.y), two = new Set(); let hit = false, y1 = null;
      for (let i = 0; i < 130 && sim.phase !== 'done'; i++) { sim.update(1 / 60); if (i === 70) y1 = dl.map((d) => d.y); // (later on whoever is free runs after the back, and that isn't being moved)
        for (const q of sim.hand.blocks) { if (q.two) two.add(q.d); if (q.hit && (q.on || q.jolt > 0)) hit = true; } }
      dl.forEach((d, i) => { const v = (y0[i] - (y1 ? y1[i] : d.y)) / 3.15; if (two.has(d)) { push.two += v; push.n2++; } else { push.one += v; push.n1++; } }); if (hit) push.hits++;
    }
    sim.forceCall = null; out.push = { two: push.two / Math.max(1, push.n2), one: push.one / Math.max(1, push.n1), n: push.n2, hits: push.hits };
    // his yards are his, not the QB's
    set('power'); const st = g.match.stats.you, was = { ...st }, qb = [st.rush, st.ryds, st.att, st.yards].join();
    sim.snap(); for (let i = 0; i < 900 && g.screen === 'play'; i++) g.update(1 / 60);
    out.stats = st.car === was.car + 1 && [st.rush, st.ryds, st.att, st.yards].join() === qb && st.plays === was.plays + 1; out.said = g.banner?.headline;
    // play action: linebackers step up, and an early throw waits for the fake
    const depth = (id) => { let y = 0, n = 0; for (let k = 0; k < 25; k++) { set(id); sim.snap(); const lb = sim.defense.filter((d) => d.kind === 'lb' && d.job === 'zone'), y0 = lb.map((d) => d.y); for (let i = 0; i < 40; i++) sim.update(1 / 60); lb.forEach((d, i) => { y += (d.y - y0[i]) / 3.15; n++; }); } return y / Math.max(1, n); };
    sim.forceCall = 'c3'; out.bite = depth('pa-cross') - depth('levels'); sim.forceCall = null;
    set('pa-cross'); g.snap(); g.drag = { start: spot, cur: { x: spot.x, y: spot.y + 30 } }; g.pointerUp({ x: spot.x, y: spot.y + 30 });
    const early = sim.phase; for (let i = 0; i < 60 && sim.phase === 'live'; i++) g.update(1 / 60);
    out.waits = early === 'live' && sim.phase !== 'live' && sim.t >= sim.hand.at;
    // the coach: about a third runs on 1st and 10, none on 3rd and 15 or in a hurry
    const share = (d, q, clock, lead) => { let n = 0; const plan = C.planFor(d, { quarter: q, clock, full: 150, ot: 0, last: false, running: true, lead, mine: 1, theirs: 1 }); for (let i = 0; i < 600; i++) if (C.callPlay(d, plan).run) n++; return n / 600; };
    out.first = share({ ballOn: 40, down: 1, toGo: 10 }, 1, 100, 0); out.ahead = share({ ballOn: 40, down: 1, toGo: 10 }, 4, 80, 4); out.none = share({ ballOn: 40, down: 3, toGo: 15 }, 1, 100, 0) + share({ ballOn: 40, down: 1, toGo: 10 }, 4, 30, -7) + share({ ballOn: 40, down: 1, toGo: 10 }, 4, 60, -4) + share({ ballOn: 40, down: 2, toGo: 3 }, 2, 20, 10);
    // the simulated games run too
    const m = window.__quicksim.simGame({ off: 0, def: 0 }, { off: 0, def: 0 }, 150).stats.you; out.quick = m.car > 2 && m.cyds !== 0;
    return out;
  });
  check(rg.got === 'all' && rg.ids, `handoffs: the back gets the ball on every run, and the finger that snapped it steers him (${rg.got})`);
  check(rg.apart > 6, `...dragging left or right takes him there (${rg.apart.toFixed(1)} px apart)`);
  check(rg.worst < 11.5 && rg.zig < 1.5, `...nobody jumps (fastest anybody moved: ${rg.worst.toFixed(1)} yards a second), and on his own he doesn't zigzag (${rg.zig.toFixed(1)} changes of direction a run)`);
  check(rg.push.n >= 20 && rg.push.two > rg.push.one + 0.4 && rg.push.hits >= 12, `blocking moves people: a double-teamed lineman ends up ${rg.push.two.toFixed(1)} yds off the ball (others ${rg.push.one.toFixed(1)}), and the pulling guard hits somebody on ${rg.push.hits} of 40 COUNTERs`);
  // the defense changes who's on the field: it stuffs the run -> an extra back; it gets run over -> an extra linebacker
  const pk = await page.evaluate(() => {
    const g = window.__game, s = g.sim, plays = window.__plays, was = g.update; g.update = () => {}; g.level = 'pro'; g.newGame();
    const look = (gains, id, d = {}) => {
      g.match.offense = 'you'; g.match.kickoffBy = null; g.match.tryChoice = false; g.match.quarter = 1; g.match.clock = 100; g.runs = []; g.gains.you = gains;
      Object.assign(g.match.drive, { ballOn: 40, ballX: 0, down: 1, toGo: 10 }, d); g.startHuddle(); g.pickPlay(plays.find((q) => q.id === id));
      const n = (k) => s.defense.filter((a) => a.kind === k).length; return `${s.pack} ${n('dl')}-${n('lb')}-${n('db')}`;
    };
    const spread = plays.find((q) => q.run === 'hand' && q.formation === 'spread').id, tight = plays.find((q) => q.formation === 'heavy').id;
    const out = { even: look([4, 5, 3, 6], spread), stuffed: look([1, 2, -2, 3, 0], spread), gashed: look([7, 6, 9, 5], spread), run: look([12, 9, 15, 8, 14], spread), two: look([4, 5, 3, 6], tight), twoUp: look([7, 6, 9, 5], tight), third: look([4, 5, 3, 6], spread, { down: 3, toGo: 9 }), goal: look([4, 5, 3, 6], tight, { ballOn: 98, toGo: 2 }) };
    // every package, call and formation: eleven men, everybody with a job, nobody in two places, a rated player with his own number in each spot
    let bad = 0; const calls = ['c0', 'c1', 'c2', 'c3', 'c4', 'c2-man', 'nickel-fire', 'c1-lurk'];
    for (const pack of ['dime', 'nickel', 'base', 'heavy']) for (const call of calls) for (const f of [spread, tight, 'power']) {
      s.forceCall = call; s.reset(plays.find((q) => q.id === f), 0, { pack, teams: { off: g.yourTeam, def: g.cpuTeam } });
      if (s.defense.length !== 11 || s.defense.some((d) => d.job === 'none' || !d.pl || Number.isNaN(d.x + d.y)) || new Set(s.defense.map((d) => d.pl)).size !== 11) bad++;
    }
    s.forceCall = null;
    // yours: SUBS in the huddle picks it by hand
    g.match.offense = 'cpu'; g.defPack = 'auto'; g.startHuddle(); g.huddleAction({ type: 'subs' }); g.huddleAction({ type: 'auto' }); const mine = s.pack; g.defPack = 'auto';
    g.update = was; return { out, bad, mine };
  });
  const po = pk.out;
  check(po.even === 'nickel 4-2-5' && po.stuffed === 'dime 4-1-6' && po.gashed === 'base 4-3-4' && po.run === 'heavy 4-4-3' && po.two === 'base 4-3-4' && po.twoUp === 'heavy 4-4-3' && po.third === 'dime 4-1-6' && po.goal === 'heavy 4-4-3', `the defense subs with the run: ${JSON.stringify(po)}`);
  check(pk.bad === 0 && pk.mine === 'dime', `every package fields 11 men with jobs in every call (${pk.bad} bad), and SUBS puts yours out there (${pk.mine})`);
  check(rg.stats, `...and the yards are the back's, not the QB's (${rg.said})`);
  check(rg.bite > 0.5 && rg.waits, `play action: linebackers step up (${rg.bite.toFixed(1)} yds closer), and the throw waits for the fake`);
  check(rg.first > 0.27 && rg.first < 0.5 && rg.ahead > rg.first && rg.none === 0, `the coach runs it: ${Math.round(rg.first * 100)}% on 1st and 10, ${Math.round(rg.ahead * 100)}% protecting a lead, never on 3rd and 15, in the last seconds of a half or with a minute left and behind`);
  // the clock: the coach hurries, runs it down, kicks before it's too late, takes a knee, calls timeouts; on your own you do that yourself
  const ck = await page.evaluate(() => {
    const g = window.__game, was = g.update, up = Object.getPrototypeOf(g).update, out = {}; g.update = () => {}; g.level = 'pro'; g.newGame();
    const at = (q, clock, you, cpu, on, down, toGo, tu, tt, ball = 'you') => {
      const m = g.match; Object.assign(m, { over: false, quarter: q, clock, score: { you, cpu }, offense: ball, clockRunning: true, timeouts: { you: tu, cpu: tt }, tryFor: null, tryChoice: false, kickoffBy: null, ot: 0 });
      Object.assign(m.drive, { ballOn: on, down, toGo, isTry: false }); m.warned.add(q); g.runoff = 4; g.startHuddle(); return m;
    };
    const proto = Object.getPrototypeOf(g.match); let kicks = 0; const fg = proto.fieldGoal; proto.fieldGoal = function () { kicks++; return fg.call(this); };
    g.autoplay = true;
    at(4, 5, 17, 17, 80, 2, 6, 0, 1); out.kick = kicks; kicks = 0;
    at(4, 5, 17, 21, 80, 2, 6, 0, 1); out.noKick = kicks; kicks = 0; // four down: three points don't help
    let m = at(4, 30, 21, 17, 40, 1, 10, 2, 0); out.knee = m.over && m.score.you === 21 && g.banner.headline;
    out.runs = 0; for (let i = 0; i < 40; i++) { at(4, 28, 14, 20, 40, 1, 10, 0, 1); if (g.play.run) out.runs++; }
    m = at(4, 75, 21, 17, 40, 1, 10, 2, 0); let n = 0; while (g.sim.phase === 'presnap' && n++ < 600) up.call(g, 1 / 60); out.chew = [75 - m.clock, n / 60];
    m = at(4, 75, 21, 17, 40, 1, 10, 2, 2); out.timeout = m.timeouts.cpu === 1 && !m.clockRunning;
    g.autoplay = false; m = at(2, 20, 14, 17, 75, 2, 6, 2, 2); out.button = g.screen === 'huddle' && g.menu.o.fieldGoal; out.yours = m.timeouts.you === 2 && m.clockRunning;
    out.early = (at(2, 100, 14, 17, 75, 2, 6, 2, 2), g.menu.o.fieldGoal);
    proto.fieldGoal = fg; g.newGame(); g.update = was; return out;
  });
  check(ck.kick === 1 && ck.noKick === 0 && ck.knee === 'VICTORY FORMATION' && ck.runs === 0, `the end of a game: he kicks the winner on 2nd down with 5 seconds left (not when it takes a touchdown), takes a knee with the game won, and never runs it six down with 0:28 left (${ck.runs} of 40)`);
  check(ck.chew[0] > 14 && ck.chew[0] < 18 && ck.chew[1] < 2 && ck.timeout, `...with a lead he lets ${ck.chew[0].toFixed(0)} more seconds run off before the snap (you wait ${ck.chew[1].toFixed(1)} s), and the other team stops the clock`);
  check(ck.button === 42 && ck.early === null && ck.yours, 'calling your own plays the clock is yours: no timeouts or kicks behind your back, and the field goal button is there on any down when the half runs out');
  check(rg.quick, 'simulated games have a run game');

  }

  if (part === 'career') {
  // 9. Career: create a QB from the title screen, the hub, a backup scenario played on the field (coach calls the
  // plays), the save round-trip, simulated defense, a full season into the playoffs and the next season.
  await G(() => { const g = window.__game; g.autoplay = false; g.showTitle(); localStorage.removeItem('footballgame.career.v1'); });
  const cb = await G(() => { const g = window.__game; return g.menu.titleLayout(g.view).career; });
  await tap({ x: cb.x + cb.w / 2, y: cb.y + cb.h / 2 });
  check(await G(() => window.__game.screen === 'career' && window.__careerUI.screen === 'create'), 'CAREER on the title screen opens character creation');
  await press('arch+'); // gunslinger
  await press('start');
  const made = await G(() => { const c = window.__careerUI.career; return c && { scr: window.__careerUI.screen, arch: c.player.archetype, games: c.s.games.length, role: c.s.role, saved: !!localStorage.getItem('footballgame.career.v1') }; });
  check(made && made.scr === 'hub' && made.arch === 'gunslinger' && made.games === 160 && made.role === 'backup' && made.saved,
    `START CAREER: a sophomore backup gunslinger, a 160-game schedule (32 teams), saved (${JSON.stringify(made)})`);
  await page.screenshot({ path: `${OUT}/smoke-career-hub.png` });
  // the home screen: your stadium behind the page (the camera's picture shows through), you, the paper, the next game
  const home = await G(() => {
    const g = window.__game, u = window.__careerUI, c = document.getElementById('game'), h = c.getContext('2d'), v = g.view, hd = c.width / (v.before + v.w + v.after), f = document.getElementById('field');
    const t0 = performance.now(); for (let i = 0; i < 20; i++) { h.setTransform(hd, 0, 0, hd, v.before * hd, v.top * hd); g.render(h); } const ms = (performance.now() - t0) / 20;
    let grass = 0, n = 0; const d = f.getContext('2d').getImageData(0, Math.floor(f.height * 0.5), f.width, 40).data; for (let i = 0; i < d.length; i += 4, n++) if (d[i + 1] > d[i] + 10 && d[i + 1] > d[i + 2] + 10) grass++;
    const open = h.getImageData(0, Math.floor(c.height * 0.5), c.width, 10).data; let clear = 0; for (let i = 3; i < open.length; i += 4) if (open[i] < 250) clear += 4 / open.length;
    return { ms, grass: grass / n, clear, spots: ['paper', 'gear', 'play', 'nav0', 'nav1', 'nav2', 'nav3', 'nav4'].filter((id) => u.spot(id, v)).length };
  });
  check(home.grass > 0.3 && home.clear > 0.1 && home.spots === 8 && home.ms < 60, `home: your stadium live behind the page (${Math.round(home.grass * 100)}% grass, ${home.ms.toFixed(1)} ms a frame), the paper, options, PLAY and the five sections`);
  await press('paper');
  check(await G(() => { const u = window.__careerUI; u.spot('', window.__game.view); return u.screen === 'paper' && u.paperTab === 0 && u.paper; }), 'touching the folded paper opens it at the news');
  for (let i = 1; i < 5; i++) { await press(`tab${i}`); check(await G((i) => window.__careerUI.paperTab === i, i), `...page ${i + 1}: ${['', 'schedule', 'standings', 'rankings', 'box score'][i]}`); }
  await page.screenshot({ path: `${OUT}/smoke-career-paper.png` });
  // what you practice, on your own page (which isn't the paper)
  await press('nav2');
  check(await G(() => { const u = window.__careerUI; u.spot('', window.__game.view); return u.screen === 'you' && !u.paper; }), 'YOU opens your own page, in the game\'s look');
  await press('train-arm');
  check(await G(() => window.__careerUI.career.s.focus === 'arm' && JSON.parse(localStorage.getItem('footballgame.career.v1')).focus === 'arm'), 'touching a rating (ARM) trains it, and saves');
  await press('nav0');
  // game day as the backup: sit until a scenario comes up (forcing one if needed)
  const sc = await G(() => {
    const ui = window.__careerUI; let sat = 0;
    for (let i = 0; i < 6 && ui.career.s.phase === 'season'; i++) {
      ui.career.s.dry = 2; ui.gameDay();
      if (ui.screen === 'gameday') return { label: ui.plan.label, sat, week: ui.career.s.week };
      sat++; ui.screen = 'hub';
    }
    return { label: null, sat };
  });
  check(!!sc.label, `a backup sits (${sc.sat} weeks) until a scenario snap: ${sc.label}`);
  await press('go');
  const cg = await G(() => { const g = window.__game; return { career: !!g.careerGame, screen: g.screen, you: g.match.names.you, team: g.yourTeam.tier, qb: g.yourTeam.players.find((p) => p.slot === 'QB').name, me: window.__careerUI.career.player.last }; });
  check(cg.career && cg.screen !== 'huddle' && cg.team === -16 && cg.qb.endsWith(cg.me), `TAKE THE FIELD: no huddle (coach calls), high school tier, you at QB (${cg.qb}) for ${cg.you}`);
  // on offense: the coach's call is lined up, one touch snaps and throws
  const off = await G(() => { const g = window.__game; g.match.offense = 'you'; g.startHuddle(); return { screen: g.screen, phase: g.sim.phase, toast: g.toast && g.toast.text }; });
  check(off.screen === 'play' && off.phase === 'presnap' && /^(COACH|FROM THE SCRIPT): /.test(off.toast || ''), `the coach calls the play (${off.toast})`);
  const c0 = await toScreen({ x: 200, y: 110 }), c1 = await toScreen({ x: 206, y: 142 });
  await touch('touchStart', [c0]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: c0.x + ((c1.x - c0.x) * i) / 6, y: c0.y + ((c1.y - c0.y) * i) / 6 }]);
  await touch('touchEnd', []);
  await page.waitForFunction(() => window.__game.screen === 'banner' || window.__game.screen === 'final' || !window.__game.careerGame, null, { timeout: 15000 });
  check(true, `a career snap resolves (${await G(() => window.__game.banner ? window.__game.banner.headline : window.__game.screen)})`);
  // finish the game (auto-play the rest), tap the final screen, see the result
  const res = await G(() => {
    const g = window.__game, ui = window.__careerUI, wk = ui.career.s.week; g.autoplay = true; let n = 0;
    while (g.careerGame && g.screen !== 'final' && n++ < 300000) g.update(1 / 30);
    g.autoplay = false;
    if (g.screen === 'final') g.pointerDown({ x: 5, y: 300 });
    const c = ui.career, l = ui.lastLog;
    const weekGames = c.s.games.filter((x) => x.week === l.week);
    return { scr: ui.screen, kind: l.kind, line: l.line, grade: l.grade, battle: l.battle, adv: c.s.week === wk + 1, allPlayed: weekGames.every((x) => x.hs !== undefined), logs: c.s.log.length };
  });
  check(res.scr === 'result' && res.kind === 'scenario' && res.grade !== null && res.battle !== null && res.adv && res.allPlayed,
    `the week's result: your line ${res.line.cmp}/${res.line.att} grade ${res.grade}, QB battle ${res.battle}; the whole week was played`);
  await page.screenshot({ path: `${OUT}/smoke-career-result.png` });
  // save round-trip: reload the page, CONTINUE lands on the same week
  const saved0 = await G(() => JSON.stringify(window.__careerUI.career.s));
  await page.reload();
  await G(() => { window.__game.onCareer(); });
  // EXPORT SAVE copies the whole save as text (the copy runs when the finger lifts)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new globalThis.URL(URL).origin });
  await press('export');
  await page.waitForFunction(() => window.__careerUI.exportNote, null, { timeout: 5000 });
  const ex = await G(async () => { const t = await navigator.clipboard.readText(); const j = JSON.parse(t);
    return { game: j.game, build: j.build, same: JSON.stringify(j.career) === localStorage.getItem('footballgame.career.v1'), kb: Math.ceil(t.length / 1024), note: window.__careerUI.exportNote.text }; });
  // one touch does one thing: CAREER opens your careers and its lift presses nothing there; a double tap isn't two taps
  const quickly = async (p, n) => { await settle(); const at = await toScreen(p); for (let i = 0; i < n; i++) { await finger('touchStart', [at]); await finger('touchEnd', []); } await page.waitForTimeout(60); };
  const under = await G(() => { const g = window.__game, u = window.__careerUI, c = g.menu ? null : 0; g.showTitle(); const r = g.menu.titleLayout(g.view).career; u.open(); const ids = []; for (let x = r.x + 4; x < r.x + r.w; x += 6) for (let y = r.y + 2; y < r.y + r.h; y += 3) for (const id of ['new', 'history', 'export', 'wipe', 'continue']) { const q = u.spot(id, g.view); if (q && x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h) { ids.push({ id, x, y }); } } g.showTitle(); return ids[0] ?? null; });
  for (const n of [1, 2, 3]) { await G(() => window.__game.showTitle()); await quickly(under, n); check(await G(() => window.__game.screen === 'career' && window.__careerUI.screen === 'start' && !window.__careerUI.erasing), `${['one tap', 'a double tap', 'three quick taps'][n - 1]} on CAREER opens your careers and nothing on that page (${under.id} is under the finger)`); }
  { const r = await spot('continue'); await quickly(mid(r), 2); check(await G(() => window.__careerUI.screen === 'hub'), 'a double tap on CONTINUE stops at the home screen'); await G(() => window.__careerUI.open()); }
  { // a finger that goes down on one button and up on another presses neither; the finger that stays down counts
    const a = await toScreen(mid(await spot('continue'))), b = await toScreen(mid(await spot('history'))); await settle(); await touch('touchStart', [a]); await touch('touchMove', [b]); await touch('touchEnd', []);
    check(await G(() => window.__careerUI.screen === 'start'), 'down on one button and up on another presses neither'); }
  check(ex.game === 'footballgame' && ex.same && !!ex.build, `EXPORT SAVE copies the whole save (${ex.kb} KB, build ${ex.build}): "${ex.note}"`);
  await page.screenshot({ path: `${OUT}/smoke-career-export.png` });
  await press('continue');
  check(await G((b) => window.__careerUI.screen === 'hub' && JSON.stringify(window.__careerUI.career.s) === b, saved0), 'the career save round-trips through a page reload (CONTINUE)');
  // simulated defense: as the starter, the other team's drive is simulated
  const simd = await G(() => {
    const ui = window.__careerUI, c = ui.career, g = window.__game;
    c.s.role = 'starter'; c.s.defense = 'sim';
    ui.gameDay(); ui.play();
    g.match.offense = 'cpu'; g.startHuddle();
    const b = g.banner;
    const out = { kind: ui.plan ? ui.plan.kind : null, banner: b && b.headline, detail: b && b.detail, now: g.match.offense };
    g.simRestOfCareerGame();
    return { ...out, scr: ui.screen };
  });
  check(simd.kind === 'full' && / DRIVE$/.test(simd.banner || '') && simd.scr === 'result', `DEFENSE: SIMULATED: ${simd.banner} (${simd.detail}); SIM REST OF GAME finishes it`);
  // PLAYS: YOU CALL: a career game runs like an exhibition, with your own calls in the huddle on both sides
  await G(() => { const ui = window.__careerUI; ui.screen = 'hub'; window.__game.showCareer(ui); });
  await press('gear');
  check(await G(() => window.__careerUI.screen === 'gameplan'), 'the gear on the home screen opens the options');
  await press('calls+');
  check(await G(() => window.__careerUI.career.s.calls === 'you' && JSON.parse(localStorage.getItem('footballgame.career.v1')).calls === 'you'), 'options: YOU call the plays, saved');
  const q0 = await G(() => window.__careerUI.career.s.quarter);
  await press('quarter+');
  const cq = await G(() => { const c = window.__careerUI.career; return { up: c.s.quarter, saved: JSON.parse(localStorage.getItem('footballgame.career.v1')).quarter, game: c.prepareGame()?.match.quarterSeconds }; });
  await press('quarter-');
  check(cq.up === q0 + 30 && cq.saved === cq.up && cq.game === cq.up && (await G(() => window.__careerUI.career.s.quarter)) === q0, `options: quarters go up 30 seconds, saved, and the next game has them (${q0} -> ${cq.game})`);
  await press('nav0');
  check(await G(() => window.__careerUI.screen === 'hub'), '...and HOME goes back');
  const dpc = await G(() => {
    const ui = window.__careerUI, c = ui.career, g = window.__game;
    const before = c.difficulty; g.settings.difficulty = 'allpro'; // an exhibition setting doesn't touch the career
    const kept = c.difficulty === before;
    c.setDifficulty('allpro');
    const plan = c.prepareGame(); const shift = c.oppShift;
    const saved = JSON.parse(localStorage.getItem('footballgame.career.v1')).difficulty;
    c.setDifficulty('pro'); g.settings.difficulty = 'pro';
    return { kept, shift, saved, weather: plan && plan.weather && plan.weather.time, intro: true };
  });
  check(dpc.kept && dpc.shift === 3 && dpc.saved === 'allpro' && !!dpc.weather, `difficulty belongs to the career (ALL-PRO: opponents +${dpc.shift}, saved); kickoff ${dpc.weather}`);
  const own = await G(() => {
    const ui = window.__careerUI, g = window.__game, c = ui.career;
    c.s.role = 'starter'; c.s.defense = 'play';
    ui.gameDay(); ui.play();
    g.match.offense = 'you'; g.startHuddle();
    const offHuddle = g.screen === 'huddle' && g.menu && g.menu.layout(g.view).cards.length > 0;
    const card = g.menu.layout(g.view).cards[1];
    return { offHuddle, card: { x: card.r.x + card.r.w / 2, y: card.r.y + card.r.h / 2, id: card.it.play.id } };
  });
  check(own.offHuddle, 'with YOU CALL, a career game opens the huddle on offense');
  await tap({ x: own.card.x, y: own.card.y });
  const own2 = await G((id) => {
    const g = window.__game; const ok = g.screen === 'play' && g.play.id === id && g.sim.phase === 'presnap';
    g.match.offense = 'cpu'; g.match.drive.down = 1; g.startHuddle();
    const def = g.screen === 'huddle' && g.menu && g.menu.layout(g.view).cards.some((c) => c.it.call);
    g.simRestOfCareerGame(); window.__careerUI.career.s.calls = 'coach';
    return { ok, def };
  }, own.card.id);
  check(own2.ok && own2.def, `...your pick (${own.card.id}) lines up, and you call the defense too`);
  // practice: the coach's script for the week, run on the field, then called in the game
  await G(() => { const ui = window.__careerUI, c = ui.career; c.s.role = 'starter'; c.s.starter = null; c.s.defense = 'sim'; ui.toHubForTest(); });
  await press('practice');
  await press('run');
  const sc1 = await G(() => {
    const g = window.__game, ui = window.__careerUI, w = ui.career.s.script, run = [], was = g.paused; g.paused = false;
    const first = { play: g.play.id, screen: g.screen, style: g.practice.o.style === w.style, kit: !!g.careerGame.kits, change: !!g.playsButton };
    for (let n = 0; n < 14 && g.practice; n++) { run.push(g.play.id); g.autoplay = true; for (let i = 0; i < 2400 && g.screen === 'play'; i++) g.update(1 / 60); g.autoplay = false; for (let i = 0; i < 300 && g.screen === 'banner'; i++) g.update(1 / 60); }
    g.paused = was;
    return { first, run, plays: w.plays.map((p) => p.id), when: w.plays.map((p) => p.when).join(), reps: w.reps.join(), screen: `${g.screen} ${ui.screen}`, saved: JSON.parse(localStorage.getItem('footballgame.career.v1')).script?.reps.join(), on: ui.career.practiced };
  });
  check(sc1.first.screen === 'play' && sc1.first.play === sc1.plays[0] && sc1.first.style && sc1.first.kit && !sc1.first.change && new Set(sc1.plays).size === 6 && sc1.when === 'open,open,open,open,third,red', `the coach's script: ${sc1.plays.join(', ')}`);
  check([...new Set(sc1.run)].join() === sc1.plays.join() && /^[12](,[12]){5}$/.test(sc1.reps) && sc1.saved === sc1.reps && sc1.on && sc1.screen === 'career practice', `...each run in practice, once more if it missed (${sc1.run.length} snaps, ${sc1.reps.split(',').filter((q) => q === '1').length} sharp, saved)`);
  const sc2 = await G(() => {
    const ui = window.__careerUI, g = window.__game, c = ui.career, w = c.s.script; w.reps = [1, 2, 1, 1, 1, 1]; c.s.calls = 'coach';
    ui.gameDay(); ui.play(); const calls = [], sharp = [], d = () => g.match.drive, at = (down, toGo, on) => { g.match.offense = 'you'; Object.assign(d(), { down, toGo, ballOn: on, isTry: false }); g.startHuddle(); calls.push(g.play.id); sharp.push(g.sim.sharp); g.snap(); };
    for (let i = 0; i < 4; i++) at(1 + (i % 2), 10 - 3 * (i % 2), 30 + i * 5);
    at(3, 6, 55); at(1, 6, 94);
    const used = g.careerGame.script.used.join();
    g.match.offense = 'you'; Object.assign(d(), { down: 1, toGo: 10, ballOn: 30 }); g.careerGame.coachCalls = false; g.careerGame.script.used[1] = 0; g.startHuddle();
    const L = g.menu.layout(g.view), tab = [g.menu.tab, L.cards.length, L.cards.filter((q) => q.it.sharp).length, L.cards.findIndex((q) => q.it.next)].join();
    ui.career.s.defense = 'play'; const week = c.s.week; g.simRestOfCareerGame();
    return { calls: calls.join(), plays: w.plays.map((p) => p.id).join(), sharp: sharp.join(), used, tab, fresh: c.nextGame && c.weekScript().key !== w.key, moved: c.s.week !== week || c.s.phase !== 'season' };
  });
  check(sc2.calls === sc2.plays && sc2.sharp === '4,0,4,4,4,4' && sc2.used === '1,1,1,1,1,1', 'the coach opens the game with it, in order, then its third down and goal line plays; the ones you got right are sharp');
  check(sc2.tab === 'script,6,5,1' && sc2.fresh && sc2.moved, 'calling your own plays: the script has its own tab, with what comes next; a new week brings a new script');
  // the rest of the season (quick-simmed stints), the playoffs, the summary, the junior year
  const season = await G(() => {
    const ui = window.__careerUI, c = ui.career, Q = window.__quicksim; let n = 0;
    while (c.s.phase === 'season' && n++ < 20) { const p = c.prepareGame(); if (p.kind !== 'none') Q.simToEnd(p.match, p.units); c.finishGame(p); }
    const rounds = ['R1', 'QF', 'SF', 'F'].map((r) => c.s.games.filter((g) => g.round === r).length);
    const nat = c.s.nation, keys = (nat && nat.poll) || [];
    const out = { phase: c.s.phase, rounds, finish: c.finish(), champ: c.champion && c.champion.name, seasons: c.player.seasons.length, prod: c.player.seasons[0] && c.player.seasons[0].prod,
      nat: keys.length, natOk: keys.every((k) => /^[NS]\d+$/.test(k)) && new Set(keys).size === keys.length, natWeek: nat && nat.week, regions: new Set(c.s.teams.map((t) => t.region)).size };
    ui.screen = 'summary';
    return out;
  });
  check(season.phase === 'summary' && season.rounds.join() === '8,4,2,1' && season.regions === 4 && !!season.champ && season.seasons === 1 && typeof season.prod === 'number',
    `a full season into a 16-team playoff from 4 regions (${season.finish}; state champion ${season.champ})`);
  check(season.nat === 25 && season.natOk && season.natWeek === 14, `the national top 25 runs through the season (${season.nat} teams, week ${season.natWeek})`);
  // flavor: the state poll, headlines, storylines, the box score, teammates signing, stars frozen after the season
  const fl = await G(() => {
    const c = window.__careerUI.career, s = c.s, R = window.__recruiting, sl = c.player.seasons[0];
    const graded = s.log.filter((l) => l.grade !== null);
    const before = s.recruit.stars, score = s.recruit.score;
    c.recruitingUpdate([], 1); // a post-season recruiting week: no re-score
    R.useDifficulty('pro');
    const steps = R.STAR_STEPS_BY_DIFFICULTY.pro;
    const rank4 = R.qbRank({ ...s.recruit, score: (steps[2] + steps[3]) / 2 }, 'TX'), rank4lo = R.qbRank({ ...s.recruit, score: steps[2] + 0.01 }, 'TX');
    return {
      poll: (s.poll || []).length, teams: s.teams.length, heads: Array.isArray(s.headlines), stories: s.log.filter((l) => l.story).map((l) => l.story),
      targets: graded.filter((l) => l.target).length, graded: graded.length, keys: s.log.filter((l) => l.kind === 'full').every((l) => l.keys && l.keys.length === 2),
      potg: s.log.filter((l) => l.potg).length, signees: (sl.signees || []).length, frozen: s.recruit.stars === before && s.recruit.score === score && sl.stars === before,
      rank4: rank4.national, rank4lo: rank4lo.national, rank4state: rank4.state,
    };
  });
  check(fl.poll === fl.teams && fl.heads && fl.stories.some((t) => /^RIVALRY WEEK/.test(t)), `the state poll ranks all ${fl.teams} teams; storylines: ${[...new Set(fl.stories)].join(' / ')}`);
  check(fl.targets === fl.graded && fl.keys && fl.potg > 0, `the box score: your top target in ${fl.targets} games, the coach's keys graded, ${fl.potg} players of the game`);
  check(fl.signees >= 1 && fl.signees <= 4, `${fl.signees} teammates sign with colleges`);
  check(fl.frozen, 'after the season your stars hold (the summary and the board agree)');
  check(fl.rank4 >= 5 && fl.rank4lo <= 35 && fl.rank4state <= fl.rank4, `a 4-star ranks inside the national top 35 (NO.${fl.rank4}, NO.${fl.rank4state} in Texas; a fresh 4-star NO.${fl.rank4lo})`);
  // more flavor: awards night, weather, rivalry week, your own headlines, no teammate with your name, difficulty per career
  const fl2 = await G(() => {
    const ui = window.__careerUI, c = ui.career, sl = c.player.seasons[0], b = sl.banquet;
    const rivalLog = c.s.log.find((l) => l.rival);
    const mine = c.player.first[0] + '.' + c.player.last;
    ui.toHubForTest(); const banquetFirst = ui.screen; ui.screen = 'summary';
    return { banquet: !!(b && b.mrFootball && b.allStateQb), banquetFirst, weather: c.s.log.every((l) => /DEGREES$/.test(l.weather || '')),
      rival: !!rivalLog, clash: c.s.roster.players.some((p) => p.name === mine), diff: c.s.difficulty };
  });
  check(fl2.banquet && fl2.banquetFirst === 'banquet', 'the season ends with AWARDS NIGHT (Mr. Football, the all-state QB), then the yearbook');
  check(fl2.weather && fl2.rival && !fl2.clash, 'every game has a kickoff time and weather; rivalry week is marked; no teammate shares your name');
  check(fl2.diff === 'pro', `the career keeps its own difficulty (${fl2.diff})`);
  const st = await G(() => {
    const ui = window.__careerUI, c = ui.career, sl = c.player.seasons[0];
    const full = c.s.log.filter((l) => l.team && l.kind === 'full'); // a full game: the team's passing is yours
    // (a game left early with SIM REST OF GAME: the team kept passing after your part, so its total is bigger)
    const eq = (l) => l.team.rec.reduce((t, x) => t + x.rec, 0) === l.line.cmp && l.team.rec.reduce((t, x) => t + x.yds, 0) === Math.max(0, l.line.yards) && l.team.rec.reduce((t, x) => t + x.td, 0) === l.line.tds;
    const sums = full.length > 0 && full.every((l) => l.team.rec.reduce((t, x) => t + x.rec, 0) >= l.line.cmp);
    const recOk = full.filter(eq).length >= full.length - 3;
    const leaders = c.leaders(), opp = c.team(c.rivalId), qb = c.opponentRoster(opp).players.find((p) => p.slot === 'QB').name;
    const lead = leaders.find((l) => l.school === opp.id);
    ui.screen = 'paper'; ui.paperTab = 3;
    return { sums: sums && recOk, team: !!(sl.team && sl.team.rec.length && sl.team.def.length), leaders: leaders.length, sameQb: !!lead && lead.name === qb,
      lines: !!(sl.banquet.mrFootball.line || sl.banquet.allStateQb.line), mine: leaders.some((l) => l.you) };
  });
  check(st.sums && st.team && st.leaders >= 10 && st.sameQb && st.lines, `teammates' receiving and defense lines, ${st.leaders} state passing leaders (each school's QB keeps his name), award winners with their numbers`);
  await page.screenshot({ path: `${OUT}/smoke-career-state-leaders.png` });
  // one game's numbers are in the paper (touch it in the schedule or on your page), the season's are yours and the team's
  await press('tab1');
  await press('game-3');
  const bx = await G(() => { const u = window.__careerUI, c = u.career, log = c.s.log; return { at: u.boxAt, tab: u.paperTab, sums: log.every((l) => l.box && [['you', l.us], ['cpu', l.them]].every(([s, n]) => l.box.pts.filter((p) => p.side === s).reduce((t, p) => t + p.n, 0) === n)), who: log.every((l) => l.box.pts.every((p) => p.kind !== 'pass' || (p.who && (p.side === 'cpu' || l.team.rec.find((r) => r.name === p.who).yds >= p.yds)))), n: log.length }; });
  check(bx.tab === 4 && bx.at === 2 && bx.sums && bx.who, `touching a game in the schedule opens its box score; the scores add up in all ${bx.n} games, and every touchdown is in somebody's line`);
  await press('game+');
  check(await G(() => window.__careerUI.boxAt === 3), '...the arrow goes on to the next game');
  await page.screenshot({ path: `${OUT}/smoke-career-box.png` });
  await press('nav2'); await press('part1'); await press('night-0');
  check(await G(() => { const u = window.__careerUI; return u.screen === 'paper' && u.paperTab === 4 && u.boxAt === 0; }), "your season is on your own page, and a game there opens its box score too");
  await press('nav2'); await press('part2'); await press('nav3'); await press('part1');
  const old = await G(() => { // a save from before box scores: every page still opens
    const u = window.__careerUI, was = u.career, v = window.__game.view, key = 'footballgame.career.v1', kept = localStorage.getItem(key), s = JSON.parse(JSON.stringify(was.s)), three = u.career.passers().length && u.screen === 'team' && u.teamPart === 1;
    for (const l of s.log) { delete l.box; delete l.team; }
    u.career = new was.constructor(s); let n = 0;
    for (const o of [...[0, 1, 2, 3, 4].map((paperTab) => ({ screen: 'paper', paperTab })), ...[0, 1, 2].map((youPart) => ({ screen: 'you', youPart })), ...[0, 1].map((teamPart) => ({ screen: 'team', teamPart }))]) { Object.assign(u, o); u.spot('', v); n++; }
    u.career = was; u.youPart = u.teamPart = 0; localStorage.setItem(key, kept); return { n, three };
  });
  check(old.n === 10 && old.three, 'the team has its stats beside the roster; a save from before box scores opens every page');
  await G(() => { window.__careerUI.screen = 'summary'; });
  await page.screenshot({ path: `${OUT}/smoke-career-summary.png` });
  await press('next'); // the next season
  const jr = await G(() => { const c = window.__careerUI.career; return { yr: c.s.year, wk: c.s.week, games: c.s.games.filter((g) => g.hs === undefined).length, scr: window.__careerUI.screen }; });
  check(jr.yr === 1 && jr.wk === 1 && jr.games === 160 && jr.scr === 'hub', 'OFF-SEASON: on to the junior year with a new schedule');
  // a QB who wins it on his legs gets credit for it, and a game graded the old way is graded again when the save is opened (the scout too)
  const ranIt = await G(() => {
    const key = 'footballgame.career.v1', saved = localStorage.getItem(key), c = window.__careerUI.career, s = JSON.parse(JSON.stringify(c.s)), school = window.__recruiting.COLLEGES.find((x) => x.name === 'MISSOURI');
    const line = { plays: 50, yards: 185, tds: 1, cmp: 19, att: 36, int: 1, sacks: 0, rush: 14, ryds: 82, rtd: 2 }, game = (o) => ({ week: 1, opp: s.schoolId ? 0 : 1, home: true, us: 27, them: 21, ot: false, kind: 'full', label: '', line: { ...line, ...o }, grade: 41, battle: null, gains: {}, news: ['MISSOURI SCOUT: NOT IMPRESSED'] });
    s.log = [game({}), game({ rush: 0, ryds: 0, rtd: 0 })]; s.log[1].news = []; s.recruit.formula = 4; s.recruit.interest[school.id] = 20;
    const again = new c.constructor(s).s, out = { run: again.log[0].grade, pass: again.log[1].grade, said: again.log[0].news[0], interest: again.recruit.interest[school.id] };
    localStorage.setItem(key, saved);
    return out;
  });
  check(ranIt.run >= 59 && ranIt.run < 74 && ranIt.pass < 30 && ranIt.said === 'MISSOURI SCOUT: SOLID NIGHT' && ranIt.interest === 55, `19/36, 185 yds, 1 TD, 1 INT and 82 yds, 2 TDs on the ground in a win: grade ${ranIt.run} (${ranIt.pass} without the runs), ${ranIt.said}`);
  // events: the junior year has scouts, a recruiting site evaluation and TV games
  const evs = await G(() => {
    const ui = window.__careerUI, c = ui.career, Q = window.__quicksim;
    const kinds = (c.s.events || []).map((e) => e.kind).sort().join(',');
    // make this week a scout game and play it (simulated)
    c.s.role = 'starter'; c.s.events = [{ week: c.s.week, kind: 'scout' }, { week: c.s.week + 1, kind: 'site' }];
    const g1 = c.nextGame; const tag = c.eventText(g1);
    let p = c.prepareGame(); Q.simToEnd(p.match, p.units); const l1 = c.finishGame(p);
    p = c.prepareGame(); Q.simToEnd(p.match, p.units); const l2 = c.finishGame(p);
    const sf = c.eventFor({ week: 12, round: 'SF', home: 0, away: 1 });
    return { kinds, tag: tag && tag.tag, scoutNews: l1.news.find((n) => / SCOUT: /.test(n)), siteNews: l2.news.find((n) => n.startsWith('PREP ZONE: ')), spot: l2.spotlight, sf: sf && sf.kind, grade: l1.grade };
  });
  // two scouts and a site; the first week's scout becomes a second site when no college fits you yet (eventFor)
  check(/scout,scout,site,tv|scout,site,site,tv/.test(evs.kinds), `junior year events scheduled: ${evs.kinds}`);
  check(!!evs.tag && !!evs.scoutNews, `a scout game: "${evs.tag}" on the hub, then "${evs.scoutNews}" (grade ${evs.grade})`);
  check(evs.spot === 2 && !!evs.siteNews, `the recruiting site's game counts double and ranks you: "${evs.siteNews}"`);
  check(evs.sf === 'tv', 'playoff semifinals are on TV');
  // Recruiting: stars move week to week, colleges offer, commit from the board, signing day after the senior year
  const jrRec = await G(() => {
    const ui = window.__careerUI, c = ui.career, Q = window.__quicksim; const scores = []; let n = 0;
    while (c.s.phase === 'season' && n++ < 20) { const p = c.prepareGame(); if (p.kind !== 'none') Q.simToEnd(p.match, p.units); c.finishGame(p); scores.push(c.s.recruit.score); }
    return { scores, watching: Object.values(c.s.recruit.interest).filter((v) => v >= 5).length, stars: c.s.recruit.stars };
  });
  check(new Set(jrRec.scores).size > 3 && jrRec.watching > 0, `junior year: the recruiting score moves every week (${jrRec.scores.slice(0, 4).join(', ')}...), ${jrRec.watching} colleges watching, ${jrRec.stars} stars`);
  await G(() => { const ui = window.__careerUI; ui.career.nextSeason(); ui.screen = 'hub'; window.__game.showCareer(ui); });
  await press('nav4');
  const row = await G(() => {
    const ui = window.__careerUI, rs = ui.career.s.recruit, best = window.__recruiting.board(rs, 1)[0];
    if (!best) return null;
    if (!rs.offers.includes(best.id)) rs.offers.push(best.id); // make sure there's an offer to commit to
    return { id: best.id, scr: ui.screen, offers: rs.offers.length };
  });
  check(row && row.scr === 'recruiting', `RECRUITING opens the board (${row && row.offers} offers)`);
  await page.screenshot({ path: `${OUT}/smoke-career-recruiting.png` });
  await press(`school-${row.id}`); // pick the school: VISIT and COMMIT come up
  check(!!(await spot('visit')) && !!(await spot('commit')), 'touching a school that offered shows VISIT and COMMIT');
  await press('commit');
  check(await G((id) => window.__careerUI.career.s.recruit.committed === id && JSON.parse(localStorage.getItem('footballgame.career.v1')).recruit.committed === id, row.id), `COMMIT: committed to ${row.id} (saved)`);
  // official visits: pick a school that hasn't offered, VISIT raises its interest; one visit a week. The board scrolls under a finger.
  const vrow = await G(() => {
    const ui = window.__careerUI, rs = ui.career.s.recruit, v = window.__game.view, q = window.__recruiting.board(rs, 999).find((x) => !rs.offers.includes(x.id) && !rs.visits.includes(x.id));
    return q && { id: q.id, before: rs.interest[q.id] || 0, w: v.w, h: v.h };
  });
  let drags = 0;
  for (; drags < 30; drags++) {
    const r = await spot(`school-${vrow.id}`); if (r && r.h > 8) break;
    const from = await toScreen({ x: vrow.w / 2, y: vrow.h * 0.7 }), to = await toScreen({ x: vrow.w / 2, y: vrow.h * 0.45 });
    await touch('touchStart', [from]); for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: from.x, y: from.y + ((to.y - from.y) * i) / 5 }]);
    await page.waitForTimeout(120); await touch('touchEnd', []);
  }
  check(await G(() => !window.__careerUI.pick), `the board scrolls under a finger without picking a school (${drags} drags)`);
  await press(`school-${vrow.id}`);
  await press('visit');
  const v1 = await G((id) => { const rs = window.__careerUI.career.s.recruit; return { n: rs.visits.length, interest: rs.interest[id], saved: JSON.parse(localStorage.getItem('footballgame.career.v1')).recruit.visits.length }; }, vrow.id);
  check(v1.n === 1 && v1.saved === 1 && v1.interest >= Math.min(100, vrow.before + 30) - 0.01, `official visit to ${vrow.id}: interest ${Math.round(vrow.before)} -> ${Math.round(v1.interest)} (saved)`);
  await page.screenshot({ path: `${OUT}/smoke-career-visit.png` });
  const v2 = await G(() => { const ui = window.__careerUI, c = ui.career; const other = window.__recruiting.COLLEGES.find((x) => !c.s.recruit.visits.includes(x.id)); return c.visitBlocked(other.id); });
  check(v2 === 'ONE VISIT A WEEK', `a second visit the same week is refused (${v2})`);
  // lots of offers: all of them are on the board
  const pg = await G(() => {
    const ui = window.__careerUI, rs = ui.career.s.recruit, v = window.__game.view, seen = new Set(); ui.pick = null;
    for (const c of window.__recruiting.COLLEGES.slice(0, 30)) { if (!rs.offers.includes(c.id)) rs.offers.push(c.id); rs.interest[c.id] = Math.max(rs.interest[c.id] || 0, 70); }
    ui.scroll.y = 0; ui.spot('', v);
    for (let y = 0; y <= ui.scroll.max; y += 40) { ui.scroll.y = y; for (const id of rs.offers) if (ui.spot(`school-${id}`, v)) seen.add(id); }
    ui.scroll.y = 0; return { offers: rs.offers.length, seen: seen.size };
  });
  check(pg.offers >= 30 && pg.seen === pg.offers, `all ${pg.offers} offers are on the board`);
  await page.screenshot({ path: `${OUT}/smoke-career-recruiting-offers.png` });
  const sr = await G(() => {
    const ui = window.__careerUI, c = ui.career, Q = window.__quicksim; let n = 0;
    while (c.s.phase === 'season' && n++ < 20) { const p = c.prepareGame(); if (p.kind !== 'none') Q.simToEnd(p.match, p.units); c.finishGame(p); }
    const summary = c.s.phase; c.nextSeason(); ui.toHubForTest();
    return { summary, phase: c.s.phase, scr: ui.screen, year: c.s.year };
  });
  check(sr.summary === 'summary' && sr.phase === 'signing' && sr.scr === 'signing' && sr.year === 2, 'after the senior season: SIGNING DAY');
  await page.screenshot({ path: `${OUT}/smoke-career-signing.png` });
  const sg = await G(() => { const ui = window.__careerUI, rs = ui.career.s.recruit; return { id: rs.committed ?? window.__recruiting.offerList(rs)[0].id, n: rs.offers.length }; });
  await press(`school-${sg.id}`); await press('sign');
  check(await G((id) => { const c = window.__careerUI.career; return c.s.phase === 'done' && c.s.recruit.signed === id && window.__careerUI.screen === 'ceremony'; }, sg.id), `signed with ${sg.id} out of ${sg.n} offers: the signing day ceremony`);
  await G(() => { window.__careerUI.ceremonyAt -= 20000; });
  await press('next');
  check(await G(() => window.__careerUI.screen === 'done'), 'CONTINUE: high school is done (the trophy case)');
  const hist = await G(() => {
    const ui = window.__careerUI, c = ui.career, rec = JSON.parse(localStorage.getItem('footballgame.history.v1') || '[]').find((r) => r.id === c.s.seed);
    const text = JSON.stringify({ game: 'footballgame', settings: { difficulty: 'pro' }, career: { ...c.s, seed: c.s.seed + 1 } });
    ui.screen = 'start'; ui.openHistory();
    return { rec: rec && rec.status, signed: rec && rec.signed && rec.signed.id === c.s.recruit.signed, seasons: rec && rec.seasons.length, scr: ui.screen, n: ui.history.length, text };
  });
  check(hist.rec === 'graduated' && hist.signed && hist.seasons === 3 && hist.scr === 'history' && hist.n >= 1, `a graduated career goes into PAST CAREERS (${hist.n} kept)`);
  await page.screenshot({ path: `${OUT}/smoke-career-history.png` });
  const imp = await G((t) => { const ui = window.__careerUI; ui.history = []; const H = JSON.parse(localStorage.getItem('footballgame.history.v1')); const n0 = H.length;
    window.prompt = () => t; navigator.clipboard && (navigator.clipboard.readText = () => Promise.reject(new Error('no'))); ui.importCareer();
    return new Promise((res) => setTimeout(() => res({ n0, n: JSON.parse(localStorage.getItem('footballgame.history.v1')).length }), 200)); }, hist.text);
  check(imp.n === imp.n0 + 1, 'IMPORT adds an exported save to PAST CAREERS');
  await G(() => { window.__careerUI.screen = 'done'; });
  const tc = await G(() => { const p = window.__careerUI.career.player; return p.seasons.map((sl) => ({ balls: (sl.balls || []).length, rival: sl.rival, avg: sl.avg })); });
  check(tc.length === 3 && tc.every((t) => t.rival === 'W' || t.rival === 'L') && tc.some((t) => typeof t.avg === 'number'), `the trophy case: game balls ${tc.map((t) => t.balls).join('/')}, rivalry ${tc.map((t) => t.rival).join('')}`);
  await page.screenshot({ path: `${OUT}/smoke-career-done.png` });
  // your careers side by side: a new one keeps the old ones, each opens where it was; PAST CAREERS has the finished ones and the active one
  const pc = await G(() => {
    const ui = window.__careerUI, v = window.__game.view, raw = localStorage.getItem('footballgame.career.v1'), H0 = localStorage.getItem('footballgame.history.v1'), me = ui.career.s.seed;
    const kept = () => JSON.parse(localStorage.getItem('footballgame.history.v1') || '[]'), n0 = kept().length;
    const a = ui.create('ACTIVE', 'ONE', 'TX', 'pocket'); ui.openHistory();
    const first = ui.history[0] && ui.history[0].status, isA = (ui.history[0] && ui.history[0].id) === a.s.seed;
    const oneRaw = localStorage.getItem('footballgame.career.v1');
    ui.create('ACTIVE', 'TWO', 'TX', 'pocket'); ui.openHistory();
    const out = { n0, n1: kept().length, first, isA, noUnfinished: kept().every((r) => r.status === 'graduated'), shown: ui.history.length, aGone: !ui.history.some((r) => r.id === a.s.seed) };
    ui.open(); out.three = ui.others.length;
    ui.press(`other-${a.s.seed | 0}`, v); out.one = localStorage.getItem('footballgame.career.v1') === oneRaw && ui.career.player.last === 'ONE' && ui.others.length === 2;
    { // no room left on the phone: nobody is replaced
      const S = Storage.prototype, put = S.setItem, all = JSON.stringify({ ...localStorage }); S.setItem = function (k, x) { if (k.includes('careers')) throw new Error('full'); return put.call(this, k, x); };
      ui.create('ACTIVE', 'NOBODY', 'TX', 'pocket'); S.setItem = put; out.room = JSON.stringify({ ...localStorage }) === all && ui.screen === 'start' && !!ui.noNew && ui.career.player.last === 'ONE'; }
    ui.create('ACTIVE', 'FOUR', 'TX', 'pocket'); ui.open(); ui.press('new', v); out.full = ui.screen === 'start' && !!ui.noNew && ui.career.player.last === 'FOUR';
    // erasing one asks first, and the button that does it isn't where the finger was
    for (let i = 0; i < 3; i++) { const r = ui.spot('wipe', v) ; ui.press('wipe', v); const e = ui.spot('erase', v), k = ui.spot('keep', v); out.apart = !!e && !!k && !(r.y + r.h / 2 >= e.y && r.y + r.h / 2 < e.y + e.h); if (i === 0) { ui.press('keep', v); out.kept = ui.career.player.last === 'FOUR' && !ui.erasing; ui.press('wipe', v); } ui.press('erase', v); if (ui.career.s.seed === me) break; }
    for (let i = 0; i < 4 && ui.career.s.seed !== me; i++) { ui.press('wipe', v); ui.press('erase', v); }
    out.back = localStorage.getItem('footballgame.career.v1') === raw; out.left = ui.others.length;
    localStorage.removeItem('footballgame.careers.v1'); localStorage.setItem('footballgame.history.v1', H0); ui.open(); ui.screen = 'done';
    return out;
  });
  check(pc.first === 'active' && pc.isA && pc.n1 === pc.n0 && pc.noUnfinished && pc.aGone && pc.shown === pc.n0 + 1,
    `PAST CAREERS: the active career first, finished ones kept, one still going on isn't in it (${pc.shown} shown)`);
  check(pc.three === 2 && pc.one && pc.full && pc.room, 'a new career keeps the old ones: they wait on the start page, each opens as it was left, four at most, and a full phone loses nobody');
  check(pc.apart && pc.kept && pc.back, `erasing a career asks first, somewhere else on the page; the next one opens (${pc.left} left)`);
  // COLLEGE (phase 1): the graduated QB goes to the school he signed with; a full season with the 12-team playoff
  const col = await G(() => {
    const ui = window.__careerUI, M = window.__college, R = window.__recruiting, Q = window.__quicksim;
    localStorage.removeItem('footballgame.college.v1');
    const cc = ui.goToCollege(), s = cc.s;
    const cnt = {}, wk = new Set(); let clash = 0;
    for (const g of s.games) for (const id of [g.home, g.away]) { cnt[id] = (cnt[id] || 0) + 1; const k = id + '@' + g.week; if (wk.has(k)) clash++; wk.add(k); }
    const fbs = R.COLLEGES.filter((c) => c.division === 'FBS');
    const out = { school: s.schoolId, signed: ui.career.s.recruit.signed, scr: ui.college.screen, fbs12: fbs.every((c) => cnt[c.id] === 12), clash, role: s.role };
    // the rivalries: the ones played every year are all there, in their week; Notre Dame plays real opponents
    const key = (a, b) => [a, b].sort().join('|'), find = (games, r) => games.find((g) => !g.round && !g.bowl && !g.ccg && key(g.home, g.away) === key(...r.teams)), first = s.games.slice(), every = M.RIVALRIES.filter((r) => r.play >= 1);
    out.rivals = every.length; out.gone = every.filter((r) => !find(first, r)).map((r) => r.teams.join('-')); out.late = every.filter((r) => r.week && find(first, r) && find(first, r).week !== r.week).length;
    const byId = Object.fromEntries(R.COLLEGES.map((c) => [c.id, c])), opp = (games, id) => games.filter((g) => g.home === id || g.away === id).map((g) => byId[g.home === id ? g.away : g.home]);
    out.nd = opp(first, 'notre-dame').filter((c) => c.tier === 'P4').length;
    out.cheap = fbs.filter((c) => c.tier === 'P4' && opp(first, c.id).filter((o) => o.division === 'FCS').length > 1).length;
    let n = 0;
    while (s.phase === 'season' && n++ < 40) { const p = cc.prepareGame(); if (!p) break; if (p.kind !== 'none') Q.simToEnd(p.match, p.units); cc.finishGame(p); }
    Object.assign(out, { phase: s.phase, field: (s.field || []).length, r1: s.games.filter((g) => g.round === 'R1' && !g.fcs).length, title: s.games.filter((g) => g.round === 'F' && !g.fcs && M.played(g)).length, fcs: s.games.filter((g) => g.round === 'F' && g.fcs && M.played(g)).length,
      ccg: s.games.filter((g) => g.ccg).length, bowls: s.games.filter((g) => g.bowl && !g.round).length, seasons: s.seasons.length, saved: !!M.loadCollege() && M.loadCollege().seasons.length === 1 });
    { const key = 'footballgame.college.v1', kept = localStorage.getItem(key), q = M.loadCollege(); for (const l of q.log) { delete l.team; delete l.box; } const again = new M.CollegeCareer(q); out.lines = q.log.length > 9 && q.log.every((l) => l.team) && again.passers().length > 0 && s.log.every((l) => l.box && l.team); localStorage.setItem(key, kept); }
    cc.nextSeason();
    out.next = s.year === 1 && s.phase === 'season' && s.games.length > 800;
    // a year later: the other one hosts the rivalry, and a home and home gets its return game
    out.turned = every.filter((r) => { const a = find(first, r), b = find(s.games, r); return a && b && a.home === b.away; }).length;
    const ser = first.filter((g) => g.series === 1); out.series = ser.length; out.back = ser.filter((g) => s.games.some((h) => h.series === 2 && h.home === g.away && h.away === g.home)).length;
    const mine = first.filter((g) => (g.home === s.schoolId || g.away === s.schoolId) && M.rivalryGame(g)); out.mine = mine.length; out.kept = (s.seasons[0].rivals || []).length;
    ui.screen = 'done'; window.__game.showCareer(ui);
    return out;
  });
  // one career: high school and college are the same player. CONTINUE goes to where he is, his high school years are on his page
  const one = await G(() => {
    const ui = window.__careerUI, v = window.__game.view, get = (k) => localStorage.getItem(`footballgame.${k}.v1`), hs0 = get('career'), co0 = get('college'), seed = ui.career.s.seed, out = {};
    ui.open(); out.start = ui.screen === 'start' && !!ui.now && ui.now.s.player.last === ui.career.player.last && !ui.spot('college', v) && ui.others.length === 0;
    ui.press('continue', v); out.college = window.__game.careerScreens === ui.college && ui.college.career.s.seed === JSON.parse(co0).seed;
    ui.college.screen = 'you'; ui.college.youPart = 2; out.years = !!ui.college.spot('highschool', v); ui.college.press('highschool', v); out.trophies = ui.screen === 'done' && window.__game.careerScreens === ui;
    ui.press('college', v); out.back = window.__game.careerScreens === ui.college;
    // a phone from before: a new high school career next to an older player's college save. Both are kept, as two careers
    const other = JSON.parse(hs0); Object.assign(other, { seed: 777, phase: 'season' }); other.player.first = 'SECOND';
    localStorage.setItem('footballgame.career.v1', JSON.stringify(other)); localStorage.removeItem('footballgame.careers.v1'); ui.open();
    out.split = ui.career.player.first === 'SECOND' && !ui.now && ui.others.length === 1 && get('college') === null;
    ui.press(`other-${seed | 0}`, v); out.swapped = get('college') === co0 && ui.now.s.seed === JSON.parse(co0).seed && ui.others.length === 1 && ui.others[0].hs.seed === 777;
    ui.press('continue', v); out.opened = window.__game.careerScreens === ui.college;
    // the exported save has both, and PAST CAREERS knows where he is
    ui.openHistory(); out.past = (ui.history.find((r) => r.id === seed) || {}).college?.id === JSON.parse(co0).schoolId;
    localStorage.removeItem('footballgame.careers.v1'); localStorage.setItem('footballgame.career.v1', hs0); localStorage.setItem('footballgame.college.v1', co0); ui.open(); out.same = get('career') === hs0 && get('college') === co0; ui.screen = 'done';
    return out;
  });
  check(Object.values(one).every(Boolean), `high school and college are one career (${JSON.stringify(one)})`);
  check(col.school === col.signed && col.scr === 'hub' && col.fbs12 && col.clash === 0, `GO TO COLLEGE: ${col.school}, every FBS school plays 12 games, no clashes (${col.role})`);
  check(col.phase === 'summary' && col.field === 12 && col.r1 === 4 && col.title === 1 && col.fcs === 1 && col.ccg === 10 && col.bowls >= 20 && col.seasons === 1 && col.saved,
    `a college season: 10 title games, a 12-team playoff (4 first-round games, byes for the top 4), ${col.bowls} bowls, saved`);
  check(!col.gone.length && col.late <= 3 && col.nd >= 8 && !col.cheap, `college rivalries: all ${col.rivals} yearly ones are played, ${col.late} moved to another week; Notre Dame has ${col.nd} big opponents${col.gone.length ? ` (missing: ${col.gone.join(', ')})` : ''}`);
  // the playoff at any size, and the bowls
  const post = await G(() => {
    const ui = window.__careerUI, M = window.__college, Q = window.__quicksim, byId = Object.fromEntries(window.__recruiting.COLLEGES.map((c) => [c.id, c])), out = [];
    ui.college.screen = 'plan'; window.__game.showCareer(ui.college);
    for (const size of [0, 2, 24]) {
      const cc = new M.CollegeCareer(M.loadCollege()), s = cc.s; ui.college.career = cc; s.phase = 'season';
      for (let i = 0; i < 9 && cc.size() !== size; i++) { ui.college.screen = 'plan'; ui.college.press('playoff+', window.__game.view); }
      let n = 0; while (s.phase === 'season' && n++ < 40) { const p = cc.prepareGame(); if (!p) break; if (p.kind !== 'none') Q.simToEnd(p.match, p.units); cc.finishGame(p); }
      const key = s.schoolId && cc.fcs ? 'fcsField' : 'field', bowls = s.games.filter((g) => g.bowl && !g.round), ids = bowls.flatMap((g) => [g.home, g.away]), rounds = s.games.filter((g) => g.round && !!g.fcs === cc.fcs);
      out.push({ size, field: s[key].length, games: rounds.length, champ: cc.champion, over: s.phase === 'summary', bowls: bowls.length, twice: ids.length - new Set(ids).size + ids.filter((id) => s.field.includes(id)).length, same: bowls.filter((g) => byId[g.home].conference === byId[g.away].conference).length, sites: bowls.every((g) => g.site && g.neutral) });
      ui.college.screen = 'paper'; ui.college.paperTab = 4; ui.college.render(document.getElementById('game').getContext('2d'), window.__game.view);
      cc.nextSeason();
    }
    window.__game.showCareer(ui); return out;
  });
  check(post.every((q) => q.field === q.size && q.games === Math.max(0, q.size - 1) && q.champ && q.over), `the playoff can have no teams, 2 or 24 (set on the options page): ${post.map((q) => `${q.size}: ${q.games} games`).join(', ')}, a champion every time`);
  check(post.every((q) => q.bowls >= 20 && !q.twice && q.same <= 4 && q.sites), `bowl games: ${post.map((q) => q.bowls).join(' / ')}, nobody plays two or a playoff as well, each in its own city`);
  check(col.lines, 'every college game has its box score, and your teammates get lines in a save from before');
  check(col.next, 'the next college season starts');
  check(col.turned >= col.rivals - 3 && col.back >= col.series * 0.8 && col.kept === col.mine, `...home and away turn around in ${col.turned} rivalries, ${col.back} of ${col.series} home and homes get their return game, and his ${col.mine} rivalry results are kept`);
  // a save from before recruiting (v1, mid senior year) is upgraded and caught up
  await G(() => {
    const s = JSON.parse(localStorage.getItem('footballgame.career.v1'));
    delete s.recruit; delete s.recruitFeed; s.v = 1; s.phase = 'season'; s.week = 6;
    s.player.awards = s.player.awards.filter((a) => !a.startsWith('SIGNED'));
    localStorage.setItem('footballgame.career.v1', JSON.stringify(s));
  });
  await page.reload();
  await G(() => { window.__game.onCareer(); });
  const mig = await G(() => { const ui = window.__careerUI, c = ui.career, s = JSON.parse(localStorage.getItem('footballgame.career.v1'));
    return c && { v: c.s.v, saved: s.v, stars: c.s.recruit.stars, watching: Object.values(c.s.recruit.interest).filter((x) => x >= 5).length, offers: c.s.recruit.offers.length }; });
  check(mig && mig.v === 2 && mig.saved === 2 && mig.stars >= 1 && mig.watching > 0, `an old (v1) save mid senior year gets recruiting caught up: ${mig && mig.stars} stars, ${mig && mig.offers} offers`);
  await G(() => { window.__game.showTitle(); });

  // 8. Landscape: turn the phone sideways; same game, not turned.
  // an iPhone with a notch and a home bar: the menus stay clear of them, text is in the middle of its button and never runs into other text
  for (const way of ['upright', 'sideways']) {
    const [width, height, inset] = PHONES[way], np = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true })).newPage();
    np.on('pageerror', (e) => errors.push(e.message));
    await np.goto(URL);
    await np.waitForFunction(() => window.__game);
    await notch(np, inset);
    await np.evaluate(watch);
    const n = await np.evaluate(() => {
      const g = window.__game, u = window.__careerUI, bad = [], see = (what) => window.__texts().forEach((t) => bad.push(`${what}: ${t}`));
      see('title'); u.open(); see('start'); if (u.screen === 'start') u.press('new', g.view); u.arch = 'dual'; see('create');
      u.create(); u.toHubForTest(); u.career.s.role = 'starter'; see('home');
      for (const s of ['you', 'team', 'recruiting', 'gameplan']) { u.screen = s; see(s); }
      u.screen = 'you'; u.youPart = 1; see('season'); u.youPart = 2; see('career'); u.screen = 'team'; u.teamPart = 1; see('team stats'); u.youPart = u.teamPart = 0;
      for (let i = 0; i < 5; i++) { u.screen = 'paper'; u.paperTab = i; see(`paper ${i}`); }
      // where the word is on the big button, in canvas pixels: what's left of it and right of it
      u.screen = 'hub'; const v = g.view, cv = document.getElementById('game'), c = cv.getContext('2d'), hd = cv.width / (v.before + v.w + v.after); window.__texts();
      const b = u.spot('play', v), w = Math.round((b.w - 14) * hd), h = Math.round((b.h - 10) * hd), d = c.getImageData(Math.round((b.x + 7 + v.before) * hd), Math.round((b.y + 5 + v.top) * hd), w, h).data;
      let x0 = w, x1 = -1, y0 = h, y1 = -1; for (let i = 0; i < w * h; i++) if (d[i * 4] < 90) { x0 = Math.min(x0, i % w); x1 = Math.max(x1, i % w); y0 = Math.min(y0, Math.floor(i / w)); y1 = Math.max(y1, Math.floor(i / w)); }
      const at = (x, y) => window.__toPage({ x, y }), G0 = u.spot('gear', v), N = u.spot('nav0', v), a = at(N.x, G0.y), e = at(G0.x + G0.w, N.y + N.h), t = u.spot('nav2', v);
      u.screen = 'you'; window.__texts();
      return { bad, off: [Math.abs(x0 - (w - 1 - x1)) / hd, Math.abs(y0 - (h - 1 - y1)) / hd], left: a.x, top: a.y, right: innerWidth - e.x, under: innerHeight - at(0, v.h - 4).y, tap: at(t.x + t.w / 2, t.y + t.h / 2), home: (u.screen = 'hub'), color: u.career.school.colors[0] };
    });
    await np.waitForFunction(() => window.__settled(), null, { polling: 20 });
    await np.touchscreen.tap(n.tap.x, n.tap.y);
    const hit = await np.waitForFunction(() => window.__careerUI.screen === 'you', null, { timeout: 2000 }).then(() => true, () => false);
    const bar = () => np.evaluate(() => document.querySelector('meta[name="theme-color"]').content.toLowerCase());
    const same = await np.waitForFunction((c) => document.querySelector('meta[name="theme-color"]').content.toLowerCase() === c.toLowerCase(), n.color, { timeout: 2000 }).then(() => true, () => false), seen = await bar(); // (the frame loop sets it)
    await np.screenshot({ path: `${OUT}/smoke-notch-${way}.png` });
    check(!n.bad.length, `iPhone ${way}: no text runs off the page or into other text${n.bad.length ? ` (${n.bad.slice(0, 3).join('; ')})` : ''}`);
    check(n.off.every((d) => d <= 1.2), `iPhone ${way}: PLAY is in the middle of its button (off by ${n.off.map((d) => d.toFixed(1)).join(', ')})`);
    check(hit && (way === 'upright' ? n.top <= 12 && n.under >= 30 : n.left >= 44 && n.right >= 14 && n.under >= 12), `iPhone ${way}: the home screen is clear of the notch and the home bar (left ${Math.round(n.left)}, right ${Math.round(n.right)}, top ${Math.round(n.top)}, bottom ${Math.round(n.under)}), and a touch lands where it should`);
    if (way === 'upright') check(same, `...and the bar with the clock has the school's colour on YOU (${seen})`);
    await np.context().close();
  }

  const lctx = await browser.newContext({ ...devices['Pixel 7 landscape'] });
  const lp = await lctx.newPage();
  lp.on('pageerror', (e) => errors.push(e.message));
  await lp.goto(URL);
  const lcdp = await lctx.newCDPSession(lp);
  const LG = (fn, arg) => lp.evaluate(fn, arg);
  const ltouch = async (type, pts) => { if (type === 'touchStart') await lp.waitForFunction(() => window.__settled(), null, { polling: 20 }); await lcdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts }); };
  const lscreen = (q) => LG((q) => window.__toPage(q), q);
  const lw = await LG(() => window.__game.view.landscape ? Math.round(window.__game.view.before + window.__game.view.w + window.__game.view.after) : 0);
  check(lw >= 320, `landscape: ${lw}x180 view (fills a ${(915/412).toFixed(2)}:1 phone) when the phone is sideways`);
  const ldone = await LG(() => { const g = window.__game; return g.menu.titleLayout(g.view).play; });
  const ld = await lscreen({ x: ldone.x + ldone.w / 2, y: ldone.y + ldone.h / 2 });
  await ltouch('touchStart', [ld]); await ltouch('touchEnd', []); // PLAY NOW
  const lpro = await LG(() => { const g = window.__game; return g.menu.levelLayout(g.view).pro; });
  const lpt = await lscreen({ x: lpro.x + lpro.w / 2, y: lpro.y + lpro.h / 2 });
  await ltouch('touchStart', [lpt]); await ltouch('touchEnd', []); // PRO
  const card = await LG(() => { const g = window.__game; const c = g.menu.layout(g.view).cards[2]; return { x: c.r.x + c.r.w / 2, y: c.r.y + c.r.h / 2, id: c.it.play.id }; });
  const cp = await lscreen(card);
  await ltouch('touchStart', [cp]); await ltouch('touchEnd', []);
  check(await LG((id) => !window.__game.menuOpen && window.__game.play.id === id, card.id), `landscape: picked ${card.id} from a 3-column playbook`);
  await LG(() => { const g = window.__game; g.match.offense = 'you'; g.match.drive.down = 1; g.mode = 'pull'; g.sim.forceCall = 'c4'; g.startHuddle(); g.pickPlay(g.play); });
  const a = await lscreen({ x: 160, y: 110 }), b = await lscreen({ x: 160, y: 140 });
  await ltouch('touchStart', [a]);
  for (let i = 1; i <= 8; i++) await ltouch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }]);
  await lp.screenshot({ path: `${OUT}/smoke-landscape.png` });
  await ltouch('touchEnd', []);
  await lp.waitForFunction(() => window.__game.sim.phase === 'air', null, { timeout: 2000 });
  await lp.waitForFunction(() => window.__game.screen === 'banner', null, { timeout: 10000 });
  check(await LG(() => !!window.__game.banner), `landscape: touch-drag throw resolves (${await LG(() => window.__game.banner.headline)})`);
  await lp.setViewportSize({ width: 412, height: 915 });
  await lp.waitForTimeout(200);
  check(await LG(() => { const r = document.getElementById('game').getBoundingClientRect(); return window.__game.view.landscape && r.height > r.width; }), 'turning the phone upright mid-game keeps the game sideways (the picture turns)');
  // a phone that can't keep up gets less to draw, a step at a time and only between plays; and the players are flat, clean colours
  const slow = await LG(() => {
    const g = window.__game, F = document.getElementById('field'), was = g.screen, out = [], step = (ms) => { g.screen = 'play'; for (let i = 0; i < 250; i++) window.__keepUp(ms); const during = F.width; g.screen = 'huddle'; window.__keepUp(ms); g.screen = was; out.push([g.stage.sparing, F.width, during]); };
    const from = F.width; let most = 0; for (const c of g.stage.cells) { const seen = new Set(c.d); if (seen.size > 1) most = Math.max(most, seen.size - 1); }
    step(4); step(20); step(20); step(20); step(20);
    return { from, out, most };
  });
  check(slow.most > 6 && slow.most <= 40, `players are drawn in flat colours (at most ${slow.most} in one player)`);
  const [fast, first, second, third, fourth] = slow.out;
  check(!fast[0] && fast[1] === slow.from && first[0] && first[1] === slow.from && second[1] < first[1] && second[2] === first[1] && third[1] < second[1] && fourth[1] === third[1], `a slow phone gets a coarser picture between plays (${slow.out.map((o) => o[1]).join(', ')} dots wide), a fast one doesn't`);
  await LG(() => { window.__game.showTitle(); });
  check(await LG(() => !window.__game.view.landscape && Math.abs(document.getElementById('game').width - 412 * devicePixelRatio) < 3), '...and the title screen is upright again, at the phone\'s own sharpness');
  }

  await browser.close();
  if (errors.length) throw new Error('page errors: ' + errors.join('; '));
  console.log('PART OK');
}

(process.env.PART ? smoke(process.env.PART) : everything()).catch((e) => { console.error('SMOKE FAIL:', e.message); process.exit(1); });
