// Bridge to the `stage` WASM module: loads `wasm_exec.js`, instantiates
// `stage.wasm`, and exposes a typed wrapper around the global
// `OpenKakutouStage.load` call. Mirrors `character-viewer-web`'s own
// `src/wasm/bridge.ts` loading strategy exactly (injectable fetch,
// `Function`-executed `wasm_exec.js`, unawaited `go.run`) — see that
// repo's `.vibe/decisions/002-wasm-bridge-loading-and-result-shape.md` for
// the rationale, and `stage`'s own `docs/wasm.md` for this module's JS
// contract (`{ stage, error }`; this app is read-only, so
// `OpenKakutouStage.save` is never called here). The same module also
// lists and decodes a stage's `.sff` sprite sheet (`loadSpriteSheet`,
// `resolveSprites`), so there is a single bridge and a single instantiation.
//
// An export that hits an internal error can answer `null` instead of
// its `{..., error}` object (stage backlog 042): every wrapper below turns
// that into its usual typed error result rather than a TypeError.
import type {
  BGAnimation,
  BGBlend,
  BGCamera,
  BGCtrlState,
  BGElement,
  BGPlacement,
  BGSpriteInfo,
  BGView,
  ResolvedFrame,
  SpriteGroup,
  StageData,
  StageResult,
} from "./types.ts";

const DEFAULT_WASM_EXEC_URL = "./wasm/wasm_exec.js";
const DEFAULT_WASM_BINARY_URL = "./wasm/stage.wasm";

/** The `Go` runtime instance `wasm_exec.js` (via `new globalThis.Go()`) produces. */
interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

/** The `{stage, error}` shape returned synchronously by `OpenKakutouStage.load`. */
interface RawLoadResult {
  stage: string | null;
  error: string | null;
}

/** One `{ animation, elapsedTicks }` request to `OpenKakutouStage.resolveAnimationFrames`. */
export interface AnimationFrameRequest {
  /** `null` (no matching `[Begin Action N]` block, or none requested) resolves to the blank sentinel. */
  animation: BGAnimation | null;
  elapsedTicks: number;
}

/** The `{sprites, error}` shape returned synchronously by `OpenKakutouStage.resolveAnimationFrames`. */
interface RawResolveAnimationFramesResult {
  sprites: ResolvedFrame[] | null;
  error: string | null;
}

/** One `{ element, animation, elapsedTicks }` request to `OpenKakutouStage.resolveBGBlends`. */
export interface BGBlendRequest {
  element: BGElement;
  /** The element's action, or `null` for a layer that shows one sprite. */
  animation: BGAnimation | null;
  elapsedTicks: number;
}

/** The `{blends, error}` shape returned synchronously by `OpenKakutouStage.resolveBGBlends`. */
interface RawResolveBGBlendsResult {
  blends: BGBlend[] | null;
  error: string | null;
}

/** The `{states, error}` shape returned synchronously by `OpenKakutouStage.resolveBGCtrlState`. */
interface RawResolveBGCtrlStateResult {
  states: BGCtrlState[][] | null;
  error: string | null;
}

/** The `{placements, error}` shape returned synchronously by `OpenKakutouStage.placeBGElements`. */
interface RawPlaceBGElementsResult {
  placements: BGPlacement[] | null;
  error: string | null;
}

/** The `{handle, error}` shape returned synchronously by `OpenKakutouStage.openStage`. */
interface RawOpenStageResult {
  handle: number | null;
  error: string | null;
}

/** The `{placementsJSON, error}` shape returned synchronously by `OpenKakutouStage.placeBGElementsOf`. */
interface RawPlaceBGElementsOfResult {
  placementsJSON: string | null;
  error: string | null;
}

/** The `{error}` shape returned synchronously by `OpenKakutouStage.closeStage`. */
interface RawCloseStageResult {
  error: string | null;
}

