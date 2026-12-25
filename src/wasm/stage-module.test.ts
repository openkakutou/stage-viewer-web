import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpriteHandlers } from "./sprite-source.ts";
import { type ModuleWorkerLike, createModuleClient } from "./stage-module.ts";

function fakeWorker() {
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    posted: [] as Record<string, unknown>[],
    transferred: [] as unknown[],
    terminated: false,
    postMessage(message: unknown, transfer: Transferable[]) {
      worker.posted.push(message as Record<string, unknown>);
      worker.transferred.push(...transfer);
    },
    terminate() {
      worker.terminated = true;
    },
    say(data: unknown) {
      worker.onmessage?.({ data } as MessageEvent);
    },
  };
  return worker satisfies ModuleWorkerLike;
}

type FakeWorker = ReturnType<typeof fakeWorker>;

function recorder(): { calls: string[]; handlers: SpriteHandlers } {
  const calls: string[] = [];
  return {
    calls,
    handlers: {
      onSheet: (result) => calls.push(result.ok ? "sheet" : result.error),
      onSprite: (group, image, result) =>
        calls.push(`${group},${image}:${result.ok}`),
      onDone: () => calls.push("done"),
    },
  };
}

const sheet = { ok: true, sprites: [] };
const picture = { ok: true, image: new Uint8Array(4), width: 1, height: 1 };

describe("createModuleClient", () => {
  let workers: FakeWorker[];
  let client: ReturnType<typeof createModuleClient>;
  const last = () => workers.at(-1) as FakeWorker;

  beforeEach(() => {
    workers = [];
    client = createModuleClient(() => {
      const worker = fakeWorker();
      workers.push(worker);
      return worker;
    });
  });

  it("starts one worker at the first call, told where the module is, and gives each call its own answer", async () => {
    expect(workers).toHaveLength(0);

    const first = client.call("closeStage", [1]);
    const second = client.call("closeStage", [2]);

    expect(workers).toHaveLength(1);
    const [start, ...calls] = last().posted;
    expect(start).toMatchObject({ type: "start" });
    expect(start?.execUrl).toMatch(/^https?:\/\/.*\/wasm\/wasm_exec\.js$/);
    expect(start?.wasmUrl).toMatch(/^https?:\/\/.*\/wasm\/stage\.wasm$/);
    expect(calls.map((call) => [call.name, call.args])).toEqual([
      ["closeStage", [1]],
      ["closeStage", [2]],
    ]);
    last().say({ type: "result", id: calls[1]?.id, value: { ok: true } });
    last().say({
      type: "result",
      id: calls[0]?.id,
      value: { ok: false, error: "no" },
    });
    expect(await first).toEqual({ ok: false, error: "no" });
    expect(await second).toEqual({ ok: true });
  });

  it("rejects the call the worker could not answer", async () => {
    const call = client.call("closeStage", [1]);

    last().say({ type: "error", id: last().posted[1]?.id, error: "boom" });

    await expect(call).rejects.toThrow("boom");
  });

  it("rejects what is awaited when the worker dies, and starts another at the next call", async () => {
    const call = client.call("closeStage", [1]);

    last().onerror?.({ message: "gone" } as ErrorEvent);

    await expect(call).rejects.toThrow("gone");
    expect(last().terminated).toBe(true);
    void client.call("closeStage", [2]);
    expect(workers).toHaveLength(2);
  });

  it("hands a sheet over without copying it, and passes on what comes of it", () => {
    const { calls, handlers } = recorder();
    const file = new Uint8Array([1, 2]);

    const feed = client.spriteSource(file, handlers);
    const opened = last().posted[1];
    expect(opened).toMatchObject({ type: "openSheet", sff: file });
    expect(last().transferred).toEqual([file.buffer]);
    const id = opened?.feed;
    last().say({ type: "sheet", feed: id, result: sheet });
    feed.decode([[0, 1]]);
    expect(last().posted[2]).toEqual({
      type: "decode",
      feed: id,
      requests: [[0, 1]],
    });
    last().say({
      type: "sprite",
      feed: id,
      group: 0,
      image: 1,
      result: picture,
    });
    last().say({ type: "done", feed: id });

    expect(calls).toEqual(["sheet", "0,1:true", "done"]);
    expect(last().terminated).toBe(false);
  });

  it("keeps the sprites of two sheets apart, and frees the pictures of one that was given up", () => {
    const first = recorder();
    const second = recorder();
    const feed = client.spriteSource(new Uint8Array(1), first.handlers);
    client.spriteSource(new Uint8Array(1), second.handlers);
    const [, one, two] = last().posted;
    const close = vi.fn();

    feed.cancel();
    expect(last().posted[3]).toEqual({ type: "cancel", feed: one?.feed });
    last().say({
      type: "sprite",
      feed: one?.feed,
      group: 0,
      image: 0,
      result: { ok: true, image: { close }, width: 1, height: 1 },
    });
    last().say({ type: "sheet", feed: two?.feed, result: sheet });

    expect(first.calls).toEqual([]);
    expect(close).toHaveBeenCalled();
    expect(second.calls).toEqual(["sheet"]);
  });

  it("says the sheet, or each sprite still awaited, cannot be read when the worker dies", () => {
    const listed = recorder();
    const unlisted = recorder();
    const feed = client.spriteSource(new Uint8Array(1), listed.handlers);
    client.spriteSource(new Uint8Array(1), unlisted.handlers);
    const id = last().posted[1]?.feed;
    last().say({ type: "sheet", feed: id, result: sheet });
    feed.decode([
      [0, 0],
      [0, 1],
    ]);
    last().say({
      type: "sprite",
      feed: id,
      group: 0,
      image: 0,
      result: picture,
    });

    last().onerror?.({ message: "gone" } as ErrorEvent);

    expect(listed.calls).toEqual(["sheet", "0,0:true", "0,1:false", "done"]);
    expect(unlisted.calls).toEqual(["gone"]);
  });
});
