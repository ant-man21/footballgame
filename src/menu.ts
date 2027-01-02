// The huddle: call your play (offense) or your defense before every snap.
// Category tabs, cards with diagrams, pages when a tab has more than fit, quick
// buttons (same play / auto / punt), and a settings panel (opened from pause).
import { C } from './config';
import { drawCallArt } from './defart';
import { CALLS, type Call, DEF_CATEGORIES, callCategory, rushLabel } from './defense/calls';
import { widthOf, write } from './type';
import { drawPlayArt } from './playart';
import { FORMATIONS } from './playbook/formations';
import { CATEGORIES, PLAYS, type Play } from './playbook/plays';
import { AIMS, CAMERAS, DIFFICULTIES, DRIVES, QUARTERS, SIDES, SPEEDS, type Settings, cycle } from './settings';
import { drawLogo, titlePlate } from './title';
import { type Rect, T, arrowButton, box, button, fill, go, hit, label, rect, rule, screenBg, slant, stepper, tab, theme } from './ui/kit';
import { nice, say } from './ui/words';
import type { Vec } from './util';
import type { View } from './view';
import type { Level } from './exhibition';


export type MenuAction =
  | { type: 'pick'; play: Play }
  | { type: 'pickCall'; call: Call }
  | { type: 'same' } | { type: 'flip' } | { type: 'flag' } | { type: 'auto' } | { type: 'subs' } | { type: 'punt' } | { type: 'fg' } | { type: 'xp' }
  | { type: 'close' } | { type: 'settings' } | { type: 'log' } | { type: 'start'; level: Level } | { type: 'team' } | { type: 'career' }
  | { type: 'practice' } | { type: 'random' } | { type: 'against' } | { type: 'spot' } // (the practice field)
  | null;

type Line = { text: string; color: string };
export interface Intel { left: Line[]; right: Line[] } // two short lines in each top corner of the huddle

export interface MenuOptions {
  kind: 'offense' | 'defense';
  selectedId: string | null; // last call, highlighted
  settings: Settings;
  subtitle?: string; // e.g. "2ND & 7 - OWN 35 - Q2 1:48"
  fourthDown?: boolean; // offense: show PUNT
  fieldGoal?: number | null; // offense: show FG (the kick's distance in yards)
  extraPoint?: boolean; // offense, after a touchdown: show KICK XP (any play goes for 2)
  settingsOnly?: boolean; // opened from pause: just the settings, over the field
  rows?: (keyof Settings)[]; // which of them: what makes a difference in this game
  flag?: () => 'set' | 'can' | null; // FLAG LAST PLAY there: already flagged, possible, nothing to flag
  mirror?: () => boolean; // offense: the plays run the other way round (the cards show it)
  flipped?: () => boolean; // you chose that with FLIP
  intel?: () => Intel; // what to know before you call it: who their defense has out there, who's winning up front
  subs?: () => string; // defense: your personnel (SUBS cycles through it)
  script?: { cards: { id: string; note: string; sharp: boolean }[]; next: number }; // offense, career: the coach's plays for this week get their own tab; next: the one he'd call now
  practice?: () => { against: string | null; spot: string }; // the practice field: random plays, which defense, where the ball is
  head?: string; // instead of CALL A PLAY
  auto?: string; // instead of AUTO (defense)
  title?: boolean; // the start screen: PLAY NOW, CAREER, TEAM, SETTINGS (game options live in SETTINGS)
}

type Option = { id: string; name: string };
/** group: 0 = how you play, in every game; 1 = PLAY NOW games (a career has its own, on GAME PLAN). hints: what each value means (or `all`). */
interface SettingRow { key: keyof Settings; group: 0 | 1; label: string; list: Option[]; hints: Record<string, string> }
const GROUPS = ['Every game', 'Play now games'];
const SETTING_ROWS: SettingRow[] = [
  { key: 'camera', group: 0, label: 'Camera', list: CAMERAS, hints: { close: 'BIGGER PLAYERS, LESS FIELD', normal: 'EVERY RECEIVER IN THE PICTURE', wide: 'MORE FIELD, SMALLER PLAYERS' } },
  { key: 'aim', group: 0, label: 'Throwing', list: AIMS, hints: { pull: 'PULL BACK AND LET GO', aim: 'DRAG TO THE SPOT, LET GO' } },
  { key: 'speed', group: 0, label: 'Game speed', list: SPEEDS, hints: { slow: 'MORE TIME TO READ', normal: 'THE USUAL PACE', fast: 'LESS TIME TO READ' } },
  { key: 'drives', group: 0, label: 'Their drives', list: DRIVES, hints: { show: 'OFFENSE ONLY: THEIR BEST PLAYS', result: 'OFFENSE ONLY: JUST THE SCORE' } },
  { key: 'difficulty', group: 1, label: 'Difficulty', list: DIFFICULTIES, hints: { rookie: 'WEAKER TEAMS', pro: 'AN EVEN MATCH', allpro: 'STRONGER TEAMS' } },
  { key: 'quarter', group: 1, label: 'Quarters', list: QUARTERS, hints: { all: 'FROM YOUR NEXT GAME ON' } },
  { key: 'defense', group: 1, label: 'You play', list: SIDES, hints: { play: 'YOU ARE THE MIDDLE LINEBACKER', sim: 'THEIR DRIVES ARE SIMULATED' } },
];

