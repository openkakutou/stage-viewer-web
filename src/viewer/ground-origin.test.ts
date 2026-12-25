import { describe, expect, it } from "vitest";
import type { BGdef } from "../wasm/types.ts";
import { groundName, groundSource } from "./ground-origin.ts";

function bgDef(overrides: Partial<BGdef> = {}): BGdef {
  return {
    modelFile: "",
    zOffset: 446,
    resolvedZOffset: 446,
    zOffsetLink: null,
    ...overrides,
  } as BGdef;
}

describe("the ground's origin", () => {
  it("is zoffset, in [StageInfo], for a stage that writes it", () => {
    expect(groundName(bgDef())).toBe("Ground (zoffset 446)");
    expect(groundSource(bgDef())).toEqual({
      kind: "named",
      name: "StageInfo",
      key: "zoffset",
    });
  });

  it("is the layer zoffsetlink names, its start added to zoffset: 446 - 120", () => {
    const linked = bgDef({ zOffsetLink: 100, resolvedZOffset: 326 });

    expect(groundName(linked)).toBe(
      "Ground (326: zoffset 446, moved by the layer with id 100)",
    );
    expect(groundSource(linked)).toEqual({
      kind: "named",
      name: "StageInfo",
      key: "zoffsetlink",
    });
  });

  it("is zoffset again when the link names no layer, or a layer that starts at 0", () => {
    expect(groundName(bgDef({ zOffsetLink: 100 }))).toBe(
      "Ground (zoffset 446)",
    );
  });

  it("is the model's place for a 3D stage whose zoffset the game does not read", () => {
    const model = bgDef({
      modelFile: "room.glb",
      zOffset: 660,
      resolvedZOffset: 612,
    });

    expect(groundName(model)).toBe("Ground (612, from the model's offset)");
    expect(groundSource(model)).toEqual({
      kind: "named",
      name: "Model",
      key: "offset",
    });
  });
});
