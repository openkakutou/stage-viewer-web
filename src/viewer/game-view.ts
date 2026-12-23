// What the game's camera and the module's placement share: the 320 by 240 view
// and the vertical correction of a stage whose localcoord is not 4:3.
import type { BGView, StageData } from "../wasm/types.ts";

/** Ikemen GO's game view, 320 by 240: the module's units for a 2D stage. */
export const GAME_VIEW: BGView = { width: 320, height: 240 };

/**
 * How far Ikemen GO moves the stage on the view when its localcoord height is
 * not the view's (camera.go:149-160; the same rule as the module's
 * `aspectCorrection`, which placement applies and this needs to know where the
 * ground is): a shorter stage is bottom-aligned, less its `overdrawlow`, up to
 * half the gap; a taller one is cropped by its `cuthigh` and `cutlow`.
 */
export function aspectCorrection(
  bgDef: StageData["bgDef"],
  localScale: number,
): number {
  const localHeight =
    bgDef.localCoordHeight > 0 ? bgDef.localCoordHeight : GAME_VIEW.height;
  const stageHeight = localHeight * localScale;
  const view = GAME_VIEW.height;
  if (stageHeight === view) return 0;
  if (stageHeight < view) {
    const gap = view - stageHeight;
    return Math.min(
      0,
      -gap + Math.min(gap / 2, (bgDef.overdrawLow ?? 0) * localScale),
    );
  }
  const cutHigh = bgDef.cutHigh ?? 0;
  const groundHeight = bgDef.resolvedZOffset ?? 0;
  const cutLow =
    bgDef.cutLow ?? Math.trunc(localHeight - groundHeight - localHeight * 0.05);
  const excess = Math.ceil(stageHeight) - view;
  if (cutHigh + cutLow <= 0) return excess;
  const high = Math.ceil(cutHigh * localScale);
  const low = Math.ceil(cutLow * localScale);
  const share = (high * excess) / (high + low);
  if (excess - share <= cutLow) return share;
  return excess - low;
}
