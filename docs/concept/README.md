# Art concept

The mock-up the game's new look came from, on a loop: open `index.html` in a browser. The play view is now in the game, rewritten in `src/stage.ts`, `body.ts`, `arena.ts` and `px.ts`; nothing in this folder is used by it.

The players are drawn like those in the volleyball game (`beachvball`): small, a dark outline, three tones a colour, plain faces.

| File | What |
|---|---|
| `art.js` | Pixel buffer, pixel letters, the players from the side |
| `scene.js` | Sideline view: stadium, field, one scripted play |
| `madden.js` | Play view: low behind the quarterback. The sideline players with a 3D skeleton (`turned()`), so they can face any way |
| `now-sideways.png` | The game as it looked when this was made, to compare |

The picture is always sideways. On a phone held upright the page turns it a quarter, so turning the phone fills the screen even with the phone's rotation locked.

## What the owner said
- Large cartoon characters with angry faces: "they look demonic". Turned down.
- Sideline view: "looks awesome", and the nicest art, but hard to play from.
- View from above with its own, chunkier players: "a little rushed and just fatter". Turned down and removed (it's in this branch's history).
- "The Madden angle is what we need for a real football game."
- Players could be made to hold the phone sideways.
- Keep the sideline view for the flavor part, such as halftime shows.

## So
- **Playing**: the Madden angle with the sideline players, phone sideways (`madden.js`). The owner: "needs more quality to the animations and the players. It's not there but close. We can ship it", so it's in the game, with an art and animation pass to follow.
- **Halftime shows and other flavor**: the sideline view (`scene.js`).
