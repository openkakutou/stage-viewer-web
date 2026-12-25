// How far to each side the camera of a match ever shows, in view pixels from the
// stage's origin. Pure.
import type { StageData } from "../wasm/types.ts";
import { cameraRange } from "./camera-state.ts";
import { GAME_VIEW } from "./game-view.ts";
import {
  maxFightersDistance,
  roundStartZoom,
  tensionOf,
  zoomAtDistance,
} from "./match-zoom.ts";
import { roundStartPosition } from "./round-start.ts";

export interface Across {
  left: number;
  right: number;
}

/**
 * The camera's bounds and what it shows past them, but no further than the
 * fighters take it: their own bounds and the tension. (Otherworldly Forest in
 * the running game: its camera could go to 262, the fighters stop it at 20.)
 * What a round opens on is seen in any case.
 */
export function sightAcross(stage: StageData): Across {
  const localWidth =
    stage.bgDef.localCoordWidth > 0
      ? stage.bgDef.localCoordWidth
      : GAME_VIEW.width;
  const localScale = GAME_VIEW.width / localWidth;
  const zoom = zoomAtDistance(stage, maxFightersDistance(stage));
  const range = cameraRange(stage, zoom);
  const half = GAME_VIEW.width / 2 / zoom;
  const tension = tensionOf(stage);
  const { left, right } = stage.stageBoundaries;
  const wallLeft = Math.min(left, right) * localScale;
  const wallRight = Math.max(left, right) * localScale;
  const start = roundStartPosition(stage).x * localScale;
  const halfStart = GAME_VIEW.width / 2 / roundStartZoom(stage);
  return {
    left: Math.min(
      start - halfStart,
      Math.max(range.left * localScale - half, wallLeft - tension),
    ),
    right: Math.max(
      start + halfStart,
      Math.min(range.right * localScale + half, wallRight + tension),
    ),
  };
}
