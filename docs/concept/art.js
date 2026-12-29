// Concept art: the football game drawn like the beach volleyball game. Small pixel people with
// plain faces, seen from the sideline and a little above. Everything is drawn in code.
// Nothing here is wired into the game.
const TAU = Math.PI * 2, INK = '#1f1a3a';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const rng = (seed) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
const FONT = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110', D: '11110100011000110001100011000111110',
  E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000', G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110', J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001', O: '01110100011000110001100011000101110', P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110', V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111', 0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110',
  2: '01110100010000100010001000100011111', 3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110', 9: '01110100011000101111000010001001100',
  '!': '00100001000010000100001000000000100', '&': '01100100101010001000101011001001101', ':': '00000001000010000000001000010000000', ' ': '0'.repeat(35),
};

// ---------- a pixel buffer, as in the volleyball game (px.ts) ----------
const packed = new Map(), shades = new Map();
const col = (h) => { let v = packed.get(h); if (v === undefined) { const n = parseInt(h.slice(1), 16); packed.set(h, (v = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0)); } return v; };
const shade = (c, f) => { const key = c + f; let v = shades.get(key); if (!v) { const n = parseInt(c.slice(1), 16); shades.set(key, (v = '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((k) => clamp(Math.round(f < 0 ? k * (1 + f) : k + (255 - k) * f), 0, 255).toString(16).padStart(2, '0')).join(''))); } return v; };
const tones = new Map();
const tone = (c, k = 1) => { const key = c + k; let v = tones.get(key); if (!v) tones.set(key, (v = [shade(c, 0.24 * k), c, shade(c, -0.24 * k)])); return v; };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
class Px {
  constructor(w, h, live = false) {
    this.w = w; this.h = h; this.zoom = 1; this.ox = this.oy = 0;
    this.cv = document.createElement('canvas'); this.cv.width = w; this.cv.height = h;
    this.cx = this.cv.getContext('2d', { willReadFrequently: live }); this.img = this.cx.createImageData(w, h); this.d = new Uint32Array(this.img.data.buffer);
  }
  clear() { this.d.fill(0); }
  bake() { this.cx.putImageData(this.img, 0, 0); return this.cv; }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  z(x, y) { return [this.ox + (x - this.ox) * this.zoom, this.oy + (y - this.oy) * this.zoom]; }
  rect(x, y, w, h, c) {
    [x, y] = this.z(x, y); w = Math.max(1, w * this.zoom); h = Math.max(1, h * this.zoom);
    const n = col(c), x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    for (let j = y0; j < y1; j++) if (x1 > x0) this.d.fill(n, j * this.w + x0, j * this.w + x1);
  }
  fade(x, y, w, h, stops) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const f = (j / h) * (stops.length - 1), k = Math.floor(f), t = clamp((f - k) * 1.6 - 0.3, 0, 1);
      this.set(x + i, y + j, col(stops[Math.min(stops.length - 1, k + (t > BAYER[(j & 3) * 4 + (i & 3)] ? 1 : 0))]));
    }
  }
  oval(cx, cy, rx, ry, t) {
    [cx, cy] = this.z(cx, cy); rx *= this.zoom; ry *= this.zoom;
    const [A, B, D] = (typeof t === 'string' ? [t, t, t] : t).map(col);
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const u = (x + 0.5 - cx) / rx, v = (y + 0.5 - cy) / ry; if (u * u + v * v > 1) continue;
      const l = -u * 0.45 - v * 0.8; this.set(x, y, l > 0.45 ? A : l < -0.35 ? D : B);
    }
  }
  limb(x0, y0, x1, y1, r0, r1, t) {
    [x0, y0] = this.z(x0, y0); [x1, y1] = this.z(x1, y1); r0 = Math.max(0.7, r0 * this.zoom); r1 = Math.max(0.7, r1 * this.zoom);
    const [A, B, D] = t.map(col), dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1, R = Math.max(r0, r1);
    for (let y = Math.floor(Math.min(y0, y1) - R); y <= Math.max(y0, y1) + R; y++) for (let x = Math.floor(Math.min(x0, x1) - R); x <= Math.max(x0, x1) + R; x++) {
      const k = clamp(((x - x0) * dx + (y - y0) * dy) / L, 0, 1), u = x - (x0 + dx * k), v = y - (y0 + dy * k), r = r0 + (r1 - r0) * k;
      if (u * u + v * v > r * r) continue;
      const l = (-u * 0.55 - v * 0.75) / r; this.set(x, y, l > 0.42 ? A : l < -0.3 ? D : B);
    }
  }
  outline(c) {
    const n = col(c), { d, w } = this, add = [];
    for (let y = 1; y < this.h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!d[i] && (d[i - 1] || d[i + 1] || d[i - w] || d[i + w])) add.push(i); }
    for (const i of add) d[i] = n;
  }
}

