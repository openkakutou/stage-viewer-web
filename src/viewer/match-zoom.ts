// The zoom of a match for the game window: Ikemen GO's camera zooms out as the
// two fighters go apart, between the stage's `zoomin` and `zoomout`
// (src/camera.go @ the reference checkout under ~/.cache/ikemen-go-ref; line
// numbers below are that file's). Pure: no DOM. Distances are in view pixels
// (the game's 320 wide view at scale 1), the stage's own units times localscl.
// shortcut: the steady state only (the fighters stay where they are): the
// zoom speeds (zoominspeed, zoomoutspeed), zoomindelay, and the follow of a
// fighter's height (verticalfollow, tensionlow/tensionhigh, ytension) move the
// camera between steady states and are not modelled; upgrade when a stage needs
// the camera in motion.
import type { BGdef, StageData } from "../wasm/types.ts";
import { GAME_VIEW, aspectCorrection } from "./game-view.ts";

/** Ikemen GO's `LegacyZoomMin`, the zoom out an `autozoom` stage gets when it writes none (stage's `ResolveCameraZoom`). */
export const AUTO_ZOOM_OUT = 5 / 8;

/** The places Ikemen GO gives the two fighters when the stage writes none, in view pixels (stage.go:1173-1174). */
const DEFAULT_STARTS = [-70, 70] as const;

/** The value `stage` gives `tension` when the key is absent (camera.go:85). */
const DEFAULT_TENSION = 50;
/** Ikemen GO's `DefaultVerticalFollow` (camera.go:81). */
const DEFAULT_VERTICAL_FOLLOW = 0.2;

interface ZoomSettings {
  /** Whether the camera zooms at all (camera.go:721-723: zoomin or zoomout is not 1, or autozoom). */
  enabled: boolean;
  zoomIn: number;
  /** The zoomout the camera has (autozoom: the zoomout it computes, `MinScale`, camera.go:187-190). */
  zoomOut: number;
  autoZoom: boolean;
  /** The stage's `tension` in view pixels (camera.go:361). */
  tension: number;
  /** One unit of the stage's localcoord in view pixels. */
  localScale: number;
  /** The zoom that holds the height of `tensionhigh` and `tensionlow` around two standing fighters (camera.go:413-416). */
  heightZoom: number;
}

/** Whether the camera follows height by `tensionlow` and `tensionhigh`, not by `verticalfollow` (stage.go:1442-1445, camera.go:169-171). */
export function followsByTension(bgDef: BGdef): boolean {
  if ((bgDef.tensionLow ?? null) !== null) return true;
  return (bgDef.verticalFollow ?? 0) < 0;
}

/** The stage's `tensionhigh`, which the game reads only beside a `tensionlow`. */
export function tensionHighOf(bgDef: BGdef): number {
  if ((bgDef.tensionLow ?? null) === null) return 0;
  return bgDef.tensionHigh ?? 0;
}

function heightZoomOf(
  bgDef: BGdef,
  localScale: number,
  zoomOut: number,
): number {
  if (!followsByTension(bgDef)) return Number.POSITIVE_INFINITY;
  const height = (tensionHighOf(bgDef) + (bgDef.tensionLow ?? 0)) * localScale;
  return Math.max(zoomOut, GAME_VIEW.height / height);
}

/** Where the two fighters start a round, in view pixels from the stage's middle. */
export function startPlaces(stage: StageData): [number, number] {
  const localScale = GAME_VIEW.width / localWidthOf(stage.bgDef);
  const [first, second] = stage.playerStarts?.players ?? [];
  if (first === undefined || second === undefined) return [...DEFAULT_STARTS];
  return [first.x * localScale, second.x * localScale];
}

/** How far apart the two fighters start a round, in view pixels. */
export function startDistance(stage: StageData): number {
  const [first, second] = startPlaces(stage);
  return Math.abs(second - first);
}

function localWidthOf(bgDef: BGdef): number {
  return bgDef.localCoordWidth > 0 ? bgDef.localCoordWidth : GAME_VIEW.width;
}

