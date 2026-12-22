import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeStage,
  loadSpriteSheet,
  loadStage,
  openStage,
  placeBGElements,
  placeBGElementsOf,
  resetWasmBridgeForTests,
  resolveAnimationFrames,
  resolveBGBlends,
  resolveBGCtrlState,
  resolveSpritePixels,
} from "./bridge.ts";
import type { WasmBridgeOptions } from "./bridge.ts";

// The real WASM assets (public/wasm/, gitignored) are fetched via
// `npm run wasm:download -- <version>` before tests run in this
// environment. There is no running dev server under jsdom, so the fetch
// effects are injected as Node-backed stubs instead — see
// character-viewer-web's .vibe/decisions/002-wasm-bridge-loading-and-result-shape.md,
// whose loading strategy this bridge mirrors exactly.
const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testOptions: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "stage.wasm"))),
};

const testdataDir = path.resolve(import.meta.dirname, "testdata");
function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(testdataDir, name)));
}

const defBytes = fixture("sample.def");
const sffBytes = fixture("v1-basic.sff");

function textBytes(text: string): Uint8Array {
  return new Uint8Array(new TextEncoder().encode(text));
}

/** Makes one export of the loaded module answer `null`, as Go does after a recovered panic. */
function makeExportReturnNothing(name: string): void {
  const module = (
    globalThis as unknown as {
      OpenKakutouStage: Record<string, (...args: unknown[]) => unknown>;
    }
  ).OpenKakutouStage;
  vi.spyOn(module, name).mockReturnValue(null);
}

beforeEach(() => {
  resetWasmBridgeForTests();
});

