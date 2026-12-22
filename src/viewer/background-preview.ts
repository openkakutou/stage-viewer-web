import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";
import {
  type BGBlendRequest,
  type WasmBridgeOptions,
  loadSpriteSheet as defaultLoadSpriteSheet,
  placeBGElements as defaultPlaceBGElements,
  resolveAnimationFrames as defaultResolveAnimationFrames,
  resolveBGBlends as defaultResolveBGBlends,
  resolveBGCtrlState as defaultResolveBGCtrlState,
  resolveSpritePixels as defaultResolveSpritePixels,
} from "../wasm/bridge.ts";
import type {
  BGAnimation,
  BGBlend,
  BGCamera,
  BGCtrlState,
  BGElement,
  BGPlacement,
  ResolvedFrame,
  Sprite,
  StageData,
} from "../wasm/types.ts";
import {
  GAME_VIEW,
  canvasFactor,
  gameWindowCamera,
  overviewCamera,
} from "./background-camera.ts";
import {
  type AnimClock,
  type AnimationFrameStatus,
  CAMERA_PAN_SPEED_PX_PER_TICK,
  DEFAULT_BLEND,
  type DrawCommand,
  INITIAL_PLAYBACK_STATE,
  type PlaybackState,
  type ResolvedSpritePixels,
  advancePlayback,
  blendDependsOnTicks,
  buildDrawPlan,
  classifyAnimationElements,
  collectSpriteRequests,
  resolveElementAction,
  resolveLocalCoordSize,
  spriteInfoByElement,
  spriteRequestKey,
  stepAnimClock,
} from "./background-composition.ts";
// BG element browser + background preview renderer (backlog item 004): a
// side list of every configured BG element next to a composed, live
// canvas preview — the first pixel-level rendering feature in this app.
// Composition math (coordinate mapping, draw order, placeholder sizing) is
// pure and lives in background-composition.ts; this file is the DOM/canvas
// orchestration layer on top of it. See
// .vibe/decisions/003-background-preview-composition-and-coordinate-mapping.md.
//
// A stage with zero elements replaces the whole list+canvas layout with an
// explicit empty state (never a blank canvas indistinguishable from
// loading/broken — per plan consultation). Sprite metadata (for axis/size,
// and to classify a reference valid/invalid) and pixel data are both
// fetched once, in parallel, via the `sff` WASM bridge; a batched
// `resolveSpritePixels` call decodes every distinct sprite reference in one
// round trip rather than one call per element (the same batching
// convention `lifebar-editor`'s own sprite decoding already established).
//
// Selecting a row re-draws the composition with that element's bounds
// outlined on top — additive, not a dim-the-rest treatment (per plan
// consultation: this scene already uses placeholders/errors as part of its
// visual vocabulary, so a subtractive highlight would read as another
// layer failing rather than a selection).
import { drawBlendedSprite } from "./blend-draw.ts";
import {
  type ModelPreviewOptions,
  renderModelPreview as defaultRenderModelPreview,
} from "./model-preview.ts";

/** How many upcoming ticks one `resolveBGCtrlState` call resolves (one second of playback). */
const CONTROLLER_WINDOW_TICKS = 60;

export interface BackgroundPreviewOptions {
  /** Decodes sprite sheet metadata via the WASM bridge. Defaults to the real bridge; injectable for testing. */
  loadSpriteSheet?: typeof defaultLoadSpriteSheet;
  /** Decodes sprite pixels via the WASM bridge. Defaults to the real bridge; injectable for testing. */
  resolveSpritePixels?: typeof defaultResolveSpritePixels;
  /** Forwarded to the sprite sheet and sprite pixel WASM bridge calls; injectable for testing. */
  bridgeOptions?: WasmBridgeOptions;
  /** Resolves the current frame of every animated BG element, once per playback tick. Defaults to the real `stage` WASM bridge; injectable for testing. */
  resolveAnimationFrames?: typeof defaultResolveAnimationFrames;
  /** Resolves the transparency each layer is drawn with (its blend factors and mask). Defaults to the real `stage` WASM bridge; injectable for testing. */
  resolveBGBlends?: typeof defaultResolveBGBlends;
  /** Places every layer for the tick and the preview's camera (the `stage` module's `placeBGElements`). Defaults to the real bridge; injectable for testing. */
  placeBGElements?: typeof defaultPlaceBGElements;
  /** Resolves the BGCtrl controller state of the current tick, once per tick, only for a stage that has controllers. Defaults to the real `stage` WASM bridge; injectable for testing. */
  resolveBGCtrlState?: typeof defaultResolveBGCtrlState;
  /** Forwarded to `resolveAnimationFrames` and `resolveBGCtrlState`; injectable for testing. */
  stageBridgeOptions?: WasmBridgeOptions;
  /** Executes a draw plan on the canvas. Defaults to the real canvas 2D draw; injectable for testing. `hasModelLayer` (4th arg) tells it whether to skip its own opaque surface fill (backlog item 006) so a composited 3D layer behind it shows through. */
  drawComposition?: (
    canvas: HTMLCanvasElement,
    plan: DrawCommand[],
    selectedElementIndex: number | null,
    hasModelLayer: boolean,
  ) => void;
  /** Schedules the next playback tick. Defaults to the real global; injectable for deterministic testing. */
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  /** Cancels a scheduled playback tick. Defaults to the real global; injectable for deterministic testing. */
  cancelAnimationFrame?: (handle: number) => void;
  /**
   * The stage's resolved 3D model/`.hdr` assets (backlog item 006), from
   * the same folder load `sffBytes` came from. Defaults to `{status:
   * "none"}` — a stage with no `[Model]` data (the vast majority) adds
   * nothing this option controls.
   */
  modelAssets?: ModelAssetsResolution;
  /** Renders the 3D model layer. Defaults to the real renderer; injectable for testing. */
  renderModelPreview?: typeof defaultRenderModelPreview;
  /** Forwarded to the 3D model layer's own loaders/renderer construction; injectable for testing. */
  modelPreviewOptions?: ModelPreviewOptions;
}

