// The same art from above, for playing: the camera is high behind the quarterback, so the whole
// width of the field and every receiver is in view. Here u is yards across (0 = the middle,
// + = right), x yards upfield from the line of scrimmage, z height.
const TX = 12, TU = 52, TB = -44, TT = 46; // the field picture: dots a yard, half its width, bottom and top in yards
const BACKLINE = GOAL + 10, SIDE = 26.65;

function lensTop(w, h) {
  const tall = h > w, p = 1.02, D = 95, v = { w, h, tall, cam: 0, sn: Math.sin(p), cs: Math.cos(p), D, f: (w / (tall ? 48 : 78)) * D };
  v.cy = h * (tall ? 0.6 : 0.64);
  v.scale = (x, z = 0) => v.f / (D + (x - v.cam) * v.cs - z * v.sn);
  v.sx = (u, x, z = 0) => w / 2 + u * v.scale(x, z);
  v.sy = (x, z = 0) => v.cy - ((x - v.cam) * v.sn + z * v.cs) * v.scale(x, z);
  return v;
}

function paintTop(A) {
  const c = canvas(TU * 2 * TX, (TT - TB) * TX), g = c.getContext('2d'), r = rng(5), [a, b] = A.grass, white = '#fbf8ef';
  const box = (u, x, w, h, f) => { g.fillStyle = f; g.fillRect(Math.round((u + TU) * TX), Math.round((TT - x - h) * TX), Math.max(1, Math.round(w * TX)), Math.max(1, Math.round(h * TX))); };
  const letters = (s, u, x, w, h, f) => [...s].forEach((ch, i) => { for (let k = 0; k < 35; k++) if (FONT[ch][k] === '1') box(u + (i * 6 + (k % 5)) * w, x + (6 - ((k / 5) | 0)) * h, w + 0.03, h + 0.03, f); });
  box(-TU, TB, TU * 2, TT - TB, shade(b, -0.1));
  for (let i = -14; i * 5 + GOAL < BACKLINE; i++) box(-SIDE, GOAL + i * 5, SIDE * 2, 5, i & 1 ? a : b);
  for (let i = 0; i < 7000; i++) { const q = r(); box(-TU + r() * TU * 2, TB + r() * (TT - TB), 0.09, 0.14 + r() * 0.35, q < 0.5 ? shade(b, -0.12) : q < 0.92 ? shade(a, 0.12) : shade(a, 0.24)); }
  const team = KIT.you.helmet; box(-SIDE, GOAL, SIDE * 2, 10, team); for (let q = 0; q < 900; q++) box(-SIDE + r() * SIDE * 2, GOAL + r() * 9.6, 0.09, 0.3, shade(team, r() < 0.5 ? 0.12 : -0.14));
  letters('HOME', -17.2, GOAL + 1.9, 1.5, 0.9, shade(team, -0.35)); letters('HOME', -17.4, GOAL + 2.2, 1.5, 0.9, white);
  for (let i = -13; i <= 0; i++) { const x = GOAL + i * 5, n = -i * 5; box(-SIDE, x - 0.12, SIDE * 2, i ? 0.25 : 0.5, white); if (i && n % 10 === 0) for (const u of [-20.4, 15.2]) letters(String(n > 50 ? 100 - n : n), u, x - 1.25, 0.48, 0.36, white); }
  for (let x = TB; x < GOAL; x++) for (const u of [-SIDE + 0.3, -6.6, 5.9, SIDE - 1]) box(u, x - 0.07, 0.7, 0.16, white);
  for (const u of [-SIDE - 1, SIDE]) box(u, TB, 1, BACKLINE + 1 - TB, white); box(-SIDE - 1, BACKLINE, SIDE * 2 + 2, 1, white);
  box(-SIDE, -0.13, SIDE * 2, 0.28, '#3f8cff'); box(-SIDE, 7.87, SIDE * 2, 0.32, '#ffd83d');
  // the side stands, straight from above
  for (const side of [-1, 1]) { const w = (TU - 32.5) * TX, p = new Px(Math.ceil(w), (TT - TB) * TX), kr = rng(side + 9); p.rect(0, 0, w, p.h, shade('#3b4170', A.dim - 0.1)); for (let y = 8; y < p.h; y += 17) for (let x = 10 + ((y / 17) & 1) * 6; x < w - 4; x += 14) fan(p, x + kr() * 3, y + kr() * 3, kr, A.dim - 0.16, 1); p.bake(); const X = side < 0 ? 0 : Math.round((TU + 32.5) * TX); g.drawImage(p.cv, X, 0); g.fillStyle = shade('#24408f', A.dim * 0.6); g.fillRect(side < 0 ? w - 8 : X, 0, 10, p.h); g.fillStyle = shade('#5f8bf0', A.dim * 0.6); g.fillRect(side < 0 ? w - 8 : X, 0, 2, p.h); }
  return c;
}