function widthTerm(stage: StageData, auto: boolean, zoomOut: number): number {
  const { bgDef, cameraBounds } = stage;
  const localScale = GAME_VIEW.width / localWidthOf(bgDef);
  const left = Math.min(cameraBounds.left, cameraBounds.right) * localScale;
  const right = Math.max(cameraBounds.left, cameraBounds.right) * localScale;
  let extension = 0;
  if (!auto) {
    // camera.go:131-136: a stage that does not autozoom puts its bounds out by
    // this much on each side (MUGEN 1.1's zoom).
    extension =
      (1 - zoomOut) * 100 * zoomOut * (1 / zoomOut) * (1 / zoomOut) * 1.6;
  }
  return GAME_VIEW.width / (GAME_VIEW.width + (right - left) + 2 * extension);
}

/** The height term of an autozoom stage's `MinScale` (camera.go:174-186). */
function heightTerm(stage: StageData): number {
  const { bgDef, cameraBounds } = stage;
  const localScale = GAME_VIEW.width / localWidthOf(bgDef);
  const boundHigh = Math.min(cameraBounds.high, cameraBounds.low) * localScale;
  const verticalFollow = bgDef.verticalFollow ?? DEFAULT_VERTICAL_FOLLOW;
  let boundH = 0;
  if (verticalFollow > 0) {
    const localHeight =
      bgDef.localCoordHeight > 0 ? bgDef.localCoordHeight : GAME_VIEW.height;
    const stageHeight = localHeight * localScale;
    boundH = Math.min(
      0,
      boundHigh +
        GAME_VIEW.height +
        aspectCorrection(bgDef, localScale) -
        stageHeight,
    );
  }
  if (boundHigh > 0) boundH += boundHigh;
  return GAME_VIEW.height / (GAME_VIEW.height - Math.min(0, boundH));
}

function settingsOf(stage: StageData): ZoomSettings {
  const { bgDef } = stage;
  const auto = bgDef.autoZoom === true;
  let zoomOut = bgDef.zoomOut > 0 ? bgDef.zoomOut : 1;
  if (auto && zoomOut === 1) zoomOut = AUTO_ZOOM_OUT;
  const writtenZoomIn = bgDef.zoomIn > 0 ? bgDef.zoomIn : 1;
  const enabled = auto || writtenZoomIn !== 1 || zoomOut !== 1;
  // camera.go:144
  const zoomIn = Math.max(writtenZoomIn, zoomOut);
  const width = widthTerm(stage, auto, zoomOut);
  let minScale = Math.max(zoomOut, Math.min(zoomIn, width));
  if (auto) {
    const height = heightTerm(stage);
    minScale = Math.max(zoomOut, Math.min(zoomIn, Math.max(width, height)));
  }
  const localScale = GAME_VIEW.width / localWidthOf(bgDef);
  const tension = Math.max(0, bgDef.tension ?? DEFAULT_TENSION) * localScale;
  return {
    enabled,
    zoomIn,
    zoomOut: auto ? minScale : zoomOut,
    autoZoom: auto,
    tension,
    localScale,
    heightZoom: heightZoomOf(bgDef, localScale, zoomOut),
  };
}

/** Whether the camera of a match zooms for this stage: without it, the fighters' distance moves nothing. */
export function matchZoomEnabled(stage: StageData): boolean {
  return settingsOf(stage).enabled;
}

/**
 * The zoom the camera settles at with the two fighters `distance` apart: the
 * view holds them and `tension` each side, so the scale is the view's width over
 * that width (camera.go:361, 447), held to `zoomin` (:412) and, by `hardLimit`
 * (:693-698), to `zoomout`. 1 for a stage that does not zoom (:287-296).
 */
export function zoomAtDistance(stage: StageData, distance: number): number {
  const settings = settingsOf(stage);
  if (!settings.enabled) return 1;
  const width = distance + 2 * settings.tension;
  const wanted = Math.min(GAME_VIEW.width / width, settings.heightZoom);
  return Math.max(settings.zoomOut, Math.min(settings.zoomIn, wanted));
}

/** The stage's `tension`, in view pixels: how near an edge of the view a fighter comes before the camera follows. */
export function tensionOf(stage: StageData): number {
  return settingsOf(stage).tension;
}

