// The `stage` module as the app uses it: in one Web Worker, started once, so
// that nothing it does (starting, reading a .def, listing a sheet, decoding a
// sprite, placing the layers) holds the page. The functions are the bridge's,
// with the same results; where there is no Worker, or a test hands its own
// module, they are the bridge's own, in the thread that calls.
import * as bridge from "./bridge.ts";
import type { WasmBridgeOptions } from "./bridge.ts";
import {
  type SheetListResult,
  type SpriteHandlers,
  type SpriteImageResult,
  type SpriteRequests,
  type SpriteSource,
  sheetSpriteSource,
} from "./sprite-source.ts";
import type { BGCamera, BGView, Sprite, StageData } from "./types.ts";

/** The bridge's functions the worker runs for the page, by name. */
export interface ModuleCalls {
  ensureGoRuntimeReady(): Promise<void>;
  loadStage(defBytes: Uint8Array): ReturnType<typeof bridge.loadStage>;
  sectionSources(
    defBytes: Uint8Array,
  ): ReturnType<typeof bridge.sectionSources>;
  openStage(stage: StageData): Promise<bridge.OpenStageResult>;
  setStageSprites(
    handle: number,
    sprites: readonly Sprite[],
  ): Promise<bridge.SetStageSpritesResult>;
  drawStage(
    handle: number,
    tick: number,
    camera: BGCamera,
    view: BGView,
  ): Promise<bridge.DrawStageResult>;
  closeStage(handle: number): Promise<bridge.CloseStageResult>;
}

export type ModuleCallName = keyof ModuleCalls;

/** What the worker is asked. `id` names a call, `feed` a sheet, both given by the page. */
export type ModuleRequest =
  | { type: "start"; execUrl: string; wasmUrl: string }
  | { type: "call"; id: number; name: ModuleCallName; args: unknown[] }
  | { type: "openSheet"; feed: number; sff: Uint8Array }
  | { type: "decode"; feed: number; requests: SpriteRequests }
  | { type: "cancel"; feed: number };

/** What the worker answers. */
export type ModuleAnswer =
  | { type: "result"; id: number; value: unknown }
  | { type: "error"; id: number; error: string }
  | { type: "sheet"; feed: number; result: SheetListResult }
  | {
      type: "sprite";
      feed: number;
      group: number;
      image: number;
      result: SpriteImageResult;
    }
  | { type: "done"; feed: number };

/** The part of a `Worker` the client uses. */
export interface ModuleWorkerLike {
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
  terminate(): void;
}

/** A sheet the worker reads for the page. */
interface Feed {
  handlers: SpriteHandlers;
  listed: boolean;
  /** The sprites asked for that have not come, by "group,image". */
  awaited: Map<string, readonly [number, number]>;
}

export interface ModuleClient {
  call<Name extends ModuleCallName>(
    name: Name,
    args: Parameters<ModuleCalls[Name]>,
  ): ReturnType<ModuleCalls[Name]>;
  spriteSource: SpriteSource;
}

