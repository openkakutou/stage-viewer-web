// Typed mirror of the JSON contract published by the `stage` WASM module
// (`OpenKakutouStage.load`). Field names and shapes match the Go-side
// `json:"..."` tags exactly — see `stage`'s docs/data-model.md and
// docs/wasm.md. These are pure data types: no parsing/decoding logic lives
// here, mirroring `character-viewer-web`'s own `src/wasm/types.ts` shape.

/** A BG element's rendering behavior (`.def` BG element `type` key). */
export type BGElementType = "normal" | "parallax" | "anim";

/** A sprite reference within the stage's sprite sheet (`.def` `spriteno`). */
export interface SpriteRef {
  group: number;
  image: number;
}

/** The camera `drawStage` places the layers for (stage's `BGCamera`): Ikemen GO's `Pos[0]`, `Pos[1]` (height times the zoom, down positive) and zoom, in view pixels. */
export interface BGCamera {
  x: number;
  y: number;
  zoom: number;
}

/** The view the layers are placed on (stage's `BGView`): the game's width and height, 320 by 240. */
export interface BGView {
  width: number;
  height: number;
}

/**
 * Where and how one element's sprite is drawn, in view pixels (stage's
 * `BGPlacement`, see stage's `docs/api.md`): the quad of one copy, its tiles
 * and its clip rectangle.
 */
export interface BGPlacement {
  drawn: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  bottomX: number;
  bottomWidth: number;
  firstX: number;
  countX: number;
  stepX: number;
  bottomStepX: number;
  firstY: number;
  countY: number;
  stepY: number;
  clipX: number;
  clipY: number;
  clipW: number;
  clipH: number;
}

/**
 * One layer `drawStage` says to draw (stage v0.30+), back to front: `index` is
 * the element's index in the stage; `group` and `image` name the sprite to take
 * from the sheet (its frame, offset and flips already chosen by the module);
 * `placeholder` is true when the sheet's table lacks the sprite (draw a 32 by 32
 * box at `placement`); `blend` is how it is combined with what is behind it.
 */
export interface DrawnLayer {
  index: number;
  group: number;
  image: number;
  placeholder: boolean;
  placement: BGPlacement;
  blend: BGBlend;
}

/** Stage-level settings (`[BGDef]`, `[StageInfo]`, `[Camera]` sections). */
export interface BGdef {
  spriteFile: string;
  /** The colour behind the layers (`bgclearcolor`), black when absent (stage v0.41+). */
  clearColor?: { r: number; g: number; b: number };
  /** `debugbg`: the colour behind the layers is magenta whatever `clearColor` says (stage v0.41+). */
  debugBG?: boolean;
  localCoordWidth: number;
  localCoordHeight: number;
  zOffset: number;
  zoomOut: number;
  zoomIn: number;
  /** Path to a 3D model file — Ikemen GO extension, empty for a 2D stage. */
  modelFile: string;
  near: number;
  far: number;
  fov: number;
  yShift: number;
  /**
   * Horizontal/vertical factor applied when drawing this stage's 2D BG
   * element sprites (`.def` `[StageInfo]` `xscale`/`yscale`, backlog item
   * 009) — lets a stage author sprite art at a resolution other than
   * `localCoordWidth`/`localCoordHeight` and scale it down (or up) at draw
   * time. `stage` defaults both to `1` (no scaling) when `[StageInfo]` is
   * present but omits them; a `.def` with no `[StageInfo]` section at all
   * leaves both at the Go zero value `0` instead (see `stage`'s
   * `.vibe/decisions/009`) — consumers apply `resolveBgScale` (see
   * `background-composition.ts`) rather than this raw value directly.
   */
  xScale: number;
  yScale: number;
  /** Camera start and zoom range (`[Camera]`), as the module gives them; read by `viewer/background-camera.ts`. */
  cameraStartX?: number;
  cameraStartY?: number;
  startZoom?: number | null;
  zoomInDelay?: number | null;
  /** What the module resolved for the ground (`zoffsetlink` applied), in stage units; read by `viewer/background-camera.ts`. */
  resolvedZOffset?: number;
  /** The id of the layer the ground line is linked to; `null` when the stage writes none. */
  zOffsetLink?: number | null;
  hires?: boolean;
  autoZoom?: boolean;
  zoomAnchorBottom?: boolean | null;
  overdrawLow?: number;
  cutHigh?: number;
  cutLow?: number | null;
  /** `[Camera]` keys the module gives with Ikemen GO's defaults applied (stage v0.34.0): `tension` 50 when absent; `verticalFollow` and `boundHighZoomDelta` are `null` when absent (Ikemen GO's 0.2, and 0 or, with autozoom, 1). */
  tension?: number;
  /** `tensionlow`, `null` when absent: written, it switches the game to the other way of following height, and has `tensionHigh` read. */
  tensionLow?: number | null;
  tensionHigh?: number;
  floorTension?: number;
  verticalFollowZoomDelta?: number;
  verticalFollow?: number | null;
  boundHighZoomDelta?: number | null;
  /** True when the stage's layers floor the camera position (stage v0.37+). */
  roundPos?: boolean;
}

