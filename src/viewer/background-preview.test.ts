import { beforeEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";
import type {
  SheetListResult,
  SpriteHandlers,
  SpriteImageResult,
  SpriteRequests,
  SpriteSource,
} from "../wasm/sprite-source.ts";
import type {
  BGAnimation,
  BGElement,
  BGPlacement,
  DrawnLayer,
  Sprite,
  StageData,
} from "../wasm/types.ts";
import type { DrawCommand } from "./background-composition.ts";
import {
  type BackgroundPreviewOptions,
  renderBackgroundPreview,
} from "./background-preview.ts";

// The module's `openStage`, `setStageSprites`, `drawStage` and `closeStage` are
// replaced by fakes, so these tests are about what the preview asks the module
// (the stage once, the sheet's table once, then tick, camera and view) and
// draws from its answer; what the module chooses (frame, blend, place, order)
// is tested in bridge.test.ts against the real module. `drawStage` is the
// fake that answers one layer for each element whose sprite is in the table, at
// its start plus the camera, back to front by `layerNo`; a test gives its own
// answer with `drawStage.mockResolvedValue`.
const openStage = vi.hoisted(() => vi.fn());
const setStageSprites = vi.hoisted(() => vi.fn());
const drawStage = vi.hoisted(() => vi.fn());
const closeStage = vi.hoisted(() => vi.fn());
const openedStages = vi.hoisted(() => new Map<number, unknown>());
const spriteTables = vi.hoisted(() => new Map<number, unknown>());
vi.mock("../wasm/bridge.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../wasm/bridge.ts")>()),
  openStage,
  setStageSprites,
  drawStage,
  closeStage,
}));

function fakePlacement(overrides: Partial<BGPlacement> = {}): BGPlacement {
  return {
    drawn: true,
    x: 0,
    y: 0,
    width: 40,
    height: 20,
    bottomX: 0,
    bottomWidth: 40,
    firstX: 0,
    countX: 1,
    stepX: 40,
    bottomStepX: 40,
    firstY: 0,
    countY: 1,
    stepY: 20,
    clipX: 0,
    clipY: 0,
    clipW: 320,
    clipH: 240,
    ...overrides,
  };
}

const OPAQUE = { mode: "none" as const, src: 255, dst: 0, masked: true };

function fakeLayer(overrides: Partial<DrawnLayer> = {}): DrawnLayer {
  return {
    index: 0,
    group: 0,
    image: 0,
    placeholder: false,
    placement: fakePlacement(),
    blend: OPAQUE,
    ...overrides,
  };
}

/** What the fake module draws for a stage at a camera: the sprite of an element is its own, or the first frame of its action's animation. */
function fakeLayers(
  stage: StageData,
  table: readonly Sprite[],
  camera: { x: number; y: number },
): DrawnLayer[] {
  const layers: DrawnLayer[] = [];
  (stage.elements ?? []).forEach((el, index) => {
    let ref: { group: number; image: number } | undefined = el.sprite;
    if (el.type === "anim") {
      ref = stage.animations?.[String(el.actionNumber)]?.frames[0]?.sprite;
    }
    if (ref === undefined) return;
    const known = table.find(
      (sprite) => sprite.group === ref?.group && sprite.image === ref?.image,
    );
    const x = el.startX + camera.x;
    layers.push(
      fakeLayer({
        index,
        group: ref.group,
        image: ref.image,
        placeholder: known === undefined,
        placement: fakePlacement({
          x,
          y: el.startY + camera.y,
          bottomX: x,
          width: known?.width ?? 32,
          bottomWidth: known?.width ?? 32,
          height: known?.height ?? 32,
        }),
      }),
    );
  });
  return layers
    .map((layer, order) => ({ layer, order }))
    .sort(
      (a, b) =>
        (stage.elements?.[a.layer.index]?.layerNo ?? 0) -
          (stage.elements?.[b.layer.index]?.layerNo ?? 0) || a.order - b.order,
    )
    .map(({ layer }) => layer);
}

function fakeDrawStage(
  handle: number,
  _tick: number,
  camera: { x: number; y: number },
): Promise<{ ok: boolean; layers: DrawnLayer[]; error?: string }> {
  const stage = openedStages.get(handle) as StageData | undefined;
  if (stage === undefined) {
    return Promise.resolve({ ok: false, layers: [], error: "unknown handle" });
  }
  const table = (spriteTables.get(handle) ?? []) as Sprite[];
  return Promise.resolve({
    ok: true,
    layers: fakeLayers(stage, table, camera),
  });
}

// The module hides every layer while a controller says so; ticks 10 to 19 here.
function drawingHidingBetween10And20(
  handle: number,
  tick: number,
  camera: { x: number; y: number },
) {
  return fakeDrawStage(handle, tick, camera).then((answer) => ({
    ...answer,
    layers: tick >= 10 && tick < 20 ? [] : answer.layers,
  }));
}

beforeEach(() => {
  openedStages.clear();
  spriteTables.clear();
  let nextHandle = 1;
  openStage.mockReset();
  openStage.mockImplementation((stage: unknown) => {
    const handle = nextHandle++;
    openedStages.set(handle, stage);
    return Promise.resolve({ ok: true, handle });
  });
  setStageSprites.mockReset();
  setStageSprites.mockImplementation((handle: number, sprites: unknown) => {
    spriteTables.set(handle, sprites);
    return Promise.resolve({ ok: true });
  });
  drawStage.mockReset();
  drawStage.mockImplementation(fakeDrawStage);
  closeStage.mockReset();
  closeStage.mockImplementation((handle: number) => {
    openedStages.delete(handle);
    return Promise.resolve({ ok: true });
  });
});

function element(overrides: Partial<BGElement> = {}): BGElement {
  return {
    name: "sky",
    type: "normal",
    sprite: { group: 0, image: 0 },
    actionNumber: 0,
    layerNo: 0,
    startX: 0,
    startY: 0,
    deltaX: 0,
    deltaY: 0,
    tileX: 0,
    tileY: 0,
    tileSpacingX: 0,
    tileSpacingY: 0,
    ...overrides,
  };
}

function stageWith(
  elements: BGElement[] | null,
  animations: Record<string, BGAnimation> | null = null,
): StageData {
  return {
    name: "Training Room",
    author: "",
    bgDef: {
      spriteFile: "stage0.sff",
      localCoordWidth: 320,
      localCoordHeight: 240,
      zOffset: 0,
      zoomOut: 0,
      zoomIn: 0,
      modelFile: "",
      near: 0,
      far: 0,
      fov: 0,
      yShift: 0,
      xScale: 1,
      yScale: 1,
    },
    elements,
    animations,
    bgCtrlDefs: null,
    cameraBounds: { left: 0, right: 0, high: 0, low: 0 },
    stageBoundaries: { left: 0, right: 0, topBound: 0, bottomBound: 0 },
    model: {
      offsetX: 0,
      offsetY: 0,
      offsetZ: 0,
      scaleX: 0,
      scaleY: 0,
      scaleZ: 0,
      environment: "",
      environmentIntensity: 0,
    },
    scaling: {
      depthToScreen: 0,
      topZ: 0,
      bottomZ: 0,
      topScale: 0,
      bottomScale: 0,
    },
    playerStartZ: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0, p7: 0, p8: 0 },
  };
}

/** A source that gives `sheet`, then for each sprite asked the image of the same rank in it, once each. */
function stubSprites(
  sheet: SheetListResult,
  images: SpriteImageResult[],
  asked: (requests: SpriteRequests) => void = () => {},
): SpriteSource {
  return (_sff, handlers) => {
    let cancelled = false;
    const later = (answer: () => void): void => {
      void Promise.resolve().then(() => {
        if (!cancelled) answer();
      });
    };
    later(() => handlers.onSheet(sheet));
    return {
      decode(requests) {
        asked(requests);
        later(() => {
          for (const [group, image] of requests) {
            const rank = sheet.ok
              ? sheet.sprites.findIndex(
                  (sprite) => sprite.group === group && sprite.image === image,
                )
              : -1;
            const result = images[rank];
            if (result !== undefined) handlers.onSprite(group, image, result);
          }
          handlers.onDone();
        });
      },
      cancel: () => {
        cancelled = true;
      },
    };
  };
}

const oneValidSprite: SheetListResult = {
  ok: true,
  sprites: [
    {
      group: 0,
      image: 0,
      width: 40,
      height: 20,
      axisX: 0,
      axisY: 0,
      palette: 0,
      format: 2,
    },
  ],
};

const onePixelResult: SpriteImageResult[] = [
  { ok: true, image: new Uint8Array(40 * 20 * 4), width: 40, height: 20 },
];

