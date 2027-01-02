// The TEAM screen of PLAY NOW games: your roster, scrolled under the finger. NEW TEAM rolls a fresh one (touch twice).
import { type Roster, teamOvr } from './ratings';
import { Book, rosterBlocks } from './ui/book';
import { C } from './config';
import { bottomButton } from './ui/pages';
import { rect, screenBg, theme } from './ui/kit';
import type { View } from './view';

export class RosterView extends Book {
  confirmNew = false;
  /** What the last touch asked for: 'back' when you leave, 'new' when you roll a new team. */
  asked: 'back' | 'new' | null = null;
  constructor(public team: Roster, private opponent: Roster | null, private canReroll = true) { super(); }
  protected where(): string { return 'team'; }
  protected page(ctx: CanvasRenderingContext2D, v: View): void {
    theme();
    screenBg(ctx, v);
    this.back(ctx, v, 'YOUR TEAM', () => { this.asked = 'back'; }, `${teamOvr(this.team)} overall${this.opponent ? `, they're ${teamOvr(this.opponent)}` : ''}`);
    const top = v.landscape ? 24 : 32, B = bottomButton(v);
    this.flow(ctx, v, rect(0, top, v.w, (this.canReroll ? B.y - 5 : v.h) - top), rosterBlocks(ctx, v, this.team));
    if (this.canReroll) this.button(ctx, 'new', B, this.confirmNew ? 'Sure? This team is gone' : 'Roll a new team', () => { if (this.confirmNew) { this.confirmNew = false; this.asked = 'new'; } else this.confirmNew = true; }, this.confirmNew ? C.orange : C.white);
  }
}
