// Where a match stands on the stage, in pixels of the game's 320 by 240 view:
// the ground line, the two fighters and the bounds, worked out as Ikemen GO
// places a fighter (char.go:185-186, @54d4148a) for the camera the layers are
// placed for. Pure: no DOM.
import type { BGCamera, StageData } from "../wasm/types.ts";
import { GAME_VIEW, groundLevel, overviewCamera } from "./background-camera.ts";
import { cameraRange } from "./camera-state.ts";
import { roundStartZoom } from "./match-zoom.ts";

export interface MatchMarks {
  /** The y the fighters' feet stand at. */
  ground: number;
  /** The x of each fighter. */
  fighters: [number, number];
  /** The x no fighter goes past: `leftbound` and `rightbound`. */
  wallLeft: number;
  wallRight: number;
  /** All the camera can show, at the ground's depth, from one end of its bounds to the other. */
  sight: { left: number; top: number; right: number; bottom: number };
  zoom: number;
  /** The ground and the walls as the .def writes them, in stage units. */
  written: { ground: number; wallLeft: number; wallRight: number };
}

/** The places Ikemen GO gives the fighters when the stage writes none (stage.go:1173-1174). */
const DEFAULT_START_X = [-70, 70] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * The marks as `camera` sees them. `distance` is the fighters', in view pixels
 * at zoom 1, `null` for the places the stage starts them at; `matchZoom` is the
 * zoom the game's camera has with them there, which is not `camera`'s in the
 * overview.
 */
export function matchMarks(
  stage: StageData,
  camera: BGCamera,
  distance: number | null,
  matchZoom: number,
): MatchMarks {
  const localWidth =
    stage.bgDef.localCoordWidth > 0
      ? stage.bgDef.localCoordWidth
      : GAME_VIEW.width;
  const localScale = GAME_VIEW.width / localWidth;
  const ground = groundLevel(stage, camera.zoom) - camera.y;
  const viewX = (x: number): number =>
    (x - camera.x) * camera.zoom + GAME_VIEW.width / 2;
  const viewY = (heightFromGround: number): number =>
    heightFromGround * camera.zoom + ground;

  const { left, right } = stage.stageBoundaries;
  const wallLeft = Math.min(left, right) * localScale;
  const wallRight = Math.max(left, right) * localScale;
  const starts = stage.playerStarts?.players;
  let first = (starts?.[0]?.x ?? DEFAULT_START_X[0] / localScale) * localScale;
  let second = (starts?.[1]?.x ?? DEFAULT_START_X[1] / localScale) * localScale;
  if (distance !== null) {
    const middle = (first + second) / 2;
    first = middle - distance / 2;
    second = middle + distance / 2;
  }

  const range = cameraRange(stage, matchZoom);
  const halfView = GAME_VIEW.width / 2 / matchZoom;
  const above = groundLevel(stage, matchZoom);
  return {
    ground,
    fighters: [
      viewX(clamp(first, wallLeft, wallRight)),
      viewX(clamp(second, wallLeft, wallRight)),
    ],
    wallLeft: viewX(wallLeft),
    wallRight: viewX(wallRight),
    sight: {
      left: viewX(range.left * localScale - halfView),
      right: viewX(range.right * localScale + halfView),
      top: viewY(range.high * localScale - above / matchZoom),
      bottom: viewY(
        range.low * localScale + (GAME_VIEW.height - above) / matchZoom,
      ),
    },
    zoom: camera.zoom,
    written: {
      ground: stage.bgDef.resolvedZOffset ?? stage.bgDef.zOffset,
      wallLeft: Math.min(left, right),
      wallRight: Math.max(left, right),
    },
  };
}

/**
 * The camera the marks are placed for in the overview: the overview's, at the
 * height that puts the bottom of all the camera can show at the bottom of the
 * picture, as the overview is framed. It is the same height but for a `hires`
 * stage, whose layers follow the camera by half and the fighters do not.
 */
export function overviewFightersCamera(stage: StageData): BGCamera {
  const camera = overviewCamera(stage, 0);
  const { sight } = matchMarks(stage, camera, null, roundStartZoom(stage));
  return { ...camera, y: camera.y + sight.bottom - GAME_VIEW.height };
}
