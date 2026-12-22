// Pure, three.js-free math of the 3D stage's camera: the matrix Ikemen GO draws
// a model stage with, from the stage's own fields. The formulas are Ikemen GO's
// (src/model.go:2350-2404 and src/stage.go:1500-1530 @ 54d4148a), as the game's
// `model3d.StageView.Matrix` writes them; computed in float64 like it and
// rounded once by the renderer. Kept dependency-free so it is unit-testable on
// its own, mirroring background-composition.ts's "pure math in its own
// module" split (.vibe/decisions/003).
import type { BGCamera, StageData } from "../wasm/types.ts";
import { GAME_VIEW } from "./background-camera.ts";

/** The values `stage` gives a model stage when `[Camera]` has no `fov`, `near` or `far` (bgdef.go DefaultFOV, DefaultNear, DefaultFar). */
const DEFAULT_FOV_DEGREES = 40;
const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 10000;

/** What a stage's definition gives the camera of its 3D model. */
export interface StageView {
  readonly localWidth: number;
  readonly localHeight: number;
  /** Vertical field of view, in radians. */
  readonly fov: number;
  readonly near: number;
  readonly far: number;
  readonly yShift: number;
  /** The ground line in localcoord pixels, as the module resolved it. */
  readonly zOffset: number;
  readonly overdrawLow: number;
  readonly cutHigh: number;
  /** `null`: derived from the ground line. */
  readonly cutLow: number | null;
  readonly zoomAnchorBottom: boolean;
  readonly offset: readonly [number, number, number];
  readonly scale: readonly [number, number, number];
}

/** A camera position in the game's 320x240 view pixels, at a zoom, with a vertical shake (always 0 here: the preview never shakes). */
export interface StageCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly shake: number;
}

/** Reads the view of a model stage from its parsed data, with the module's defaults for a degenerate `fov`, `near` or `far`. */
export function stageViewOf(stage: StageData): StageView {
  const { bgDef, model } = stage;
  const fovDegrees = bgDef.fov > 0 ? bgDef.fov : DEFAULT_FOV_DEGREES;
  const near = bgDef.near > 0 ? bgDef.near : DEFAULT_NEAR;
  const far = bgDef.far > near ? bgDef.far : DEFAULT_FAR;
  return {
    localWidth: bgDef.localCoordWidth > 0 ? bgDef.localCoordWidth : 320,
    localHeight: bgDef.localCoordHeight > 0 ? bgDef.localCoordHeight : 240,
    fov: (fovDegrees * Math.PI) / 180,
    near,
    far,
    yShift: bgDef.yShift,
    zOffset: bgDef.resolvedZOffset ?? 0,
    overdrawLow: bgDef.overdrawLow ?? 0,
    cutHigh: bgDef.cutHigh ?? 0,
    cutLow: bgDef.cutLow ?? null,
    zoomAnchorBottom: bgDef.zoomAnchorBottom ?? bgDef.autoZoom ?? false,
    offset: [model.offsetX, model.offsetY, model.offsetZ],
    scale: [model.scaleX, model.scaleY, model.scaleZ],
  };
}

/** The game's camera for a preview camera: the same position, zoom and no shake. */
export function stageCameraOf(camera: BGCamera): StageCamera {
  return { x: camera.x, y: camera.y, zoom: camera.zoom, shake: 0 };
}

/**
 * The vertical correction the camera applies when the stage's localcoord is
 * not 4:3 (stage.go:1500-1530; the same rule as background-camera.ts's
 * `aspectCorrection`, which is written for the module's 2D placement and
 * differs in its sign convention).
 */
function aspectCorrection(view: StageView, scale: number): number {
  const stageHeight = view.localHeight * scale;
  const diff = stageHeight - GAME_VIEW.height;
  const cutLow =
    view.cutLow ??
    Math.trunc(view.localHeight - view.zOffset - view.localHeight * 0.05);
  if (diff < 0) {
    return Math.min(0, diff + Math.min(-diff / 2, view.overdrawLow * scale));
  }
  if (diff === 0) return 0;
  if (view.cutHigh + cutLow <= 0)
    return Math.ceil(stageHeight) - GAME_VIEW.height;
  const gap = Math.ceil(stageHeight) - GAME_VIEW.height;
  const high = Math.ceil(view.cutHigh * scale);
  const part = (high * gap) / (high + Math.ceil(cutLow * scale));
  if (gap - part <= cutLow) return part;
  return gap - Math.ceil(cutLow * scale);
}

/**
 * The column-major matrix that takes a model vertex (in the model's own
 * coordinates, after its node matrices) to clip space of the 320x240 view:
 * pixel x = 160 + 160 * ndc.x, pixel y = 120 - 120 * ndc.y, after the divide by
 * w. It already holds the model's `[Model]` offset and scale.
 */
export function stageCameraMatrix(
  view: StageView,
  camera: StageCamera,
): number[] {
  const width = view.localWidth;
  const height = view.localHeight;
  const local = GAME_VIEW.width / width;
  const zoom = camera.zoom;
  const tan = Math.tan(view.fov / 2);
  const posMul = (tan * -view.offset[2]) / (height / 2);
  const zOffset = view.zOffset;
  const aspect = aspectCorrection(view, local);
  let anchor = 0;
  if (view.zoomAnchorBottom) {
    const ground = zOffset * local;
    anchor =
      ground -
      (GAME_VIEW.height + aspect - (GAME_VIEW.height - ground + aspect) * zoom);
  }
  const sc = (height * local) / GAME_VIEW.height;
  const cx = camera.x / local;
  const cy = camera.y / local;
  const syo = (-(zOffset - height / 2) * (1 - zoom)) / zoom;
  const t =
    ((anchor + camera.shake) / GAME_VIEW.height) * 2 -
    (((zOffset - height / 2) * (1 - sc)) / height) * 2 +
    (zOffset / height - (zOffset * local - aspect) / GAME_VIEW.height) * 2;
  const ox = -cx * posMul + view.offset[0] / zoom;
  const oy = (cy / zoom + syo) * posMul + view.offset[1];
  const oz = view.offset[2] / zoom;
  const { near, far } = view;
  const c = 1 / tan;
  const yshift = view.yShift * zoom;
  // clip = T * S * Shift * Persp * Translate(o) * Scale(s). A model point
  // (x, y, z) becomes (sx*x + ox, sy*y + oy, sz*z + oz) before the projection:
  // px = c*3/4*X, py = c*Y, pz = (n+f)/(n-f)*Z + 2fn/(n-f), pw = -Z.
  // Shift adds yshift*zoom*pw to py, S scales x and y by sc, T adds t*pw to y.
  const out = new Array<number>(16).fill(0);
  const scales = view.scale;
  for (let column = 0; column < 3; column++) {
    const s = scales[column] ?? 1;
    let px = 0;
    let py = 0;
    let pz = 0;
    let pw = 0;
    if (column === 0) px = c * 0.75 * s;
    if (column === 1) py = c * s;
    if (column === 2) {
      pz = ((near + far) / (near - far)) * s;
      pw = -s;
    }
    out[4 * column] = sc * px;
    out[4 * column + 1] = sc * (py + yshift * pw) + t * pw;
    out[4 * column + 2] = pz;
    out[4 * column + 3] = pw;
  }
  const px = c * 0.75 * ox;
  const py = c * oy;
  const pz =
    ((near + far) / (near - far)) * oz + (2 * far * near) / (near - far);
  const pw = -oz;
  out[12] = sc * px;
  out[13] = sc * (py + yshift * pw) + t * pw;
  out[14] = pz;
  out[15] = pw;
  return out;
}