describe("renderBackgroundPreview", () => {
  it("renders nothing when no stage is loaded", () => {
    const root = document.createElement("div");
    root.textContent = "placeholder";

    renderBackgroundPreview(root, null, null, {});

    expect(root.textContent).toBe("");
  });

  it("shows an explicit empty state, not a blank canvas, for a stage with zero BG elements", () => {
    const root = document.createElement("div");

    renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {});

    const empty = root.querySelector(".background-preview__empty");
    expect(empty?.localName).toBe("wuik-empty-state");
    expect(empty?.getAttribute("description")).toBe(
      "No BG elements configured.",
    );
    expect(root.querySelector("canvas")).toBeNull();
  });

  it("treats a null elements array the same as an empty one", () => {
    const root = document.createElement("div");

    renderBackgroundPreview(root, stageWith(null), new Uint8Array(), {});

    expect(root.querySelector(".background-preview__empty")).not.toBeNull();
  });

  it("lists every configured element with its key properties, once sprites resolve", async () => {
    const root = document.createElement("div");
    const stage = stageWith([
      element({ name: "sky", layerNo: 0, startX: 5, startY: 10 }),
      element({ name: "cloud", layerNo: 1, startX: -5, startY: 20 }),
    ]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__row")).toHaveLength(2);
    });

    const rows = root.querySelectorAll(".background-preview__row");
    expect(rows[0]?.textContent).toContain("sky");
    expect(rows[0]?.textContent).toContain("5");
    expect(rows[1]?.textContent).toContain("cloud");
  });

  it("re-translates the play button and row summary text in place on a live locale change, without resetting playback state", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element({ name: "sky" })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__row")).toHaveLength(1);
    });

    const playButton = Array.from(
      root.querySelectorAll<HTMLElement>("wuik-button"),
    ).find((button) => button.textContent === "Play");
    expect(playButton).toBeDefined();

    const instance = await initAppI18n();
    await instance.changeLanguage("fr");

    expect(playButton?.textContent).toBe("Lecture");
    expect(
      root.querySelector(".background-preview__row-main")?.textContent,
    ).toBe("sky · normal · calque 0 · (0, 0)");

    await instance.changeLanguage("en");
  });

  it("flags a row whose sprite reference is absent from the loaded sheet", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element({ sprite: { group: 9, image: 9 } })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, [
        { ok: false, error: "not found" },
      ]),
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__status")).toBeNull();
    });

    expect(root.querySelector(".background-preview__row")?.textContent).toMatch(
      /invalid/i,
    );
  });

  /** A source the test answers for, by hand. */
  function manualSource() {
    const feed = { decode: vi.fn(), cancel: vi.fn() };
    let handlers: SpriteHandlers | undefined;
    const spriteSource: SpriteSource = (_sff, given) => {
      handlers = given;
      return feed;
    };
    return {
      spriteSource,
      feed,
      get handlers(): SpriteHandlers {
        if (handlers === undefined) throw new Error("not asked yet");
        return handlers;
      },
    };
  }

  function sheetOf(...images: number[]): SheetListResult {
    return {
      ok: true,
      sprites: images.map((image) => ({
        group: 0,
        image,
        width: 40,
        height: 20,
        axisX: 0,
        axisY: 0,
        palette: 0,
        format: 2,
      })),
    };
  }

  const picture = onePixelResult[0] as SpriteImageResult;

  it("shows on the stage that it is loading, with the layers and the controls already there, before anything has come", () => {
    const root = document.createElement("div");

    renderBackgroundPreview(root, stageWith([element()]), new Uint8Array(), {
      spriteSource: manualSource().spriteSource,
    });

    const waiting = root.querySelector(
      ".background-preview__stack .background-preview__status",
    );
    expect(waiting?.textContent).toContain("Reading the sprite sheet…");
    expect(root.querySelectorAll(".background-preview__row")).toHaveLength(1);
    expect(root.querySelector(".background-preview__controls")).not.toBeNull();
  });

  it("asks for the sprites of the first picture first, those of the later frames after", async () => {
    const source = manualSource();
    const animation: BGAnimation = {
      frames: [0, 1].map((image) => ({
        sprite: { group: 0, image },
        time: 10,
      })),
      loopStart: 0,
    };
    const stage = stageWith(
      [
        element({ type: "anim", actionNumber: 5 }),
        element({ sprite: { group: 0, image: 2 } }),
      ],
      { "5": animation },
    );

    renderBackgroundPreview(
      document.createElement("div"),
      stage,
      new Uint8Array(),
      { spriteSource: source.spriteSource, drawComposition: vi.fn() },
    );
    source.handlers.onSheet(sheetOf(0, 1, 2));

    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());
    expect(source.feed.decode.mock.calls[0]?.[0]).toEqual([
      [0, 0],
      [0, 2],
      [0, 1],
    ]);
  });

  it("draws the pictures as they come, counted on the stage until the last", async () => {
    const root = document.createElement("div");
    const source = manualSource();
    const drawComposition = vi.fn();
    const stage = stageWith([
      element(),
      element({ sprite: { group: 0, image: 1 } }),
    ]);
    const drawnLayers = () =>
      (drawComposition.mock.calls.at(-1)?.[1] as DrawCommand[]).map(
        (command) => [command.elementIndex, command.kind],
      );

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: source.spriteSource,
      drawComposition,
    });
    source.handlers.onSheet(sheetOf(0, 1));
    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());
    // A picture still to come is not the box of one that is missing.
    expect(drawnLayers()).toEqual([]);
    expect(root.querySelector("canvas")?.hidden).toBe(true);

    source.handlers.onSprite(0, 1, picture);
    await vi.waitFor(() => expect(drawnLayers()).toEqual([[1, "sprite"]]));
    expect(root.querySelector("canvas")?.hidden).toBe(false);
    const status = root.querySelector(".background-preview__status");
    expect(status?.textContent).toContain("1 of 2 pictures");
    // What has come may be next to nothing: the middle says there is more.
    expect(status?.classList).not.toContain("stage-loading--aside");

    source.handlers.onSprite(0, 0, picture);
    source.handlers.onDone();
    expect(drawnLayers()).toEqual([
      [0, "sprite"],
      [1, "sprite"],
    ]);
    expect(root.querySelector(".background-preview__status")).toBeNull();
  });

  it("leaves the middle of the stage once the picture is whole, the later frames still coming", async () => {
    const root = document.createElement("div");
    const source = manualSource();
    const frames = [0, 1].map((image) => ({
      sprite: { group: 0, image },
      time: 10,
    }));
    renderBackgroundPreview(
      root,
      stageWith([element({ type: "anim", actionNumber: 5 })], {
        "5": { frames, loopStart: 0 },
      }),
      new Uint8Array(),
      { spriteSource: source.spriteSource, drawComposition: vi.fn() },
    );
    source.handlers.onSheet(sheetOf(0, 1));
    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());

    source.handlers.onSprite(0, 0, picture);

    const status = root.querySelector(".background-preview__status");
    await vi.waitFor(() =>
      expect(status?.classList).toContain("stage-loading--aside"),
    );
    expect(status?.textContent).toContain("1 of 2 pictures");
  });

  it("never draws a picture still to come as a missing one, whatever is drawn while the sprites are asked for", async () => {
    const source = manualSource();
    const drawComposition = vi.fn();
    const actions = renderBackgroundPreview(
      document.createElement("div"),
      stageWith([element()]),
      new Uint8Array(),
      { spriteSource: source.spriteSource, drawComposition },
    );

    source.handlers.onSheet(sheetOf(0));
    actions?.step();
    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());
    await vi.waitFor(() => expect(drawStage).toHaveBeenCalledTimes(2));

    const kinds = drawComposition.mock.calls.flatMap((call) =>
      (call[1] as DrawCommand[]).map((command) => command.kind),
    );
    expect(kinds).toEqual([]);
  });

  it("does not draw again for a picture that nothing shows yet", async () => {
    const source = manualSource();
    const drawComposition = vi.fn();
    const frames = [0, 1].map((image) => ({
      sprite: { group: 0, image },
      time: 10,
    }));
    renderBackgroundPreview(
      document.createElement("div"),
      stageWith([element({ type: "anim", actionNumber: 5 })], {
        "5": { frames, loopStart: 0 },
      }),
      new Uint8Array(),
      { spriteSource: source.spriteSource, drawComposition },
    );
    source.handlers.onSheet(sheetOf(0, 1));
    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());
    const before = drawComposition.mock.calls.length;

    source.handlers.onSprite(0, 1, picture);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(drawComposition.mock.calls.length).toBe(before);
  });

  it("names a picture that cannot be read, under the stage and on its layer's row, and draws the others", async () => {
    const root = document.createElement("div");
    const source = manualSource();
    const drawComposition = vi.fn();
    renderBackgroundPreview(
      root,
      stageWith([element(), element({ sprite: { group: 0, image: 1 } })]),
      new Uint8Array(),
      { spriteSource: source.spriteSource, drawComposition },
    );
    source.handlers.onSheet(sheetOf(0, 1));
    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());

    source.handlers.onSprite(0, 0, { ok: false, error: "wrong checksum" });
    source.handlers.onSprite(0, 1, picture);
    source.handlers.onDone();

    expect(
      root.querySelector(".background-preview__unreadable")?.textContent,
    ).toBe("Pictures that cannot be read: 0,0 (wrong checksum)");
    const rows = root.querySelectorAll(".background-preview__row");
    expect(rows[0]?.textContent).toContain("its picture cannot be read");
    expect(rows[1]?.textContent).not.toContain("cannot be read");
    const plan = drawComposition.mock.calls.at(-1)?.[1] as DrawCommand[];
    expect(plan.map((command) => command.kind)).toEqual([
      "placeholder",
      "sprite",
    ]);
  });

  it("does not open the stage in the module before the sheet's list has come, even when played", async () => {
    const root = document.createElement("div");
    renderBackgroundPreview(root, stageWith([element()]), new Uint8Array(), {
      spriteSource: manualSource().spriteSource,
      drawComposition: vi.fn(),
    })?.step();
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(openStage).not.toHaveBeenCalled();
  });

  it("gives back the memory of its pictures when another stage replaces it, and of those that come after", async () => {
    const root = document.createElement("div");
    const source = manualSource();
    const bitmap = () => ({ width: 40, height: 20, close: vi.fn() });
    const [drawn, late] = [bitmap(), bitmap()];
    const answer = (image: unknown): SpriteImageResult => ({
      ok: true,
      image: image as ImageBitmap,
      width: 40,
      height: 20,
    });
    renderBackgroundPreview(root, stageWith([element()]), new Uint8Array(), {
      spriteSource: source.spriteSource,
      drawComposition: vi.fn(),
    });
    source.handlers.onSheet(sheetOf(0));
    await vi.waitFor(() => expect(source.feed.decode).toHaveBeenCalled());
    source.handlers.onSprite(0, 0, answer(drawn));

    renderBackgroundPreview(root, null, null);
    source.handlers.onSprite(0, 0, answer(late));

    expect(source.feed.cancel).toHaveBeenCalled();
    expect(drawn.close).toHaveBeenCalled();
    expect(late.close).toHaveBeenCalled();
  });

  it("shows the ground, the fighters and the bounds on the stage when asked, where the camera is", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);
    stage.bgDef.resolvedZOffset = 200;
    const actions = renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      drawComposition: vi.fn(),
    });
    const ground = () =>
      root
        .querySelector(".background-preview__stack .match-marks__line--ground")
        ?.getAttribute("d");
    expect(ground()).toBeUndefined();

    const control = root.querySelector(
      ".background-preview__marks",
    ) as HTMLElement & { checked: boolean };
    control.checked = true;
    control.dispatchEvent(new CustomEvent("wuik-change"));
    expect(ground()).toBe("M 0 200 H 320");

    control.checked = false;
    control.dispatchEvent(new CustomEvent("wuik-change"));
    expect(ground()).toBeUndefined();
    expect(actions).toBeDefined();
  });

  it("gives each 2D layer's row an action that asks for the .def lines of that layer, when it is given a way to show them", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element(), element({ name: "second" })]);
    const onSeeSource = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      onSeeSource,
    });
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__source")).toHaveLength(
        2,
      );
    });
    (
      root.querySelectorAll(".background-preview__source")[1] as HTMLElement
    ).click();

    expect(onSeeSource).toHaveBeenCalledWith(1);
  });

  it("degrades to showing the list (every reference unresolved) instead of hanging when the WASM module itself fails to start", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites({ ok: false, error: "network error" }, []),
    });

    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__status")).toBeNull();
    });
    expect(root.querySelector(".background-preview__status")).toBeNull();
    expect(root.querySelector(".background-preview__row")?.textContent).toMatch(
      /invalid/i,
    );
  });

  it("marks an anim element with no matching animation block distinctly, never as an invalid reference", async () => {
    const root = document.createElement("div");
    const stage = stageWith([
      element({ type: "anim", actionNumber: 5, name: "flash" }),
    ]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, []),
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__status")).toBeNull();
    });

    const rowText =
      root.querySelector(".background-preview__row")?.textContent ?? "";
    expect(rowText).not.toMatch(/invalid/i);
    expect(rowText).toMatch(/no matching animation/i);
  });

  it("shows no status label for an anim element that has a matching animation block", async () => {
    const root = document.createElement("div");
    const stage = stageWith(
      [element({ type: "anim", actionNumber: 5, name: "flash" })],
      {
        "5": {
          frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
          loopStart: 0,
        },
      },
    );

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__status")).toBeNull();
    });
    await vi.waitFor(() => {
      const rowText =
        root.querySelector(".background-preview__row")?.textContent ?? "";
      expect(rowText).not.toMatch(/no matching animation|invalid/i);
    });
  });

  it("marks an anim element the module drew as a placeholder as having its resolved sprite out of range", async () => {
    const root = document.createElement("div");
    const stage = stageWith(
      [element({ type: "anim", actionNumber: 5, name: "flash" })],
      {
        "5": {
          frames: [{ sprite: { group: 7, image: 7 }, time: 10 }],
          loopStart: 0,
        },
      },
    );

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });

    await vi.waitFor(() => {
      expect(
        root.querySelector(".background-preview__row")?.textContent ?? "",
      ).toMatch(/out of range/i);
    });
  });

  describe("playback controls", () => {
    function fakeRaf() {
      let queued: FrameRequestCallback | null = null;
      const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
        queued = cb;
        return 1;
      });
      const cancelAnimationFrame = vi.fn(() => {
        queued = null;
      });
      return {
        requestAnimationFrame,
        cancelAnimationFrame,
        fire: (timestamp: number) => {
          const cb = queued;
          queued = null;
          cb?.(timestamp);
        },
        isQueued: () => queued !== null,
      };
    }

    function playButton(root: HTMLElement): HTMLElement {
      const button = Array.from(root.querySelectorAll("wuik-button")).find(
        (el) => el.textContent === "Play" || el.textContent === "Pause",
      );
      if (!button) throw new Error("play/pause button not found");
      return button as HTMLElement;
    }

    async function renderAnimatedStage(raf: ReturnType<typeof fakeRaf>) {
      const root = document.createElement("div");
      const stage = stageWith(
        [element({ type: "anim", actionNumber: 5, name: "flash" })],
        {
          "5": {
            frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
            loopStart: 0,
          },
        },
      );
      const drawComposition = vi.fn();

      renderBackgroundPreview(root, stage, new Uint8Array(), {
        spriteSource: stubSprites(oneValidSprite, onePixelResult),
        drawComposition,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
      });
      await vi.waitFor(() => {
        expect(root.querySelector(".background-preview__status")).toBeNull();
      });

      return { root, drawComposition };
    }

    it("starts paused, with a Play control that switches to Pause once clicked", async () => {
      const raf = fakeRaf();
      const { root } = await renderAnimatedStage(raf);

      expect(playButton(root).textContent).toBe("Play");
      playButton(root).click();
      expect(playButton(root).textContent).toBe("Pause");
    });

    it("makes one module call per tick while playing: the drawing of the stage, and nothing else", async () => {
      const raf = fakeRaf();
      const { root } = await renderAnimatedStage(raf);
      drawStage.mockClear();
      openStage.mockClear();
      setStageSprites.mockClear();

      playButton(root).click();
      raf.fire(16);
      await vi.waitFor(() => {
        expect(drawStage).toHaveBeenCalledTimes(1);
      });

      expect(openStage).not.toHaveBeenCalled();
      expect(setStageSprites).not.toHaveBeenCalled();
    });

    it("stops issuing ticks once paused", async () => {
      const raf = fakeRaf();
      const { root } = await renderAnimatedStage(raf);
      drawStage.mockClear();

      playButton(root).click();
      raf.fire(16);
      await vi.waitFor(() => {
        expect(drawStage).toHaveBeenCalledTimes(1);
      });
      playButton(root).click(); // pause
      expect(raf.isQueued()).toBe(false);

      drawStage.mockClear();
      raf.fire(32); // no-op: nothing was queued after pause
      expect(drawStage).not.toHaveBeenCalled();
    });

    it("resumes from the same elapsed position instead of resetting to zero", async () => {
      const raf = fakeRaf();
      const { root, drawComposition } = await renderAnimatedStage(raf);
      drawStage.mockClear();

      playButton(root).click();
      raf.fire(0);
      await vi.waitFor(() => expect(drawStage).toHaveBeenCalledTimes(1));
      drawComposition.mockClear();
      raf.fire(100); // 6 ticks later
      await vi.waitFor(() => expect(drawStage).toHaveBeenCalledTimes(2));
      const tickBeforePause = drawStage.mock.calls[1]?.[1] as number;

      playButton(root).click(); // pause
      playButton(root).click(); // resume
      drawStage.mockClear();
      raf.fire(16); // first tick after resuming has no prior timestamp, so its own delta is 0
      await vi.waitFor(() => {
        expect(drawStage).toHaveBeenCalledTimes(1);
      });

      expect(tickBeforePause).toBe(6);
      expect(drawStage.mock.calls[0]?.[1]).toBe(tickBeforePause);
    });

    it("cancels a previous playback loop when the render function is called again on the same root", async () => {
      const raf = fakeRaf();
      const { root } = await renderAnimatedStage(raf);
      playButton(root).click();
      expect(raf.isQueued()).toBe(true);

      renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
      });

      expect(raf.cancelAnimationFrame).toHaveBeenCalled();
      expect(raf.isQueued()).toBe(false);
      drawStage.mockClear();
      raf.fire(16);
      expect(drawStage).not.toHaveBeenCalled();
    });

    describe("what the module draws at each tick", () => {
      type Plan = {
        elementIndex: number;
        kind: string;
        x: number;
        y: number;
        width: number;
      }[];

      const twoSpriteSheet: SheetListResult = {
        ok: true,
        sprites: [
          {
            group: 0,
            image: 0,
            width: 40,
            height: 20,
            axisX: 0,
            axisY: 0,
            palette: 0,
            format: 2,
          },
          {
            group: 0,
            image: 1,
            width: 20,
            height: 10,
            axisX: 0,
            axisY: 0,
            palette: 0,
            format: 2,
          },
        ],
      };
      const twoSpritePixels: SpriteImageResult[] = [
        {
          ok: true,
          image: new Uint8Array(40 * 20 * 4),
          width: 40,
          height: 20,
        },
        {
          ok: true,
          image: new Uint8Array(20 * 10 * 4),
          width: 20,
          height: 10,
        },
      ];
      const action200: BGAnimation = {
        frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
        loopStart: 0,
      };
      const action300: BGAnimation = {
        frames: [{ sprite: { group: 0, image: 1 }, time: 10 }],
        loopStart: 0,
      };

      async function renderPlaying(options: {
        elements: BGElement[];
        animations?: Record<string, BGAnimation> | null;
        anyActionController?: boolean;
        sheet?: SheetListResult;
        pixels?: SpriteImageResult[];
      }) {
        const raf = fakeRaf();
        const root = document.createElement("div");
        const stage = {
          ...stageWith(options.elements, options.animations ?? null),
          bgCtrlDefs: options.anyActionController
            ? [
                {
                  name: "g",
                  ctrlIds: null,
                  loopTime: 0,
                  controllers: [{ type: "anim", ctrlIds: null, time: 0 }],
                },
              ]
            : null,
        };
        const drawComposition = vi.fn();
        const asked = vi.fn();
        renderBackgroundPreview(root, stage, new Uint8Array(), {
          spriteSource: stubSprites(
            options.sheet ?? oneValidSprite,
            options.pixels ?? onePixelResult,
            asked,
          ),
          drawComposition,
          requestAnimationFrame: raf.requestAnimationFrame,
          cancelAnimationFrame: raf.cancelAnimationFrame,
        });
        await vi.waitFor(() => {
          expect(drawComposition).toHaveBeenCalled();
        });
        const group = root.querySelector(
          ".background-preview__view-mode",
        ) as HTMLElement;
        group.dispatchEvent(
          new CustomEvent("wuik-change", {
            detail: { value: "game-window" },
            bubbles: true,
          }),
        );
        return { root, raf, drawComposition, asked };
      }

      async function fireFrame(
        raf: ReturnType<typeof fakeRaf>,
        drawComposition: ReturnType<typeof vi.fn>,
        timestamp: number,
      ) {
        const before = drawComposition.mock.calls.length;
        raf.fire(timestamp);
        await vi.waitFor(() => {
          expect(drawComposition.mock.calls.length).toBeGreaterThan(before);
        });
      }

      function lastPlan(drawComposition: ReturnType<typeof vi.fn>): Plan {
        return drawComposition.mock.calls.at(-1)?.[1] as Plan;
      }

      function buttonByText(root: HTMLElement, text: string): HTMLElement {
        const button = Array.from(root.querySelectorAll("wuik-button")).find(
          (el) => el.textContent === text,
        );
        if (!button) throw new Error(`${text} button not found`);
        return button as HTMLElement;
      }

      it("does not draw a layer at a tick where the module leaves it out, and draws it again later", async () => {
        drawStage.mockImplementation(drawingHidingBetween10And20);
        const { root, raf, drawComposition } = await renderPlaying({
          elements: [element({ name: "sky" })],
        });
        expect(lastPlan(drawComposition)).toHaveLength(1); // tick 0, initial render

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100); // tick ~6
        expect(lastPlan(drawComposition)).toHaveLength(1);
        await fireFrame(raf, drawComposition, 200); // tick ~12
        expect(lastPlan(drawComposition)).toHaveLength(0);
        await fireFrame(raf, drawComposition, 300); // tick ~18
        expect(lastPlan(drawComposition)).toHaveLength(0);
        await fireFrame(raf, drawComposition, 400); // tick ~24
        expect(lastPlan(drawComposition)).toHaveLength(1);
      });

      it("draws a layer where the module places it at each tick, the controllers' offsets included", async () => {
        // The module folds a controller's offset into the place: 7 and -3 from
        // tick 10 on.
        drawStage.mockImplementation(
          (handle: number, tick: number, camera: { x: number; y: number }) =>
            fakeDrawStage(handle, tick, camera).then((answer) => ({
              ...answer,
              layers: answer.layers.map((layer) => ({
                ...layer,
                placement: {
                  ...layer.placement,
                  x: layer.placement.x + (tick >= 10 ? 7 : 0),
                  bottomX: layer.placement.x + (tick >= 10 ? 7 : 0),
                  y: layer.placement.y + (tick >= 10 ? -3 : 0),
                },
              })),
            })),
        );
        const { root, raf, drawComposition } = await renderPlaying({
          elements: [element({ name: "sky", startX: 10, startY: 20 })],
        });
        expect(lastPlan(drawComposition)[0]).toMatchObject({ x: 10, y: 20 });

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100);
        await fireFrame(raf, drawComposition, 200);

        // The camera has panned too, which moves x: only y shows the controller's -3.
        expect(lastPlan(drawComposition)[0]).toMatchObject({ y: 17 });
      });

      it("draws the sprite the module names for an animated layer at each tick: the frame changes with the tick", async () => {
        drawStage.mockImplementation(
          (handle: number, tick: number, camera: { x: number; y: number }) =>
            fakeDrawStage(handle, tick, camera).then((answer) => ({
              ...answer,
              layers: answer.layers.map((layer) => {
                const image = tick >= 10 ? 1 : 0;
                return {
                  ...layer,
                  image,
                  placement: {
                    ...layer.placement,
                    width: image === 1 ? 20 : 40,
                    bottomWidth: image === 1 ? 20 : 40,
                  },
                };
              }),
            })),
        );
        const { root, raf, drawComposition, asked } = await renderPlaying({
          elements: [
            element({ type: "anim", actionNumber: 200, name: "torch" }),
          ],
          animations: { "200": action200, "300": action300 },
          anyActionController: true,
          sheet: twoSpriteSheet,
          pixels: twoSpritePixels,
        });
        // Both actions' sprites are decoded: a controller may switch the action.
        expect(asked.mock.calls[0]?.[0]).toEqual([
          [0, 0],
          [0, 1],
        ]);
        expect(lastPlan(drawComposition)[0]).toMatchObject({
          kind: "sprite",
          width: 40,
        });

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100);
        await fireFrame(raf, drawComposition, 200); // tick 12

        expect(lastPlan(drawComposition)[0]).toMatchObject({
          kind: "sprite",
          width: 20,
        });
      });

      it("decodes only each element's own action sprites for a stage without a controller that switches an animation", async () => {
        const { asked } = await renderPlaying({
          elements: [
            element({ type: "anim", actionNumber: 200, name: "torch" }),
          ],
          animations: { "200": action200, "300": action300 },
          sheet: twoSpriteSheet,
          pixels: twoSpritePixels,
        });

        expect(asked.mock.calls[0]?.[0]).toEqual([[0, 0]]);
      });

      it("keeps playing and draws the last layers when a tick's drawing fails, by rejection or by a typed error", async () => {
        const { root, raf, drawComposition } = await renderPlaying({
          elements: [element({ name: "sky" })],
        });
        expect(lastPlan(drawComposition)).toHaveLength(1);
        drawStage.mockRejectedValueOnce(new Error("wasm gone"));
        drawStage.mockResolvedValueOnce({ ok: false, error: "bad request" });

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0); // rejects
        expect(lastPlan(drawComposition)).toHaveLength(1);
        expect(raf.isQueued()).toBe(true);
        await fireFrame(raf, drawComposition, 100); // typed error
        expect(lastPlan(drawComposition)).toHaveLength(1);
        expect(raf.isQueued()).toBe(true);
      });

      it("returns to tick 0 on Reset while playing, camera included", async () => {
        drawStage.mockImplementation(drawingHidingBetween10And20);
        const { root, raf, drawComposition } = await renderPlaying({
          elements: [element({ name: "sky", startX: 10, deltaX: 1 })],
        });
        const initialX = lastPlan(drawComposition)[0]?.x;

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100);
        await fireFrame(raf, drawComposition, 200); // hidden at tick ~12
        expect(lastPlan(drawComposition)).toHaveLength(0);

        const before = drawComposition.mock.calls.length;
        buttonByText(root, "Reset").click();
        await vi.waitFor(() => {
          expect(drawComposition.mock.calls.length).toBeGreaterThan(before);
        });

        expect(drawStage.mock.calls.at(-1)?.[1]).toBe(0);
        expect(lastPlan(drawComposition)[0]?.x).toBe(initialX);
        expect(playButton(root).textContent).toBe("Pause"); // still playing

        await fireFrame(raf, drawComposition, 300);
        // The next frame measures its delta from the reset: still tick 0, so
        // the camera has not moved either.
        expect(lastPlan(drawComposition)[0]?.x).toBe(initialX);
      });

      it("returns to tick 0 on Reset while paused, redrawing immediately", async () => {
        drawStage.mockImplementation(drawingHidingBetween10And20);
        const { root, raf, drawComposition } = await renderPlaying({
          elements: [element({ name: "sky" })],
        });
        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100);
        await fireFrame(raf, drawComposition, 200);
        playButton(root).click(); // pause
        expect(lastPlan(drawComposition)).toHaveLength(0);

        const before = drawComposition.mock.calls.length;
        buttonByText(root, "Reset").click();
        await vi.waitFor(() => {
          expect(drawComposition.mock.calls.length).toBeGreaterThan(before);
        });

        expect(lastPlan(drawComposition)).toHaveLength(1);
        expect(playButton(root).textContent).toBe(
          "Pause".replace("Pause", "Play"),
        );
        expect(raf.isQueued()).toBe(false);
      });
    });
  });

  it("sizes the canvas to the stage's own local coordinate space", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(240);
  });

  it("selecting a row draws the composition again with that element highlighted", async () => {
    const root = document.createElement("div");
    const stage = stageWith([
      element({ name: "sky" }),
      element({ name: "cloud" }),
    ]);
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, [
        onePixelResult[0],
        onePixelResult[0],
      ] as SpriteImageResult[]),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__row")).toHaveLength(2);
    });
    drawComposition.mockClear();

    const rows = root.querySelectorAll<HTMLElement>(".background-preview__row");
    rows[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(drawComposition).toHaveBeenCalledTimes(1);
    const call = drawComposition.mock.calls[0];
    expect(call?.[2]).toBe(1); // selectedElementIndex
    expect(rows[1]?.hasAttribute("selected")).toBe(true);
    expect(rows[0]?.hasAttribute("selected")).toBe(false);
  });
});

