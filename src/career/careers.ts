// Your careers. A career is one player: his high school years, then college, one after the other. The one that's open
// is in the two saves (save.ts, college.ts); the others wait in a list under one key, each with both of his parts, and
// change places with it (switchTo). Everybody is in the list before anything is replaced, so a full phone or a closed
// app never loses one.
import type { CareerSave } from './career';
import { COLLEGE_KEY, type CollegeSave, linked, loadCollege } from './college';
import { CAREER_KEY, loadCareer, migrate } from './save';

export const CAREERS_KEY = 'footballgame.careers.v1';
/** Side by side, the open one included (a career takes up to ~230 KB of the ~5 MB a phone gives us). */
export const MAX_CAREERS = 4;

export interface Saved { hs: CareerSave | null; college: CollegeSave | null }

/** Who he is: his high school save's seed (college's comes from it). */
export const careerId = (p: Saved): number => (p.college ? linked(p.college.seed) : p.hs!.seed | 0);
/** Nothing left to play: he lives on in PAST CAREERS. */
export const isOver = (p: Saved): boolean => !!p.hs && !!p.college && p.college.phase === 'done';

/** The career that's open. */
export function openCareer(): Saved | null {
  const hs = loadCareer(), college = loadCollege();
  return hs || college ? { hs, college } : null;
}

/** The others, the latest first. */
export function otherCareers(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(CAREERS_KEY) ?? '[]') as Saved[];
    return Array.isArray(list) ? list.map((p) => ({ hs: p?.hs ? migrate(p.hs as never) : null, college: p?.college ?? null })).filter((p) => p.hs || p.college) : [];
  } catch { return []; }
}

const put = (key: string, v: unknown): void => { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); };
const keep = (list: Saved[]): void => put(CAREERS_KEY, list.length ? list : null);

/**
 * Makes sure the two saves are the same player. Before careers were one, a new
 * high school career could stand next to an older player's college: he gets his
 * own place in the list.
 */
export function tidyCareers(): void {
  const now = openCareer();
  if (!now) return;
  const list = otherCareers(), id = careerId({ hs: now.hs, college: now.hs ? null : now.college });
  try {
    if (now.hs && now.college && linked(now.college.seed) !== id) {
      const him = linked(now.college.seed), part = list.find((p) => careerId(p) === him);
      keep([{ hs: part?.hs ?? null, college: now.college }, ...list.filter((p) => p !== part && careerId(p) !== id)]);
      put(COLLEGE_KEY, null);
    } else if (list.some((p) => careerId(p) === id)) keep(list.filter((p) => careerId(p) !== id)); // (closed in the middle of a change)
  } catch { /* no room: they stay where they are */ }
}

/** Opens another career (null: nobody, for a new one); the one that was open goes into the list. False: no room on the phone, nothing has changed. */
export function switchTo(id: number | null): boolean {
  const now = openCareer(), list = otherCareers(), next = id === null ? null : list.find((p) => careerId(p) === id);
  if (next === undefined) return false;
  const all = now && !isOver(now) ? [now, ...list.filter((p) => careerId(p) !== careerId(now))] : list;
  try {
    keep(all);
    put(CAREER_KEY, next?.hs ?? null);
    put(COLLEGE_KEY, next?.college ?? null);
  } catch {
    try { put(CAREER_KEY, null); put(COLLEGE_KEY, null); put(CAREER_KEY, now?.hs ?? null); put(COLLEGE_KEY, now?.college ?? null); keep(list); } catch { /* he's in the list */ }
    return false;
  }
  if (next) keep(all.filter((p) => p !== next));
  return true;
}

/** The open career is gone for good. */
export function eraseCareer(): void { try { put(CAREER_KEY, null); put(COLLEGE_KEY, null); } catch { /* ignore */ } }