describe("loadStage", () => {
  it("loads and instantiates the WASM module and returns a typed stage for valid input", async () => {
    const result = await loadStage(defBytes, testOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");

    expect(result.stage.bgDef.spriteFile).toBe("stage0.sff");
    expect(result.stage.bgDef.zOffset).toBe(220);
    expect(result.stage.elements).toHaveLength(3);
    // backlog item 009: the fixture's [StageInfo] section omits xscale/
    // yscale, so the real module defaults both to 1 (no scaling).
    expect(result.stage.bgDef.xScale).toBe(1);
    expect(result.stage.bgDef.yScale).toBe(1);
  });

  it("maps every JSON field of a non-trivial BG element to its typed shape", async () => {
    const result = await loadStage(defBytes, testOptions);
    if (!result.ok) throw new Error("expected ok result");

    const parallax = result.stage.elements?.[1];
    expect(parallax).toEqual({
      name: "cloud",
      type: "parallax",
      sprite: { group: 1, image: 0 },
      actionNumber: 0,
      layerNo: 0,
      id: 0,
      startX: 10,
      startY: 20,
      deltaX: 0.5,
      deltaY: 0.8,
      tileX: 0,
      tileY: 0,
      tileSpacingX: 0,
      tileSpacingY: 0,
      // Ikemen GO defaults the library applies to keys the .def omits.
      scaleStartX: 1,
      scaleStartY: 1,
      scaleDeltaX: 0,
      scaleDeltaY: 0,
      xScaleTop: 1,
      xScaleBottom: 1,
      window: null,
      windowDeltaX: 0,
      windowDeltaY: 0,
      yScaleStart: null,
      yScaleDelta: 0,
      // A parallax element reads spriteno, not actionno.
      noSprite: false,
      noAction: true,
      // Keys of stage v0.28: width and zoomdelta absent, no own motion.
      widthTop: 0,
      widthBottom: 0,
      zoomDelta: null,
      velocityX: 0,
      velocityY: 0,
      sinX: null,
      sinY: null,
      // No trans, alpha or mask written: all absent (stage v0.26).
      trans: null,
      alpha: null,
      mask: null,
    });
  });

  it("maps a BGCtrlDef group with its ctrlIds list and controllers", async () => {
    const result = await loadStage(fixture("sample-bgctrl.def"), testOptions);
    if (!result.ok) throw new Error("expected ok result");

    expect(result.stage.bgCtrlDefs).toHaveLength(2);
    expect(result.stage.bgCtrlDefs?.[0]).toMatchObject({
      name: "hide-sky",
      ctrlIds: [1],
      controllers: [
        { type: "visible", time: 10 },
        { type: "visible", time: 20 },
      ],
    });
  });

  it("reports a stage without any BGCtrlDef as having none", async () => {
    const result = await loadStage(defBytes, testOptions);
    if (!result.ok) throw new Error("expected ok result");

    expect(result.stage.bgCtrlDefs ?? []).toHaveLength(0);
  });

  it("maps the stage's name, and reports a missing author as an empty string", async () => {
    const result = await loadStage(defBytes, testOptions);
    if (!result.ok) throw new Error("expected ok result");

    expect(result.stage.name).toBe("Training Room");
    expect(result.stage.author).toBe("");
  });

  it("maps camera bounds and stage boundaries to their typed shape", async () => {
    const result = await loadStage(defBytes, testOptions);
    if (!result.ok) throw new Error("expected ok result");

    expect(result.stage.cameraBounds).toEqual({
      left: -180,
      right: 180,
      high: -240,
      low: 0,
    });
    expect(result.stage.stageBoundaries.left).toBe(-1000);
    expect(result.stage.stageBoundaries.right).toBe(1000);
  });

  it("maps a parsed [Begin Action N] block to its typed animation shape, keyed by action number", async () => {
    const result = await loadStage(defBytes, testOptions);
    if (!result.ok) throw new Error("expected ok result");

    const torch = result.stage.elements?.[2];
    expect(torch).toMatchObject({
      name: "torch",
      type: "anim",
      actionNumber: 200,
    });
    expect(result.stage.animations?.["200"]).toEqual({
      frames: [
        {
          sprite: { group: 0, image: 0 },
          time: 10,
          blend: "",
          offsetX: 0,
          offsetY: 0,
          flipH: false,
          flipV: false,
        },
        {
          sprite: { group: 0, image: 1 },
          time: 5,
          blend: "",
          offsetX: 0,
          offsetY: 0,
          flipH: false,
          flipV: false,
        },
      ],
      loopStart: 0,
    });
  });

  it("returns a typed error, not a thrown exception, for malformed .def bytes", async () => {
    const malformed = new Uint8Array(
      new TextEncoder().encode("[BGDef\nspr = x\n"),
    );

    const result = await loadStage(malformed, testOptions);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error result");
    expect(result.error.length).toBeGreaterThan(0);
  });

  it("returns an empty-but-typed stage, not an error, for empty input", async () => {
    // Empty bytes contain no section header at all, so nothing is
    // structurally wrong for the parser to reject — it's a valid,
    // degenerate stage (mirrors `stage`'s own zero-value-is-valid
    // guarantee, see docs/data-model.md), not a malformed one.
    const result = await loadStage(new Uint8Array(0), testOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.stage.bgDef.spriteFile).toBe("");
    // A nil Go slice marshals to JSON `null`, not `[]` — see the `elements`
    // field's own doc comment in types.ts.
    expect(result.stage.elements).toBeNull();
  });

  it("still works on a later call after a prior call errored", async () => {
    const malformed = new Uint8Array(
      new TextEncoder().encode("[BGDef\nspr = x\n"),
    );
    const errorResult = await loadStage(malformed, testOptions);
    expect(errorResult.ok).toBe(false);

    const okResult = await loadStage(defBytes, testOptions);
    expect(okResult.ok).toBe(true);
  });

  it("does not re-fetch or re-instantiate the module on a second call", async () => {
    let fetchCount = 0;
    const countingOptions: WasmBridgeOptions = {
      fetchWasmExecSource: async () => {
        fetchCount += 1;
        return testOptions.fetchWasmExecSource?.() ?? "";
      },
      fetchWasmBytes: testOptions.fetchWasmBytes,
    };

    await loadStage(defBytes, countingOptions);
    await loadStage(defBytes, countingOptions);

    expect(fetchCount).toBe(1);
  });
});

describe("resolveAnimationFrames", () => {
  it("resolves the sprite each of several requests should show, in order, in a single batched call", async () => {
    const result = await resolveAnimationFrames(
      [
        {
          animation: {
            frames: [
              { sprite: { group: 0, image: 0 }, time: 10 },
              { sprite: { group: 0, image: 1 }, time: 5 },
            ],
            loopStart: 0,
          },
          elapsedTicks: 0,
        },
        {
          animation: {
            frames: [
              { sprite: { group: 0, image: 0 }, time: 10 },
              { sprite: { group: 0, image: 1 }, time: 5 },
            ],
            loopStart: 0,
          },
          elapsedTicks: 12,
        },
      ],
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.sprites).toEqual([
      {
        group: 0,
        image: 0,
        offsetX: 0,
        offsetY: 0,
        flipH: false,
        flipV: false,
      },
      {
        group: 0,
        image: 1,
        offsetX: 0,
        offsetY: 0,
        flipH: false,
        flipV: false,
      },
    ]);
  });

  it("resolves a null animation (no matching block) to the blank sentinel instead of an error", async () => {
    const result = await resolveAnimationFrames(
      [{ animation: null, elapsedTicks: 0 }],
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.sprites).toEqual([
      {
        group: -1,
        image: -1,
        offsetX: 0,
        offsetY: 0,
        flipH: false,
        flipV: false,
      },
    ]);
  });

  it("resolves an animation with no frames to the blank sentinel, not an error, without affecting other requests in the same call", async () => {
    const result = await resolveAnimationFrames(
      [
        { animation: { frames: [], loopStart: 0 }, elapsedTicks: 0 },
        {
          animation: {
            frames: [{ sprite: { group: 2, image: 2 }, time: 10 }],
            loopStart: 0,
          },
          elapsedTicks: 0,
        },
      ],
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.sprites).toEqual([
      {
        group: -1,
        image: -1,
        offsetX: 0,
        offsetY: 0,
        flipH: false,
        flipV: false,
      },
      {
        group: 2,
        image: 2,
        offsetX: 0,
        offsetY: 0,
        flipH: false,
        flipV: false,
      },
    ]);
  });
});

describe("resolveBGCtrlState", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function controllerStage() {
    const result = await loadStage(fixture("sample-bgctrl.def"), testOptions);
    if (!result.ok) throw new Error("expected ok result");
    return result.stage;
  }

  it("resolves one array of per-element states per requested tick, in stage.elements order", async () => {
    const stage = await controllerStage();

    const result = await resolveBGCtrlState(stage, [0, 10, 20], testOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.states).toHaveLength(3);
    // sky: visible until the tick-10 controller hides it, shown again at tick 20.
    expect(result.states.map((tick) => tick[0]?.visible)).toEqual([
      true,
      false,
      true,
    ]);
    expect(result.states[0]?.map((state) => state.name)).toEqual([
      "sky",
      "torch",
    ]);
  });

  it("resolves a position offset and an animation action override for the targeted element", async () => {
    const stage = await controllerStage();

    const result = await resolveBGCtrlState(stage, [0, 5, 30], testOptions);

    if (!result.ok) throw new Error("expected ok result");
    const torchAt = (i: number) => result.states[i]?.[1];
    expect(torchAt(0)).toMatchObject({
      offsetX: 0,
      offsetY: 0,
      animAction: -1,
      enabled: true,
    });
    expect(torchAt(1)).toMatchObject({ offsetX: 7, offsetY: -3 });
    expect(torchAt(2)).toMatchObject({
      offsetX: 7,
      offsetY: -3,
      animAction: 300,
    });
  });

  it("returns a typed error when the module reports one", async () => {
    const stage = await controllerStage();
    const module = (
      globalThis as unknown as {
        OpenKakutouStage: { resolveBGCtrlState: (json: string) => unknown };
      }
    ).OpenKakutouStage;
    vi.spyOn(module, "resolveBGCtrlState").mockReturnValue({
      states: null,
      error: "bad request",
    });

    const result = await resolveBGCtrlState(stage, [0], testOptions);

    expect(result).toEqual({ ok: false, error: "bad request" });
  });

  it("returns a typed error when the module returns neither states nor an error", async () => {
    const stage = await controllerStage();
    const module = (
      globalThis as unknown as {
        OpenKakutouStage: { resolveBGCtrlState: (json: string) => unknown };
      }
    ).OpenKakutouStage;
    vi.spyOn(module, "resolveBGCtrlState").mockReturnValue({
      states: null,
      error: null,
    });

    const result = await resolveBGCtrlState(stage, [0], testOptions);

    expect(result.ok).toBe(false);
  });
});

