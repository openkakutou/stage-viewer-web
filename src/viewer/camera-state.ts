// The camera of the preview, as a position the user moves inside the bounds
// the stage declares (`boundleft`/`boundright`/`boundhigh`/`boundlow`), the
// way the game's own camera is held to them. Pure: no DOM. Positions are in
// stage units (the stage's localcoord), relative to where the camera starts
// (`startx`/`starty`), as Ikemen GO's camera `Pos` is.
import type { BGCamera, StageData } from "../wasm/types.ts";
import { gameWindowCamera } from "./background-camera.ts";
import { GAME_VIEW } from "./game-view.ts";
import { boundsAtZoom } from "./match-zoom.ts";

export interface CameraPosition {
  x: number;
  y: number;
}

export interface CameraRange {
  left: number;
  right: number;
  high: number;
  low: number;
}

/** How far one arrow key press moves the camera, in stage units. */
export const KEY_STEP = 8;

/**
 * The camera bounds relative to the camera's start, each pair ordered (a file
 * may write them the wrong way round). With `zoom`, the range the game's camera
 * has at that zoom (`boundsAtZoom`); without it, the bounds as written.
 */
export function cameraRange(stage: StageData, zoom?: number): CameraRange {
  const { cameraBounds, bgDef } = stage;
  const startX = bgDef.cameraStartX ?? 0;
  const startY = bgDef.cameraStartY ?? 0;
  const low = Math.max(cameraBounds.high, cameraBounds.low) - startY;
  if (zoom === undefined) {
    return {
      left: Math.min(cameraBounds.left, cameraBounds.right) - startX,
      right: Math.max(cameraBounds.left, cameraBounds.right) - startX,
      high: Math.min(cameraBounds.high, cameraBounds.low) - startY,
      low,
    };
  }
  const bounds = boundsAtZoom(stage, zoom);
  return {
    left: bounds.left - startX,
    right: bounds.right - startX,
    high: bounds.high - startY,
    low,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function clampCamera(
  position: CameraPosition,
  range: CameraRange,
): CameraPosition {
  return {
    x: clamp(position.x, range.left, range.right),
    y: clamp(position.y, range.high, range.low),
  };
}

/**
 * The camera after dragging the picture by `delta` screen pixels, at `scale`
 * screen pixels to a stage unit on each axis. The camera goes against the
 * drag: dragging the picture right shows what lies to the left.
 */
export function dragCamera(
  from: CameraPosition,
  delta: { dx: number; dy: number },
  scale: { x: number; y: number },
  range: CameraRange,
): CameraPosition {
  return clampCamera(
    {
      x: from.x - delta.dx / scale.x,
      y: from.y - delta.dy / scale.y,
    },
    range,
  );
}

/** What an arrow key moves the camera by, or `null` for any other key. */
export function arrowKeyStep(key: string): CameraPosition | null {
  switch (key) {
    case "ArrowLeft":
      return { x: -KEY_STEP, y: 0 };
    case "ArrowRight":
      return { x: KEY_STEP, y: 0 };
    case "ArrowUp":
      return { x: 0, y: -KEY_STEP };
    case "ArrowDown":
      return { x: 0, y: KEY_STEP };
    default:
      return null;
  }
}

/**
 * The camera the `stage` module places the layers for: the game window at the
 * stage's start zoom, moved to `position`. x is in view pixels; y is too, scaled
 * by the zoom as `overviewCamera` scales the lowest camera position.
 */
export function moduleCamera(
  stage: StageData,
  position: CameraPosition,
  zoom?: number,
): BGCamera {
  const localWidth =
    stage.bgDef.localCoordWidth > 0 ? stage.bgDef.localCoordWidth : 320;
  const localScale = GAME_VIEW.width / localWidth;
  const camera = gameWindowCamera(stage, position.x * localScale, zoom);
  return { ...camera, y: position.y * localScale * camera.zoom };
}