describe("renderBackgroundPreview — 3D model layer (backlog item 006)", () => {
  const noModel: ModelAssetsResolution = { status: "none" };
  const successModel: ModelAssetsResolution = {
    status: "success",
    modelBytes: new Uint8Array([1]),
    modelFileName: "mystage.glb",
    environmentBytes: null,
    environmentFileName: null,
  };
  const failedModel: ModelAssetsResolution = {
    status: "model-not-found",
    referencedName: "mystage.glb",
  };

  it("never invokes the 3D renderer, and draws with hasModelLayer=false, for a stage with no [Model] data", async () => {
    const root = document.createElement("div");
    const drawComposition = vi.fn();
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(
      root,
      stageWith([element({ name: "sky" })]),
      new Uint8Array(),
      {
        spriteSource: stubSprites(oneValidSprite, [
          onePixelResult[0],
        ] as SpriteImageResult[]),
        drawComposition,
        renderModelPreview,
        modelAssets: noModel,
      },
    );
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    expect(renderModelPreview).not.toHaveBeenCalled();
    expect(root.querySelector(".background-preview__mode-badge")).toBeNull();
    const call = drawComposition.mock.calls[0];
    expect(call?.[3]).toBe(false); // hasModelLayer
  });

  it("mounts the 3D renderer into its own layer and shows the mode badge for a successfully-resolved model", async () => {
    const root = document.createElement("div");
    const drawComposition = vi.fn();
    const renderModelPreview = vi.fn();
    const stage = stageWith([element({ name: "sky" })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, [
        onePixelResult[0],
      ] as SpriteImageResult[]),
      drawComposition,
      renderModelPreview,
      modelAssets: successModel,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    expect(renderModelPreview).toHaveBeenCalledTimes(1);
    const [layerRoot, passedStage, passedAssets] =
      renderModelPreview.mock.calls[0];
    expect(layerRoot).toBeInstanceOf(HTMLElement);
    expect((layerRoot as HTMLElement).className).toBe(
      "background-preview__model-layer",
    );
    expect(passedStage).toBe(stage);
    expect(passedAssets).toBe(successModel);
    expect(
      root.querySelector(".background-preview__mode-badge"),
    ).not.toBeNull();
    const call = drawComposition.mock.calls[0];
    expect(call?.[3]).toBe(true); // hasModelLayer
  });

  it("steps the model along with the 2D layers when Step is clicked on a stage that has both", async () => {
    const root = document.createElement("div");
    const drawComposition = vi.fn();
    const control = {
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      seek: vi.fn(),
      setSpeed: vi.fn(),
      tick: vi.fn().mockReturnValue(0),
      onTick: vi.fn(),
      loopTicks: vi.fn().mockReturnValue(null),
    };

    renderBackgroundPreview(
      root,
      stageWith([element({ name: "sky" })]),
      new Uint8Array(),
      {
        spriteSource: stubSprites(oneValidSprite, [
          onePixelResult[0],
        ] as SpriteImageResult[]),
        drawComposition,
        renderModelPreview: vi.fn().mockReturnValue(control),
        modelAssets: successModel,
      },
    );
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    const step = Array.from(root.querySelectorAll("wuik-button")).find(
      (b) => b.textContent === "Step",
    ) as HTMLElement;
    step.click();

    expect(control.step).toHaveBeenCalledTimes(1);
  });

  it("still mounts the 3D renderer (which shows its own failure banner) and the mode badge when asset resolution failed", async () => {
    const root = document.createElement("div");
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(
      root,
      stageWith([element({ name: "sky" })]),
      new Uint8Array(),
      {
        spriteSource: stubSprites(oneValidSprite, [
          onePixelResult[0],
        ] as SpriteImageResult[]),
        renderModelPreview,
        modelAssets: failedModel,
      },
    );
    await vi.waitFor(() => {
      expect(renderModelPreview).toHaveBeenCalled();
    });

    expect(renderModelPreview.mock.calls[0]?.[2]).toBe(failedModel);
    expect(
      root.querySelector(".background-preview__mode-badge"),
    ).not.toBeNull();
  });

  it("still renders the 3D layer for a stage with a model but zero 2D BG elements", () => {
    const root = document.createElement("div");
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
      renderModelPreview,
      modelAssets: successModel,
    });

    expect(renderModelPreview).toHaveBeenCalledTimes(1);
    expect(
      root.querySelector(".background-preview__model-layer"),
    ).not.toBeNull();
  });

  it("steps the model one tick with Step, and turns Step off while it plays, for a model-only stage", () => {
    const root = document.createElement("div");
    const control = {
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      seek: vi.fn(),
      setSpeed: vi.fn(),
      tick: vi.fn().mockReturnValue(0),
      onTick: vi.fn(),
      loopTicks: vi.fn().mockReturnValue(null),
    };
    const renderModelPreview = vi.fn().mockReturnValue(control);

    renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
      renderModelPreview,
      modelAssets: successModel,
    });
    const buttons = Array.from(root.querySelectorAll("wuik-button"));
    const labelled = (label: string) =>
      buttons.find((b) => b.textContent === label) as HTMLElement;

    labelled("Step").click();
    expect(control.step).toHaveBeenCalledTimes(1);

    labelled("Play").click();
    expect(labelled("Step").hasAttribute("disabled")).toBe(true);
    labelled("Pause").click();
    expect(labelled("Step").hasAttribute("disabled")).toBe(false);
  });

  it("shows the plain empty state, with no 3D layer, for a stage with neither 2D elements nor model data", () => {
    const root = document.createElement("div");
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
      renderModelPreview,
      modelAssets: noModel,
    });

    expect(renderModelPreview).not.toHaveBeenCalled();
    expect(root.querySelector(".background-preview__empty")).not.toBeNull();
  });
});

