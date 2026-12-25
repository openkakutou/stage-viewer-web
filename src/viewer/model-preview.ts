// Renders an Ikemen GO 3D model-based stage's glTF model the way the game does
// (backlog items 006 and 023): through the game's own camera (model-camera.ts,
// from the stage's fields), unlit when the stage has neither light nor
// environment, lit by its `.hdr` environment otherwise, with the model's node
// animations played (model-stage-scene.ts). Every three.js
// scene/renderer/loader concern below is this module's own job.
// See .vibe/decisions/005-3d-model-preview-design.md and 012 for the design.
//
// `three` and its loaders are only ever dynamically imported from inside
// this file's default option functions, and those are only ever called
// once `modelAssets.status === "success"` — a 2D-only stage (the common
// case) never pays the cost of downloading or evaluating this module's
// heaviest dependency at all.
import type * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";
import { inLaterTask } from "../page-tasks.ts";
import type { BGCamera, StageData } from "../wasm/types.ts";
import { gameWindowCamera } from "./background-camera.ts";
import {
  stageCameraMatrix,
  stageCameraOf,
  stageViewOf,
} from "./model-camera.ts";
import {
  type GltfParserLike,
  type PreparedStageModel,
  type StageModelSource,
  prepareStageModel,
  readStageModelSource,
} from "./model-stage-scene.ts";

/** Ikemen GO steps a model 60 times a second. */
const TICKS_PER_SECOND = 60;
/** A frame after a long gap (a background tab) advances at most this much, as the 2D preview's playback does. */
const MAX_FRAME_MS = 100;

/** The minimal shape this module needs from a loaded glTF result: the scene
 * to draw and, for a real glTF, what the unlit drawing and the animations read
 * (a test double without it is drawn as it is, standing still). */
export interface LoadedModel {
  readonly scene: THREE.Object3D;
  readonly source?: StageModelSource;
}

/** What a caller can do to a mounted preview. */
export interface ModelPreviewControl {
  /** Plays the animations, 60 steps a second, or stops them. */
  setPlaying(playing: boolean): void;
  /** Plays the animations one 1/60 s step, once. */
  step(): void;
  /** How fast the animations play: 1 is 60 ticks a second, 0.5 half of it. */
  setSpeed(rate: number): void;
  /** Goes to tick `ticks` of the animations as that many steps from the first do. */
  seek(ticks: number): void;
  /** The tick the animations are at. */
  tick(): number;
  /** Calls `listener` with the tick each time it changes (a step, a seek, a reset, played ticks). */
  onTick(listener: (tick: number) => void): void;
  /** The length in ticks of the longest animation that loops for ever, or `null`. */
  loopTicks(): number | null;
  /** The animations back to their first step. */
  reset(): void;
  /** Where the camera looks from, as the preview's camera places the 2D layers: its position and zoom in view pixels. */
  setCamera(camera: BGCamera): void;
  /** Shows the model or hides it (a hidden model is not drawn; the animations go on). */
  setVisible(visible: boolean): void;
}

export interface ModelPreviewOptions {
  /** Constructs the WebGL renderer for `canvas`, or `null` if none could be created (no WebGL support, driver blocklist, etc). Defaults to a real `THREE.WebGLRenderer`; injectable for testing. */
  createRenderer?: (
    canvas: HTMLCanvasElement,
  ) => THREE.WebGLRenderer | null | Promise<THREE.WebGLRenderer | null>;
  /** Parses the stage's referenced glTF model bytes. Defaults to the real `GLTFLoader`; injectable for testing. */
  loadGLTF?: (bytes: Uint8Array) => Promise<LoadedModel>;
  /** Parses the stage's referenced `.hdr` bytes into an environment (IBL) texture, or `null` if it couldn't be built. Defaults to the real `HDRLoader` + `PMREMGenerator`; injectable for testing. */
  loadEnvironment?: (
    renderer: THREE.WebGLRenderer,
    bytes: Uint8Array,
  ) => THREE.Texture | null | Promise<THREE.Texture | null>;
  /** Schedules the next coalesced render. Defaults to the real global; injectable for deterministic testing. */
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  /** Cancels a scheduled render. Defaults to the real global; injectable for deterministic testing. */
  cancelAnimationFrame?: (handle: number) => void;
  /** Constructs the `ResizeObserver` watching the viewport's host size. Defaults to the real global (skipped entirely if unavailable); injectable for testing. */
  ResizeObserverCtor?: typeof ResizeObserver;
}

