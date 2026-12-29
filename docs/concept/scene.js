// The stadium, the field and one play on a loop. x: yards upfield (0 = line of scrimmage),
// y: across the field (0 = the sideline near us, WIDE = the far one, squeezed a little), z: height.
const WIDE = 30, GOAL = 22, WALL = WIDE + 4.4, END = 40;
const AIR = {
  day: { sky: ['#1f78d8', '#2f97ea', '#5bb8f5', '#96dbfa', '#d9f4f8'], cloud: '#ffffff', grass: ['#62bb58', '#56ad50'], dim: 0, tint: '' },
  sunset: { sky: ['#2d2263', '#6b3488', '#c44c80', '#f5785f', '#ffb45e', '#ffe08c'], cloud: '#ff9f86', grass: ['#6fb053', '#61a14c'], dim: -0.16, tint: 'rgba(255,120,70,0.13)' },
  night: { sky: ['#080c2a', '#0f1741', '#1d2a63', '#324384'], cloud: '#2b3872', grass: ['#58b763', '#4ba85a'], dim: -0.36, tint: 'rgba(30,24,110,0.07)' },
};
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** The camera: off the near sideline and up, looking across the field. */
function lens(w, h) {
  const tall = h > w, p = tall ? 0.6 : 0.37, D = 42, v = { w, h, cam: 0, sn: Math.sin(p), cs: Math.cos(p), D, f: (w / (tall ? 23 : 35)) * D, cy: 0 };
  v.scale = (y, z = 0) => v.f / (D + (y - 13) * v.cs - z * v.sn);
  v.sx = (x, y, z = 0) => w / 2 + (x - v.cam) * v.scale(y, z);
  v.sy = (y, z = 0) => v.cy - ((y - 13) * v.sn + z * v.cs) * v.scale(y, z);
  v.cy = h * (tall ? 0.815 : 0.985) - (v.sy(-1.4) - v.cy); // the near sideline sits near the bottom
  return v;
}

/** The field from straight above, FX by FY dots a yard; floor() lays it down in perspective. */
const FX = 24, FY = 16, X0 = -46, X1 = 62, Y0 = -16, Y1 = 38;
function paintField(A) {
  const c = canvas((X1 - X0) * FX, (Y1 - Y0) * FY), g = c.getContext('2d'), r = rng(5), box = (x, y, w, h, f) => { g.fillStyle = f; g.fillRect(Math.round((x - X0) * FX), Math.round((Y1 - y - h) * FY), Math.round(w * FX), Math.max(1, Math.round(h * FY))); };
  const [a, b] = A.grass;
  box(X0, Y0, X1 - X0, Y1 - Y0, shade(b, -0.1));
  for (let i = -7; i * 5 + GOAL < X1; i++) box(GOAL + i * 5, 0, 5, WIDE, i & 1 ? a : b);
  // grass: short strokes lying across, some lighter and some darker, and a worn middle
  for (let i = 0; i < 9000; i++) { const x = X0 + r() * (X1 - X0), y = Y0 + r() * (Y1 - Y0), q = r(); box(x, y, 0.12 + r() * 0.5, 0.07, q < 0.5 ? shade(b, -0.12) : q < 0.9 ? shade(a, 0.12) : shade(a, 0.24)); }
  for (let i = 0; i < 70; i++) { const x = X0 + r() * 70, y = 9 + r() * 12; box(x, y, 0.5 + r() * 0.8, 0.12, shade('#9fae58', -0.06)); }
  const white = '#fbf8ef';
  // our end zone: school colour, the name painted across it
  box(GOAL, 0, 10, WIDE, KIT.you.helmet); for (let q = 0; q < 1100; q++) box(GOAL + r() * 10, r() * WIDE, 0.3, 0.07, shade(KIT.you.helmet, r() < 0.5 ? 0.12 : -0.14));
  { const name = 'HOME', u = 0.98; [...name].forEach((ch, i) => { for (let k = 0; k < 35; k++) if (FONT[ch][k] === '1') box(GOAL + 1.6 + (6 - ((k / 5) | 0)) * u, WIDE - 4.4 - (i * 6 + (k % 5)) * u * 0.94, u + 0.03, u * 0.94 + 0.05, white); }); }
  for (let i = -10; i * 5 + GOAL <= GOAL; i++) {
    const x = GOAL + i * 5; box(x - 0.12, 0, i ? 0.24 : 0.42, WIDE, white);
    const n = -i * 5; if (i && n % 10 === 0) for (const y of [3.4, WIDE - 6.6]) String(n > 50 ? 100 - n : n).split('').forEach((ch, j) => { const u = 0.32; for (let k = 0; k < 35; k++) if (FONT[ch][k] === '1') box(x + (j ? 0.45 : -2.05) + (k % 5) * u, y + (6 - ((k / 5) | 0)) * u * 1.25, u, u * 1.25, white); });
  }
  for (let x = X0; x < GOAL; x++) for (const y of [0.3, 11.2, 18, WIDE - 1]) box(x - 0.07, y, 0.14, 0.7, white);
  box(GOAL + 9.8, 0, 0.4, WIDE, white); box(X0, -1.2, GOAL + 10.2 - X0, 1.2, white); box(X0, WIDE, GOAL + 10.2 - X0, 1.2, white); box(GOAL + 9.8, -1.2, 1.2, WIDE + 2.4, white);
  box(-0.12, 0, 0.26, WIDE, '#3f8cff'); box(7.9, 0, 0.3, WIDE, '#ffd83d');
  return c;
}

