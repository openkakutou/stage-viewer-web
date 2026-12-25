import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetSprite } from "./types.ts";

const bridge = vi.hoisted(() => ({
  openSheet: vi.fn(),
  closeSheet: vi.fn(),
  sheetSpritePNG: vi.fn(),
  resolveSheetSprite: vi.fn(),
}));
vi.mock("./bridge.ts", () => bridge);

import { type SpriteHandlers, sheetSpriteSource } from "./sprite-source.ts";

const sprite: SheetSprite = {
  group: 0,
  image: 0,
  width: 1,
  height: 1,
  axisX: 0,
  axisY: 0,
  palette: 0,
  format: 2,
};
function recorder(): { calls: string[]; handlers: SpriteHandlers } {
  const calls: string[] = [];
  return {
    calls,
    handlers: {
      onSheet: (result) =>
        calls.push(result.ok ? `sheet:${result.sprites.length}` : "sheet:none"),
      onSprite: (group, number) => calls.push(`sprite:${group},${number}`),
      onDone: () => calls.push("done"),
    },
  };
}

beforeEach(() => {
  for (const mock of Object.values(bridge)) mock.mockReset();
  bridge.openSheet.mockResolvedValue({
    ok: true,
    handle: 7,
    sprites: [sprite],
  });
  bridge.sheetSpritePNG.mockReturnValue(null);
  bridge.resolveSheetSprite.mockReturnValue({
    ok: true,
    pixels: new Uint8Array(4),
    width: 1,
    height: 1,
  });
});

describe("sheetSpriteSource", () => {
  it("gives the sheet first, then each sprite asked in order, then done, and frees the sheet", async () => {
    const { calls, handlers } = recorder();
    const sprites = sheetSpriteSource()(new Uint8Array(), handlers);
    await vi.waitFor(() => expect(calls).toEqual(["sheet:1"]));

    sprites.decode([
      [0, 0],
      [1, 2],
    ]);

    await vi.waitFor(() => expect(calls).toContain("done"));
    expect(calls).toEqual(["sheet:1", "sprite:0,0", "sprite:1,2", "done"]);
    expect(bridge.closeSheet).toHaveBeenCalledWith(7);
  });

  it("says the sheet cannot be read, and nothing more, when the module cannot start", async () => {
    bridge.openSheet.mockRejectedValue(new Error("no module"));
    const { calls, handlers } = recorder();

    sheetSpriteSource()(new Uint8Array(), handlers);

    await vi.waitFor(() => expect(calls).toEqual(["sheet:none"]));
  });

  it("gives nothing once cancelled, and frees the sheet that opens after", async () => {
    const { calls, handlers } = recorder();

    sheetSpriteSource()(new Uint8Array(), handlers).cancel();

    await vi.waitFor(() => expect(bridge.closeSheet).toHaveBeenCalledWith(7));
    expect(calls).toEqual([]);
  });
});