describe("resolveBGBlends", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const blendDef = [
    "[BGDef]",
    "spr = stage0.sff",
    "",
    "[BG grade]",
    "type = normal",
    "spriteno = 0,0",
    "layerno = 1",
    "trans = addalpha",
    "alpha = 156,256",
    "",
    "[BG plain]",
    "type = normal",
    "spriteno = 0,0",
    "",
    "[BG flare]",
    "type = anim",
    "actionno = 5",
    "layerno = 1",
    "",
    "[Begin Action 5]",
    "0,0, 0,0, 10",
    "0,1, 0,0, 10, , AS128D64",
    "",
  ].join("\n");

  async function blendStage() {
    const result = await loadStage(textBytes(blendDef), testOptions);
    if (!result.ok) throw new Error("expected ok result");
    return result.stage;
  }

  it("gives the factors in effect for a layer, a plain layer and the frames of an animated one, in order", async () => {
    const stage = await blendStage();
    const [grade, plain, flare] = stage.elements ?? [];
    if (!grade || !plain || !flare) throw new Error("expected 3 elements");
    const flareAnimation = stage.animations?.["5"] ?? null;

    const result = await resolveBGBlends(
      [
        { element: grade, animation: null, elapsedTicks: 0 },
        { element: plain, animation: null, elapsedTicks: 0 },
        { element: flare, animation: flareAnimation, elapsedTicks: 0 },
        { element: flare, animation: flareAnimation, elapsedTicks: 12 },
      ],
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    // addalpha 156,256: dst is clamped to 255 (stage.go:425-433).
    expect(result.blends[0]).toEqual({
      mode: "add",
      src: 156,
      dst: 255,
      masked: true,
    });
    // A static sprite without mask is drawn opaque, palette index 0 included.
    expect(result.blends[1]).toEqual({
      mode: "none",
      src: 255,
      dst: 0,
      masked: false,
    });
    expect(result.blends[2]).toEqual({
      mode: "none",
      src: 255,
      dst: 0,
      masked: true,
    });
    // Frame 2 says AS128D64: add, 128 + 64 is not 256.
    expect(result.blends[3]).toEqual({
      mode: "add",
      src: 128,
      dst: 64,
      masked: true,
    });
  });

  it("returns a typed error when the module reports one", async () => {
    await loadStage(defBytes, testOptions);
    const module = (
      globalThis as unknown as {
        OpenKakutouStage: Record<string, (...args: unknown[]) => unknown>;
      }
    ).OpenKakutouStage;
    vi.spyOn(module, "resolveBGBlends").mockReturnValue({
      blends: null,
      error: "bad request",
    });

    const result = await resolveBGBlends([], testOptions);

    expect(result).toEqual({ ok: false, error: "bad request" });
  });

  it("returns a typed error when the module returns neither blends nor an error", async () => {
    await loadStage(defBytes, testOptions);
    const module = (
      globalThis as unknown as {
        OpenKakutouStage: Record<string, (...args: unknown[]) => unknown>;
      }
    ).OpenKakutouStage;
    vi.spyOn(module, "resolveBGBlends").mockReturnValue({
      blends: null,
      error: null,
    });

    const result = await resolveBGBlends([], testOptions);

    expect(result.ok).toBe(false);
  });

  it("returns a typed error when the export answers null after an internal error", async () => {
    await loadStage(defBytes, testOptions);
    makeExportReturnNothing("resolveBGBlends");

    const result = await resolveBGBlends([], testOptions);

    expect(result).toEqual({
      ok: false,
      error:
        "OpenKakutouStage.resolveBGBlends returned nothing (internal error in the module)",
    });
  });
});

