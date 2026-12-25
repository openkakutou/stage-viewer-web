// Where the game's camera stands when a round starts: what it settles at with
// the two fighters standing at their places (Ikemen GO's camera.go `action`
// @54d4148a, line numbers below; the first update of a round has no smoothing).
// Compared with the running game on eight stages (docs/testing.md). Pure.
import type { StageData } from "../wasm/types.ts";
import { groundLevel } from "./background-camera.ts";
import {
  type CameraPosition,
  cameraRange,
  clampCamera,
} from "./camera-state.ts";
import { GAME_VIEW } from "./game-view.ts";
import {
  followsByTension,
  roundStartZoom,
  startPlaces,
  tensionHighOf,
  tensionOf,
} from "./match-zoom.ts";

/** Ikemen GO's `DefaultVerticalFollow` (camera.go:81). */
const DEFAULT_VERTICAL_FOLLOW = 0.2;

/** The camera's x, in view pixels: `from`, moved as far as holds the fighters and their tension in the view (:363-377, :421-447). */
function followedX(stage: StageData, zoom: number, from: number): number {
  const [first, second] = startPlaces(stage);
  const tension = tensionOf(stage);
  const leftmost = Math.min(first, second) - tension;
  const rightmost = Math.max(first, second) + tension;
  const half = GAME_VIEW.width / 2 / zoom;
  if (rightmost - leftmost >= 2 * half) return (leftmost + rightmost) / 2;
  return Math.min(Math.max(from, rightmost - half), leftmost + half);
}

/** The camera's y before its bounds, in view pixels (:477-483, or with `tensionlow` :515-520). */
function followedY(stage: StageData, zoom: number, localScale: number): number {
  const { bgDef } = stage;
  const players = stage.playerStarts?.players ?? [];
  const highest = Math.min(players[0]?.y ?? 0, players[1]?.y ?? 0);
  if (followsByTension(bgDef)) {
    const above = (highest - tensionHighOf(bgDef)) * localScale;
    return groundLevel(stage, zoom) / zoom + above;
  }
  const follow =
    (bgDef.verticalFollow ?? DEFAULT_VERTICAL_FOLLOW) +
    (zoom - bgDef.zoomOut) * Math.max(0, bgDef.verticalFollowZoomDelta ?? 0);
  return (highest + (bgDef.floorTension ?? 0)) * localScale * follow;
}

export function roundStartPosition(stage: StageData): CameraPosition {
  const { bgDef } = stage;
  const localWidth =
    bgDef.localCoordWidth > 0 ? bgDef.localCoordWidth : GAME_VIEW.width;
  const localScale = GAME_VIEW.width / localWidth;
  const zoom = roundStartZoom(stage);
  // The camera follows at `startzoom` first, then goes to its zoom from there.
  const opened = followedX(
    stage,
    bgDef.startZoom ?? 1,
    (bgDef.cameraStartX ?? 0) * localScale,
  );
  return clampCamera(
    {
      x: followedX(stage, zoom, opened) / localScale,
      y: followedY(stage, zoom, localScale) / localScale,
    },
    cameraRange(stage, zoom),
  );
}
