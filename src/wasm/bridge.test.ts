import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeSheet,
  closeStage,
  drawStage,
  loadStage,
  openSheet,
  openStage,
  resetWasmBridgeForTests,
  resolveSheetSprite,
  sectionSources,
  setStageSprites,
  sheetSpritePNG,
} from "./bridge.ts";
import type { OpenedSheet, WasmBridgeOptions } from "./bridge.ts";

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
      // stage v0.37+: the sample names no mugenversion, so the layer floors the
      // camera position as Ikemen GO does; v0.3x also reports a layer's video.
      roundPos: true,
      video: null,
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
      // stage v0.41: no positionlink and no maskwindow written.
      positionLink: false,
      maskWindow: null,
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

  it("refuses no text, as Ikemen GO: a header that does not close is skipped, and hasBGDef says the file is no stage", async () => {
    const unclosed = new Uint8Array(
      new TextEncoder().encode("[BGDef\nspr = x\n"),
    );

    const result = await loadStage(unclosed, testOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.hasBGDef).toBe(false);
  });

  it("says a file with a [BGDef] section is a stage, with the versions Ikemen GO reads", async () => {
    const result = await loadStage(defBytes, testOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.hasBGDef).toBe(true);
    expect(result.versions).toEqual({ mugen: [0, 5], ikemen: [0, 0, 0] });
  });

  it("reads the versions written in [Info]", async () => {
    const written = new TextEncoder().encode(
      "[Info]\nmugenversion = 1.1\nikemenversion = 0.99.1\n[BGDef]\nspr = a.sff\n",
    );

    const result = await loadStage(new Uint8Array(written), testOptions);

    if (!result.ok) throw new Error("expected ok result");
    expect(result.versions).toEqual({ mugen: [1, 1], ikemen: [0, 99, 1] });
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

describe("a stage opened once and drawn by tick", () => {
  const drawDef = [
    "[StageInfo]",
    "localcoord = 320,240",
    "zoffset = 200",
    "",
    "[BGDef]",
    "spr = stage0.sff",
    "",
    "[BG back]",
    "type = normal",
    "spriteno = 0,0",
    "layerno = 0",
    "start = 10,20",
    "",
    "[BG glow]",
    "type = normal",
    "spriteno = 1,0",
    "layerno = 0",
    "start = 10,20",
    "trans = add",
    "alpha = 128,128",
    "",
    "[BG mover]",
    "type = normal",
    "spriteno = 0,0",
    "layerno = -1",
    "start = 10,100",
    "id = 5",
    "",
    "[BG torch]",
    "type = anim",
    "actionno = 200",
    "start = 0,0",
    "",
    "[BG ghost]",
    "type = anim",
    "actionno = 999",
    "start = 0,0",
    "",
    "[BGCtrlDef moving]",
    "ctrlID = 5",
    "",
    "[BGCtrl step]",
    "type = posadd",
    "time = 0,1000",
    "x = 2",
    "",
    "[Begin Action 200]",
    "2,0, 0,0, 10",
    "2,1, 0,0, 5",
    "",
  ].join("\n");
  // group, image, width, height, axisX, axisY
  const sheet = [
    { group: 0, image: 0, width: 100, height: 50, axisX: 50, axisY: 30 },
    { group: 1, image: 0, width: 20, height: 20, axisX: 0, axisY: 0 },
    { group: 2, image: 0, width: 40, height: 40, axisX: 0, axisY: 0 },
    { group: 2, image: 1, width: 30, height: 30, axisX: 0, axisY: 0 },
  ].map((sprite) => ({ ...sprite, palette: 0 }));
  const camera = { x: 0, y: 0, zoom: 1 };
  const view = { width: 320, height: 240 };

  async function opened(withSprites = true) {
    const loaded = await loadStage(textBytes(drawDef), testOptions);
    if (!loaded.ok) throw new Error(loaded.error);
    const result = await openStage(loaded.stage, testOptions);
    if (!result.ok) throw new Error(result.error);
    if (withSprites) {
      const set = await setStageSprites(result.handle, sheet, testOptions);
      if (!set.ok) throw new Error(set.error);
    }
    return result.handle;
  }

  async function draw(handle: number, tick: number) {
    const result = await drawStage(handle, tick, camera, view, testOptions);
    if (!result.ok) throw new Error(result.error);
    return result.layers;
  }

  it("gives the layers to draw back to front, each with its sprite, place and blend", async () => {
    const handle = await opened();

    const layers = await draw(handle, 0);

    // layerno -1 first ("mover"), then file order: back, glow, torch at its
    // first frame; "ghost" has no action 999 and is not drawn.
    expect(layers.map((layer) => layer.index)).toEqual([2, 0, 1, 3]);
    expect(layers.map((layer) => [layer.group, layer.image])).toEqual([
      [0, 0],
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(layers.every((layer) => !layer.placeholder)).toBe(true);
    // Worked by hand: x = 160 + 10 - 50 for "back", y = 20 - 30; "mover" has
    // had one posadd 2 on tick 0.
    expect(layers[1]?.placement).toMatchObject({
      drawn: true,
      x: 120,
      y: -10,
      width: 100,
      height: 50,
    });
    expect(layers[0]?.placement.x).toBe(122);
    // trans = add with alpha 128,128: a sum of 256 becomes 255 (stage's
    // ResolveBGBlend), so the destination weighs 127.
    expect(layers[2]?.blend).toMatchObject({ mode: "add", src: 128, dst: 127 });
    expect(layers[1]?.blend).toMatchObject({ mode: "none" });
    await closeStage(handle, testOptions);
  });

  it("follows the animation: the second frame of the action shows after its first one's 10 ticks", async () => {
    const handle = await opened();

    const early = await draw(handle, 9);
    const later = await draw(handle, 10);

    expect(early.find((layer) => layer.index === 3)?.image).toBe(0);
    expect(later.find((layer) => layer.index === 3)?.image).toBe(1);
    await closeStage(handle, testOptions);
  });

  it("goes back in time: a tick before the last one drawn gives what it gave the first time", async () => {
    const handle = await opened();

    const first = await draw(handle, 10);
    await draw(handle, 40);
    const back = await draw(handle, 10);
    const restart = await draw(handle, 0);

    expect(back).toEqual(first);
    expect(restart[0]?.placement.x).toBe(122);
    expect(first[0]?.placement.x).toBe(120 + 2 * 11);
    await closeStage(handle, testOptions);
  });

  it("marks every layer a placeholder when no sprite table was given", async () => {
    const handle = await opened(false);

    const layers = await draw(handle, 0);

    expect(layers.length).toBeGreaterThan(0);
    expect(layers.every((layer) => layer.placeholder)).toBe(true);
    await closeStage(handle, testOptions);
  });

  it("marks a layer whose sprite is not in the table a placeholder", async () => {
    const handle = await opened(false);
    const without = sheet.filter((sprite) => sprite.group !== 1);
    const set = await setStageSprites(handle, without, testOptions);
    if (!set.ok) throw new Error(set.error);

    const layers = await draw(handle, 0);

    expect(
      layers.map((layer) => [layer.group, layer.image, layer.placeholder]),
    ).toEqual([
      [0, 0, false],
      [0, 0, false],
      [1, 0, true],
      [2, 0, false],
    ]);
    await closeStage(handle, testOptions);
  });

  it("frees the handle: a second close, a table and a draw on it are typed errors", async () => {
    const handle = await opened();

    const first = await closeStage(handle, testOptions);
    const second = await closeStage(handle, testOptions);
    const table = await setStageSprites(handle, sheet, testOptions);
    const drawn = await drawStage(handle, 0, camera, view, testOptions);

    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false });
    expect(table).toMatchObject({ ok: false });
    expect(drawn).toMatchObject({ ok: false });
  });
});

/** Opens a sheet that must open. */
async function openedSheet(bytes: Uint8Array): Promise<OpenedSheet> {
  const result = await openSheet(bytes, testOptions);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("openSheet", () => {
  it("returns a handle and the sheet's sprites, each with its size, axis and storage format", async () => {
    const result = await openedSheet(sffBytes);

    expect(result.handle).toBeGreaterThan(0);
    expect(result.sprites).toEqual([
      {
        group: 0,
        image: 0,
        width: 57,
        height: 103,
        axisX: 25,
        axisY: 99,
        palette: 0,
        format: 1,
      },
    ]);
  });

  it("returns a typed error instead of throwing when the bytes are malformed", async () => {
    const result = await openSheet(
      textBytes("this is not a valid .sff file"),
      testOptions,
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected an error result");
    expect(result.error.length).toBeGreaterThan(0);
  });
});

describe("sheetSpritePNG", () => {
  it("gives a sprite the sheet stores as a PNG as a PNG file", async () => {
    const { handle, sprites } = await openedSheet(fixture("v2-png.sff"));

    for (const { group, image } of sprites) {
      const png = sheetSpritePNG(handle, group, image);
      expect(Array.from(png?.slice(0, 4) ?? [])).toEqual([
        0x89, 0x50, 0x4e, 0x47,
      ]);
    }
    expect(sprites.map((sprite) => sprite.format)).toEqual([10, 11, 12]);
  });

  it("gives null for a sprite stored otherwise, or that the sheet lacks", async () => {
    const { handle } = await openedSheet(sffBytes);

    expect(sheetSpritePNG(handle, 0, 0)).toBeNull();
    expect(sheetSpritePNG(handle, 9, 9)).toBeNull();
  });
});

describe("resolveSheetSprite", () => {
  it("decodes a sprite of an opened sheet", async () => {
    const { handle } = await openedSheet(sffBytes);

    const result = resolveSheetSprite(handle, 0, 0);

    if (!result.ok) throw new Error(result.error);
    expect([result.width, result.height]).toEqual([57, 103]);
    expect(result.pixels.length).toBe(57 * 103 * 4);
  });

  it("reports a sprite absent from the sheet, and a sheet that was closed", async () => {
    const { handle } = await openedSheet(sffBytes);
    expect(resolveSheetSprite(handle, 9, 9).ok).toBe(false);

    closeSheet(handle);

    expect(resolveSheetSprite(handle, 0, 0).ok).toBe(false);
  });
});

describe("what the library reads of a layer and of the background", () => {
  const written = [
    "[Info]",
    "mugenversion = 1.1",
    "[BGDef]",
    "spr = a.sff",
    "bgclearcolor = 10, 20, 30",
    "debugbg = 1",
    "",
    "[BG back]",
    "type = normal",
    "start = 0, 100",
    "",
    "[BG linked]",
    "type = normal",
    "positionlink = 1",
    "maskwindow = -50, 10, 50, 90",
  ].join("\n");

  it("gives the clear colour, debugbg, positionlink and maskwindow as the library reads them", async () => {
    const result = await loadStage(
      new Uint8Array(new TextEncoder().encode(written)),
      testOptions,
    );

    if (!result.ok) throw new Error("expected ok result");
    expect(result.stage.bgDef.clearColor).toEqual({ r: 10, g: 20, b: 30 });
    expect(result.stage.bgDef.debugBG).toBe(true);
    const [back, linked] = result.stage.elements ?? [];
    expect(back?.positionLink).toBe(false);
    expect(back?.maskWindow).toBeNull();
    expect(linked?.positionLink).toBe(true);
    expect(linked?.maskWindow).toEqual([-50, 10, 50, 90]);
  });
});

describe("sectionSources", () => {
  it("gives the lines of each section and key the library read, in file order", async () => {
    const text = "[Info]\nname = x\n\n[BG a]\ntype = normal\nstart = 1,2\n";

    const result = await sectionSources(
      new Uint8Array(new TextEncoder().encode(text)),
      testOptions,
    );

    expect(result).toEqual({
      ok: true,
      sections: [
        {
          kind: "named",
          name: "info",
          index: 0,
          firstLine: 1,
          lastLine: 2,
          keys: [{ key: "name", line: 2 }],
        },
        {
          kind: "element",
          name: "a",
          index: 0,
          firstLine: 4,
          lastLine: 6,
          keys: [
            { key: "type", line: 5 },
            { key: "start", line: 6 },
          ],
        },
      ],
    });
  });

  it("makes a typed error of an export that answered nothing", async () => {
    await loadStage(defBytes, testOptions);
    makeExportReturnNothing("sectionSources");

    const result = await sectionSources(defBytes, testOptions);

    expect(result.ok).toBe(false);
    vi.restoreAllMocks();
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

  it("makes openSheet and resolveSheetSprite return a typed error, and sheetSpritePNG no PNG", async () => {
    const { handle } = await openedSheet(fixture("v2-png.sff"));
    makeExportReturnNothing("openSheet");
    makeExportReturnNothing("resolveSheetSprite");
    makeExportReturnNothing("sheetSpritePNG");

    const opened = await openSheet(sffBytes, testOptions);

    expect(opened.ok).toBe(false);
    expect(resolveSheetSprite(handle, 5, 0).ok).toBe(false);
    expect(sheetSpritePNG(handle, 5, 0)).toBeNull();
  });

  it("makes openStage, setStageSprites, drawStage and closeStage return a typed error", async () => {
    const loaded = await loadStage(defBytes, testOptions);
    if (!loaded.ok) throw new Error("expected ok result");
    const camera = { x: 0, y: 0, zoom: 1 };
    const view = { width: 320, height: 240 };

    makeExportReturnNothing("openStage");
    const open = await openStage(loaded.stage, testOptions);
    makeExportReturnNothing("setStageSprites");
    const table = await setStageSprites(1, [], testOptions);
    makeExportReturnNothing("drawStage");
    const drawn = await drawStage(1, 0, camera, view, testOptions);
    makeExportReturnNothing("closeStage");
    const closed = await closeStage(1, testOptions);

    expect([open.ok, table.ok, drawn.ok, closed.ok]).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });
});