describe("loadSpriteSheet", () => {
  it("returns typed sprite groups with each sprite's size and axis for a valid sheet", async () => {
    const result = await loadSpriteSheet(sffBytes, testOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.spriteGroups).toEqual([
      {
        index: 0,
        sprites: [
          {
            group: 0,
            image: 0,
            width: 57,
            height: 103,
            axisX: 25,
            axisY: 99,
            palette: 0,
          },
        ],
      },
    ]);
  });

  it("returns a typed error instead of throwing when the bytes are malformed", async () => {
    const result = await loadSpriteSheet(
      textBytes("this is not a valid .sff file"),
      testOptions,
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected an error result");
    expect(result.error.length).toBeGreaterThan(0);
  });
});

describe("resolveSpritePixels", () => {
  it("decodes real pixel data for a valid sprite request", async () => {
    const [result] = await resolveSpritePixels(
      sffBytes,
      [[0, 0]],
      null,
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.width).toBe(57);
    expect(result.height).toBe(103);
    expect(result.pixels.length).toBe(57 * 103 * 4);
  });

  it("reports a per-request error for a sprite absent from the sheet, without failing the whole batch", async () => {
    const [missing, present] = await resolveSpritePixels(
      sffBytes,
      [
        [9, 9],
        [0, 0],
      ],
      null,
      testOptions,
    );

    expect(missing.ok).toBe(false);
    expect(present.ok).toBe(true);
  });
});

describe("placeBGElements", () => {
  const placeDef = [
    "[StageInfo]",
    "localcoord = 320,240",
    "zoffset = 200",
    "",
    "[BGDef]",
    "spr = stage0.sff",
    "",
    "[BG near]",
    "type = normal",
    "spriteno = 0,0",
    "start = 10,20",
    "",
    "[BG row]",
    "type = normal",
    "spriteno = 0,0",
    "start = 10,100",
    "tile = 3",
    "",
  ].join("\n");
  const sprite = {
    width: 100,
    height: 50,
    axisX: 50,
    axisY: 30,
    offsetX: 0,
    offsetY: 0,
    flipH: false,
    flipV: false,
  };

  async function placeStage() {
    const result = await loadStage(textBytes(placeDef), testOptions);
    if (!result.ok) throw new Error("expected ok result");
    return result.stage;
  }

  it("places every element in one call, in element order, in view pixels", async () => {
    const stage = await placeStage();

    const result = await placeBGElements(
      stage,
      0,
      { x: 0, y: 0, zoom: 1 },
      { width: 320, height: 240 },
      [sprite, sprite],
      testOptions,
    );

    if (!result.ok) throw new Error(result.error);
    // Worked by hand from Ikemen GO: x = 160 + 10 - 50, y = 20 - 30.
    expect(result.placements[0]).toMatchObject({
      drawn: true,
      x: 120,
      y: -10,
      width: 100,
      height: 50,
    });
    // tile = 3 on x only: copies at 120, 220 and 320, the last one off the view.
    expect(result.placements[1]).toMatchObject({
      firstX: 0,
      countX: 2,
      stepX: 100,
      countY: 1,
    });
  });

  it("moves a layer by the camera, and does not draw an element without a sprite entry", async () => {
    const stage = await placeStage();

    const result = await placeBGElements(
      stage,
      0,
      { x: 40, y: 0, zoom: 1 },
      { width: 320, height: 240 },
      [sprite],
      testOptions,
    );

    if (!result.ok) throw new Error(result.error);
    expect(result.placements[0]?.x).toBe(80);
    expect(result.placements[1]?.drawn).toBe(false);
  });

  it("returns the frame's offset and flips from resolveAnimationFrames", async () => {
    const result = await resolveAnimationFrames(
      [
        {
          animation: {
            frames: [
              {
                sprite: { group: 3, image: 1 },
                time: 5,
                offsetX: 7,
                offsetY: -2,
                flipH: true,
                flipV: false,
              } as never,
            ],
            loopStart: 0,
          },
          elapsedTicks: 0,
        },
      ],
      testOptions,
    );

    if (!result.ok) throw new Error(result.error);
    expect(result.sprites[0]).toMatchObject({
      group: 3,
      image: 1,
      offsetX: 7,
      offsetY: -2,
      flipH: true,
      flipV: false,
    });
  });
});

describe("a stage opened once", () => {
  const openDef = [
    "[StageInfo]",
    "localcoord = 320,240",
    "zoffset = 200",
    "",
    "[BGDef]",
    "spr = stage0.sff",
    "",
    "[BG near]",
    "type = normal",
    "spriteno = 0,0",
    "start = 10,20",
    "",
    "[BG mover]",
    "type = normal",
    "spriteno = 0,0",
    "start = 10,100",
    "id = 5",
    "",
    "[BGCtrlDef moving]",
    "ctrlID = 5",
    "",
    "[BGCtrl step]",
    "type = posadd",
    "time = 0,1000",
    "x = 2",
    "",
  ].join("\n");
  const sprite = {
    width: 100,
    height: 50,
    axisX: 50,
    axisY: 30,
    offsetX: 0,
    offsetY: 0,
    flipH: false,
    flipV: false,
  };
  const camera = { x: 0, y: 0, zoom: 1 };
  const view = { width: 320, height: 240 };

  async function openedStage() {
    const loaded = await loadStage(textBytes(openDef), testOptions);
    if (!loaded.ok) throw new Error(loaded.error);
    return loaded.stage;
  }

  it("places the layers as the stage sent whole is placed, at a tick the controllers moved them", async () => {
    const stage = await openedStage();
    const opened = await openStage(stage, testOptions);
    if (!opened.ok) throw new Error(opened.error);

    const viaHandle = await placeBGElementsOf(
      opened.handle,
      30,
      camera,
      view,
      [sprite, sprite],
      testOptions,
    );
    const whole = await placeBGElements(
      stage,
      30,
      camera,
      view,
      [sprite, sprite],
      testOptions,
    );

    if (!viaHandle.ok) throw new Error(viaHandle.error);
    if (!whole.ok) throw new Error(whole.error);
    expect(viaHandle.placements).toEqual(whole.placements);
    // Worked by hand: posadd 2 on each of the 31 ticks 0..30 moves "mover"
    // from x = 160 + 10 - 50 = 120 to 120 + 62 = 182; "near" has no controller.
    expect(viaHandle.placements[0]?.x).toBe(120);
    expect(viaHandle.placements[1]?.x).toBe(182);
    expect((await closeStage(opened.handle, testOptions)).ok).toBe(true);
  });

  it("goes back in time: a tick before the last one placed gives what it gave the first time", async () => {
    const stage = await openedStage();
    const opened = await openStage(stage, testOptions);
    if (!opened.ok) throw new Error(opened.error);
    const place = async (tick: number) => {
      const result = await placeBGElementsOf(
        opened.handle,
        tick,
        camera,
        view,
        [sprite, sprite],
        testOptions,
      );
      if (!result.ok) throw new Error(result.error);
      return result.placements[1]?.x;
    };

    const first = await place(10);
    await place(40);
    const back = await place(10);
    const restart = await place(0);

    expect(first).toBe(120 + 2 * 11);
    expect(back).toBe(first);
    expect(restart).toBe(120 + 2);
    await closeStage(opened.handle, testOptions);
  });

  it("frees the handle: a second close and a placement on it are typed errors", async () => {
    const stage = await openedStage();
    const opened = await openStage(stage, testOptions);
    if (!opened.ok) throw new Error(opened.error);

    const first = await closeStage(opened.handle, testOptions);
    const second = await closeStage(opened.handle, testOptions);
    const placed = await placeBGElementsOf(
      opened.handle,
      0,
      camera,
      view,
      [sprite, sprite],
      testOptions,
    );

    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false });
    expect(placed).toMatchObject({ ok: false });
  });

  it("returns the animation's elapsed ticks from resolveBGCtrlState", async () => {
    const stage = await openedStage();

    const result = await resolveBGCtrlState(stage, [0, 7], testOptions);

    if (!result.ok) throw new Error(result.error);
    expect(result.states[1]?.[0]).toMatchObject({ animElapsed: 7 });
  });
});

