// What the paper writes: the story before your next game and the one after it, for both careers. Everything in them comes
// from the save (records, ranks, lines, the rivalry, who's ahead of you); only the wording is picked here.
import type { TeamStats } from '../drive';
import { yds } from '../career/news';

export interface Side { town: string; mascot: string; rec: string; rank: number }
export interface Story { head: string; deck: string; paras: string[] }

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** One to nine in words, like a paper does it. */
export const num = (n: number): string => WORDS[n] ?? yds(n);
export const some = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;
export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** The same pick for the same week, every time the page is drawn. */
const pick = <T>(seed: number, list: T[]): T => list[Math.abs(Math.round(seed)) % list.length];
const ranked = (s: Side) => `${s.rank ? `No. ${s.rank} ` : ''}${s.town}`;

// ---------- before the game ----------
export interface Preview {
  first: string; last: string; cls: string; style: string; seed: number;
  backup: { starter: string; battle: number } | null;
  us: Side; opp: Side; at: 'home' | 'away' | 'neutral'; when: string; // "Friday night"
  game: string | null; // a big one: "the state semifinal", "the Rose Bowl"
  left: number; // wins from the title, in the playoffs (0 = not in them)
  title: string; // "a state title"
  rival: { prize: string | null; name?: string | null; w: number; l: number; kept?: 'W' | 'L' } | null; // what they play for, what the game's called, his record in it, who won last year
  tag: string | null; // homecoming, senior night...
  season: TeamStats; games: number; streak: number; // won in a row (-: lost)
  was: { opp: string; us: number; them: number } | null; // the last game
  more: string[]; // other news: the scout in the stands, the weather
}
export function before(p: Preview): Story {
  const { us, opp, last, rival, backup, seed } = p, at = p.at === 'away' ? 'at' : 'against', s = p.season, tds = s.tds + (s.rtd ?? 0);
  const head = rival ? pick(seed, [rival.prize ? `${us.mascot}, ${opp.mascot} play for ${rival.prize}` : rival.name ? `${us.mascot}, ${opp.mascot} meet in ${rival.name}` : `It's rivalry week: ${opp.town} ${p.at === 'home' ? 'comes to' : 'waits for'} ${us.town}`, `It's ${opp.town} week ${rival.name === undefined ? 'in' : 'at'} ${us.town}`])
    : p.left === 1 ? `One win away: ${us.mascot} play for ${p.title}`
    : p.left ? `${us.mascot} are ${num(p.left)} wins from ${p.title}`
    : p.game ? `${us.mascot} meet ${opp.town} in ${p.game}`
    : us.rank && opp.rank ? `${ranked(us)} gets ${ranked(opp)}`
    : opp.rank ? (p.at === 'home' ? `${ranked(opp)} comes to ${us.town}` : `${us.mascot} get their shot at ${ranked(opp)}`)
    : p.tag ? p.tag
    : !p.was ? (backup ? `New season, same wait for ${last}` : `It's ${last}'s team now`)
    : p.streak >= 3 ? `${us.mascot} go for ${num(p.streak + 1)} in a row`
    : p.streak <= -2 ? `${us.mascot} need one ${at} ${opp.town}`
    : p.streak < 0 ? `${us.mascot} try to bounce back ${at} ${opp.town}`
    : backup ? (backup.battle >= 70 ? `${last} closing in on starting job` : pick(seed, [`${us.mascot} head into week with ${opp.town}`, `${last} waits for a turn as ${us.mascot} face ${opp.town}`]))
    : pick(seed, [`${last}, ${us.mascot} get ready for ${opp.town}`, `${opp.town} is next for ${last} and ${us.mascot}`]);
  const deck = backup ? `${backup.starter} starts; ${last} is ${backup.battle >= 70 ? 'right behind' : backup.battle >= 35 ? 'gaining on him' : 'the backup'}`
    : p.games && tds ? `${last} has ${some(tds, 'touchdown')} in ${some(p.games, 'game')}` : `${p.first} ${last} starts at quarterback`;
  const where = p.at === 'home' ? `plays ${opp.town} (${opp.rec}) at home` : p.at === 'away' ? `goes to ${opp.town} (${opp.rec})` : `meets ${opp.town} (${opp.rec})`;
  const paras = [`*${us.town.toUpperCase()}* \u2013 ${us.town} (${us.rec}) ${where} ${p.when}${p.game ? ` in ${p.game}` : ''}.${opp.rank && !us.rank ? ` The ${opp.mascot} are ranked No. ${opp.rank}.` : ''}${p.was ? ` The ${us.mascot} ${p.was.us > p.was.them ? 'beat' : 'lost to'} ${p.was.opp} ${Math.max(p.was.us, p.was.them)}-${Math.min(p.was.us, p.was.them)} last time out.` : ''}`];
  if (rival) paras.push([rival.prize ? `The winner gets ${rival.prize}.` : rival.name ? '' : 'They are old rivals.', rival.kept ? `${rival.kept === 'W' ? us.town : opp.town} won it last year.` : '', rival.w + rival.l ? `${last} is ${rival.w}-${rival.l} in this one.` : `It's ${last}'s first.`].filter(Boolean).join(' '));
  paras.push(backup ? `${p.first} ${last}, the ${p.cls} backup, ${backup.battle >= 70 ? `could take the job from ${backup.starter} any week now` : backup.battle >= 35 ? `is making ${backup.starter} look over his shoulder` : `is still well behind ${backup.starter}. Good snaps will change that`}.`
    : p.games ? `${last}, a ${p.cls} ${p.style}, has thrown for ${yds(s.yards)} yards with ${some(s.tds, 'touchdown')} and ${some(s.int, 'interception')}${(s.ryds ?? 0) >= 60 ? `, and run for ${yds(s.ryds!)} more` : ''}.` : `${last}, a ${p.cls} ${p.style}, gets the first start of the season.`);
  paras.push(...p.more);
  return { head, deck, paras };
}