describe("renderBackgroundPreview — the camera the module places the layers for (backlog items 013, 024)", () => {
  function stageWithBounds(
    elements: BGElement[],
    overrides: Partial<
      Pick<StageData, "cameraBounds" | "stageBoundaries">
    > = {},
  ): StageData {
    return { ...stageWith(elements), ...overrides };
  }

  function findPlayButton(root: HTMLElement): HTMLElement {
    const button = Array.from(root.querySelectorAll("wuik-button")).find(
      (el) => el.textContent === "Play" || el.textContent === "Pause",
    );
    if (!button) throw new Error("play/pause button not found");
    return button as HTMLElement;
  }

  async function renderAndWait(
    stage: StageData,
    extra: Partial<BackgroundPreviewOptions> = {},
  ): Promise<HTMLElement> {
    const root = document.createElement("div");
    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      ...extra,
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });
    return root;
  }

  it("asks the module for the overview, a camera that shows everything the game's camera can reach, on the 320x240 game view", async () => {
    const stage = stageWithBounds([element({ startX: 10 })], {
      cameraBounds: { left: -100, right: 300, high: -60, low: 20 },
    });
    stage.bgDef.zoomOut = 0.5;

    const root = await renderAndWait(stage);
    drawStage.mockClear();
    const group = root.querySelector(
      ".background-preview__view-mode",
    ) as HTMLElement;
    group.setAttribute("value", "overview");
    group.dispatchEvent(
      new CustomEvent("wuik-change", {
        detail: { value: "overview" },
        bubbles: true,
      }),
    );
    await vi.waitFor(() => {
      expect(drawStage).toHaveBeenCalled();
    });

    const call = drawStage.mock.calls.at(-1);
    // Bounds 400 wide plus one view at zoom 0.5 (640) = 1040 across 320
    // pixels: zoom 4/13. x: (-100 + 300)/2 = 100 view pixels (localcoord
    // 320). y: this stage has no ground (resolvedZOffset absent, read as 0),
    // so the offset is 0 and y = (4/13)*(240 + 20) - 240 = -160, from the
    // bottom of the game window at the lowest camera (boundlow 20).
    expect(call?.[2].x).toBe(100);
    expect(call?.[2].y).toBeCloseTo(-160, 10);
    expect(call?.[2].zoom).toBeCloseTo(4 / 13, 10);
    expect(call?.[3]).toEqual({ width: 320, height: 240 });
    expect(call?.[1]).toBe(0); // the tick
  });

  it("draws what the module placed: the first element's box at the position it answered", async () => {
    const drawComposition = vi.fn();
    drawStage.mockResolvedValue({
      ok: true,
      layers: [
        fakeLayer({ placement: fakePlacement({ x: 55, y: 66, bottomX: 55 }) }),
      ],
    });

    await renderAndWait(stageWithBounds([element()]), { drawComposition });

    const plan = drawComposition.mock.calls.at(-1)?.[1] as {
      x: number;
      y: number;
    }[];
    expect(plan[0]).toMatchObject({ x: 55, y: 66 });
  });

  it("has the canvas filled with the colour behind the layers: black when the stage writes none, magenta with debugbg", async () => {
    const drawComposition = vi.fn();
    await renderAndWait(stageWithBounds([element()]), { drawComposition });
    expect(drawComposition.mock.calls.at(-1)?.[4]).toBe("rgb(0, 0, 0)");

    const debug = stageWithBounds([element()]);
    debug.bgDef.clearColor = { r: 1, g: 2, b: 3 };
    debug.bgDef.debugBG = true;
    drawComposition.mockClear();
    await renderAndWait(debug, { drawComposition });
    expect(drawComposition.mock.calls.at(-1)?.[4]).toBe("rgb(255, 0, 255)");
  });

  it("sizes the canvas to the game view times as many canvas pixels per view pixel as the stage's localcoord asks: 1280x720 art is 4 times 320x240", async () => {
    const stage = stageWithBounds([element()]);
    stage.bgDef.localCoordWidth = 1280;
    stage.bgDef.localCoordHeight = 720;
    const drawComposition = vi.fn();
    drawStage.mockResolvedValue({
      ok: true,
      layers: [fakeLayer({ placement: fakePlacement({ x: 10, bottomX: 10 }) })],
    });

    const root = await renderAndWait(stage, { drawComposition });

    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(1280);
    expect(canvas?.height).toBe(960);
    // The module answers in view pixels: the plan is 4 times as large.
    const plan = drawComposition.mock.calls.at(-1)?.[1] as { x: number }[];
    expect(plan[0]?.x).toBe(40);
  });

  it("keeps the last layers when the module cannot answer, and draws nothing before it ever has", async () => {
    const drawComposition = vi.fn();
    drawStage.mockRejectedValue(new Error("wasm gone"));

    await renderAndWait(stageWithBounds([element()]), { drawComposition });

    expect(drawComposition.mock.calls.at(-1)?.[1]).toEqual([]);
  });

  it("draws the layers the module names in the order it gives, and nothing for an element it leaves out", async () => {
    const drawComposition = vi.fn();
    drawStage.mockResolvedValue({
      ok: true,
      layers: [
        fakeLayer({ index: 1, placement: fakePlacement({ x: 5, bottomX: 5 }) }),
        fakeLayer({ index: 0, placement: fakePlacement({ x: 9, bottomX: 9 }) }),
      ],
    });

    await renderAndWait(
      stageWithBounds([element({ name: "a" }), element({ name: "b" })]),
      { drawComposition },
    );

    const plan = drawComposition.mock.calls.at(-1)?.[1] as {
      elementIndex: number;
      x: number;
    }[];
    expect(plan.map((c) => [c.elementIndex, c.x])).toEqual([
      [1, 5],
      [0, 9],
    ]);
  });

  it("keeps a 3D model-based stage at the fixed local coordinate window, and gives the module that window as its view", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 5000, startY: 5000 })]);
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      renderModelPreview,
      modelAssets: {
        status: "success",
        modelBytes: new Uint8Array([1]),
        modelFileName: "stage.glb",
        environmentBytes: null,
        environmentFileName: null,
      },
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(240);
    expect(drawStage.mock.calls.at(-1)?.[3]).toEqual({
      width: 320,
      height: 240,
    });
  });

  describe("the stage given once to the module (backlog item 025)", () => {
    function raf() {
      let queued: FrameRequestCallback | null = null;
      return {
        requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
          queued = cb;
          return 1;
        }),
        cancelAnimationFrame: vi.fn(),
        fire(timestamp: number) {
          const cb = queued;
          queued = null;
          cb?.(timestamp);
        },
      };
    }

    function render(
      root: HTMLElement,
      stage: StageData,
      extra: Partial<BackgroundPreviewOptions> = {},
    ) {
      const drawComposition = vi.fn();
      renderBackgroundPreview(root, stage, new Uint8Array(), {
        spriteSource: stubSprites(oneValidSprite, onePixelResult),
        drawComposition,
        ...extra,
      });
      return drawComposition;
    }

    it("opens the stage once and gives it the sheet's table once, however many ticks are played", async () => {
      const root = document.createElement("div");
      const frames = raf();
      const stage = stageWithBounds([element()]);
      const drawComposition = render(root, stage, {
        requestAnimationFrame: frames.requestAnimationFrame,
        cancelAnimationFrame: frames.cancelAnimationFrame,
      });
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });

      findPlayButton(root).click();
      for (const timestamp of [0, 40, 80, 120]) {
        drawComposition.mockClear();
        frames.fire(timestamp);
        await vi.waitFor(() => {
          expect(drawComposition).toHaveBeenCalledTimes(1);
        });
      }

      expect(openStage).toHaveBeenCalledTimes(1);
      expect(openStage.mock.calls[0]?.[0]).toBe(stage);
      expect(setStageSprites).toHaveBeenCalledTimes(1);
      // The table is the sheet's sprites, given on the handle the module gave.
      expect(setStageSprites.mock.calls[0]?.[0]).toBe(1);
      expect(setStageSprites.mock.calls[0]?.[1]).toEqual([
        {
          group: 0,
          image: 0,
          width: 40,
          height: 20,
          axisX: 0,
          axisY: 0,
          palette: 0,
          format: 2,
        },
      ]);
      // Drawn on that handle, at the successive ticks.
      expect(drawStage.mock.calls.every((call) => call[0] === 1)).toBe(true);
      expect(drawStage.mock.calls.map((call) => call[1])).toEqual([
        0, 0, 2, 4, 7,
      ]);
    });

    it("frees the module's stage when another stage replaces it, and opens the new one", async () => {
      const root = document.createElement("div");
      const first = render(root, stageWithBounds([element()]));
      await vi.waitFor(() => {
        expect(first).toHaveBeenCalled();
      });
      expect(openedStages.size).toBe(1);
      const handle = openStage.mock.results.length;

      const second = render(root, stageWithBounds([element()]));

      expect(closeStage).toHaveBeenCalledWith(handle, undefined);
      await vi.waitFor(() => {
        expect(second).toHaveBeenCalled();
      });
      expect(openStage).toHaveBeenCalledTimes(2);
      expect([...openedStages.keys()]).toEqual([2]);
    });

    it("frees the module's stage when the preview is cleared", async () => {
      const root = document.createElement("div");
      const drawComposition = render(root, stageWithBounds([element()]));
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });

      renderBackgroundPreview(root, null, null);

      expect(closeStage).toHaveBeenCalledTimes(1);
      expect(openedStages.size).toBe(0);
    });

    it("does not place on a handle it has freed: a late Reset of the replaced preview asks the module nothing", async () => {
      const root = document.createElement("div");
      const drawComposition = render(root, stageWithBounds([element()]));
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });
      const reset = Array.from(root.querySelectorAll("wuik-button")).find(
        (el) => el.textContent === "Reset",
      ) as HTMLElement;
      renderBackgroundPreview(root, null, null);
      drawStage.mockClear();

      reset.click();
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(drawStage).not.toHaveBeenCalled();
    });

    it("frees a stage the module was still opening when it was replaced, and never places on it", async () => {
      const root = document.createElement("div");
      let answerOpen: (value: unknown) => void = () => {};
      openStage.mockImplementationOnce((stage: unknown) => {
        return new Promise((resolve) => {
          answerOpen = () => {
            openedStages.set(9, stage);
            resolve({ ok: true, handle: 9 });
          };
        });
      });
      render(root, stageWithBounds([element()]));
      await vi.waitFor(() => {
        expect(openStage).toHaveBeenCalledTimes(1);
      });

      renderBackgroundPreview(root, null, null);
      answerOpen(undefined);

      await vi.waitFor(() => {
        expect(closeStage).toHaveBeenCalledWith(9, undefined);
      });
      expect(openedStages.size).toBe(0);
      expect(drawStage).not.toHaveBeenCalled();
      expect(setStageSprites).not.toHaveBeenCalled();
    });

    it("draws nothing and frees nothing when the module cannot open the stage, and goes on after it", async () => {
      const root = document.createElement("div");
      openStage.mockResolvedValueOnce({ ok: false, error: "bad stage" });
      const drawComposition = render(root, stageWithBounds([element()]));
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });
      expect(drawComposition.mock.calls.at(-1)?.[1]).toEqual([]);

      renderBackgroundPreview(root, null, null);

      expect(closeStage).not.toHaveBeenCalled();
    });

    it("places again from tick 0 on Reset, after playing past it", async () => {
      const root = document.createElement("div");
      const frames = raf();
      const drawComposition = render(root, stageWithBounds([element()]), {
        requestAnimationFrame: frames.requestAnimationFrame,
        cancelAnimationFrame: frames.cancelAnimationFrame,
      });
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });
      findPlayButton(root).click();
      drawComposition.mockClear();
      frames.fire(0);
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalledTimes(1);
      });
      frames.fire(100);
      await vi.waitFor(() => {
        expect(drawStage.mock.calls.at(-1)?.[1]).toBe(6);
      });

      const reset = Array.from(root.querySelectorAll("wuik-button")).find(
        (el) => el.textContent === "Reset",
      ) as HTMLElement;
      reset.click();

      await vi.waitFor(() => {
        expect(drawStage.mock.calls.at(-1)?.[1]).toBe(0);
      });
      expect(openStage).toHaveBeenCalledTimes(1);
    });

    it("frees the handle and draws nothing when the module cannot take the sheet's table, and tries again at the next tick", async () => {
      const root = document.createElement("div");
      setStageSprites.mockResolvedValueOnce({ ok: false, error: "bad table" });
      const drawComposition = render(root, stageWithBounds([element()]));
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });

      expect(drawComposition.mock.calls.at(-1)?.[1]).toEqual([]);
      expect(closeStage).toHaveBeenCalledTimes(1);
      expect(drawStage).not.toHaveBeenCalled();
    });
  });
});