type Item = { id: string; cat: string; play?: Play; call?: Call; note?: string; sharp?: boolean; next?: boolean }; // note: from the script: what it's for

export class Menu {
  tab: string;
  page = 0;
  showSettings: boolean;
  logNote = ''; // what COPY PLAY LOG did
  private touched: keyof Settings = 'camera'; // the setting changed last (in a game: the line under them is about it)
  pickLevel = false; // the title screen: PLAY NOW's level picker is open
  private items: Item[];
  private cats: readonly { id: string; name: string }[];

  constructor(private o: MenuOptions) {
    this.showSettings = !!o.settingsOnly; // the title screen opens its settings with SETTINGS
    if (o.kind === 'offense') {
      this.cats = CATEGORIES;
      this.items = PLAYS.map((p) => ({ id: p.id, cat: p.category, play: p }));
      if (o.script) { // the coach's tab first
        const { cards, next } = o.script;
        this.cats = [{ id: 'script', name: 'SCRIPT' }, ...CATEGORIES];
        this.items.unshift(...cards.map((c, i) => ({ id: c.id, cat: 'script', play: PLAYS.find((p) => p.id === c.id)!, note: c.note, sharp: c.sharp, next: i === next })));
      }
    } else {
      this.cats = DEF_CATEGORIES;
      this.items = CALLS.map((c) => ({ id: c.id, cat: callCategory(c), call: c }));
    }
    this.tab = o.script && o.script.next >= 0 ? 'script' : this.items.find((it) => it.id === o.selectedId && it.cat !== 'script')?.cat ?? this.cats[0].id;
    const inTab = this.items.filter((it) => it.cat === this.tab);
    this.page = Math.max(0, Math.floor(inTab.findIndex((it) => it.id === o.selectedId) / 6));
  }

  get selectedId(): string | null { return this.o.selectedId; }
  get practicing(): boolean { return !!this.o.practice; }
  get side(): 'offense' | 'defense' { return this.o.kind; }

