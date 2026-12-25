// The worker `stage-module.ts` starts: the one instance of the `stage` module,
// which runs the bridge's calls for the page, and the sprites of the sheets it
// is handed, each image transferred. Nothing here touches the page.
import * as bridge from "./bridge.ts";
import type { WasmBridgeOptions } from "./bridge.ts";
import {
  type SpriteFeed,
  type SpriteImageResult,
  messageOf,
  sheetSpriteSource,
} from "./sprite-source.ts";
import type {
  ModuleAnswer,
  ModuleCalls,
  ModuleRequest,
} from "./stage-module.ts";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: ModuleAnswer, transfer?: Transferable[]): void;
};

let options: WasmBridgeOptions = {};
const feeds = new Map<number, SpriteFeed>();

const calls: ModuleCalls = {
  ensureGoRuntimeReady: () => bridge.ensureGoRuntimeReady(options),
  loadStage: (defBytes) => bridge.loadStage(defBytes, options),
  sectionSources: (defBytes) => bridge.sectionSources(defBytes, options),
  openStage: (stage) => bridge.openStage(stage, options),
  setStageSprites: (handle, sprites) =>
    bridge.setStageSprites(handle, sprites, options),
  drawStage: (handle, tick, camera, view) =>
    bridge.drawStage(handle, tick, camera, view, options),
  closeStage: (handle) => bridge.closeStage(handle, options),
};

function start(execUrl: string, wasmUrl: string): void {
  async function read(url: string): Promise<Response> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`failed to fetch ${url}: ${response.status}`);
    }
    return response;
  }
  options = {
    fetchWasmExecSource: async () => (await read(execUrl)).text(),
    fetchWasmBytes: async () =>
      new Uint8Array(await (await read(wasmUrl)).arrayBuffer()),
  };
}

function answerCall(request: Extract<ModuleRequest, { type: "call" }>): void {
  const { id, name, args } = request;
  const run = calls[name] as (...given: unknown[]) => Promise<unknown>;
  run(...args).then(
    (value) => scope.postMessage({ type: "result", id, value }),
    (reason) =>
      scope.postMessage({ type: "error", id, error: messageOf(reason) }),
  );
}

function handedOver(result: SpriteImageResult): Transferable[] {
  if (!result.ok) return [];
  if (result.image instanceof Uint8Array) {
    return [result.image.buffer as ArrayBuffer];
  }
  return [result.image];
}

function openSheet(feed: number, sff: Uint8Array): void {
  const sprites = sheetSpriteSource(options)(sff, {
    onSheet(result) {
      if (!result.ok) feeds.delete(feed);
      scope.postMessage({ type: "sheet", feed, result });
    },
    onSprite(group, image, result) {
      scope.postMessage(
        { type: "sprite", feed, group, image, result },
        handedOver(result),
      );
    },
    onDone() {
      feeds.delete(feed);
      scope.postMessage({ type: "done", feed });
    },
  });
  feeds.set(feed, sprites);
}

scope.onmessage = (event) => {
  const request = event.data as ModuleRequest;
  switch (request.type) {
    case "start":
      start(request.execUrl, request.wasmUrl);
      break;
    case "call":
      answerCall(request);
      break;
    case "openSheet":
      openSheet(request.feed, request.sff);
      break;
    case "decode":
      feeds.get(request.feed)?.decode(request.requests);
      break;
    case "cancel":
      feeds.get(request.feed)?.cancel();
      feeds.delete(request.feed);
      break;
  }
};