/** A small player seen from high behind: view 'back', 'front' or 'side' (facing right). About 42 dots tall. */
function small(g, look, view, pose, a, k, ball, flip) {
  const T = look.kit || KIT[look.team], big = look.big ? 1 : 0, sk = tone(SKIN[look.skin]), jer = tone(T.jersey), dark = tone(shade(T.jersey, -0.16)), pan = tone(T.pants, 0.8), panD = tone(shade(T.pants, -0.14), 0.8), sock = tone(T.sock), shoe = tone(T.shoe), H = look.helmet || T.helmet;
  g.clear(); g.zoom = k; g.ox = OX; g.oy = OY;
  const X = OX, Y = OY, run = pose === 'run' || pose === 'carry', s = run ? Math.sin(a) : pose === 'push' ? Math.sin(a) * 0.6 : 0, c = run ? Math.cos(a) : 0, low = pose === 'stance' ? 6 : pose === 'push' ? 3 : pose === 'split' ? 2 : 0, bob = run ? Math.abs(c) * 1.6 : 0;
  const W = 7.5 + big * 2.6, hip = Y - 12 + low * 0.7 - bob, sh = Y - 22 + low - bob, up = view === 'back' ? -1 : 1; // up: which way 'forward' is on the screen
  if (pose === 'dive') { // flat out, along the way he was going
    const d = view === 'side' ? [1, 0.12] : [0.25, up * 0.9], P = (q, n = 0) => [X + d[0] * q - d[1] * n, Y - 7 + d[1] * q + d[0] * n];
    for (const n of [-3, 3]) { g.limb(...P(-20, n * 1.5), ...P(-26, n * 1.7), 2.6, 2.2, sock); g.limb(...P(-26, n * 1.7), ...P(-28, n * 1.7), 2.2, 2, shoe); g.limb(...P(-8, n), ...P(-20, n * 1.5), 4.2, 3.3, pan); g.limb(...P(6, n * 2.6), ...P(23, n * 2.9), 2.7, 2.3, sk); g.limb(...P(3, n * 2.3), ...P(10, n * 2.8), 3.6, 3.2, jer); }
    g.limb(...P(-6), ...P(4), 5.6, 7.4, jer); g.oval(...P(13), 7.4, 7.4, tone(H)); g.limb(...P(8), ...P(18), 0.9, 0.9, tone(T.stripe, 0.4)); g.outline(INK); return;
  }
  const leg = (side, m) => {
    if (view === 'side') { const fx = X + m * 9 + side, lift = Math.max(0, side > 0 ? -c : c) * 5; g.limb(X + side, hip, X + m * 5 + side + 1.5, Y - 6 - lift * 0.6, 4 + big, 3.3 + big * 0.6, side < 0 ? pan : panD); g.limb(X + m * 5 + side + 1.5, Y - 6 - lift * 0.6, fx, Y - 1.5 - lift, 2.8 + big * 0.5, 2.3, sock); g.limb(fx, Y - 1 - lift, fx + 2.5, Y - 1 - lift, 2, 1.7, shoe); return; }
    const x = X + side * (3.6 + big * 1.4 + (pose === 'stance' || pose === 'push' ? 1.4 : 0)), fy = Y - 1.5 + m * 3.4 * -up * -1 - (run ? Math.max(0, m * up) * 3 : 0);
    g.limb(x, hip, x + side * 0.4, Y - 6 + m * 1.6, 4 + big, 3.4 + big * 0.6, pan); g.limb(x + side * 0.4, Y - 6 + m * 1.6, x + side * 0.5, fy, 2.8 + big * 0.5, 2.4, sock); g.limb(x + side * 0.5, fy, x + side * 0.5, fy + 0.6, 2.4, 2.4, shoe);
  };
  const arm = (side, m) => {
    const sx = view === 'side' ? X + side * 1.5 : X + side * (W + 0.6), sy = sh + 2; let ex, ey, hx, hy; // elbow, hand
    if (pose === 'leap' || pose === 'cheer') { ex = sx + side * 2; ey = sh - 5; hx = sx + side * (pose === 'leap' ? -0.5 : 1.5); hy = sh - 15; }
    else if (pose === 'push') { ex = sx + side * 1.5; ey = sy + (view === 'back' ? -1 : 4); hx = sx - side * 2.5; hy = view === 'back' ? sh - 7 + s * side : sh + 9 + s * side; if (view === 'side') { ex = sx + 6; ey = sy + 1; hx = sx + 12; hy = sy - 1; } }
    else if (pose === 'cock' && side > 0) { ex = sx + 4; ey = sh - 1; hx = sx + 2; hy = sh - 9; }
    else if (pose === 'throw' && side > 0) { ex = sx + 1; ey = sh - 6; hx = sx - 2; hy = sh - 15; }
    else if (pose === 'hold') { ex = sx + side; ey = sy + 5; hx = X + side * 3; hy = sy + 5; }
    else if (pose === 'stance') { ex = sx; ey = sy + 5; hx = sx - side * 2; hy = view === 'back' ? sy + 3 : Y - 2; }
    else if (view === 'side') { ex = sx - m * 5; ey = sy + 5; hx = sx - m * 5 + 4 + m; hy = sy + 7 - Math.max(0, -m) * 4; if (pose === 'carry' && side < 0) { ex = sx - 2; hx = sx + 5; hy = sy + 5; } }
    else { ex = sx + side * 1.8; ey = sy + 5; hx = sx + side * 0.6; hy = sy + 9 - m * 3.4; if (pose === 'carry' && side > 0) { hx = sx - 2; hy = sy + 6; } }
    g.limb(ex, ey, hx, hy, 2.6 + big * 0.6, 2.2 + big * 0.4, sk); if (ball && side > 0 && view !== 'side') football(g, hx + (ball === 'tuck' ? 1 : pose === 'hold' ? -3 : 0), hy - 1); if (ball && side < 0 && view === 'side') football(g, hx + 1, hy - 2);
    g.oval(hx, hy, 2.5 + big * 0.3, 2.5 + big * 0.3, sk); g.limb(sx, sy, lerp(sx, ex, 0.8), lerp(sy, ey, 0.8), 3.8 + big, 3.3 + big * 0.8, view === 'side' && side > 0 ? dark : jer);
  };
  const far = view === 'side' ? 1 : view === 'back' ? 1 : -1;
  const reach = pose === 'push' && view === 'back'; // hands out in front are behind him, seen from behind
  if (view === 'side') arm(1, -s); else if (reach) { arm(-1, 0); arm(1, 0); }
  leg(far, -s * far); leg(-far, s * far);
  g.limb(X, hip - 1, X, hip, W * 0.82, W * 0.82, pan);
  if (view === 'side') { g.limb(X, hip - 4, X + 1.5, sh + 2, 5.6 + big * 2.4, 6.4 + big * 2, jer); g.limb(X - 2, sh + 1.5, X + 4, sh + 1.5, 4.6 + big, 4.6 + big, jer); }
  else { g.limb(X - 1.5, hip - 4, X + 1.5, hip - 4, W * 0.8, W * 0.8, jer); g.limb(X - W + 1, sh + 2, X + W - 1, sh + 2, 4.6 + big * 0.6, 4.6 + big * 0.6, jer); g.limb(X - W, sh + 5.6, X - W + 1.6, sh + 6, 0.6, 0.6, tone(T.trim, 0.4)); }
  if (view !== 'side' && !reach) { arm(-1, s); arm(1, -s); }
  if (look.num != null && view !== 'side') { const str = String(look.num), [cx, cy] = g.z(X, sh + 8.4), w = str.length * 6 - 1, n = col(T.num); [...str].forEach((ch, i) => { for (let q = 0; q < 35; q++) if (FONT[ch][q] === '1') { const u = i * 6 + (q % 5) - (w - 1) / 2; g.set(Math.round(cx) + (flip ? -u : u), Math.round(cy) - 3 + ((q / 5) | 0), n); } }); }
  // the head, a good size so you can tell who's who
  const hx = X + (view === 'side' ? 3 : 0), hy = sh - 6.5 + (view === 'back' ? low * 0.2 : low * 0.5), st = tone(look.helmet ? KIT[look.team].helmet : T.stripe, 0.4);
  if (look.cap) { g.oval(hx, hy, 6.6, 7, sk); g.limb(hx - 3, hy - 4, hx + 3, hy - 4, 4, 4, tone(H)); if (view === 'front') g.limb(hx - 4, hy - 0.5, hx + 4, hy - 0.5, 1.1, 1.1, tone(H)); }
  else {
    g.oval(hx, hy, 8, 7.8, tone(H));
    if (view === 'back') g.limb(hx, hy - 6.8, hx, hy + 5, 1, 1, st);
    else if (view === 'front') { g.limb(hx, hy - 7, hx, hy - 3.6, 1, 1, st); g.oval(hx, hy + 2.4, 5.2, 4.2, [sk[1], sk[1], sk[1]]); g.rect(hx - 3, hy + 0.6, 1.6, 2.2, INK); g.rect(hx + 1.6, hy + 0.6, 1.6, 2.2, INK); g.limb(hx - 4.4, hy + 5, hx + 4.4, hy + 5, 0.7, 0.7, tone('#e6eaf4', 0.4)); }
    else { g.limb(hx - 5, hy - 5.4, hx + 3.6, hy - 6.6, 0.9, 0.9, st); g.oval(hx + 4.2, hy + 1.8, 3.9, 4.2, [sk[1], sk[1], sk[1]]); g.rect(hx + 4.4, hy + 0.2, 1.6, 2.2, INK); g.limb(hx + 3, hy + 5, hx + 8, hy + 4.4, 0.7, 0.7, tone('#e6eaf4', 0.4)); }
  }
  if (view === 'side') arm(-1, s);
  g.outline(INK);
}