/** The bytes as the `ArrayBuffer` a loader's `.parse()` takes, copied only when they are a part of a larger one. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer;
  }
  return bytes.slice().buffer as ArrayBuffer;
}

/** Every texture the materials under `scene` read, each once: held by the material itself, or by a uniform of its own shader. */
function texturesOf(scene: THREE.Object3D): Set<THREE.Texture> {
  const textures = new Set<THREE.Texture>();
  scene.traverse((node) => {
    const material = (node as THREE.Mesh).material ?? [];
    for (const one of [material].flat()) {
      const uniforms = (one as THREE.ShaderMaterial).uniforms ?? {};
      const held = Object.values(uniforms).map((uniform) => uniform.value);
      for (const value of [...Object.values(one), ...held]) {
        if ((value as THREE.Texture | null)?.isTexture) {
          textures.add(value as THREE.Texture);
        }
      }
    }
  });
  return textures;
}

async function defaultCreateRenderer(
  canvas: HTMLCanvasElement,
): Promise<THREE.WebGLRenderer | null> {
  try {
    const THREE_ = await import("three");
    return new THREE_.WebGLRenderer({ canvas, antialias: true });
  } catch {
    return null;
  }
}

async function defaultLoadGLTF(bytes: Uint8Array): Promise<LoadedModel> {
  const { GLTFLoader } = await import(
    "three/examples/jsm/loaders/GLTFLoader.js"
  );
  const loader = new GLTFLoader();
  const buffer = toArrayBuffer(bytes);
  const gltf = await new Promise<GLTF>((resolve, reject) => {
    loader.parse(buffer, "", resolve, (err) =>
      reject(err instanceof Error ? err : new Error(String(err))),
    );
  });
  // Ikemen GO ignores the file's default scene: scene 0 is the one it draws.
  const scenes = gltf.scenes.length > 0 ? gltf.scenes : [gltf.scene];
  const source = await readStageModelSource(
    gltf.parser as unknown as GltfParserLike,
    scenes,
  );
  return { scene: scenes[0] ?? gltf.scene, source };
}

async function defaultLoadEnvironment(
  renderer: THREE.WebGLRenderer,
  bytes: Uint8Array,
): Promise<THREE.Texture | null> {
  try {
    const THREE_ = await import("three");
    const { HDRLoader } = await import(
      "three/examples/jsm/loaders/HDRLoader.js"
    );
    const buffer = toArrayBuffer(bytes);
    const loader = new HDRLoader();
    const parsed = loader.parse(buffer);
    if (!parsed) return null;

    const dataTexture = new THREE_.DataTexture(
      parsed.data,
      parsed.width,
      parsed.height,
      parsed.format,
      parsed.type,
    );
    dataTexture.mapping = THREE_.EquirectangularReflectionMapping;
    dataTexture.needsUpdate = true;

    const pmrem = new THREE_.PMREMGenerator(renderer);
    const envMap = pmrem.fromEquirectangular(dataTexture).texture;
    dataTexture.dispose();
    pmrem.dispose();
    return envMap;
  } catch {
    return null;
  }
}

function describeAssetFailure(
  resolution: Exclude<
    ModelAssetsResolution,
    { status: "none" } | { status: "success" }
  >,
): string {
  switch (resolution.status) {
    case "model-not-found":
      return t(
        "model.modelNotFound",
        'The referenced 3D model "{{referencedName}}" was not found in the loaded folder.',
        { referencedName: resolution.referencedName },
      );
    case "model-ambiguous":
      return t(
        "model.modelAmbiguous",
        'Multiple files named "{{referencedName}}" were found in the loaded folder — could not tell which one to use as the 3D model.',
        { referencedName: resolution.referencedName },
      );
    case "model-read-error":
      return t(
        "model.modelReadError",
        'The 3D model file "{{fileName}}" could not be read: {{message}}',
        { fileName: resolution.fileName, message: resolution.message },
      );
    case "environment-not-found":
      return t(
        "model.environmentNotFound",
        'The referenced lighting file "{{referencedName}}" was not found in the loaded folder.',
        { referencedName: resolution.referencedName },
      );
    case "environment-ambiguous":
      return t(
        "model.environmentAmbiguous",
        'Multiple files named "{{referencedName}}" were found in the loaded folder — could not tell which one to use for lighting.',
        { referencedName: resolution.referencedName },
      );
    case "environment-read-error":
      return t(
        "model.environmentReadError",
        'The lighting file "{{fileName}}" could not be read: {{message}}',
        { fileName: resolution.fileName, message: resolution.message },
      );
  }
}

