import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";
import {
  type WasmBridgeOptions,
  closeStage as defaultCloseStage,
  drawStage as defaultDrawStage,
  loadSpriteSheet as defaultLoadSpriteSheet,
  openStage as defaultOpenStage,
  resolveSpritePixels as defaultResolveSpritePixels,
  setStageSprites as defaultSetStageSprites,
} from "../wasm/bridge.ts";
import type {
  BGCamera,
  BGElement,
  DrawnLayer,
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
  type DrawCommand,
  INITIAL_PLAYBACK_STATE,
  type PlaybackState,
  type ResolvedSpritePixels,
  advancePlayback,
  buildDrawPlan,
  collectSpriteRequests,
  resolveLocalCoordSize,
  spriteRequestKey,
  stepPlayback,
} from "./background-composition.ts";
import {
  type CameraPosition,
  arrowKeyStep,
  cameraRange,
  clampCamera,
  dragCamera,
  moduleCamera,
} from "./camera-state.ts";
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
import { defaultDrawComposition } from "./canvas-draw.ts";
import { type LayerList, buildLayerList } from "./layer-list.ts";
import {
  INITIAL_VISIBILITY,
  type LayerVisibility,
  isLayerVisible,
  toggleHidden,
  toggleShowAlone,
} from "./layer-visibility.ts";
import {
  type ModelPreviewControl,
  type ModelPreviewOptions,
  renderModelPreview as defaultRenderModelPreview,
} from "./model-preview.ts";
import {
  type ViewMode,
  buildModelControls,
  buildTransportControls,
  buildViewModeSelect,
} from "./preview-controls.ts";

export interface BackgroundPreviewOptions {
  /** Decodes sprite sheet metadata via the WASM bridge. Defaults to the real bridge; injectable for testing. */
  loadSpriteSheet?: typeof defaultLoadSpriteSheet;
  /** Decodes sprite pixels via the WASM bridge. Defaults to the real bridge; injectable for testing. */
  resolveSpritePixels?: typeof defaultResolveSpritePixels;
  /** Forwarded to the sprite sheet and sprite pixel WASM bridge calls; injectable for testing. */
  bridgeOptions?: WasmBridgeOptions;
  /** Forwarded to the calls that open the stage, give it its sprite table, draw it and free it; injectable for testing. */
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
  /** Where the layer list (and its decoding status) is built. Defaults to beside the stage, inside the preview. */
  layersRoot?: HTMLElement;
  /** Renders the 3D model layer. Defaults to the real renderer; injectable for testing. */
  renderModelPreview?: typeof defaultRenderModelPreview;
  /** Forwarded to the 3D model layer's own loaders/renderer construction; injectable for testing. */
  modelPreviewOptions?: ModelPreviewOptions;
}

/**
 * The shape of the box the stage is drawn in: the aspect ratio itself, and the
 * same as a number for the stylesheet, which sizes the box to the largest one
 * of that shape that fits its area (a `calc()` cannot divide two lengths).
 */
function setStackShape(
  stack: HTMLElement,
  width: number,
  height: number,
): void {
  stack.style.aspectRatio = `${width} / ${height}`;
  stack.style.setProperty("--stack-ratio", String(width / height));
}

/** The area the stage's box is sized to fit, taking all the room the controls leave. */
function areaAround(stack: HTMLElement): HTMLElement {
  const area = document.createElement("div");
  area.className = "background-preview__area";
  area.appendChild(stack);
  return area;
}

/**
 * The status text after a row's summary. An `"anim"` element is a problem when
 * the module drew its sprite as a placeholder (it is not in the sheet), or when
 * it draws nothing and the stage has no animation block for its action; every
 * other element when the sheet lacks its sprite.
 */
