// The view for playing: low behind the quarterback, phone held sideways. The players are the
// sideline ones (same skeleton, sizes and poses), but with width as well, so they can be seen
// from any side. u: yards across (0 = the middle, + = right), x: yards upfield, z: height.
const TX = 18, TU = 44, TB = -30, TT = 44; // the field picture: dots a yard, half its width, bottom and top in yards
const BACKLINE = GOAL + 10, SIDE = 26.65, R = Math.round;
const TINY = { 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110', 4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001110' };
const ROUTE = { te: '#ff9a3c', wr: '#ffe14a', slot: '#ff8fc0', far: '#8ff0ff' };

function lensBack(w, h) {
  const p = 0.53, D = 35, v = { w, h, cam: 0, side: 0, zoom: 1, sn: Math.sin(p), cs: Math.cos(p), D, cy: h * 0.715 };
  v.f = (w / 43.5) * D;
  v.scale = (x, z = 0) => (v.f * v.zoom) / (D + (x - v.cam) * v.cs - z * v.sn);
  v.sx = (u, x, z = 0) => w / 2 + (u - v.side) * v.scale(x, z);
  v.sy = (x, z = 0) => v.cy - ((x - v.cam) * v.sn + z * v.cs) * v.scale(x, z);
  return v;
}

function paintLong(A) {
  const c = canvas(TU * 2 * TX, (TT - TB) * TX), g = c.getContext('2d'), r = rng(5), [a, b] = A.grass, white = '#fbf8ef';
  const box = (u, x, w, h, f) => { g.fillStyle = f; g.fillRect(R((u + TU) * TX), R((TT - x - h) * TX), Math.max(1, R(w * TX)), Math.max(1, R(h * TX))); };
  const letters = (s, u, x, w, h, f) => [...s].forEach((ch, i) => { for (let k = 0; k < 35; k++) if (FONT[ch][k] === '1') box(u + (i * 6 + (k % 5)) * w, x + (6 - ((k / 5) | 0)) * h, w + 0.03, h + 0.03, f); });
  box(-TU, TB, TU * 2, TT - TB, shade(b, -0.1));
  for (let i = -11; i * 5 + GOAL < BACKLINE; i++) box(-SIDE, GOAL + i * 5, SIDE * 2, 5, i & 1 ? a : b);
  for (let i = 0; i < 8000; i++) { const q = r(); box(-TU + r() * TU * 2, TB + r() * (TT - TB), 0.12 + r() * 0.5, 0.1, q < 0.5 ? shade(b, -0.12) : q < 0.9 ? shade(a, 0.12) : shade(a, 0.24)); }
  for (let i = 0; i < 70; i++) box(-5 + r() * 10, TB + r() * 50, 0.5 + r() * 0.8, 0.12, shade('#9fae58', -0.06));
  const team = KIT.you.helmet; box(-SIDE, GOAL, SIDE * 2, 10, team); for (let q = 0; q < 1100; q++) box(-SIDE + r() * SIDE * 2, GOAL + r() * 9.6, 0.3, 0.1, shade(team, r() < 0.5 ? 0.12 : -0.14));
  letters('HOME', -17.2, GOAL + 1.3, 1.5, 1.05, white);
  for (let i = -10; i <= 0; i++) { const x = GOAL + i * 5, n = -i * 5; box(-SIDE, x - 0.14, SIDE * 2, i ? 0.28 : 0.5, white); if (i && n % 10 === 0) for (const u of [-19.6, 13.6]) letters(String(n > 50 ? 100 - n : n), u, x - 1.9, 0.54, 0.54, white); }
  for (let x = TB; x < GOAL; x++) for (const u of [-SIDE + 0.3, -3.5, 2.8, SIDE - 1]) box(u, x - 0.09, 0.7, 0.2, white);
  for (const u of [-SIDE - 1.2, SIDE]) box(u, TB, 1.2, BACKLINE + 1.2 - TB, white); box(-SIDE - 1.2, BACKLINE, SIDE * 2 + 2.4, 1.2, white);
  box(-SIDE, -0.16, SIDE * 2, 0.32, '#3f8cff'); box(-SIDE, 7.84, SIDE * 2, 0.36, '#ffd83d');
  return c;
}

// How far out to the side the hands go: right, left
const OUT = { hold: [3, -3], gun: [4, -4], push: [6, -6], cheer: [14, -14], leap: [5, -5], hips: [9, -9], stance: [3, -9], cock: [9, -7], throw: [7, -9], follow: [-3, -9], carry: [5, -11], dive: [6, -6] };
/**
 * One player into buffer g, k times life size (life size is about 80 dots), turned by yaw:
 * 0 = his back to us, a quarter turn = facing right, half a turn = facing us. Head can look elsewhere.
 */
