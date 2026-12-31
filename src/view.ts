// How the game sits on the screen. Menus and the career follow the phone: an upright page (180 wide, at least 320
// high, as high as the phone allows) or a landscape one, both clear of the notch and the home bar, with the background
// going on around them. The field is always played sideways, over the whole screen: main.ts turns the picture when the
// phone is upright. The camera of the play itself is in stage.ts.

export interface View {
  landscape: boolean;
  w: number; // canvas size (logical pixels)
  h: number;
  // the parts of the screen a notch or the home bar takes (logical pixels)
  left: number;
  right: number;
  bottom: number;
  // the screen around a menu's page: how much there is above, below, left and right of it (only pictures and colours go there)
  top: number;
  below: number;
  before: number;
  after: number;
}

export const PORTRAIT: View = { landscape: false, w: 180, h: 320, left: 0, right: 0, bottom: 0, top: 0, below: 0, before: 0, after: 0 };

/**
 * The upright page on a phone of the given aspect ratio, between the notch and the home bar (insets as a share of the
 * height). An iPhone's own status bar isn't part of the screen we get: the page starts right under it.
 */
export function portraitView(aspect: number, inset = { top: 0, bottom: 0 }): View {
  const all = Math.max(320, Math.round(180 / aspect)), more = all - 320;
  const top = Math.min(more, Math.max(3, Math.round(inset.top * all))), below = Math.min(more - top, Math.max(3, Math.round(inset.bottom * all * 0.7)));
  return { ...PORTRAIT, h: all - top - below, top, below };
}

/** Landscape for a screen of the given aspect ratio (width / height), with its insets as a share of the width / height. below: room under it. */
export function landscapeView(aspect: number, inset = { left: 0, right: 0, bottom: 0 }, below = 0): View {
  const h = 180;
  const w = Math.round(Math.min(Math.max((h + below) * aspect, 320), 440));
  return {
    landscape: true, w, h,
    left: Math.round(inset.left * w), right: Math.round(inset.right * w), bottom: below ? 0 : Math.round(inset.bottom * h), top: 0, below, before: 0, after: 0,
  };
}

/** A menu's page on a landscape screen: what's left between the notch and the other side, above the home bar's line. */
export function landscapePage(aspect: number, inset: { left: number; right: number; bottom: number }): View {
  return pageView(landscapeView(aspect, inset, Math.round(inset.bottom * 90)));
}

/** The part of a landscape screen that's clear of the notch, as a page of its own. */
export function pageView(v: View): View { return { ...v, w: v.w - v.left - v.right, left: 0, right: 0, before: v.before + v.left, after: v.after + v.right }; }
