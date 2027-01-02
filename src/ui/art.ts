// The things on the shelf: cups, medals, plaques, game balls and your framed jersey, drawn like the helmets (flat
// colours with an ink line). x is the middle, y the foot, h how high it is.
import { HD } from '../hd';
import { kitsFor } from '../sprites';
import { passer } from './portrait';
import { drawBody, POSES } from '../body';
import { Px } from '../px';
import { inkOn } from './kit';
import { write } from '../type';

type Ctx = CanvasRenderingContext2D;
const INK = '#0b0c12', GOLD = '#f4bd2b', GOLD_DARK = '#b87d14', WOOD = '#7a4526', WOOD_DARK = '#54301c', SHINE = 'rgba(255,255,255,0.45)';
/** Draws in a box 100 high with (0, 0) at its foot in the middle. */
function inBox(ctx: Ctx, x: number, y: number, h: number, draw: () => void): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(h / 100, h / 100); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 7; draw(); ctx.restore();
}
const shape = (ctx: Ctx, color: string, path: () => void) => { ctx.beginPath(); path(); ctx.closePath(); ctx.stroke(); ctx.fillStyle = color; ctx.fill(); };
const base = (ctx: Ctx, w: number, h: number) => { shape(ctx, WOOD, () => ctx.rect(-w / 2, -h, w, h)); ctx.fillStyle = WOOD_DARK; ctx.fillRect(-w / 2, -h * 0.4, w, h * 0.4); };

