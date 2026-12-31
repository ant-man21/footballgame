// How the game sits on the screen. Menus and the career follow the phone: a portrait page (180 x 320, with the
// background going on above and below it) or a landscape one. The field is always played sideways: main.ts turns
// the picture when the phone is upright. The camera of the play itself is in stage.ts.

export interface View {
  landscape: boolean;
  w: number; // canvas size (logical pixels)
  h: number;
  // the parts of the screen a notch or the home bar takes (logical pixels)
  left: number;
  right: number;
  bottom: number;
  // an upright phone is taller than the page: how much more there is above it and below it (only pictures and colours go there)
  top: number;
  below: number;
}

export const PORTRAIT: View = { landscape: false, w: 180, h: 320, left: 0, right: 0, bottom: 0, top: 0, below: 0 };

/** The upright page on a phone of the given aspect ratio: 180 x 320 in the middle, and the rest of the screen around it. */
export function portraitView(aspect: number): View {
  const more = Math.max(0, Math.round(180 / aspect) - 320), top = Math.round(more / 2);
  return { ...PORTRAIT, top, below: more - top };
}

/** Landscape for a screen of the given aspect ratio (width / height), with its insets as a share of the width / height. */
export function landscapeView(aspect: number, inset = { left: 0, right: 0, bottom: 0 }): View {
  const h = 180;
  const w = Math.round(Math.min(Math.max(h * aspect, 320), 440));
  return {
    landscape: true, w, h,
    left: Math.round(inset.left * w), right: Math.round(inset.right * w), bottom: Math.round(inset.bottom * h), top: 0, below: 0,
  };
}
