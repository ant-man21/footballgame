// A small software pixel buffer. The whole field view is drawn with it in memory and goes to the screen in
// one piece, so a frame costs the same whether or not the camera moves (hundreds of canvas calls a frame
// made phones stutter). Players are capsules and ovals in three tones (lit, base, shade) with a dark
// outline, the way the volleyball game draws its people.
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

const edge: number[] = []; // (outline() reuses it)

export class Px {
  /** Everything is drawn around (ox, oy), zoom times life size. */
  zoom = 1;
  ox = 0;
  oy = 0;
  // the part that has been drawn on, so clearing and outlining skip the rest
  x0 = 1e9;
  y0 = 1e9;
  x1 = -1;
  y1 = -1;

  constructor(readonly w: number, readonly h: number, readonly d = new Uint32Array(w * h)) {}

  clear(): void {
    for (let y = Math.max(0, this.y0); y <= Math.min(this.h - 1, this.y1); y++) {
      const o = y * this.w;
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

  zx(x: number): number { return this.ox + (x - this.ox) * this.zoom; }
  zy(y: number): number { return this.oy + (y - this.oy) * this.zoom; }

  /** One dot, in buffer pixels. */
  dot(x: number, y: number, c: number): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.d[y * this.w + x] = c;
    this.touch(x, y, x, y);
  }

  /** One dot, only where something is drawn already (paint on a shirt stays on the shirt). */
  over(x: number, y: number, c: number): void { if (x >= 0 && y >= 0 && x < this.w && y < this.h && this.d[y * this.w + x]) this.d[y * this.w + x] = c; }

  rect(x: number, y: number, w: number, h: number, c: number): void {
    x = this.zx(x); y = this.zy(y);
    w = Math.max(1, w * this.zoom); h = Math.max(1, h * this.zoom);
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    if (x1 <= x0 || y1 <= y0) return;
    for (let j = y0; j < y1; j++) { const o = j * this.w; this.d.fill(c, o + x0, o + x1); }
    this.touch(x0, y0, x1 - 1, y1 - 1);
  }

  oval(cx: number, cy: number, rx: number, ry: number, t: Tone): void {
    cx = this.zx(cx); cy = this.zy(cy); rx *= this.zoom; ry *= this.zoom;
    const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(this.w - 1, Math.floor(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(this.h - 1, Math.floor(cy + ry));
    for (let y = y0; y <= y1; y++) {
      const v = (y + 0.5 - cy) / ry, o = y * this.w;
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
      const o = y * this.w;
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
    const { d, w: stride } = this, add = edge;
    add.length = 0;
    const x0 = Math.max(1, this.x0 - 1), x1 = Math.min(this.w - 2, this.x1 + 1);
    const y0 = Math.max(1, this.y0 - 1), y1 = Math.min(this.h - 2, this.y1 + 1);
    for (let y = y0; y <= y1; y++) {
      const o = y * stride;
      for (let x = x0; x <= x1; x++) {
        const i = o + x;
        if (!d[i] && (d[i - 1] || d[i + 1] || d[i - stride] || d[i + stride])) add.push(i);
      }
    }
    for (const i of add) d[i] = c;
    this.touch(x0, y0, x1, y1);
  }

  /** Lays a colour over a rectangle, a = 0 (nothing) to 1 (solid). Whole dots. */
  mix(x: number, y: number, w: number, h: number, c: number, a: number): void {
    const x0 = Math.max(0, x), x1 = Math.min(this.w, x + w), y1 = Math.min(this.h, y + h), k = Math.round(a * 256), q = 256 - k;
    if (x1 <= x0 || k <= 0) return;
    const d = this.d, r = (c & 255) * k, g = ((c >> 8) & 255) * k, b = ((c >> 16) & 255) * k;
    for (let j = Math.max(0, y); j < y1; j++) {
      for (let i = j * this.w + x0, e = j * this.w + x1; i < e; i++) {
        const o = d[i];
        d[i] = (0xff000000 | ((((o >> 16) & 255) * q + b) >> 8) << 16 | ((((o >> 8) & 255) * q + g) >> 8) << 8 | ((o & 255) * q + r) >> 8) >>> 0;
      }
    }
  }

  /** Puts a picture's drawn part here, its (ox, oy) at (x, y). Empty dots let what's behind show. */
  stamp(src: Px, x: number, y: number): void {
    const X = x - src.ox, Y = y - src.oy, d = this.d, f = src.d;
    const x0 = Math.max(0, src.x0, -X), x1 = Math.min(src.w - 1, src.x1, this.w - 1 - X), y1 = Math.min(src.h - 1, src.y1, this.h - 1 - Y);
    for (let j = Math.max(0, src.y0, -Y); j <= y1; j++) {
      let o = (j + Y) * this.w + X + x0;
      for (let i = j * src.w + x0, e = j * src.w + x1; i <= e; i++, o++) { const c = f[i]; if (c) d[o] = c; }
    }
  }

  /** Puts a picture here m times its size with its top left at (x, y), only down to row `bottom`. */
  scaled(src: Px, x: number, y: number, m: number, bottom = this.h): void {
    if (src.x1 < 0) return;
    const x0 = Math.max(0, x, x + Math.floor(src.x0 * m)), x1 = Math.min(this.w, x + Math.round(src.w * m), x + Math.ceil((src.x1 + 1) * m));
    const y0 = Math.max(0, y, y + Math.floor(src.y0 * m)), y1 = Math.min(this.h, bottom, y + Math.round(src.h * m), y + Math.ceil((src.y1 + 1) * m));
    const step = Math.round(65536 / m), from = Math.round((x0 - x + 0.5) * step), d = this.d, f = src.d, n = x1 - x0;
    for (let j = y0; j < y1; j++) {
      const row = Math.min(src.h - 1, Math.floor((j - y + 0.5) / m)) * src.w, o = j * this.w + x0;
      for (let i = 0, q = from; i < n; i++, q += step) { const c = f[row + (q >>> 16)]; if (c !== 0) d[o + i] = c; }
    }
  }

  /** Fills a four-sided shape with no dents: x, y of each corner in turn. */
  quad(p: number[], c: number): void {
    const y0 = Math.max(0, Math.ceil(Math.min(p[1], p[3], p[5], p[7]))), y1 = Math.min(this.h - 1, Math.floor(Math.max(p[1], p[3], p[5], p[7])));
    const [ax, ay, bx, by, cx, cy, dx, dy] = p;
    let a = 0, b = 0;
    const side = (x0: number, m: number, x1: number, n: number, y: number) => {
      if (m === n ? m !== y : y < Math.min(m, n) || y > Math.max(m, n)) return;
      const x = m === n ? x1 : x0 + ((x1 - x0) * (y - m)) / (n - m);
      if (x < a) a = x;
      if (x > b) b = x;
      if (m === n) { if (x0 < a) a = x0; if (x0 > b) b = x0; }
    };
    for (let y = y0; y <= y1; y++) {
      a = 1e9; b = -1e9;
      side(ax, ay, bx, by, y); side(bx, by, cx, cy, y); side(cx, cy, dx, dy, y); side(dx, dy, ax, ay, y);
      const l = Math.max(0, Math.round(a)), r = Math.min(this.w, Math.round(b) + 1);
      if (r > l) this.d.fill(c, y * this.w + l, y * this.w + r);
    }
  }
}