function elementStatusLabel(
  element: BGElement,
  spriteMetaByKey: ReadonlyMap<string, Sprite>,
  animationStatus: AnimationFrameStatus | undefined,
): string {
  if (element.type === "anim") {
    if (!animationStatus || animationStatus.kind === "no-animation") {
      return t("background.statusNoAnimation", "no matching animation block");
    }
    if (animationStatus.kind === "unresolved-sprite") {
      return t(
        "background.statusUnresolvedSprite",
        "resolved sprite is out of range",
      );
    }
    return "";
  }
  const key = spriteRequestKey(element.sprite.group, element.sprite.image);
  return spriteMetaByKey.has(key)
    ? ""
    : t("background.statusInvalidSprite", "invalid sprite reference");
}

// Cancels a previous call's playback loop when `renderBackgroundPreview` is
// invoked again on the same root (e.g. loading a different stage without a
// page reload) — otherwise the old loop would keep running invisibly
// against a detached canvas, issuing WASM calls forever.
const stopPlaybackByRoot = new WeakMap<HTMLElement, () => void>();

export function renderBackgroundPreview(
  root: HTMLElement,
  stage: StageData | null,
  sffBytes: Uint8Array | null,
  options: BackgroundPreviewOptions = {},
): void {
  stopPlaybackByRoot.get(root)?.();
  stopPlaybackByRoot.delete(root);

  root.replaceChildren();
  if (stage === null) return;
  // Captured as its own binding (not just narrowed) so the nested `finish`
  // function declaration below keeps the non-null type — TS narrowing from
  // the early return above doesn't survive into a nested function over the
  // wider-typed parameter.
  const loadedStage = stage;
  // Backlog item 016: a `.def` whose `[StageInfo]` section omits
  // `localcoord` entirely leaves `bgDef.localCoordWidth`/`localCoordHeight`
  // at `stage`'s own Go zero value `0` rather than MUGEN/Ikemen GO's
  // documented `320x240` default. Resolved once here, before every use
  // below (canvas sizing, aspect ratio, composition math), rather than
  // reading `loadedStage.bgDef.localCoordWidth`/`localCoordHeight` raw at
  // each call site.
  const localCoordSize = resolveLocalCoordSize(loadedStage.bgDef);

  const modelAssets = options.modelAssets ?? { status: "none" as const };
  const renderModelPreviewFn =
    options.renderModelPreview ?? defaultRenderModelPreview;
  // Whether this stage carries 3D model data at all (whether or not it
  // actually resolved/loaded) — an attempted-but-failed model still gets
  // its own layer (renderModelPreviewFn shows its own placeholder/error
  // there, backlog item 006 AC), so the 2D canvas behind it must stay
  // transparent either way; only a stage with no [Model] data at all
  // (`"none"`) keeps this app's pre-item-006 2D-only behavior untouched.
  const hasModelLayer = modelAssets.status !== "none";

  // Tracks the mounted 3D layer element (if any) so a later call to this
  // function on the same root can tear it down explicitly — replacing it
  // via root.replaceChildren() above only detaches the DOM node, it does
  // not by itself run renderModelPreviewFn's own internal cleanup (keyed
  // on that exact element), which would otherwise leak its renderer/
  // ResizeObserver/pending frame against a now-detached canvas.
  let modelLayerElement: HTMLElement | null = null;
  // Live locale switching (backlog item 008): every render path below
  // registers here whatever it needs re-translated in place on a locale
  // change, then a single `onLocaleChange` subscription (set up once, at
  // the end of whichever branch runs) invokes all of them — mirrors
  // `stage-file-input-view.ts`'s own approach, applied per-branch since
  // this function has several mutually-exclusive early-return shapes.
  const localeRefreshers: Array<() => void> = [];

  // Mounts the 3D layer as `container`'s first child (paints as the back
  // layer in normal DOM stacking order — the 2D canvas above it, its own
  // background made transparent via hasModelLayer, then composites on
  // top). The mode badge is appended last, on top of everything, by the
  // caller, once every other layer is in place.
  function mountModelLayer(container: HTMLElement): void {
    const modelLayer = document.createElement("div");
    modelLayer.className = "background-preview__model-layer";
    container.prepend(modelLayer);
    modelLayerElement = modelLayer;
    renderModelPreviewFn(
      modelLayer,
      loadedStage,
      modelAssets,
      options.modelPreviewOptions,
    );
  }

  function disposeModelLayer(): void {
    if (modelLayerElement) {
      renderModelPreviewFn(modelLayerElement, null, { status: "none" });
    }
  }

  function appendModeBadge(container: HTMLElement): void {
    const badge = document.createElement("p");
    badge.className = "background-preview__mode-badge";
    badge.textContent = t(
      "background.modeBadge3D",
      "3D preview — background elements stay screen-fixed",
    );
    localeRefreshers.push(() => {
      badge.textContent = t(
        "background.modeBadge3D",
        "3D preview — background elements stay screen-fixed",
      );
    });
    container.appendChild(badge);
  }

  const elements = loadedStage.elements ?? [];
  if (elements.length === 0) {
    if (!hasModelLayer) {
      const empty = document.createElement("p");
      empty.className = "background-preview__empty";
      empty.textContent = t(
        "background.noElements",
        "No BG elements configured.",
      );
      root.appendChild(empty);
      const unsubscribeLocale = onLocaleChange(() => {
        empty.textContent = t(
          "background.noElements",
          "No BG elements configured.",
        );
      });
      stopPlaybackByRoot.set(root, unsubscribeLocale);
      return;
    }
    // A model-based stage can legitimately have zero 2D BG elements — the
    // 3D model *is* the background. Skip straight to the 3D-only layer,
    // none of the 2D list/canvas/playback machinery below applies.
    const stack = document.createElement("div");
    stack.className = "background-preview__stack";
    stack.style.aspectRatio = `${localCoordSize.width} / ${localCoordSize.height}`;
    root.appendChild(stack);
    mountModelLayer(stack);
    appendModeBadge(stack);
    const unsubscribeLocale = onLocaleChange(() => {
      for (const refresh of localeRefreshers) refresh();
    });
    stopPlaybackByRoot.set(root, () => {
      disposeModelLayer();
      unsubscribeLocale();
    });
    return;
  }

  const loadSpriteSheetFn = options.loadSpriteSheet ?? defaultLoadSpriteSheet;
  const resolveSpritePixelsFn =
    options.resolveSpritePixels ?? defaultResolveSpritePixels;
  const drawComposition = options.drawComposition ?? defaultDrawComposition;

  const panel = document.createElement("div");
  panel.className = "background-preview";

  const list = document.createElement("div");
  list.className = "background-preview__list";
  const status = document.createElement("p");
  status.className = "background-preview__status";
  status.setAttribute("role", "status");
  // A persistent spinner (decorative — no `label`, this container's own
  // `role="status"` is the sole accessible name) plus a text span, rather
  // than overwriting the whole container via `.textContent` — the entire
  // element is removed at once by `finish()` once decoding is done, so no
  // hide/show toggle is needed here (unlike stage-file-input-view.ts's
  // longer-lived status container).
  const statusSpinner = document.createElement("wuik-spinner");
  statusSpinner.setAttribute("size", "sm");
  const statusText = document.createElement("span");
  statusText.textContent = t("background.decodingSprites", "Decoding sprites…");
  status.append(statusSpinner, statusText);
  list.appendChild(status);
  localeRefreshers.push(() => {
    if (status.isConnected) {
      statusText.textContent = t(
        "background.decodingSprites",
        "Decoding sprites…",
      );
    }
  });

  const stack = document.createElement("div");
  stack.className = "background-preview__stack";
  stack.style.aspectRatio = `${localCoordSize.width} / ${localCoordSize.height}`;

  const viewport = document.createElement("wuik-viewport");
  viewport.className = "background-preview__viewport";
  const canvas = document.createElement("canvas");
  canvas.className = "background-preview__canvas";
  canvas.hidden = true;
  viewport.appendChild(canvas);
  stack.appendChild(viewport);

  if (hasModelLayer) {
    mountModelLayer(stack); // prepended — ends up behind the viewport above
    appendModeBadge(stack);
  }

  panel.append(list, stack);
  root.appendChild(panel);

  const requestAnimationFrameFn =
    options.requestAnimationFrame ??
    globalThis.requestAnimationFrame.bind(globalThis);
  const cancelAnimationFrameFn =
    options.cancelAnimationFrame ??
    globalThis.cancelAnimationFrame.bind(globalThis);
  const resolveAnimationFramesFn =
    options.resolveAnimationFrames ?? defaultResolveAnimationFrames;
  const resolveBGBlendsFn = options.resolveBGBlends ?? defaultResolveBGBlends;
  const placeBGElementsFn = options.placeBGElements ?? defaultPlaceBGElements;
  const resolveBGCtrlStateFn =
    options.resolveBGCtrlState ?? defaultResolveBGCtrlState;
  const hasControllers = (loadedStage.bgCtrlDefs ?? []).length > 0;
  // With controllers, an anim element may be switched to any action, so
  // every action's sprites are decoded, not only the elements' own.
  const spriteRequests = collectSpriteRequests(
    elements,
    loadedStage.animations,
    hasControllers,
  );

  const animatedElementIndices = elements
    .map((element, index) => (element.type === "anim" ? index : null))
    .filter((index): index is number => index !== null);

  let selectedElementIndex: number | null = null;
  let plan: DrawCommand[] = [];
  let spriteMetaByKey = new Map<string, Sprite>();
  let pixelsByKey = new Map<string, ResolvedSpritePixels>();
  let resolvedSpriteByElementIndex = new Map<number, ResolvedFrame>();
  // Where each layer is drawn at the tick last resolved, from the module, in
  // view pixels; `null` until it has answered once (an element is then not
  // drawn), and kept as it was when a later answer fails.
  let placements: readonly BGPlacement[] | null = null;
  let animationStatusByElementIndex: ReadonlyMap<number, AnimationFrameStatus> =
    new Map();
  // The controllers' state of the tick last resolved, one entry per element;
  // `null` without controllers or when that tick's resolution failed.
  let controllerStates: readonly BGCtrlState[] | null = null;
  // The blend each drawn element has at the tick last resolved; an element
  // missing from it is drawn with `DEFAULT_BLEND`.
  let blendByElementIndex: ReadonlyMap<number, BGBlend> = new Map();
  // The elements whose blend never changes, once resolved for an action:
  // `index:action` keys.
  const settledBlendKeys = new Set<string>();
  let animClocks = initialAnimClocks();
  let previousTick = 0;
  // The controller states of the next `CONTROLLER_WINDOW_TICKS` ticks, from
  // one WASM call: that call re-parses the whole stage, so it is not made
  // at every tick. `null` until filled, and again after a Reset.
  let controllerWindow: {
    firstTick: number;
    states: BGCtrlState[][];
  } | null = null;
  let rowMainSpansByIndex = new Map<number, HTMLElement>();
  let rowStatusSpansByIndex = new Map<number, HTMLElement>();
  let playbackState: PlaybackState = INITIAL_PLAYBACK_STATE;
  let isPlaying = false;
  // Backlog item 014: which sizing this 2D stage's canvas uses. Irrelevant
  // for a 3D (hasModelLayer) stage — rebuildPlanAndDraw's own condition
  // below already forces the fixed-window path for that case regardless of
  // this value, and the toggle controlling it is never even rendered then.
  let viewMode: "overview" | "game-window" = "overview";
  let lastFrameTimestamp: number | null = null;
  let rafHandle: number | null = null;
  // Backlog item 013: the last canvas extent actually applied, so a resize
  // (and the viewport re-fit that must accompany it) only happens when the
  // newly computed extent genuinely differs from it — never on every
  // playback tick just because the bbox was recomputed again. `null` until
  // the first draw, so that first draw always counts as a change.
  let lastCanvasWidth: number | null = null;
  let lastCanvasHeight: number | null = null;

  const sffBytesNonNull = sffBytes ?? new Uint8Array();

  // The view the layers are placed on and the canvas pixels per view pixel: a
  // 2D stage is looked at through the game's 320 by 240 view, as large as its
  // localcoord asks; a 3D stage's 2D layers keep the stage's own localcoord
  // window, since its canvas shares a container with the 3D layer.
  const view = hasModelLayer
    ? { width: localCoordSize.width, height: localCoordSize.height }
    : GAME_VIEW;
  const factor = hasModelLayer ? 1 : canvasFactor(localCoordSize.width);

  // The camera the module places the layers for: the pan on x, and for a 2D
  // stage the game's starting camera (game window) or one that shows everything
  // the game's camera can reach (overview). The pan moves once per tick, as the
  // game's camera does, so a frame still inside a tick asks the module nothing.
  function currentCamera(): BGCamera {
    const panX =
      Math.floor(playbackState.elapsedTicksExact) *
      CAMERA_PAN_SPEED_PX_PER_TICK;
    if (hasModelLayer) return { x: panX, y: 0, zoom: 1 };
    if (viewMode === "game-window") {
      return gameWindowCamera(loadedStage.bgDef, panX);
    }
    return overviewCamera(loadedStage, panX);
  }

  // What the module was last asked, to not ask it again for the same tick,
  // camera and sprites (every call parses the whole stage in the module).
  let lastPlacementRequest: string | null = null;

  // Asks the module where every layer goes for the tick and camera. A failure
  // (rejection or typed error) keeps the previous answer.
  async function resolvePlacementsForCurrentTick(): Promise<void> {
    const sprites = spriteInfoByElement(
      elements,
      spriteMetaByKey,
      animationStatusByElementIndex,
      resolvedSpriteByElementIndex,
    );
    const tick = Math.floor(playbackState.elapsedTicksExact);
    const camera = currentCamera();
    const request = JSON.stringify([tick, camera, sprites]);
    if (request === lastPlacementRequest && placements !== null) return;
    try {
      const result = await placeBGElementsFn(
        loadedStage,
        tick,
        camera,
        view,
        sprites,
        options.stageBridgeOptions,
      );
      if (result.ok && result.placements.length === elements.length) {
        placements = result.placements;
        lastPlacementRequest = request;
      }
    } catch {
      // The module could not answer this tick: the last placements are kept.
    }
  }

  function rebuildPlanAndDraw(): void {
    plan = buildDrawPlan(
      elements,
      spriteMetaByKey,
      pixelsByKey,
      placements ?? [],
      factor,
      animationStatusByElementIndex,
      blendByElementIndex,
    );
    const width = view.width * factor;
    const height = view.height * factor;

    const sizeChanged =
      width !== lastCanvasWidth || height !== lastCanvasHeight;
    if (sizeChanged) {
      canvas.width = width;
      canvas.height = height;
      stack.style.aspectRatio = `${width} / ${height}`;
      lastCanvasWidth = width;
      lastCanvasHeight = height;
    }

    drawComposition(canvas, plan, selectedElementIndex, hasModelLayer);
    if (sizeChanged) resetViewportToFit(viewport);
  }

  function updateAnimRowLabels(): void {
    for (const index of animatedElementIndices) {
      const span = rowStatusSpansByIndex.get(index);
      if (!span) continue;
      const element = elements[index] as BGElement;
      const label = elementStatusLabel(
        element,
        spriteMetaByKey,
        animationStatusByElementIndex.get(index),
      );
      span.textContent = label ? ` · ${label}` : "";
    }
  }

  // Re-translates every already-rendered row's main text and status label
  // in place on a live locale change — unlike `updateAnimRowLabels` (a
  // per-tick refresh scoped to animated rows only), this covers every row,
  // since a locale change can affect any of them regardless of type.
  function refreshAllRowTexts(): void {
    elements.forEach((element, index) => {
      const mainSpan = rowMainSpansByIndex.get(index);
      if (mainSpan) mainSpan.textContent = rowSummaryText(element);
      const statusSpan = rowStatusSpansByIndex.get(index);
      if (statusSpan) {
        const label = elementStatusLabel(
          element,
          spriteMetaByKey,
          animationStatusByElementIndex.get(index),
        );
        statusSpan.textContent = label ? ` · ${label}` : "";
      }
    });
  }

  function initialAnimClocks(): Map<number, AnimClock> {
    return new Map(
      animatedElementIndices.map((index) => [
        index,
        { action: (elements[index] as BGElement).actionNumber, baseTick: 0 },
      ]),
    );
  }

  // Returns the controllers' state for `tick`, from the cached window when
  // it covers `tick`, else from a new WASM call for the window starting at
  // `tick`. A failure (rejection or typed error) or a malformed answer
  // returns `null`: this tick is drawn as a stage without controllers, and
  // nothing is cached, so the next tick tries again.
  async function resolveControllerStates(
    tick: number,
    firstStep: number,
  ): Promise<readonly BGCtrlState[] | null> {
    if (!hasControllers) return null;
    const cached = stateFromWindow(tick);
    if (cached) return cached;
    try {
      // The window starts at the first tick not yet stepped, so the ticks
      // skipped between two drawn frames have their state too.
      const ticks = Array.from(
        { length: CONTROLLER_WINDOW_TICKS },
        (_, i) => firstStep + i,
      );
      const result = await resolveBGCtrlStateFn(
        loadedStage,
        ticks,
        options.stageBridgeOptions,
      );
      if (!result.ok) return null;
      controllerWindow = { firstTick: tick, states: result.states };
      return stateFromWindow(tick);
    } catch {
      return null;
    }
  }

  function stateFromWindow(tick: number): readonly BGCtrlState[] | null {
    if (!controllerWindow) return null;
    const states = controllerWindow.states[tick - controllerWindow.firstTick];
    if (states?.length !== elements.length) return null;
    return states;
  }

  // Resolves the controller state, then every animated element that
  // actually has a matching animation block (its own, or the one a
  // controller switched it to) in one batched call (see stage's own
  // docs/wasm.md) for the tick `playbackState` is currently at. An element
  // with no matching block is never sent to the WASM bridge at all — there
  // is nothing for it to resolve, and `classifyAnimationElements` already
  // reports it as "no-animation" independent of any resolution attempt. On
  // a whole-call failure (rejection or a typed `{ok:false}`), the previous
  // resolution is left untouched (stale-but-valid) rather than crashing the
  // playback loop or flashing every animated element to "broken" for one
  // transient error.
  async function resolveAnimationStatusesForCurrentTick(): Promise<void> {
    const tick = Math.floor(playbackState.elapsedTicksExact);
    // Every tick since the last drawn one is stepped, with its own state;
    // a repeated tick (a frame rate above 60 Hz, or tick 0 again) is
    // stepped once.
    const firstStep = tick > previousTick ? previousTick + 1 : tick;
    controllerStates = await resolveControllerStates(tick, firstStep);
    // A stage with controllers whose state is unavailable this tick: its
    // elements are drawn on their own action and the persistent clocks are
    // left alone, so a controller-selected animation is not restarted by one
    // transient failure (Ikemen GO only changes an animation when a
    // controller fires, stage.go:1860-1863).
    const stateUnavailable = hasControllers && controllerStates === null;

    const actionByElementIndex = new Map<number, number>();
    const requestable: {
      index: number;
      animation: BGAnimation;
      elapsedTicks: number;
    }[] = [];
    for (const index of animatedElementIndices) {
      const element = elements[index] as BGElement;
      const action = resolveElementAction(
        element,
        controllerStates?.[index],
        loadedStage.animations,
      );
      actionByElementIndex.set(index, action);
      let clock: AnimClock = { action, baseTick: 0 };
      if (!stateUnavailable) {
        clock = animClocks.get(index) as AnimClock;
        for (let t = firstStep; t <= tick; t++) {
          // A tick outside the window (a gap wider than it) uses the drawn
          // tick's state.
          const state = (stateFromWindow(t) ?? controllerStates)?.[index];
          clock = stepAnimClock(
            clock,
            resolveElementAction(element, state, loadedStage.animations),
            state?.enabled ?? true,
            t,
            t > previousTick ? t - 1 : t,
          );
        }
        animClocks.set(index, clock);
      }
      const animation = loadedStage.animations?.[String(action)];
      if (animation !== undefined) {
        requestable.push({
          index,
          animation,
          elapsedTicks: tick - clock.baseTick,
        });
      }
    }
    if (!stateUnavailable) previousTick = tick;

    if (requestable.length > 0) {
      try {
        const result = await resolveAnimationFramesFn(
          requestable.map(({ animation, elapsedTicks }) => ({
            animation,
            elapsedTicks,
          })),
          options.stageBridgeOptions,
        );
        if (result.ok) {
          const next = new Map(resolvedSpriteByElementIndex);
          requestable.forEach((entry, i) => {
            const sprite = result.sprites[i];
            if (sprite) next.set(entry.index, sprite);
          });
          resolvedSpriteByElementIndex = next;
        }
      } catch {
        // The WASM module itself couldn't start/respond this tick — fall
        // through to classification with whatever was already resolved.
      }
    }

    animationStatusByElementIndex = classifyAnimationElements(
      elements,
      loadedStage.animations,
      resolvedSpriteByElementIndex,
      spriteMetaByKey,
      actionByElementIndex,
    );

    await resolveBlendsForCurrentTick(
      tick,
      actionByElementIndex,
      requestable.map((entry) => entry.index),
      new Map(requestable.map((entry) => [entry.index, entry.elapsedTicks])),
    );
    await resolvePlacementsForCurrentTick();
  }

  // Asks the module for the blend of every drawn layer that has none yet, and
  // again at each tick for an animated layer whose frames write a
  // transparency of their own: the others cannot change, so are asked once
  // (per action, for an animated one). A failure keeps what was resolved
  // before, as `resolveAnimationFrames` does.
  async function resolveBlendsForCurrentTick(
    tick: number,
    actionByElementIndex: ReadonlyMap<number, number>,
    animatedWithAction: readonly number[],
    elapsedByElementIndex: ReadonlyMap<number, number>,
  ): Promise<void> {
    const entries: { index: number; settledKey: string | null }[] = [];
    const requests: BGBlendRequest[] = [];
    elements.forEach((element, index) => {
      if (
        element.type !== "normal" &&
        element.type !== "parallax" &&
        element.type !== "anim"
      ) {
        return;
      }
      const action = actionByElementIndex.get(index) ?? element.actionNumber;
      const animation =
        element.type === "anim" && animatedWithAction.includes(index)
          ? (loadedStage.animations?.[String(action)] ?? null)
          : null;
      const settledKey = blendDependsOnTicks(animation)
        ? null
        : `${index}:${animation === null ? "-" : action}`;
      if (settledKey !== null && settledBlendKeys.has(settledKey)) return;
      entries.push({ index, settledKey });
      requests.push({
        element,
        animation,
        elapsedTicks: elapsedByElementIndex.get(index) ?? tick,
      });
    });
    if (requests.length === 0) return;

    try {
      const result = await resolveBGBlendsFn(
        requests,
        options.stageBridgeOptions,
      );
      if (!result.ok) return;
      const next = new Map(blendByElementIndex);
      entries.forEach((entry, i) => {
        const blend = result.blends[i];
        if (!blend) return;
        next.set(entry.index, blend);
        if (entry.settledKey !== null) settledBlendKeys.add(entry.settledKey);
      });
      blendByElementIndex = next;
    } catch {
      // The module could not answer this tick: the blends resolved before are kept.
    }
  }

  async function tick(timestamp: number): Promise<void> {
    if (!isPlaying) return;
    const deltaMs =
      lastFrameTimestamp === null ? 0 : timestamp - lastFrameTimestamp;
    lastFrameTimestamp = timestamp;
    playbackState = advancePlayback(playbackState, deltaMs);

    await redrawAtCurrentTick();

    // Re-check isPlaying: Pause may have been clicked while the await above
    // was in flight — never schedule one extra frame after pausing.
    if (isPlaying) {
      rafHandle = requestAnimationFrameFn((t) => void tick(t));
    }
  }

  async function redrawAtCurrentTick(): Promise<void> {
    await resolveAnimationStatusesForCurrentTick();
    rebuildPlanAndDraw();
    updateAnimRowLabels();
  }

  function playPauseLabel(): string {
    return isPlaying
      ? t("background.pause", "Pause")
      : t("background.play", "Play");
  }

  const playPauseButton = document.createElement("wuik-button");
  playPauseButton.setAttribute("variant", "secondary");
  playPauseButton.textContent = playPauseLabel();
  localeRefreshers.push(() => {
    playPauseButton.textContent = playPauseLabel();
  });
  playPauseButton.addEventListener("click", () => {
    isPlaying = !isPlaying;
    playPauseButton.textContent = playPauseLabel();
    if (isPlaying) {
      // Reset so a resume never counts the paused wall-clock gap as elapsed
      // playback time — the very next tick's own delta is treated as 0.
      lastFrameTimestamp = null;
      rafHandle = requestAnimationFrameFn((t) => void tick(t));
    } else if (rafHandle !== null) {
      cancelAnimationFrameFn(rafHandle);
      rafHandle = null;
    }
  });

  const resetButton = document.createElement("wuik-button");
  resetButton.setAttribute("variant", "secondary");
  resetButton.textContent = t("background.reset", "Reset");
  localeRefreshers.push(() => {
    resetButton.textContent = t("background.reset", "Reset");
  });
  resetButton.addEventListener("click", () => {
    playbackState = INITIAL_PLAYBACK_STATE;
    // The next tick while playing measures its delta from the reset, not
    // from the frame drawn before it.
    lastFrameTimestamp = null;
    animClocks = initialAnimClocks();
    previousTick = 0;
    controllerWindow = null;
    void redrawAtCurrentTick();
  });

  const unsubscribeLocale = onLocaleChange(() => {
    for (const refresh of localeRefreshers) refresh();
  });
  stopPlaybackByRoot.set(root, () => {
    isPlaying = false;
    if (rafHandle !== null) cancelAnimationFrameFn(rafHandle);
    rafHandle = null;
    disposeModelLayer();
    unsubscribeLocale();
  });

  async function finish(
    sheetResult: Awaited<ReturnType<typeof defaultLoadSpriteSheet>> | null,
    pixelResults: Awaited<ReturnType<typeof defaultResolveSpritePixels>>,
  ): Promise<void> {
    spriteMetaByKey = new Map<string, Sprite>();
    if (sheetResult?.ok) {
      for (const group of sheetResult.spriteGroups) {
        for (const sprite of group.sprites) {
          spriteMetaByKey.set(
            spriteRequestKey(sprite.group, sprite.image),
            sprite,
          );
        }
      }
    }

    pixelsByKey = new Map<string, ResolvedSpritePixels>();
    spriteRequests.forEach(([group, image], index) => {
      const result = pixelResults[index];
      if (result?.ok) {
        pixelsByKey.set(spriteRequestKey(group, image), {
          pixels: result.pixels,
          width: result.width,
          height: result.height,
        });
      }
    });

    // Resolves tick 0 so an animated element shows its first frame
    // immediately, before Play is ever clicked — matches how a static
    // element's sprite is already visible on first render.
    await resolveAnimationStatusesForCurrentTick();

    status.remove();
    const built = buildList(
      elements,
      spriteMetaByKey,
      animationStatusByElementIndex,
      (index) => {
        selectedElementIndex = index;
        highlightRow(list, index);
        drawComposition(canvas, plan, selectedElementIndex, hasModelLayer);
      },
    );
    rowMainSpansByIndex = built.mainSpansByIndex;
    rowStatusSpansByIndex = built.statusSpansByIndex;
    localeRefreshers.push(refreshAllRowTexts);
    list.appendChild(built.list);

    const controls = document.createElement("wuik-toolbar");
    controls.className = "background-preview__controls";
    controls.append(playPauseButton, resetButton);

    // Backlog item 014: the overview/game-window toggle only makes sense
    // for a 2D stage — a 3D stage's `stack` hosts its own independent 3D
    // viewport with no bounding-box concept, so the control is not rendered
    // at all (never just disabled) rather than offering a choice that can
    // never do anything for that stage.
    if (!hasModelLayer) {
      const viewModeGroup = document.createElement("wuik-radio-group");
      viewModeGroup.setAttribute("value", viewMode);
      viewModeGroup.setAttribute(
        "label",
        t("background.viewModeLabel", "View"),
      );

      const overviewOption = document.createElement("wuik-radio-option");
      overviewOption.setAttribute("value", "overview");
      overviewOption.textContent = t("background.viewModeOverview", "Overview");

      const gameWindowOption = document.createElement("wuik-radio-option");
      gameWindowOption.setAttribute("value", "game-window");
      gameWindowOption.textContent = t(
        "background.viewModeGameWindow",
        "Game window",
      );

      viewModeGroup.append(overviewOption, gameWindowOption);
      viewModeGroup.addEventListener("wuik-change", (event) => {
        const next = (event as CustomEvent<{ value: string }>).detail.value;
        if (next !== "overview" && next !== "game-window") return;
        if (next === viewMode) return;
        viewMode = next;
        void resolvePlacementsForCurrentTick().then(rebuildPlanAndDraw);
      });
      localeRefreshers.push(() => {
        viewModeGroup.setAttribute(
          "label",
          t("background.viewModeLabel", "View"),
        );
        overviewOption.textContent = t(
          "background.viewModeOverview",
          "Overview",
        );
        gameWindowOption.textContent = t(
          "background.viewModeGameWindow",
          "Game window",
        );
      });

      controls.appendChild(viewModeGroup);
    }

    list.appendChild(controls);

    canvas.hidden = false;
    // Canvas sizing (backlog item 013's overview-mode bounding box, or the
    // fixed window for a 3D stage or backlog item 014's "game window" mode)
    // and the matching viewport re-fit both happen inside rebuildPlanAndDraw
    // now, exactly the same way a playback tick triggers them.
    rebuildPlanAndDraw();
  }

  Promise.all([
    loadSpriteSheetFn(sffBytesNonNull, options.bridgeOptions),
    resolveSpritePixelsFn(
      sffBytesNonNull,
      spriteRequests,
      null,
      options.bridgeOptions,
    ),
  ])
    .then(([sheetResult, pixelResults]) => finish(sheetResult, pixelResults))
    .catch(() => {
      // The WASM module itself couldn't start (missing/not-yet-downloaded
      // assets, a network error) — a different failure mode from a
      // module-reported parse error, which `loadSpriteSheet`/
      // `resolveSpritePixels` already represent as a typed `{ok:false}`
      // result rather than a rejection. Degrade the same way a fully
      // unresolved sheet would (every reference becomes a placeholder)
      // instead of leaving the screen stuck on "Decoding sprites…" forever.
      finish(null, []);
    });
}

