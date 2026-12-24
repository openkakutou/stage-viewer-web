// Pure composition logic for the background preview (backlog item 004) —
// no DOM, no canvas, no WASM calls: sprite request collection, the draw plan
// and the playback clock, each independently testable. What to draw and where
// is not decided here: the `stage` module says which layers to draw, in which
// order, with which sprite, place and blend (`drawStage`, backlog item 026);
// this file only turns its answer into draw commands.
import type {
  BGAnimation,
  BGBlend,
  BGElement,
  BGPlacement,
  DrawnLayer,
} from "../wasm/types.ts";

/** MUGEN/Ikemen GO's own documented default local coordinate space, used when a `.def`'s `[StageInfo]` section omits `localcoord` entirely (see `resolveLocalCoordSize`). */
const DEFAULT_LOCAL_COORD_WIDTH = 320;
const DEFAULT_LOCAL_COORD_HEIGHT = 240;

export interface LocalCoordSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Resolves a stage's declared `[StageInfo]` `localcoord` (`BGdef`'s
 * `localCoordWidth`/`localCoordHeight`) to the size actually used when
 * sizing/composing the preview, guarding against the same class of
 * zero-value landmine `resolveBgScale`/`resolveCameraParams` already guard
 * elsewhere: a `.def` with no `[StageInfo]` section at all (or one that
 * omits `localcoord` specifically) leaves these fields at the Go zero value
 * `0` rather than MUGEN/Ikemen GO's own documented `320,240` default —
 * trusting that raw `0` collapses the whole composed preview to a literal
 * 0x0 canvas for an otherwise valid, real stage (backlog item 016; 7 real
 * corpus stages hit this). Each dimension is defaulted independently, and a
 * negative or non-numeric (NaN) value is equally nonsensical as a
 * coordinate-space size, so it falls back the same way.
 */
export function resolveLocalCoordSize(bgDef: {
  localCoordWidth: number;
  localCoordHeight: number;
}): LocalCoordSize {
  return {
    width:
      bgDef.localCoordWidth > 0
        ? bgDef.localCoordWidth
        : DEFAULT_LOCAL_COORD_WIDTH,
    height:
      bgDef.localCoordHeight > 0
        ? bgDef.localCoordHeight
        : DEFAULT_LOCAL_COORD_HEIGHT,
  };
}

/** How many simulated MUGEN ticks the playback clock advances per real second — matches the org-wide ~60fps convention (see `game`'s own frame-budget docs) `.air`/`[Begin Action N]` frame `Time` values are authored against. */
export const TICK_RATE_HZ = 60;

/**
 * Upper bound on how much real time a single playback step advances by,
 * regardless of how long the actual gap between two rendered frames was.
 * Without this, a backgrounded/throttled browser tab resuming after a long
 * gap would make the camera and animation frame index "teleport" forward
 * in one step instead of visibly having been paused.
 */
export const MAX_DELTA_MS = 100;

/** The animated background preview's playback clock: real-time-based, not tied to how many frames were actually rendered. */
export interface PlaybackState {
  /** Total elapsed ticks since playback started, as a real number — floored to an integer only when sent to `resolveAnimationFrames`. */
  elapsedTicksExact: number;
}

export const INITIAL_PLAYBACK_STATE: PlaybackState = {
  elapsedTicksExact: 0,
};

/**
 * Advances playback state by `deltaMs` of real elapsed time, clamped to
 * `MAX_DELTA_MS`. Time-based (not "one call = one tick") so playback speed
 * stays correct regardless of the caller's actual callback cadence — see
 * .vibe/decisions/004-animated-bg-playback-design.md. `rate` is the playback
 * speed (1 normal, 0.5 half): the gap is clamped first, so a backgrounded tab
 * at double speed still goes no further than `MAX_DELTA_MS` allows.
 */
export function advancePlayback(
  state: PlaybackState,
  deltaMs: number,
  rate = 1,
): PlaybackState {
  const clampedDeltaMs = Math.min(Math.max(deltaMs, 0), MAX_DELTA_MS);
  const deltaTicks = (clampedDeltaMs / 1000) * TICK_RATE_HZ * rate;
  return { elapsedTicksExact: state.elapsedTicksExact + deltaTicks };
}

/** Moves to the start of the next whole tick (a step, while paused). */
export function stepPlayback(state: PlaybackState): PlaybackState {
  return { elapsedTicksExact: Math.floor(state.elapsedTicksExact) + 1 };
}

/** A stable key for a `(group, image)` sprite reference pair. */
export function spriteRequestKey(group: number, image: number): string {
  return `${group},${image}`;
}

/**
 * Collects one request per distinct sprite reference actually needed to
 * compose the scene: a `"normal"`/`"parallax"` element's own static
 * reference, plus — once `animations` is supplied (backlog item 005) —
 * every frame's sprite referenced by an `"anim"` element's matching
 * `[Begin Action N]` block, since any of those frames may be the one
 * currently showing. An `"anim"` element whose action number has no
 * matching block contributes nothing (there is nothing to decode).
 * Deduplicated, so a reference shared by several elements or frames only
 * decodes once. With `allActions`, an `"anim"` element contributes the
 * frames of every action instead of only its own, since a BGCtrl `anim`
 * controller may switch it to any of them.
 */
