import * as quicksim from './career/quicksim';
import * as recruiting from './career/recruiting';
import * as scriptMod from './career/script';
import * as collegeMod from './career/college';
import { decide, planFor, wantsTimeout } from './coach';
import { CpuQb, callPlay, onsideCall, readReceiver, twoPointCall } from './cpu';
import { Game, SIM_DEF } from './game';
import * as highlights from './highlights';
import { HD, setHD } from './hd';
import { PLAYS } from './playbook/plays';
import { loadType } from './type';
import { CareerScreens } from './ui/career';
import { watchForUpdates } from './update';
import { bar } from './ui/kit';
import { landscapePage, landscapeView, portraitView } from './view';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const game = new Game();
(window as unknown as { __game: Game }).__game = game; // handles for automated tests
(window as unknown as { __plays: typeof PLAYS }).__plays = PLAYS;
(window as unknown as { __cpu: unknown }).__cpu = { readReceiver, twoPointCall, onsideCall, callPlay, CpuQb, planFor, decide, wantsTimeout };
(window as unknown as { __quicksim: unknown }).__quicksim = quicksim;
(window as unknown as { __highlights: unknown }).__highlights = highlights;
(window as unknown as { __college: unknown }).__college = collegeMod;
(window as unknown as { __script: unknown }).__script = scriptMod;
(window as unknown as { __recruiting: unknown }).__recruiting = recruiting;
(window as unknown as { __simDef: unknown }).__simDef = SIM_DEF;
const careerScreens = new CareerScreens(game);
game.onCareer = () => careerScreens.open();
(window as unknown as { __careerUI: CareerScreens }).__careerUI = careerScreens;

const box = document.getElementById('screen')!, safe = document.getElementById('safe')!;
const field = document.getElementById('field') as HTMLCanvasElement; // the play itself, under the HUD
game.fieldCtx = field.getContext('2d', { alpha: false });
const ART = 1266; // about how many art dots the long side of the screen is; each is a whole number of screen pixels
/**
 * A phone that can't keep up gets less to do, a step at a time and only between plays: first most players are drawn
 * anew every second frame, then the dots get bigger. `load` = ms of work a frame lately, during plays.
 */
let ease = 0, load = 0, seen = 0;
const TOO_MUCH = 11.5;
function keepUp(work: number): void {
  if (game.screen === 'play') { load += (work - load) / Math.min(++seen, 120); return; }
  if (game.screen !== 'huddle' || seen < 200) return;
  seen = 0;
  if (load < TOO_MUCH || ease >= 3) return;
  game.stage.sparing = ++ease > 0;
  if (ease > 1) fit();
}
(window as unknown as { __keepUp: unknown }).__keepUp = keepUp;

/** The picture is turned a quarter: a game on a phone held upright. */
let turned = false;
/** The screen as it was measured last, and until when the picture is dark because the phone is being turned. */
let iw = 0, ih = 0, dark = 0;

/**
 * How big the screen is. (Safari zooms the page out for a moment when something is wider than the screen, as when the
 * phone is turned, and then says the screen is that big: count it at the page's real size.)
 */
function measure(): { w: number; h: number } {
  const v = window.visualViewport, z = v?.scale ?? 1;
  return v && Math.abs(z - 1) > 0.01 ? { w: Math.round(v.width * z), h: Math.round(v.height * z) } : { w: window.innerWidth, h: window.innerHeight };
}

/**
 * Menus and the career follow the phone, upright or sideways. A game is always sideways: on a phone held
 * upright the picture is turned, so turning the phone fills the screen even with its rotation locked.
 */