const PLAYTOP = (() => {
  const L = Object.fromEntries(PLAY.map((p) => [p.id, p])), go = (id, at, pose) => ({ id, look: L[id].look, do: pose || L[id].do, face: L[id].face, at });
  return [
    go('qb', [[0, 0, -5.4], [1.6, 0, -5.4], [2.6, 0, -9], [3.1, 0.2, -8.8], [3.5, 0.5, -7.8], [6.2, 0.5, -7.6], [8, 1, -2]]),
    go('rb', [[0, -4, -5.8], [1.6, -4, -5.8], [2.3, -2.6, -4.6], [4.4, -2.6, -5.2], [9, -2, -4]]),
    ...[-2, -1, 0, 1, 2].map((k) => go('ol' + k, [[0, k * 2.9, -1.1], [1.55, k * 2.9, -1.1], [2.3, k * 3.2, -2 - Math.abs(k) * 0.4], [4.3, k * 3.3, -3.4 - Math.abs(k) * 0.4], [9, k * 3.3, -2]])),
    ...[-1.5, -0.5, 0.5, 1.5].map((k, i) => go('dl' + i, [[0, k * 3.1, 1.5], [1.6, k * 3.1, 1.5], [2.3, k * 3.7, 0.7], [4.3, k * 3.9, -0.6], [9, k * 3.9, 0.5]])),
    go('te', [[0, 9, -1], [1.55, 9, -1], [2.7, 9.4, 5.5], [3.6, 4, 8], [4.6, -2, 9], [6.4, 2, 17], [9, 5, 20]]),
    go('wr', [[0, 20.5, -1.2], [1.55, 20.5, -1.2], [2.9, 20.4, 8.4], [CATCH, 12.6, 16.8], [5, 11.6, 18.4], [SCORE, 11, 25.6], [6.5, 10.6, 27.2]]),
    go('slot', [[0, -13, -1.6], [1.55, -13, -1.6], [2.3, -13, 3.6], [4.5, -4, 9], [6.4, 4, 19], [9, 6.8, 24]]),
    go('far', [[0, -21.5, -1.2], [1.55, -21.5, -1.2], [4.6, -20.6, 18], [6.6, -4, 24.6], [9, 3, 26]]),
    go('lb1', [[0, -0.5, 5.6], [1.7, -0.5, 5.6], [2.4, -2.5, -1.9], [4.4, -2.4, -2.6], [9, -2, -1.4]]),
    go('lb2', [[0, 7, 5.4], [1.8, 7, 5.4], [3.2, 6, 10], [4.8, 4, 10.8], [6.4, 8, 18], [7, 8, 18.6]]),
    go('lb3', [[0, -8, 5.4], [1.8, -8, 5.4], [4.4, -5.4, 10.8], [6.4, 1, 18], [7, 1, 18.4]]),
    go('cb1', [[0, 19.6, 5.6], [1.75, 19.6, 5.6], [3, 20.2, 11], [CATCH, 14.4, 15.2], [5.1, 12.4, 17.4], [9, 12.4, 17.4]]),
    go('cb2', [[0, -21, 5.6], [1.75, -21, 5.6], [4.6, -19.4, 19.2], [6.4, -4, 21.5], [7, -3.4, 21.8]]),
    go('s1', [[0, 9, 14], [2.4, 8.6, 14.6], [3.4, 7.6, 17], [4.8, 8.4, 21], [5.4, 9.6, 23.2], [9, 9.6, 23.4]]),
    go('s2', [[0, -9, 14.6], [2.4, -9, 15], [4.6, -3, 18], [6.4, 4, 23], [7, 4.4, 23]]),
  ];
})();
const CAMTOP = [[0, 0], [2.6, 1.5], [3.4, 3], [CATCH, 12], [5.2, 15], [SCORE, 19], [LAST, 19.5]];

