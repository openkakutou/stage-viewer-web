import { beforeEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";
import type {
  BGBlendRequest,
  SpritePixelResult,
  SpriteSheetResult,
} from "../wasm/bridge.ts";
import type {
  BGAnimation,
  BGCamera,
  BGCtrlState,
  BGElement,
  BGPlacement,
  BGSpriteInfo,
  BGView,
  StageData,
} from "../wasm/types.ts";
import type { DrawCommand } from "./background-composition.ts";
import {
  type BackgroundPreviewOptions,
  renderBackgroundPreview,
} from "./background-preview.ts";

// The module's `placeBGElementsOf` is replaced by a fake that puts each element
// at its start plus the camera, so these tests are about what the preview asks
// the module (tick, camera, view, sprites) and draws from its answer; the real
// module's placement is tested in `stage` and in background-composition.corpus.test.ts.
// `openStage` hands out handles and the fake finds the stage it was opened with;
// `placeBGElements` stays the name of the fake placement, called with that stage.
const placeBGElements = vi.hoisted(() => vi.fn());
const openStage = vi.hoisted(() => vi.fn());
const closeStage = vi.hoisted(() => vi.fn());
const placeBGElementsOf = vi.hoisted(() => vi.fn());
const openedStages = vi.hoisted(() => new Map<number, unknown>());
vi.mock("../wasm/bridge.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../wasm/bridge.ts")>()),
  openStage,
  closeStage,
  placeBGElementsOf,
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

function fakeModule(
  stage: StageData,
  _tick: number,
  camera: BGCamera,
  _view: BGView,
  sprites: readonly BGSpriteInfo[],
) {
  const placements = (stage.elements ?? []).map((el, index) => {
    const sprite = sprites[index];
    const x = el.startX + camera.x;
    return fakePlacement({
      drawn: (sprite?.width ?? 0) > 0,
      x,
      y: el.startY + camera.y,
      bottomX: x,
      width: sprite?.width ?? 0,
      bottomWidth: sprite?.width ?? 0,
      height: sprite?.height ?? 0,
    });
  });
  return Promise.resolve({ ok: true as const, placements });
}

// The module hides a layer while a controller says so; ticks 10 to 19 here.
function moduleHidingBetween10And20(
  stage: StageData,
  tick: number,
  camera: BGCamera,
  view: BGView,
  sprites: readonly BGSpriteInfo[],
) {
  return fakeModule(stage, tick, camera, view, sprites).then((answer) => ({
    ...answer,
    placements: answer.placements.map((placement) => ({
      ...placement,
      drawn: placement.drawn && (tick < 10 || tick >= 20),
    })),
  }));
}