function buildList(
  elements: readonly BGElement[],
  spriteMetaByKey: ReadonlyMap<string, Sprite>,
  animationStatusByElementIndex: ReadonlyMap<number, AnimationFrameStatus>,
  onSelect: (index: number) => void,
): {
  list: HTMLElement;
  mainSpansByIndex: Map<number, HTMLElement>;
  statusSpansByIndex: Map<number, HTMLElement>;
} {
  const list = document.createElement("div");
  list.className = "background-preview__rows";
  const mainSpansByIndex = new Map<number, HTMLElement>();
  const statusSpansByIndex = new Map<number, HTMLElement>();

  elements.forEach((element, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "background-preview__row";
    row.dataset.elementIndex = String(index);

    const mainSpan = document.createElement("span");
    mainSpan.className = "background-preview__row-main";
    mainSpan.textContent = rowSummaryText(element);
    row.appendChild(mainSpan);
    mainSpansByIndex.set(index, mainSpan);

    const statusLabel = elementStatusLabel(
      element,
      spriteMetaByKey,
      animationStatusByElementIndex.get(index),
    );
    const statusSpan = document.createElement("span");
    statusSpan.className = "background-preview__row-status";
    statusSpan.textContent = statusLabel ? ` · ${statusLabel}` : "";
    row.appendChild(statusSpan);
    statusSpansByIndex.set(index, statusSpan);

    row.addEventListener("click", () => onSelect(index));
    list.appendChild(row);
  });

  return { list, mainSpansByIndex, statusSpansByIndex };
}