describe("renderBackgroundPreview — missing localcoord fallback (backlog item 016)", () => {
  function stageWithMissingLocalcoord(elements: BGElement[] | null): StageData {
    const stage = stageWith(elements);
    return {
      ...stage,
      bgDef: { ...stage.bgDef, localCoordWidth: 0, localCoordHeight: 0 },
    };
  }

  it("renders the composed background at MUGEN/Ikemen's 320x240 default instead of collapsing to a 0x0 canvas", async () => {
    const root = document.createElement("div");
    const stage = stageWithMissingLocalcoord([element()]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    const stack = root.querySelector<HTMLElement>(".background-preview__stack");
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(240);
    expect(stack?.style.aspectRatio).toBe("320 / 240");
  });

  it("tells the stylesheet the stage's shape as a number, inside an area the stage can be sized to fit", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);
    stage.bgDef.localCoordWidth = 1280;
    stage.bgDef.localCoordHeight = 720;

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const stack = root.querySelector<HTMLElement>(".background-preview__stack");
    // The game window is looked at through the 320x240 view: 4 / 3, whatever the localcoord.
    expect(Number(stack?.style.getPropertyValue("--stack-ratio"))).toBeCloseTo(
      4 / 3,
      10,
    );
    expect(stack?.parentElement?.className).toBe("background-preview__area");
  });

  it("still renders a model-based stage's stack at 320x240 (not 0x0) when its own [StageInfo] also omits localcoord", () => {
    const root = document.createElement("div");
    const stage = stageWithMissingLocalcoord(null);
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      renderModelPreview,
      modelAssets: {
        status: "success",
        modelBytes: new Uint8Array([1]),
        modelFileName: "stage.glb",
        environmentBytes: null,
        environmentFileName: null,
      },
    });

    const stack = root.querySelector<HTMLElement>(".background-preview__stack");
    expect(stack?.style.aspectRatio).toBe("320 / 240");
  });

  it("continues to render with an explicitly declared, non-default localcoord unchanged", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);
    stage.bgDef.localCoordWidth = 640;
    stage.bgDef.localCoordHeight = 480;

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(640);
    expect(canvas?.height).toBe(480);
  });
});

describe("renderBackgroundPreview — overview/game-window view toggle (backlog item 014)", () => {
  function stageWithBounds(
    elements: BGElement[],
    overrides: Partial<
      Pick<StageData, "cameraBounds" | "stageBoundaries">
    > = {},
  ): StageData {
    return { ...stageWith(elements), ...overrides };
  }

  function findPlayButton(root: HTMLElement): HTMLElement {
    const button = Array.from(root.querySelectorAll("wuik-button")).find(
      (el) => el.textContent === "Play" || el.textContent === "Pause",
    );
    if (!button) throw new Error("play/pause button not found");
    return button as HTMLElement;
  }

  function findViewModeGroup(root: HTMLElement): HTMLElement {
    const group = root.querySelector(".background-preview__view-mode");
    if (!group) throw new Error("view mode select not found");
    return group as HTMLElement;
  }

  function changeViewMode(group: HTMLElement, value: string): void {
    group.setAttribute("value", value);
    group.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value }, bubbles: true }),
    );
  }

  it("shows the overview/game-window toggle, defaulting to the game window as a match frames the stage, for a 2D stage", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 1000, startY: 1000 })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const group = findViewModeGroup(root);
    expect(group.getAttribute("value")).toBe("game-window");
    const options = Array.from(
      root.querySelectorAll(".background-preview__view-mode option"),
    ) as HTMLElement[];
    expect(options.map((o) => o.getAttribute("value"))).toEqual([
      "overview",
      "game-window",
    ]);
  });

  it("offers the view toggle for a 3D stage too, its 2D layers in the game's 320 by 240 view", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 5000, startY: 5000 })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      renderModelPreview: vi.fn(),
      modelAssets: {
        status: "success",
        modelBytes: new Uint8Array([1]),
        modelFileName: "stage.glb",
        environmentBytes: null,
        environmentFileName: null,
      },
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    expect(root.querySelector(".background-preview__view-mode")).not.toBeNull();
    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(240);
  });

  it("switching to game-window mode asks the module again, for the game's starting camera, and redraws", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element()], {
      cameraBounds: { left: -100, right: 300, high: -60, low: 20 },
    });
    // A stage that zooms: the game window plays at its start zoom, held to zoomin.
    stage.bgDef.startZoom = 0.8;
    stage.bgDef.zoomIn = 0.8;
    stage.bgDef.zoomOut = 0.5;
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    const group = findViewModeGroup(root);
    drawComposition.mockClear();
    changeViewMode(group, "overview");
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    // Overview: halfway through the camera bounds.
    expect(drawStage.mock.calls.at(-1)?.[2]).toMatchObject({ x: 100 });

    drawComposition.mockClear();
    changeViewMode(group, "game-window");

    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    expect(drawStage.mock.calls.at(-1)?.[2]).toEqual({
      x: 0,
      y: 0,
      zoom: 0.8,
    });
    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(240);
  });

  it("switching back to overview mode asks for the overview camera again", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element()], {
      cameraBounds: { left: -100, right: 300, high: -60, low: 20 },
    });
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    const group = findViewModeGroup(root);
    changeViewMode(group, "game-window");
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[2]).toMatchObject({ x: 0 });
    });

    changeViewMode(group, "overview");
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[2]).toMatchObject({ x: 100 });
    });
  });

  it("re-dispatching the same already-active mode is a no-op (no extra redraw)", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 1000, startY: 1000 })]);
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    const group = findViewModeGroup(root);
    drawComposition.mockClear();
    changeViewMode(group, "overview"); // already active
    expect(drawComposition).not.toHaveBeenCalled();
  });

  it("toggling mode while playing keeps playback running with no error, in both directions", async () => {
    const root = document.createElement("div");
    const stage = stageWith(
      [element({ type: "anim", actionNumber: 5, startX: 1000 })],
      {
        "5": {
          frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
          loopStart: 0,
        },
      },
    );
    const drawComposition = vi.fn();
    let queued: FrameRequestCallback | null = null;
    const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      queued = cb;
      return 1;
    });
    const cancelAnimationFrame = vi.fn(() => {
      queued = null;
    });
    const fire = (timestamp: number) => {
      const cb = queued;
      queued = null;
      cb?.(timestamp);
    };

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      drawComposition,
      requestAnimationFrame,
      cancelAnimationFrame,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    findPlayButton(root).click();
    const group = findViewModeGroup(root);
    changeViewMode(group, "game-window");

    drawComposition.mockClear();
    fire(16);
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    changeViewMode(group, "overview");
    drawComposition.mockClear();
    fire(32);
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    expect(findPlayButton(root).textContent).toBe("Pause");
  });

  it("re-translates the view mode toggle's labels in place on a live locale change", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 1000, startY: 1000 })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
    });
    await vi.waitFor(() => {
      expect(
        root.querySelector(".background-preview__view-mode"),
      ).not.toBeNull();
    });

    const options = Array.from(
      root.querySelectorAll(".background-preview__view-mode option"),
    ) as HTMLElement[];
    expect(options[0]?.textContent).toBe("Overview");
    expect(options[1]?.textContent).toBe("Game window");

    const instance = await initAppI18n();
    await instance.changeLanguage("fr");

    expect(options[0]?.textContent).toBe("Vue d'ensemble");
    expect(options[1]?.textContent).toBe("Fenêtre de jeu");

    await instance.changeLanguage("en");
  });
});