/** One displayed frame within a `BGAnimation`: which sprite to show and how long (in ticks) to hold it. */
export interface BGAnimFrame {
  sprite: SpriteRef;
  time: number;
  /** The frame's transparency field as written (`A`, `AS128D64`, `SS`...); empty when absent (stage v0.26+). */
  blend?: string;
  /** The frame's `x` and `y` and its `H`/`V` flips (stage v0.28+). */
  offsetX?: number;
  offsetY?: number;
  flipH?: boolean;
  flipV?: boolean;
}

/**
 * One `[Begin Action N]` block: an animated BG element's ordered frame
 * sequence plus its loop point. Keyed by action number in `StageData.animations`.
 */
export interface BGAnimation {
  frames: BGAnimFrame[];
  loopStart: number;
}

/** A single `[BG element_name]` section — one layer of the stage's background. */
export interface BGElement {
  name: string;
  type: BGElementType;
  /** Static sprite reference, used by "normal"/"parallax", zero-value for "anim". */
  sprite: SpriteRef;
  /** `.air` action number this element plays, used only by "anim". */
  actionNumber: number;
  /** Draw order relative to characters: 0 behind, 1 in front. */
  layerNo: number;
  /** `id` key: the identifier BG controllers target; 0 when absent. */
  id?: number;
  startX: number;
  startY: number;
  deltaX: number;
  deltaY: number;
  tileX: number;
  tileY: number;
  tileSpacingX: number;
  tileSpacingY: number;
  /** True when the `.def` gave no `spriteno` this element's type reads (stage v0.21+). */
  noSprite?: boolean;
  /** True when the `.def` gave no `actionno` this element's type reads (stage v0.21+). */
  noAction?: boolean;
  /** The layer's own movement a tick, `velocity` (stage v0.28+). */
  velocityX?: number;
  velocityY?: number;
  /** `sin.x` and `sin.y`; `null` when absent (stage v0.28+). */
  sinX?: BGSine | null;
  sinY?: BGSine | null;
  /** `trans` as written; `null` when absent (stage v0.26+). Use `resolveBGBlends` for the factors in effect. */
  trans?: string | null;
  /** `alpha` as written; `null` when absent (stage v0.26+). */
  alpha?: [number, number] | null;
  /** `mask` as written; `null` when absent (stage v0.26+). */
  mask?: number | null;
  /** True when the layer floors the camera position, as Ikemen GO does for a stage of an old MUGEN version (stage v0.37+). */
  roundPos?: boolean;
  /** `positionlink`: the layer follows the nearest one before it that has none; the module applies it when it places the layers (stage v0.41+). */
  positionLink?: boolean;
  /** `maskwindow` as written (x1, y1, x2, y2, x from the middle of the view, the far corner left out); `null` when absent (stage v0.41+). */
  maskWindow?: [number, number, number, number] | null;
  /** The layer's `[BG x]` video, `null` when it has none (not drawn by this viewer). */
  video?: unknown;
}

/** A layer's to-and-fro: `radius` stage units either way, once every `loopTime` ticks, from `phase` degrees. */
export interface BGSine {
  radius: number;
  loopTime: number;
  phase: number;
}

/**
 * The transparency a layer is drawn with, as `OpenKakutouStage.resolveBGBlends`
 * returns it (stage's `ResolveBGBlend`): `src` weighs the sprite and `dst` what
 * is behind it, both 0 to 255; `masked` is whether palette index 0 is transparent.
 */
export interface BGBlend {
  mode: "none" | "add" | "sub" | "subadd";
  src: number;
  dst: number;
  masked: boolean;
}

/** One `[BGCtrl <n>]` block: a timed effect on the BG elements its `ctrlIds` name. */
export interface BGCtrl {
  /** Lowercased controller type (`visible`, `posset`, `anim`, ...). */
  type: string;
  /** `ctrlID` list; `null` when absent or empty (the group's own list then applies). */
  ctrlIds: number[] | null;
  time: number;
  /** Every other key, as written, in the order of the file (stage v0.14+). */
  params?: { key: string; value: string }[] | null;
}

/** One `[BGCtrlDef <name>]` group and the `[BGCtrl <n>]` blocks following it. */
export interface BGCtrlDef {
  /** True for the controllers a file writes before its first `[BGCtrlDef]`, read as a first group (stage v0.41+). */
  noHeader?: boolean;
  name: string;
  ctrlIds: number[] | null;
  /** Ticks after which the group's own tick wraps; `0` for no loop. */
  loopTime: number;
  controllers: BGCtrl[] | null;
}