/** Pixel letters, u canvas px a dot, with a dark edge if `edge`. */
function text(c, s, x, y, u, color, { align = 'left', edge = '', lit = '' } = {}) {
  s = String(s); const w = (s.length * 6 - 1) * u; x = Math.round(align === 'center' ? x - w / 2 : align === 'right' ? x - w : x); y = Math.round(y);
  const pass = (ox, oy, f, g = 0) => { c.fillStyle = f; [...s].forEach((ch, i) => { const b = FONT[ch] || FONT[' ']; for (let k = 0; k < 35; k++) if (b[k] === '1') c.fillRect(x + (i * 6 + (k % 5)) * u + ox - g, y + ((k / 5) | 0) * u + oy - g, u + g * 2, u + g * 2); }); };
  if (edge) { const g = Math.max(1, Math.round(u * 0.7)); pass(0, 0, edge, g); pass(0, g, edge, g); }
  pass(0, 0, color);
  if (lit) { c.save(); c.beginPath(); c.rect(x, y, w, u * 3); c.clip(); pass(0, 0, lit); c.restore(); }
}

// ---------- the players ----------
const SKIN = ['#f0bd94', '#e0a070', '#a86b45', '#8a5636', '#6d4430'];
const KIT = {
  you: { jersey: '#2f7fe8', trim: '#ffffff', helmet: '#24408f', stripe: '#ffffff', pants: '#f2f0ea', sock: '#2f7fe8', num: '#ffffff', shoe: '#33304a' },
  cpu: { jersey: '#e2463f', trim: '#ffd98a', helmet: '#8c2230', stripe: '#ffd98a', pants: '#e9e2d6', sock: '#e2463f', num: '#ffffff', shoe: '#33304a' },
};
// hip height, lean, head tilt, near hand, far hand (from the shoulder: forward, up), near foot,
// far foot (from under the hip: forward, up), which way the elbows bend (0 down, 1 forward, 2 up, 3 back)
const POSES = {
  idle: [35, 0.05, 0, -2, -26, 6, -25, -6, 0, 6, 0, 3, 3],
  hips: [35, 0.02, 0, -3, -19, 9, -18, -7, 0, 8, 0, 3, 3],
  stance: [23, 1.0, -0.8, 4, -20, 9, -29, -16, 0, 8, 0, 3, 0],
  split: [31, 0.42, -0.3, 4, -22, 10, -20, -12, 0, 11, 0, 3, 3],
  gun: [32, 0.25, -0.2, 17, -10, 19, -9, -9, 0, 10, 0, 0, 0],
  hold: [34, 0.05, 0, 12, -8, 13, -7, -9, 0, 9, 0, 0, 0],
  cock: [34, -0.2, 0.1, -12, 13, 22, 7, -13, 0, 13, 1, 3, 0],
  throw: [35, 0.25, 0, 19, 19, 2, -16, -13, 2, 13, 0, 2, 3],
  follow: [33, 0.5, -0.3, 15, -18, -6, -16, -16, 7, 12, 0, 0, 3],
  block: [29, 0.38, -0.25, 21, 3, 22, 5, -14, 0, 9, 0, 0, 0],
  leap: [38, -0.05, -0.3, 9, 27, 13, 27, -12, 13, 3, 3, 3, 1],
  dive: [10, 1.42, -1, 26, 5, 26, 8, -33, 3, -30, 8, 0, 0],
  cheer: [36, -0.1, -0.2, -11, 25, 13, 26, -8, 0, 8, 0, 3, 1],
  sad: [33, 0.4, 0.4, 3, -25, 8, -24, -6, 0, 7, 0, 3, 3],
};
/** The running stride, by phase. arms: '', 'carry' or 'push'. */
function running(a, k, arms) {
  const s = Math.sin(a), c = Math.cos(a);
  const P = [33 + Math.abs(c) * 3.5, 0.16 + 0.24 * k, -0.1 - 0.12 * k, -s * 14, -14 + Math.max(0, -s) * 11, s * 14 + 2, -14 + Math.max(0, s) * 11, s * 19 * k, Math.max(0, c) * 15 * k, -s * 19 * k, Math.max(0, -c) * 15 * k, 3, 3];
  if (arms === 'carry') { P[3] = 9; P[4] = -13; P[11] = 3; }
  if (arms === 'push') { P[3] = 21; P[4] = 3 + s * 2; P[5] = 22; P[6] = 5 - s * 2; P[0] -= 4; P[11] = P[12] = 0; }
  return P;
}
function bend(ax, ay, bx, by, l0, l1, way) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1, r = clamp(d, 3, l0 + l1 - 0.5), ex = ax + (dx / d) * r, ey = ay + (dy / d) * r;
  const m = (l0 * l0 - l1 * l1 + r * r) / (2 * r), h = Math.sqrt(Math.max(0, l0 * l0 - m * m)), mx = ax + (dx / d) * m, my = ay + (dy / d) * m;
  const p = [mx - (dy / d) * h, my + (dx / d) * h], q = [mx + (dy / d) * h, my - (dx / d) * h];
  const [jx, jy] = way === 0 ? (p[1] > q[1] ? p : q) : way === 1 ? (p[0] > q[0] ? p : q) : way === 2 ? (p[1] < q[1] ? p : q) : p[0] < q[0] ? p : q;
  return [jx, jy, ex, ey];
}
const SIZE = 150, OX = 75, OY = 122;
/** One player into buffer g, k times life size (life size is about 80 px), facing right. */
function body(g, look, B, k, ball, flip) {
  const T = look.kit || KIT[look.team], big = look.big ? 1 : 0, skin = tone(SKIN[look.skin]), skinF = tone(shade(SKIN[look.skin], -0.16)), jer = tone(T.jersey), jerF = tone(shade(T.jersey, -0.2)), pan = tone(T.pants, 0.8), panF = tone(shade(T.pants, -0.18), 0.8);
  g.clear(); g.zoom = k; g.ox = OX; g.oy = OY;
  const hx = OX - Math.sin(B[1]) * 6, hy = OY - B[0], TOR = 21 + big, sx = hx + Math.sin(B[1]) * TOR, sy = hy - Math.cos(B[1]) * TOR;
  const leg = (u, fx, fy, far) => {
    const [kx, ky, ex, ey] = bend(hx + u, hy, hx + fx * (1 + big * 0.15), OY - 2.5 - fy, 18, 18, 1), sock = tone(far ? shade(T.sock, -0.2) : T.sock);
    g.limb(ex - 1, ey + 0.5, ex + 5, ey + 1, 2.6, 2, tone(far ? shade(T.shoe, -0.2) : T.shoe));
    g.limb(kx, ky, ex, ey - 1, 4.2 + big, 2.9 + big * 0.6, sock);
    g.limb(hx + u, hy, kx, ky, 6 + big * 1.8, 4.7 + big * 1.1, far ? panF : pan);
  };
  const arm = (u, ax, ay, el, far) => {
    const s = 1 + big * 0.06, X = sx + u, Y = sy + 3, [jx, jy, ex, ey] = bend(X, Y, X + ax * s, Y - ay * s, 14 * s, 14 * s, el);
    g.limb(jx, jy, ex, ey, 3.1 + big * 0.9, 2.5 + big * 0.6, far ? skinF : skin);
    if (ball && !far) football(g, ex + 2.5, ey - (ball === 'tuck' ? 3.5 : 2));
    g.oval(ex, ey, 3 + big * 0.4, 3 + big * 0.4, far ? skinF : skin);
    g.limb(X, Y, lerp(X, jx, 0.72), lerp(Y, jy, 0.72), 4.7 + big * 1.2, 4 + big, far ? jerF : jer);
    const bx = lerp(X, jx, 0.8), by = lerp(Y, jy, 0.8), d = Math.hypot(jx - X, jy - Y) || 1, nx = (-(jy - Y) / d) * (3.4 + big), ny = ((jx - X) / d) * (3.4 + big); g.limb(bx - nx, by - ny, bx + nx, by + ny, 0.8, 0.8, tone(T.trim, 0.5));
  };
  arm(4, B[5], B[6], B[12], true);
  leg(2, B[9], B[10], true); leg(-2, B[7], B[8], false);
  g.limb(hx, hy - 1, hx, hy, 6.8 + big * 2.6, 6.8 + big * 2.6, pan);
  g.limb(lerp(hx, sx, 0.3) + big, lerp(hy, sy, 0.3), sx, sy + 3, 7 + big * 3.4, 8.4 + big * 2.4, jer); // jersey
  g.limb(sx - 6 - big * 2, sy + 1.5, sx + 7 + big * 2, sy + 1, 4.9 + big, 4.9 + big, jer); // pads
  if (look.num != null) { // number, one dot a pixel, the right way round for whoever faces left
    const s = String(look.num), [cx, cy] = g.z(lerp(hx, sx, 0.62) + 2.5, lerp(hy, sy, 0.62)), w = s.length * 6 - 1, n = col(T.num), at = Math.round(cx), top = Math.round(cy - 3);
    [...s].forEach((ch, i) => { for (let q = 0; q < 35; q++) if (FONT[ch][q] === '1') { const u = i * 6 + (q % 5) - (w - 1) / 2; g.set(at + (flip ? -u : u), top + ((q / 5) | 0), n); } });
  }
  const up = B[1] * 0.45 + B[2], nx = sx + 2 + Math.sin(up) * 11, ny = sy + 0.5 - Math.cos(up) * 11, H = look.helmet || T.helmet;
  if (look.cap) { // coach, referee
    g.oval(nx, ny, 7.4, 8.2, skin); g.limb(nx - 6, ny - 1, nx - 5, ny + 3, 2.6, 2, tone(look.hair)); g.limb(nx - 4, ny - 5, nx + 4, ny - 5.5, 4, 3.4, tone(H)); g.limb(nx + 5, ny - 3.5, nx + 11, ny - 3, 1.3, 1, tone(H)); g.rect(nx + 3, ny - 1, 2, 3, INK);
  } else {
    g.oval(nx, ny, 9.4, 9.4, tone(H)); // helmet, then the face in its opening
    g.oval(nx + 5.2, ny + 2.2, 4.6, 5.2, [skin[1], skin[1], skin[1]]); g.rect(nx + 5.4, ny + 0.2, 2, 2.6, INK);
    g.limb(nx - 6, ny - 6, nx + 4.5, ny - 7.8, 1, 1, tone(look.helmet ? KIT[look.team].helmet : T.stripe, 0.4));
    const m = tone('#dfe3ee', 0.5); g.limb(nx + 3, ny + 5.4, nx + 10, ny + 4.6, 0.6, 0.6, m); g.limb(nx + 10.2, ny - 0.5, nx + 10, ny + 7.4, 0.6, 0.6, m); g.limb(nx + 4, ny + 8.6, nx + 9.6, ny + 7.8, 0.6, 0.6, m);
  }
  arm(-4, B[3], B[4], B[11], false);
  g.outline(INK);
}
function football(g, x, y) { g.limb(x - 3.4, y, x + 3.4, y, 2.5, 2.5, tone('#a9542f')); g.limb(x - 5.4, y, x + 5.4, y, 1.2, 1.2, tone('#a9542f')); g.rect(x - 1.5, y - 1.5, 3.5, 1, '#fff6e9'); }