const TOPS = ['#3f78c4', '#33509a', '#c9d0e2', '#4a86cc', '#d9b04a', '#4a9fc0', '#3f6fb8', '#b9606a'], HAIR = ['#2b1a26', '#5a3420', '#f3cf6b', '#a8452e', '#1c1420'];
/** One fan, about 14 by 30 dots. */
function fan(g, x, y, r, d, k) {
  const sk = tone(shade(SKIN[(r() * 5) | 0], d), 0.7), tp = tone(shade(TOPS[(r() * 8) | 0], d), 0.7), hr = shade(HAIR[(r() * 5) | 0], d), up = r();
  g.oval(x, y + 11 * k, 5.6 * k, 8 * k, tp); g.oval(x, y, 3.8 * k, 4.3 * k, sk); g.oval(x - 0.5, y - 2.2 * k, 4.1 * k, 2.8 * k, hr);
  if (up < 0.24) { g.limb(x + 4 * k, y + 8 * k, x + 7 * k, y - 6 * k, 1.5 * k, 1.3 * k, sk); if (up < 0.09) { g.rect(x + 3 * k, y - 13 * k, 9 * k, 6 * k, shade('#ffcb2e', d)); g.rect(x + 3 * k, y - 11 * k, 9 * k, 2 * k, shade('#24408f', d)); } else if (up < 0.15) g.limb(x - 4 * k, y + 8 * k, x - 7 * k, y - 6 * k, 1.5 * k, 1.3 * k, sk); }
  else if (up < 0.42) g.rect(x - 4 * k, y - 4 * k, 8 * k + 2, 2 * k, shade(up < 0.33 ? '#24408f' : '#ffffff', d));
}

/** Everything that stands still, painted once for a screen and a time of day. */
function build(v, time) {
  const A = AIR[time], r = rng(11), night = time === 'night', L = { key: `${v.w}x${v.h}${time}`, rows: [], field: paintField(A), A };
  // stands: two decks of rows, each its own strip so they slide past each other
  let y = WALL + 0.5, z = 1.5, tier = 0;
  for (let i = 0; i < 11; i++) {
    if (i === 7) { L.rows.push({ y, z, deck: 1 }); z += 2.9; y += 0.8; tier = 1; }
    const s = v.scale(y, z), k = clamp(s / 15.5, 0.8, 1.3), span = 520, d = A.dim - 0.14 - i * 0.012 - tier * 0.05, pics = [0, 1].map(() => new Px(span, Math.ceil(36 * k)));
    let x = 6; for (let n = 0; x < span - 8; n++) { fan(pics[n & 1], x, 16 * k + r() * 2, r, d, k); x += (10.5 + r() * 3.4) * k; }
    L.rows.push({ y, z, k, span, pics: pics.map((p) => p.bake()), base: shade('#4a4f78', A.dim - 0.2 - i * 0.012) });
    y += 0.62; z += 0.72;
  }
  L.top = { y, z };
  // the boards along the wall
  const sw = v.scale(WALL), bh = Math.round(1.6 * sw), bw = Math.round(34 * sw), b = new Px(bw, bh + 1); b.rect(0, 0, bw, bh, shade('#24408f', A.dim * 0.6)); b.rect(0, 0, bw, 2, shade('#5f8bf0', A.dim * 0.6)); b.rect(0, bh - 2, bw, 3, shade('#172a63', A.dim * 0.6)); b.bake();
  { const g = b.cv.getContext('2d'), u = Math.max(1, Math.round(sw / 11)); ['GO TEAM', 'BIG GAME', 'HOT DOGS', 'DEFENSE!'].forEach((t, i) => { const x0 = Math.round((bw / 4) * i); g.fillStyle = shade(['#24408f', '#ffcb2e', '#e2463f', '#f2f0ea'][i], A.dim * 0.6); g.fillRect(x0, 2, Math.ceil(bw / 4), bh - 4); text(g, t, x0 + bw / 8, (bh - 7 * u) / 2, u, shade(['#ffcb2e', '#24408f', '#ffffff', '#24408f'][i], A.dim * 0.4), { align: 'center' }); }); }
  L.board = b.cv; L.bw = bw; L.bh = bh;
  L.fans = Array.from({ length: 14 }, (_, i) => { const p = new Px(22, 40); fan(p, 10, 16, r, A.dim - 0.14, 1); return p.bake(); });
  // sky
  const s = new Px(v.w, v.h), hor = Math.max(40, Math.round(v.h * 0.5)); s.fade(0, 0, v.w, hor, A.sky);
  if (night) for (let i = 0; i < 90; i++) s.set(r() * v.w, r() * r() * hor, col(r() < 0.2 ? '#ffffff' : '#8d9ad8'));
  L.sky = s.bake();
  const c = new Px(84, 34); for (const [x, q, w] of [[20, 22, 11], [36, 15, 14], [54, 19, 12], [67, 24, 8], [10, 26, 6]]) c.oval(x, q, w, w * 0.72, [A.cloud, shade(A.cloud, -0.04), shade(A.cloud, -0.12)]);
  for (let x = 0; x < 84; x++) for (let q = 28; q < 34; q++) c.d[q * 84 + x] = 0; L.cloud = c.bake();
  return L;
}