export function cup(ctx: Ctx, x: number, y: number, h: number): void {
  inBox(ctx, x, y, h, () => {
    ctx.lineWidth = 15; ctx.beginPath(); ctx.ellipse(0, -72, 42, 17, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = GOLD_DARK; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(0, -72, 42, 17, 0, 0, 7); ctx.stroke(); // the handles
    ctx.strokeStyle = INK; ctx.lineWidth = 7;
    base(ctx, 50, 16);
    shape(ctx, GOLD_DARK, () => { ctx.moveTo(-16, -16); ctx.lineTo(16, -16); ctx.lineTo(5, -26); ctx.lineTo(5, -42); ctx.lineTo(-5, -42); ctx.lineTo(-5, -26); });
    shape(ctx, GOLD, () => { ctx.moveTo(-30, -98); ctx.lineTo(30, -98); ctx.bezierCurveTo(30, -62, 18, -42, 0, -42); ctx.bezierCurveTo(-18, -42, -30, -62, -30, -98); });
    ctx.fillStyle = GOLD_DARK; ctx.beginPath(); ctx.moveTo(12, -95); ctx.lineTo(27, -95); ctx.bezierCurveTo(27, -64, 16, -46, 4, -45); ctx.bezierCurveTo(12, -58, 14, -76, 12, -95); ctx.fill();
    ctx.fillStyle = SHINE; ctx.fillRect(-21, -90, 6, 24);
  });
}
export function medal(ctx: Ctx, x: number, y: number, h: number, ribbon = '#d3354a'): void {
  inBox(ctx, x, y, h, () => {
    shape(ctx, ribbon, () => { ctx.moveTo(-26, -98); ctx.lineTo(-8, -98); ctx.lineTo(8, -52); ctx.lineTo(-8, -46); });
    shape(ctx, ribbon, () => { ctx.moveTo(26, -98); ctx.lineTo(8, -98); ctx.lineTo(-8, -52); ctx.lineTo(8, -46); });
    shape(ctx, GOLD, () => ctx.arc(0, -28, 25, 0, 7));
    ctx.fillStyle = GOLD_DARK; ctx.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? 6.5 : 15; ctx.lineTo(Math.cos(a) * q, -27 + Math.sin(a) * q); }
    ctx.fill();
  });
}
export function plaque(ctx: Ctx, x: number, y: number, h: number): void {
  inBox(ctx, x, y, h, () => {
    shape(ctx, WOOD, () => { ctx.moveTo(-36, -92); ctx.lineTo(36, -92); ctx.lineTo(36, -36); ctx.quadraticCurveTo(30, -10, 0, -3); ctx.quadraticCurveTo(-30, -10, -36, -36); });
    ctx.fillStyle = GOLD; ctx.fillRect(-25, -80, 50, 32);
    ctx.fillStyle = GOLD_DARK; for (const [i, w] of [34, 24, 30].entries()) ctx.fillRect(-w / 2, -74 + i * 8, w, 3.5);
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.ellipse(0, -30, 14, 8.5, 0, 0, 7); ctx.fill();
  });
}
/** A game ball lying on its side. */
export function ball(ctx: Ctx, x: number, y: number, h: number): void {
  inBox(ctx, x, y, h, () => {
    shape(ctx, '#a9542f', () => { ctx.moveTo(-84, -50); ctx.bezierCurveTo(-45, -112, 45, -112, 84, -50); ctx.bezierCurveTo(45, 12, -45, 12, -84, -50); });
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#7c3a20'; ctx.beginPath(); ctx.ellipse(0, 12, 80, 34, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#f2ede0'; ctx.fillRect(-58, -110, 9, 120); ctx.fillRect(49, -110, 9, 120);
    ctx.restore();
    ctx.fillRect(-26, -66, 52, 6); for (let i = -2; i <= 2; i++) ctx.fillRect(i * 11 - 2.5, -73, 5, 20);
  });
}
/** Your jersey in a frame, its number retired. */
export function framed(ctx: Ctx, x: number, y: number, h: number, colors: [string, string], no: number): void {
  inBox(ctx, x, y, h, () => {
    shape(ctx, WOOD, () => ctx.rect(-44, -98, 88, 98));
    ctx.fillStyle = '#e9e2d0'; ctx.fillRect(-36, -90, 72, 82);
    ctx.lineWidth = 5;
    shape(ctx, colors[0], () => { ctx.moveTo(-14, -80); ctx.lineTo(14, -80); ctx.lineTo(32, -66); ctx.lineTo(25, -48); ctx.lineTo(18, -52); ctx.lineTo(18, -16); ctx.lineTo(-18, -16); ctx.lineTo(-18, -52); ctx.lineTo(-25, -48); ctx.lineTo(-32, -66); });
  });
  write(ctx, `${no}`, x, y - h * 0.5, { size: h * 0.22, face: 'bold', align: 'center', color: inkOn(colors[0]) });
}
let gold: { c: HTMLCanvasElement; hd: number } | null = null;
/** Mr. Football: a passer cast in gold, on a wooden base. */
export function statue(ctx: Ctx, x: number, y: number, h: number): void {
  const k = (h * 0.84 * HD) / 78;
  if (!gold || gold.hd !== k) {
    const g = Object.assign(new Px(Math.ceil(110 * k), Math.ceil(112 * k)), { ox: Math.round(50 * k), oy: Math.round(96 * k) });
    const f = passer('STATUE', kitsFor(['#b9b9b9', '#e4e4e4'], ['#203060', '#ffffff']).home, 0, 'cock', 2.3);
    drawBody(g, f.look, POSES.cock, k, 2.3, 2.3, 'hold');
    for (let i = 0; i < g.d.length; i++) { const p = g.d[i]; if (!p) continue; const l = ((p & 255) * 0.5 + ((p >> 8) & 255) * 0.35 + ((p >> 16) & 255) * 0.15) / 255; g.d[i] = l < 0.24 ? 0xff120c0b : l < 0.52 ? 0xff147db8 : l < 0.8 ? 0xff2bbdf4 : 0xff8ae3ff; }
    const c = document.createElement('canvas'); c.width = g.w; c.height = g.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(g.d.buffer as ArrayBuffer), g.w, g.h), 0, 0);
    gold = { c, hd: k };
  }
  inBox(ctx, x, y, h, () => base(ctx, 58, 14));
  ctx.drawImage(gold.c, x - Math.round(50 * k) / HD, y - h * 0.14 - Math.round(96 * k) / HD, gold.c.width / HD, gold.c.height / HD);
}