  /** Card grid: 2 columns x 3 rows in portrait, 3 x 2 in landscape; pages beyond that. */
  layout(v: View) {
    const gap = this.cats.length > 5 ? 2 : 3;
    const cols = v.landscape ? 3 : 2, rows = v.landscape ? 2 : 3, per = cols * rows;
    const tabY = v.landscape ? 20 : 30, tabH = v.landscape ? 12 : 13;
    const n = this.cats.length;
    const tabW = Math.floor(((v.landscape ? 240 : v.w - 8) - gap * (n - 1)) / n);
    const tabX0 = Math.round((v.w - (tabW * n + gap * (n - 1))) / 2);
    const tabs = this.cats.map((c, i) => ({ cat: c, r: { x: tabX0 + i * (tabW + gap), y: tabY, w: tabW, h: tabH } }));
    const top = tabY + tabH + 4, bottom = v.h - 22;
    const x0 = v.left + 4, x1 = v.w - v.right - 4; // clear of the notch and the home bar
    const cw = Math.floor((x1 - x0 - 4 * (cols - 1)) / cols);
    const ch = Math.floor((bottom - top - 4 * (rows - 1)) / rows);
    const all = this.items.filter((it) => it.cat === this.tab);
    const pages = Math.max(1, Math.ceil(all.length / per));
    const page = Math.min(this.page, pages - 1);
    const cards = all.slice(page * per, page * per + per).map((it, i) => ({
      it, r: { x: x0 + (i % cols) * (cw + 4), y: top + Math.floor(i / cols) * (ch + 4), w: cw, h: ch },
    }));
    // quick buttons along the bottom
    const by = v.h - 18;
    const labels: { type: 'flip' | 'same' | 'auto' | 'subs' | 'punt' | 'fg' | 'xp' | 'random' | 'against' | 'spot'; label: string }[] = [], pr = this.o.practice?.();
    if (pr) labels.push({ type: 'random', label: 'RANDOM PLAYS' }, { type: 'against', label: pr.against ? `VS ${pr.against}` : 'ANY DEFENSE' }, { type: 'spot', label: pr.spot });
    if (this.o.extraPoint) labels.push({ type: 'xp', label: 'KICK XP' });
    if (this.o.kind === 'defense') labels.push({ type: 'auto', label: this.o.auto ?? 'AUTO' });
    if (this.o.flipped) labels.push({ type: 'flip', label: this.o.flipped() ? 'FLIPPED' : 'FLIP' });
    if (this.o.selectedId && !this.o.head) labels.push({ type: 'same', label: this.o.kind === 'offense' ? 'SAME PLAY' : 'SAME CALL' });
    if (this.o.subs) labels.push({ type: 'subs', label: `SUBS: ${this.o.subs().toUpperCase()}` });
    if (this.o.fourthDown) labels.push({ type: 'punt', label: 'PUNT' });
    if (this.o.fieldGoal) labels.push({ type: 'fg', label: `FG ${this.o.fieldGoal}` });
    const bw = Math.min(pr ? 62 : this.o.auto ? 70 : 52, Math.floor((x1 - x0 - (pages > 1 ? 52 : 0)) / Math.max(1, labels.length)) - 4), total = labels.length * bw + (labels.length - 1) * 4;
    const quick = labels.map((l, i) => ({ ...l, r: { x: Math.round(v.w / 2 - total / 2 + i * (bw + 4)), y: by, w: bw, h: 14 } }));
    const prev = pages > 1 ? { x: x0, y: by, w: 22, h: 14 } : null;
    const next = pages > 1 ? { x: x1 - 22, y: by, w: 22, h: 14 } : null;
    return { tabs, cards, quick, prev, next, page, pages };
  }

  /** The title screen's buttons, stacked in the middle. */
  titleLayout(v: View) {
    const land = v.landscape, w = land ? 136 : 144, x = land ? v.left + 12 : Math.round((v.w - w) / 2);
    const big = land ? 24 : 28, small = land ? 18 : 20, gap = land ? 5 : 6;
    const play = { x, y: land ? 82 : 196 + Math.round((v.h - 320) * 0.6), w, h: big };
    const career = { x, y: play.y + big + gap, w, h: big };
    const third = Math.floor((w - 2 * 4) / 3);
    const team = { x, y: career.y + big + gap, w: third, h: small };
    return { play, career, team, practice: { ...team, x: x + third + 4 }, settings: { ...team, x: x + 2 * (third + 4) } };
  }

  /** PLAY NOW's level picker: HIGH SCHOOL / COLLEGE (random schools) / PRO (the classic game), BACK. */
  levelLayout(v: View) {
    const land = v.landscape, t = this.titleLayout(v).play, small = land || v.h < 336, h = small ? 22 : 26, gap = 5, y0 = land ? 57 : t.y; // (a small phone: lower buttons)
    const r = (i: number) => ({ x: t.x, y: y0 + i * (h + gap), w: t.w, h });
    const side = { x: t.x, y: y0 + 3 * (h + gap) + 2, w: t.w, h: land ? 15 : 16 }; // both sides of the ball, or offense only
    const back = { x: Math.round(t.x + t.w / 2 - 30), y: side.y + side.h + (land ? 4 : 6), w: 60, h: 14 };
    return { hs: r(0), college: r(1), pro: r(2), side, back };
  }