function elementStatusLabel(
  element: BGElement,
  spriteMetaByKey: ReadonlyMap<string, Sprite>,
  layer: DrawnLayer | undefined,
  hasOwnAnimation: boolean,
): string {
  if (element.type === "anim") {
    if (layer?.placeholder) {
      return t(
        "background.statusUnresolvedSprite",
        "resolved sprite is out of range",
      );
    }
    if (layer === undefined && !hasOwnAnimation) {
      return t("background.statusNoAnimation", "no matching animation block");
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
  options.layersRoot?.replaceChildren();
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
  // What the mounted 3D layer lets this preview do to it (play, reset, view).
  let modelControl: ModelPreviewControl | undefined;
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
    modelControl = renderModelPreviewFn(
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
    // The game looks at a model through its 320 by 240 view, whatever the
    // stage's localcoord (model-camera.ts places the model for that view).
    const stack = document.createElement("div");
    stack.className = "background-preview__stack";
    setStackShape(stack, GAME_VIEW.width, GAME_VIEW.height);
    mountModelLayer(stack);
    appendModeBadge(stack);
    const modelControls = buildModelControls(modelControl, localeRefreshers);
    const modelPanel = document.createElement("div");
    modelPanel.className = "background-preview";
    modelPanel.append(areaAround(stack), modelControls);
    root.appendChild(modelPanel);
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
  setStackShape(stack, localCoordSize.width, localCoordSize.height);

  const canvas = document.createElement("canvas");
  canvas.className = "background-preview__canvas";
  canvas.hidden = true;
  stack.appendChild(canvas);

  if (hasModelLayer) {
    mountModelLayer(stack); // prepended — ends up behind the canvas
    appendModeBadge(stack);
  }

  if (options.layersRoot) {
    options.layersRoot.appendChild(list);
    panel.append(areaAround(stack));
  } else {
    panel.append(list, areaAround(stack));
  }
  root.appendChild(panel);

  const requestAnimationFrameFn =
    options.requestAnimationFrame ??
    globalThis.requestAnimationFrame.bind(globalThis);
  const cancelAnimationFrameFn =
    options.cancelAnimationFrame ??
    globalThis.cancelAnimationFrame.bind(globalThis);
  // With a controller that switches an animation, an anim element may show
  // any action, so every action's sprites are decoded, not only the
  // elements' own.
  const hasAnimationControllers = (loadedStage.bgCtrlDefs ?? []).some((group) =>
    (group.controllers ?? []).some((controller) => controller.type === "anim"),
  );
  const spriteRequests = collectSpriteRequests(
    elements,
    loadedStage.animations,
    hasAnimationControllers,
  );

  const animatedElementIndices = elements
    .map((element, index) => (element.type === "anim" ? index : null))
    .filter((index): index is number => index !== null);

  let selectedElementIndex: number | null = null;
  let plan: DrawCommand[] = [];
  let spriteMetaByKey = new Map<string, Sprite>();
  let pixelsByKey = new Map<string, ResolvedSpritePixels>();
  // What the module said to draw at the tick last resolved: the layers back to
  // front, and the same by element index (for the list's status labels). `null`
  // until it has answered once (nothing is then drawn), and kept as it was when
  // a later answer fails.
  let layers: readonly DrawnLayer[] | null = null;
  let layerByIndex = new Map<number, DrawnLayer>();
  let layerList: LayerList | null = null;
  let visibility: LayerVisibility = INITIAL_VISIBILITY;
  // Where the user has moved the camera, in stage units from its start, always
  // inside the stage's camera bounds.
  const range = cameraRange(loadedStage);
  let cameraPosition: CameraPosition = { x: 0, y: 0 };
  let playbackState: PlaybackState = INITIAL_PLAYBACK_STATE;
  let isPlaying = false;
  // Backlog item 014: which sizing this 2D stage's canvas uses. Irrelevant
  // for a 3D (hasModelLayer) stage — rebuildPlanAndDraw's own condition
  // below already forces the fixed-window path for that case regardless of
  // this value, and the toggle controlling it is never even rendered then.
  let viewMode: ViewMode = "game-window";
  let lastFrameTimestamp: number | null = null;
  let rafHandle: number | null = null;
  // Backlog item 013: the last canvas extent actually applied, so a resize
  // only happens when the newly computed extent genuinely differs from it —
  // never on every playback tick just because the bbox was recomputed again.
  // `null` until the first draw, so that first draw always counts as a change.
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

  // The camera the module places the layers for: for a 2D stage the game's
  // starting camera moved to where the user has put it (game window) or one
  // that shows everything the game's camera can reach (overview). A 3D stage's
  // 2D layers stay on the origin: its model has a camera of its own.
  function currentCamera(): BGCamera {
    if (hasModelLayer) return { x: 0, y: 0, zoom: 1 };
    if (viewMode === "game-window") {
      return moduleCamera(loadedStage, cameraPosition);
    }
    return overviewCamera(loadedStage, 0);
  }

  // The stage is given to the module once, at the first placement, and freed
  // when the preview ends or another stage replaces it (see `stopPreview`).
  // `closed` is set first so a stage still being opened when that happens is
  // freed as soon as the module answers.
  let stageHandle: number | null = null;
  let openingStage: Promise<number | null> | null = null;
  let closed = false;

  async function openedStageHandle(): Promise<number | null> {
    if (closed) return null;
    if (stageHandle !== null) return stageHandle;
    if (openingStage === null) {
      openingStage = openStageInModule();
    }
    return openingStage;
  }

  async function openStageInModule(): Promise<number | null> {
    try {
      const result = await defaultOpenStage(
        loadedStage,
        options.stageBridgeOptions,
      );
      if (!result.ok) {
        openingStage = null;
        return null;
      }
      if (closed) {
        await closeHandle(result.handle);
        return null;
      }
      // The sheet's table tells the module which sprites exist, so a layer
      // whose sprite is missing comes back a placeholder.
      const table = await defaultSetStageSprites(
        result.handle,
        [...spriteMetaByKey.values()],
        options.stageBridgeOptions,
      );
      if (!table.ok) {
        openingStage = null;
        await closeHandle(result.handle);
        return null;
      }
      if (closed) {
        await closeHandle(result.handle);
        return null;
      }
      stageHandle = result.handle;
      return result.handle;
    } catch {
      openingStage = null;
      return null;
    }
  }

  async function closeHandle(handle: number): Promise<void> {
    try {
      await defaultCloseStage(handle, options.stageBridgeOptions);
    } catch {
      // The module could not free it: nothing more can be done for this handle.
    }
  }

  // Asks the module for everything to draw at the tick and camera, in one
  // call: the layers back to front with their sprite, place and blend. A
  // failure (rejection or typed error) keeps the previous answer.
  async function resolveLayersForCurrentTick(): Promise<void> {
    const handle = await openedStageHandle();
    if (handle === null) return;
    try {
      const result = await defaultDrawStage(
        handle,
        Math.floor(playbackState.elapsedTicksExact),
        currentCamera(),
        view,
        options.stageBridgeOptions,
      );
      if (result.ok) {
        layers = result.layers;
        layerByIndex = new Map(
          result.layers.map((layer) => [layer.index, layer]),
        );
      }
    } catch {
      // The module could not answer this tick: the last layers are kept.
    }
  }

  function statusLabelFor(index: number): string {
    const element = elements[index] as BGElement;
    return elementStatusLabel(
      element,
      spriteMetaByKey,
      layerByIndex.get(index),
      loadedStage.animations?.[String(element.actionNumber)] !== undefined,
    );
  }

  function rebuildPlanAndDraw(): void {
    const visibleLayers = (layers ?? []).filter((layer) =>
      isLayerVisible(visibility, layer.index),
    );
    plan = buildDrawPlan(visibleLayers, pixelsByKey, factor);
    const width = view.width * factor;
    const height = view.height * factor;

    const sizeChanged =
      width !== lastCanvasWidth || height !== lastCanvasHeight;
    if (sizeChanged) {
      canvas.width = width;
      canvas.height = height;
      setStackShape(stack, width, height);
      lastCanvasWidth = width;
      lastCanvasHeight = height;
    }

    drawComposition(canvas, plan, selectedElementIndex, hasModelLayer);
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
    await resolveLayersForCurrentTick();
    rebuildPlanAndDraw();
    layerList?.refreshStatuses(animatedElementIndices);
  }

  const transport = buildTransportControls(
    {
      onTogglePlay: () => {
        isPlaying = !isPlaying;
        modelControl?.setPlaying(isPlaying);
        transport.showPlaying(isPlaying);
        if (isPlaying) {
          // Reset so a resume never counts the paused wall-clock gap as elapsed
          // playback time — the very next tick's own delta is treated as 0.
          lastFrameTimestamp = null;
          rafHandle = requestAnimationFrameFn((t) => void tick(t));
        } else if (rafHandle !== null) {
          cancelAnimationFrameFn(rafHandle);
          rafHandle = null;
        }
      },
      onStep: () => {
        playbackState = stepPlayback(playbackState);
        modelControl?.step();
        void redrawAtCurrentTick();
      },
      onReset: () => {
        playbackState = INITIAL_PLAYBACK_STATE;
        cameraPosition = { x: 0, y: 0 };
        modelControl?.reset();
        // The next tick while playing measures its delta from the reset, not
        // from the frame drawn before it.
        lastFrameTimestamp = null;
        void redrawAtCurrentTick();
      },
    },
    localeRefreshers,
  );

  // Redraws arrive in the order the camera moved: a drag asks the module once
  // per pointer move, and a slower answer must not overwrite a newer one.
  let redrawQueue: Promise<void> = Promise.resolve();
  function moveCameraTo(next: CameraPosition): void {
    cameraPosition = clampCamera(next, range);
    redrawQueue = redrawQueue.then(redrawAtCurrentTick);
  }

  // The camera is moved by dragging the stage or with the arrow keys while it
  // has the focus; only a 2D stage in the game window has a camera to move
  // (the overview shows everything, a 3D stage's model has its own camera).
  function cameraIsMovable(): boolean {
    return !hasModelLayer && viewMode === "game-window";
  }

  function showMovable(): void {
    stack.classList.toggle(
      "background-preview__stack--movable",
      cameraIsMovable(),
    );
  }
  showMovable();

  if (!hasModelLayer) {
    stack.tabIndex = 0;
    stack.setAttribute("role", "group");
    stack.setAttribute(
      "aria-label",
      t(
        "background.stageLabel",
        "Stage: drag it or use the arrow keys to move the camera",
      ),
    );
    localeRefreshers.push(() => {
      stack.setAttribute(
        "aria-label",
        t(
          "background.stageLabel",
          "Stage: drag it or use the arrow keys to move the camera",
        ),
      );
    });

    stack.addEventListener("keydown", (event) => {
      if (!cameraIsMovable()) return;
      const step = arrowKeyStep(event.key);
      if (step === null) return;
      event.preventDefault();
      moveCameraTo({
        x: cameraPosition.x + step.x,
        y: cameraPosition.y + step.y,
      });
    });

    let drag: {
      clientX: number;
      clientY: number;
      from: CameraPosition;
    } | null = null;
    canvas.addEventListener("pointerdown", (event) => {
      if (!cameraIsMovable()) return;
      drag = {
        clientX: event.clientX,
        clientY: event.clientY,
        from: cameraPosition,
      };
      const pointerId = (event as PointerEvent).pointerId;
      if (pointerId !== undefined) canvas.setPointerCapture?.(pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (drag === null) return;
      const width = canvas.getBoundingClientRect().width;
      if (width <= 0) return;
      // Screen pixels to a stage unit: the view is GAME_VIEW.width pixels
      // across the canvas, and a stage unit is `localScale` view pixels; y
      // moves by the zoom as well, as `moduleCamera` scales it.
      const localScale = GAME_VIEW.width / localCoordSize.width;
      const screenPerUnit = (width / GAME_VIEW.width) * localScale;
      const zoom = gameWindowCamera(loadedStage, 0).zoom;
      moveCameraTo(
        dragCamera(
          drag.from,
          {
            dx: event.clientX - drag.clientX,
            dy: event.clientY - drag.clientY,
          },
          { x: screenPerUnit, y: screenPerUnit * zoom },
          range,
        ),
      );
    });
    const endDrag = (): void => {
      drag = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
  }

  const unsubscribeLocale = onLocaleChange(() => {
    for (const refresh of localeRefreshers) refresh();
  });
  stopPlaybackByRoot.set(root, () => {
    isPlaying = false;
    if (rafHandle !== null) cancelAnimationFrameFn(rafHandle);
    rafHandle = null;
    disposeModelLayer();
    unsubscribeLocale();
    closed = true;
    if (stageHandle !== null) {
      void closeHandle(stageHandle);
      stageHandle = null;
    }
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
    await resolveLayersForCurrentTick();

    status.remove();
    layerList = buildLayerList({
      elements,
      statusLabelOf: statusLabelFor,
      onSelect: (index) => {
        selectedElementIndex = index;
        layerList?.setSelected(index);
        drawComposition(canvas, plan, selectedElementIndex, hasModelLayer);
      },
      onToggleHidden: (index) => {
        visibility = toggleHidden(visibility, index);
        layerList?.showVisibility(visibility);
        rebuildPlanAndDraw();
      },
      onToggleAlone: (index) => {
        visibility = toggleShowAlone(visibility, index);
        layerList?.showVisibility(visibility);
        rebuildPlanAndDraw();
      },
    });
    localeRefreshers.push(() => layerList?.retranslate());
    list.appendChild(layerList.element);

    const controls = transport.element;
    // Backlog item 014: the overview/game-window toggle only makes sense
    // for a 2D stage — a 3D stage's `stack` hosts its own independent 3D
    // viewport with no bounding-box concept, so the control is not rendered
    // at all (never just disabled) rather than offering a choice that can
    // never do anything for that stage.
    if (!hasModelLayer) {
      const viewModeSelect = buildViewModeSelect(
        viewMode,
        (next) => {
          if (next === viewMode) return;
          viewMode = next;
          showMovable();
          void resolveLayersForCurrentTick().then(rebuildPlanAndDraw);
        },
        localeRefreshers,
      );

      controls.appendChild(viewModeSelect);
    }

    panel.appendChild(controls);

    canvas.hidden = false;
    // Canvas sizing (backlog item 013's overview-mode bounding box, or the
    // fixed window for a 3D stage or backlog item 014's "game window" mode)
    // happens inside rebuildPlanAndDraw, exactly the same way a playback tick
    // triggers it.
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