function turned(g, look, B, k, yaw, gaze, ball) {
  const T = look.kit || KIT[look.team], big = look.big ? 1 : 0, sn = Math.sin(yaw), cs = Math.cos(yaw), CP = 0.96, SP = 0.3;
  g.clear(); g.zoom = k; g.ox = OX; g.oy = OY;
  /** Forward, to his right, up: where that is in the picture, and how far from us. */
  const at = (f, s, u) => [OX + f * sn + s * cs, OY - u * CP - (f * cs - s * sn) * SP, f * cs - s * sn];
  const limb = (p, q, a, b, t) => g.limb(p[0], p[1], q[0], q[1], a, b, t), mid = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
  const lit = (c, d, m = 1) => tone(d > 2.4 ? shade(c, -0.17) : c, m), parts = [];
  const TOR = 21.5 + big, hf = -Math.sin(B[1]) * 6, hu = B[0], sf = hf + Math.sin(B[1]) * TOR, su = hu + Math.cos(B[1]) * TOR, wide = 7.6 + big * 2.6;
  const leg = (side, fx, fy) => {
    const hs = side * (3.6 + big * 1.5), fs = side * (4 + big * 2 + (B[13] || 0)), [kf, ku, ef, eu] = bend(hf, -hu, hf + fx, -(2.5 + fy), 18, 18, 1);
    const hip = at(hf, hs, hu), knee = at(kf, lerp(hs, fs, 0.5) + side * 1, -ku), foot = at(ef, fs, -eu), toe = at(ef + 5.5, fs + side * 0.8, -eu - 0.8), d = (knee[2] + foot[2]) / 2;
    parts.push([d + 40, () => { limb(knee, mid(knee, foot, 0.84), 4 + big, 2.9 + big * 0.6, lit(T.sock, d)); limb(foot, toe, 2.9, 2.2, lit(T.shoe, d)); limb(hip, knee, 5.6 + big * 1.8, 4.5 + big * 1.1, lit(T.pants, d, 0.8)); }]);
  };
  const arm = (side, af, au, out, way) => {
    const sh = at(sf, side * wide, su - 3), z = 1 + big * 0.06, [jf, ju, ef, eu] = bend(sf, -(su - 3), sf + af * z, -(su - 3 + au * z), 14 * z, 14 * z, way);
    const el = at(jf, side * (wide + 3.4) + (out - side * wide) * 0.3, -ju), ha = at(ef, out + side * big * 1.6, -eu), d = (el[2] + ha[2]) / 2, skin = lit(SKIN[look.skin], d), jer = lit(T.jersey, d), cuff = [mid(sh, el, 0.72), mid(sh, el, 0.86)];
    parts.push([d - (au > 8 ? 1 : 0), () => {
      limb(el, ha, 3 + big * 0.9, 2.4 + big * 0.6, skin);
      if (ball && side > 0) { const q = ball === 'tuck' ? at(ef + 1.5, out + 0.5, -eu + 1.5) : at(ef + 1, out - (ball === 'hold' ? 3 : 0), -eu + 1.5); football(g, q[0], q[1]); }
      g.oval(ha[0], ha[1], 2.9 + big * 0.4, 2.9 + big * 0.4, skin);
      limb(cuff[0], cuff[1], 3.9 + big, 3.7 + big, tone(T.trim, 0.5)); limb(sh, cuff[0], 4.5 + big * 1.2, 3.9 + big, jer);
    }]);
  };
  leg(1, B[7], B[8]); leg(-1, B[9], B[10]);
  arm(1, B[3], B[4], B[11], B[14]); arm(-1, B[5], B[6], B[12], B[15]);
  // the body: seat, shirt narrowing to the waist, shoulders, number
  parts.push([Math.sin(B[1]) * 6 * cs, () => {
    limb(at(hf, 2.6 + big * 1.6, hu), at(hf, -2.6 - big * 1.6, hu), 5.9 + big * 1.6, 5.9 + big * 1.6, tone(T.pants, 0.8));
    const w0 = at(lerp(hf, sf, 0.3), 0, lerp(hu, su, 0.3)), w1 = at(sf, 0, su - 3), jer = tone(T.jersey);
    limb(w0, w1, 6.5 + big * 3, 7.6 + big * 2.4, jer); for (const s of [1, -1]) limb(at(lerp(hf, sf, 0.4), s * (1.4 + big), lerp(hu, su, 0.4)), at(sf, s * (wide - 3), su - 4), 5.6 + big * 1.6, 5.6 + big, jer);
    limb(at(sf, wide - 0.6, su - 1.4), at(sf, -wide + 0.6, su - 1.4), 4.7 + big * 0.8, 4.7 + big * 0.8, jer); limb(at(sf - 4, 0, su - 1.6), at(sf + 4, 0, su - 1.6), 4.8 + big, 4.8 + big, jer);
  }]);
  if (look.num != null && B[1] <= 1.1 && Math.abs(cs) > 0.3) parts.push([k < 0.75 ? -30 : Math.sin(B[1]) * 6 * cs - 0.01, () => {
    const flat = Math.abs(cs) < 0.45, [nx, ny] = at(lerp(hf, sf, 0.6) + (flat ? 1.5 : cs > 0 ? -5 : 5), 0, lerp(hu, su, 0.6)), [cx, cy] = g.z(nx, ny), s = String(look.num), small = k < 0.6, F = small ? TINY : FONT, W = small ? 3 : 5, H = small ? 5 : 7, w = s.length * (W + 1) - 1, n = col(T.num);
    [...s].forEach((ch, i) => { for (let q = 0; q < W * H; q++) if (F[ch][q] === '1') g.set(R(cx - w / 2 + 0.01) + i * (W + 1) + (q % W), R(cy - H / 2) + ((q / W) | 0), n); });
  }]);
  // the head, which can turn on its own
  parts.push([-6, () => {
    const up = B[1] * 0.45 + B[2], hd = [sf + 2 + Math.sin(up) * 11, su - 0.5 + Math.cos(up) * 11], [hx, hy] = at(hd[0], 0, hd[1]), hs = Math.sin(gaze), hc = Math.cos(gaze), H = look.helmet || T.helmet;
    const on = (f, s, u) => [hx + f * hs + s * hc, hy - u - (f * hc - s * hs) * 0.2, f * hc - s * hs], skin = SKIN[look.skin];
    if (look.cap) { g.oval(hx, hy, 7.4, 8.2, tone(skin)); if (hc > 0) g.oval(hx, hy, 7, 6.6, tone(look.hair)); limb([hx - 3.6, hy - 5], [hx + 3.6, hy - 5], 4.2, 4.2, tone(H)); const b0 = on(4, 0, 3.4), b1 = on(11, 0, 3); if (hc < 0.5) limb(b0, b1, 1.6, 1.3, tone(H)); if (hc < 0.3) for (const s of [2.6, -2.6]) { const e = on(6.4, s, 0); if (e[2] < 1.6) g.rect(e[0] - 1, e[1] - 1, 2, 2.6, INK); } return; }
    g.oval(hx, hy, 9.2, 9.2, tone(H));
    const st = tone(look.helmet ? KIT[look.team].helmet : T.stripe, 0.4); // the stripe runs over the top, front to back
    let was = null; for (let i = 0; i <= 12; i++) { const a = 0.75 + (i / 12) * 2.6, f = Math.cos(a) * 8.2, u = Math.sin(a) * 8.2, seen = u * 0.45 - f * hc > -1.4, p = on(f, 0, u); if (seen && was) limb(was, p, 0.9, 0.9, st); was = seen ? p : null; }
    if (hc < 0.62) { // his face, in the opening
      const open = clamp((0.62 - hc) / 0.6, 0, 1), f = on(5.4, 0, -2.2); g.oval(f[0], f[1], (hc < -0.4 ? 5.4 : 4.7) * lerp(0.5, 1, open), 5, [skin, skin, skin]);
      if (open > 0.5) for (const s of [2.7, -2.7]) { const e = on(6.6, s, -0.6); if (e[2] < 1.4) g.rect(e[0] - 1, e[1] - 1.2, 2, 2.6, INK); }
      const m = tone('#dfe3ee', 0.5); for (const u of [-5.4, -8.4]) { let q = null; for (const s of [-5.6, -2.8, 0, 2.8, 5.6]) { const p = on(9.6 - Math.abs(s) * 0.55, s, u), seen = p[2] < 2.5; if (seen && q) limb(q, p, 0.6, 0.6, m); q = seen ? p : null; } }
      if (hc > -0.55) limb(on(9.8, 0, 0.6), on(9.6, 0, -7.6), 0.6, 0.6, m);
    }
  }]);
  parts.sort((p, q) => q[0] - p[0]).forEach((p) => p[1]());
  g.outline(INK);
}

