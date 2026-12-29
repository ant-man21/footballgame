// A small software pixel buffer for the players and the crowd: capsules and ovals in three
// tones (lit, base, shade) with a dark outline, the way the volleyball game draws its people.
import { shade as mix } from './sprites';
import { clamp } from './util';

/** Lit, base and shaded versions of a colour, packed for an ImageData. */
export type Tone = readonly [number, number, number];

const packed = new Map<string, number>();
/** '#rrggbb' as the little-endian ABGR an ImageData holds. */
export function pack(hex: string): number {
  let v = packed.get(hex);
  if (v === undefined) {
    const n = parseInt(hex.slice(1), 16);
    v = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
    packed.set(hex, v);
  }
  return v;
}

const shades = new Map<string, Map<number, string>>();
/** Darker (f < 0) or lighter (f > 0), remembered. */
export function shade(c: string, f: number): string {
  if (!f) return c;
  let m = shades.get(c);
  if (!m) shades.set(c, (m = new Map()));
  let v = m.get(f);
  if (!v) m.set(f, (v = mix(c, f)));
  return v;
}

const tones = new Map<string, Map<number, Tone>>();
/** k: how strong the light is (1 = normal). */
export function tone(c: string, k = 1): Tone {
  let m = tones.get(c);
  if (!m) tones.set(c, (m = new Map()));
  let v = m.get(k);
  if (!v) m.set(k, (v = [pack(shade(c, 0.24 * k)), pack(c), pack(shade(c, -0.24 * k))]));
  return v;
}

export const canvasOf = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

/** Many small pictures in one canvas, so a frame's worth of players goes to the screen in one upload. */
export class Sheet {
  readonly canvas: HTMLCanvasElement;
  readonly cells: Px[] = [];
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  constructor(readonly size: number, readonly cols: number, rows: number) {
    this.canvas = canvasOf(size * cols, size * rows);
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.img = this.ctx.createImageData(this.canvas.width, this.canvas.height);
    const d = new Uint32Array(this.img.data.buffer);
    for (let i = 0; i < cols * rows; i++) {
      this.cells.push(new Px(size, size, d, this.canvas.width, Math.floor(i / cols) * size * this.canvas.width + (i % cols) * size));
    }
  }
  upload(): void { this.ctx.putImageData(this.img, 0, 0); }
  draw(ctx: CanvasRenderingContext2D, i: number, x: number, y: number): void {
    const s = this.size;
    ctx.drawImage(this.canvas, (i % this.cols) * s, Math.floor(i / this.cols) * s, s, s, x, y, s, s);
  }
}

export class Px {
  /** Everything is drawn around (ox, oy), zoom times life size. */
  zoom = 1;
  ox = 0;
  oy = 0;
  // the part that has been drawn on, so clearing and outlining skip the rest
  private x0 = 1e9;
  private y0 = 1e9;
  private x1 = -1;
  private y1 = -1;

  constructor(readonly w: number, readonly h: number, readonly d = new Uint32Array(w * h), readonly stride = w, readonly off = 0) {}

  clear(): void {
    for (let y = Math.max(0, this.y0); y <= Math.min(this.h - 1, this.y1); y++) {
      const o = this.off + y * this.stride;
      this.d.fill(0, o + Math.max(0, this.x0), o + Math.min(this.w - 1, this.x1) + 1);
    }
    this.x0 = this.y0 = 1e9;
    this.x1 = this.y1 = -1;
  }

  private touch(x0: number, y0: number, x1: number, y1: number): void {
    if (x0 < this.x0) this.x0 = x0;
    if (y0 < this.y0) this.y0 = y0;
    if (x1 > this.x1) this.x1 = x1;
    if (y1 > this.y1) this.y1 = y1;
  }