/** The `{spriteGroups, error}` shape returned synchronously by `OpenKakutouStage.loadSpriteSheet`. */
interface RawLoadSpriteSheetResult {
  spriteGroups: string | null;
  error: string | null;
}

/** The `{pixels, width, height, error}` shape returned per request by `OpenKakutouStage.resolveSprites`. */
interface RawSpriteResult {
  pixels: Uint8Array | null;
  width: number;
  height: number;
  error: string | null;
}

// Every export may answer `null` after a recovered internal error.
interface OpenKakutouStageGlobal {
  load(defBytes: Uint8Array): RawLoadResult | null;
  loadSpriteSheet(sffBytes: Uint8Array): RawLoadSpriteSheetResult | null;
  resolveSprites(
    sffBytes: Uint8Array,
    requests: readonly (readonly [number, number])[],
    overrideBytes: Uint8Array | null,
  ): RawSpriteResult[] | null;
  resolveBGCtrlState(requestJSON: string): RawResolveBGCtrlStateResult | null;
  resolveBGBlends(requestsJSON: string): RawResolveBGBlendsResult | null;
  placeBGElements(requestJSON: string): RawPlaceBGElementsResult | null;
  openStage(stageJSON: string): RawOpenStageResult | null;
  placeBGElementsOf(
    handle: number,
    requestJSON: string,
    sprites: Int32Array,
  ): RawPlaceBGElementsOfResult | null;
  closeStage(handle: number): RawCloseStageResult | null;
  resolveAnimationFrames(
    requestsJSON: string,
  ): RawResolveAnimationFramesResult | null;
}

/** The error text for an export that answered `null`. */
function noResultError(exportName: string): string {
  return `OpenKakutouStage.${exportName} returned nothing (internal error in the module)`;
}

/**
 * Result of the typed `resolveAnimationFrames` wrapper, mirroring
 * `StageResult`'s own discriminated-union shape.
 */
export type ResolveAnimationFramesResult =
  | { ok: true; sprites: ResolvedFrame[] }
  | { ok: false; error: string };

/** Result of the typed `resolveBGCtrlState` wrapper: one `BGCtrlState[]` per requested tick. */
export type ResolveBGCtrlStateResult =
  | { ok: true; states: BGCtrlState[][] }
  | { ok: false; error: string };

/** Result of the typed `resolveBGBlends` wrapper: one `BGBlend` per request, in order. */
export type ResolveBGBlendsResult =
  | { ok: true; blends: BGBlend[] }
  | { ok: false; error: string };

/** Result of the typed `placeBGElements` wrapper: one `BGPlacement` per element, in element order. */
export type PlaceBGElementsResult =
  | { ok: true; placements: BGPlacement[] }
  | { ok: false; error: string };

/** Result of the typed `openStage` wrapper: the handle the module keeps the stage under. */
export type OpenStageResult =
  | { ok: true; handle: number }
  | { ok: false; error: string };

/** Result of the typed `closeStage` wrapper. */
export type CloseStageResult = { ok: true } | { ok: false; error: string };

export interface WasmBridgeOptions {
  /** Fetches `wasm_exec.js`'s source text. Defaults to `fetch(DEFAULT_WASM_EXEC_URL)`. */
  fetchWasmExecSource?: () => Promise<string>;
  /** Fetches `stage.wasm`'s raw bytes. Defaults to `fetch(DEFAULT_WASM_BINARY_URL)`. */
  fetchWasmBytes?: () => Promise<Uint8Array>;
}