  /**
   * SETTINGS. From the title: every setting, a line each (label, < value >, what it means), in two groups. In a game: only
   * what works right now, as a strip along the top (tap a value for the next one) with the field under it, so you see
   * what the camera does.
   */
  settingsLayout(v: View) {
    const none = { x: -99, y: -99, w: 0, h: 0 };
    if (this.o.settingsOnly) {
      const list = SETTING_ROWS.filter((r) => this.o.rows?.includes(r.key)), x0 = v.left + 4, w = v.w - v.right - 4 - x0, bw = Math.floor((w - 4 * (list.length - 1)) / list.length);
      const rows = list.map((row, i) => { const x = x0 + i * (bw + 4); return { row, x, y: 5, left: none, right: { x, y: 13, w: bw, h: 17 } }; }), r = (x: number, bw: number) => ({ x, y: 35, w: bw, h: 14 });
      return { rows, heads: [], done: r(x0 + w - 50, 50), log: r(x0 + w - 124, 70), flag: this.o.flag?.() ? r(x0 + w - 198, 70) : null };
    }
    const land = v.landscape, w = land ? Math.floor(v.w / 2) - 17 : v.w - 18, gap = land ? 30 : Math.min(30, Math.floor((v.h - 98) / SETTING_ROWS.length)), top = land ? 25 : 33;
    const heads: { x: number; y: number; text: string }[] = [], rows: { row: SettingRow; x: number; y: number; left: Rect; right: Rect }[] = [];
    let y = top;
    for (const [i, group] of GROUPS.entries()) {
      const x = land ? Math.round(v.w / 2 + (i ? 8 : -8 - w)) : Math.round((v.w - w) / 2);
      if (land) y = top;
      heads.push({ x, y, text: group }); y += 10;
      for (const row of SETTING_ROWS.filter((r) => r.group === i)) { rows.push({ row, x, y: y + 4, left: { x: x + w - 74, y, w: 20, h: 17 }, right: { x: x + w - 20, y, w: 20, h: 17 } }); y += gap; }
      y += 5;
    }
    const mid = Math.round(v.w / 2), by = v.h - 18;
    return { rows, heads, done: land ? { x: mid + 4, y: by - 4, w: 110, h: 20 } : { x: mid + 2, y: by - 11, w: mid - 11, h: 26 }, log: land ? { x: mid - 106, y: by - 4, w: 106, h: 20 } : { x: 9, y: by - 11, w: mid - 11, h: 26 }, flag: null };
  }

  tap(p: Vec, v: View): MenuAction {
    if (this.o.title && !this.showSettings) {
      if (this.pickLevel) { // PLAY NOW: which level
        const P = this.levelLayout(v);
        if (hit(P.back, p)) { this.pickLevel = false; return null; }
        if (hit(P.side, p)) { this.o.settings.defense = this.o.settings.defense === 'sim' ? 'play' : 'sim'; return { type: 'settings' }; }
        for (const [k, r] of [['hs', P.hs], ['college', P.college], ['pro', P.pro]] as const) if (hit(r, p)) { this.pickLevel = false; return { type: 'start', level: k }; }
        return null;
      }
      const L = this.titleLayout(v);
      if (hit(L.play, p)) { this.pickLevel = true; return null; }
      if (hit(L.career, p)) return { type: 'career' };
      if (hit(L.team, p)) return { type: 'team' };
      if (hit(L.practice, p)) return { type: 'practice' };
      if (hit(L.settings, p)) this.showSettings = true;
      return null;
    }
    if (this.showSettings) {
      const { rows, done, log, flag } = this.settingsLayout(v);
      if (hit(log, p)) return { type: 'log' };
      if (flag && hit(flag, p)) return { type: 'flag' };
      for (const r of rows) {
        const dir = hit(r.left, p) ? -1 : hit(r.right, p) ? 1 : 0;
        if (!dir) continue;
        const s = this.o.settings as unknown as Record<string, string>;
        s[r.row.key] = cycle(r.row.list, s[r.row.key], dir);
        this.touched = r.row.key;
        return { type: 'settings' };
      }
      if (hit(done, p)) {
        if (this.o.title) { this.showSettings = false; return { type: 'settings' }; } // back to the title screen
        if (this.o.settingsOnly) return { type: 'close' };
        this.showSettings = false;
      }
      return null;
    }
    const { tabs, cards, quick, prev, next, page, pages } = this.layout(v);
    for (const t of tabs) if (hit(t.r, p)) { this.tab = t.cat.id; this.page = 0; return null; }
    for (const c of cards) {
      if (!hit(c.r, p)) continue;
      this.o.selectedId = c.it.id;
      return c.it.play ? { type: 'pick', play: c.it.play } : { type: 'pickCall', call: c.it.call! };
    }
    if (prev && hit(prev, p)) { this.page = (page - 1 + pages) % pages; return null; }
    if (next && hit(next, p)) { this.page = (page + 1) % pages; return null; }
    for (const q of quick) if (hit(q.r, p)) return { type: q.type };
    return null;
  }