class TopScene extends Scene {
  get corner() { return true; } // sideways, the score goes in the corner, clear of the field
  reset() {
    this.t = 0; this.puffs = []; this.camX = CAMTOP[0][1];
    this.men = PLAYTOP.map((p) => ({ p, u: p.at[0][1], x: p.at[0][2], vu: 0, vx: 0, z: 0, run: Math.abs(p.at[0][1] * 3) % TAU, view: p.look.team === 'you' ? 'back' : 'front', flip: false, pics: [new Px(SIZE, SIZE, true), new Px(SIZE, SIZE, true)], turn: 0 }));
    const r = rng(8); this.side ??= Array.from({ length: 18 }, (_, i) => ({ u: (i & 1 ? 1 : -1) * (29.6 + ((i >> 1) % 2) * 0.9), x: -17 + (i >> 1) * 4.4 + r() * 1.6, look: { team: i & 1 ? 'cpu' : 'you', num: 10 + ((i * 17) % 88), skin: i % 5, big: i % 4 === 0 }, pic: new Px(SIZE, SIZE) }));
  }
  size(w, h) { super.size(w, h); this.v = lensTop(w, h); }
  step(dt) {
    this.clock += dt; if (this.t > 4.3 && this.t < 4.72) dt *= 0.45; this.t += dt; const t = this.t; if (t > LAST) return this.reset();
    this.camX = lerp(this.camX, track(CAMTOP, t)[0], 1 - Math.exp(-6 * dt));
    for (const m of this.men) {
      const [gu, gx] = track(m.p.at, t), f = 1 - Math.exp(-13 * dt), ou = m.u, ox = m.x, i = when(m.p.do, t), pose = m.p.do[i][1], since = t - m.p.do[i][0];
      m.u = lerp(m.u, gu, f); m.x = lerp(m.x, gx, f); m.vu = lerp(m.vu, (m.u - ou) / dt, 0.25); m.vx = lerp(m.vx, (m.x - ox) / dt, 0.25);
      const speed = Math.hypot(m.vu, m.vx), moving = speed > 1.3; m.run += dt * (pose === 'push' ? 11 : 5 + speed * 0.95); m.z = 0; m.pose = pose;
      if (!m.p.face && moving && pose !== 'dive') { const side = Math.abs(m.vu) > Math.abs(m.vx) * (m.view === 'side' ? 0.8 : 1.25); m.view = side ? 'side' : m.vx > 0 ? 'back' : 'front'; if (side) m.flip = m.vu < 0; else m.flip = false; }
      if (pose === 'run' || pose === 'idle') m.pose = moving ? (this.has(m) ? 'carry' : 'run') : pose === 'run' ? 'split' : 'idle';
      if (pose === 'gun') m.pose = 'hold'; if (pose === 'follow') m.pose = 'idle';
      if (pose === 'leap') { m.z = Math.sin(clamp(since / 0.42, 0, 1) * Math.PI) * 1.1; m.view = 'front'; m.flip = false; }
      if (pose === 'cheer') { m.z = Math.abs(Math.sin((t + m.run * 0.02) * 6.5)) * 0.6; m.view = 'front'; m.flip = false; }
      if (pose === 'dive' && since > 0.3 && since < 0.36) for (let q = 0; q < 3; q++) this.puffs.push({ x: m.u + q - 1, y: m.x, a: 0, s: 1.5 });
      if (m.pose === 'run' && speed > 6 && Math.random() < dt * 4) this.puffs.push({ x: m.u, y: m.x - 0.3, a: 0, s: 1 });
    }
    for (const q of this.puffs) q.a += dt * 2.2; this.puffs = this.puffs.filter((q) => q.a < 1);
  }
  ball() {
    const t = this.t; if (t < SNAP) return [0, -0.2, 0.2, 0]; if (t < SNAP + 0.2) { const k = (t - SNAP) / 0.2; return [0, lerp(-0.5, -5, k), 1.2, 0]; }
    if (t >= THROW && t < CATCH) { const k = (t - THROW) / (CATCH - THROW); return [lerp(1, 12.7, k), lerp(-7.6, 16.6, k), lerp(3, 4, k) + Math.sin(k * Math.PI) * 5, 0.95]; }
    return null;
  }
  draw() {
    const { g, v } = this, W = v.w, H = v.h, key = `${W}x${H}${this.time}`, hype = this.hype(), R = Math.round;
    if (this.layers?.key !== key) { const A = AIR[this.time], r = rng(11), L = (this.layers = { key, A, field: paintTop(A), rows: [] }); for (let i = 0; i < 16; i++) { const pics = [0, 1].map(() => new Px(520, 40)); let x = 8; for (let n = 0; x < 510; n++) { fan(pics[n & 1], x, 18 + r() * 2, r, A.dim - 0.14 - i * 0.02, 1); x += 11 + r() * 3.4; } L.rows.push(pics.map((p) => p.bake())); } const sk = new Px(W, Math.round(H * 0.36)); sk.fade(0, 0, W, sk.h, A.sky); L.sky = sk.bake(); const cl = new Px(84, 34); for (const [x, q, w] of [[20, 22, 11], [36, 15, 14], [54, 19, 12], [67, 24, 8], [10, 26, 6]]) cl.oval(x, q, w, w * 0.72, [A.cloud, shade(A.cloud, -0.04), shade(A.cloud, -0.12)]); for (let x = 0; x < 84; x++) for (let q = 28; q < 34; q++) cl.d[q * 84 + x] = 0; L.cloud = cl.bake(); }
    const L = this.layers, A = L.A; v.cam = this.camX; g.imageSmoothingEnabled = false;
    // the grass, a line of dots at a time
    const wall = R(v.sy(BACKLINE + 4.4));
    for (let Y = Math.max(0, wall); Y < H; Y++) { const q = (v.cy - Y) / v.f, dx = (q * v.D) / (v.sn - q * v.cs), s = v.f / (v.D + dx * v.cs), row = Math.floor((TT - (v.cam + dx)) * TX), w = W / s; g.drawImage(L.field, (TU - w / 2) * TX, clamp(row, 0, L.field.height - 1), w * TX, 1, 0, Y, W, 1); }
    if (wall > 0) { // the stands behind the end zone
      const s = v.scale(BACKLINE + 4.4), h = R(2 * s), deep = 8, rim = wall - h - deep * 13 - 10; g.save(); g.beginPath(); g.rect(0, 0, W, wall); g.clip(); g.drawImage(L.sky, 0, 0);
      for (const [q, y] of [[40, 0.08], [250, 0.4]]) g.drawImage(L.cloud, R(((q + this.clock * 3) % (W + 90)) - 88), R(Math.max(20, rim) * y));
      g.fillStyle = shade('#3b4170', A.dim - 0.1); g.fillRect(0, rim, W, wall); g.fillStyle = shade('#c9cfe6', A.dim); g.fillRect(0, rim - 3, W, 3);
      for (let i = deep - 1; i >= 0; i--) { const y = wall - h - i * 13; if (y < -30) continue; g.fillStyle = shade('#4a4f78', A.dim - 0.25 - i * 0.01); g.fillRect(0, y - 3, W, 20); L.rows[i].forEach((p, n) => { const bob = R(Math.abs(Math.sin(this.clock * (5 + hype * 4) + n * 1.7 + i * 1.3)) * hype * 4); for (let x = -((i * 37) % 60); x < W; x += 510) g.drawImage(p, x, y - 18 - bob); }); }
      g.fillStyle = shade('#24408f', A.dim * 0.6); g.fillRect(0, wall - h, W, h); g.fillStyle = shade('#5f8bf0', A.dim * 0.6); g.fillRect(0, wall - h, W, 2); g.fillStyle = shade('#172a63', A.dim); g.fillRect(0, wall - 2, W, 3); for (let x = W / 2 % 130; x < W + 60; x += 130) text(g, 'GO TEAM', x, wall - h + (h - 7) / 2, 1, shade('#ffcb2e', A.dim * 0.4), { align: 'center' });
      g.restore();
    }
    const jobs = [];
    for (const b of this.side) jobs.push([b.x, () => { const cheer = b.look.team === 'you' && this.t > SCORE - 0.2; this.one(b, 'front', cheer ? 'cheer' : 'idle', b.u, b.x, cheer ? Math.abs(Math.sin(this.clock * 7 + b.x)) * 0.6 : 0, false, b.pic, null); }]);
    for (const m of this.men) jobs.push([m.x, () => { m.turn ^= 1; this.one(m, m.view, m.pose, m.u, m.x, m.z, m.flip, m.pics[m.turn], this.has(m) ? (m.p.id === 'wr' ? 'tuck' : 'hold') : null, m.run); }]);
    for (const x of [GOAL, BACKLINE]) for (const u of [-SIDE, SIDE]) jobs.push([x, () => { const X = R(v.sx(u, x)), Y = R(v.sy(x)); g.fillStyle = INK; g.fillRect(X - 3, Y - 10, 6, 11); g.fillStyle = '#ff8a2e'; g.fillRect(X - 2, Y - 9, 4, 9); }]);
    jobs.push([BACKLINE + 0.1, () => this.post()]);
    if (this.t > 2.3 && this.t < CATCH) this.aim(true);
    jobs.sort((a, b) => b[0] - a[0]).forEach((j) => j[1]());
    for (const q of this.puffs) { const s = v.scale(q.y), X = v.sx(q.x, q.y), Y = v.sy(q.y), r = (0.15 + q.a * 0.35) * s * q.s; g.fillStyle = `rgba(240,248,214,${0.45 * (1 - q.a)})`; for (const [a, b] of [[-1, 0], [0.9, -0.3], [0, -0.9]]) g.fillRect(R(X + a * r), R(Y + b * r * 0.7), Math.max(2, R(r)), Math.max(2, R(r * 0.8))); }
    const b = this.ball(); if (b) this.flying(b);
    if (this.t > 2.3 && this.t < THROW) this.aim(false);
    if (A.tint) { g.fillStyle = A.tint; g.fillRect(0, 0, W, H); }
    this.hud();
  }
  one(m, view, pose, u, x, z, flip, pic, ball, run = 0) {
    const { g, v } = this, s = v.scale(x), k = (s * 4.9) / 42, X = R0(v.sx(u, x)), Y = R0(v.sy(x)), look = m.look || m.p.look, w = (look.big ? 13 : 10.5) * k * (pose === 'dive' ? 1.6 : 1); if (Y < -50 || Y > v.h + 60 || X < -40 || X > v.w + 40) return;
    const h = Math.round(w * 0.42); g.fillStyle = 'rgba(20,40,50,0.32)'; for (let j = -h; j <= h; j++) { const q = Math.round(w * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); g.fillRect(X - q + 2, Y + j - 1, q * 2, 1); }
    small(pic, look, view, pose, run, k, ball, flip); const c = pic.bake(), top = Y - Math.round(z * s * v.cs); if (flip) { g.save(); g.translate(X, top); g.scale(-1, 1); g.drawImage(c, -OX, -OY); g.restore(); } else g.drawImage(c, X - OX, top - OY);
  }
  flying([u, x, z, a]) {
    const { g, v } = this, X = R0(v.sx(u, x, z)), Y = R0(v.sy(x, z)), G = R0(v.sy(x)), S = R0(v.sx(u, x)); g.fillStyle = 'rgba(20,40,50,0.4)'; g.fillRect(S - 4, G - 1, 8, 3);
    if (this.t > THROW) for (let i = 1; i < 9; i++) { const k = (this.t - THROW - i * 0.03) / (CATCH - THROW); if (k < 0) break; const q = Math.max(1, 4 - (i >> 1)), xx = lerp(-7.6, 16.6, k), zz = lerp(3, 4, k) + Math.sin(k * Math.PI) * 5; g.fillStyle = `rgba(255,250,235,${0.55 - i * 0.06})`; g.fillRect(R0(v.sx(lerp(1, 12.7, k), xx, zz)) - (q >> 1), R0(v.sy(xx, zz)) - (q >> 1), q, q); }
    this.ballPic ??= new Px(40, 40, true); const p = this.ballPic, r = 4.6 + z * 0.32, dx = Math.cos(a) * r, dy = -Math.sin(a) * r, br = tone('#a9542f'); p.clear(); p.limb(20 - dx * 0.55, 20 - dy * 0.55, 20 + dx * 0.55, 20 + dy * 0.55, r * 0.58, r * 0.58, br); p.limb(20 - dx * 1.1, 20 - dy * 1.1, 20 + dx * 1.1, 20 + dy * 1.1, r * 0.25, r * 0.25, br); p.limb(20 - dx * 0.25, 20 - dy * 0.25, 20 + dx * 0.25, 20 + dy * 0.25, 0.5, 0.5, tone('#fff6e9', 0)); p.outline(INK); g.drawImage(p.bake(), X - 20, Y - 20);
  }
  post() {
    const { g, v } = this, bar = (a, b) => { const x0 = R0(Math.min(a[0], b[0])), y0 = R0(Math.min(a[1], b[1])), w = R0(Math.abs(a[0] - b[0])), h = R0(Math.abs(a[1] - b[1])); return [x0, y0, w, h]; }, P = (u, z) => [v.sx(u, BACKLINE, z), v.sy(BACKLINE, z)];
    const parts = [bar(P(0, 0), P(0, 3.4)), bar(P(-3.1, 3.4), P(3.1, 3.4)), bar(P(-3.1, 3.4), P(-3.1, 13)), bar(P(3.1, 3.4), P(3.1, 13))];
    for (const [o, f] of [[3, INK], [2, '#ffcb2e'], [1, '#fff0a8']]) for (const [x, y, w, h] of parts) { g.fillStyle = f; if (o === 1) g.fillRect(x - 1, y - 1, Math.max(1, w), Math.max(1, h)); else g.fillRect(x - o + 1, y - o + 1, w + o * 2 - 1, h + o * 2 - 1); }
  }
  aim(ground) {
    const { g, v } = this, k = smooth((this.t - 2.3) / 0.8), tu = lerp(16, 12.7, k), tx = lerp(8, 16.6, k), s = v.scale(tx), pulse = 1 + Math.sin(this.clock * 9) * 0.06;
    if (ground) { for (const [q, f] of [[2, INK], [0, this.t > THROW ? '#ffffff' : '#ffe14a']]) { g.fillStyle = f; for (let i = 0; i < 44; i++) { const a = (i / 44) * TAU, r = 2.5 * s * pulse; g.fillRect(R0(v.sx(tu, tx) + Math.cos(a) * r) - 1 - q / 2, R0(v.sy(tx) + Math.sin(a) * r * v.sn) - 1 - q / 2, 2 + q, 2 + q); } } return; }
    const qb = this.men[0]; for (let i = 2; i < 17; i++) { const q = i / 17, u = lerp(qb.u + 0.6, tu, q), x = lerp(qb.x, tx, q), z = lerp(3, 0.4, q) + Math.sin(q * Math.PI) * 6 * k, X = R0(v.sx(u, x, z)), Y = R0(v.sy(x, z)); g.fillStyle = INK; g.fillRect(X - 2, Y - 2, 5, 5); g.fillStyle = '#ffe14a'; g.fillRect(X - 1, Y - 1, 3, 3); }
  }
}
const R0 = Math.round;