const LONG = (() => {
  const L = Object.fromEntries(PLAY.map((p) => [p.id, p])), go = (id, at) => ({ id, look: L[id].look, do: L[id].do, at });
  return [
    go('qb', [[0, 0, -5.2], [1.6, 0, -5.2], [2.6, 0, -8.4], [3.1, 0.2, -8.2], [3.5, 0.6, -7.2], [6.2, 0.6, -7], [8, 1, -2]]),
    go('rb', [[0, -3.6, -5.6], [1.6, -3.6, -5.6], [2.3, -3, -3.6], [4.4, -3, -4.2], [9, -2, -3]]),
    ...[-2, -1, 0, 1, 2].map((k) => go('ol' + k, [[0, k * 2.3, -0.9], [1.55, k * 2.3, -0.9], [2.3, k * 2.8, -1.8 - Math.abs(k) * 0.4], [4.3, k * 3, -3 - Math.abs(k) * 0.5], [9, k * 3, -2]])),
    ...[-1.5, -0.5, 0.5, 1.5].map((k, i) => go('dl' + i, [[0, k * 2.6, 1.1], [1.6, k * 2.6, 1.1], [2.3, k * 3.1, 0], [4.3, k * 3.5, -1.2], [9, k * 3.5, 0.4]])),
    go('te', [[0, 7.2, -0.8], [1.55, 7.2, -0.8], [2.7, 7.8, 5.5], [3.6, 3, 8.4], [4.6, -3, 9.4], [6.4, 1.6, 17], [9, 4.6, 20]]),
    go('wr', [[0, 19.6, -1], [1.55, 19.6, -1], [2.9, 19.4, 8.4], [CATCH, 12.4, 16.8], [5, 11.4, 18.4], [SCORE, 10.4, 25.6], [6.5, 10, 27]]),
    go('slot', [[0, -11.6, -1.5], [1.55, -11.6, -1.5], [2.3, -11.6, 3.6], [4.5, -3.4, 10.6], [6.4, 4, 19], [9, 6, 23.4]]),
    go('far', [[0, -19.6, -1], [1.55, -19.6, -1], [4.6, -19, 18], [6.6, -3, 24.6], [9, 3, 25.6]]),
    go('lb1', [[0, -1.2, 4.8], [1.7, -1.2, 4.8], [2.4, -3, -1.2], [4.4, -3, -1.8], [9, -2.4, -0.8]]),
    go('lb2', [[0, 6, 5], [1.8, 6, 5], [3.2, 6, 10], [4.8, 4, 11], [6.4, 8, 18], [7, 8, 18.6]]),
    go('lb3', [[0, -7.4, 5.2], [1.8, -7.4, 5.2], [4.4, -5.2, 12], [6.4, 1, 18], [7, 1, 18.4]]),
    go('cb1', [[0, 19, 5.4], [1.75, 19, 5.4], [3, 20.4, 10.4], [CATCH, 14.6, 15.6], [5.1, 12.8, 17], [9, 12.8, 17]]),
    go('cb2', [[0, -19, 5.4], [1.75, -19, 5.4], [4.6, -17.4, 19.4], [6.4, -4.6, 21.8], [7, -4, 22]]),
    go('s1', [[0, 8.6, 13.4], [2.4, 8.2, 14.4], [3.4, 7.2, 17], [4.8, 8, 20.4], [5.4, 8.8, 22.8], [9, 8.8, 23]]),
    go('s2', [[0, -8.6, 14], [2.4, -8.6, 14.8], [4.6, -3, 18], [6.4, 4, 22.6], [7, 4.4, 23]]),
  ];
})();
const FOLLOW = [[0, 0, 0, 1], [2.7, -0.6, 0.3, 1], [3.5, 0.8, 1.4, 1], [CATCH, 11, 7.4, 1], [5.2, 14.4, 8, 1.03], [SCORE, 20, 8, 1.06], [LAST, 21, 7.6, 1.08]];
const near = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