/** The page's side of the worker, which it starts at the first call, and again after it died. */
export function createModuleClient(
  createWorker: () => ModuleWorkerLike,
): ModuleClient {
  let worker: ModuleWorkerLike | null = null;
  let lastId = 0;
  const calls = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void }
  >();
  const feeds = new Map<number, Feed>();

  function send(message: ModuleRequest, transfer: Transferable[] = []): void {
    started().postMessage(message, transfer);
  }

  function started(): ModuleWorkerLike {
    if (worker !== null) return worker;
    const created = createWorker();
    created.onmessage = (event) => receive(event.data as ModuleAnswer);
    // A script that cannot be fetched gives an event with no message.
    created.onerror = (event) => {
      lose(event.message || "the worker of the stage module stopped");
    };
    const start: ModuleRequest = {
      type: "start",
      execUrl: new URL("./wasm/wasm_exec.js", document.baseURI).href,
      wasmUrl: new URL("./wasm/stage.wasm", document.baseURI).href,
    };
    created.postMessage(start, []);
    worker = created;
    return created;
  }

  function receive(answer: ModuleAnswer): void {
    switch (answer.type) {
      case "result":
        calls.get(answer.id)?.resolve(answer.value);
        calls.delete(answer.id);
        break;
      case "error":
        calls.get(answer.id)?.reject(new Error(answer.error));
        calls.delete(answer.id);
        break;
      default:
        receiveOfSheet(answer);
    }
  }

  function receiveOfSheet(
    answer: Extract<ModuleAnswer, { feed: number }>,
  ): void {
    const feed = feeds.get(answer.feed);
    if (feed === undefined) {
      // Given up while this was on its way.
      if (answer.type === "sprite") freeSpriteImage(answer.result);
      return;
    }
    switch (answer.type) {
      case "sheet":
        feed.listed = true;
        if (!answer.result.ok) feeds.delete(answer.feed);
        feed.handlers.onSheet(answer.result);
        break;
      case "sprite":
        feed.awaited.delete(`${answer.group},${answer.image}`);
        feed.handlers.onSprite(answer.group, answer.image, answer.result);
        break;
      case "done":
        feeds.delete(answer.feed);
        feed.handlers.onDone();
        break;
    }
  }

  /** The worker died: nothing of what it was asked will come. */
  function lose(error: string): void {
    worker?.terminate();
    worker = null;
    const lostCalls = [...calls.values()];
    const lostFeeds = [...feeds.values()];
    calls.clear();
    feeds.clear();
    for (const call of lostCalls) call.reject(new Error(error));
    for (const { handlers, listed, awaited } of lostFeeds) {
      if (!listed) {
        handlers.onSheet({ ok: false, error });
        continue;
      }
      for (const [group, image] of awaited.values()) {
        handlers.onSprite(group, image, { ok: false, error });
      }
      handlers.onDone();
    }
  }

  return {
    call(name, args) {
      lastId += 1;
      const id = lastId;
      const answer = new Promise<unknown>((resolve, reject) => {
        calls.set(id, { resolve, reject });
      });
      send({ type: "call", id, name, args });
      return answer as ReturnType<ModuleCalls[typeof name]>;
    },
    spriteSource(sff, handlers) {
      lastId += 1;
      const feed = lastId;
      feeds.set(feed, { handlers, listed: false, awaited: new Map() });
      send({ type: "openSheet", feed, sff }, [sff.buffer as ArrayBuffer]);
      return {
        decode(requests) {
          const entry = feeds.get(feed);
          if (entry === undefined) return;
          for (const request of requests) {
            entry.awaited.set(`${request[0]},${request[1]}`, request);
          }
          send({ type: "decode", feed, requests });
        },
        cancel() {
          if (feeds.delete(feed)) send({ type: "cancel", feed });
        },
      };
    },
  };
}

/** Gives back the memory of a sprite's image, without waiting for the garbage collector. */
export function freeSpriteImage(result: SpriteImageResult): void {
  if (!result.ok || result.image instanceof Uint8Array) return;
  result.image.close();
}

const client = createModuleClient(
  () =>
    new Worker(new URL("./module-worker.ts", import.meta.url), {
      type: "module",
    }),
);

/** Whether the module runs in the calling thread: a test's own module, or a browser with no Worker. */
function isInThread(options: WasmBridgeOptions | undefined): boolean {
  return options !== undefined || typeof Worker === "undefined";
}

/** Starts the module ahead of the first call that needs it. */
export function prepareStageModule(): Promise<void> {
  if (isInThread(undefined)) return bridge.ensureGoRuntimeReady();
  return client.call("ensureGoRuntimeReady", []);
}

export function loadStage(
  defBytes: Uint8Array,
  options?: WasmBridgeOptions,
): ReturnType<ModuleCalls["loadStage"]> {
  if (isInThread(options)) return bridge.loadStage(defBytes, options);
  return client.call("loadStage", [defBytes]);
}

export function sectionSources(
  defBytes: Uint8Array,
  options?: WasmBridgeOptions,
): ReturnType<ModuleCalls["sectionSources"]> {
  if (isInThread(options)) return bridge.sectionSources(defBytes, options);
  return client.call("sectionSources", [defBytes]);
}

export function openStage(
  stage: StageData,
  options?: WasmBridgeOptions,
): ReturnType<ModuleCalls["openStage"]> {
  if (isInThread(options)) return bridge.openStage(stage, options);
  return client.call("openStage", [stage]);
}

export function setStageSprites(
  handle: number,
  sprites: readonly Sprite[],
  options?: WasmBridgeOptions,
): ReturnType<ModuleCalls["setStageSprites"]> {
  if (isInThread(options)) {
    return bridge.setStageSprites(handle, sprites, options);
  }
  return client.call("setStageSprites", [handle, sprites]);
}

export function drawStage(
  handle: number,
  tick: number,
  camera: BGCamera,
  view: BGView,
  options?: WasmBridgeOptions,
): ReturnType<ModuleCalls["drawStage"]> {
  if (isInThread(options)) {
    return bridge.drawStage(handle, tick, camera, view, options);
  }
  return client.call("drawStage", [handle, tick, camera, view]);
}

export function closeStage(
  handle: number,
  options?: WasmBridgeOptions,
): ReturnType<ModuleCalls["closeStage"]> {
  if (isInThread(options)) return bridge.closeStage(handle, options);
  return client.call("closeStage", [handle]);
}

/** The source of the preview's sprites. */
export function stageSpriteSource(options?: WasmBridgeOptions): SpriteSource {
  if (isInThread(options)) return sheetSpriteSource(options);
  return client.spriteSource;
}