  render(ctx: CanvasRenderingContext2D, v: View, dark: number | null = null): void {
    theme();
    if (this.o.title && !this.showSettings) { this.renderTitle(ctx, v, dark); return; }
    if (!this.o.settingsOnly) screenBg(ctx, v);
    if (this.showSettings) { this.renderSettings(ctx, v); return; }
    const offense = this.o.kind === 'offense';
    // the corners: what the defense is up to, and the matchup up front (left of the PAUSE button); the title goes between them, on a short screen without the left one
    const intel = v.landscape ? this.o.intel?.() : undefined, wide = (l: { text: string }[]) => Math.max(0, ...l.map((t) => widthOf(say(t.text))));
    const head = this.o.head ?? (offense ? 'CALL A PLAY' : 'CALL A DEFENSE'), sub = nice(this.o.subtitle ?? '').replace(/ - /g, ', '), need = Math.max(widthOf(head, { size: 8, face: 'show' }), widthOf(sub));
    const x1 = v.w - v.right - 53, b = intel ? x1 - wide(intel.right) - 6 : v.w, a = intel ? v.left + 5 + wide(intel.left) + 6 : 0, tight = b - a < need;
    const mid = Math.min(Math.max(v.w / 2, (tight ? v.left : a) + need / 2), b - need / 2);
    write(ctx, head, mid, v.landscape ? 3 : 6, { size: 8, face: 'show', align: 'center' });
    if (sub) write(ctx, sub, mid, v.landscape ? 13.5 : 21, { align: 'center', color: T.dim, max: b - a });
    if (!tight) intel?.left.forEach((l, i) => write(ctx, say(l.text), v.left + 5, 4 + i * 8, { color: l.color }));
    intel?.right.forEach((l, i) => write(ctx, say(l.text), x1, 4 + i * 8, { align: 'right', color: l.color }));

    const { tabs, cards, quick, prev, next, page, pages } = this.layout(v);
    rule(ctx, 0, tabs[0].r.y + tabs[0].r.h - 0.5, v.w);
    for (const t of tabs) tab(ctx, t.r, nice(t.cat.name), t.cat.id === this.tab);

    for (const { it, r } of cards) {
      const script = it.cat === 'script';
      const picked = it.id === this.o.selectedId, artH = r.h - 22, ty = r.y + artH + 5;
      box(ctx, r, T.raise, picked ? C.yellow : T.raise);
      const words = (name: string, left: string, right: string, hot: boolean) => {
        write(ctx, name, r.x + 5, ty, { size: 5.6, face: 'bold', max: r.w - 10 });
        const rw = write(ctx, right, r.x + r.w - 5, ty + 9, { size: 4.4, align: 'right', color: hot ? C.orange : T.dim });
        write(ctx, left, r.x + 5, ty + 9, { size: 4.4, color: T.faint, max: r.w - rw - 14 });
      };
      if (it.play) {
        drawPlayArt(ctx, it.play, r.x + 2, r.y + 2, r.w - 4, artH, this.o.mirror?.());
        const set = FORMATIONS[it.play.formation].name;
        words(nice(it.play.name), script ? it.note! : nice(this.o.mirror?.() ? set.replace(/ RT$/, ' LT') : set), say(it.play.vs).replace(/^Vs/, 'vs'), false);
        if (script && it.sharp) this.tag(ctx, r, 'Sharp', C.green, 0);
        if (script && it.next) this.tag(ctx, r, 'Next', C.yellow, it.sharp ? 1 : 0);
      } else if (it.call) {
        drawCallArt(ctx, it.call, r.x + 2, r.y + 2, r.w - 4, artH);
        words(nice(it.call.name), it.call.family === 'man' ? 'Man' : 'Zone', say(rushLabel(it.call)), it.call.rush.length >= 5);
      }
    }

    for (const q of quick) button(ctx, q.r, say(q.label).replace(/^Fg/, 'FG'), C.white, q.type === 'flip' && this.o.flipped?.() ? C.yellow : q.type === 'xp' || q.type === 'fg' ? T.line : undefined);
    if (prev && next) {
      arrowButton(ctx, prev, -1);
      arrowButton(ctx, next, 1);
      write(ctx, `${page + 1} of ${pages}`, v.w - v.right - 6, v.landscape ? 23 : 21, { align: 'right', size: 4.4, color: T.faint });
    }
  }