// ---------- the play ----------
// Each one: how he looks, where he is when ([t, x, y]), and what he's doing ([t, pose])
const you = (num, skin, more) => ({ team: 'you', num, skin, ...more }), cpu = (num, skin, more) => ({ team: 'cpu', num, skin, ...more });
const SNAP = 1.5, THROW = 3.45, CATCH = 4.6, SCORE = 6.0, LAST = 9.6;
const lineY = (k) => 15 + k * 2.35;
const PLAY = [
  { id: 'qb', look: you(7, 0, { helmet: '#ffcb2e' }), at: [[0, -6, 15], [SNAP + 0.1, -6, 15], [2.6, -9, 15], [3.1, -8.8, 15], [3.5, -7.6, 15], [6.2, -7.4, 15], [8, -2, 15]], do: [[0, 'gun'], [1.7, 'hold'], [3.08, 'cock'], [3.42, 'throw'], [3.6, 'follow'], [4.2, 'idle'], [6.2, 'cheer']], face: 1 },
  { id: 'rb', look: you(28, 2), at: [[0, -6.2, 18.8], [1.6, -6.2, 18.8], [2.3, -4.7, 17], [4.4, -5.2, 17], [9, -4, 17]], do: [[0, 'split'], [2.1, 'push'], [4.7, 'idle'], [6.3, 'cheer']], face: 1 },
  ...[-2, -1, 0, 1, 2].map((k) => ({ id: 'ol' + k, look: you([72, 66, 55, 64, 74][k + 2], [1, 3, 0, 4, 2][k + 2], { big: true }), at: [[0, -1, lineY(k)], [1.55, -1, lineY(k)], [2.2, -1.9 - Math.abs(k) * 0.2, lineY(k)], [4.3, -3.2 - Math.abs(k) * 0.3, lineY(k)], [9, -2, lineY(k)]], do: [[0, 'stance'], [1.55, 'push'], [4.6 + k * 0.05, 'idle'], [6.2 + (k + 2) * 0.07, 'cheer']], face: 1 })),
  { id: 'te', look: you(86, 4, { big: true }), at: [[0, -0.9, 7.6], [1.55, -0.9, 7.6], [2.7, 5.5, 7.2], [3.6, 7, 11], [4.6, 8, 12.5], [6.4, 17, 11], [9, 20, 11]], do: [[0, 'stance'], [1.55, 'run'], [6.5, 'cheer']] },
  { id: 'wr', look: you(11, 3), at: [[0, -1.2, 3.4], [SNAP + 0.05, -1.2, 3.4], [2.9, 8, 3.6], [CATCH, 17, 8], [5, 18.4, 8.4], [SCORE, 25.6, 7.4], [6.5, 27.4, 7.2]], do: [[0, 'split'], [1.55, 'run'], [4.36, 'leap'], [4.78, 'run'], [6.4, 'cheer']], big: true },
  { id: 'slot', look: you(5, 1), at: [[0, -1.8, 23], [1.55, -1.8, 23], [2.3, 3, 22.6], [4.5, 8, 16.5], [6.4, 19, 12], [9, 24, 10.4]], do: [[0, 'split'], [1.55, 'run'], [6.6, 'cheer']] },
  { id: 'far', look: you(80, 2), at: [[0, -1.2, 27], [1.55, -1.2, 27], [4.6, 18, 26], [6.6, 24, 17], [9, 25, 14]], do: [[0, 'split'], [1.55, 'run'], [6.8, 'cheer']] },
  ...[-1.5, -0.5, 0.5, 1.5].map((k, i) => ({ id: 'dl' + i, look: cpu([91, 99, 95, 90][i], [4, 1, 3, 0][i], { big: true }), at: [[0, 1.4, lineY(k)], [1.6, 1.4, lineY(k)], [2.2, 0.5, lineY(k)], [4.3, -0.9 - (i % 3) * 0.3, lineY(k)], [9, 0.5, lineY(k)]], do: [[0, 'stance'], [1.6, 'push'], [4.7, 'idle'], [6.2, 'sad']], face: -1 })),
  { id: 'lb1', look: cpu(52, 2, { big: true }), at: [[0, 5.4, 16], [1.7, 5.4, 16], [2.4, -2.4, 17], [4.4, -2.9, 17], [9, -2, 17]], do: [[0, 'split'], [1.7, 'run'], [2.3, 'push'], [4.7, 'idle'], [6.2, 'sad']], face: -1 },
  { id: 'lb2', look: cpu(44, 0), at: [[0, 5, 10], [1.8, 5, 10], [3.2, 9.5, 10], [4.8, 10.5, 11], [6.4, 18, 10], [7, 19, 10]], do: [[0, 'split'], [1.8, 'run'], [6.6, 'sad']] },
  { id: 'lb3', look: cpu(58, 3), at: [[0, 5.2, 21], [1.8, 5.2, 21], [4.4, 9.6, 17.6], [6.4, 17.4, 13], [7, 18, 13]], do: [[0, 'split'], [1.8, 'run'], [6.6, 'sad']] },
  { id: 'cb1', look: cpu(24, 3), at: [[0, 5.6, 4.4], [1.75, 5.6, 4.4], [3, 10.4, 4.8], [CATCH, 15.6, 7], [5.1, 18, 7.6], [9, 18.2, 7.6]], do: [[0, 'split'], [1.75, 'run'], [4.62, 'dive'], [7.4, 'sad']] },
  { id: 'cb2', look: cpu(21, 1), at: [[0, 5.6, 26.4], [1.75, 5.6, 26.4], [4.6, 19, 25], [6.4, 22, 16], [7, 22.4, 15]], do: [[0, 'split'], [1.75, 'run'], [6.6, 'sad']] },
  { id: 's1', look: cpu(33, 4), at: [[0, 14, 13], [2.4, 14.6, 12.6], [3.4, 17, 12.6], [4.8, 21, 11], [5.4, 23.4, 8.8], [9, 23.6, 8.8]], do: [[0, 'split'], [2.4, 'run'], [5.12, 'dive'], [7.6, 'sad']] },
  { id: 's2', look: cpu(27, 0), at: [[0, 14.5, 21], [2.4, 15, 21], [4.6, 18, 18], [6.4, 23, 13], [7, 23, 12.6]], do: [[0, 'split'], [2.4, 'run'], [6.6, 'sad']] },
];
const BENCH = [['idle', 12, 0], ['hips', 81, 3], ['idle', 63, 1, 1], ['idle', 31, 4], ['hips', null, 0, 1, 'coach'], ['idle', 9, 2], ['hips', 77, 3, 1], ['idle', 40, 1], ['idle', 18, 0], ['hips', 68, 4, 1], ['idle', 22, 2], ['idle', 85, 3]].map(([pose, num, skin, big, coach], i) => ({ pose, x: -15 + i * 3.4 + (i % 3) * 0.5, y: WIDE + 2.5 + (i % 2) * 0.5, look: coach ? { team: 'you', skin: 0, big: true, cap: true, hair: '#e8e2d8', helmet: '#24408f', kit: { ...KIT.you, jersey: '#f2f0ea', trim: '#24408f', pants: '#b99763', sock: '#b99763' } } : you(num, skin, { big: !!big }) }));

