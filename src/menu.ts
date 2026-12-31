// The huddle: call your play (offense) or your defense before every snap.
// Category tabs, cards with diagrams, pages when a tab has more than fit, quick
// buttons (same play / auto / punt), and a settings panel (opened from pause).
import { C } from './config';
import { drawCallArt } from './defart';
import { CALLS, type Call, DEF_CATEGORIES, callCategory, rushLabel } from './defense/calls';
import { drawText, textWidth } from './font';
import { drawPlayArt } from './playart';
import { FORMATIONS } from './playbook/formations';
import { CATEGORIES, PLAYS, type Play } from './playbook/plays';
import { AIMS, CAMERAS, DIFFICULTIES, DRIVES, QUARTERS, SIDES, SPEEDS, type Settings, cycle } from './settings';
import { drawLogo, titlePlate } from './title';
import { EDGE, type Rect, box, button, hit, label, screenBg, stepper, tab } from './ui/kit';
import type { Vec } from './util';
import type { View } from './view';
import type { Level } from './exhibition';


export type MenuAction =
  | { type: 'pick'; play: Play }
  | { type: 'pickCall'; call: Call }
  | { type: 'same' } | { type: 'flip' } | { type: 'flag' } | { type: 'auto' } | { type: 'subs' } | { type: 'punt' } | { type: 'fg' } | { type: 'xp' }
  | { type: 'close' } | { type: 'settings' } | { type: 'log' } | { type: 'start'; level: Level } | { type: 'team' } | { type: 'career' }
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
  title?: boolean; // the start screen: PLAY NOW, CAREER, TEAM, SETTINGS (game options live in SETTINGS)
}

type Option = { id: string; name: string };
/** group: 0 = how you play, in every game; 1 = PLAY NOW games (a career has its own, on GAME PLAN). hints: what each value means (or `all`). */
interface SettingRow { key: keyof Settings; group: 0 | 1; label: string; list: Option[]; hints: Record<string, string> }
const GROUPS = ['EVERY GAME', 'PLAY NOW GAMES'];
const SETTING_ROWS: SettingRow[] = [
  { key: 'camera', group: 0, label: 'CAMERA', list: CAMERAS, hints: { close: 'BIGGER PLAYERS, LESS OF THE FIELD', normal: 'EVERY RECEIVER IN THE PICTURE', wide: 'MORE OF THE FIELD, SMALLER PLAYERS' } },
  { key: 'aim', group: 0, label: 'THROWING', list: AIMS, hints: { pull: 'PULL BACK LIKE A SLINGSHOT, LET GO', aim: 'DRAG TO THE SPOT, LET GO' } },
  { key: 'speed', group: 0, label: 'GAME SPEED', list: SPEEDS, hints: { slow: 'MORE TIME TO READ THE DEFENSE', normal: 'THE USUAL PACE', fast: 'LESS TIME TO READ THE DEFENSE' } },
  { key: 'drives', group: 0, label: 'THEIR DRIVES', list: DRIVES, hints: { show: 'OFFENSE ONLY: WATCH THEIR BIG PLAYS', result: 'OFFENSE ONLY: JUST HOW IT ENDED' } },
  { key: 'difficulty', group: 1, label: 'DIFFICULTY', list: DIFFICULTIES, hints: { rookie: 'WEAKER TEAMS, MORE CATCHES FOR YOU', pro: 'AN EVEN MATCH', allpro: 'STRONGER TEAMS' } },
  { key: 'quarter', group: 1, label: 'QUARTERS', list: QUARTERS, hints: { all: 'FROM YOUR NEXT GAME ON' } },
  { key: 'defense', group: 1, label: 'YOU PLAY', list: SIDES, hints: { play: 'ON DEFENSE YOU ARE THE LINEBACKER', sim: 'THEIR DRIVES ARE SIMULATED' } },
];

