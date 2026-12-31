// Reads a play log the owner copied from the game (SETTINGS > COPY PLAY LOG) and says how it plays for them.
//   node scripts/playlog.cjs log.json          the summary and the flagged plays
//   node scripts/playlog.cjs log.json 42       the recording of play 42 (only flagged plays have one)
const fs = require('fs');
const raw = fs.readFileSync(process.argv[2] || 0, 'utf8'), L = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
const rows = L.rows.map((r) => Object.fromEntries(L.fields.map((k, i) => [k, r[i]])));
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0), sd = (a) => { const m = avg(a); return Math.sqrt(avg(a.map((v) => (v - m) ** 2))); };
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0), pc = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-'), f1 = (v) => (v ?? 0).toFixed(1);
const count = (a) => Object.entries(a.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {})).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(', ');

function tape(n) {
  const t = L.tapes.find((x) => x.n === n); if (!t) { console.log(`no recording of play ${n} (only flagged plays keep one)`); return; }
  const ids = t.ids.split(','), size = 7 + ids.length * 4, num = (s) => (s === '..' ? null : parseInt(s, 36) / 8 - 40);
  console.log('time phase  ball: across, downfield, high   nearest receiver (yds away on the grass)   nearest defender');
  for (let i = 0; i * size < t.s.length; i++) {
    const s = t.s.slice(i * size, (i + 1) * size), v = (k) => num(s.slice(k, k + 2)), b = [v(1), v(3), v(5)];
    const men = ids.map((id, k) => ({ id, u: v(7 + k * 4), d: v(9 + k * 4) })), off = (id) => ['QB', 'X', 'Y', 'Z', 'H', 'RB'].includes(id);
    const near = (list) => { const m = list.map((p) => ({ ...p, r: Math.hypot(p.u - b[0], p.d - b[1]) })).sort((x, y) => x.r - y.r)[0]; return m ? `${m.id} ${m.r.toFixed(1)} (at ${f1(m.u)}, ${f1(m.d)})` : '-'; };
    console.log(`${(i * 0.1).toFixed(1).padStart(4)} ${{ p: 'snap', l: 'live', a: 'air ', r: 'run ', d: 'over' }[s[0]]}  ${b[0] === null ? 'in his hands'.padEnd(22) : b.map((x) => f1(x).padStart(6)).join(' ')}   ${b[0] === null ? '' : `${near(men.filter((p) => off(p.id) && p.id !== 'QB')).padEnd(34)} ${near(men.filter((p) => !off(p.id)))}`}`);
  }
}
if (process.argv[3]) { tape(+process.argv[3]); process.exit(); }

