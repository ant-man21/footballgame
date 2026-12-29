// How the game sits on the screen. Menus and the career follow the phone: a portrait page (180 x 320)
// or a landscape one. The field is always played sideways: main.ts turns the picture when the phone is
// upright. The camera of the play itself is in stage.ts; s/ox/oy map the flat field that the title
// screen and the pregame show still draw from straight above.
import { LOS_Y, QB_DEPTH, W, YD } from './config';

export interface View {
  landscape: boolean;
  w: number; // canvas size (logical pixels)
  h: number;
  s: number; // world -> screen scale (the flat field)
  ox: number; // screen x of world x = 0
  oy: number; // screen y of world y = 0 (before the camera scrolls)
  // the parts of the screen a notch or the home bar takes (logical pixels)
  left: number;
  right: number;
  bottom: number;
}

export const PORTRAIT: View = { landscape: false, w: 180, h: 320, s: 1, ox: 0, oy: 0, left: 0, right: 0, bottom: 0 };

const LS = (320 - 42 * 2) / W; // flat field scale in landscape, ~1.31
const QB_SCREEN_Y = 166; // where the QB sits on a flat landscape field

/** Landscape for a screen of the given aspect ratio (width / height), with its insets as a share of the width / height. */
export function landscapeView(aspect: number, inset = { left: 0, right: 0, bottom: 0 }): View {
  const h = 180;
  const w = Math.round(Math.min(Math.max(h * aspect, 320), 440));
  return {
    landscape: true, w, h, s: LS, ox: Math.floor((w - W * LS) / 2), oy: QB_SCREEN_Y - (LOS_Y + QB_DEPTH * YD) * LS,
    left: Math.round(inset.left * w), right: Math.round(inset.right * w), bottom: Math.round(inset.bottom * h),
  };
}