type Item = { id: string; cat: string; play?: Play; call?: Call };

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
    } else {
      this.cats = DEF_CATEGORIES;
      this.items = CALLS.map((c) => ({ id: c.id, cat: callCategory(c), call: c }));
    }
    this.tab = this.items.find((it) => it.id === o.selectedId)?.cat ?? this.cats[0].id;
    const inTab = this.items.filter((it) => it.cat === this.tab);
    this.page = Math.max(0, Math.floor(inTab.findIndex((it) => it.id === o.selectedId) / 6));
  }

  get selectedId(): string | null { return this.o.selectedId; }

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
    const labels: { type: 'flip' | 'same' | 'auto' | 'subs' | 'punt' | 'fg' | 'xp'; label: string }[] = [];
    if (this.o.extraPoint) labels.push({ type: 'xp', label: 'KICK XP' });
    if (this.o.kind === 'defense') labels.push({ type: 'auto', label: 'AUTO' });
    if (this.o.flipped) labels.push({ type: 'flip', label: this.o.flipped() ? 'FLIPPED' : 'FLIP' });
    if (this.o.selectedId) labels.push({ type: 'same', label: this.o.kind === 'offense' ? 'SAME PLAY' : 'SAME CALL' });
    if (this.o.subs) labels.push({ type: 'subs', label: `SUBS ${this.o.subs().toUpperCase()}` });
    if (this.o.fourthDown) labels.push({ type: 'punt', label: 'PUNT' });
    if (this.o.fieldGoal) labels.push({ type: 'fg', label: `FG ${this.o.fieldGoal}` });
    const bw = Math.min(52, Math.floor((x1 - x0 - (pages > 1 ? 52 : 0)) / Math.max(1, labels.length)) - 4), total = labels.length * bw + (labels.length - 1) * 4;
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
    const half = Math.floor((w - gap) / 2);
    const team = { x, y: career.y + big + gap, w: half, h: small };
    return { play, career, team, settings: { ...team, x: x + w - half } };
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
    const land = v.landscape, w = Math.min(172, land ? Math.floor(v.w / 2) - 8 : v.w - 12), gap = land ? 31 : Math.min(32, Math.floor((v.h - 98) / SETTING_ROWS.length)), top = land ? 23 : 24;
    const heads: { x: number; y: number; text: string }[] = [], rows: { row: SettingRow; x: number; y: number; left: Rect; right: Rect }[] = [];
    let y = top;
    for (const [i, group] of GROUPS.entries()) {
      const x = land ? Math.round(v.w / 2 + (i ? 4 : -4 - w)) : Math.round((v.w - w) / 2);
      if (land) y = top;
      heads.push({ x, y, text: group }); y += 11;
      for (const row of SETTING_ROWS.filter((r) => r.group === i)) { rows.push({ row, x, y: y + 5, left: { x: x + w - 104, y, w: 22, h: 16 }, right: { x: x + w - 22, y, w: 22, h: 16 } }); y += gap; }
      y += 2;
    }
    const mid = Math.round(v.w / 2), by = v.h - 18;
    return { rows, heads, done: { x: mid + 9, y: by, w: 70, h: 15 }, log: { x: mid - 79, y: by, w: 84, h: 15 }, flag: null };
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
    if (this.o.title && !this.showSettings) { this.renderTitle(ctx, v, dark); return; }
    if (!this.o.settingsOnly) screenBg(ctx, v);
    if (this.showSettings) { this.renderSettings(ctx, v); return; }
    const offense = this.o.kind === 'offense';
    // the corners: what the defense is up to, and the matchup up front (left of the PAUSE button); the title goes between them, on a short screen without the left one
    const intel = v.landscape ? this.o.intel?.() : undefined, wide = (l: { text: string }[]) => Math.max(0, ...l.map((t) => textWidth(t.text)));
    const head = offense ? 'CALL A PLAY' : 'CALL A DEFENSE', need = Math.max(textWidth(head, 2), textWidth(this.o.subtitle ?? ''));
    const x1 = v.w - v.right - 53, b = intel ? x1 - wide(intel.right) - 6 : v.w, a = intel ? v.left + 5 + wide(intel.left) + 6 : 0, tight = b - a < need;
    const mid = Math.min(Math.max(v.w / 2, (tight ? v.left : a) + need / 2), b - need / 2);
    drawText(ctx, head, mid, v.landscape ? 2 : 6, { scale: 2, color: offense ? C.yellow : C.red, shadow: C.navy, align: 'center' });
    if (this.o.subtitle) drawText(ctx, this.o.subtitle, mid, v.landscape ? 13 : 21, { align: 'center', color: C.grey });
    if (!tight) intel?.left.forEach((l, i) => drawText(ctx, l.text, v.left + 5, 4 + i * 8, { color: l.color }));
    intel?.right.forEach((l, i) => drawText(ctx, l.text, x1, 4 + i * 8, { align: 'right', color: l.color }));

    const { tabs, cards, quick, prev, next, page, pages } = this.layout(v);
    for (const t of tabs) tab(ctx, t.r, t.cat.name, t.cat.id === this.tab);

    for (const { it, r } of cards) {
      const picked = it.id === this.o.selectedId;
      box(ctx, r, C.navy, picked ? C.yellow : EDGE);
      if (picked) { // double border so the last call stands out
        ctx.fillStyle = C.yellow;
        ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, 1);
        ctx.fillRect(r.x + 1, r.y + r.h - 2, r.w - 2, 1);
      }
      const artH = r.h - 28;
      if (it.play) {
        drawPlayArt(ctx, it.play, r.x + 3, r.y + 3, r.w - 6, artH, this.o.mirror?.());
        drawText(ctx, it.play.name, r.x + r.w / 2, r.y + artH + 7, { align: 'center' });
        drawText(ctx, it.play.vs, r.x + 4, r.y + artH + 18, { color: C.yellow });
        const set = FORMATIONS[it.play.formation].name;
        drawText(ctx, this.o.mirror?.() ? set.replace(/ RT$/, ' LT') : set, r.x + r.w - 4, r.y + artH + 18, { align: 'right', color: C.grey });
      } else if (it.call) {
        drawCallArt(ctx, it.call, r.x + 3, r.y + 3, r.w - 6, artH);
        drawText(ctx, it.call.name, r.x + r.w / 2, r.y + artH + 7, { align: 'center' });
        drawText(ctx, rushLabel(it.call), r.x + 4, r.y + artH + 18, { color: it.call.rush.length >= 5 ? C.orange : C.yellow });
        drawText(ctx, it.call.family === 'man' ? 'MAN' : 'ZONE', r.x + r.w - 4, r.y + artH + 18, { align: 'right', color: C.grey });
      }
    }

    for (const q of quick) {
      button(ctx, q.r, q.label, q.type === 'punt' || (q.type === 'flip' && !this.o.flipped?.()) ? C.white : q.type === 'subs' || q.type === 'flip' ? C.yellow : C.green);
    }
    if (prev && next) {
      button(ctx, prev, '<', C.yellow);
      button(ctx, next, '>', C.yellow);
      drawText(ctx, `${page + 1}/${pages}`, v.w - v.right - 6, v.landscape ? 20 : 21, { align: 'right', color: C.yellow });
    }
  }

  /** The title screen: the name, the buttons on a slanted plate, and the game going on behind them. dark: how much of that picture is still dark (null = there is none). */
  private renderTitle(ctx: CanvasRenderingContext2D, v: View, dark: number | null): void {
    const L = this.titleLayout(v), mid = L.play.x + L.play.w / 2;
    if (dark === null) screenBg(ctx, v);
    titlePlate(ctx, v, dark ?? 0, v.landscape ? L.play.x + L.play.w + 14 : L.play.y - 30);
    if (v.landscape) drawLogo(ctx, mid, this.pickLevel ? 6 : 10, this.pickLevel ? 2 : 3); else drawLogo(ctx, mid, 2 + Math.round((v.h - 320) * 0.6), 3);
    const btn = (r: Rect, label: string, color: string) => button(ctx, r, label, color, color, 2);
    if (this.pickLevel) {
      const P = this.levelLayout(v), only = this.o.settings.defense === 'sim';
      btn(P.hs, 'HIGH SCHOOL', C.orange);
      btn(P.college, 'COLLEGE', C.yellow);
      btn(P.pro, 'PRO', C.green);
      button(ctx, P.side, only ? 'YOU PLAY: OFFENSE ONLY' : 'YOU PLAY: OFFENSE + DEFENSE', only ? C.blue : C.white);
      button(ctx, P.back, 'BACK', C.grey);
      return;
    }
    btn(L.play, 'PLAY NOW', C.green);
    btn(L.career, 'CAREER', C.yellow);
    button(ctx, L.team, 'TEAM', C.blue);
    button(ctx, L.settings, 'SETTINGS', C.white);
    const st = this.o.settings;
    const name = (list: Option[], id: string) => list.find((x) => x.id === id)?.name ?? '';
    drawText(ctx, `${name(DIFFICULTIES, st.difficulty)} - ${name(QUARTERS, st.quarter)} QUARTERS - ${st.aim.toUpperCase()} TO THROW`, mid, L.team.y + L.team.h + (v.landscape ? 7 : 10), { align: 'center', color: C.grey });
    drawText(ctx, `BUILD ${__BUILD__}`, v.landscape ? mid : v.w / 2, v.landscape ? v.h - 9 : L.team.y + L.team.h + 21, { align: 'center', color: C.darkGrey });
  }

  private renderSettings(ctx: CanvasRenderingContext2D, v: View): void {
    const { rows, heads, done, log, flag } = this.settingsLayout(v), s = this.o.settings as unknown as Record<string, string>, only = !!this.o.settingsOnly;
    if (only) { ctx.fillStyle = 'rgba(17,24,48,0.95)'; ctx.fillRect(0, 0, v.w, 54); ctx.fillStyle = EDGE; ctx.fillRect(0, 54, v.w, 1); } else drawText(ctx, 'SETTINGS', v.w / 2, 7, { scale: 2, color: C.yellow, shadow: C.navy, align: 'center' });
    for (const h of heads) drawText(ctx, h.text, h.x, h.y, { color: C.yellow });
    for (const { row, x, y, left, right } of rows) {
      const i = row.list.findIndex((o) => o.id === s[row.key]), name = row.list[i]?.name ?? '', hint = row.hints[s[row.key]] ?? row.hints.all ?? '';
      if (only) { // one button: the next value; the dots say how many there are and which one it is
        const cx = right.x + right.w / 2, n = row.list.length;
        drawText(ctx, row.label, cx, y, { align: 'center', color: C.grey });
        button(ctx, right, '');
        label(ctx, { ...right, h: right.h - 3 }, name, C.white);
        for (let k = 0; k < n; k++) { ctx.fillStyle = k === i ? C.yellow : 'rgba(255,255,255,0.3)'; ctx.fillRect(Math.round(cx - n * 2.5 + k * 5) + 1, right.y + right.h - 5, 3, 1); }
        if (row.key === this.touched) drawText(ctx, hint, rows[0].x, done.y + 5, { color: C.white });
        continue;
      }
      drawText(ctx, row.label, x, y, { color: C.white });
      stepper(ctx, left, right, name, C.white);
      drawText(ctx, hint, x, y + 14, { color: C.grey });
    }
    if (flag) { const set = this.o.flag?.() === 'set'; button(ctx, flag, set ? 'FLAGGED' : 'FLAG LAST PLAY', set ? C.orange : C.grey); }
    button(ctx, log, this.logNote || 'COPY PLAY LOG', this.logNote ? C.green : C.blue);
    button(ctx, done, 'DONE', C.green);
  }
}