function rowSummaryText(element: BGElement): string {
  return t(
    "background.rowSummary",
    "{{name}} · {{type}} · layer {{layerNo}} · ({{startX}}, {{startY}})",
    {
      name: element.name || t("background.unnamed", "(unnamed)"),
      type: element.type,
      layerNo: String(element.layerNo),
      startX: String(element.startX),
      startY: String(element.startY),
    },
  );
}

function highlightRow(list: HTMLElement, selectedIndex: number): void {
  for (const row of list.querySelectorAll<HTMLElement>(
    ".background-preview__row",
  )) {
    if (Number(row.dataset.elementIndex) === selectedIndex) {
      row.setAttribute("aria-current", "true");
    } else {
      row.removeAttribute("aria-current");
    }
  }
}

/**
 * Calls a `<wuik-viewport>` element's `resetToFit()` if it's actually the
 * real, registered custom element — a plain jsdom `HTMLElement` (this
 * project's test environment never registers `@openkakutou/web-ui-kit`'s
 * custom elements) has no such method, so this is a silent no-op there;
 * the real behavior is verified by a real-browser runtime pass instead.
 */
function resetViewportToFit(viewport: HTMLElement): void {
  (viewport as unknown as { resetToFit?: () => void }).resetToFit?.();
}

/**
 * With a 3D model behind the canvas, a blend has nothing of its own to read
 * (the model is another element, composited by the page), so the layer is
 * drawn source-over; its mask is kept.
 * shortcut: a blended layer over a 3D stage is drawn plain; upgrade when a
 * real 3D stage has one.
 */