function fit(): void {
  ({ w: iw, h: ih } = measure());
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
  turned = game.sideways && ih > iw && navigator.maxTouchPoints > 0;
  const w = turned ? ih : iw, h = turned ? iw : ih, pad = getComputedStyle(safe), px = (s: string) => parseFloat(s) || 0;
  const inset = turned // the top of the phone is at the left of the picture
    ? { left: px(pad.paddingTop) / w, right: px(pad.paddingBottom) / w, bottom: px(pad.paddingLeft) / h, top: 0 }
    : { left: px(pad.paddingLeft) / w, right: px(pad.paddingRight) / w, bottom: px(pad.paddingBottom) / h, top: px(pad.paddingTop) / h };
  if (!turned && w > h) { // an iPhone keeps the same room on both sides, but the notch is only on one; the other just has round corners
    const way = (window as unknown as { orientation?: number }).orientation ?? window.screen.orientation?.angle ?? 0, round = (game.sideways ? 22 : 16) / w;
    if (way === 90) inset.right = Math.min(inset.right, round); else if (way === -90 || way === 270) inset.left = Math.min(inset.left, round);
  }
  const v = game.sideways ? landscapeView(w / h, inset) : w > h ? landscapePage(w / h, inset) : portraitView(w / h, inset);
  const all = v.h + v.top + v.below, wide = v.w + v.before + v.after, scale = Math.min(w / wide, h / all);
  const cover = (size: number, room: number) => (room - size < 5 ? room : Math.floor(size)), cw = cover(wide * scale, w), ch = cover(all * scale, h); // (no dark line along the edge for a pixel or two)
  if (JSON.stringify(v) !== JSON.stringify(game.view)) game.setView(v); // (only a real change lets go of a finger that's down)
  const dpr = window.devicePixelRatio || 1, own = (cw * dpr) / wide; // the screen's own pixels per logical pixel; a game's HUD is redrawn every frame: two thirds are plenty
  const pw = Math.round(wide * (game.sideways ? Math.min(own, Math.max(3, own * 0.67)) : Math.min(own, 8)));
  setHD(pw / wide);
  const ph = Math.round(all * HD);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  box.style.width = canvas.style.width = `${cw}px`;
  box.style.height = canvas.style.height = `${ch}px`;
  box.style.transform = turned ? 'rotate(90deg)' : '';
  box.style.left = `${Math.round((iw - cw) / 2)}px`; // (the middle of the screen, turned or not)
  box.style.top = `${Math.round((ih - ch) / 2)}px`;
  ctx.imageSmoothingEnabled = false;
  const dot = Math.max(1, Math.round((Math.max(cw, ch) * dpr) / ART)) + Math.max(0, ease - 1); // screen pixels per art dot
  const fw = Math.ceil((cw * dpr) / dot), fh = Math.ceil((ch * dpr) / dot);
  if (field.width !== fw || field.height !== fh) { field.width = fw; field.height = fh; }
  field.style.width = `${(fw * dot) / dpr}px`;
  field.style.height = `${(fh * dot) / dpr}px`;
  game.stage.size(fw, fh, (dot / dpr) * (wide / cw));
}
fit();
game.onTurn = fit;
/**
 * The phone was turned, or the window changed. An iPhone tells about it before it knows the new size and the new notch,
 * so it's measured again a few times (and `frame` keeps an eye on it). During a game the picture was already sideways
 * and the phone now spins it once more: it stays dark, and the game waits, until that's over.
 */
const TURN = 380; // ms
function resized(): void {
  const { w, h } = measure();
  if (game.sideways && iw > ih !== w > h) { dark = performance.now() + TURN; box.style.transition = 'none'; box.style.opacity = '0'; }
  fit();
}
function again(): void { resized(); for (const ms of [100, 300, 700, 1500]) setTimeout(resized, ms); }
window.addEventListener('resize', again);
window.addEventListener('orientationchange', again);
window.visualViewport?.addEventListener('resize', resized);

function toLogical(e: PointerEvent) {
  const r = canvas.getBoundingClientRect(), v = game.view;
  if (turned) return { x: ((e.clientY - r.top) / r.height) * v.w, y: ((r.right - e.clientX) / r.width) * v.h };
  return { x: ((e.clientX - r.left) / r.width) * (v.w + v.before + v.after) - v.before, y: ((e.clientY - r.top) / r.height) * (v.h + v.top + v.below) - v.top };
}
/** Tests: where a logical point is on the page. */
(window as unknown as { __toPage: unknown }).__toPage = (p: { x: number; y: number }) => {
  const r = canvas.getBoundingClientRect(), v = game.view;
  return turned ? { x: r.right - (p.y / v.h) * r.width, y: r.top + (p.x / v.w) * r.height } : { x: r.left + ((p.x + v.before) / (v.w + v.before + v.after)) * r.width, y: r.top + ((p.y + v.top) / (v.h + v.top + v.below)) * r.height };
};

/**
 * One touch does one thing. When a touch has changed the page, another one on
 * the same spot right after it is the rest of a double tap; when the page
 * changed by itself, any touch right after it was meant for the page before.
 * Such a touch is dropped, unless the finger slides (a throw is never half a
 * double tap) or stays down until the moment (SETTLE, ms) is over. The moment starts when the new page is on the
 * screen: some take a while to paint, and the phone hands us a touch late then.
 */
