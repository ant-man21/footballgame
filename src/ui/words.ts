// The game's data and news are written in capitals. Here they're turned into ordinary writing for the pages:
// nice() for names and headlines ("OKLAHOMA STATE" -> "Oklahoma State"), say() for sentences.
import { KICKOFF_SITES, RIVALRIES } from '../career/schedule';
import { COLLEGES } from '../career/recruiting';
import { STATES } from '../career/hsnames';
import { BOWLS } from '../career/postseason';

const CAPS = new Set(['BYU', 'UCF', 'UCLA', 'USC', 'LSU', 'SMU', 'TCU', 'UAB', 'FAU', 'FIU', 'UNLV', 'UTEP', 'UTSA', 'UT', 'UC', 'ULM', 'NC', 'VMI', 'A&M', 'A&T', 'OH', 'FL', 'PA', 'FBS', 'FCS', 'CFP', 'NFL', 'CPU', 'HB', 'PA', 'QB', 'QB1', 'QB2', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'NB', 'DB', 'TV', 'TD', 'INT', 'MVP', 'OT', 'PM', 'AM', 'MIKE', 'SEC', 'ACC', 'CUSA', 'MAC', 'AAC', 'P4', 'G5', 'II', 'III', 'IV', 'XP', 'FG', 'SWAC', 'MEAC', 'CAA', 'MVFC', 'UAC', 'NEC', 'AFCA', 'U.S.', '1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A']);
const SMALL = new Set(['OF', 'THE', 'AND', 'IN', 'AT', 'FOR', 'TO', 'A', 'AN', 'ON', 'BY', 'WITH', 'VS', 'FROM']);
const word = (w: string, first: boolean): string => {
  const bare = w.replace(/[^A-Z0-9&.]/g, '').replace(/\.$/, '');
  if (CAPS.has(bare)) return w;
  if (!first && SMALL.has(bare)) return w.toLowerCase();
  const cut = w.lastIndexOf('-');
  if (cut > 0 && CAPS.has(w.slice(cut + 1))) return `${word(w.slice(0, cut), first)}-${w.slice(cut + 1)}`; // (ALL-SEC -> All-SEC)
  if (/^NO\.\d/.test(w)) return w.replace('NO.', 'No. ');
  if (/^[A-Z]\.[A-Z']{2,}/.test(w)) return `${w.slice(0, 2)} ${word(w.slice(2), true)}`; // (H.RYAN -> H. Ryan)
  return w.toLowerCase().replace(/(^|[-'"(./])([a-z])/g, (m, p: string, c: string, i: number, all: string) => (p === "'" && i > 0 && all.length - i <= 3 ? m : p + c.toUpperCase())).replace(/^Mc([a-z])/, (_, c: string) => `Mc${c.toUpperCase()}`);
};
const named = new Map<string, string>();
/** A name or a headline: every word with a capital. */
export function nice(text: string): string {
  let t = named.get(text);
  if (t === undefined) {
    t = text.split(' ').map((w, i, all) => word(w, i === 0 || /[:.]$/.test(all[i - 1]))).join(' ');
    if (named.size > 3000) named.clear();
    named.set(text, t);
  }
  return t;
}

const known = new Map<string, string>();
let taught = false; // the colleges, the states... are in it
let finder: RegExp | null = null;
const said = new Map<string, string>();
/** Names that keep their capitals in a sentence. */
export function know(names: string[]): void {
  for (const n of names) if (n && !known.has(n)) { known.set(n, nice(n)); finder = null; }
  if (!finder) said.clear();
}
let short: string[] = [];
/** The short names of the two teams on the field: they stay in capitals in a sentence. */
export function playing(names: string[]): void {
  for (const n of short) known.delete(n);
  short = names.filter((n) => n !== 'YOU' && !known.has(n));
  if (!taught) learn();
  for (const n of short) known.set(n, n);
  finder = null; said.clear();
}
function learn(): void { taught = true; know([...COLLEGES.flatMap((c) => [c.name, c.mascot, c.conference]), ...STATES.map((s) => s.name), ...RIVALRIES.flatMap((r) => [r.name, r.prize]).filter((n): n is string => !!n && n !== 'THE GAME').map((n) => n.replace(/^THE /, '')), ...RIVALRIES.flatMap((r) => r.site ?? []), ...KICKOFF_SITES, ...BOWLS.flatMap((b) => [b.name, b.city]), 'HEISMAN', 'WALTER PAYTON', 'FRIDAY', 'SATURDAY', 'SATURDAYS', 'ALL-AMERICAN', 'ALL-STATE', 'MR. FOOTBALL', 'PREP ZONE', 'COACH', 'I']); }
/** A sentence: small letters, with capitals for the names in it. */
export function say(text: string): string {
  let t = said.get(text);
  if (t !== undefined) return t;
  if (!taught) learn();
  finder ??= new RegExp(`(?<![A-Z0-9])(${[...known.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![A-Z0-9])`, 'g');
  const keep: string[] = [], mark = (s: string) => { keep.push(s); return `\u0001${keep.length - 1}\u0002`; };
  t = text.replace(finder, (m) => mark(known.get(m)!)).replace(/NO\.(\d)/g, (_, d: string) => mark(`No. ${d}`)).replace(/[A-Z0-9&.]+/g, (w) => (CAPS.has(w) || CAPS.has(w.replace(/\.$/, '')) ? mark(w) : w)).replace(/\b[A-Z]\.[A-Z'-]+/g, (w) => mark(nice(w)))
    .toLowerCase().replace(/(^|[.!?:] +)([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase()).replace(/\u0001(\d+)\u0002/g, (_, i: string) => keep[+i]).replace(/\u0001(\d+)\u0002/g, (_, i: string) => keep[+i]);
  if (said.size > 2000) said.clear();
  said.set(text, t);
  return t;
}
/** A line of news with its full stop. */
export const line = (text: string): string => { const t = say(text); return /[.!?]$/.test(t) ? t : `${t}.`; };
/** 1st, 2nd, 3rd... */
export const nth = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** "H.RYAN" or "HANK RYAN" -> "Ryan". */
export const surname = (n: string): string => nice(n).replace(/^.*?[. ]+(?=\S)/, '');
