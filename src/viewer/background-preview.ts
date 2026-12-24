import type { ShortcutManager } from "@openkakutou/web-ui-kit";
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
  BGElement,
  DrawnLayer,
  Sprite,
  StageData,
} from "../wasm/types.ts";
import { GAME_VIEW, canvasFactor } from "./background-camera.ts";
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
  bindCameraInput,
  createCameraController,
} from "./camera-controller.ts";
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
  MODEL_LAYER,
  isLayerVisible,
  toggleHidden,
  toggleShowAlone,
} from "./layer-visibility.ts";
import { START_DISTANCE, maxFightersDistance } from "./match-zoom.ts";
import {
  type ModelPreviewControl,
  type ModelPreviewOptions,
  renderModelPreview as defaultRenderModelPreview,
} from "./model-preview.ts";
import {
  DISTANCE_STEPS,
  buildDistanceControl,
  buildSpeedSelect,
  buildTransportControls,
  buildViewModeSelect,
} from "./preview-controls.ts";
import { type Timeline, buildTimeline } from "./timeline-view.ts";
import { stageLoopTicks } from "./timeline.ts";

/** What the keyboard shortcuts do to a mounted preview: what its buttons and sliders do. */
export interface PreviewActions {
  togglePlay(): void;
  step(): void;
  /** One tick back (the timeline's jump), never before tick 0. */
  stepBack(): void;
  reset(): void;
  /** The fighters closer: a stage that zooms goes 5% of the slider towards "Close". */
  zoomIn(): void;
  /** The fighters farther. */
  zoomOut(): void;
}