/**
 * Overlay shown from the moment the 3D viewport mounts until its first
 * successful render (WebGL renderer creation, glTF parse, and optional
 * `.hdr` environment decode can all take a moment) — previously this file
 * showed nothing at all during that window, reading as a blank/broken
 * screen. A persistent spinner (decorative — no `label`, this container's
 * own `role="status"` is the sole accessible name) plus a text span,
 * mirroring the pattern used by the other two loading call sites.
 */
function buildLoadingBanner(): { banner: HTMLElement; text: HTMLElement } {
  const banner = document.createElement("div");
  banner.className = "model-preview__loading";
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  const spinner = document.createElement("wuik-spinner");
  spinner.setAttribute("size", "lg");
  const text = document.createElement("span");
  text.textContent = t("model.loadingPreview", "Loading 3D preview…");
  banner.append(spinner, text);
  return { banner, text };
}

function buildFailureBanner(bodyText: string): HTMLElement {
  const banner = document.createElement("div");
  banner.className = "model-preview__error";
  banner.setAttribute("role", "status");
  const heading = document.createElement("p");
  heading.className = "model-preview__error-heading";
  heading.textContent = t("model.unavailableHeading", "3D preview unavailable");
  const body = document.createElement("p");
  body.className = "model-preview__error-body";
  body.textContent = bodyText;
  banner.append(heading, body);
  return banner;
}

// Tears down a previous call's three.js setup (renderer, observers,
// listeners, pending rAF) when `renderModelPreview` is invoked again on the
// same root — same "cancel the old instance's own loop/listeners" rule
// `background-preview.ts`'s own `stopPlaybackByRoot` already established.
const stopByRoot = new WeakMap<HTMLElement, () => void>();