class BackScene extends Scene {
  get corner() { return true; } // the score goes in the corner, clear of the goalpost
  reset() {
    this.t = 0; this.puffs = []; this.camX = 0; this.pan = 0; this.zoom = 1;
    this.men = LONG.map((p) => { const yaw = p.look.team === 'you' ? 0 : Math.PI; return { p, u: p.at[0][1], x: p.at[0][2], vu: 0, vx: 0, z: 0, run: Math.abs(p.at[0][1] * 3) % TAU, yaw, gaze: yaw, B: this.shape(p.do[0][1], POSES[p.do[0][1]]), pics: [new Px(SIZE, SIZE, true), new Px(SIZE, SIZE, true)], turn: 0 }; });
    this.side ??= Array.from({ length: 16 }, (_, i) => ({ u: (i & 1 ? 1 : -1) * (29.2 + ((i >> 1) % 2)), x: 3 + (i >> 1) * 3.7 + (i % 3) * 0.4, look: i === 6 ? BENCH[4].look : { team: i & 1 ? 'cpu' : 'you', num: 10 + ((i * 17) % 88), skin: i % 5, big: i % 4 === 0 }, pic: new Px(SIZE, SIZE, true), B: this.shape('idle', POSES[i % 3 ? 'idle' : 'hips']) }));
  }
  /** A sideline pose, plus how wide the hands and feet are and how the elbows bend. */
  shape(name, P) { const o = OUT[name] || [10, -10], B = P.slice(0, 11); B[11] = o[0]; B[12] = o[1]; B[13] = name === 'stance' || name === 'push' || name === 'split' ? 3 : name === 'cheer' || name === 'hips' ? 2 : 0; B[14] = P[11]; B[15] = P[12]; if (name === 'cheer') { B[3] = B[5] = 1; B[4] = B[6] = 24; B[7] = B[9] = 0; } if (name === 'cock') { B[3] = -16; B[4] = 15; } if (name === 'hips') { B[3] = B[5] = -1; } return B; }
  size(w, h) { super.size(w, h); this.v = lensBack(w, h); }
  step(dt) {
    this.clock += dt; if (this.t > 4.3 && this.t < 4.72) dt *= 0.45; this.t += dt; const t = this.t; if (t > LAST) return this.reset();
    const [cx, cu, cz] = track(FOLLOW, t), e = 1 - Math.exp(-6 * dt); this.camX = lerp(this.camX, cx, e); this.pan = lerp(this.pan, cu, e); this.zoom = lerp(this.zoom, cz, e);
    const wr = this.men.find((m) => m.p.id === 'wr'), fly = this.ball(), eye = fly || (t < THROW ? [this.men[0].u, this.men[0].x] : [wr.u, wr.x]);
    for (const m of this.men) {
      const [gu, gx] = track(m.p.at, t), f = 1 - Math.exp(-13 * dt), ou = m.u, ox = m.x, i = when(m.p.do, t), since = t - m.p.do[i][0]; let pose = m.p.do[i][1];
      m.u = lerp(m.u, gu, f); m.x = lerp(m.x, gx, f); m.vu = lerp(m.vu, (m.u - ou) / dt, 0.25); m.vx = lerp(m.vx, (m.x - ox) / dt, 0.25);
      const speed = Math.hypot(m.vu, m.vx), mine = m.p.look.team === 'you', line = /^(ol|dl|rb|lb1)/.test(m.p.id); let yaw = mine ? 0 : Math.PI, rate = 17, goal; m.z = 0;
      if (pose === 'push') { m.run += dt * 11; goal = this.shape('push', running(m.run, 0.32, 'push')); rate = 22; }
      else if ((pose === 'run' || pose === 'idle') && speed > 1.4) { const has = this.has(m); m.run += dt * (5 + speed * 0.95); goal = this.shape(has ? 'carry' : 'run', running(m.run, clamp(speed / 6.5, 0.45, 1), has ? 'carry' : '')); rate = 30; if (!line) yaw = Math.atan2(m.vu, m.vx); if (speed > 6 && Math.random() < dt * 5) this.puffs.push({ x: m.u, y: m.x - 0.2, a: 0, s: 1 }); }
      else { if (pose === 'run') pose = 'split'; goal = this.shape(pose, POSES[pose]); if (!line && t > 2 && pose !== 'cheer' && pose !== 'sad') yaw = m.yaw; }
      if (m.p.id === 'qb') { yaw = pose === 'cock' ? 1 : pose === 'throw' ? 0.35 : pose === 'follow' ? 0.1 : pose === 'hold' ? 0.45 : 0; if (pose === 'hold' && speed > 1) { m.run += dt * 9; const q = running(m.run, 0.4, ''); for (const n of [7, 8, 9, 10]) goal[n] = q[n]; rate = 26; } if (pose === 'throw') rate = 45; }
      if (pose === 'leap') { m.z = Math.sin(clamp(since / 0.42, 0, 1) * Math.PI) * 1.15; yaw = -2.3; rate = 24; }
      if (pose === 'dive') { m.z = Math.max(0, Math.sin(clamp(since / 0.4, 0, 1) * Math.PI) * 0.7); yaw = m.p.id === 'cb1' ? -1.2 : 1.35; rate = 20; if (since > 0.34 && since < 0.4) for (let q = 0; q < 3; q++) this.puffs.push({ x: m.u + q * 0.6 - 0.6, y: m.x, a: 0, s: 1.4 }); }
      if (pose === 'cheer') { m.z = Math.abs(Math.sin((t + m.run * 0.02) * 6.5)) * 0.5; yaw = m.p.id === 'wr' ? 2.8 : m.x < 5 ? 0 : Math.atan2(wr.u - m.u, wr.x - m.x); }
      if (pose === 'sad') yaw = m.x < 5 ? 2.6 : m.yaw;
      m.yaw += near(m.yaw, yaw) * (1 - Math.exp(-(m.p.id === 'qb' ? 14 : 11) * dt));
      const watch = !line && m.p.id !== 'qb' && t > 1.8 && !this.has(m) ? near(m.yaw, Math.atan2(eye[0] - m.u, eye[1] - m.x)) : 0; m.gaze += near(m.gaze, m.yaw + clamp(watch, -1.25, 1.25)) * (1 - Math.exp(-9 * dt));
      const q = 1 - Math.exp(-rate * dt), sway = pose === 'split' || pose === 'idle' || pose === 'gun' ? Math.sin(this.clock * 4 + m.run) * 0.9 : 0; for (let n = 0; n < 14; n++) m.B[n] = lerp(m.B[n], goal[n] + (n ? 0 : sway), q); m.B[14] = goal[14]; m.B[15] = goal[15];
    }
    for (const q of this.puffs) q.a += dt * 2.2; this.puffs = this.puffs.filter((q) => q.a < 1);
  }
  ball() {
    const t = this.t; if (t < SNAP) return [0, -0.1, 0.2, 0]; if (t < SNAP + 0.2) { const k = (t - SNAP) / 0.2; return [0, lerp(-0.5, -4.8, k), 1.4, 0]; }
    if (t >= THROW && t < CATCH) return this.arc((t - THROW) / (CATCH - THROW)); return null;
  }
  arc(k) { return [lerp(1.3, 12.5, k), lerp(-7, 16.7, k), lerp(2.7, 3.7, k) + Math.sin(k * Math.PI) * 4.4]; }
  draw() {
    const { g, v } = this, W = v.w, H = v.h, key = `${W}x${H}${this.time}`, hype = this.hype();
    if (this.layers?.key !== key) {
      const A = AIR[this.time], r = rng(11), L = (this.layers = { key, A, field: paintLong(A), rows: [] });
      for (let i = 0; i < 11; i++) { const pics = [0, 1].map(() => new Px(560, 44)); let x = 8; for (let n = 0; x < 552; n++) { fan(pics[n & 1], x, 19 + r() * 2, r, A.dim - 0.14 - i * 0.015, 1.1); x += 12 + r() * 3.8; } L.rows.push(pics.map((p) => p.bake())); }
      L.fans = Array.from({ length: 14 }, () => { const p = new Px(24, 44); fan(p, 11, 18, r, A.dim - 0.16, 1.1); return p.bake(); });
      const sk = new Px(W, R(H * 0.4)); sk.fade(0, 0, W, sk.h, A.sky); L.sky = sk.bake();
    }
    const L = this.layers, A = L.A; v.cam = this.camX; v.side = this.pan; v.zoom = this.zoom; g.imageSmoothingEnabled = false;
    const deep = BACKLINE + 5, wall = R(v.sy(deep)), F = v.f * v.zoom;
    g.drawImage(L.sky, 0, 0);
    // stands behind the end zone, back to front
    for (let i = 10; i >= 0; i--) {
      const x = deep + 0.4 + i * 0.8, z = 1.7 + i * 0.8, s = v.scale(x, z), k = s / 12.4, y = v.sy(x, z); if (y < -40) continue;
      g.fillStyle = shade('#4a4f78', A.dim - 0.2 - i * 0.012); g.fillRect(0, R(y - 4 * k), W, wall - R(y - 4 * k) + 2); const w = 560 * k, x0 = v.sx(-90 + (i % 3) * 2, x, z);
      L.rows[i].forEach((p, n) => { const bob = Math.abs(Math.sin(this.clock * (5 + hype * 4) + n * 1.7 + i * 1.3)) * hype * 4 * k; for (let X = x0; X < W; X += w) if (X > -w) g.drawImage(p, R(X), R(y - 20 * k - bob), R(w), R(44 * k)); });
    }
    for (let Y = Math.max(0, wall); Y < H; Y++) { const q = (v.cy - Y) / F, dx = (q * v.D) / (v.sn - q * v.cs), s = F / (v.D + dx * v.cs), row = Math.floor((TT - v.cam - dx) * TX), w = W / s; g.drawImage(L.field, (TU + v.side - w / 2) * TX, clamp(row, 0, L.field.height - 1), w * TX, 1, 0, Y, W, 1); }
    { const h = R(1.7 * v.scale(deep)), u = Math.max(1, R(h / 14)); g.fillStyle = shade('#24408f', A.dim * 0.6); g.fillRect(0, wall - h, W, h); ['GO TEAM', 'BIG GAME', 'HOT DOGS', 'DEFENSE!', 'GO TEAM', 'BIG GAME'].forEach((t, i) => { const a = v.sx(-39 + i * 13, deep), b = v.sx(-26 + i * 13, deep), c = i % 4; g.fillStyle = shade(['#24408f', '#ffcb2e', '#e2463f', '#f2f0ea'][c], A.dim * 0.6); g.fillRect(R(a), wall - h, R(b) - R(a), h); text(g, t, (a + b) / 2, wall - h + (h - 7 * u) / 2, u, shade(['#ffcb2e', '#24408f', '#ffffff', '#24408f'][c], A.dim * 0.4), { align: 'center' }); }); g.fillStyle = shade('#5f8bf0', A.dim * 0.6); g.fillRect(0, wall - h, W, 2); g.fillStyle = shade('#172a63', A.dim); g.fillRect(0, wall - 2, W, 3); }
    for (const s of [-1, 1]) this.stand(L, s, deep, hype);
    if (this.t < 2.6) this.routes(1 - smooth((this.t - SNAP) / 1));
    // everyone, far to near
    const jobs = [];
    this.side.forEach((b, i) => jobs.push([b.x, () => { const up = b.look.team === 'you' && this.t > SCORE - 0.2, goal = this.shape(up ? 'cheer' : 'idle', POSES[up ? 'cheer' : i % 3 ? 'idle' : 'hips']); for (let q = 0; q < 14; q++) b.B[q] = lerp(b.B[q], goal[q], 0.15); b.B[14] = goal[14]; b.B[15] = goal[15]; const yaw = b.u < 0 ? 1.9 : -1.9; this.one(b.look, b.B, b.u, b.x, up ? Math.abs(Math.sin(this.clock * 7 + i)) * 0.5 : 0, yaw, yaw, b.pic, null); }]));
    for (const m of this.men) jobs.push([m.x, () => { m.turn ^= 1; const c = this.t < THROW && ROUTE[m.p.id]; if (c) this.spot(m.u, m.x, c); this.one(m.p.look, m.B, m.u, m.x, m.z, m.yaw, m.gaze, m.pics[m.turn], this.has(m) ? (m.p.id === 'wr' ? 'tuck' : this.t > 3.08 ? 'high' : 'hold') : null); }]);
    for (const x of [GOAL, BACKLINE]) for (const u of [-SIDE, SIDE]) jobs.push([x, () => { const X = R(v.sx(u, x)), Y = R(v.sy(x)), s = v.scale(x), w = R(0.42 * s), h = R(1.1 * s); g.fillStyle = INK; g.fillRect(X - 1, Y - h - 1, w + 2, h + 2); g.fillStyle = '#ff8a2e'; g.fillRect(X, Y - h, w, h); g.fillStyle = '#ffb56b'; g.fillRect(X, Y - h, w >> 1, h); }]);
    jobs.push([BACKLINE + 0.1, () => this.post()]);
    if (this.t > 2.3 && this.t < CATCH) this.aim(true);
    const b = this.ball(); if (b) jobs.push([b[1], () => this.flying(b)]);
    jobs.sort((p, q) => q[0] - p[0]).forEach((j) => j[1]());
    for (const q of this.puffs) { const s = v.scale(q.y), X = v.sx(q.x, q.y), Y = v.sy(q.y), r = (0.12 + q.a * 0.3) * s * q.s; g.fillStyle = `rgba(240,248,214,${0.42 * (1 - q.a)})`; for (const [m, n] of [[-1, 0], [0.9, -0.3], [0, -0.9]]) g.fillRect(R(X + m * r), R(Y + n * r * 0.7), Math.max(2, R(r)), Math.max(2, R(r * 0.8))); }
    if (this.t > 2.3 && this.t < THROW) this.aim(false);
    if (A.tint) { g.fillStyle = A.tint; g.fillRect(0, 0, W, H); }
    this.hud();
  }
  stand(L, side, deep, hype) { // along a sideline, running away from us
    const { g, v } = this, A = L.A, W = v.w, from = Math.max(TB, v.cam - 6), U = 33.4 * side;
    const face = (u, z0, z1, f) => { g.fillStyle = f; g.beginPath(); [[deep, z0], [from, z0], [from, z1], [deep, z1]].forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](R(v.sx(u, x, z)), R(v.sy(x, z)))); g.fill(); };
    for (let r = 7; r >= 0; r--) { const u = U + side * (0.6 + r * 0.85), z = 1.7 + r * 0.8; face(u, 0, z + 0.6, shade('#4a4f78', A.dim - 0.2 - r * 0.02)); for (let x = deep - 0.5, i = r * 5; x > from; x -= 1.15, i++) { const X = v.sx(u, x, z); if (X < -20 || X > W + 20) continue; const k = v.scale(x, z) / 12.4, Y = v.sy(x, z), bob = Math.abs(Math.sin(this.clock * (5 + hype * 4) + i * 1.3)) * hype * 4 * k; g.drawImage(L.fans[(i * 7 + r * 3) % 14], R(X - 12 * k), R(Y - 20 * k - bob), R(24 * k), R(44 * k)); } }
    face(U, 0, 1.7, shade('#24408f', A.dim * 0.6)); face(U, 1.5, 1.7, shade('#5f8bf0', A.dim * 0.6));
  }
  one(look, B, u, x, z, yaw, gaze, pic, ball) {
    const { g, v } = this, s = v.scale(x), k = (s * 3.6) / 80, X = R(v.sx(u, x)), Y = R(v.sy(x)); if (Y < -60 || Y > v.h + 70 || X < -40 || X > v.w + 40) return;
    const w = (look.big ? 15 : 12) * k * (1 - z * 0.18) * (B[1] > 1.2 ? 2 : 1), h = Math.max(1, R(w * 0.36)); g.fillStyle = 'rgba(20,40,50,0.32)'; for (let j = -h; j <= h; j++) { const q = R(w * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); g.fillRect(X - q + 2, Y + j, q * 2, 1); }
    turned(pic, look, B, k, yaw, gaze, ball); g.drawImage(pic.bake(), X - OX, Y - R(z * s) - OY);
  }
  /** A coloured ring under a receiver, matching his route. */
  spot(u, x, c) { const { g, v } = this, s = v.scale(x) * 1.15, X = v.sx(u, x), Y = v.sy(x); for (const [q, f] of [[2, INK], [0, c]]) { g.fillStyle = f; for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU; g.fillRect(R(X + Math.cos(a) * s) - 1 - q / 2, R(Y + Math.sin(a) * s * 0.42) - 1 - q / 2, 2 + q, 2 + q); } } }
  /** The play drawn on the grass before the snap. */
  routes(a) {
    const { g, v } = this; if (a <= 0) return; g.globalAlpha = a;
    for (const m of this.men) { const c = ROUTE[m.p.id]; if (!c) continue; let p = null; for (let t = 1.6; t < 4.5; t += 0.02) { const [u, x] = track(m.p.at, t), X = v.sx(u, x), Y = v.sy(x); if (p && Math.hypot(X - p[0], Y - p[1]) < 7) continue; if (p) { g.fillStyle = INK; g.fillRect(R(X) - 2, R(Y) - 1, 5, 4); g.fillStyle = c; g.fillRect(R(X) - 1, R(Y), 3, 2); } p = [X, Y]; } }
    g.globalAlpha = 1;
  }
  flying([u, x, z]) {
    const { g, v } = this, X = R(v.sx(u, x, z)), Y = R(v.sy(x, z)), s = v.scale(x, z); g.fillStyle = 'rgba(20,40,50,0.4)'; g.fillRect(R(v.sx(u, x)) - 4, R(v.sy(x)) - 1, 8, 3);
    let a = 0.2; if (this.t > THROW) { const k = (this.t - THROW) / (CATCH - THROW), n = this.arc(Math.min(1, k + 0.03)); a = Math.atan2(Y - v.sy(n[1], n[2]), v.sx(n[0], n[1], n[2]) - X); for (let i = 1; i < 10; i++) { const q = k - i * 0.028; if (q < 0) break; const p = this.arc(q), w = Math.max(1, 5 - (i >> 1)); g.fillStyle = `rgba(255,250,235,${0.55 - i * 0.055})`; g.fillRect(R(v.sx(...p)) - (w >> 1), R(v.sy(p[1], p[2])) - (w >> 1), w, w); } }
    this.ballPic ??= new Px(40, 40, true); const p = this.ballPic, r = clamp(s * 0.36, 3.6, 8), dx = Math.cos(a) * r, dy = -Math.sin(a) * r, br = tone('#a9542f'); p.clear(); p.limb(20 - dx * 0.55, 20 - dy * 0.55, 20 + dx * 0.55, 20 + dy * 0.55, r * 0.6, r * 0.6, br); p.limb(20 - dx * 1.1, 20 - dy * 1.1, 20 + dx * 1.1, 20 + dy * 1.1, r * 0.26, r * 0.26, br); p.limb(20 - dx * 0.25, 20 - dy * 0.25, 20 + dx * 0.25, 20 + dy * 0.25, 0.5, 0.5, tone('#fff6e9', 0)); p.outline(INK); g.drawImage(p.bake(), X - 20, Y - 20);
  }
  post() {
    const { g, v } = this, P = (u, z) => [R(v.sx(u, BACKLINE, z)), R(v.sy(BACKLINE, z))], parts = [[P(0, 3.4), P(0, 0)], [P(-3.1, 3.4), P(3.1, 3.4)], [P(-3.1, 13), P(-3.1, 3.4)], [P(3.1, 13), P(3.1, 3.4)]];
    for (const [o, f] of [[3, INK], [2, '#ffcb2e']]) for (const [a, b] of parts) { g.fillStyle = f; g.fillRect(a[0] - o + 1, a[1] - o + 1, b[0] - a[0] + o * 2 - 1, b[1] - a[1] + o * 2 - 1); } g.fillStyle = '#fff0a8'; for (const [a, b] of parts) g.fillRect(a[0] - 1, a[1] - 1, Math.max(1, b[0] - a[0]), Math.max(1, b[1] - a[1]));
  }
  aim(ground) {
    const { g, v } = this, k = smooth((this.t - 2.3) / 0.8), tu = lerp(16.4, 12.5, k), tx = lerp(8, 16.7, k), s = v.scale(tx), pulse = 1 + Math.sin(this.clock * 9) * 0.06;
    if (ground) { for (const [q, f] of [[2, INK], [0, this.t > THROW ? '#ffffff' : '#ffe14a']]) { g.fillStyle = f; for (let i = 0; i < 44; i++) { const a = (i / 44) * TAU, r = 2.2 * s * pulse; g.fillRect(R(v.sx(tu, tx) + Math.cos(a) * r) - 1 - q / 2, R(v.sy(tx) + Math.sin(a) * r * v.sn) - 1 - q / 2, 2 + q, 2 + q); } } return; }
    const qb = this.men[0]; for (let i = 2; i < 17; i++) { const q = i / 17, u = lerp(qb.u + 0.7, tu, q), x = lerp(qb.x, tx, q), z = lerp(2.7, 0.4, q) + Math.sin(q * Math.PI) * 5 * k, X = R(v.sx(u, x, z)), Y = R(v.sy(x, z)); g.fillStyle = INK; g.fillRect(X - 2, Y - 2, 5, 5); g.fillStyle = '#ffe14a'; g.fillRect(X - 1, Y - 1, 3, 3); }
  }
}