export interface BackgroundPreviewOptions {
  /** Where the keys of Play, Step and Reset come from, to show them on the buttons; none shows none. */
  shortcutManager?: ShortcutManager;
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
): PreviewActions | undefined {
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
    badge.textContent = t("background.modeBadge3D", "3D preview");
    localeRefreshers.push(() => {
      badge.textContent = t("background.modeBadge3D", "3D preview");
    });
    container.appendChild(badge);
  }

  // The camera of the preview, for both kinds of stage: where the layers and
  // the model are placed. Whatever draws again after it moved is set below.
  let onCameraChange: () => void = () => {};
  const camera = createCameraController(loadedStage, () => onCameraChange());
  let visibility: LayerVisibility = INITIAL_VISIBILITY;

  /** The loop of the stage now: its animations', its controller groups' and, once it has loaded, its model's. */
  function loopNow(): number | null {
    return stageLoopTicks(loadedStage, modelControl?.loopTicks() ?? null);
  }

  /** The timeline under the stage; `onSeek` takes the preview to the tick asked for. */
  function buildStageTimeline(onSeek: (tick: number) => void): {
    timeline: Timeline;
    /** Shows `tick`, and the loop if it has changed (a model's is known once loaded). */
    show: (tick: number) => void;
  } {
    let shownLoop = loopNow();
    const timeline = buildTimeline(
      { loop: shownLoop, groups: loadedStage.bgCtrlDefs ?? [], onSeek },
      localeRefreshers,
    );
    return {
      timeline,
      show(tick) {
        const loop = loopNow();
        if (loop !== shownLoop) {
          shownLoop = loop;
          timeline.setLoop(loop);
        }
        timeline.setTick(tick);
      },
    };
  }

  function showMovable(stack: HTMLElement): void {
    stack.classList.toggle(
      "background-preview__stack--movable",
      camera.movable(),
    );
  }

  /** What the model shows of the preview's state: its camera and whether it is shown. */
  function showStateOnModel(): void {
    modelControl?.setCamera(camera.camera());
    modelControl?.setVisible(isLayerVisible(visibility, MODEL_LAYER));
  }

  // The fighters' distance slider reads from close (0) to far (DISTANCE_STEPS)
  // over the distances the zoom answers to; it opens where the fighters are at
  // the round start.
  const farthest = maxFightersDistance(loadedStage);
  function stepOfDistance(distance: number): number {
    if (farthest <= 0) return 0;
    return Math.round(Math.min(1, distance / farthest) * DISTANCE_STEPS);
  }

  // How fast it plays: the playback clock's multiplier.
  let speed = 1;
  // A zoom key moves the slider by 5% of its length.
  const ZOOM_KEY_STEPS = DISTANCE_STEPS / 20;
  let syncStageControls: () => void = () => {};

  /** Moves the fighters' distance by `direction` (1 farther, -1 closer) times 5% of the slider: the zoom keys. */
  function zoomBy(direction: 1 | -1): void {
    if (!camera.zoomEnabled() || farthest <= 0) return;
    if (camera.viewMode() !== "game-window") return;
    const at = stepOfDistance(camera.fightersDistance() ?? START_DISTANCE);
    const next = Math.min(
      DISTANCE_STEPS,
      Math.max(0, at + direction * ZOOM_KEY_STEPS),
    );
    camera.setFightersDistance((farthest * next) / DISTANCE_STEPS);
    syncStageControls();
  }

  /** The speed, the view choice and, for a stage that zooms, the fighters' distance: appended to `controls`. Returns what puts them back in line with the camera. */
  function appendCameraControls(controls: HTMLElement): () => void {
    controls.appendChild(
      buildSpeedSelect(
        1,
        (next) => {
          speed = next;
          modelControl?.setSpeed(next);
        },
        localeRefreshers,
      ),
    );
    const viewModeSelect = buildViewModeSelect(
      camera.viewMode(),
      (next) => {
        if (next === camera.viewMode()) return;
        camera.setViewMode(next);
        syncCameraControls();
      },
      localeRefreshers,
    );
    controls.appendChild(viewModeSelect);
    const distance = buildDistanceControl(
      stepOfDistance(START_DISTANCE),
      (step) => (farthest * step) / DISTANCE_STEPS,
      (step) => camera.setFightersDistance((farthest * step) / DISTANCE_STEPS),
      localeRefreshers,
    );
    const hasDistance = camera.zoomEnabled() && farthest > 0;
    if (hasDistance) controls.appendChild(distance.element);

    function syncCameraControls(): void {
      distance.setVisible(camera.viewMode() === "game-window");
    }
    syncCameraControls();
    syncStageControls = () => {
      const at = camera.fightersDistance() ?? START_DISTANCE;
      distance.setStep(stepOfDistance(at));
      viewModeSelect.setAttribute("value", camera.viewMode());
    };
    return syncStageControls;
  }

  const elements = loadedStage.elements ?? [];
  if (elements.length === 0) {
    if (!hasModelLayer) {
      const empty = document.createElement("wuik-empty-state");
      empty.className = "background-preview__empty";
      empty.setAttribute(
        "description",
        t("background.noElements", "No BG elements configured."),
      );
      root.appendChild(empty);
      const unsubscribeLocale = onLocaleChange(() => {
        empty.setAttribute(
          "description",
          t("background.noElements", "No BG elements configured."),
        );
      });
      stopPlaybackByRoot.set(root, unsubscribeLocale);
      return;
    }
    // A model-based stage can legitimately have zero 2D BG elements — the
    // 3D model *is* the background. Skip straight to the 3D-only layer,
    // none of the 2D canvas/playback machinery below applies.
    // The game looks at a model through its 320 by 240 view, whatever the
    // stage's localcoord (model-camera.ts places the model for that view).
    const stack = document.createElement("div");
    stack.className = "background-preview__stack";
    setStackShape(stack, GAME_VIEW.width, GAME_VIEW.height);
    mountModelLayer(stack);
    appendModeBadge(stack);
    onCameraChange = () => {
      showMovable(stack);
      showStateOnModel();
    };
    showStateOnModel();
    showMovable(stack);
    localeRefreshers.push(
      bindCameraInput(stack, stack, camera, localCoordSize.width),
    );

    const modelList = document.createElement("div");
    modelList.className = "background-preview__list";
    const modelRows = buildLayerList({
      elements: [],
      hasModel: true,
      statusLabelOf: () => "",
      onSelect: (index) => modelRows.setSelected(index),
      onToggleHidden: (index) => {
        visibility = toggleHidden(visibility, index);
        modelRows.showVisibility(visibility);
        showStateOnModel();
      },
      onToggleAlone: (index) => {
        visibility = toggleShowAlone(visibility, index);
        modelRows.showVisibility(visibility);
        showStateOnModel();
      },
    });
    localeRefreshers.push(() => modelRows.retranslate());
    modelList.appendChild(modelRows.element);

    const modelTimeline = buildStageTimeline((tick) =>
      modelControl?.seek(tick),
    );
    modelControl?.onTick((tick) => modelTimeline.show(tick));

    let modelPlaying = false;
    const togglePlayingModel = (): void => {
      modelPlaying = !modelPlaying;
      modelControl?.setPlaying(modelPlaying);
      modelTransport.showPlaying(modelPlaying);
    };
    const resetModel = (): void => {
      camera.reset();
      modelControl?.reset();
      syncCameraControls();
    };
    const modelTransport = buildTransportControls(
      {
        onTogglePlay: togglePlayingModel,
        onStep: () => modelControl?.step(),
        onReset: resetModel,
      },
      localeRefreshers,
      options.shortcutManager,
    );
    const syncCameraControls = appendCameraControls(modelTransport.element);

    const modelPanel = document.createElement("div");
    modelPanel.className = "background-preview";
    if (options.layersRoot) {
      options.layersRoot.appendChild(modelList);
      modelPanel.append(
        areaAround(stack),
        modelTimeline.timeline.element,
        modelTransport.element,
      );
    } else {
      modelPanel.append(
        modelList,
        areaAround(stack),
        modelTimeline.timeline.element,
        modelTransport.element,
      );
    }
    root.appendChild(modelPanel);
    const unsubscribeLocale = onLocaleChange(() => {
      for (const refresh of localeRefreshers) refresh();
    });
    stopPlaybackByRoot.set(root, () => {
      disposeModelLayer();
      unsubscribeLocale();
      modelTransport.dispose();
    });
    return {
      togglePlay: togglePlayingModel,
      step: () => modelControl?.step(),
      stepBack: () => {
        if (modelControl)
          modelControl.seek(Math.max(0, modelControl.tick() - 1));
      },
      reset: resetModel,
      zoomIn: () => zoomBy(-1),
      zoomOut: () => zoomBy(1),
    };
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
  if (hasModelLayer) {
    setStackShape(stack, GAME_VIEW.width, GAME_VIEW.height);
  } else {
    setStackShape(stack, localCoordSize.width, localCoordSize.height);
  }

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
  let playbackState: PlaybackState = INITIAL_PLAYBACK_STATE;
  let isPlaying = false;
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
  // stage is looked at through the game's 320 by 240 view, as large as its
  // localcoord asks. A 3D stage's 2D layers are placed for the same camera as
  // its model, which the game draws in that view too.
  const view = GAME_VIEW;
  const factor = canvasFactor(localCoordSize.width);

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
        camera.camera(),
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
    playbackState = advancePlayback(playbackState, deltaMs, speed);

    await redrawAtCurrentTick();

    // Re-check isPlaying: Pause may have been clicked while the await above
    // was in flight — never schedule one extra frame after pausing.
    if (isPlaying) {
      rafHandle = requestAnimationFrameFn((t) => void tick(t));
    }
  }

  // The timeline under the stage, built with the layer list once the sprites
  // are decoded.
  let showTimeline: (tick: number) => void = () => {};

  async function redrawAtCurrentTick(): Promise<void> {
    await resolveLayersForCurrentTick();
    rebuildPlanAndDraw();
    layerList?.refreshStatuses(animatedElementIndices);
    showTimeline(Math.floor(playbackState.elapsedTicksExact));
  }

  // Redraws arrive in the order things moved, and a burst of moves (a drag of
  // the camera, of the timeline) is answered by one draw for the last: a slower
  // answer must not overwrite a newer one, and each draw is a call to the module.
  let redrawQueue: Promise<void> = Promise.resolve();
  let redrawQueued = false;
  function queueRedraw(): void {
    if (redrawQueued) return;
    redrawQueued = true;
    redrawQueue = redrawQueue.then(async () => {
      redrawQueued = false;
      await redrawAtCurrentTick();
    });
  }

  /** The timeline's jump: the playback goes to the tick (playing, it goes on from there), the model with it. */
  function seekTo(tick: number): void {
    playbackState = { elapsedTicksExact: tick };
    lastFrameTimestamp = null;
    modelControl?.seek(tick);
    showTimeline(tick);
    queueRedraw();
  }

  let syncCameraControls: () => void = () => {};
  function togglePlay(): void {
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
  }

  function stepOnce(): void {
    playbackState = stepPlayback(playbackState);
    modelControl?.step();
    void redrawAtCurrentTick();
  }

  function resetPlayback(): void {
    playbackState = INITIAL_PLAYBACK_STATE;
    modelControl?.reset();
    // The next tick while playing measures its delta from the reset, not
    // from the frame drawn before it.
    lastFrameTimestamp = null;
    // Puts the camera back too, which draws again.
    camera.reset();
    syncCameraControls();
  }

  const transport = buildTransportControls(
    { onTogglePlay: togglePlay, onStep: stepOnce, onReset: resetPlayback },
    localeRefreshers,
    options.shortcutManager,
  );

  onCameraChange = () => {
    showMovable(stack);
    modelControl?.setCamera(camera.camera());
    queueRedraw();
  };
  modelControl?.setCamera(camera.camera());
  showMovable(stack);

  // The camera is moved by dragging the stage (a 3D stage's too: the 2D layers
  // lie over its model) or with the arrow keys while it has the focus; only the
  // game window has a camera to move, the overview shows everything.
  localeRefreshers.push(
    bindCameraInput(stack, canvas, camera, localCoordSize.width),
  );

  const unsubscribeLocale = onLocaleChange(() => {
    for (const refresh of localeRefreshers) refresh();
  });
  stopPlaybackByRoot.set(root, () => {
    isPlaying = false;
    if (rafHandle !== null) cancelAnimationFrameFn(rafHandle);
    rafHandle = null;
    disposeModelLayer();
    unsubscribeLocale();
    transport.dispose();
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
      hasModel: hasModelLayer,
      statusLabelOf: statusLabelFor,
      onSelect: (index) => {
        // The model has no outline: selecting its row only marks the row.
        selectedElementIndex = index === MODEL_LAYER ? null : index;
        layerList?.setSelected(index);
        drawComposition(canvas, plan, selectedElementIndex, hasModelLayer);
      },
      onToggleHidden: (index) => {
        visibility = toggleHidden(visibility, index);
        layerList?.showVisibility(visibility);
        modelControl?.setVisible(isLayerVisible(visibility, MODEL_LAYER));
        rebuildPlanAndDraw();
      },
      onToggleAlone: (index) => {
        visibility = toggleShowAlone(visibility, index);
        layerList?.showVisibility(visibility);
        modelControl?.setVisible(isLayerVisible(visibility, MODEL_LAYER));
        rebuildPlanAndDraw();
      },
    });
    localeRefreshers.push(() => layerList?.retranslate());
    list.appendChild(layerList.element);

    const controls = transport.element;
    syncCameraControls = appendCameraControls(controls);

    const built = buildStageTimeline(seekTo);
    showTimeline = built.show;
    // A 3D stage's model tells when it has loaded, and with it its loop.
    modelControl?.onTick(() =>
      showTimeline(Math.floor(playbackState.elapsedTicksExact)),
    );
    panel.append(built.timeline.element, controls);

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

  return {
    togglePlay,
    step: stepOnce,
    stepBack: () =>
      seekTo(Math.max(0, Math.floor(playbackState.elapsedTicksExact) - 1)),
    reset: resetPlayback,
    zoomIn: () => zoomBy(-1),
    zoomOut: () => zoomBy(1),
  };
}