export function renderModelPreview(
  root: HTMLElement,
  stage: StageData | null,
  modelAssets: ModelAssetsResolution,
  options: ModelPreviewOptions = {},
): ModelPreviewControl | undefined {
  stopByRoot.get(root)?.();
  stopByRoot.delete(root);

  root.replaceChildren();

  if (stage === null || modelAssets.status === "none") {
    return;
  }

  // Live locale switching (backlog item 008): whenever a failure banner is
  // showing, `currentFailureReason` recomputes its body text (re-running
  // the same describe function, which reads the active locale itself via
  // `t()`) and the whole banner is rebuilt — cheap, since it carries no
  // state of its own, unlike the three.js setup below. Stays `null` (a
  // no-op locale change) whenever no banner is shown.
  let currentFailureReason: (() => string) | null = null;
  // Re-translates the loading overlay's text in place (unlike the failure
  // banner, which is cheap enough to just rebuild wholesale) — `isConnected`
  // is `false` once the overlay has been removed (success or superseded by
  // a failure banner), so this is a safe no-op then.
  let loadingText: HTMLElement | null = null;
  const unsubscribeLocale = onLocaleChange(() => {
    if (currentFailureReason) {
      root.replaceChildren(buildFailureBanner(currentFailureReason()));
    } else if (loadingText?.isConnected) {
      loadingText.textContent = t(
        "model.loadingPreview",
        "Loading 3D preview…",
      );
    }
  });

  if (modelAssets.status !== "success") {
    currentFailureReason = () => describeAssetFailure(modelAssets);
    root.appendChild(buildFailureBanner(currentFailureReason()));
    stopByRoot.set(root, unsubscribeLocale);
    return;
  }

  const createRendererFn = options.createRenderer ?? defaultCreateRenderer;
  const loadGLTFFn = options.loadGLTF ?? defaultLoadGLTF;
  const loadEnvironmentFn = options.loadEnvironment ?? defaultLoadEnvironment;
  const requestAnimationFrameFn =
    options.requestAnimationFrame ??
    globalThis.requestAnimationFrame.bind(globalThis);
  const cancelAnimationFrameFn =
    options.cancelAnimationFrame ??
    globalThis.cancelAnimationFrame.bind(globalThis);
  const ResizeObserverCtor =
    options.ResizeObserverCtor ??
    (typeof ResizeObserver !== "undefined" ? ResizeObserver : undefined);

  const viewport = document.createElement("div");
  viewport.className = "model-preview__viewport";
  const canvas = document.createElement("canvas");
  canvas.className = "model-preview__canvas";
  viewport.appendChild(canvas);
  root.appendChild(viewport);
  // Mounted synchronously, in the same tick as the viewport — before any
  // async WebGL/glTF/environment work starts — so there is never a blank
  // frame between "viewport appears" and "loading feedback appears".
  const loadingBanner = buildLoadingBanner();
  loadingText = loadingBanner.text;
  root.appendChild(loadingBanner.banner);

  const loadedStage = stage;
  const view = stageViewOf(loadedStage);
  // The camera is the preview's: it moves it and gives it here (`setCamera`),
  // the game's own at the round start until it does.
  let bgCamera: BGCamera = gameWindowCamera(loadedStage, 0);
  let modelVisible = true;
  let playing = false;
  let lastFrameTime: number | null = null;
  let pendingTicks = 0;
  let modelTick = 0;
  let speed = 1;
  let tickListener: ((tick: number) => void) | null = null;
  function notifyTick(): void {
    tickListener?.(modelTick);
  }

  let disposed = false;
  let rafHandle: number | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let camera: THREE.Camera | null = null;
  let scene: THREE.Scene | null = null;
  let prepared: PreparedStageModel | null = null;
  let resizeObserver: ResizeObserver | null = null;

  stopByRoot.set(root, () => {
    disposed = true;
    if (rafHandle !== null) cancelAnimationFrameFn(rafHandle);
    resizeObserver?.disconnect();
    renderer?.dispose();
    unsubscribeLocale();
  });

  /** Points the camera at where the preview's camera looks from. */
  function placeCamera(): void {
    if (!camera) return;
    const matrix = stageCameraMatrix(view, stageCameraOf(bgCamera));
    camera.projectionMatrix.fromArray(matrix);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function requestRender(): void {
    if (rafHandle !== null || !renderer || !camera || !scene) return;
    const activeRenderer = renderer;
    const activeCamera = camera;
    const activeScene = scene;
    rafHandle = requestAnimationFrameFn((timestamp) => {
      rafHandle = null;
      if (disposed) return;
      advanceAnimations(timestamp);
      placeCamera();
      applySurfaceColor(activeRenderer, canvas);
      if (modelVisible) {
        activeRenderer.render(activeScene, activeCamera);
      } else {
        activeRenderer.clear();
      }
      if (playing) requestRender();
    });
  }

  // Time-based, never one step per frame: the same rule as the 2D preview's
  // playback clock (decision 004), so the speed is right at any refresh rate.
  function advanceAnimations(timestamp: number): void {
    if (!playing || !prepared) {
      lastFrameTime = null;
      return;
    }
    const elapsed = lastFrameTime === null ? 0 : timestamp - lastFrameTime;
    lastFrameTime = timestamp;
    pendingTicks +=
      (Math.min(Math.max(elapsed, 0), MAX_FRAME_MS) / 1000) *
      TICKS_PER_SECOND *
      speed;
    let played = false;
    while (pendingTicks >= 1) {
      prepared.step();
      modelTick += 1;
      played = true;
      pendingTicks -= 1;
    }
    if (played) notifyTick();
  }

  function applySurfaceColor(
    activeRenderer: THREE.WebGLRenderer,
    surfaceCanvas: HTMLCanvasElement,
  ): void {
    // Re-read on every render, never cached from mount, so a live OS-level
    // prefers-color-scheme change is reflected immediately — same "don't
    // bake in a first-paint value" rule background-preview.ts's own
    // defaultDrawComposition already follows.
    const surfaceColor =
      getComputedStyle(surfaceCanvas)
        .getPropertyValue("--wuik-color-surface")
        .trim() || "#e5e5e5";
    try {
      activeRenderer.setClearColor(
        surfaceColor as unknown as THREE.ColorRepresentation,
      );
    } catch {
      // A CSS custom property this renderer's Color constructor can't
      // parse (e.g. unresolved under a test environment) — the previous
      // clear color stays in effect rather than throwing mid-render.
    }
  }

  const control: ModelPreviewControl = {
    setPlaying(next) {
      playing = next;
      lastFrameTime = null;
      requestRender();
    },
    step() {
      prepared?.step();
      modelTick += 1;
      notifyTick();
      requestRender();
    },
    setSpeed(rate) {
      speed = rate;
    },
    seek(ticks) {
      pendingTicks = 0;
      prepared?.seek(ticks);
      modelTick = ticks;
      notifyTick();
      requestRender();
    },
    tick: () => modelTick,
    onTick(listener) {
      tickListener = listener;
    },
    loopTicks: () => prepared?.loopTicks ?? null,
    reset() {
      pendingTicks = 0;
      prepared?.reset();
      modelTick = 0;
      notifyTick();
      requestRender();
    },
    setCamera(next) {
      bgCamera = next;
      requestRender();
    },
    setVisible(visible) {
      modelVisible = visible;
      requestRender();
    },
  };

  (async () => {
    const [rendererOutcome, gltfOutcome] = await Promise.allSettled([
      Promise.resolve(createRendererFn(canvas)),
      Promise.resolve(loadGLTFFn(modelAssets.modelBytes)),
    ]);
    if (disposed) return;

    const createdRenderer =
      rendererOutcome.status === "fulfilled" ? rendererOutcome.value : null;
    if (!createdRenderer) {
      currentFailureReason = () =>
        t(
          "model.webglUnavailable",
          "This browser or environment could not create a WebGL renderer for the 3D preview.",
        );
      root.replaceChildren(buildFailureBanner(currentFailureReason()));
      return;
    }
    renderer = createdRenderer;

    if (gltfOutcome.status === "rejected") {
      renderer.dispose();
      renderer = null;
      const gltfMessage =
        gltfOutcome.reason instanceof Error
          ? gltfOutcome.reason.message
          : String(gltfOutcome.reason);
      currentFailureReason = () =>
        t(
          "model.modelLoadError",
          "The 3D model could not be loaded: {{message}}",
          {
            message: gltfMessage,
          },
        );
      root.replaceChildren(buildFailureBanner(currentFailureReason()));
      return;
    }
    const model = gltfOutcome.value;

    const THREE_ = await import("three");
    if (disposed) return;

    scene = new THREE_.Scene();
    scene.add(model.scene);
    // The camera's matrix is the whole projection (it holds the model's
    // offset and scale), so three.js's own camera is only a holder for it.
    camera = new THREE_.Camera();
    placeCamera();

    let environment: THREE.Texture | null = null;
    if (modelAssets.environmentBytes !== null) {
      environment = await Promise.resolve(
        loadEnvironmentFn(renderer, modelAssets.environmentBytes),
      );
      if (disposed) return;
      if (environment) scene.environment = environment;
    }

    if (model.source) {
      prepared = prepareStageModel(THREE_, model.source, environment !== null);
      // The model's loop is known now: whoever shows the timeline asks again.
      notifyTick();
    }

    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));

    // The first draw would send every texture to the graphics card in one task
    // (4 s of a model's 5 on a slow machine): one a task, the page answering in
    // between.
    for (const texture of texturesOf(scene)) {
      renderer.initTexture(texture);
      await new Promise<void>((resolve) => inLaterTask(resolve));
      if (disposed || renderer === null) return;
    }

    loadingBanner.banner.remove();
    loadingText = null;

    // Warm-up render, bypassing the demand-gate below on purpose: three.js
    // compiles shaders/materials on first draw, so the first *user-
    // triggered* render must not be the one that pays that stall.
    applySurfaceColor(renderer, canvas);
    renderer.render(scene, camera);

    renderer.domElement.addEventListener("webglcontextrestored", () => {
      requestRender();
    });

    if (ResizeObserverCtor) {
      resizeObserver = new ResizeObserverCtor((entries) => {
        const entry = entries[0];
        if (!entry || !renderer) return;
        const box = entry.contentBoxSize?.[0];
        const w = box?.inlineSize ?? 0;
        const h = box?.blockSize ?? 0;
        if (w <= 0 || h <= 0) return; // guards a 0×0 first observation before layout
        renderer.setSize(w, h, false);
        requestRender();
      });
      resizeObserver.observe(viewport);
    }
  })();

  return control;
}
