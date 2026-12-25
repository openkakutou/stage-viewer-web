// Whether a wide layer (a floor, a sky) still covers the screen where the
// camera sees the farthest: at each end of its bounds, at the widest zoom out.
// Pure: the module places the layer for the two cameras given here.
import type { BGCamera, BGPlacement, StageData } from "../wasm/types.ts";
import { sightAcross } from "./camera-sight.ts";
import { moduleCamera } from "./camera-state.ts";
import { GAME_VIEW } from "./game-view.ts";
import { maxFightersDistance, zoomAtDistance } from "./match-zoom.ts";
import { roundStartPosition } from "./round-start.ts";

/** What a layer lacks before each edge of the screen, in pixels of its own picture. */
export interface LayerReach {
  left: number;
  right: number;
}

/** A layer narrower than this part of the screen is a thing in the picture, not what fills it. */
const WIDE = 0.5;

/** The cameras that see the farthest to the left and to the right. */
export function farthestCameras(stage: StageData): {
  left: BGCamera;
  right: BGCamera;
} {
  const { left, right } = sightAcross(stage);
  const widest = zoomAtDistance(stage, maxFightersDistance(stage));
  const zoom = Math.max(widest, GAME_VIEW.width / (right - left));
  const half = GAME_VIEW.width / 2 / zoom;
  const { y } = moduleCamera(stage, roundStartPosition(stage), zoom);
  return {
    left: { x: left + half, y, zoom },
    right: { x: right - half, y, zoom },
  };
}

/** Where the copies of a layer begin and end across the screen, the shorter of their top and bottom edges. */
function extent(placement: BGPlacement): { from: number; to: number } {
  const { firstX, countX } = placement;
  const last = firstX + countX - 1;
  const edges = [
    [placement.x, placement.width, placement.stepX],
    [placement.bottomX, placement.bottomWidth, placement.bottomStepX],
  ].map(([x = 0, width = 0, step = 0]) => {
    const ends = [
      x + firstX * step,
      x + firstX * step + width,
      x + last * step,
      x + last * step + width,
    ];
    return { from: Math.min(...ends), to: Math.max(...ends) };
  });
  return {
    from: Math.max(...edges.map(({ from }) => from)),
    to: Math.min(...edges.map(({ to }) => to)),
  };
}

/**
 * What a layer lacks, from its places for `farthestCameras`; `null` when it is
 * not drawn at both or is not wide. `pictureWidth` is its sprite's.
 */
export function reachOf(
  atLeft: BGPlacement | undefined,
  atRight: BGPlacement | undefined,
  pictureWidth: number,
): LayerReach | null {
  if (atLeft === undefined || atRight === undefined) return null;
  const left = extent(atLeft);
  const right = extent(atRight);
  if (left.to - left.from < GAME_VIEW.width * WIDE) return null;
  const drawnWidth = Math.abs(atLeft.width);
  if (drawnWidth === 0) return null;
  const ownPixels = pictureWidth / drawnWidth;
  return {
    left: Math.max(0, Math.round(left.from * ownPixels)),
    right: Math.max(0, Math.round((GAME_VIEW.width - right.to) * ownPixels)),
  };
}