  /** A small sign in the corner of a card. */
  private tag(ctx: CanvasRenderingContext2D, r: Rect, text: string, color: string, n: number): void {
    const w = 24, q = { x: r.x + r.w - 4 - w - n * (w + 3), y: r.y + 4, w, h: 9 };
    slant(ctx, q, color, 2);
    label(ctx, q, text, C.ink, { face: 'bold', size: 4.8 });
  }

  /** The title screen: the name, the buttons on a slanted plate, and the game going on behind them. dark: how much of that picture is still dark (null = there is none). */
  private renderTitle(ctx: CanvasRenderingContext2D, v: View, dark: number | null): void {
    const L = this.titleLayout(v), mid = L.play.x + L.play.w / 2;
    if (dark === null) screenBg(ctx, v);
    titlePlate(ctx, v, dark ?? 0, v.landscape ? L.play.x + L.play.w + 14 : L.play.y - 30);
    if (v.landscape) drawLogo(ctx, mid - 2, this.pickLevel ? 7 : 11, this.pickLevel ? 18 : 27); else drawLogo(ctx, mid, 6 + Math.round((v.h - 320) * 0.5), 33);
    const big = (r: Rect, text: string) => { slant(ctx, r, T.raise); label(ctx, r, text, C.white, { face: 'show', size: 9 }); };
    if (this.pickLevel) {
      const P = this.levelLayout(v), only = this.o.settings.defense === 'sim';
      big(P.hs, 'HIGH SCHOOL');
      big(P.college, 'COLLEGE');
      big(P.pro, 'PRO');
      button(ctx, P.side, only ? 'You play: offense only' : 'You play: both sides');
      label(ctx, P.back, 'Back', T.dim, { face: 'bold' });
      return;
    }
    go(ctx, L.play, 'PLAY NOW');
    big(L.career, 'CAREER');
    button(ctx, L.team, 'Team');
    button(ctx, L.practice, 'Practice');
    button(ctx, L.settings, 'Settings');
    write(ctx, `Build ${__BUILD__}`, mid, v.landscape ? v.h - 9 : v.h - 8, { size: 4, align: 'center', color: T.faint });
  }

  private renderSettings(ctx: CanvasRenderingContext2D, v: View): void {
    const { rows, heads, done, log, flag } = this.settingsLayout(v), s = this.o.settings as unknown as Record<string, string>, only = !!this.o.settingsOnly;
    if (only) fill(ctx, rect(0, 0, v.w, 55), T.page); else write(ctx, 'SETTINGS', 9, v.landscape ? 6 : 10, { size: v.landscape ? 9 : 10.5, face: 'show' });
    for (const h of heads) { write(ctx, h.text, h.x, h.y, { size: 5, color: T.accent, face: 'bold' }); }
    for (const { row, x, y, left, right } of rows) {
      const i = row.list.findIndex((o) => o.id === s[row.key]), name = nice(row.list[i]?.name ?? ''), hint = say(row.hints[s[row.key]] ?? row.hints.all ?? '');
      if (only) { // one button: the next value; the dots say how many there are and which one it is
        const cx = right.x + right.w / 2, n = row.list.length;
        write(ctx, row.label, cx, y, { align: 'center', color: T.dim, size: 4.6, max: right.w });
        slant(ctx, right, T.raise, 2);
        label(ctx, { ...right, h: right.h - 2 }, name, C.white, { face: 'bold' });
        for (let k = 0; k < n; k++) fill(ctx, rect(cx - n * 2.5 + k * 5 + 1, right.y + right.h - 3.5, 3, 1), k === i ? C.yellow : T.faint);
        if (row.key === this.touched) write(ctx, hint, rows[0].x, done.y + 5, { max: log.x - rows[0].x - 80 });
        continue;
      }
      write(ctx, row.label, x, y - 1, { size: 5.6, face: 'bold', max: left.x - x - 4 });
      write(ctx, hint, x, y + 8, { size: 4.4, color: T.faint, max: left.x - x - 5 });
      stepper(ctx, left, right, name);
    }
    if (flag) { const set = this.o.flag?.() === 'set'; button(ctx, flag, set ? 'Flagged' : 'Flag last play', set ? C.orange : C.white); }
    button(ctx, log, this.logNote ? say(this.logNote) : 'Copy play log', this.logNote ? C.green : C.white, this.logNote ? T.line : undefined);
    go(ctx, done, 'DONE');
  }
}
