import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openSheet, resetWasmBridgeForTests } from "./bridge.ts";
import type { WasmBridgeOptions } from "./bridge.ts";
import { type SpriteImageResult, decodeSprites } from "./sheet-decoder.ts";

const wasmDir = path.resolve(import.meta.dirname, "../../public/wasm");
const options: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(wasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(wasmDir, "stage.wasm"))),
};

async function sheetHandle(name: string): Promise<number> {
  const bytes = readFileSync(
    path.resolve(import.meta.dirname, "testdata", name),
  );
  const sheet = await openSheet(new Uint8Array(bytes), options);
  if (!sheet.ok) throw new Error(sheet.error);
  return sheet.handle;
}

function bitmap(width: number, height: number): ImageBitmap {
  return { width, height, close: () => {} } as ImageBitmap;
}

/** The images given, by sprite, in the order they came. */
async function decodeAll(
  handle: number,
  requests: [number, number][],
): Promise<Map<string, SpriteImageResult>> {
  const given = new Map<string, SpriteImageResult>();
  await decodeSprites(handle, requests, (group, image, result) => {
    given.set(`${group},${image}`, result);
  });
  return given;
}

beforeEach(() => resetWasmBridgeForTests());
afterEach(() => vi.unstubAllGlobals());

describe("decodeSprites", () => {
  it("has the browser decode a sprite stored as a PNG, as the pixels are and with no colour profile", async () => {
    const createImageBitmap = vi.fn().mockResolvedValue(bitmap(16, 16));
    vi.stubGlobal("createImageBitmap", createImageBitmap);

    const given = await decodeAll(await sheetHandle("v2-png.sff"), [[5, 0]]);

    const [source, settings] = createImageBitmap.mock.calls[0] ?? [];
    expect(source).toBeInstanceOf(Blob);
    expect(source.type).toBe("image/png");
    expect(settings).toEqual({
      premultiplyAlpha: "premultiply",
      colorSpaceConversion: "none",
    });
    expect(given.get("5,0")).toMatchObject({ ok: true, width: 16, height: 16 });
  });

  it("takes the module's pixels when the browser cannot decode the PNG", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockRejectedValue(new Error("not decoded")),
    );

    const given = await decodeAll(await sheetHandle("v2-png.sff"), [[5, 2]]);

    const result = given.get("5,2");
    if (!result?.ok) throw new Error("expected an image");
    expect(result.image).toBeInstanceOf(Uint8Array);
    expect([result.width, result.height]).toEqual([64, 8]);
  });

  it("takes the module's pixels in a browser with no createImageBitmap", async () => {
    const given = await decodeAll(await sheetHandle("v1-basic.sff"), [[0, 0]]);

    const result = given.get("0,0");
    if (!result?.ok) throw new Error("expected an image");
    expect((result.image as Uint8Array).length).toBe(57 * 103 * 4);
  });

  it("goes on after a sprite that cannot be read, which comes with its reason", async () => {
    const given = await decodeAll(await sheetHandle("v1-basic.sff"), [
      [9, 9],
      [0, 0],
    ]);

    const missing = given.get("9,9");
    expect(missing?.ok).toBe(false);
    if (missing === undefined || missing.ok) return;
    expect(missing.error).toContain("9");
    expect(given.get("0,0")?.ok).toBe(true);
  });

  it("lets the thread do something else between two sprites that take long, and not between short ones", async () => {
    const handle = await sheetHandle("v1-basic.sff");
    const requests = Array.from({ length: 12 }, (): [number, number] => [0, 0]);
    async function turnsWhileDecoding(costMs: number): Promise<number> {
      let clock = 0;
      const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
      let turns = 0;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        turns += 1;
        port2.postMessage(null);
      };
      port2.postMessage(null);
      await decodeSprites(handle, requests, () => {
        clock += costMs;
      });
      port1.close();
      now.mockRestore();
      return turns;
    }

    expect(await turnsWhileDecoding(30)).toBeGreaterThanOrEqual(3);
    expect(await turnsWhileDecoding(1)).toBeLessThanOrEqual(1);
  });

  it("starts the sprites in the order asked, a few at once", async () => {
    let running = 0;
    let most = 0;
    vi.stubGlobal("createImageBitmap", async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return bitmap(1, 1);
    });
    const handle = await sheetHandle("v2-png.sff");
    const order: [number, number][] = [
      [5, 2],
      [5, 0],
      [5, 1],
    ];

    const given = await decodeAll(handle, order);

    expect(most).toBeGreaterThan(1);
    expect([...given.keys()]).toEqual(["5,2", "5,0", "5,1"]);
  });
});