  /** The buffer as its own canvas (for pictures drawn once). */
  bake(): HTMLCanvasElement {
    const c = canvasOf(this.w, this.h), g = c.getContext('2d')!, img = g.createImageData(this.w, this.h);
    new Uint32Array(img.data.buffer).set(this.d);
    g.putImageData(img, 0, 0);
    return c;
  }

  zx(x: number): number { return this.ox + (x - this.ox) * this.zoom; }
  zy(y: number): number { return this.oy + (y - this.oy) * this.zoom; }

  /** One dot, in buffer pixels. */
  dot(x: number, y: number, c: number): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.d[this.off + y * this.stride + x] = c;
    this.touch(x, y, x, y);
  }

  rect(x: number, y: number, w: number, h: number, c: number): void {
    x = this.zx(x); y = this.zy(y);
    w = Math.max(1, w * this.zoom); h = Math.max(1, h * this.zoom);
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    if (x1 <= x0 || y1 <= y0) return;
    for (let j = y0; j < y1; j++) { const o = this.off + j * this.stride; this.d.fill(c, o + x0, o + x1); }
    this.touch(x0, y0, x1 - 1, y1 - 1);
  }

  oval(cx: number, cy: number, rx: number, ry: number, t: Tone): void {
    cx = this.zx(cx); cy = this.zy(cy); rx *= this.zoom; ry *= this.zoom;
    const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(this.w - 1, Math.floor(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(this.h - 1, Math.floor(cy + ry));
    for (let y = y0; y <= y1; y++) {
      const v = (y + 0.5 - cy) / ry, o = this.off + y * this.stride;
      for (let x = x0; x <= x1; x++) {
        const u = (x + 0.5 - cx) / rx;
        if (u * u + v * v > 1) continue;
        const l = -u * 0.45 - v * 0.8;
        this.d[o + x] = l > 0.45 ? t[0] : l < -0.35 ? t[2] : t[1];
      }
    }
    this.touch(x0, y0, x1, y1);
  }

  /** A capsule from one point to another, r0 thick at the start and r1 at the end. */
  limb(ax: number, ay: number, bx: number, by: number, r0: number, r1: number, t: Tone): void {
    ax = this.zx(ax); ay = this.zy(ay); bx = this.zx(bx); by = this.zy(by);
    r0 = Math.max(0.7, r0 * this.zoom); r1 = Math.max(0.7, r1 * this.zoom);
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, R = Math.max(r0, r1);
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - R)), x1 = Math.min(this.w - 1, Math.floor(Math.max(ax, bx) + R));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - R)), y1 = Math.min(this.h - 1, Math.floor(Math.max(ay, by) + R));
    for (let y = y0; y <= y1; y++) {
      const o = this.off + y * this.stride;
      for (let x = x0; x <= x1; x++) {
        const k = clamp(((x - ax) * dx + (y - ay) * dy) / L, 0, 1);
        const u = x - (ax + dx * k), v = y - (ay + dy * k), r = r0 + (r1 - r0) * k;
        if (u * u + v * v > r * r) continue;
        const l = (-u * 0.55 - v * 0.75) / r;
        this.d[o + x] = l > 0.42 ? t[0] : l < -0.3 ? t[2] : t[1];
      }
    }
    this.touch(x0, y0, x1, y1);
  }

  /** A one-dot edge around everything drawn so far. */
  outline(c: number): void {
    const { d, stride } = this, add: number[] = [];
    const x0 = Math.max(1, this.x0 - 1), x1 = Math.min(this.w - 2, this.x1 + 1);
    const y0 = Math.max(1, this.y0 - 1), y1 = Math.min(this.h - 2, this.y1 + 1);
    for (let y = y0; y <= y1; y++) {
      const o = this.off + y * stride;
      for (let x = x0; x <= x1; x++) {
        const i = o + x;
        if (!d[i] && (d[i - 1] || d[i + 1] || d[i - stride] || d[i + stride])) add.push(i);
      }
    }
    for (const i of add) d[i] = c;
    this.touch(x0, y0, x1, y1);
  }
}
