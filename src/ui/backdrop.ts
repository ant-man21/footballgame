// The picture behind the home screen: the school's own field on game night, the team warming up on it. It's the sideline
// camera's picture (sideline.ts), on the field's canvas under the page; your quarterback stands in front, on the page.
import type { Light, Theme } from '../arena';
import { type Look, lookOf } from '../body';
import { type Game, makeTheme, zoneColor } from '../game';
import type { Extra } from '../sideline';
import type { Kit } from '../sprites';
import type { View } from '../view';

export interface Ground {
  name: string; mascot: string; colors: [string, string]; kit: Kit;
  big: boolean; // a college stadium
  light: Light; snow: boolean;
}
const MID = 50, KINDS = ['wr', 'ol', 'lb', 'rb', 'te', 'db', 'dl', 'wr'];

export class Backdrop {
  private key = '';
  private theme: Theme | null = null;
  private team: Look[] = [];
  constructor(private game: Game) {}

  draw(v: View, g: Ground): void {
    const key = `${g.name}${g.colors.join()}${g.light}${g.snow}`, t = performance.now() / 1000;
    if (key !== this.key || !this.theme) {
      this.key = key;
      this.theme = makeTheme({ home: g.colors, away: g.colors, homeName: g.mascot, big: g.big }, g.light, g.snow);
      this.team = KINDS.map((k, i) => lookOf(`${g.name}W${i}`, k, g.kit));
    }
    const land = v.landscape, zone = { name: g.mascot, color: zoneColor(g.kit) };
    const people: Extra[] = [];
    this.team.forEach((look, i) => { // two of them jog across, the others stand about
      const jog = i % 4 === 1, dir = i & 2 ? 1 : -1, span = 46, x = jog ? MID + dir * (((t * 3.2 + i * 9) % span) - span / 2) : MID + [-9, 0, 6.5, 0, -3.4, 0, 12, -15][i], f = [5, 15, 8, 2.5, 12, 0, 13, 9][i];
      people.push({ look, x, f, speed: 3.2, yaw: jog ? (dir * Math.PI) / 2 : Math.PI + ((i % 3) - 1) * 0.8, pose: jog ? 'run' : (['ready', 'idle', 'hips', 'idle'] as const)[i % 4] });
    });
    this.game.film((side, field) => side.scene(field, { clock: t, theme: this.theme!, left: zone, right: zone, hype: 0.14, shot: 40, people, cam: land ? { x: MID, f: 5, zoom: 1.2 } : { x: MID, f: -1, zoom: 0.95 } }));
  }
}