const SETTLE = 350, SAME = 50;
type Spot = { x: number; y: number };
let pageSeen: string | null = null, pageAt = Infinity, pageBy: Spot | null = null, held: { from: Spot; to: Spot; page: Spot; at: number; frames: number } | null = null;
/** Looks whether the page has changed (by: where the touch that may have done it is, in page pixels); true once it's been there for a moment. */
function settled(by: Spot | null = null, now = performance.now()): boolean {
  const k = game.page;
  if (k !== pageSeen) { pageSeen = k; pageAt = Infinity; pageBy = by; } // (frame() says when it's drawn)
  return k === null || now - pageAt >= SETTLE;
}
const tooSoon = (e: PointerEvent): boolean => !settled(null, e.timeStamp) && (!pageBy || Math.hypot(e.clientX - pageBy.x, e.clientY - pageBy.y) < SAME);
(window as unknown as { __settled: unknown }).__settled = () => settled(); // tests

/** The touch that had to wait counts after all. */
function letGo(): void { const h = held!; held = null; game.pointerDown(h.from); game.pointerMove(h.to); }

let activePointer: number | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (activePointer !== null) return; // ignore extra fingers
  activePointer = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
  const p = toLogical(e);
  if (tooSoon(e)) { held = { from: p, to: p, page: { x: e.clientX, y: e.clientY }, at: e.timeStamp, frames: 0 }; return; }
  game.pointerDown(p);
  settled({ x: e.clientX, y: e.clientY });
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activePointer) return;
  if (!held) { game.pointerMove(toLogical(e)); return; }
  held.to = toLogical(e);
  if (Math.hypot(e.clientX - held.page.x, e.clientY - held.page.y) > 24) letGo();
});
const end = (e: PointerEvent) => {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  if (held) { held = null; return; }
  game.pointerUp(e.type === 'pointercancel' && game.onBook ? { x: -1e4, y: -1e4 } : toLogical(e)); // (the phone took the touch away: that presses nothing)
  settled({ x: e.clientX, y: e.clientY });
  const after = game.afterTap; // e.g. EXPORT SAVE: the clipboard needs the finger lifting
  game.afterTap = null;
  if (after && e.type === 'pointerup') after();
};
canvas.addEventListener('pointerup', end);
canvas.addEventListener('pointercancel', end);
document.addEventListener('contextmenu', (e) => e.preventDefault());

/** The strip with the clock and the battery is the phone's own, above our screen: it takes the colour the page starts with. */
const themeColor = document.querySelector('meta[name="theme-color"]')!;
function statusBar(): void {
  const c = game.sideways ? '#141a35' : bar.color;
  if (themeColor.getAttribute('content') === c) return;
  themeColor.setAttribute('content', c);
  document.documentElement.style.background = document.body.style.background = c;
}

let last = performance.now();
function frame(now: number) {
  const gap = now - last, dt = Math.min(0.05, gap / 1000), start = performance.now();
  last = now;
  const m = measure();
  if (m.w !== iw || m.h !== ih) resized();
  if (dark) {
    if (performance.now() < dark) { requestAnimationFrame(frame); return; }
    dark = 0;
    box.style.transition = 'opacity 0.18s';
    box.style.opacity = '1';
  }
  if (held && settled() && performance.now() - held.at > 200 && held.frames++ > 1) letGo(); // (a frame or two more: on a busy phone we hear late that the finger is gone)
  const steps = Math.ceil(dt / 0.018); // (a phone at 30 frames a second takes two steps a frame: the play goes the same as at 60)
  for (let i = 0; i < steps; i++) game.update(dt / steps);
  ctx.setTransform(HD, 0, 0, HD, game.view.before * HD, game.view.top * HD);
  ctx.imageSmoothingEnabled = false;
  game.render(ctx);
  settled();
  if (pageAt === Infinity) pageAt = performance.now();
  statusBar();
  const work = performance.now() - start;
  game.log.tick(game, gap, work);
  game.photos.tick(game);
  keepUp(work);
  requestAnimationFrame(frame);
}
void loadType().then(() => requestAnimationFrame(frame));

// a newer deploy reloads the app, but only on a menu (the title or the career screens), never mid-game
watchForUpdates(() => game.screen === 'title' || (game.screen === 'career' && !game.rosterView));
