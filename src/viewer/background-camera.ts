// The cameras the preview gives the `stage` module (`placeBGElements`), backlog
// item 024. The module places every layer for a camera, as Ikemen GO does; what
// is decided here is only which camera the preview looks through. Pure: no DOM.
import type { BGCamera, StageData } from "../wasm/types.ts";
import { GAME_VIEW, aspectCorrection } from "./game-view.ts";
import { AUTO_ZOOM_OUT, roundStartZoom } from "./match-zoom.ts";

export { GAME_VIEW };

/**
 * How many canvas pixels one view pixel is: a stage drawn from art made for a
 * wider localcoord (640x480, 1280x720) gets a canvas that many times as large,
 * so its sprites are not shrunk to 320 pixels across.
 */
export function canvasFactor(localCoordWidth: number): number {
  return Math.max(1, Math.ceil(localCoordWidth / GAME_VIEW.width - 0.01));
}

/**
 * The camera the game window looks through: Ikemen GO's `Pos` is relative to
 * the stage's `startx`/`starty`, so it is the origin, at the zoom a match
 * opens at (`roundStartZoom`), or at `zoom` when the fighters' distance sets
 * one. `panX` is how far the camera has moved, in view pixels.
 */
export function gameWindowCamera(
  stage: StageData,
  panX: number,
  zoom: number = roundStartZoom(stage),
): BGCamera {
  return { x: panX, y: 0, zoom };
}

/**
 * Where the module puts the screen's y of a layer's stage y at zoom `zoom`,
 * apart from the layer's own position and the camera: the ground stays where it
 * is when the zoom changes, or with `zoomanchorbottom` the bottom of the
 * screen does (stage.go:675-686; the module's `newBGFrame`).
 */
function zoomOffset(
  zoom: number,
  ground: number,
  correction: number,
  anchorBottom: boolean,
): number {
  if (anchorBottom) {
    return GAME_VIEW.height - zoom * (GAME_VIEW.height + correction);
  }
  return ground * (1 - zoom) - correction;
}

/**
 * Where the fighters' ground is on the view, before the camera's height is
 * taken off (Ikemen GO's `GroundLevel`, camera.go:336).
 */
export function groundLevel(stage: StageData, zoom: number): number {
  const { bgDef } = stage;
  const localWidth = bgDef.localCoordWidth > 0 ? bgDef.localCoordWidth : 320;
  const localScale = GAME_VIEW.width / localWidth;
  const ground = (bgDef.resolvedZOffset ?? bgDef.zOffset) * localScale;
  const correction = aspectCorrection(bgDef, localScale);
  const anchorBottom = bgDef.zoomAnchorBottom ?? bgDef.autoZoom ?? false;
  return zoom * ground + zoomOffset(zoom, ground, correction, anchorBottom);
}

/**
 * The overview's camera: one that shows everything the game's camera can
 * reach, from its ground up. Horizontally it is centred on the middle of the
 * bounds (`boundleft`/`boundright`, relative to `startx`) and zoomed out until
 * the bounds plus one view at the widest zoom out (`zoomout`) fit the canvas;
 * the height of the bounds does not drive the zoom, so a tall stage loses what
 * is above the top of the canvas, never its ground. Vertically its bottom edge
 * is the bottom edge of the game window at the camera's lowest position
 * (`boundlow`): a layer with delta 1 that touches the bottom of the game
 * window there touches the bottom of the overview. That gives `y`, worked from
 * the module's placement: the screen y of a delta-1 layer at stage y `s` is
 * `zoom * k * s - a * camY + offset(zoom)` with `k` the scale to view pixels
 * and `a` 0.5 for a `hires` stage, so the same `s` at the bottom of both views
 * leaves `camY` independent of `k`.
 */
export function overviewCamera(stage: StageData, panX: number): BGCamera {
  const { bgDef, cameraBounds } = stage;
  const localWidth = bgDef.localCoordWidth > 0 ? bgDef.localCoordWidth : 320;
  const localScale = GAME_VIEW.width / localWidth;
  let zoomOut = bgDef.zoomOut > 0 ? Math.min(bgDef.zoomOut, 1) : 1;
  if (bgDef.autoZoom && bgDef.zoomOut === 1) zoomOut = AUTO_ZOOM_OUT;
  const reachWidth =
    (cameraBounds.right - cameraBounds.left) * localScale +
    GAME_VIEW.width / zoomOut;
  const zoom = GAME_VIEW.width / reachWidth;

  const startX = bgDef.cameraStartX ?? 0;
  const startY = bgDef.cameraStartY ?? 0;
  const middleX = (cameraBounds.left + cameraBounds.right) / 2 - startX;

  const gameZoom = gameWindowCamera(stage, 0).zoom;
  const artScale = bgDef.hires ? 0.5 : 1;
  const ground = (bgDef.resolvedZOffset ?? 0) * localScale;
  const correction = aspectCorrection(bgDef, localScale);
  const anchorBottom = bgDef.zoomAnchorBottom ?? bgDef.autoZoom ?? false;
  const lowestGameY = (cameraBounds.low - startY) * localScale * gameZoom;
  // The stage y at the bottom of the game window at its lowest camera, times
  // the game zoom and `k`.
  const bottom =
    GAME_VIEW.height +
    artScale * lowestGameY -
    zoomOffset(gameZoom, ground, correction, anchorBottom);
  const y =
    ((zoom / gameZoom) * bottom +
      zoomOffset(zoom, ground, correction, anchorBottom) -
      GAME_VIEW.height) /
    artScale;
  return { x: middleX * localScale + panX, y, zoom };
}