describe("renderBackgroundPreview — blended layers (backlog items 022, 026)", () => {
  const addAlpha = { mode: "add", src: 156, dst: 255, masked: true } as const;

  function lastPlan(drawComposition: ReturnType<typeof vi.fn>) {
    const calls = drawComposition.mock.calls;
    return calls[calls.length - 1]?.[1] as DrawCommand[];
  }

  async function renderWith(layers: DrawnLayer[]) {
    const root = document.createElement("div");
    const drawComposition = vi.fn();
    drawStage.mockResolvedValue({ ok: true, layers });

    renderBackgroundPreview(
      root,
      stageWith([element({ name: "sky" }), element({ name: "grade" })]),
      new Uint8Array(),
      {
        spriteSource: stubSprites(oneValidSprite, onePixelResult),
        drawComposition,
      },
    );
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    return drawComposition;
  }

  it("draws each layer with the blend the module gives for it", async () => {
    const drawComposition = await renderWith([
      fakeLayer({ index: 0 }),
      fakeLayer({ index: 1, blend: addAlpha }),
    ]);

    expect(
      lastPlan(drawComposition).map((c) =>
        c.kind === "sprite" ? c.blend : null,
      ),
    ).toEqual([OPAQUE, addAlpha]);
  });
});

describe("renderBackgroundPreview — layers list in its own container", () => {
  it("builds the layer list in the given container instead of beside the stage", () => {
    const root = document.createElement("div");
    const layersRoot = document.createElement("div");

    renderBackgroundPreview(root, stageWith([element()]), new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      layersRoot,
    });

    expect(
      layersRoot.querySelectorAll(".background-preview__row"),
    ).toHaveLength(1);
    expect(root.querySelector(".background-preview__row")).toBeNull();
    expect(root.querySelector(".background-preview__stack")).not.toBeNull();
  });

  it("keeps the play, reset and view controls with the stage, not in the layers container", async () => {
    const root = document.createElement("div");
    const layersRoot = document.createElement("div");

    renderBackgroundPreview(root, stageWith([element()]), new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      layersRoot,
    });
    await vi.waitFor(() => {
      expect(
        root.querySelector(".background-preview__view-mode"),
      ).not.toBeNull();
    });

    const labels = (container: HTMLElement) =>
      Array.from(container.querySelectorAll("wuik-button")).map(
        (button) => button.textContent,
      );
    expect(labels(layersRoot)).toEqual(["Hide", "Show alone"]);
    expect(labels(root)).toEqual(["Play", "Step", "Reset"]);
  });
});

describe("renderBackgroundPreview — the camera, the playback buttons and the layer actions", () => {
  const bounds = { left: -100, right: 300, high: -60, low: 20 };

  async function renderReady(
    extra: Partial<BackgroundPreviewOptions> = {},
    layerCount = 1,
  ): Promise<HTMLElement> {
    const root = document.createElement("div");
    const stage = stageWith(
      Array.from({ length: layerCount }, (_, i) =>
        element({ name: `layer${i}` }),
      ),
    );
    stage.cameraBounds = bounds;
    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(
        oneValidSprite,
        Array.from(
          { length: layerCount },
          () => onePixelResult[0],
        ) as SpriteImageResult[],
      ),
      ...extra,
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });
    return root;
  }

  function lastCamera(): { x: number; y: number; zoom: number } {
    return drawStage.mock.calls.at(-1)?.[2];
  }

  /** A canvas 640 screen pixels wide shows the 320 pixel game view at 2 screen pixels to a view pixel. */
  function sizeCanvas(root: HTMLElement): HTMLElement {
    const canvas = root.querySelector("canvas") as HTMLCanvasElement;
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 640, height: 480 }) as DOMRect;
    return canvas;
  }

  function pointer(
    target: HTMLElement,
    type: "pointerdown" | "pointermove" | "pointerup",
    clientX: number,
    clientY: number,
  ): void {
    target.dispatchEvent(
      new MouseEvent(type, { clientX, clientY, bubbles: true }),
    );
  }

  it("starts on the game's own camera, the origin", async () => {
    await renderReady();

    expect(lastCamera()).toMatchObject({ x: 0, y: 0 });
  });

  it("moves the camera against a drag, in stage units, and draws again", async () => {
    const root = await renderReady();
    const canvas = sizeCanvas(root);

    pointer(canvas, "pointerdown", 300, 200);
    pointer(canvas, "pointermove", 260, 200); // 40 screen pixels left = 20 view pixels
    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(20);
    });
    pointer(canvas, "pointerup", 260, 200);
    pointer(canvas, "pointermove", 100, 200); // no button down: nothing moves
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(lastCamera().x).toBe(20);
  });

  it("keeps a dragged camera inside the stage's camera bounds", async () => {
    const root = await renderReady();
    const canvas = sizeCanvas(root);

    pointer(canvas, "pointerdown", 600, 200);
    pointer(canvas, "pointermove", -9000, 200);
    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(300); // boundright
    });
    pointer(canvas, "pointermove", 9000, 200);
    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(-100); // boundleft
    });
  });

  describe("a click on the stage", () => {
    const chosenRow = (root: HTMLElement) =>
      root.querySelector<HTMLElement>(".background-preview__row[selected]")
        ?.dataset.elementIndex;
    const line = (root: HTMLElement) =>
      root.querySelector(".chosen-layer__text")?.textContent;

    /** Presses and lets go at a point, as a mouse does. */
    function click(canvas: HTMLElement, x: number, y: number): void {
      pointer(canvas, "pointerdown", x, y);
      pointer(canvas, "pointerup", x, y);
    }

    /** Three layers over one another, all seen everywhere but where the middle one has a hole. */
    async function renderThree(): Promise<{
      root: HTMLElement;
      canvas: HTMLElement;
      drawComposition: ReturnType<typeof vi.fn>;
      onShowInLayers: ReturnType<typeof vi.fn>;
      asked: { x: number; y: number }[];
    }> {
      const asked: { x: number; y: number }[] = [];
      const drawComposition = vi.fn();
      const onShowInLayers = vi.fn();
      const root = await renderReady(
        {
          drawComposition,
          onShowInLayers,
          readSpritePixel: (command, at) => {
            asked.push(at);
            const hasHole = command.elementIndex === 1 && at.x < 20;
            return {
              red: 200,
              green: 0,
              blue: 0,
              alpha: hasHole ? 0 : 255,
            };
          },
        },
        3,
      );
      return {
        root,
        canvas: sizeCanvas(root),
        drawComposition,
        onShowInLayers,
        asked,
      };
    }

    it("chooses the layer seen there: its outline, its row and its name", async () => {
      const { root, canvas, drawComposition, asked } = await renderThree();
      expect(line(root)).toBe(
        "Click the stage to choose the layer you point at.",
      );

      click(canvas, 300, 200);

      // 640 screen pixels for the 320 of the canvas.
      expect(asked[0]).toEqual({ x: 150, y: 100 });
      expect(chosenRow(root)).toBe("2");
      expect(drawComposition.mock.lastCall?.[2]).toBe(2);
      expect(line(root)).toContain("layer2");
      expect(line(root)).toContain("1 of 3");
    });

    it("goes to the one behind with each click at the same place, leaving out one with nothing there", async () => {
      const { root, canvas } = await renderThree();

      click(canvas, 300, 200);
      click(canvas, 300, 200);
      expect(chosenRow(root)).toBe("1");

      click(canvas, 30, 200);
      expect(chosenRow(root)).toBe("2");
      click(canvas, 30, 200);
      expect(chosenRow(root)).toBe("0");
    });

    it("does not count a layer that is hidden", async () => {
      const { root, canvas } = await renderThree();
      const hide = root.querySelectorAll<HTMLElement>(
        ".background-preview__hide",
      )[2] as HTMLElement;
      hide.click();

      click(canvas, 300, 200);

      expect(chosenRow(root)).toBe("1");
    });

    it("is not a drag: a hand that shakes by two pixels chooses and does not move the camera, one that goes further moves it and chooses nothing", async () => {
      const { root, canvas } = await renderThree();

      pointer(canvas, "pointerdown", 300, 200);
      pointer(canvas, "pointermove", 302, 201);
      pointer(canvas, "pointerup", 302, 201);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(chosenRow(root)).toBe("2");
      expect(lastCamera().x).toBe(0);

      pointer(canvas, "pointerdown", 100, 200);
      pointer(canvas, "pointermove", 60, 200);
      pointer(canvas, "pointermove", 100, 200);
      pointer(canvas, "pointerup", 100, 200);
      expect(line(root)).toContain("1 of 3");
      expect(chosenRow(root)).toBe("2");
    });

    it("chooses in the overview too, where nothing moves", async () => {
      const { root, canvas } = await renderThree();
      const view = root.querySelector(
        ".background-preview__view-mode",
      ) as HTMLElement;
      view.dispatchEvent(
        new CustomEvent("wuik-change", { detail: { value: "overview" } }),
      );

      click(canvas, 300, 200);

      expect(chosenRow(root)).toBe("2");
    });

    it("chooses nothing where no layer is seen, and says so", async () => {
      const root = await renderReady({ readSpritePixel: () => null });
      const canvas = sizeCanvas(root);

      click(canvas, 300, 200);

      expect(chosenRow(root)).toBeUndefined();
      expect(line(root)).toBe("No layer is seen there.");
    });

    it("has the layer's row in the Layers section one click away", async () => {
      const { root, canvas, onShowInLayers } = await renderThree();
      click(canvas, 300, 200);

      root.querySelector<HTMLElement>(".chosen-layer wuik-button")?.click();

      expect(onShowInLayers).toHaveBeenCalledOnce();
    });
  });

  it("moves the camera with the arrow keys when the stage has the focus, held to the bounds", async () => {
    const root = await renderReady();
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    expect(stack.tabIndex).toBe(0);

    stack.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(8);
    });
    for (let i = 0; i < 60; i++) {
      stack.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    }
    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(300);
    });
    stack.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(lastCamera().y).toBe(8);
    });
  });

  it("does not draw again for a key that is not an arrow", async () => {
    const root = await renderReady();
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    drawStage.mockClear();

    stack.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(drawStage).not.toHaveBeenCalled();
  });

  it("does not let playing move the camera", async () => {
    const callbacks: FrameRequestCallback[] = [];
    const root = await renderReady({
      requestAnimationFrame: (cb) => callbacks.push(cb),
      cancelAnimationFrame: () => {},
    });

    findButton(root, "Play").click();
    callbacks.shift()?.(0);
    await vi.waitFor(() => {
      expect(callbacks).toHaveLength(1);
    });
    callbacks.shift()?.(50);
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBeGreaterThan(0);
    });

    expect(lastCamera()).toMatchObject({ x: 0, y: 0 });
  });

  it("Reset puts the camera back at the start and the playback at tick 0", async () => {
    const root = await renderReady();
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    stack.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(8);
    });

    findButton(root, "Reset").click();

    await vi.waitFor(() => {
      expect(lastCamera().x).toBe(0);
    });
    expect(drawStage.mock.calls.at(-1)?.[1]).toBe(0);
  });

  function findButton(root: HTMLElement, label: string): HTMLElement {
    const button = Array.from(root.querySelectorAll("wuik-button")).find(
      (el) => el.textContent === label,
    );
    if (!button) throw new Error(`button ${label} not found`);
    return button as HTMLElement;
  }

  it("Step shows the next tick while paused, and is off while playing", async () => {
    const callbacks: FrameRequestCallback[] = [];
    const root = await renderReady({
      requestAnimationFrame: (cb) => callbacks.push(cb),
      cancelAnimationFrame: () => {},
    });
    const step = findButton(root, "Step");
    expect(step.hasAttribute("disabled")).toBe(false);

    step.click();
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(1);
    });
    step.click();
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(2);
    });

    findButton(root, "Play").click();
    expect(step.hasAttribute("disabled")).toBe(true);
    findButton(root, "Pause").click();
    expect(step.hasAttribute("disabled")).toBe(false);
  });

  function plannedIndices(drawComposition: ReturnType<typeof vi.fn>): number[] {
    const plan = drawComposition.mock.calls.at(-1)?.[1] as {
      elementIndex: number;
    }[];
    return plan.map((command) => command.elementIndex);
  }

  function actionButtons(root: HTMLElement, row: number): HTMLElement[] {
    const item = root.querySelectorAll(".background-preview__item")[
      row
    ] as HTMLElement;
    return Array.from(item.querySelectorAll("wuik-button"));
  }

  it("hides a layer from its row, and shows it again", async () => {
    const drawComposition = vi.fn();
    const root = await renderReady({ drawComposition }, 3);
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__item")).toHaveLength(
        3,
      );
    });
    expect(plannedIndices(drawComposition)).toEqual([0, 1, 2]);
    const [hide] = actionButtons(root, 1);
    expect(hide.textContent).toBe("Hide");

    hide.click();

    expect(plannedIndices(drawComposition)).toEqual([0, 2]);
    expect(hide.textContent).toBe("Show");
    hide.click();
    expect(plannedIndices(drawComposition)).toEqual([0, 1, 2]);
    expect(hide.textContent).toBe("Hide");
  });

  it("shows a layer alone from its row, and goes back to every layer on the second press", async () => {
    const drawComposition = vi.fn();
    const root = await renderReady({ drawComposition }, 3);
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__item")).toHaveLength(
        3,
      );
    });
    const [, alone] = actionButtons(root, 2);
    expect(alone.textContent).toBe("Show alone");

    alone.click();

    expect(plannedIndices(drawComposition)).toEqual([2]);
    expect(alone.getAttribute("aria-pressed")).toBe("true");
    alone.click();
    expect(plannedIndices(drawComposition)).toEqual([0, 1, 2]);
    expect(alone.getAttribute("aria-pressed")).toBe("false");
  });

  it("still outlines the selected layer while others are hidden, and not one that is hidden", async () => {
    const drawComposition = vi.fn();
    const root = await renderReady({ drawComposition }, 2);
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__item")).toHaveLength(
        2,
      );
    });
    (
      root.querySelectorAll(".background-preview__row")[1] as HTMLElement
    ).click();
    expect(drawComposition.mock.calls.at(-1)?.[2]).toBe(1);

    actionButtons(root, 0)[0].click(); // hide layer 0

    expect(drawComposition.mock.calls.at(-1)?.[2]).toBe(1);
    expect(plannedIndices(drawComposition)).toEqual([1]);
  });

  it("marks the stage as movable in the game window only, not in the overview", async () => {
    const root = await renderReady();
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    const select = root.querySelector(
      ".background-preview__view-mode",
    ) as HTMLElement;
    expect(stack.classList.contains("background-preview__stack--movable")).toBe(
      true,
    );

    select.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value: "overview" } }),
    );
    expect(stack.classList.contains("background-preview__stack--movable")).toBe(
      false,
    );
    await vi.waitFor(() => {
      expect(drawStage).toHaveBeenCalledTimes(2); // the first draw, then the overview's
    });
    drawStage.mockClear();
    stack.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(drawStage).not.toHaveBeenCalled();
  });
});

