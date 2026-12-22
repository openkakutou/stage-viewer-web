// Pure composition logic for the background preview (backlog item 004) —
// no DOM, no canvas, no WASM calls: draw order, which sprite each element
// shows, and sprite request collection, each independently testable. Where a
// layer is drawn is not decided here: the `stage` module places it
// (`placeBGElements`, backlog item 024); this file only turns its answer into
// draw commands.
import type { Sprite } from "../wasm/types.ts";
import type {
  BGAnimation,
  BGBlend,
  BGCtrlState,
  BGElement,
  BGPlacement,
  BGSpriteInfo,
  ResolvedFrame,
  SpriteRef,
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

/** How fast the simulated camera pans (canvas pixels per tick) while playing. */
export const CAMERA_PAN_SPEED_PX_PER_TICK = 2;

/** The animated background preview's playback clock: real-time-based, not tied to how many frames were actually rendered. */
export interface PlaybackState {
  /** Total elapsed ticks since playback started, as a real number — floored to an integer only when sent to `resolveAnimationFrames`. */
  elapsedTicksExact: number;
  cameraX: number;
}

export const INITIAL_PLAYBACK_STATE: PlaybackState = {
  elapsedTicksExact: 0,
  cameraX: 0,
};

/**
 * Advances playback state by `deltaMs` of real elapsed time, clamped to
 * `MAX_DELTA_MS`. Time-based (not "one call = one tick") so playback speed
 * stays correct regardless of the caller's actual callback cadence — see
 * .vibe/decisions/004-animated-bg-playback-design.md.
 */
export function advancePlayback(
  state: PlaybackState,
  deltaMs: number,
): PlaybackState {
  const clampedDeltaMs = Math.min(Math.max(deltaMs, 0), MAX_DELTA_MS);
  const deltaTicks = (clampedDeltaMs / 1000) * TICK_RATE_HZ;
  return {
    elapsedTicksExact: state.elapsedTicksExact + deltaTicks,
    cameraX: state.cameraX + deltaTicks * CAMERA_PAN_SPEED_PX_PER_TICK,
  };
}

/**
 * Orders BG elements back-to-front for composition: a stable sort on
 * `layerNo` ascending (0 behind, 1 in front) — elements sharing a layer
 * keep their original relative order, matching `.def` file order and how
 * MUGEN itself composes same-layer elements. Never mutates the input.
 */
export function sortElementsForComposition(
  elements: readonly BGElement[],
): BGElement[] {
  return elements
    .map((element, index) => ({ element, index }))
    .sort((a, b) => a.element.layerNo - b.element.layerNo || a.index - b.index)
    .map(({ element }) => element);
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

/**
 * Which sprite an `"anim"` element should currently show, classified for
 * both drawing and row-label purposes. `"no-animation"` and
 * `"unresolved-sprite"` are genuine data problems (this diagnostic
 * viewer's job is surfacing them) and always render a placeholder;
 * `"blank"` is `stage`'s own "nothing to draw this frame" sentinel for a
 * legitimately empty/degenerate animation — not an error, drawn as
 * nothing at all. See .vibe/decisions/004-animated-bg-playback-design.md.
 */
export type AnimationFrameStatus =
  | { kind: "no-animation" }
  | { kind: "blank" }
  | { kind: "unresolved-sprite"; sprite: SpriteRef }
  | { kind: "resolved"; sprite: SpriteRef };

/**
 * Classifies every `"anim"` element's current frame in one pass. Only
 * `"anim"` elements get an entry — `"normal"`/`"parallax"` elements have no
 * animation state to classify.
 */
export function classifyAnimationElements(
  elements: readonly BGElement[],
  animations: Readonly<Record<string, BGAnimation>> | null,
  resolvedSpriteByElementIndex: ReadonlyMap<number, SpriteRef>,
  spriteMetaByKey: ReadonlyMap<string, Sprite>,
  /** The action each element plays when it is not its own `actionNumber` (BGCtrl `anim` override). */
  actionByElementIndex: ReadonlyMap<number, number> = new Map(),
): ReadonlyMap<number, AnimationFrameStatus> {
  const statuses = new Map<number, AnimationFrameStatus>();

  elements.forEach((element, elementIndex) => {
    if (element.type !== "anim") return;

    const action =
      actionByElementIndex.get(elementIndex) ?? element.actionNumber;
    const hasMatchingAnimation = Boolean(animations?.[String(action)]);
    if (!hasMatchingAnimation) {
      statuses.set(elementIndex, { kind: "no-animation" });
      return;
    }

    const sprite = resolvedSpriteByElementIndex.get(elementIndex);
    if (sprite === undefined) {
      statuses.set(elementIndex, { kind: "no-animation" });
      return;
    }
    if (sprite.group < 0 || sprite.image < 0) {
      statuses.set(elementIndex, { kind: "blank" });
      return;
    }
    const isInSheet = spriteMetaByKey.has(
      spriteRequestKey(sprite.group, sprite.image),
    );
    statuses.set(
      elementIndex,
      isInSheet
        ? { kind: "resolved", sprite }
        : { kind: "unresolved-sprite", sprite },
    );
  });

  return statuses;
}

/**
 * The action an `"anim"` element plays at a tick: the one a BGCtrl `anim`
 * controller set (`animAction >= 0`) when the stage has an animation block
 * for it, else the element's own. Ikemen GO ignores a switch to an action
 * that does not exist (`backGround.changeAnim`, stage.go:541-544), keeping
 * the current animation.
 *
 * shortcut: only `"anim"` elements are switched; Ikemen GO's `changeAnim`
 * (stage.go:536-560) applies to a BG element of any type, so an `anim`
 * controller on a `normal`/`parallax` element is ignored here. Upgrade
 * when a real stage needs it.
 */
export function resolveElementAction(
  element: BGElement,
  state: BGCtrlState | undefined,
  animations: Readonly<Record<string, BGAnimation>> | null,
): number {
  if (!state || state.animAction < 0) return element.actionNumber;
  if (!animations?.[String(state.animAction)]) return element.actionNumber;
  return state.animAction;
}

/**
 * An element's animation clock: the animation time is `tick - baseTick`.
 * `action` is the action being played, to detect a switch.
 */
export interface AnimClock {
  action: number;
  baseTick: number;
}

/**
 * Advances an element's animation clock from `previousTick` to `tick`.
 * Switching action restarts the animation at `tick`. A disabled element
 * does not step its animation in Ikemen GO (stage.go:2102, `if b.enabled
 * && canStep`), so the base tick moves forward by the ticks spent
 * disabled and the animation resumes where it stopped.
 */
export function stepAnimClock(
  clock: AnimClock,
  action: number,
  enabled: boolean,
  tick: number,
  previousTick: number,
): AnimClock {
  if (action !== clock.action) return { action, baseTick: tick };
  if (!enabled) {
    return { action, baseTick: clock.baseTick + (tick - previousTick) };
  }
  return clock;
}

/**
 * What a layer is drawn with until the module has answered (or when it
 * cannot): opaque, palette index 0 transparent — how every layer was drawn
 * before blends were read.
 */
export const DEFAULT_BLEND: BGBlend = {
  mode: "none",
  src: 255,
  dst: 0,
  masked: true,
};

/**
 * Whether the blend of an element playing `animation` can change from one
 * tick to the next: only when a frame writes a transparency of its own, since
 * everything else the module resolves (the layer's `trans`, `alpha`, `mask`)
 * is fixed.
 */
export function blendDependsOnTicks(
  animation: BGAnimation | null | undefined,
): boolean {
  return (animation?.frames ?? []).some((frame) => (frame.blend ?? "") !== "");
}

/** A resolved sprite's actual decoded pixels, at its own native resolution. */
export interface ResolvedSpritePixels {
  pixels: Uint8Array;
  width: number;
  height: number;
}

/** Fixed placeholder box size (view pixels) for a reference the sheet has no metadata for at all, placed by the module like a sprite of that size with its axis in the middle. */
export const PLACEHOLDER_SIZE = 32;

const NOTHING_TO_PLACE: BGSpriteInfo = {
  width: 0,
  height: 0,
  axisX: 0,
  axisY: 0,
  offsetX: 0,
  offsetY: 0,
  flipH: false,
  flipV: false,
};

const PLACEHOLDER_SPRITE: BGSpriteInfo = {
  ...NOTHING_TO_PLACE,
  width: PLACEHOLDER_SIZE,
  height: PLACEHOLDER_SIZE,
  axisX: PLACEHOLDER_SIZE / 2,
  axisY: PLACEHOLDER_SIZE / 2,
};

/** Which reference an element shows, or why it shows none. */
function shownReference(
  element: BGElement,
  status: AnimationFrameStatus | undefined,
):
  | { kind: "none" }
  | { kind: "placeholder" }
  | { kind: "sprite"; ref: SpriteRef } {
  if (element.type === "anim") {
    if (!status || status.kind === "no-animation") {
      return { kind: "placeholder" };
    }
    if (status.kind === "blank") return { kind: "none" };
    return { kind: "sprite", ref: status.sprite };
  }
  return { kind: "sprite", ref: element.sprite };
}

/**
 * What `placeBGElements` is told about each element: the size and axis of the
 * sprite it shows (and its frame's offset and flips), a 32 by 32 box for a
 * placeholder, nothing for an element that shows nothing. One entry per
 * element, in element order. This only chooses the sprite; where it goes is the
 * module's answer.
 */
export function spriteInfoByElement(
  elements: readonly BGElement[],
  spriteMetaByKey: ReadonlyMap<string, Sprite>,
  animationStatusByElementIndex: ReadonlyMap<number, AnimationFrameStatus>,
  frameByElementIndex: ReadonlyMap<number, ResolvedFrame>,
): BGSpriteInfo[] {
  return elements.map((element, index) => {
    const shown = shownReference(
      element,
      animationStatusByElementIndex.get(index),
    );
    if (shown.kind === "none") return NOTHING_TO_PLACE;
    if (shown.kind === "placeholder") return PLACEHOLDER_SPRITE;
    const meta = spriteMetaByKey.get(
      spriteRequestKey(shown.ref.group, shown.ref.image),
    );
    if (meta === undefined) return PLACEHOLDER_SPRITE;
    const frame =
      element.type === "anim" ? frameByElementIndex.get(index) : undefined;
    return {
      width: meta.width,
      height: meta.height,
      axisX: meta.axisX,
      axisY: meta.axisY,
      offsetX: frame?.offsetX ?? 0,
      offsetY: frame?.offsetY ?? 0,
      flipH: frame?.flipH ?? false,
      flipV: frame?.flipV ?? false,
    };
  });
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
      /** Index into the original (unsorted) elements array — ties a command back to its list row. */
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
 * data, no canvas/DOM involved. `placements` is the module's answer for the
 * tick (one per element, in view pixels), `factor` the canvas pixels per view
 * pixel. Elements are drawn back to front by `layerNo`, same-layer ones in file
 * order. An element the module does not draw (hidden or disabled by a
 * controller, no sprite, a window off the view) gets no command.
 *
 * What an element shows is decided as before: a `"normal"`/`"parallax"`
 * element its own reference; an `"anim"` element its current frame's, or a
 * placeholder when it has no animation, nothing for the library's blank
 * sentinel. A reference that resolves in the sheet's metadata and in
 * `pixelsByKey` is a `"sprite"` command; one with metadata but no decoded
 * pixels is a `"placeholder"` of the sprite's own box; one in neither is the
 * fixed 32 by 32 placeholder.
 */
export function buildDrawPlan(
  elements: readonly BGElement[],
  spriteMetaByKey: ReadonlyMap<string, Sprite>,
  pixelsByKey: ReadonlyMap<string, ResolvedSpritePixels>,
  placements: readonly BGPlacement[],
  factor: number,
  animationStatusByElementIndex: ReadonlyMap<
    number,
    AnimationFrameStatus
  > = new Map(),
  /**
   * The blend of each element (`stage`'s `ResolveBGBlend`), by index in
   * `elements`. An element without an entry is drawn with `DEFAULT_BLEND`.
   */
  blendByElementIndex: ReadonlyMap<number, BGBlend> = new Map(),
): DrawCommand[] {
  const ordered = elements
    .map((element, elementIndex) => ({ element, elementIndex }))
    .sort(
      (a, b) =>
        a.element.layerNo - b.element.layerNo ||
        a.elementIndex - b.elementIndex,
    );

  const commands: DrawCommand[] = [];
  for (const { element, elementIndex } of ordered) {
    if (
      element.type !== "normal" &&
      element.type !== "parallax" &&
      element.type !== "anim"
    ) {
      continue;
    }
    const placed = placements[elementIndex];
    if (!placed?.drawn) continue;
    const placement = scalePlacement(placed, factor);
    const box = placementBox(placement);

    const shown = shownReference(
      element,
      animationStatusByElementIndex.get(elementIndex),
    );
    if (shown.kind === "none") continue;
    if (shown.kind === "placeholder") {
      commands.push({ kind: "placeholder", elementIndex, ...box });
      continue;
    }

    const key = spriteRequestKey(shown.ref.group, shown.ref.image);
    if (!spriteMetaByKey.has(key)) {
      commands.push({ kind: "placeholder", elementIndex, ...box });
      continue;
    }
    const resolved = pixelsByKey.get(key);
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
      blend: blendByElementIndex.get(elementIndex) ?? DEFAULT_BLEND,
    });
  }
  return commands;
}