export function collectSpriteRequests(
  elements: readonly BGElement[],
  animations: Readonly<Record<string, BGAnimation>> | null = null,
  allActions = false,
): [number, number][] {
  const seen = new Set<string>();
  const requests: [number, number][] = [];
  const add = (group: number, image: number): void => {
    const key = spriteRequestKey(group, image);
    if (seen.has(key)) return;
    seen.add(key);
    requests.push([group, image]);
  };

  for (const element of elements) {
    if (element.type === "normal" || element.type === "parallax") {
      add(element.sprite.group, element.sprite.image);
      continue;
    }
    if (element.type === "anim") {
      const own = animations?.[String(element.actionNumber)];
      const candidates = allActions ? Object.values(animations ?? {}) : [own];
      for (const anim of candidates) {
        if (!anim) continue;
        for (const frame of anim.frames)
          add(frame.sprite.group, frame.sprite.image);
      }
    }
  }
  return requests;
}

/** A resolved sprite's actual decoded pixels, at its own native resolution. */
export interface ResolvedSpritePixels {
  pixels: Uint8Array;
  width: number;
  height: number;
}

/** `placement` with every length multiplied by `factor` (view pixels to canvas pixels). */
export function scalePlacement(
  placement: BGPlacement,
  factor: number,
): BGPlacement {
  return {
    ...placement,
    x: placement.x * factor,
    y: placement.y * factor,
    width: placement.width * factor,
    height: placement.height * factor,
    bottomX: placement.bottomX * factor,
    bottomWidth: placement.bottomWidth * factor,
    stepX: placement.stepX * factor,
    bottomStepX: placement.bottomStepX * factor,
    stepY: placement.stepY * factor,
    clipX: placement.clipX * factor,
    clipY: placement.clipY * factor,
    clipW: placement.clipW * factor,
    clipH: placement.clipH * factor,
  };
}

/** The box (canvas pixels) one copy of a placed sprite covers, corners of the top and bottom edges included. */
export function placementBox(placement: BGPlacement): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const xs = [
    placement.x,
    placement.x + placement.width,
    placement.bottomX,
    placement.bottomX + placement.bottomWidth,
  ];
  const ys = [placement.y, placement.y + placement.height];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  };
}

/** One instruction to draw either a decoded sprite or a placeholder tile at a canvas position. */
export type DrawCommand =
  | {
      kind: "sprite";
      /** Index of the element in the stage — ties a command back to its list row. */
      elementIndex: number;
      /** The box of the first copy, canvas pixels: what a selection outline follows. */
      x: number;
      y: number;
      width: number;
      height: number;
      /** Where and how the sprite is drawn, tiles and clip included, in canvas pixels. */
      placement: BGPlacement;
      /** The decoded sprite pixel buffer's own native size, matching `pixels` exactly. */
      pixelWidth: number;
      pixelHeight: number;
      pixels: Uint8Array;
      /** How the sprite is combined with what is behind it (see `drawBlendedSprite`). */
      blend: BGBlend;
      /** Canvas pixels per view pixel: a trapezoid is cut into bands of 2 view pixels. */
      factor: number;
    }
  | {
      kind: "placeholder";
      elementIndex: number;
      x: number;
      y: number;
      width: number;
      height: number;
    };

/**
 * Builds the ordered list of draw instructions for the composed scene — pure
 * data, no canvas/DOM involved. `layers` is the module's answer for the tick:
 * the layers to draw, already back to front, with their places in view pixels;
 * `factor` is the canvas pixels per view pixel. A layer the module marks a
 * placeholder (its sprite is not in the sheet), or whose pixels were not
 * decoded, is a `"placeholder"` box at its place; any other is a `"sprite"`
 * command with its blend.
 */
export function buildDrawPlan(
  layers: readonly DrawnLayer[],
  pixelsByKey: ReadonlyMap<string, ResolvedSpritePixels>,
  factor: number,
): DrawCommand[] {
  const commands: DrawCommand[] = [];
  for (const layer of layers) {
    if (!layer.placement.drawn) continue;
    const placement = scalePlacement(layer.placement, factor);
    const box = placementBox(placement);
    const elementIndex = layer.index;
    const resolved = layer.placeholder
      ? undefined
      : pixelsByKey.get(spriteRequestKey(layer.group, layer.image));
    if (resolved === undefined) {
      commands.push({ kind: "placeholder", elementIndex, ...box });
      continue;
    }
    commands.push({
      kind: "sprite",
      elementIndex,
      ...box,
      placement,
      pixelWidth: resolved.width,
      pixelHeight: resolved.height,
      pixels: resolved.pixels,
      blend: layer.blend,
      factor,
    });
  }
  return commands;
}
