// The colour the game fills the view with before it draws the layers
// (`bgclearcolor`, black when absent), or magenta whatever it says when the
// stage writes `debugbg = 1` (Ikemen GO src/system.go:3713-3716). The stage
// library gives both keys; this only chooses between them. Pure: no DOM.
import type { BGdef } from "../wasm/types.ts";

export interface ClearColor {
  r: number;
  g: number;
  b: number;
}

const BLACK: ClearColor = { r: 0, g: 0, b: 0 };
const MAGENTA: ClearColor = { r: 255, g: 0, b: 255 };

export function clearColorOf(bgDef: BGdef): ClearColor {
  if (bgDef.debugBG === true) return MAGENTA;
  return bgDef.clearColor ?? BLACK;
}

/** The colour as a CSS value for a canvas fill. */
export function clearColorText({ r, g, b }: ClearColor): string {
  return `rgb(${r}, ${g}, ${b})`;
}
