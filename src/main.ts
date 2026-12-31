import * as quicksim from './career/quicksim';
import * as recruiting from './career/recruiting';
import * as collegeMod from './career/college';
import { CpuQb, callPlay, onsideCall, readReceiver, twoPointCall } from './cpu';
import { Game, SIM_DEF } from './game';
import * as highlights from './highlights';
import { HD } from './hd';
import { PLAYS } from './playbook/plays';
import { CareerScreens } from './ui/career';
import { watchForUpdates } from './update';
import { landscapeView, portraitView } from './view';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const game = new Game();
(window as unknown as { __game: Game }).__game = game; // handles for automated tests
(window as unknown as { __plays: typeof PLAYS }).__plays = PLAYS;
(window as unknown as { __cpu: unknown }).__cpu = { readReceiver, twoPointCall, onsideCall, callPlay, CpuQb };
(window as unknown as { __quicksim: unknown }).__quicksim = quicksim;
(window as unknown as { __highlights: unknown }).__highlights = highlights;
(window as unknown as { __college: unknown }).__college = collegeMod;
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
    ? { left: px(pad.paddingTop) / w, right: px(pad.paddingBottom) / w, bottom: px(pad.paddingLeft) / h }
    : { left: px(pad.paddingLeft) / w, right: px(pad.paddingRight) / w, bottom: px(pad.paddingBottom) / h };
  const v = game.sideways || w > h ? landscapeView(w / h, inset) : portraitView(w / h);
  const all = v.h + v.top + v.below, scale = Math.min(w / v.w, h / all), cw = Math.floor(v.w * scale), ch = Math.floor(all * scale);
  if (JSON.stringify(v) !== JSON.stringify(game.view)) game.setView(v); // (only a real change lets go of a finger that's down)
  if (canvas.width !== v.w * HD || canvas.height !== all * HD) {
    canvas.width = v.w * HD; // HD: a finer pixel grid; everything draws in logical pixels
    canvas.height = all * HD;
  }
  box.style.width = canvas.style.width = `${cw}px`;
  box.style.height = canvas.style.height = `${ch}px`;
  box.style.transform = turned ? 'rotate(90deg)' : '';
  box.style.left = `${Math.round((iw - cw) / 2)}px`; // (the middle of the screen, turned or not)
  box.style.top = `${Math.round((ih - ch) / 2)}px`;
  ctx.imageSmoothingEnabled = false;
  const dpr = window.devicePixelRatio || 1, dot = Math.max(1, Math.round((Math.max(cw, ch) * dpr) / ART)) + Math.max(0, ease - 1); // screen pixels per art dot
  const fw = Math.ceil((cw * dpr) / dot), fh = Math.ceil((ch * dpr) / dot);
  if (field.width !== fw || field.height !== fh) { field.width = fw; field.height = fh; }
  field.style.width = `${(fw * dot) / dpr}px`;
  field.style.height = `${(fh * dot) / dpr}px`;
  game.stage.size(fw, fh, (dot / dpr) * (v.w / cw));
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
  return { x: ((e.clientX - r.left) / r.width) * v.w, y: ((e.clientY - r.top) / r.height) * (v.h + v.top + v.below) - v.top };
}
/** Tests: where a logical point is on the page. */
(window as unknown as { __toPage: unknown }).__toPage = (p: { x: number; y: number }) => {
  const r = canvas.getBoundingClientRect(), v = game.view;
  return turned ? { x: r.right - (p.y / v.h) * r.width, y: r.top + (p.x / v.w) * r.height } : { x: r.left + (p.x / v.w) * r.width, y: r.top + ((p.y + v.top) / (v.h + v.top + v.below)) * r.height };
};

let activePointer: number | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (activePointer !== null) return; // ignore extra fingers
  activePointer = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  game.pointerDown(toLogical(e));
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === activePointer) game.pointerMove(toLogical(e));
});
const end = (e: PointerEvent) => {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  game.pointerUp(toLogical(e));
  const after = game.afterTap; // e.g. EXPORT SAVE: the clipboard needs the finger lifting
  game.afterTap = null;
  if (after && e.type === 'pointerup') after();
};
canvas.addEventListener('pointerup', end);
canvas.addEventListener('pointercancel', end);
document.addEventListener('contextmenu', (e) => e.preventDefault());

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
  const steps = Math.ceil(dt / 0.018); // (a phone at 30 frames a second takes two steps a frame: the play goes the same as at 60)
  for (let i = 0; i < steps; i++) game.update(dt / steps);
  ctx.setTransform(HD, 0, 0, HD, 0, game.view.top * HD);
  ctx.imageSmoothingEnabled = false;
  game.render(ctx);
  const work = performance.now() - start;
  game.log.tick(game, gap, work);
  keepUp(work);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// a newer deploy reloads the app, but only on a menu (the title or the career screens), never mid-game
watchForUpdates(() => game.screen === 'title' || (game.screen === 'career' && !game.rosterView));