async function defaultFetchWasmExecSource(): Promise<string> {
  const response = await fetch(DEFAULT_WASM_EXEC_URL);
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${DEFAULT_WASM_EXEC_URL}: ${response.status} ${response.statusText}`,
    );
  }
  return response.text();
}

async function defaultFetchWasmBytes(): Promise<Uint8Array> {
  const response = await fetch(DEFAULT_WASM_BINARY_URL);
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${DEFAULT_WASM_BINARY_URL}: ${response.status} ${response.statusText}`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

function getGoConstructor(): new () => GoRuntime {
  return (globalThis as unknown as { Go: new () => GoRuntime }).Go;
}

function getOpenKakutouStage(): OpenKakutouStageGlobal {
  return (globalThis as unknown as { OpenKakutouStage: OpenKakutouStageGlobal })
    .OpenKakutouStage;
}

// Memoized across calls so repeated loadStage() calls don't re-fetch or
// re-instantiate the module. Reset between tests via resetWasmBridgeForTests.
let readyPromise: Promise<void> | null = null;

async function instantiateGoRuntime(options: WasmBridgeOptions): Promise<void> {
  const fetchWasmExecSource =
    options.fetchWasmExecSource ?? defaultFetchWasmExecSource;
  const fetchWasmBytes = options.fetchWasmBytes ?? defaultFetchWasmBytes;

  const wasmExecSource = await fetchWasmExecSource();
  // wasm_exec.js assigns `globalThis.Go = class {...}` itself — it never
  // relies on <script>/module top-level scoping — so executing its source
  // as a function body works identically in a real browser and under
  // jsdom/Node, without needing a DOM <script> element or a servable module
  // URL. See the ADR referenced above.
  new Function(wasmExecSource)();

  const go = new (getGoConstructor())();
  const wasmBytes = await fetchWasmBytes();
  const { instance } = await WebAssembly.instantiate(
    wasmBytes as BufferSource,
    go.importObject,
  );

  // Not awaited: Go's main() registers OpenKakutouStage synchronously
  // before blocking forever in select{} — awaiting go.run would hang since
  // main() never returns. See the ADR.
  go.run(instance);
}

function ensureGoRuntimeReady(options: WasmBridgeOptions): Promise<void> {
  if (!readyPromise) {
    readyPromise = instantiateGoRuntime(options).catch((err: unknown) => {
      // Allow a later call to retry instantiation instead of being stuck
      // with a permanently rejected memoized promise.
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

/** Resets the memoized WASM instantiation. Test-only. */
export function resetWasmBridgeForTests(): void {
  readyPromise = null;
}

/**
 * Loads a stage from raw `.def` file bytes via the `stage` WASM module,
 * returning a typed result instead of throwing on malformed/missing input.
 */
export async function loadStage(
  defBytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<StageResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().load(defBytes);

  if (raw === null) {
    return { ok: false, error: noResultError("load") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.stage === null) {
    return {
      ok: false,
      error: "OpenKakutouStage.load returned neither a stage nor an error",
    };
  }

  const stage = JSON.parse(raw.stage) as StageData;
  return { ok: true, stage };
}

/**
 * Resolves, for one or more animated BG elements at once, which sprite
 * each should currently show — one batched WASM call per rendered
 * playback tick rather than one call per element (see `stage`'s own
 * `docs/wasm.md`, "Resolving animation frames"). A request whose
 * `animation` is `null`, empty, or otherwise degenerate resolves to the
 * blank "nothing to draw" sentinel rather than an error for that entry.
 */
export async function resolveAnimationFrames(
  requests: readonly AnimationFrameRequest[],
  options: WasmBridgeOptions = {},
): Promise<ResolveAnimationFramesResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().resolveAnimationFrames(
    JSON.stringify(requests),
  );

  if (raw === null) {
    return { ok: false, error: noResultError("resolveAnimationFrames") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.sprites === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.resolveAnimationFrames returned neither sprites nor an error",
    };
  }

  return { ok: true, sprites: raw.sprites };
}

/**
 * Resolves the transparency each layer is drawn with (mode, factors, and
 * whether palette index 0 is transparent), in one batched WASM call (see
 * `stage`'s `docs/wasm.md`, "Resolving layer transparency"). A request's
 * `animation` is the element's action, `null` for a layer that shows one sprite.
 */
export async function resolveBGBlends(
  requests: readonly BGBlendRequest[],
  options: WasmBridgeOptions = {},
): Promise<ResolveBGBlendsResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().resolveBGBlends(JSON.stringify(requests));

  if (raw === null) {
    return { ok: false, error: noResultError("resolveBGBlends") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.blends === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.resolveBGBlends returned neither blends nor an error",
    };
  }

  return { ok: true, blends: raw.blends };
}

// The stage is serialized once per loaded stage, not once per playback tick:
// the request is `{"stage": <that JSON>, "ticks": [...]}`, built by hand.
const stageJSONCache = new WeakMap<StageData, string>();

function stageToJSON(stage: StageData): string {
  let json = stageJSONCache.get(stage);
  if (json === undefined) {
    json = JSON.stringify(stage);
    stageJSONCache.set(stage, json);
  }
  return json;
}

/**
 * Resolves what the stage's BGCtrl controllers make of every BG element at
 * each requested tick, in one batched WASM call (see `stage`'s
 * `docs/wasm.md`, "Resolving controller-driven layer state"). `states` holds
 * one array per tick, in `ticks` order, each with one entry per
 * `stage.elements` entry.
 */
export async function resolveBGCtrlState(
  stage: StageData,
  ticks: readonly number[],
  options: WasmBridgeOptions = {},
): Promise<ResolveBGCtrlStateResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().resolveBGCtrlState(
    `{"stage":${stageToJSON(stage)},"ticks":${JSON.stringify(ticks)}}`,
  );

  if (raw === null) {
    return { ok: false, error: noResultError("resolveBGCtrlState") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.states === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.resolveBGCtrlState returned neither states nor an error",
    };
  }

  return { ok: true, states: raw.states };
}

/** One sprite sheet's metadata, or a descriptive error instead of throwing. */
export type SpriteSheetResult =
  | { ok: true; spriteGroups: SpriteGroup[] }
  | { ok: false; error: string };

/**
 * Lists the sprites of a sprite sheet (size, axis, palette index; never
 * pixels) from raw `.sff` file bytes via the `stage` WASM module's
 * `loadSpriteSheet`, returning a typed result instead of throwing on
 * malformed input.
 */
export async function loadSpriteSheet(
  sffBytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<SpriteSheetResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().loadSpriteSheet(sffBytes);

  if (raw === null) {
    return { ok: false, error: noResultError("loadSpriteSheet") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.spriteGroups === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.loadSpriteSheet returned neither sprite groups nor an error",
    };
  }

  const spriteGroups = JSON.parse(raw.spriteGroups) as SpriteGroup[];
  return { ok: true, spriteGroups };
}

/** One decoded sprite's pixels, or a descriptive error instead of throwing. */
export type SpritePixelResult =
  | { ok: true; pixels: Uint8Array; width: number; height: number }
  | { ok: false; error: string };

/**
 * Decodes one or more sprites' actual on-screen pixels (flat RGBA, straight
 * alpha) from raw `.sff` file bytes via the `stage` WASM module's
 * `resolveSprites`. `sffBytes` is transferred once for the whole batch.
 *
 * `requests` is a list of `[group, image]` pairs, resolved in order — the
 * returned array has exactly one result per request, in the same order.
 * `overridePaletteBytes` is `null` to use each sprite's own palette (always
 * the case for a background preview — this app never edits palettes).
 */
export async function resolveSpritePixels(
  sffBytes: Uint8Array,
  requests: readonly (readonly [number, number])[],
  overridePaletteBytes: Uint8Array | null,
  options: WasmBridgeOptions = {},
): Promise<SpritePixelResult[]> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().resolveSprites(
    sffBytes,
    requests,
    overridePaletteBytes,
  );

  if (raw === null) {
    const error = noResultError("resolveSprites");
    return requests.map((): SpritePixelResult => ({ ok: false, error }));
  }

  return raw.map((entry): SpritePixelResult => {
    if (entry.error !== null || entry.pixels === null) {
      return {
        ok: false,
        error:
          entry.error ??
          "OpenKakutouStage.resolveSprites returned neither pixels nor an error",
      };
    }
    return {
      ok: true,
      pixels: entry.pixels,
      width: entry.width,
      height: entry.height,
    };
  });
}

/**
 * Where each element's sprite is drawn for one tick and camera, in one WASM
 * call (see `stage`'s `docs/wasm.md`, "Placing the layers"). `sprites` has one
 * entry per `stage.elements` entry; an element without one is not drawn.
 * `placements` has one entry per element, in order, in view pixels.
 */
export async function placeBGElements(
  stage: StageData,
  tick: number,
  camera: BGCamera,
  view: BGView,
  sprites: readonly BGSpriteInfo[],
  options: WasmBridgeOptions = {},
): Promise<PlaceBGElementsResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().placeBGElements(
    `{"stage":${stageToJSON(stage)},"tick":${JSON.stringify(tick)},"camera":${JSON.stringify(camera)},"view":${JSON.stringify(view)},"sprites":${JSON.stringify(sprites)}}`,
  );

  if (raw === null) {
    return { ok: false, error: noResultError("placeBGElements") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.placements === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.placeBGElements returned neither placements nor an error",
    };
  }

  return { ok: true, placements: raw.placements };
}

/**
 * Gives the module a stage once (see `stage`'s `docs/wasm.md`, "Placing the
 * layers of a stage given once"), so placing its layers at a tick does not send
 * it again. The module keeps it until `closeStage`: a caller that replaces or
 * ends the stage must close the handle.
 */
export async function openStage(
  stage: StageData,
  options: WasmBridgeOptions = {},
): Promise<OpenStageResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().openStage(stageToJSON(stage));

  if (raw === null) {
    return { ok: false, error: noResultError("openStage") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.handle === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.openStage returned neither a handle nor an error",
    };
  }

  return { ok: true, handle: raw.handle };
}