function withoutBlendOver3dLayer(
  command: Extract<DrawCommand, { kind: "sprite" }>,
  hasModelLayer: boolean,
): Extract<DrawCommand, { kind: "sprite" }> {
  if (!hasModelLayer) return command;
  return {
    ...command,
    blend: { ...DEFAULT_BLEND, masked: command.blend.masked },
  };
}

/**
 * Draws every command in `plan` onto `canvas`, in order (back to front —
 * `plan` is already sorted by `buildDrawPlan`), then outlines the selected
 * element's bounds on top, if any. `getContext("2d")` returning `null` (a
 * real, if rare, browser condition, and this project's jsdom environment
 * under some configurations) degrades to doing nothing rather than
 * throwing.
 */
export function defaultDrawComposition(
  canvas: HTMLCanvasElement,
  plan: DrawCommand[],
  selectedElementIndex: number | null,
  hasModelLayer = false,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  if (hasModelLayer) {
    // Backlog item 006: a 3D model layer is composited behind this canvas
    // — stay transparent instead of painting the usual opaque surface
    // fill, so it (or its own placeholder/error banner) shows through
    // wherever no 2D sprite covers a pixel.
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    const surfaceColor =
      getComputedStyle(canvas)
        .getPropertyValue("--wuik-color-surface")
        .trim() || "#e5e5e5";
    ctx.fillStyle = surfaceColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  for (const command of plan) {
    if (command.kind === "sprite") {
      drawBlendedSprite(ctx, withoutBlendOver3dLayer(command, hasModelLayer));
    } else {
      drawPlaceholder(ctx, command);
    }
  }

  const selected = plan.find((c) => c.elementIndex === selectedElementIndex);
  if (selected) drawSelectionOutline(ctx, selected);
}

function drawPlaceholder(
  ctx: CanvasRenderingContext2D,
  command: Extract<DrawCommand, { kind: "placeholder" }>,
): void {
  const danger =
    getComputedStyle(ctx.canvas)
      .getPropertyValue("--wuik-color-error")
      .trim() || "#c0392b";
  ctx.save();
  ctx.strokeStyle = danger;
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeRect(command.x, command.y, command.width, command.height);
  ctx.beginPath();
  ctx.moveTo(command.x, command.y);
  ctx.lineTo(command.x + command.width, command.y + command.height);
  ctx.moveTo(command.x + command.width, command.y);
  ctx.lineTo(command.x, command.y + command.height);
  ctx.stroke();
  ctx.restore();
}

function drawSelectionOutline(
  ctx: CanvasRenderingContext2D,
  command: DrawCommand,
): void {
  const accent =
    getComputedStyle(ctx.canvas)
      .getPropertyValue("--wuik-color-primary")
      .trim() || "#2d7dd2";
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.strokeRect(
    command.x - 1,
    command.y - 1,
    command.width + 2,
    command.height + 2,
  );
  ctx.restore();
}