// ---------- after the game ----------
export interface Report {
  first: string; last: string; us: Side; opp: Side; pts: number; their: number; ot: boolean; when: string; game: string;
  line: TeamStats | null; // null: you didn't play
  part: string; // what you did out there, if it wasn't the whole game: "in relief"
  rival: string | null; // the prize
  duel?: string | null; // a rivalry without one: what the game's called (or just "the rivalry")
  kept: 'W' | 'L' | undefined; // who had it
  final: boolean; title: string;
  target: string; // "K. Hill caught five for 81 yards"
  run: string;
  seed: number;
  drilled?: { n: number; yds: number; td: number }; // the plays he had down from practice
}
export function after(r: Report): Story {
  const { last, us, opp, line: l } = r, won = r.pts > r.their, by = Math.abs(r.pts - r.their), score = `${Math.max(r.pts, r.their)}-${Math.min(r.pts, r.their)}`;
  const run = l?.rtd ?? 0, tds = (l?.tds ?? 0) + run, ryds = l?.ryds ?? 0, full = !!l && !r.part;
  const beat = r.ot ? 'outlast' : by >= 21 ? pick(r.seed, ['roll past', 'run away from']) : by >= 8 ? pick(r.seed, ['beat', 'handle']) : pick(r.seed, ['edge', 'hold off', 'slip past']);
  const head = won && r.final ? `${us.mascot} win ${r.title}`
    : r.rival ? (won ? `${r.kept === 'W' ? `${cap(r.rival)} stays` : `${cap(r.rival)} comes home`}: ${us.mascot} ${beat} ${opp.town}` : `${opp.mascot} take ${r.rival}`)
    : r.duel ? (won ? `${us.mascot} ${beat} ${opp.town} in ${r.duel}` : `${opp.town} wins ${r.duel}${r.kept === 'L' ? ' again' : ''}`)
    : won && r.game ? pick(r.seed, [`${us.mascot} win ${r.game}`, `${us.mascot} ${beat} ${opp.town} in ${r.game}`])
    : won ? (full && tds >= 3 ? `${last} ${!run ? 'throws' : !l!.tds ? 'runs for' : 'has'} ${num(tds)} touchdowns as ${us.mascot} ${beat} ${opp.town}` : full && l!.yards >= 300 ? `${last} throws for ${l!.yards} as ${us.mascot} ${beat} ${opp.town}` : full && ryds >= 100 ? `${last} runs for ${ryds} as ${us.mascot} ${beat} ${opp.town}` : `${us.mascot} ${beat} ${opp.town}`)
    : full && tds >= 3 ? `${cap(num(tds))} from ${last} not enough against ${opp.town}`
    : r.ot ? `${us.mascot} fall to ${opp.town} in overtime` : by >= 21 ? `Long night for ${us.mascot} against ${opp.town}` : by <= 3 ? `${us.mascot} come up just short against ${opp.town}` : `${opp.town} too much for ${us.mascot}`;
  const deck = !l ? `${last} watches from the sideline` : l.int >= 2 ? `${last} has ${num(l.int)} passes picked off` : tds >= 3 && r.target ? r.target : tds ? `${last}: ${yds(l.yards + ryds)} yards, ${some(tds, 'touchdown')}` : `${last} goes ${l.cmp} for ${l.att}`;
  const paras: string[] = [];
  const team = `${us.town} ${won ? (by >= 21 ? 'routed' : by >= 8 ? 'beat' : 'got by') : 'lost to'} ${opp.town} ${score}${r.ot ? ' in overtime' : ''}${r.game ? ` in ${r.game}` : ''} ${r.when}`;
  if (l && l.att) {
    const pct = l.cmp / l.att;
    paras.push(`*${us.town.toUpperCase()}* \u2013 ${r.first} ${last} ${r.part ? 'went' : pct >= 0.7 && l.att >= 8 ? 'was sharp, going' : 'went'} ${l.cmp} for ${l.att} for ${yds(l.yards)} yards${l.tds ? ` and ${some(l.tds, 'touchdown')}` : ''}${r.part ? ` ${r.part}` : ''}, and ${team}.`);
    const second: string[] = [];
    if (l.int) second.push(`${l.int === 1 ? 'One pass was' : `${cap(num(l.int))} were`} intercepted`); else if (l.att >= 10) second.push(`${last} was not intercepted`);
    if ((l.rush ?? 0) >= 2) second.push(`${second.length && !l.int ? 'ran' : `${last} ran`} ${num(l.rush!)} times for ${yds(ryds)} yards${run ? ` and ${some(run, 'score')}` : ''}`);
    if (l.sacks >= 2) second.push(`the ${opp.mascot} got home ${num(l.sacks)} times`);
    if (second.length) paras.push(`${cap(second.join(second.length > 2 ? ', ' : ', and ').replace(/, ([^,]*)$/, second.length > 2 ? ', and $1' : ', $1'))}.`);
  } else paras.push(`*${us.town.toUpperCase()}* \u2013 ${team}.${l ? '' : ` ${last} did not get in.`}`);
  const mates = [r.target && !deck.includes(r.target) ? r.target : '', r.run].filter(Boolean);
  const d = r.drilled;
  if (d && d.n >= 3) paras.push(d.yds / d.n >= 5.5 || d.td ? `The plays ${last} drilled all week went for ${yds(d.yds)} yards on ${num(d.n)} snaps${d.td ? ` and ${some(d.td, 'touchdown')}` : ''}.` : `The plays drilled all week got only ${yds(Math.max(0, d.yds))} yards on ${num(d.n)} snaps.`);
  if (mates.length) paras.push(`${mates.join('. ')}.`);
  return { head, deck, paras };
}