beforeEach(() => {
  placeBGElements.mockReset();
  placeBGElements.mockImplementation(fakeModule);
  openedStages.clear();
  let nextHandle = 1;
  openStage.mockReset();
  openStage.mockImplementation((stage: unknown) => {
    const handle = nextHandle++;
    openedStages.set(handle, stage);
    return Promise.resolve({ ok: true, handle });
  });
  placeBGElementsOf.mockReset();
  placeBGElementsOf.mockImplementation(
    (
      handle: number,
      tick: number,
      camera: unknown,
      view: unknown,
      sprites: unknown,
    ) => {
      if (!openedStages.has(handle)) {
        return Promise.resolve({ ok: false, error: "unknown handle" });
      }
      return placeBGElements(
        openedStages.get(handle),
        tick,
        camera,
        view,
        sprites,
      );
    },
  );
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

function stubLoadSpriteSheet(result: SpriteSheetResult) {
  return vi.fn().mockResolvedValue(result);
}

function stubResolveSpritePixels(results: SpritePixelResult[]) {
  return vi.fn().mockResolvedValue(results);
}

const oneValidSprite: SpriteSheetResult = {
  ok: true,
  spriteGroups: [
    {
      index: 0,
      sprites: [
        {
          group: 0,
          image: 0,
          width: 40,
          height: 20,
          axisX: 0,
          axisY: 0,
          palette: 0,
        },
      ],
    },
  ],
};

const onePixelResult: SpritePixelResult[] = [
  { ok: true, pixels: new Uint8Array(40 * 20 * 4), width: 40, height: 20 },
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

    expect(root.querySelector(".background-preview__empty")).not.toBeNull();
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelectorAll(".background-preview__row")).toHaveLength(1);
    });

    const playButton = root.querySelector<HTMLElement>("wuik-button");
    expect(playButton?.textContent).toBe("Play");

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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels([
        { ok: false, error: "not found" },
      ]),
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__row")).not.toBeNull();
    });

    expect(root.querySelector(".background-preview__row")?.textContent).toMatch(
      /invalid/i,
    );
  });

  it("shows a spinner alongside the decoding-sprites status, removed once decoding finishes", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
    });

    const status = root.querySelector(".background-preview__status");
    expect(status).not.toBeNull();
    expect(status?.querySelector("wuik-spinner")).not.toBeNull();

    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__row")).not.toBeNull();
    });
    expect(root.querySelector(".background-preview__status")).toBeNull();
  });

  it("degrades to showing the list (every reference unresolved) instead of hanging when the WASM module itself fails to start", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: vi.fn().mockRejectedValue(new Error("network error")),
      resolveSpritePixels: vi
        .fn()
        .mockRejectedValue(new Error("network error")),
    });

    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__row")).not.toBeNull();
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels([]),
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__row")).not.toBeNull();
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
      resolveAnimationFrames: vi
        .fn()
        .mockResolvedValue({ ok: true, sprites: [{ group: 0, image: 0 }] }),
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".background-preview__row")).not.toBeNull();
    });
    await vi.waitFor(() => {
      const rowText =
        root.querySelector(".background-preview__row")?.textContent ?? "";
      expect(rowText).not.toMatch(/no matching animation|invalid/i);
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
      const resolveAnimationFrames = vi
        .fn()
        .mockResolvedValue({ ok: true, sprites: [{ group: 0, image: 0 }] });
      const drawComposition = vi.fn();

      renderBackgroundPreview(root, stage, new Uint8Array(), {
        loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
        resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
        resolveAnimationFrames,
        drawComposition,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
      });
      await vi.waitFor(() => {
        expect(root.querySelector(".background-preview__row")).not.toBeNull();
      });

      return { root, resolveAnimationFrames, drawComposition };
    }

    it("starts paused, with a Play control that switches to Pause once clicked", async () => {
      const raf = fakeRaf();
      const { root } = await renderAnimatedStage(raf);

      expect(playButton(root).textContent).toBe("Play");
      playButton(root).click();
      expect(playButton(root).textContent).toBe("Pause");
    });

    it("issues one batched resolveAnimationFrames call per tick while playing", async () => {
      const raf = fakeRaf();
      const { root, resolveAnimationFrames } = await renderAnimatedStage(raf);
      resolveAnimationFrames.mockClear();

      playButton(root).click();
      raf.fire(16);
      await vi.waitFor(() => {
        expect(resolveAnimationFrames).toHaveBeenCalledTimes(1);
      });
    });

    it("stops issuing ticks once paused", async () => {
      const raf = fakeRaf();
      const { root, resolveAnimationFrames } = await renderAnimatedStage(raf);
      resolveAnimationFrames.mockClear();

      playButton(root).click();
      raf.fire(16);
      await vi.waitFor(() => {
        expect(resolveAnimationFrames).toHaveBeenCalledTimes(1);
      });
      playButton(root).click(); // pause
      expect(raf.isQueued()).toBe(false);

      resolveAnimationFrames.mockClear();
      raf.fire(32); // no-op: nothing was queued after pause
      expect(resolveAnimationFrames).not.toHaveBeenCalled();
    });

    it("resumes from the same elapsed position instead of resetting to zero", async () => {
      const raf = fakeRaf();
      const { root, resolveAnimationFrames } = await renderAnimatedStage(raf);
      resolveAnimationFrames.mockClear();

      playButton(root).click();
      raf.fire(16);
      await vi.waitFor(() =>
        expect(resolveAnimationFrames).toHaveBeenCalledTimes(1),
      );
      const firstElapsedTicks = resolveAnimationFrames.mock.calls[0]?.[0]?.[0]
        ?.elapsedTicks as number;

      playButton(root).click(); // pause
      playButton(root).click(); // resume
      resolveAnimationFrames.mockClear();
      raf.fire(16); // first tick after resuming has no prior timestamp, so its own delta is 0 —
      // elapsedTicks must still reflect everything accumulated before the pause, never reset to 0.
      await vi.waitFor(() => {
        expect(resolveAnimationFrames).toHaveBeenCalledTimes(1);
      });
      const resumedElapsedTicks = resolveAnimationFrames.mock.calls[0]?.[0]?.[0]
        ?.elapsedTicks as number;

      expect(resumedElapsedTicks).toBeGreaterThanOrEqual(firstElapsedTicks);
    });

    it("cancels a previous playback loop when the render function is called again on the same root", async () => {
      const raf = fakeRaf();
      const { root, resolveAnimationFrames } = await renderAnimatedStage(raf);
      playButton(root).click();
      expect(raf.isQueued()).toBe(true);

      renderBackgroundPreview(root, stageWith([]), new Uint8Array(), {
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
      });

      expect(raf.cancelAnimationFrame).toHaveBeenCalled();
      expect(raf.isQueued()).toBe(false);
      resolveAnimationFrames.mockClear();
      raf.fire(16);
      expect(resolveAnimationFrames).not.toHaveBeenCalled();
    });

    describe("BGCtrl controllers", () => {
      type Plan = {
        elementIndex: number;
        x: number;
        y: number;
        width: number;
      }[];

      function state(overrides: Partial<BGCtrlState> = {}): BGCtrlState {
        return {
          name: "el",
          visible: true,
          enabled: true,
          offsetX: 0,
          offsetY: 0,
          animAction: -1,
          animElapsed: 0,
          ...overrides,
        };
      }

      const action200: BGAnimation = {
        frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
        loopStart: 0,
      };
      const action300: BGAnimation = {
        frames: [{ sprite: { group: 0, image: 1 }, time: 10 }],
        loopStart: 0,
      };
      // A group with a controller that switches an animation: the states of
      // the controllers are asked for only then.
      const controllerDefs = [
        {
          name: "g",
          ctrlIds: null,
          loopTime: 0,
          controllers: [{ type: "anim", ctrlIds: null, time: 0 }],
        },
      ];

      async function renderControlled(options: {
        elements: BGElement[];
        animations?: Record<string, BGAnimation> | null;
        withControllers?: boolean;
        resolveBGCtrlState: ReturnType<typeof vi.fn>;
        resolveAnimationFrames?: ReturnType<typeof vi.fn>;
        sheet?: SpriteSheetResult;
        pixels?: SpritePixelResult[];
      }) {
        const raf = fakeRaf();
        const root = document.createElement("div");
        const stage = {
          ...stageWith(options.elements, options.animations ?? null),
          bgCtrlDefs: options.withControllers === false ? null : controllerDefs,
        };
        const drawComposition = vi.fn();
        const resolveSpritePixels = stubResolveSpritePixels(
          options.pixels ?? onePixelResult,
        );
        renderBackgroundPreview(root, stage, new Uint8Array(), {
          loadSpriteSheet: stubLoadSpriteSheet(options.sheet ?? oneValidSprite),
          resolveSpritePixels,
          resolveAnimationFrames: (options.resolveAnimationFrames ??
            vi.fn().mockResolvedValue({
              ok: true,
              sprites: [],
            })) as BackgroundPreviewOptions["resolveAnimationFrames"],
          resolveBGCtrlState:
            options.resolveBGCtrlState as BackgroundPreviewOptions["resolveBGCtrlState"],
          drawComposition,
          requestAnimationFrame: raf.requestAnimationFrame,
          cancelAnimationFrame: raf.cancelAnimationFrame,
        });
        await vi.waitFor(() => {
          expect(drawComposition).toHaveBeenCalled();
        });
        const group = root.querySelector("wuik-radio-group") as HTMLElement;
        group.dispatchEvent(
          new CustomEvent("wuik-change", {
            detail: { value: "game-window" },
            bubbles: true,
          }),
        );
        return { root, raf, drawComposition, resolveSpritePixels };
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

      function hideBetween10And20(_stage: StageData, ticks: number[]) {
        return Promise.resolve({
          ok: true,
          states: ticks.map((tick) => [
            state({ visible: tick < 10 || tick >= 20 }),
          ]),
        });
      }

      function buttonByText(root: HTMLElement, text: string): HTMLElement {
        const button = Array.from(root.querySelectorAll("wuik-button")).find(
          (el) => el.textContent === text,
        );
        if (!button) throw new Error(`${text} button not found`);
        return button as HTMLElement;
      }

      it("does not draw an element at a tick where the module says it is hidden, and draws it again later", async () => {
        placeBGElements.mockImplementation(moduleHidingBetween10And20);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky" })],
          resolveBGCtrlState: vi.fn(hideBetween10And20),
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

      it("serves 60 consecutive ticks from one window call, then refills when playback leaves the window and on Reset", async () => {
        const resolveBGCtrlState = vi.fn(hideBetween10And20);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky" })],
          resolveBGCtrlState,
        });
        const windowTicks = (call: number) =>
          resolveBGCtrlState.mock.calls[call]?.[1] as number[];
        const range = (from: number) =>
          Array.from({ length: 60 }, (_, i) => from + i);
        expect(windowTicks(0)).toEqual(range(0));

        playButton(root).click();
        // 16 ms per frame is 0.96 tick: 50 frames reach tick 48, inside [0, 59].
        for (let k = 0; k < 50; k++) {
          await fireFrame(raf, drawComposition, k * 16);
        }
        expect(resolveBGCtrlState).toHaveBeenCalledTimes(1);

        // Frame k=63 is the first one at tick 60 (63 * 0.96 = 60.48).
        for (let k = 50; k < 70; k++) {
          await fireFrame(raf, drawComposition, k * 16);
        }
        expect(resolveBGCtrlState).toHaveBeenCalledTimes(2);
        expect(windowTicks(1)).toEqual(range(60));

        buttonByText(root, "Reset").click();
        await vi.waitFor(() => {
          expect(resolveBGCtrlState).toHaveBeenCalledTimes(3);
        });
        expect(windowTicks(2)).toEqual(range(0));
      });

      it("draws the element where the module places it at each tick, the controllers' offsets included", async () => {
        // The module folds a controller's offset into the place: here 7 and -3
        // from tick 10 on.
        placeBGElements.mockImplementation(
          (
            stage: StageData,
            tick: number,
            ...rest: [BGCamera, BGView, BGSpriteInfo[]]
          ) =>
            fakeModule(stage, tick, ...rest).then((answer) => ({
              ...answer,
              placements: answer.placements.map((placement) => ({
                ...placement,
                x: placement.x + (tick >= 10 ? 7 : 0),
                bottomX: placement.x + (tick >= 10 ? 7 : 0),
                y: placement.y + (tick >= 10 ? -3 : 0),
              })),
            })),
        );
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky", startX: 10, startY: 20 })],
          resolveBGCtrlState: vi.fn((_stage: StageData, ticks: number[]) =>
            Promise.resolve({ ok: true, states: ticks.map(() => [state()]) }),
          ),
        });
        expect(lastPlan(drawComposition)[0]).toMatchObject({ x: 10, y: 20 });

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100);
        await fireFrame(raf, drawComposition, 200);

        // The camera has panned too, which moves x: only y shows the controller's -3.
        expect(lastPlan(drawComposition)[0]).toMatchObject({ y: 17 });
      });

      // Frames of 99 ms are 5.94 ticks each, so frame k is at tick
      // floor(5.94 k): 0, 5, 11, 17, 23, 29, 35, 41, ...
      const FRAME_MS = 99;

      function requestsOf(resolveAnimationFrames: ReturnType<typeof vi.fn>) {
        return resolveAnimationFrames.mock.calls.map(
          (call) =>
            (call[0] as { animation: BGAnimation; elapsedTicks: number }[])[0],
        );
      }

      const echoRequestedSprite = (requests: { animation: BGAnimation }[]) =>
        Promise.resolve({
          ok: true,
          sprites: requests.map((r) => r.animation.frames[0]?.sprite),
        });

      const twoSpriteSheet: SpriteSheetResult = {
        ok: true,
        spriteGroups: [
          {
            index: 0,
            sprites: [
              {
                group: 0,
                image: 0,
                width: 40,
                height: 20,
                axisX: 0,
                axisY: 0,
                palette: 0,
              },
              {
                group: 0,
                image: 1,
                width: 20,
                height: 10,
                axisX: 0,
                axisY: 0,
                palette: 0,
              },
            ],
          },
        ],
      };
      const twoSpritePixels: SpritePixelResult[] = [
        {
          ok: true,
          pixels: new Uint8Array(40 * 20 * 4),
          width: 40,
          height: 20,
        },
        {
          ok: true,
          pixels: new Uint8Array(20 * 10 * 4),
          width: 20,
          height: 10,
        },
      ];
      const torch = () =>
        element({ type: "anim", actionNumber: 200, name: "torch" });
      const switchAt10 = (_stage: StageData, ticks: number[]) =>
        Promise.resolve({
          ok: true,
          states: ticks.map((tick) => [
            state({
              animAction: tick >= 10 ? 300 : -1,
              animElapsed: tick >= 10 ? tick - 10 : tick,
            }),
          ]),
        });

      it("plays the overriding action with its animation time restarted at the tick the action changed", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200, "300": action300 },
          resolveBGCtrlState: vi.fn(switchAt10),
          resolveAnimationFrames,
        });

        playButton(root).click();
        for (let k = 0; k < 4; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }

        // Frames at ticks 0, 5 (own action), 11, 17; the switch fires at tick 10.
        const requests = requestsOf(resolveAnimationFrames).slice(1); // skip the initial render
        expect(requests.map((r) => r?.animation)).toEqual([
          action200,
          action200,
          action300,
          action300,
        ]);
        expect(requests.map((r) => r?.elapsedTicks)).toEqual([0, 5, 1, 7]);
      });

      it("draws the other action's frame once a controller switches the animation", async () => {
        const { root, raf, drawComposition, resolveSpritePixels } =
          await renderControlled({
            elements: [torch()],
            animations: { "200": action200, "300": action300 },
            resolveBGCtrlState: vi.fn(switchAt10),
            resolveAnimationFrames: vi.fn(echoRequestedSprite),
            sheet: twoSpriteSheet,
            pixels: twoSpritePixels,
          });
        // Both actions' sprites are decoded: the switch needs action 300's pixels.
        expect(resolveSpritePixels.mock.calls[0]?.[1]).toEqual([
          [0, 0],
          [0, 1],
        ]);
        expect(lastPlan(drawComposition)[0]?.width).toBeCloseTo(40);

        playButton(root).click();
        for (let k = 0; k < 3; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }

        // Tick 11: action 300's sprite, 20 px wide instead of 40.
        expect(lastPlan(drawComposition)[0]?.width).toBeCloseTo(20);
      });

      it("decodes only each element's own action sprites for a stage without controllers", async () => {
        const { resolveSpritePixels } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200, "300": action300 },
          withControllers: false,
          resolveBGCtrlState: vi.fn(),
          sheet: twoSpriteSheet,
          pixels: twoSpritePixels,
        });

        expect(resolveSpritePixels.mock.calls[0]?.[1]).toEqual([[0, 0]]);
      });

      it("freezes a controller-disabled anim element's animation and resumes it from the frozen value", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200 },
          resolveBGCtrlState: vi.fn((_stage: StageData, ticks: number[]) =>
            Promise.resolve({
              ok: true,
              states: ticks.map((tick) => [
                state({
                  enabled: !(tick >= 10 && tick < 20),
                  animElapsed: tick < 10 ? tick : tick < 20 ? 9 : tick - 10,
                }),
              ]),
            }),
          ),
          resolveAnimationFrames,
        });

        playButton(root).click();
        for (let k = 0; k < 7; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }

        // Frames at ticks 0, 5, 11, 17, 23, 29, 35; the module counts nothing
        // for the disabled ticks 10..19: 9, 9, then 13, 19, 25.
        const elapsed = requestsOf(resolveAnimationFrames)
          .slice(1)
          .map((r) => r?.elapsedTicks);
        expect(elapsed).toEqual([0, 5, 9, 9, 13, 19, 25]);
      });

      it("restarts an animation at the tick a controller switched it, even when that tick was skipped between two frames", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200, "300": action300 },
          resolveBGCtrlState: vi.fn((_stage: StageData, ticks: number[]) =>
            Promise.resolve({
              ok: true,
              states: ticks.map((tick) => [
                state({
                  animAction: tick >= 8 ? 300 : -1,
                  animElapsed: tick >= 8 ? tick - 8 : tick,
                }),
              ]),
            }),
          ),
          resolveAnimationFrames,
        });

        playButton(root).click();
        for (let k = 0; k < 3; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }

        // Frames at ticks 0, 5, 11: the switch at tick 8 was never drawn.
        const requests = requestsOf(resolveAnimationFrames).slice(1);
        expect(requests.map((r) => r?.animation)).toEqual([
          action200,
          action200,
          action300,
        ]);
        expect(requests.map((r) => r?.elapsedTicks)).toEqual([0, 5, 3]);
      });

      it("freezes the animation for a tick the controller disabled it on, even when that tick was skipped between two frames", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200 },
          resolveBGCtrlState: vi.fn((_stage: StageData, ticks: number[]) =>
            Promise.resolve({
              ok: true,
              states: ticks.map((tick) => [
                state({
                  enabled: tick !== 8,
                  animElapsed: tick < 8 ? tick : tick - 1,
                }),
              ]),
            }),
          ),
          resolveAnimationFrames,
        });

        playButton(root).click();
        for (let k = 0; k < 3; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }

        // Frames at ticks 0, 5, 11; only tick 8 is disabled: 11 - 1 frozen tick.
        const elapsed = requestsOf(resolveAnimationFrames)
          .slice(1)
          .map((r) => r?.elapsedTicks);
        expect(elapsed).toEqual([0, 5, 10]);
      });

      it("keeps a controller-selected animation running across a tick whose resolution failed", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const resolveBGCtrlState = vi
          .fn(switchAt10)
          .mockImplementationOnce(switchAt10) // initial render: ticks 0..59
          .mockImplementationOnce(() => Promise.reject(new Error("wasm gone")));
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200, "300": action300 },
          resolveBGCtrlState,
          resolveAnimationFrames,
        });

        playButton(root).click();
        // Ticks 0, 5, 11 (switch fired at tick 10, base 10), ..., 59 (frame 10), 65 (frame 11,
        // outside the window: the call fails), 71 (frame 12: succeeds).
        for (let k = 0; k < 13; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }

        const requests = requestsOf(resolveAnimationFrames).slice(1);
        // Failed tick 65: drawn with the element's own action.
        expect(requests[11]?.animation).toEqual(action200);
        // Tick 71: still action 300, counted from the switch at tick 10.
        expect(requests[12]?.animation).toEqual(action300);
        expect(requests[12]?.elapsedTicks).toBe(61);
      });

      it("never calls resolveBGCtrlState for a stage without any BGCtrlDef, and draws as before", async () => {
        const resolveBGCtrlState = vi.fn();
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky" })],
          withControllers: false,
          resolveBGCtrlState,
        });

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0);
        await fireFrame(raf, drawComposition, 100);

        expect(resolveBGCtrlState).not.toHaveBeenCalled();
        expect(lastPlan(drawComposition)).toHaveLength(1);
      });

      it("keeps playing and draws the element when a tick's controller resolution fails", async () => {
        const resolveBGCtrlState = vi
          .fn()
          .mockResolvedValueOnce({
            ok: true,
            states: [[state({ visible: false })]],
          })
          .mockRejectedValueOnce(new Error("wasm gone"))
          .mockResolvedValueOnce({ ok: false, error: "bad request" });
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky" })],
          resolveBGCtrlState,
        });
        expect(lastPlan(drawComposition)).toHaveLength(1);

        playButton(root).click();
        await fireFrame(raf, drawComposition, 0); // tick 0, served from the window
        expect(lastPlan(drawComposition)).toHaveLength(1);
        await fireFrame(raf, drawComposition, 100); // tick 6: call rejects
        expect(lastPlan(drawComposition)).toHaveLength(1);
        expect(raf.isQueued()).toBe(true);

        await fireFrame(raf, drawComposition, 200); // tick 12: typed error
        expect(lastPlan(drawComposition)).toHaveLength(1);
        expect(raf.isQueued()).toBe(true);
      });

      it.each([
        ["an empty tick list", { ok: true, states: [] }],
        ["an empty state array", { ok: true, states: [[]] }],
        [
          "a state array longer than the element list",
          { ok: true, states: [[state({ visible: false }), state()]] },
        ],
      ])(
        "draws as without controllers when the module answers %s",
        async (_name, answer) => {
          const { drawComposition } = await renderControlled({
            elements: [element({ name: "sky" })],
            resolveBGCtrlState: vi.fn().mockResolvedValue(answer),
          });

          expect(lastPlan(drawComposition)).toHaveLength(1);
        },
      );

      it("returns to tick 0 on Reset while playing, camera and controller state included", async () => {
        placeBGElements.mockImplementation(moduleHidingBetween10And20);
        const resolveBGCtrlState = vi.fn(hideBetween10And20);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky", startX: 10, deltaX: 1 })],
          resolveBGCtrlState,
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

        expect((resolveBGCtrlState.mock.calls.at(-1)?.[1] as number[])[0]).toBe(
          0,
        );
        expect(lastPlan(drawComposition)[0]?.x).toBe(initialX);
        expect(playButton(root).textContent).toBe("Pause"); // still playing

        await fireFrame(raf, drawComposition, 300);
        // The next frame measures its delta from the reset: still tick 0, so
        // the camera has not moved either.
        expect(lastPlan(drawComposition)[0]?.x).toBe(initialX);
      });

      it("restarts a switched anim element on its own action at elapsed 0 after Reset while playing", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200, "300": action300 },
          resolveBGCtrlState: vi.fn(switchAt10),
          resolveAnimationFrames,
        });
        playButton(root).click();
        for (let k = 0; k < 4; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }
        expect(requestsOf(resolveAnimationFrames).at(-1)?.animation).toEqual(
          action300,
        );

        const before = resolveAnimationFrames.mock.calls.length;
        buttonByText(root, "Reset").click();
        await vi.waitFor(() => {
          expect(resolveAnimationFrames.mock.calls.length).toBeGreaterThan(
            before,
          );
        });
        expect(requestsOf(resolveAnimationFrames).at(-1)).toEqual({
          animation: action200,
          elapsedTicks: 0,
        });

        await fireFrame(raf, drawComposition, 5000);
        expect(requestsOf(resolveAnimationFrames).at(-1)).toEqual({
          animation: action200,
          elapsedTicks: 0,
        });
      });

      it("restarts a frozen anim element at elapsed 0 after Reset while paused", async () => {
        const resolveAnimationFrames = vi.fn(echoRequestedSprite);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [torch()],
          animations: { "200": action200 },
          resolveBGCtrlState: vi.fn((_stage: StageData, ticks: number[]) =>
            Promise.resolve({
              ok: true,
              states: ticks.map((tick) => [
                state({ enabled: tick < 10, animElapsed: Math.min(tick, 9) }),
              ]),
            }),
          ),
          resolveAnimationFrames,
        });
        playButton(root).click();
        for (let k = 0; k < 4; k++) {
          await fireFrame(raf, drawComposition, k * FRAME_MS);
        }
        playButton(root).click(); // pause, frame at tick 17: ticks 10..17 frozen
        expect(requestsOf(resolveAnimationFrames).at(-1)?.elapsedTicks).toBe(9);

        const before = resolveAnimationFrames.mock.calls.length;
        buttonByText(root, "Reset").click();
        await vi.waitFor(() => {
          expect(resolveAnimationFrames.mock.calls.length).toBeGreaterThan(
            before,
          );
        });

        expect(requestsOf(resolveAnimationFrames).at(-1)).toEqual({
          animation: action200,
          elapsedTicks: 0,
        });
      });

      it("returns to tick 0 on Reset while paused, redrawing immediately", async () => {
        placeBGElements.mockImplementation(moduleHidingBetween10And20);
        const resolveBGCtrlState = vi.fn(hideBetween10And20);
        const { root, raf, drawComposition } = await renderControlled({
          elements: [element({ name: "sky" })],
          resolveBGCtrlState,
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
        expect(playButton(root).textContent).toBe("Play");
        expect(raf.isQueued()).toBe(false);
      });
    });
  });

  it("sizes the canvas to the stage's own local coordinate space", async () => {
    const root = document.createElement("div");
    const stage = stageWith([element()]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels([
        onePixelResult[0],
        onePixelResult[0],
      ] as SpritePixelResult[]),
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
    expect(rows[1]?.getAttribute("aria-current")).toBe("true");
    expect(rows[0]?.hasAttribute("aria-current")).toBe(false);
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
        loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
        resolveSpritePixels: stubResolveSpritePixels([
          onePixelResult[0],
        ] as SpritePixelResult[]),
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels([
        onePixelResult[0],
      ] as SpritePixelResult[]),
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

  it("still mounts the 3D renderer (which shows its own failure banner) and the mode badge when asset resolution failed", async () => {
    const root = document.createElement("div");
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(
      root,
      stageWith([element({ name: "sky" })]),
      new Uint8Array(),
      {
        loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
        resolveSpritePixels: stubResolveSpritePixels([
          onePixelResult[0],
        ] as SpritePixelResult[]),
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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

    await renderAndWait(stage);

    const call = placeBGElements.mock.calls.at(-1);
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
    placeBGElements.mockResolvedValue({
      ok: true,
      placements: [fakePlacement({ x: 55, y: 66, bottomX: 55 })],
    });

    await renderAndWait(stageWithBounds([element()]), { drawComposition });

    const plan = drawComposition.mock.calls.at(-1)?.[1] as {
      x: number;
      y: number;
    }[];
    expect(plan[0]).toMatchObject({ x: 55, y: 66 });
  });

  it("sizes the canvas to the game view times as many canvas pixels per view pixel as the stage's localcoord asks: 1280x720 art is 4 times 320x240", async () => {
    const stage = stageWithBounds([element()]);
    stage.bgDef.localCoordWidth = 1280;
    stage.bgDef.localCoordHeight = 720;
    const drawComposition = vi.fn();
    placeBGElements.mockResolvedValue({
      ok: true,
      placements: [fakePlacement({ x: 10, bottomX: 10 })],
    });

    const root = await renderAndWait(stage, { drawComposition });

    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(1280);
    expect(canvas?.height).toBe(960);
    // The module answers in view pixels: the plan is 4 times as large.
    const plan = drawComposition.mock.calls.at(-1)?.[1] as { x: number }[];
    expect(plan[0]?.x).toBe(40);
  });

  it("keeps the last placements when the module cannot answer, and draws nothing before it ever has", async () => {
    const drawComposition = vi.fn();
    placeBGElements.mockRejectedValue(new Error("wasm gone"));

    await renderAndWait(stageWithBounds([element()]), { drawComposition });

    expect(drawComposition.mock.calls.at(-1)?.[1]).toEqual([]);
  });

  it("ignores an answer with a different number of placements than elements", async () => {
    const drawComposition = vi.fn();
    placeBGElements.mockResolvedValue({ ok: true, placements: [] });

    await renderAndWait(stageWithBounds([element()]), { drawComposition });

    expect(drawComposition.mock.calls.at(-1)?.[1]).toEqual([]);
  });

  it("keeps a 3D model-based stage at the fixed local coordinate window, and gives the module that window as its view", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 5000, startY: 5000 })]);
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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
    expect(placeBGElements.mock.calls.at(-1)?.[3]).toEqual({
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
        loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
        resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
        drawComposition,
        ...extra,
      });
      return drawComposition;
    }

    it("opens the stage once and places its layers by handle, however many ticks are played", async () => {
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
      // Placed on the handle the module gave, at the successive ticks.
      expect(
        placeBGElements.mock.calls.every((call) => call[0] === stage),
      ).toBe(true);
      expect(placeBGElements.mock.calls.map((call) => call[1])).toEqual([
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
      placeBGElementsOf.mockClear();

      reset.click();
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(placeBGElementsOf).not.toHaveBeenCalled();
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
      expect(placeBGElements).not.toHaveBeenCalled();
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
        expect(placeBGElements.mock.calls.at(-1)?.[1]).toBe(6);
      });

      const reset = Array.from(root.querySelectorAll("wuik-button")).find(
        (el) => el.textContent === "Reset",
      ) as HTMLElement;
      reset.click();

      await vi.waitFor(() => {
        expect(placeBGElements.mock.calls.at(-1)?.[1]).toBe(0);
      });
      expect(openStage).toHaveBeenCalledTimes(1);
    });

    it("asks the module for the controllers' state only when a controller switches an animation or enables an element", async () => {
      const root = document.createElement("div");
      const resolveBGCtrlState = vi.fn();
      const stage = {
        ...stageWith([element({ type: "anim", actionNumber: 200 })], {
          "200": {
            frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
            loopStart: 0,
          },
        }),
        bgCtrlDefs: [
          {
            name: "g",
            ctrlIds: null,
            loopTime: 0,
            controllers: [
              { type: "visible", ctrlIds: null, time: 0 },
              { type: "posadd", ctrlIds: null, time: 0 },
            ],
          },
        ],
      };
      const resolveAnimationFrames = vi.fn().mockResolvedValue({
        ok: true,
        sprites: [{ group: 0, image: 0 }],
      });
      const drawComposition = render(root, stage, {
        resolveBGCtrlState:
          resolveBGCtrlState as BackgroundPreviewOptions["resolveBGCtrlState"],
        resolveAnimationFrames:
          resolveAnimationFrames as BackgroundPreviewOptions["resolveAnimationFrames"],
      });
      await vi.waitFor(() => {
        expect(drawComposition).toHaveBeenCalled();
      });

      expect(resolveBGCtrlState).not.toHaveBeenCalled();
      expect(resolveAnimationFrames.mock.calls[0]?.[0]).toEqual([
        {
          animation: stage.animations?.["200"],
          elapsedTicks: 0,
        },
      ]);
    });
  });

  it("re-fits the viewport once on load, but not again on a playback tick whose visible extent is unchanged", async () => {
    const root = document.createElement("div");
    // The canvas is the game view, whatever the camera does: its size is
    // stable tick to tick.
    const stage = stageWithBounds([element({ startX: 1000 })]);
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
      drawComposition,
      requestAnimationFrame,
      cancelAnimationFrame,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    const viewport = root.querySelector("wuik-viewport") as HTMLElement & {
      resetToFit?: () => void;
    };
    const resetToFit = vi.fn();
    viewport.resetToFit = resetToFit;

    findPlayButton(root).click();
    drawComposition.mockClear();
    fire(0); // establishes lastFrameTimestamp; its own delta is 0 (no cameraX movement yet)
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalledTimes(1);
    });
    drawComposition.mockClear();
    fire(80); // a real elapsed delta now — cameraX advances, but this element ignores it
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalledTimes(1);
    });

    expect(resetToFit).not.toHaveBeenCalled();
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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
    const group = root.querySelector("wuik-radio-group");
    if (!group) throw new Error("view mode radio group not found");
    return group as HTMLElement;
  }

  function changeViewMode(group: HTMLElement, value: string): void {
    group.setAttribute("value", value);
    group.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value }, bubbles: true }),
    );
  }

  it("shows the overview/game-window toggle, defaulting to overview, for a 2D stage", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 1000, startY: 1000 })]);

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLCanvasElement>("canvas")?.hidden).toBe(
        false,
      );
    });

    const group = findViewModeGroup(root);
    expect(group.getAttribute("value")).toBe("overview");
    const options = Array.from(
      root.querySelectorAll("wuik-radio-option"),
    ) as HTMLElement[];
    expect(options.map((o) => o.getAttribute("value"))).toEqual([
      "overview",
      "game-window",
    ]);
  });

  it("does not render the toggle for a 3D (hasModelLayer) stage, always using the fixed window", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 5000, startY: 5000 })]);
    const renderModelPreview = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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

    expect(root.querySelector("wuik-radio-group")).toBeNull();
    const canvas = root.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas?.width).toBe(320);
    expect(canvas?.height).toBe(240);
  });

  it("switching to game-window mode asks the module again, for the game's starting camera, and redraws", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element()], {
      cameraBounds: { left: -100, right: 300, high: -60, low: 20 },
    });
    stage.bgDef.startZoom = 0.8;
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    // Overview: halfway through the camera bounds.
    expect(placeBGElements.mock.calls.at(-1)?.[2]).toMatchObject({ x: 100 });

    const group = findViewModeGroup(root);
    drawComposition.mockClear();
    changeViewMode(group, "game-window");

    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    expect(placeBGElements.mock.calls.at(-1)?.[2]).toEqual({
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    const group = findViewModeGroup(root);
    changeViewMode(group, "game-window");
    await vi.waitFor(() => {
      expect(placeBGElements.mock.calls.at(-1)?.[2]).toMatchObject({ x: 0 });
    });

    changeViewMode(group, "overview");
    await vi.waitFor(() => {
      expect(placeBGElements.mock.calls.at(-1)?.[2]).toMatchObject({ x: 100 });
    });
  });

  it("re-dispatching the same already-active mode is a no-op (no extra redraw)", async () => {
    const root = document.createElement("div");
    const stage = stageWithBounds([element({ startX: 1000, startY: 1000 })]);
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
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
    const resolveAnimationFrames = vi
      .fn()
      .mockResolvedValue({ ok: true, sprites: [{ group: 0, image: 0 }] });

    renderBackgroundPreview(root, stage, new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
      resolveAnimationFrames,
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
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels(onePixelResult),
    });
    await vi.waitFor(() => {
      expect(root.querySelector("wuik-radio-group")).not.toBeNull();
    });

    const options = Array.from(
      root.querySelectorAll("wuik-radio-option"),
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

describe("renderBackgroundPreview — blended layers (backlog item 022)", () => {
  const grade = element({
    name: "grade",
    layerNo: 1,
    trans: "addalpha",
    alpha: [156, 256],
  });
  const flare = element({
    name: "flare",
    type: "anim",
    actionNumber: 5,
    layerNo: 1,
  });
  const steady = element({
    name: "steady",
    type: "anim",
    actionNumber: 6,
    layerNo: 1,
  });
  const animations: Record<string, BGAnimation> = {
    "5": {
      frames: [
        { sprite: { group: 0, image: 0 }, time: 10, blend: "" },
        { sprite: { group: 0, image: 0 }, time: 10, blend: "AS128D64" },
      ],
      loopStart: 0,
    },
    "6": {
      frames: [{ sprite: { group: 0, image: 0 }, time: 10, blend: "" }],
      loopStart: 0,
    },
  };
  const add = { mode: "add", src: 128, dst: 64, masked: true } as const;
  const addAlpha = { mode: "add", src: 156, dst: 255, masked: true } as const;
  const opaque = { mode: "none", src: 255, dst: 0, masked: false } as const;

  function findPlayButton(root: HTMLElement): HTMLElement {
    const button = Array.from(root.querySelectorAll("wuik-button")).find(
      (el) => el.textContent === "Play" || el.textContent === "Pause",
    );
    if (!button) throw new Error("play/pause button not found");
    return button as HTMLElement;
  }

  function stubBlends() {
    return vi.fn(async (requests: readonly BGBlendRequest[]) => ({
      ok: true as const,
      blends: requests.map((r) => {
        if (r.element.name === "grade") return addAlpha;
        if (r.element.name === "flare" && r.elapsedTicks >= 10) return add;
        return opaque;
      }),
    }));
  }

  function lastPlan(drawComposition: ReturnType<typeof vi.fn>) {
    const calls = drawComposition.mock.calls;
    return calls[calls.length - 1]?.[1] as DrawCommand[];
  }

  it("draws each layer with the blend the module gives for it", async () => {
    const root = document.createElement("div");
    const drawComposition = vi.fn();
    const resolveBGBlends = stubBlends();

    renderBackgroundPreview(
      root,
      stageWith([element({ name: "sky" }), grade], animations),
      new Uint8Array(),
      {
        loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
        resolveSpritePixels: stubResolveSpritePixels([
          onePixelResult[0],
        ] as SpritePixelResult[]),
        resolveAnimationFrames: vi.fn(),
        resolveBGBlends,
        drawComposition,
      },
    );
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    const blends = lastPlan(drawComposition).map((c) =>
      c.kind === "sprite" ? c.blend : null,
    );
    expect(blends).toEqual([opaque, addAlpha]);
    const requests = resolveBGBlends.mock.calls[0]?.[0] ?? [];
    expect(requests.map((r) => r.element.name)).toEqual(["sky", "grade"]);
    expect(requests.map((r) => r.animation)).toEqual([null, null]);
  });

  it("follows the frames of an animated layer tick by tick, and asks once for one whose frames have no blend", async () => {
    const root = document.createElement("div");
    const drawComposition = vi.fn();
    const resolveBGBlends = stubBlends();
    const resolveAnimationFrames = vi.fn(
      async (requests: readonly unknown[]) => ({
        ok: true as const,
        sprites: requests.map(() => ({ group: 0, image: 0 })),
      }),
    );
    let queued: FrameRequestCallback | null = null;
    const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      queued = cb;
      return 1;
    });
    const fire = (timestamp: number) => {
      const cb = queued;
      queued = null;
      cb?.(timestamp);
    };

    renderBackgroundPreview(
      root,
      stageWith([flare, steady], animations),
      new Uint8Array(),
      {
        loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
        resolveSpritePixels: stubResolveSpritePixels([
          onePixelResult[0],
        ] as SpritePixelResult[]),
        resolveAnimationFrames,
        resolveBGBlends,
        drawComposition,
        requestAnimationFrame,
        cancelAnimationFrame: vi.fn(),
      },
    );
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    // Tick 0: flare is on its blend-less first frame.
    expect(
      lastPlan(drawComposition).map((c) =>
        c.kind === "sprite" ? c.blend : null,
      ),
    ).toEqual([opaque, opaque]);

    findPlayButton(root).click();
    fire(0);
    await vi.waitFor(() => {
      expect(drawComposition.mock.calls.length).toBeGreaterThan(1);
    });
    drawComposition.mockClear();
    fire(100);
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });
    fire(200);
    await vi.waitFor(() => {
      expect(drawComposition.mock.calls.length).toBeGreaterThan(1);
    });

    // By 200 ms (12 ticks, flare's second frame) the blended frame is drawn.
    expect(
      lastPlan(drawComposition).map((c) =>
        c.kind === "sprite" ? c.blend : null,
      ),
    ).toEqual([add, opaque]);
    // "steady" has no blend in any frame: only its first request is ever made.
    const steadyRequests = resolveBGBlends.mock.calls
      .flatMap((call) => call[0])
      .filter((r) => r.element.name === "steady");
    expect(steadyRequests).toHaveLength(1);
    const flareTicks = resolveBGBlends.mock.calls
      .flatMap((call) => call[0])
      .filter((r) => r.element.name === "flare")
      .map((r) => r.elapsedTicks);
    expect(flareTicks.length).toBeGreaterThan(2);
  });

  it("keeps drawing, as before blends existed, when the module cannot answer", async () => {
    const root = document.createElement("div");
    const drawComposition = vi.fn();

    renderBackgroundPreview(root, stageWith([grade]), new Uint8Array(), {
      loadSpriteSheet: stubLoadSpriteSheet(oneValidSprite),
      resolveSpritePixels: stubResolveSpritePixels([
        onePixelResult[0],
      ] as SpritePixelResult[]),
      resolveBGBlends: vi.fn().mockRejectedValue(new Error("no module")),
      drawComposition,
    });
    await vi.waitFor(() => {
      expect(drawComposition).toHaveBeenCalled();
    });

    expect(
      lastPlan(drawComposition).map((c) =>
        c.kind === "sprite" ? c.blend : null,
      ),
    ).toEqual([{ mode: "none", src: 255, dst: 0, masked: true }]);
  });
});
