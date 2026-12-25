// Bridge to the `stage` WASM module: loads `wasm_exec.js`, instantiates
// `stage.wasm`, and exposes a typed wrapper around the global
// `OpenKakutouStage.load` call. Mirrors `character-viewer-web`'s own
// `src/wasm/bridge.ts` loading strategy exactly (injectable fetch,
// `Function`-executed `wasm_exec.js`, unawaited `go.run`) — see that
// repo's `.vibe/decisions/002-wasm-bridge-loading-and-result-shape.md` for
// the rationale, and `stage`'s own `docs/wasm.md` for this module's JS
// contract (`{ stage, error }`; this app is read-only, so
// `OpenKakutouStage.save` is never called here). The same module also
// lists and decodes a stage's `.sff` sprite sheet (`openSheet`,
// `sheetSpritePNG`, `resolveSheetSprite`), so there is a single bridge. It runs
// in the thread that calls it: the app's worker (`stage-module.ts`).
//
// An export that hits an internal error can answer `null` instead of
// its `{..., error}` object (stage backlog 042): every wrapper below turns
// that into its usual typed error result rather than a TypeError.
import type {
  BGCamera,
  BGView,
  DrawnLayer,
  SectionSource,
  SheetSprite,
  Sprite,
  StageData,
  StageResult,
  StageVersions,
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
  hasBGDef: boolean;
  versions: StageVersions;
  error: string | null;
}

/** The `{sections, error}` shape returned synchronously by `OpenKakutouStage.sectionSources`. */
interface RawSectionSourcesResult {
  sections: string | null;
  error: string | null;
}

/** The `{handle, error}` shape returned synchronously by `OpenKakutouStage.openStage`. */
interface RawOpenStageResult {
  handle: number | null;
  error: string | null;
}

/** The `{layersJSON, error}` shape returned synchronously by `OpenKakutouStage.drawStage`. */
interface RawDrawStageResult {
  layersJSON: string | null;
  error: string | null;
}

/** The `{error}` shape returned synchronously by `OpenKakutouStage.setStageSprites` and `closeStage`. */
interface RawErrorResult {
  error: string | null;
}

/** The `{handle, spritesJSON, error}` shape returned synchronously by `OpenKakutouStage.openSheet`. */
interface RawOpenSheetResult {
  handle: number | null;
  spritesJSON: string | null;
  error: string | null;
}

/** The `{png, error}` shape returned synchronously by `OpenKakutouStage.sheetSpritePNG`. */
interface RawSpritePNGResult {
  png: Uint8Array | null;
  error: string | null;
}

/** The `{pixels, width, height, error}` shape returned synchronously by `OpenKakutouStage.resolveSheetSprite`. */
interface RawSpriteResult {
  pixels: Uint8Array | null;
  width: number;
  height: number;
  error: string | null;
}

// Every export may answer `null` after a recovered internal error.
interface OpenKakutouStageGlobal {
  load(defBytes: Uint8Array): RawLoadResult | null;
  sectionSources(defBytes: Uint8Array): RawSectionSourcesResult | null;
  openSheet(sffBytes: Uint8Array): RawOpenSheetResult | null;
  sheetSpritePNG(
    handle: number,
    group: number,
    image: number,
  ): RawSpritePNGResult | null;
  resolveSheetSprite(
    handle: number,
    group: number,
    image: number,
  ): RawSpriteResult | null;
  closeSheet(handle: number): RawErrorResult | null;
  openStage(stageJSON: string): RawOpenStageResult | null;
  setStageSprites(handle: number, table: Int32Array): RawErrorResult | null;
  drawStage(handle: number, requestJSON: string): RawDrawStageResult | null;
  closeStage(handle: number): RawErrorResult | null;
}

/** The error text for an export that answered `null`. */
function noResultError(exportName: string): string {
  return `OpenKakutouStage.${exportName} returned nothing (internal error in the module)`;
}

/** Result of the typed `openStage` wrapper: the handle the module keeps the stage under. */
export type OpenStageResult =
  | { ok: true; handle: number }
  | { ok: false; error: string };

/** Result of the typed `closeStage` wrapper. */
export type CloseStageResult = { ok: true } | { ok: false; error: string };

/** Result of the typed `setStageSprites` wrapper. */
export type SetStageSpritesResult = { ok: true } | { ok: false; error: string };

/** Result of the typed `drawStage` wrapper: the layers to draw, back to front. */
export type DrawStageResult =
  | { ok: true; layers: DrawnLayer[] }
  | { ok: false; error: string };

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

  const [wasmExecSource, wasmBytes] = await Promise.all([
    fetchWasmExecSource(),
    fetchWasmBytes(),
  ]);
  // wasm_exec.js assigns `globalThis.Go = class {...}` itself — it never
  // relies on <script>/module top-level scoping — so executing its source
  // as a function body works identically in a worker, in a page and under
  // jsdom/Node, without needing a DOM <script> element or a servable module
  // URL. See the ADR referenced above.
  new Function(wasmExecSource)();

  const go = new (getGoConstructor())();
  const { instance } = await WebAssembly.instantiate(
    wasmBytes as BufferSource,
    go.importObject,
  );

  // Not awaited: Go's main() registers OpenKakutouStage synchronously
  // before blocking forever in select{} — awaiting go.run would hang since
  // main() never returns. See the ADR.
  go.run(instance);
}

/** Fetches, compiles and starts the module ahead of the first call, or waits for it. */
export function ensureGoRuntimeReady(
  options: WasmBridgeOptions = {},
): Promise<void> {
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
  return { ok: true, stage, hasBGDef: raw.hasBGDef, versions: raw.versions };
}