describe("a module export that answers null after an internal error", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("makes loadStage return a typed error", async () => {
    await loadStage(defBytes, testOptions);
    makeExportReturnNothing("load");

    const result = await loadStage(defBytes, testOptions);

    expect(result.ok).toBe(false);
  });

  it("makes loadSpriteSheet return a typed error", async () => {
    await loadStage(defBytes, testOptions);
    makeExportReturnNothing("loadSpriteSheet");

    const result = await loadSpriteSheet(sffBytes, testOptions);

    expect(result.ok).toBe(false);
  });

  it("makes resolveAnimationFrames return a typed error", async () => {
    await loadStage(defBytes, testOptions);
    makeExportReturnNothing("resolveAnimationFrames");

    const result = await resolveAnimationFrames([], testOptions);

    expect(result.ok).toBe(false);
  });

  it("makes resolveBGCtrlState return a typed error", async () => {
    const loaded = await loadStage(defBytes, testOptions);
    if (!loaded.ok) throw new Error("expected ok result");
    makeExportReturnNothing("resolveBGCtrlState");

    const result = await resolveBGCtrlState(loaded.stage, [0], testOptions);

    expect(result.ok).toBe(false);
  });

  it("makes placeBGElements return a typed error", async () => {
    const loaded = await loadStage(defBytes, testOptions);
    if (!loaded.ok) throw new Error("expected ok result");
    makeExportReturnNothing("placeBGElements");

    const result = await placeBGElements(
      loaded.stage,
      0,
      { x: 0, y: 0, zoom: 1 },
      { width: 320, height: 240 },
      [],
      testOptions,
    );

    expect(result.ok).toBe(false);
  });

  it("makes resolveSpritePixels return one typed error per request", async () => {
    await loadStage(defBytes, testOptions);
    makeExportReturnNothing("resolveSprites");

    const results = await resolveSpritePixels(
      sffBytes,
      [
        [0, 0],
        [0, 1],
      ],
      null,
      testOptions,
    );

    expect(results.map((r) => r.ok)).toEqual([false, false]);
  });
});