/** The 8 integers per element `placeBGElementsOf` reads: the fields of `BGSpriteInfo`, flips as 0 or 1. */
function spritesToInt32Array(sprites: readonly BGSpriteInfo[]): Int32Array {
  const fields = new Int32Array(sprites.length * 8);
  sprites.forEach((sprite, index) => {
    fields.set(
      [
        sprite.width,
        sprite.height,
        sprite.axisX,
        sprite.axisY,
        sprite.offsetX,
        sprite.offsetY,
        sprite.flipH ? 1 : 0,
        sprite.flipV ? 1 : 0,
      ],
      index * 8,
    );
  });
  return fields;
}

/**
 * `placeBGElements` for a stage opened with `openStage`: the same placements,
 * one per element in element order. A tick before the last one placed, or a
 * jump, is allowed (the module plays the controllers again from tick 0).
 */
export async function placeBGElementsOf(
  handle: number,
  tick: number,
  camera: BGCamera,
  view: BGView,
  sprites: readonly BGSpriteInfo[],
  options: WasmBridgeOptions = {},
): Promise<PlaceBGElementsResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().placeBGElementsOf(
    handle,
    JSON.stringify({ tick, camera, view }),
    spritesToInt32Array(sprites),
  );

  if (raw === null) {
    return { ok: false, error: noResultError("placeBGElementsOf") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.placementsJSON === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.placeBGElementsOf returned neither placements nor an error",
    };
  }

  return {
    ok: true,
    placements: JSON.parse(raw.placementsJSON) as BGPlacement[],
  };
}

/** Frees a stage opened with `openStage`; its handle is unknown after, so a second close is an error. */
export async function closeStage(
  handle: number,
  options: WasmBridgeOptions = {},
): Promise<CloseStageResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().closeStage(handle);

  if (raw === null) {
    return { ok: false, error: noResultError("closeStage") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  return { ok: true };
}