describe("renderBackgroundPreview — a 3D stage's camera, layers and zoom", () => {
  const bounds = { left: -100, right: 300, high: -60, low: 20 };
  const successModel: ModelAssetsResolution = {
    status: "success",
    modelBytes: new Uint8Array([1]),
    modelFileName: "stage.glb",
    environmentBytes: null,
    environmentFileName: null,
  };

  function fakeControl() {
    return {
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      seek: vi.fn(),
      setSpeed: vi.fn(),
      tick: vi.fn().mockReturnValue(0),
      onTick: vi.fn(),
      loopTicks: vi.fn().mockReturnValue(null),
    };
  }

  /** A model stage with `layerCount` 2D layers, a camera that zooms between 0.5 and 1, and the module's fake. */
  async function renderModelStage(layerCount: number) {
    const root = document.createElement("div");
    const stage = stageWith(
      layerCount === 0
        ? []
        : Array.from({ length: layerCount }, (_, i) =>
            element({ name: `layer${i}` }),
          ),
    );
    stage.cameraBounds = bounds;
    stage.bgDef.zoomOut = 0.5;
    stage.bgDef.zoomIn = 1;
    stage.bgDef.tension = 50;
    const control = fakeControl();
    const drawComposition = vi.fn();
    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(
        oneValidSprite,
        Array.from(
          { length: layerCount },
          () => onePixelResult[0],
        ) as SpriteImageResult[],
      ),
      drawComposition,
      renderModelPreview: vi.fn().mockReturnValue(control),
      modelAssets: successModel,
    });
    if (layerCount > 0) {
      await vi.waitFor(() => {
        expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
          false,
        );
      });
    }
    return { root, control, drawComposition };
  }

  const rows = (root: HTMLElement) =>
    Array.from(root.querySelectorAll(".background-preview__item"));
  const rowButtons = (root: HTMLElement, index: number) =>
    Array.from(
      rows(root)[index]?.querySelectorAll("wuik-button") ?? [],
    ) as HTMLElement[];
  const lastCameraOf = (control: ReturnType<typeof fakeControl>) =>
    control.setCamera.mock.calls.at(-1)?.[0];
  const key = (target: HTMLElement, name: string) =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );

  it("moves the model's camera and the 2D layers' camera together with an arrow key, inside the bounds", async () => {
    const { root, control } = await renderModelStage(1);
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    expect(stack.tabIndex).toBe(0);
    drawStage.mockClear();

    key(stack, "ArrowRight");

    expect(lastCameraOf(control)).toEqual({ x: 8, y: 0, zoom: 1 });
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[2]).toEqual({ x: 8, y: 0, zoom: 1 });
    });
    for (let i = 0; i < 80; i++) key(stack, "ArrowRight");
    // zoom 1 with zoomout 0.5 reaches 160 beyond boundright (camera.go XBound).
    expect(lastCameraOf(control).x).toBe(460);
  });

  it("moves the camera of a model-only stage with the keys and a drag, and steps and resets its model", async () => {
    const { root, control } = await renderModelStage(0);
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    expect(stack.tabIndex).toBe(0);

    key(stack, "ArrowDown");
    expect(lastCameraOf(control)).toEqual({ x: 0, y: 8, zoom: 1 });
    stack.getBoundingClientRect = () => ({ width: 640 }) as DOMRect;
    stack.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 300, clientY: 200 }),
    );
    stack.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 260, clientY: 200 }),
    );
    expect(lastCameraOf(control)).toEqual({ x: 20, y: 8, zoom: 1 });

    const button = (label: string) =>
      Array.from(root.querySelectorAll("wuik-button")).find(
        (b) => b.textContent === label,
      ) as HTMLElement;
    button("Step").click();
    expect(control.step).toHaveBeenCalledTimes(1);
    button("Reset").click();
    expect(control.reset).toHaveBeenCalledTimes(1);
    expect(lastCameraOf(control)).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("lists the model first, then the 2D layers, each with Hide and Show alone", async () => {
    const { root } = await renderModelStage(2);

    expect(rows(root)).toHaveLength(3);
    expect(rows(root)[0]?.textContent).toContain("3D model");
    expect(rows(root)[1]?.textContent).toContain("layer0");
    expect(rowButtons(root, 0).map((b) => b.textContent)).toEqual([
      "Hide",
      "Show alone",
    ]);
  });

  it("hides the model alone, and shows it again", async () => {
    const { root, control, drawComposition } = await renderModelStage(1);
    drawComposition.mockClear();

    rowButtons(root, 0)[0]?.click();

    expect(control.setVisible).toHaveBeenLastCalledWith(false);
    // The 2D layer is still drawn.
    expect(drawComposition.mock.calls.at(-1)?.[1]).toHaveLength(1);
    rowButtons(root, 0)[0]?.click();
    expect(control.setVisible).toHaveBeenLastCalledWith(true);
  });

  it("shows a 2D layer alone by hiding the model, and the model alone by hiding every 2D layer", async () => {
    const { root, control, drawComposition } = await renderModelStage(2);

    rowButtons(root, 1)[1]?.click(); // layer0 alone
    expect(control.setVisible).toHaveBeenLastCalledWith(false);
    expect(drawComposition.mock.calls.at(-1)?.[1]).toHaveLength(1);

    rowButtons(root, 0)[1]?.click(); // the model alone
    expect(control.setVisible).toHaveBeenLastCalledWith(true);
    expect(drawComposition.mock.calls.at(-1)?.[1]).toHaveLength(0);
  });

  it("lists the model alone for a model-only stage, and hides it", async () => {
    const { root, control } = await renderModelStage(0);

    expect(rows(root)).toHaveLength(1);
    rowButtons(root, 0)[0]?.click();

    expect(control.setVisible).toHaveBeenLastCalledWith(false);
  });

  it("has a fighters' distance slider that zooms the model and the layers out, from close to far", async () => {
    const { root, control } = await renderModelStage(1);
    const slider = root.querySelector(
      ".background-preview__distance wuik-slider",
    ) as HTMLElement;
    expect(slider).not.toBeNull();
    // The kit's readout says "Close" at one end and "Far" at the other, and in
    // between the distance in view pixels (the far end is 540 here).
    const say = (slider as unknown as { formatValue: (v: number) => string })
      .formatValue;
    expect(say(0)).toBe("Close");
    expect(say(1000)).toBe("Far");
    expect(say(500)).toBe("270 px");
    drawStage.mockClear();

    // The far end is 540 (320 / 0.5 - 100): the middle is 270, 320 / (270 + 100).
    slider.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value: 500 } }),
    );
    expect(lastCameraOf(control).zoom).toBeCloseTo(320 / 370, 10);
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[2].zoom).toBeCloseTo(320 / 370, 10);
    });
    slider.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value: 1000 } }),
    );
    expect(lastCameraOf(control).zoom).toBe(0.5);
  });

  it("puts the slider and the zoom back at the round start with Reset", async () => {
    const { root, control } = await renderModelStage(0);
    const slider = root.querySelector(
      ".background-preview__distance wuik-slider",
    ) as HTMLElement;
    slider.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value: 1000 } }),
    );
    expect(lastCameraOf(control).zoom).toBe(0.5);

    (
      Array.from(root.querySelectorAll("wuik-button")).find(
        (b) => b.textContent === "Reset",
      ) as HTMLElement
    ).click();

    expect(lastCameraOf(control).zoom).toBe(1);
    // The round start is the fighters 140 apart: 140 / 540 of the way, 259 thousandths.
    expect(slider.getAttribute("value")).toBe("259");
  });

  it("has no distance slider for a stage that does not zoom", async () => {
    const root = document.createElement("div");
    renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
      renderModelPreview: vi.fn().mockReturnValue(fakeControl()),
      modelAssets: successModel,
    });

    expect(
      root.querySelector(".background-preview__distance wuik-slider"),
    ).toBeNull();
  });

  it("hides the slider and does not move the camera in the overview", async () => {
    const { root, control } = await renderModelStage(0);
    const stack = root.querySelector(
      ".background-preview__stack",
    ) as HTMLElement;
    const select = root.querySelector(
      ".background-preview__view-mode",
    ) as HTMLElement;
    const distance = root.querySelector(
      ".background-preview__distance",
    ) as HTMLElement;
    expect(distance.hidden).toBe(false);

    select.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value: "overview" } }),
    );
    control.setCamera.mockClear();
    key(stack, "ArrowRight");

    expect(distance.hidden).toBe(true);
    expect(control.setCamera).not.toHaveBeenCalled();
    expect(stack.classList.contains("background-preview__stack--movable")).toBe(
      false,
    );
  });
});