const when = (list, t) => { let i = 0; while (i + 1 < list.length && list[i + 1][0] <= t) i++; return i; };
const track = (list, t) => { const i = when(list, t), a = list[i], b = list[i + 1]; if (!b) return a.slice(1); const k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return a.slice(1).map((v, j) => lerp(v, b[j + 1], k)); };
const CAM = [[0, 1.5], [SNAP, 1.5], [2.7, 0.6], [3.5, 1.4], [CATCH, 13], [5.2, 17.5], [SCORE, 22.5], [LAST, 23.5]];

class Scene {
  constructor(c) { this.c = c; this.g = c.getContext('2d'); this.time = 'day'; this.clock = 0; this.reset(); }
  reset() {
    this.t = 0; this.puffs = []; this.camX = CAM[0][1];
    this.men = PLAY.map((p) => { const [x, y] = p.at[0].slice(1); return { p, x, y, vx: 0, vy: 0, z: 0, run: Math.abs(x * 7 + y) % TAU, face: p.face || (p.look.team === 'you' ? 1 : -1), B: [...POSES[p.do[0][1]]], pics: [new Px(SIZE, SIZE, true), new Px(SIZE, SIZE, true)], turn: 0 }; });
    this.bench ??= BENCH.map((b) => ({ ...b, pic: new Px(SIZE, SIZE, true), B: [...POSES[b.pose]] }));
  }
  size(w, h) { if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; } this.v = lens(w, h); this.layers = null; }
  jump(t) { this.reset(); while (this.t < t) this.step(1 / 60); }
  hype() { return this.t > 5.4 ? 1 : this.t > THROW ? 0.45 : 0.12; }
  step(dt) {
    this.clock += dt; const slow = this.t > 4.3 && this.t < 4.72 ? 0.45 : 1; dt *= slow; this.t += dt;
    const t = this.t; if (t > LAST) return this.reset();
    this.camX = lerp(this.camX, track(CAM, t)[0], 1 - Math.exp(-7 * dt));
    for (const m of this.men) {
      const [gx, gy] = track(m.p.at, t), f = 1 - Math.exp(-13 * dt), ox = m.x, oy = m.y; m.x = lerp(m.x, gx, f); m.y = lerp(m.y, gy, f);
      m.vx = lerp(m.vx, (m.x - ox) / dt, 0.3); m.vy = lerp(m.vy, (m.y - oy) / dt, 0.3);
      const pose = m.p.do[when(m.p.do, t)][1], since = t - m.p.do[when(m.p.do, t)][0], speed = Math.hypot(m.vx, m.vy);
      if (!m.p.face && Math.abs(m.vx) > 1.4) m.face = Math.sign(m.vx);
      if (m.p.id === 'wr' && pose === 'cheer') m.face = 1;
      let goal = POSES[pose] || POSES.idle, rate = 17;
      m.z = 0;
      if (pose === 'push') { m.run += dt * 11; goal = running(m.run, 0.32, 'push'); rate = 22; }
      else if (pose === 'run' ? speed > 1.2 : pose === 'idle' && speed > 1.5) { m.run += dt * (5 + speed * 0.95); goal = running(m.run, clamp(speed / 6.5, 0.45, 1), this.has(m) ? 'carry' : ''); rate = 30; if (speed > 6 && Math.random() < dt * 5) this.puffs.push({ x: m.x - m.face * 0.4, y: m.y, a: 0, s: 1 }); }
      else if (pose === 'run') goal = POSES.split;
      else if (pose === 'leap') { m.z = Math.sin(clamp(since / 0.42, 0, 1) * Math.PI) * 1.05; rate = 24; }
      else if (pose === 'dive') { m.z = Math.max(0, Math.sin(clamp(since / 0.4, 0, 1) * Math.PI) * 0.7); rate = 20; if (since > 0.36 && since < 0.42) for (let i = 0; i < 4; i++) this.puffs.push({ x: m.x + i * 0.5 - 0.6, y: m.y, a: 0, s: 1.6 }); }
      else if (pose === 'cheer') m.z = Math.abs(Math.sin((t + m.run) * 6.5)) * 0.5;
      else if (pose === 'cock' || pose === 'throw') rate = pose === 'throw' ? 45 : 16;
      if (pose === 'hold' && speed > 1) { m.run += dt * 9; const q = running(m.run, 0.4, ''); goal = [...POSES.hold]; for (const i of [7, 8, 9, 10]) goal[i] = q[i]; rate = 26; }
      const e = 1 - Math.exp(-rate * dt); for (let i = 0; i < 11; i++) m.B[i] = lerp(m.B[i], goal[i] + (pose === 'split' || pose === 'idle' || pose === 'gun' ? [Math.sin(this.clock * 4 + m.run) * 0.9][i] || 0 : 0), e); m.B[11] = goal[11]; m.B[12] = goal[12];
    }
    for (const q of this.puffs) q.a += dt * 2.2; this.puffs = this.puffs.filter((q) => q.a < 1);
  }
  has(m) { const t = this.t; return m.p.id === 'qb' ? t > SNAP + 0.2 && t < THROW : m.p.id === 'wr' && t > CATCH; }
  ball() { // where it is when nobody's holding it
    const t = this.t; if (t < SNAP) return [-0.3, 15, 0.2, 0];
    if (t < SNAP + 0.2) { const k = (t - SNAP) / 0.2; return [lerp(-0.5, -5.4, k), 15, lerp(0.4, 1.6, k), 0]; }
    if (t >= THROW && t < CATCH) { const k = (t - THROW) / (CATCH - THROW); return [lerp(-7, 16.6, k), lerp(15, 8, k), lerp(2.7, 3.7, k) + Math.sin(k * Math.PI) * 3.6, Math.cos(k * Math.PI) * 0.5]; }
    return null;
  }

  draw() {
    const { g, v } = this, W = v.w, H = v.h, key = `${W}x${H}${this.time}`; if (this.layers?.key !== key) this.layers = build(v, this.time);
    const L = this.layers, A = L.A; v.cam = this.camX; g.imageSmoothingEnabled = false;
    const px = (x) => Math.round(x), hype = this.hype();
    // sky, clouds, light towers
    g.drawImage(L.sky, 0, 0);
    const rim = px(v.sy(L.top.y, L.top.z));
    [[60, 0.16, 1.2, 3], [260, 0.42, 0.9, 4.5], [390, 0.62, 1.4, 2.2]].forEach(([x, y, s, q]) => { const w = 84 * s; g.drawImage(L.cloud, px(((x + this.clock * q) % (W + w)) - w), px(Math.max(4, rim) * y), px(w), px(34 * s)); });
    for (const x of [-26, 2, 30, 58]) { const X = px(v.sx(x, L.top.y + 4, L.top.z)), top = rim - 40; g.fillStyle = INK; g.fillRect(X - 3, top, 6, 50); g.fillStyle = shade('#aab0cc', A.dim); g.fillRect(X - 2, top, 3, 50); g.fillStyle = INK; g.fillRect(X - 19, top - 16, 38, 20); for (let i = 0; i < 8; i++) { g.fillStyle = this.time === 'day' ? '#e6ecf7' : '#fff8d0'; g.fillRect(X - 17 + (i % 4) * 9, top - 14 + (i >> 2) * 8, 7, 6); } if (this.time !== 'day') { g.fillStyle = 'rgba(255,246,190,0.12)'; for (const q of [30, 44]) { g.beginPath(); g.arc(X, top - 6, q, 0, TAU); g.fill(); } } }
    // the stands, back to front
    g.fillStyle = shade('#3b4170', A.dim - 0.1); g.fillRect(0, rim - 3, W, H); g.fillStyle = shade('#c9cfe6', A.dim); g.fillRect(0, rim - 6, W, 4);
    for (let i = L.rows.length - 1; i >= 0; i--) {
      const R = L.rows[i], y = v.sy(R.y, R.z), s = v.scale(R.y, R.z); if (y < -30) continue;
      if (R.deck) { const h = px(2.4 * s); g.fillStyle = shade('#24408f', A.dim * 0.7); g.fillRect(0, px(y) - h, W, h + 8); g.fillStyle = shade('#5f8bf0', A.dim * 0.7); g.fillRect(0, px(y) - h, W, 2); g.fillStyle = shade('#172a63', A.dim); g.fillRect(0, px(y) - 3, W, 12); const u = Math.max(1, Math.round(s / 9)); for (let x = -60; x < 90; x += 15) text(g, 'HOME OF THE CHAMPS', v.sx(x, R.y, R.z), px(y) - h + (h - 7 * u) / 2 - 1, u, shade('#ffcb2e', A.dim * 0.4), { align: 'center' }); continue; }
      const off = -(((v.cam * s) % R.span) + R.span) % R.span;
      g.fillStyle = R.base; g.fillRect(0, px(y) - 2, W, 40);
      R.pics.forEach((p, n) => { const bob = px(Math.abs(Math.sin(this.clock * (5 + hype * 4) + n * 1.7 + i * 1.3)) * hype * 4); for (let x = off; x < W; x += R.span) g.drawImage(p, px(x), px(y) - px(18 * R.k) - bob); });
    }
    const wy = px(v.sy(WALL, 0)), ws = v.scale(WALL), start = px(v.sx(-60, WALL));
    this.floor(L, wy); for (let x = start; x < W; x += L.bw) if (x > -L.bw) g.drawImage(L.board, x, wy - L.bh);
    this.endStand(L);
    // everyone on the field, far to near
    const jobs = [];
    this.bench.forEach((b, i) => { const s = v.scale(b.y), up = this.t > SCORE - 0.3 && b.look.num != null, goal = up ? POSES.cheer : POSES[b.pose]; for (let q = 0; q < 11; q++) b.B[q] = lerp(b.B[q], goal[q], 0.15); b.B[11] = goal[11]; b.B[12] = goal[12]; jobs.push([b.y, () => { const X = v.sx(b.x, b.y); if (X > -30 && X < W + 30) this.man(b.look, b.B, b.x, b.y, up ? Math.abs(Math.sin(this.clock * 7 + i)) * 0.5 : 0, i % 4 ? 1 : -1, b.pic, null); }]); });
    for (const m of this.men) jobs.push([m.y, () => { m.turn ^= 1; const has = this.has(m); this.man(m.p.look, m.B, m.x, m.y, m.z, m.face, m.pics[m.turn], has ? (m.p.id === 'wr' ? 'tuck' : 'hold') : null); }]);
    jobs.push([15.1, () => this.post()]);
    for (const y of [0.2, WIDE - 0.2]) for (const x of [GOAL, GOAL + 10]) jobs.push([y, () => { const X = px(v.sx(x, y)), Y = px(v.sy(y)), s = v.scale(y), w = px(0.42 * s), h = px(1.1 * s); g.fillStyle = INK; g.fillRect(X - 1, Y - h - 1, w + 2, h + 2); g.fillStyle = '#ff8a2e'; g.fillRect(X, Y - h, w, h); g.fillStyle = '#ffb56b'; g.fillRect(X, Y - h, Math.max(1, w >> 1), h); }]);
    const b = this.ball(); if (b) jobs.push([b[1] - 0.05, () => this.flying(b)]);
    if (this.t > 2.3 && this.t < CATCH) this.aim(true);
    jobs.sort((p, q) => q[0] - p[0]).forEach((j) => j[1]());
    for (const q of this.puffs) { const s = v.scale(q.y), X = v.sx(q.x, q.y), Y = v.sy(q.y), r = (0.12 + q.a * 0.3) * s * q.s; g.fillStyle = `rgba(240,248,214,${0.42 * (1 - q.a)})`; for (const [u, w] of [[-1, 0], [0.9, -0.3], [0, -0.9]]) g.fillRect(px(X + u * r), px(Y + w * r * 0.7), Math.max(2, px(r)), Math.max(2, px(r * 0.8))); }
    if (this.t > 2.3 && this.t < THROW) this.aim(false);
    if (A.tint) { g.fillStyle = A.tint; g.fillRect(0, 0, W, H); }
    this.hud();
  }
  floor(L, top) {
    const { g, v } = this, bottom = v.h;
    for (let Y = top; Y < bottom; Y++) {
      const q = (v.cy - Y) / v.f, dy = (q * v.D) / (v.sn - q * v.cs), y = 13 + dy, s = v.f / (v.D + dy * v.cs), row = Math.floor((Y1 - y) * FY);
      g.drawImage(L.field, (v.cam - X0 - v.w / 2 / s) * FX, clamp(row, 0, L.field.height - 1), (v.w / s) * FX, 1, 0, Y, v.w, 1);
    }
  }
  endStand(L) { // behind the end zone, running away from us
    const { g, v } = this, A = L.A; if (v.sx(END, -4) > v.w && v.sx(END, WALL) > v.w) return;
    const wall = (x, z0, z1, f) => { g.fillStyle = f; g.beginPath(); [[WALL, z0], [-14, z0], [-14, z1], [WALL, z1]].forEach(([y, z], i) => g[i ? 'lineTo' : 'moveTo'](Math.round(v.sx(x, y, z)), Math.round(v.sy(y, z)))); g.fill(); };
    const rows = 7, hype = this.hype();
    for (let r = rows; r >= 0; r--) {
      const x = END + 0.6 + r * 0.8, z = 1.5 + r * 0.72; wall(x, 0, z + 0.7, shade('#4a4f78', A.dim - 0.15 - r * 0.03));
      for (let y = WALL - 0.4, i = r * 5; y > -10; y -= 0.95, i++) { const X = v.sx(x, y, z), Y = v.sy(y, z), s = v.scale(y, z) / 15.5; if (X > v.w + 20 || Y > v.h + 40) continue; const p = L.fans[(i * 7 + r * 3) % 14], bob = Math.abs(Math.sin(this.clock * (5 + hype * 4) + i * 1.3)) * hype * 4; g.drawImage(p, Math.round(X - 11 * s), Math.round(Y - 18 * s - bob), Math.round(22 * s), Math.round(40 * s)); }
    }
    wall(END, 0, 1.6, shade('#24408f', A.dim * 0.6)); wall(END, 1.45, 1.6, shade('#5f8bf0', A.dim * 0.6));
  }
  man(look, B, x, y, z, face, pic, ball) {
    const { g, v } = this, s = v.scale(y), k = (s * 3.3) / 80, X = Math.round(v.sx(x, y)), Y = Math.round(v.sy(y)), w = (look.big ? 15 : 12) * k * (1 - z * 0.18) * (B[1] > 1.2 ? 2.2 : 1), h = Math.max(1, Math.round(w * 0.3));
    g.fillStyle = 'rgba(20,40,50,0.32)'; for (let j = -h; j <= h; j++) { const q = Math.round(w * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); g.fillRect(X - q + 2, Y + j, q * 2, 1); }
    body(pic, look, B, k, ball, face < 0); const c = pic.bake();
    g.save(); g.translate(X, Y - Math.round(z * s)); if (face < 0) g.scale(-1, 1); g.drawImage(c, -OX, -OY); g.restore();
  }
  flying([x, y, z, a]) {
    const { g, v } = this, s = v.scale(y), X = Math.round(v.sx(x, y)), Y = Math.round(v.sy(y, z)), G = Math.round(v.sy(y)), r = Math.max(4, Math.round(s * 0.34));
    g.fillStyle = 'rgba(20,40,50,0.35)'; g.fillRect(X - r, G - 1, r * 2, 3);
    if (this.t > THROW) for (let i = 1; i < 9; i++) { const k = (this.t - THROW - i * 0.03) / (CATCH - THROW); if (k < 0) break; g.fillStyle = `rgba(255,250,235,${0.5 - i * 0.055})`; const q = Math.max(1, Math.round(r * 0.6 * (1 - i / 10))); g.fillRect(Math.round(v.sx(lerp(-7, 16.6, k), lerp(15, 8, k))) - q, Math.round(v.sy(lerp(15, 8, k), lerp(2.7, 3.7, k) + Math.sin(k * Math.PI) * 3.6)) - q, q * 2, q * 2); }
    this.ballPic ??= new Px(40, 40, true); const p = this.ballPic, dx = Math.cos(a) * r * 0.9, dy = -Math.sin(a) * r * 0.9; p.clear(); p.limb(20 - dx * 0.6, 20 - dy * 0.6, 20 + dx * 0.6, 20 + dy * 0.6, r * 0.62, r * 0.62, tone('#a9542f')); p.limb(20 - dx * 1.2, 20 - dy * 1.2, 20 + dx * 1.2, 20 + dy * 1.2, r * 0.26, r * 0.26, tone('#a9542f')); p.rect(20 - r * 0.35, 19 - r * 0.2 + Math.sin(this.clock * 40) * r * 0.2, r * 0.7, 1, '#fff6e9'); p.outline(INK);
    g.drawImage(p.bake(), X - 20, Y - 20);
  }
  post() {
    const { g, v } = this, line = (a, b, w, f) => { const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]))); g.fillStyle = f; for (let i = 0; i <= n; i++) g.fillRect(Math.round(lerp(a[0], b[0], i / n) - w / 2), Math.round(lerp(a[1], b[1], i / n) - w / 2), w, w); };
    const P = (x, y, z) => [v.sx(x, y, z), v.sy(y, z)], X = GOAL + 10, parts = [[P(X + 1.6, 15, 0), P(X + 1.6, 15, 2.6)], [P(X + 1.6, 15, 2.6), P(X, 15, 3.3)], [P(X, 13, 3.3), P(X, 17, 3.3)], [P(X, 17, 3.3), P(X, 17, 9.5)], [P(X, 13, 3.3), P(X, 13, 9.5)]];
    for (const [w, f, o] of [[6, INK, 0], [4, '#ffcb2e', 0], [1, '#fff0a8', -1]]) for (const [a, b] of parts) line([a[0] + o, a[1]], [b[0] + o, b[1]], w, f);
  }
  /** What aiming could look like: an arc of dots to a ring on the grass. */
  aim(ground) {
    const { g, v } = this, k = smooth((this.t - 2.3) / 0.8), tx = lerp(9, 16.6, k), ty = lerp(9, 8, k), pulse = 1 + Math.sin(this.clock * 9) * 0.06, s = v.scale(ty);
    if (ground) { for (const [q, f] of [[2, INK], [0, this.t > THROW ? '#ffffff' : '#ffe14a']]) { g.fillStyle = f; for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU, R = 1.7 * s * pulse; g.fillRect(Math.round(v.sx(tx, ty) + Math.cos(a) * R) - 1 - q / 2, Math.round(v.sy(ty) + Math.sin(a) * R * 0.42) - 1 - q / 2, 2 + q, 2 + q); } } return; }
    const qb = this.men[0]; for (let i = 2; i < 17; i++) { const q = i / 17, x = lerp(qb.x + 0.6, tx, q), y = lerp(qb.y, ty, q), z = lerp(2.7, 0.4, q) + Math.sin(q * Math.PI) * 4.6 * k, X = Math.round(v.sx(x, y)), Y = Math.round(v.sy(y, z)); g.fillStyle = INK; g.fillRect(X - 2, Y - 2, 5, 5); g.fillStyle = '#ffe14a'; g.fillRect(X - 1, Y - 1, 3, 3); }
  }
  hud() {
    const { g, v, t } = this, W = v.w, tall = v.h > W, E = { edge: INK }, y = tall ? 14 : 8, mid = this.corner && !tall ? 116 : W / 2, scored = t > SCORE + 0.1;
    const plate = (x, y, w, h, f) => { x = Math.round(x); y = Math.round(y); g.fillStyle = INK; g.fillRect(x - 2, y, w + 4, h); g.fillRect(x, y - 2, w, h + 4); g.fillStyle = f; g.fillRect(x, y, w, h); g.fillStyle = shade(f, 0.25); g.fillRect(x, y, w, 2); g.fillStyle = shade(f, -0.25); g.fillRect(x, y + h - 2, w, 2); };
    const u = 2, h = 24, w = 76; plate(mid - w - 28, y, w, h, KIT.you.jersey); plate(mid + 28, y, w, h, KIT.cpu.jersey); plate(mid - 26, y, 52, h, '#f6f3ea');
    text(g, 'YOU', mid - w - 21, y + 9, 1, '#fff'); text(g, scored ? 20 : 14, mid - 36, y + 5, u, '#fff', { align: 'right' }); text(g, 'CPU', mid + 97, y + 9, 1, '#fff', { align: 'right' }); text(g, 17, mid + 37, y + 5, u, '#fff');
    text(g, 'Q4', mid, y + 4, 1, INK, { align: 'center' }); text(g, '0:' + String(Math.max(31, 41 - Math.floor(Math.max(0, t - SNAP)))), mid, y + 13, 1, INK, { align: 'center' });
    if (t < CATCH) { plate(mid - 26, y + h + 4, 52, 13, '#24408f'); text(g, '3RD & 8', mid, y + h + 7, 1, '#ffe14a', { align: 'center' }); }
    if (tall && t > 2.3 && t < THROW) { text(g, 'DRAG TO THE SPOT', mid, v.h * 0.885, 2, '#fff6e9', { ...E, align: 'center' }); text(g, 'LET GO TO THROW', mid, v.h * 0.885 + 22, 2, '#ffe14a', { ...E, align: 'center' }); }
    if (t > SCORE + 0.1) {
      const k = t - SCORE - 0.1, r = rng(3), pop = k < 0.12 ? 0.5 : k < 0.2 ? 1.25 : 1, U = Math.max(2, Math.round((W / (tall ? 68 : 100)) * pop)), Y = v.h * (tall ? 0.235 : this.corner ? 0.165 : 0.2);
      for (let i = 0; i < 90; i++) { const x = r() * W + Math.sin(k * 3 + i) * 8, q = -20 - r() * v.h * 0.5 + k * (110 + r() * 60), f = ['#ffcb2e', '#2f7fe8', '#ffffff', '#ff7d6b', '#7be08a'][i % 5]; g.fillStyle = f; g.fillRect(Math.round(x), Math.round(q), 3, Math.abs(Math.sin(k * 7 + i)) > 0.5 ? 4 : 2); }
      text(g, 'TOUCHDOWN!', W / 2, Y, U, '#ffcb2e', { align: 'center', edge: INK, lit: '#fff0a0' });
    }
    if (t > LAST - 0.35 || t < 0.3) { g.fillStyle = INK; const k = t < 1 ? 1 - t / 0.3 : (t - LAST + 0.35) / 0.35; g.globalAlpha = clamp(k, 0, 1); g.fillRect(0, 0, W, v.h); g.globalAlpha = 1; }
  }
}
