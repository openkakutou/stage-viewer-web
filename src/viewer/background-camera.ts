// The cameras the preview gives the `stage` module (`placeBGElements`), backlog
// item 024. The module places every layer for a camera, as Ikemen GO does; what
// is decided here is only which camera the preview looks through. Pure: no DOM.
import type { BGCamera, BGView, StageData } from "../wasm/types.ts";

/** Ikemen GO's game view, 320 by 240: the module's units for a 2D stage. */
export const GAME_VIEW: BGView = { width: 320, height: 240 };

/**
 * How many canvas pixels one view pixel is: a stage drawn from art made for a
 * wider localcoord (640x480, 1280x720) gets a canvas that many times as large,
 * so its sprites are not shrunk to 320 pixels across.
 */
export function canvasFactor(localCoordWidth: number): number {
  return Math.max(1, Math.ceil(localCoordWidth / GAME_VIEW.width - 0.01));
}

/**
 * The camera the game starts a round with: Ikemen GO's `Pos` is relative to the
 * stage's `startx`/`starty`, so it is the origin, at the stage's `startzoom`
 * (1 when absent). `panX` is how far the preview has panned, in view pixels.
 */
export function gameWindowCamera(
  bgDef: StageData["bgDef"],
  panX: number,
): BGCamera {
  const zoom = bgDef.startZoom ?? 1;
  return { x: panX, y: 0, zoom: zoom > 0 ? zoom : 1 };
}

/** Ikemen GO's `LegacyZoomMin`, the zoom out an `autozoom` stage gets when it writes none (stage's `ResolveCameraZoom`). */
const AUTO_ZOOM_OUT = 5 / 8;

/**
 * How far Ikemen GO moves the stage on the view when its localcoord height is
 * not the view's (camera.go:149-160; the same rule as the module's
 * `aspectCorrection`, which placement applies and this needs to know where the
 * ground is): a shorter stage is bottom-aligned, less its `overdrawlow`, up to
 * half the gap; a taller one is cropped by its `cuthigh` and `cutlow`.
 */
function aspectCorrection(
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

  const gameZoom = gameWindowCamera(bgDef, 0).zoom;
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