describe("renderBackgroundPreview — the timeline", () => {
  const successModel: ModelAssetsResolution = {
    status: "success",
    modelBytes: new Uint8Array([1]),
    modelFileName: "stage.glb",
    environmentBytes: null,
    environmentFileName: null,
  };

  async function renderTimeline(
    shape: (stage: StageData) => void = () => {},
    extra: Partial<BackgroundPreviewOptions> = {},
  ) {
    const root = document.createElement("div");
    const stage = stageWith([element({ name: "sky" })], {
      "0": { frames: [frame(30), frame(30)], loopStart: 0 },
    });
    shape(stage);
    renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      ...extra,
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });
    const slider = root.querySelector(
      ".background-preview__timeline wuik-slider",
    ) as HTMLElement;
    const readout = () =>
      root.querySelector(".background-preview__timeline-readout")?.textContent;
    const seek = (value: number) =>
      slider.dispatchEvent(
        new CustomEvent("wuik-input", { detail: { value } }),
      );
    return { root, slider, readout, seek };
  }

  function frame(time: number) {
    return { sprite: { group: 0, image: 0 }, time };
  }

  const button = (root: HTMLElement, label: string) =>
    Array.from(root.querySelectorAll("wuik-button")).find(
      (b) => b.textContent === label,
    ) as HTMLElement;

  it("sits between the stage and the buttons, from tick 0 to the end of the stage's loop", async () => {
    const { root, slider, readout } = await renderTimeline();
    const panel = root.querySelector(".background-preview") as HTMLElement;
    const order = Array.from(panel.querySelectorAll("div, wuik-toolbar")).map(
      (part) => part.className,
    );

    expect(slider.getAttribute("max")).toBe("60"); // two frames of 30 ticks
    expect(readout()).toBe("Tick 0 · 0.00 s · Loop: 60 ticks (1.00 s)");
    expect(order.indexOf("background-preview__area")).toBeLessThan(
      order.indexOf("background-preview__timeline"),
    );
    expect(order.indexOf("background-preview__timeline")).toBeLessThan(
      order.indexOf("background-preview__controls"),
    );
  });

  it("has a minute of ticks and says so when nothing loops", async () => {
    const { slider, readout } = await renderTimeline((stage) => {
      stage.animations = null;
    });

    expect(slider.getAttribute("max")).toBe("3600");
    expect(readout()).toBe("Tick 0 · 0.00 s · No loop");
  });

  it("shows the layers of the tick it is moved to, forward and back, in one call each", async () => {
    const { seek, readout } = await renderTimeline();
    drawStage.mockClear();

    seek(40);
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(40);
    });
    expect(readout()).toContain("Tick 40 · 0.67 s");
    seek(10);
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(10);
    });
    expect(readout()).toContain("Tick 10");
  });

  it("answers a burst of moves with the last one, not one call for each", async () => {
    const { seek } = await renderTimeline();
    drawStage.mockClear();

    for (let value = 1; value <= 20; value++) seek(value);
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(20);
    });

    expect(drawStage.mock.calls.length).toBeLessThan(5);
  });

  it("follows Step and Reset", async () => {
    const { root, readout } = await renderTimeline();

    button(root, "Step").click();
    await vi.waitFor(() => {
      expect(readout()).toContain("Tick 1 ·");
    });
    button(root, "Reset").click();
    await vi.waitFor(() => {
      expect(readout()).toContain("Tick 0 ·");
    });
  });

  it("plays on from the tick it was moved to", async () => {
    const callbacks: FrameRequestCallback[] = [];
    const { root, seek } = await renderTimeline(() => {}, {
      requestAnimationFrame: (cb) => callbacks.push(cb),
      cancelAnimationFrame: () => {},
    });
    seek(40);
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(40);
    });

    button(root, "Play").click();
    callbacks.shift()?.(0);
    await vi.waitFor(() => {
      expect(callbacks).toHaveLength(1);
    });
    callbacks.shift()?.(50);

    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBeGreaterThanOrEqual(42);
    });
  });

  it("moves the model to the same tick", async () => {
    const control = {
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      seek: vi.fn(),
      setSpeed: vi.fn(),
      tick: vi.fn().mockReturnValue(0),
      onTick: vi.fn(),
      loopTicks: vi.fn().mockReturnValue(null),
    };
    const { seek } = await renderTimeline(() => {}, {
      renderModelPreview: vi.fn().mockReturnValue(control),
      modelAssets: successModel,
    });

    seek(40);

    expect(control.seek).toHaveBeenCalledWith(40);
  });

  it("gives a model-only stage its own timeline, following the model's tick and loop", () => {
    const root = document.createElement("div");
    let listener: (tick: number) => void = () => {};
    let loop: number | null = null;
    const control = {
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      seek: vi.fn(),
      setSpeed: vi.fn(),
      tick: vi.fn().mockReturnValue(0),
      onTick: vi.fn((next: (tick: number) => void) => {
        listener = next;
      }),
      loopTicks: vi.fn(() => loop),
    };
    renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
      renderModelPreview: vi.fn().mockReturnValue(control),
      modelAssets: successModel,
    });
    const slider = root.querySelector(
      ".background-preview__timeline wuik-slider",
    ) as HTMLElement;
    const readout = () =>
      root.querySelector(".background-preview__timeline-readout")?.textContent;
    expect(readout()).toBe("Tick 0 · 0.00 s · No loop");

    // The model loads and has a loop; the tick moves.
    loop = 90;
    listener(12);

    expect(readout()).toBe("Tick 12 · 0.20 s · Loop: 90 ticks (1.50 s)");
    expect(slider.getAttribute("max")).toBe("90");
    slider.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value: 50 } }),
    );
    expect(control.seek).toHaveBeenCalledWith(50);
  });

  it("lists the controller groups, folded", async () => {
    const { root } = await renderTimeline((stage) => {
      stage.bgCtrlDefs = [
        {
          name: "blink",
          ctrlIds: null,
          loopTime: 0,
          controllers: [{ type: "visible", ctrlIds: null, time: 30 }],
        },
      ];
    });

    const details = root.querySelector("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")?.textContent).toBe(
      "Controller groups (1)",
    );
  });
});

describe("renderBackgroundPreview — the speed and the actions of the shortcuts", () => {
  const successModel: ModelAssetsResolution = {
    status: "success",
    modelBytes: new Uint8Array([1]),
    modelFileName: "stage.glb",
    environmentBytes: null,
    environmentFileName: null,
  };

  function control() {
    return {
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      setSpeed: vi.fn(),
      seek: vi.fn(),
      tick: vi.fn().mockReturnValue(7),
      onTick: vi.fn(),
      loopTicks: vi.fn().mockReturnValue(null),
    };
  }

  async function render(
    extra: Partial<BackgroundPreviewOptions> = {},
    shape: (stage: StageData) => void = () => {},
  ) {
    const root = document.createElement("div");
    const stage = stageWith([element({ name: "sky" })]);
    stage.cameraBounds = { left: -100, right: 300, high: -60, low: 20 };
    shape(stage);
    const actions = renderBackgroundPreview(root, stage, new Uint8Array(), {
      spriteSource: stubSprites(oneValidSprite, onePixelResult),
      ...extra,
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });
    return { root, actions };
  }

  const button = (root: HTMLElement, label: string) =>
    Array.from(root.querySelectorAll("wuik-button")).find(
      (b) => b.textContent === label,
    ) as HTMLElement;
  const readout = (root: HTMLElement) =>
    root.querySelector(".background-preview__timeline-readout")?.textContent;

  it("offers a quarter, a half, normal and double speed, normal first chosen, with a label", async () => {
    const { root } = await render();
    const select = root.querySelector(
      ".background-preview__speed",
    ) as HTMLElement;
    const options = Array.from(select.querySelectorAll("option")).map(
      (option) => [option.value, option.textContent],
    );

    expect(select.getAttribute("label")).toBe("Speed");
    expect(select.getAttribute("value")).toBe("1");
    expect(options).toEqual([
      ["0.25", "¼×"],
      ["0.5", "½×"],
      ["1", "1×"],
      ["2", "2×"],
    ]);
  });

  it("plays at the speed chosen: 100 ms at half speed is 3 ticks", async () => {
    const callbacks: FrameRequestCallback[] = [];
    const { root } = await render({
      requestAnimationFrame: (cb) => callbacks.push(cb),
      cancelAnimationFrame: () => {},
    });
    const select = root.querySelector(
      ".background-preview__speed",
    ) as HTMLElement;
    select.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value: "0.5" } }),
    );

    button(root, "Play").click();
    callbacks.shift()?.(0);
    await vi.waitFor(() => {
      expect(callbacks).toHaveLength(1);
    });
    callbacks.shift()?.(100);

    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[1]).toBe(3);
    });
  });

  it("gives the model the speed too", async () => {
    const model = control();
    const { root } = await render({
      renderModelPreview: vi.fn().mockReturnValue(model),
      modelAssets: successModel,
    });

    root
      .querySelector(".background-preview__speed")
      ?.dispatchEvent(
        new CustomEvent("wuik-change", { detail: { value: "2" } }),
      );

    expect(model.setSpeed).toHaveBeenLastCalledWith(2);
  });

  it("gives the shortcuts what the buttons do: play or pause, step, back a tick, reset", async () => {
    const { root, actions } = await render();

    actions?.togglePlay();
    expect(button(root, "Pause")).toBeDefined();
    actions?.togglePlay();
    expect(button(root, "Play")).toBeDefined();

    actions?.step();
    actions?.step();
    actions?.step();
    await vi.waitFor(() => {
      expect(readout(root)).toContain("Tick 3 ·");
    });
    actions?.stepBack();
    await vi.waitFor(() => {
      expect(readout(root)).toContain("Tick 2 ·");
    });
    actions?.reset();
    await vi.waitFor(() => {
      expect(readout(root)).toContain("Tick 0 ·");
    });
  });

  it("does not go back before tick 0", async () => {
    const { root, actions } = await render();

    actions?.stepBack();

    await vi.waitFor(() => {
      expect(readout(root)).toContain("Tick 0 ·");
    });
  });

  it("moves the fighters' distance by 5% with zoom in and zoom out, inside 0 and 100, and the zoom follows", async () => {
    const { root, actions } = await render({}, (stage) => {
      stage.bgDef.zoomOut = 0.5;
      stage.bgDef.zoomIn = 1;
      stage.bgDef.tension = 50;
    });
    const slider = root.querySelector(
      ".background-preview__distance wuik-slider",
    ) as HTMLElement;
    // The round start, 140 apart of 540: step 259 of 1000.
    expect(slider.getAttribute("value")).toBe("259");

    actions?.zoomOut();
    expect(slider.getAttribute("value")).toBe("309");
    actions?.zoomIn();
    actions?.zoomIn();
    expect(slider.getAttribute("value")).toBe("209");
    for (let i = 0; i < 10; i++) actions?.zoomIn();
    expect(slider.getAttribute("value")).toBe("0");
    for (let i = 0; i < 30; i++) actions?.zoomOut();
    expect(slider.getAttribute("value")).toBe("1000");
    await vi.waitFor(() => {
      expect(drawStage.mock.calls.at(-1)?.[2].zoom).toBe(0.5);
    });
  });

  it("has nothing to zoom on a stage that does not zoom", async () => {
    const { root, actions } = await render();
    drawStage.mockClear();

    actions?.zoomOut();

    expect(root.querySelector(".background-preview__distance")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(drawStage).not.toHaveBeenCalled();
  });

  it("steps, goes back and resets a model-only stage through its model", () => {
    const root = document.createElement("div");
    const model = control();
    const actions = renderBackgroundPreview(
      root,
      stageWith([]),
      new Uint8Array(),
      {
        renderModelPreview: vi.fn().mockReturnValue(model),
        modelAssets: successModel,
      },
    );

    actions?.step();
    actions?.stepBack();
    actions?.reset();
    actions?.togglePlay();

    expect(model.step).toHaveBeenCalledTimes(1);
    // The model is at tick 7: back is tick 6.
    expect(model.seek).toHaveBeenCalledWith(6);
    expect(model.reset).toHaveBeenCalledTimes(1);
    expect(model.setPlaying).toHaveBeenCalledWith(true);
  });

  it("gives nothing to do for a stage with nothing to show", () => {
    expect(
      renderBackgroundPreview(
        document.createElement("div"),
        stageWith(null),
        new Uint8Array(),
      ),
    ).toBeUndefined();
  });
});