/** The box the camera's own position is clamped to (`[Camera]` bounds). */
export interface CameraBounds {
  left: number;
  right: number;
  high: number;
  low: number;
}

/**
 * Where characters may move (`[PlayerInfo]` bounds): x-axis always, plus a
 * z-axis (depth) extension for a model-based stage.
 */
export interface StageBoundaries {
  left: number;
  right: number;
  topBound: number;
  bottomBound: number;
}

/** 3D model placement and lighting (`[Model]` section, Ikemen GO extension). */
export interface Model {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  environment: string;
  environmentIntensity: number;
}

/**
 * 3D perspective scaling (`[Scaling]` section, Ikemen GO extension): how a
 * character's on-screen size/vertical offset changes with depth (Z).
 */
export interface Scaling {
  depthToScreen: number;
  topZ: number;
  bottomZ: number;
  topScale: number;
  bottomScale: number;
}

/** Each player's starting depth (Z) position (Ikemen GO extension). */
export interface PlayerStartZ {
  p1: number;
  p2: number;
  p3: number;
  p4: number;
  p5: number;
  p6: number;
  p7: number;
  p8: number;
}

/** The full stage graph returned by `OpenKakutouStage.load`. */
export interface StageData {
  /** `[Info]` `mugenversion` and `ikemenversion` as written, empty when absent (stage v0.41+). */
  mugenVersion?: string;
  ikemenVersion?: string;
  /** `[Info]` `name` — empty string when the stage's `.def` doesn't set it. */
  name: string;
  /** `[Info]` `author` — empty string when the stage's `.def` doesn't set it. */
  author: string;
  bgDef: BGdef;
  /**
   * `null` (not `[]`) when the stage has no BG elements — mirrors `stage`'s
   * own zero-value `Elements` being a nil slice, which Go's `encoding/json`
   * marshals as `null` rather than an empty array (see `stage`'s
   * `docs/data-model.md`, "A zero-value `Stage` is valid").
   */
  elements: BGElement[] | null;
  /**
   * Every parsed `[Begin Action N]` block, keyed by action number as a
   * string (Go's `map[int]BGAnimation` marshals int keys as JSON object
   * keys, i.e. strings). `null` (not `{}`) when the stage's `.def` defines
   * no animation blocks at all, mirroring the `elements` nil-map convention above.
   */
  animations: Record<string, BGAnimation> | null;
  /**
   * Every `[BGCtrlDef]` group; `null` (nil slice) when the stage has none —
   * a stage without any is previewed exactly as before, with no
   * `resolveBGCtrlState` call.
   */
  bgCtrlDefs: BGCtrlDef[] | null;
  cameraBounds: CameraBounds;
  stageBoundaries: StageBoundaries;
  model: Model;
  scaling: Scaling;
  playerStartZ: PlayerStartZ;
  /** Where each player starts a round (`[PlayerInfo]` `p1startx`...), Ikemen GO's defaults applied, in stage units (stage v0.36+). */
  playerStarts?: { players: { x: number; y?: number }[] };
}

/**
 * Result of the typed bridge wrapper: exactly one of `stage`/`error` is
 * ever meaningful, mirroring the WASM module's own `{stage, error}`
 * contract one level up in TypeScript, as a discriminated union instead of
 * a thrown exception.
 */
export type StageResult =
  | {
      ok: true;
      stage: StageData;
      /** Whether the file has a `[BGDef]` section, which tells a stage from another `.def`. */
      hasBGDef: boolean;
      versions: StageVersions;
    }
  | { ok: false; error: string };

/** The versions of `[Info]` as Ikemen GO reads them: `[0, 5]` and `[0, 0, 0]` when absent. */
export interface StageVersions {
  mugen: [number, number];
  ikemen: [number, number, number];
}

/** The lines a section of the `.def` stands on, and those of the keys the module read in it (lines count from 1). */
export interface SectionSource {
  /** `named` ([Info], [Camera]...), `element` ([BG name]), `ctrldef`, `ctrl` or `action`. */
  kind: "named" | "element" | "ctrldef" | "ctrl" | "action";
  /** The lower case name of a named section, else the text after the keyword. */
  name: string;
  /** The place in `stage.elements`, in `stage.bgCtrlDefs`, among all the controllers, or the action's number; 0 for a named section. */
  index: number;
  firstLine: number;
  /** The last line that is not blank. */
  lastLine: number;
  keys: { key: string; line: number }[];
}

/** One sprite's metadata within a sprite sheet — position, size, palette reference. */
export interface Sprite {
  group: number;
  image: number;
  width: number;
  height: number;
  axisX: number;
  axisY: number;
  palette: number;
}

/** One sprite as `openSheet` lists it: its metadata and how its pixels are stored (`1` for a version 1 sheet, else the version 2 format code: 2 RLE8, 3 RLE5, 4 LZ5, 10 to 12 PNG). */
export interface SheetSprite extends Sprite {
  format: number;
}