console.log(`${rows.length} plays, build ${L.build}, ${L.screen.w}x${L.screen.h} @${L.screen.dpr}, field ${L.screen.field}\n${L.screen.device}`);
console.log(`levels: ${count(rows.map((r) => `${r.level}/${r.difficulty}/${r.speed}`))}`);
const T = rows.filter((r) => r.mine && r.throwAt !== null && ['catch', 'inc', 'int'].includes(r.result)), C = T.filter((r) => r.result === 'catch'), mine = rows.filter((r) => r.mine);
console.log(`\nYOUR OFFENSE  ${mine.length} plays, ${f1(avg(mine.map((r) => (r.result === 'inc' || r.result === 'int' ? 0 : r.yards || 0))))} yds a play, ${mine.filter((r) => r.td).length} TD, ${mine.filter((r) => r.result === 'sack').length} sacks`);
console.log(`throws: ${T.length}, caught ${pc(C.length, T.length)}, picked ${pc(T.filter((r) => r.result === 'int').length, T.length)}, under pressure ${pc(T.filter((r) => r.pressured).length, T.length)}, out after ${f1(med(T.map((r) => r.throwAt)))} s (finger down ${f1(med(T.map((r) => r.held || 0)))} s)`);
for (const [name, a, b] of [['behind / short', -99, 6], ['6-12', 6, 12], ['12-20', 12, 20], ['20+', 20, 99]]) { const g = T.filter((r) => r.toD >= a && r.toD < b); if (g.length) console.log(`  ${name.padEnd(15)} ${String(g.length).padStart(3)} throws, caught ${pc(g.filter((r) => r.result === 'catch').length, g.length)}`); }
console.log(`  aim mode: ${['pull', 'aim'].map((m) => { const g = T.filter((r) => r.mode === m); return `${m} ${g.length} (caught ${pc(g.filter((r) => r.result === 'catch').length, g.length)})`; }).join(', ')}`);
const H = mine.filter((r) => r.result === 'run'); for (const [name, g] of Object.entries(H.reduce((o, r) => ((o[r.play] ??= []).push(r), o), {}))) console.log(`run ${name.padEnd(12)} ${String(g.length).padStart(3)} times, ${f1(avg(g.map((r) => r.yards)))} yds a carry (best ${f1(Math.max(...g.map((r) => r.yards)))}), steered ${pc(g.reduce((s, r) => s + (r.steer || 0), 0), g.length)} of the way, against ${count(g.map((r) => r.call))}`);
for (const pack of ['dime', 'nickel', 'base', 'heavy']) { const g = mine.filter((r) => r.pack === pack && r.yards !== null); if (g.length) console.log(`against ${pack.padEnd(7)} ${['run', 'pass'].map((k) => { const l = g.filter((r) => (r.result === 'run') === (k === 'run')); return `${k} ${String(l.length).padStart(3)} for ${f1(avg(l.map((r) => (r.result === 'inc' || r.result === 'int' ? 0 : r.yards || 0))))} yds`; }).join('   ')}`); }
const M = rows.filter((r) => r.moves); console.log(`with the ball: moves on ${M.length} plays (${count(M.flatMap((r) => r.moves.split(' '))) || '-'}), tackles broken ${rows.reduce((s, r) => s + (r.broke || 0), 0)}`);
console.log(`how caught: ${count(C.map((r) => r.how || 'in stride'))}; off somebody's hands: ${count(T.filter((r) => r.tip).map((r) => `${r.tip}/${r.result}`)) || '-'}`);
console.log(`why not caught: ${count(T.filter((r) => r.why).map((r) => r.why)) || '-'}`);
const A = T.filter((r) => r.leadU !== null);
console.log(`aim vs the perfect spot: ${f1(avg(A.map((r) => r.leadD)))} yds long (+) or short (-) on average, spread ${f1(sd(A.map((r) => r.leadD)))}; ${f1(avg(A.map((r) => r.leadU)))} right (+) or left (-), spread ${f1(sd(A.map((r) => r.leadU)))}; off by ${f1(med(A.map((r) => Math.hypot(r.leadU, r.leadD))))} usually`);
console.log(`the aim moved ${f1(med(T.map((r) => r.slip || 0)))} yds in the last 0.1 s (worst ${f1(Math.max(0, ...T.map((r) => r.slip || 0)))}); pull ${med(T.map((r) => r.pull || 0))} px`);
const cov = T.filter((r) => r.open !== null && r.open < 0), better = cov.filter((r) => r.bestOpen > 1);
console.log(`thrown to a covered man: ${pc(cov.length, T.length)}, with somebody else clearly open: ${pc(better.length, T.length)}`);
console.log(`\nTHE PICTURE  caught balls that got low (under 1 yd, dives aside): ${rows.filter((r) => r.result === 'catch' && r.how !== 'dive' && !r.tip && r.low !== null && r.low < 1).map((r) => r.n).join(' ') || 'none'}; ball jumped (over 1.6 yds in a frame at full speed): ${rows.filter((r) => r.jump > 1.6 && r.gapMax < 25).map((r) => r.n).join(' ') || 'none'}`);
const F = rows.filter((r) => r.frames > 20), late = F.reduce((n, r) => n + r.late, 0), all = F.reduce((n, r) => n + r.frames, 0);
console.log(`SMOOTHNESS  ${f1(1000 / (med(F.map((r) => r.gap)) || 1))} frames a second usually, ${pc(late, all)} of frames late, work per frame ${f1(med(F.map((r) => r.work)))} ms (95%: ${f1(med(F.map((r) => r.work95)))}); roughest plays: ${[...F].sort((a, b) => b.late / b.frames - a.late / a.frames).slice(0, 5).map((r) => `${r.n} (${r.late}/${r.frames} late, worst ${r.gapMax} ms)`).join(', ')}`);
const flagged = rows.filter((r) => r.flag);
console.log(`\nFLAGGED ${flagged.length}`);
for (const r of flagged) console.log(`  play ${r.n}: ${r.play} vs ${r.call}, ${r.result}${r.why ? ` (${r.why}, ${r.whyYds} yds)` : ''}${r.by ? ` by ${r.by}` : ''}, aim ${r.aimU},${r.aimD} -> landed ${r.toU},${r.toD}, target ${r.target}, receiver ${r.offD ?? '-'} / defender ${r.defD ?? '-'} yds from it, ball low ${r.low ?? '-'}, jump ${r.jump ?? '-'}, late frames ${r.late}/${r.frames}${L.tapes.some((t) => t.n === r.n) ? '  [recording]' : ''}`);