/** Result of the typed `sectionSources` wrapper. */
export type SectionSourcesResult =
  | { ok: true; sections: SectionSource[] }
  | { ok: false; error: string };

/** The lines of each section and key of a `.def` the module read, so that the page reads none of its text again. */
export async function sectionSources(
  defBytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<SectionSourcesResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().sectionSources(defBytes);

  if (raw === null) {
    return { ok: false, error: noResultError("sectionSources") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.sections === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.sectionSources returned neither sections nor an error",
    };
  }
  return { ok: true, sections: JSON.parse(raw.sections) as SectionSource[] };
}

// The stage is serialized once per loaded stage, not once per call.
const stageJSONCache = new WeakMap<StageData, string>();

function stageToJSON(stage: StageData): string {
  let json = stageJSONCache.get(stage);
  if (json === undefined) {
    json = JSON.stringify(stage);
    stageJSONCache.set(stage, json);
  }
  return json;
}

/** A sheet the module keeps, with the list of its sprites. */
export interface OpenedSheet {
  handle: number;
  sprites: SheetSprite[];
}

/** Result of the typed `openSheet` wrapper. */
export type OpenSheetResult =
  | ({ ok: true } & OpenedSheet)
  | { ok: false; error: string };

/**
 * Gives the module a `.sff` sprite sheet once and lists its sprites (metadata,
 * never pixels), so that its sprites are taken one at a time without sending
 * the file again. The module keeps it until `closeSheet`.
 */
export async function openSheet(
  sffBytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<OpenSheetResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().openSheet(sffBytes);

  if (raw === null) {
    return { ok: false, error: noResultError("openSheet") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.handle === null || raw.spritesJSON === null) {
    return {
      ok: false,
      error: "OpenKakutouStage.openSheet returned neither a sheet nor an error",
    };
  }
  const sprites = JSON.parse(raw.spritesJSON) as SheetSprite[];
  return { ok: true, handle: raw.handle, sprites };
}

/**
 * One sprite of an opened sheet as a PNG file the browser decodes to the
 * module's own pixels, or `null` when there is none: a sprite stored otherwise,
 * or that cannot be read. `resolveSheetSprite` then decodes it, or says why not.
 */
export function sheetSpritePNG(
  handle: number,
  group: number,
  image: number,
): Uint8Array | null {
  const raw = getOpenKakutouStage().sheetSpritePNG(handle, group, image);
  return raw?.png ?? null;
}

/** One decoded sprite's pixels (flat RGBA, straight alpha), or a descriptive error instead of throwing. */
export type SpritePixelResult =
  | { ok: true; pixels: Uint8Array; width: number; height: number }
  | { ok: false; error: string };

/** Decodes one sprite of an opened sheet in the module, with its own palette. */
export function resolveSheetSprite(
  handle: number,
  group: number,
  image: number,
): SpritePixelResult {
  const raw = getOpenKakutouStage().resolveSheetSprite(handle, group, image);

  if (raw === null) {
    return { ok: false, error: noResultError("resolveSheetSprite") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.pixels === null) {
    return {
      ok: false,
      error:
        "OpenKakutouStage.resolveSheetSprite returned neither pixels nor an error",
    };
  }
  return {
    ok: true,
    pixels: raw.pixels,
    width: raw.width,
    height: raw.height,
  };
}

/** Frees a sheet opened with `openSheet`. */
export function closeSheet(handle: number): void {
  getOpenKakutouStage().closeSheet(handle);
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

/**
 * Gives the module the sprite sheet's table (size and axis of every sprite,
 * `openSheet`'s list) for a stage opened with `openStage`, so that
 * `drawStage` can name the sprite of each layer and tell a sprite the sheet
 * lacks. A second call replaces the table.
 */
export async function setStageSprites(
  handle: number,
  sprites: readonly Sprite[],
  options: WasmBridgeOptions = {},
): Promise<SetStageSpritesResult> {
  await ensureGoRuntimeReady(options);

  const table = new Int32Array(sprites.length * 6);
  sprites.forEach((sprite, index) => {
    table.set(
      [
        sprite.group,
        sprite.image,
        sprite.width,
        sprite.height,
        sprite.axisX,
        sprite.axisY,
      ],
      index * 6,
    );
  });
  const raw = getOpenKakutouStage().setStageSprites(handle, table);

  if (raw === null) {
    return { ok: false, error: noResultError("setStageSprites") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  return { ok: true };
}

/**
 * Everything to draw for one tick of a stage opened with `openStage`, in one
 * call: the layers back to front, each with the sprite it shows (animation
 * frame, controllers and all), where and how it is drawn and its blend. A tick
 * before the last one drawn, or a jump, is allowed (the module plays the
 * controllers again from tick 0).
 */
export async function drawStage(
  handle: number,
  tick: number,
  camera: BGCamera,
  view: BGView,
  options: WasmBridgeOptions = {},
): Promise<DrawStageResult> {
  await ensureGoRuntimeReady(options);

  const raw = getOpenKakutouStage().drawStage(
    handle,
    JSON.stringify({ tick, camera, view }),
  );

  if (raw === null) {
    return { ok: false, error: noResultError("drawStage") };
  }
  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.layersJSON === null) {
    return {
      ok: false,
      error: "OpenKakutouStage.drawStage returned neither layers nor an error",
    };
  }

  return { ok: true, layers: JSON.parse(raw.layersJSON) as DrawnLayer[] };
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