/** The distance at which the camera is fully zoomed out: the far end of the control (0 when the tension alone fills the view). */
export function maxFightersDistance(stage: StageData): number {
  const settings = settingsOf(stage);
  const distance = GAME_VIEW.width / settings.zoomOut - 2 * settings.tension;
  return Math.max(0, distance);
}

/**
 * The zoom the game window opens at: what the camera of a match holds of the
 * two fighters at their round-start places. Not `startzoom`:
 * the camera's first update puts the scale where its targets are (camera.go:
 * Init sets `skipSmoothing`, action :413-447 with a zoom-in delay of 0), so
 * startzoom 0.55 with zoomin 0.8 plays at 0.8 from the first tick (real Ikemen GO,
 * Training edited, dump of the camera zoom), and an autozoom Training with a
 * tension of 400 at 0.9412 = 320 / (140 + 2 * 100), not at its startzoom 1.
 * shortcut: a stage that writes `zoomindelay`, or autozoom (delay 25, speeds
 * 0.4), shows the camera easing there from startzoom for a moment (0.9765 at the
 * first tick of that autozoom stage); upgrade when the camera's motion matters.
 */
export function roundStartZoom(stage: StageData): number {
  return zoomAtDistance(stage, startDistance(stage));
}

/** The camera's bounds at a zoom, in the stage's units, each pair ordered. */
export interface ZoomedBounds {
  left: number;
  right: number;
  high: number;
}

/**
 * The bounds of the camera's centre at `zoom`, from the stage's `boundleft`,
 * `boundright` and `boundhigh`. Sideways, the centre goes from `minLeft + half /
 * zoom` to `maxRight - half / zoom` (XBound, camera.go:314-318): a stage that
 * does not autozoom puts minLeft and maxRight `half / zoomout` out of its bounds
 * (:195-196), an autozoom one `half` (:188-189). The top is `boundhigh` at the
 * widest zoom out and moves with the zoom by `boundhighzoomdelta` (boundY,
 * :711-718), an autozoom stage's `boundhigh` first raised by its `ExtraBoundH`
 * (:191-192). The bottom does not move: take it from the stage.
 */
export function boundsAtZoom(stage: StageData, zoom: number): ZoomedBounds {
  const { bgDef, cameraBounds } = stage;
  const settings = settingsOf(stage);
  const left = Math.min(cameraBounds.left, cameraBounds.right);
  const right = Math.max(cameraBounds.left, cameraBounds.right);
  const high = Math.min(cameraBounds.high, cameraBounds.low);
  const low = Math.max(cameraBounds.high, cameraBounds.low);
  if (!settings.enabled) return { left, right, high: Math.min(high, low) };

  const ls = settings.localScale;
  const half = GAME_VIEW.width / 2 / ls;
  const reach = settings.autoZoom ? 1 : 1 / settings.zoomOut;
  const pad = half * (1 / zoom - reach);
  let sideLeft = left + pad;
  let sideRight = right - pad;
  if (sideLeft > sideRight) {
    sideLeft = (left + right) / 2;
    sideRight = sideLeft;
  }

  let top = high;
  if (settings.autoZoom) {
    const zoomOut = settings.zoomOut;
    const extra =
      (1 - zoomOut) * 100 * (1 / zoomOut) * 2.2 * (GAME_VIEW.height / 240);
    top += Math.trunc(extra / ls);
  }
  const delta = bgDef.boundHighZoomDelta ?? (settings.autoZoom ? 1 : 0);
  if (delta > 0) {
    const ground = (bgDef.resolvedZOffset ?? 0) * ls;
    const correction = aspectCorrection(bgDef, ls);
    const anchorBottom = bgDef.zoomAnchorBottom ?? settings.autoZoom;
    let anchorCorrection = 0;
    if (anchorBottom) {
      anchorCorrection =
        ground -
        (GAME_VIEW.height +
          correction -
          (GAME_VIEW.height - ground + correction) * zoom);
    }
    const level = ground - correction - anchorCorrection;
    const shift =
      (level / zoom - level / settings.zoomOut - anchorCorrection / zoom) /
      delta;
    top = (top * ls + shift) / ls;
  }
  return { left: sideLeft, right: sideRight, high: Math.min(top, low) };
}
