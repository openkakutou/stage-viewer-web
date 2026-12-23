import { Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";
import type { BGdef, Model, StageData } from "../wasm/types.ts";
import { renderModelPreview } from "./model-preview.ts";

function bgDef(overrides: Partial<BGdef> = {}): BGdef {
  return {
    spriteFile: "stage0.sff",
    localCoordWidth: 320,
    localCoordHeight: 240,
    zOffset: 0,
    zoomOut: 1,
    zoomIn: 1,
    modelFile: "",
    near: 1,
    far: 1000,
    fov: 45,
    yShift: 0,
    xScale: 1,
    yScale: 1,
    ...overrides,
  };
}

function model(overrides: Partial<Model> = {}): Model {
  return {
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    environment: "",
    environmentIntensity: 1,
    ...overrides,
  };
}

function stage(overrides: Partial<StageData> = {}): StageData {
  return {
    name: "",
    author: "",
    bgDef: bgDef(),
    elements: null,
    animations: null,
    bgCtrlDefs: null,
    cameraBounds: { left: 0, right: 0, high: 0, low: 0 },
    stageBoundaries: { left: 0, right: 0, topBound: 0, bottomBound: 0 },
    model: model(),
    scaling: {
      depthToScreen: 1,
      topZ: 0,
      bottomZ: 0,
      topScale: 1,
      bottomScale: 1,
    },
    playerStartZ: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0, p7: 0, p8: 0 },
    ...overrides,
  };
}

const modelBytes = new Uint8Array([1, 2, 3]);

/** A minimal fake WebGLRenderer exposing only the methods this module calls. */
function fakeRenderer() {
  return {
    setSize: vi.fn(),
    setPixelRatio: vi.fn(),
    setClearColor: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    domElement: document.createElement("canvas"),
    // biome-ignore lint/suspicious/noExplicitAny: minimal test double, not the real class
  } as any;
}

/** Captures the callback passed to `new ResizeObserver(cb)` for manual firing. */
function fakeResizeObserverCtor() {
  let capturedCallback: ResizeObserverCallback | null = null;
  const observe = vi.fn();
  const disconnect = vi.fn();
  class FakeResizeObserver {
    constructor(cb: ResizeObserverCallback) {
      capturedCallback = cb;
    }
    observe = observe;
    disconnect = disconnect;
  }
  return {
    ctor: FakeResizeObserver as unknown as typeof ResizeObserver,
    observe,
    disconnect,
    fire: (entries: ResizeObserverEntry[]) =>
      capturedCallback?.(entries, {} as ResizeObserver),
  };
}

function successAssets(
  overrides: Partial<
    Extract<ModelAssetsResolution, { status: "success" }>
  > = {},
): ModelAssetsResolution {
  return {
    status: "success",
    modelBytes,
    modelFileName: "mystage.glb",
    environmentBytes: null,
    environmentFileName: null,
    ...overrides,
  };
}

/** Where the model point (x, 0, 0) lands in the 320x240 view, through the camera of the last render. */
function originPixel(
  renderer: { render: { mock: { calls: unknown[][] } } },
  x: number,
): number {
  const camera = renderer.render.mock.calls.at(-1)?.[1] as {
    projectionMatrix: { elements: number[] };
  };
  const m = camera.projectionMatrix.elements;
  return 160 + (160 * (m[0] * x + m[12])) / (m[3] * x + m[15]);
}

/** Where the model point (0, 0, 0) lands vertically in the 320x240 view, through the camera of the last render. */
function originPixelY(renderer: {
  render: { mock: { calls: unknown[][] } };
}): number {
  const camera = renderer.render.mock.calls.at(-1)?.[1] as {
    projectionMatrix: { elements: number[] };
  };
  const m = camera.projectionMatrix.elements;
  return 120 - (120 * m[13]) / m[15];
}

/** A mounted preview with a real animated node (it moves 6 units in one second, so 0.1 a tick), a manual frame clock and the camera bounds given. */
async function mountMovable(
  cameraBounds: StageData["cameraBounds"],
  options: { bgDef?: Partial<BGdef> } = {},
) {
  const root = document.createElement("div");
  const renderer = fakeRenderer();
  const node = new Object3D();
  const scene = new Object3D();
  scene.add(node);
  const loadGLTF = vi.fn().mockResolvedValue({
    scene,
    source: {
      parser: { json: {}, associations: new Map(), getDependency: vi.fn() },
      scenes: [scene],
      animations: [
        {
          enabled: true,
          loopCount: -1,
          channels: [
            {
              node: 0,
              path: "translation",
              interpolation: "LINEAR",
              times: [0, 1],
              size: 3,
              values: [0, 0, 0, 6, 0, 0],
            },
          ],
        },
      ],
      nodes: new Map([[0, node]]),
    },
  });
  const rafState: { callback: FrameRequestCallback | null } = {
    callback: null,
  };
  const control = renderModelPreview(
    root,
    stage({
      bgDef: bgDef({
        fov: 90,
        near: 1,
        far: 100,
        resolvedZOffset: 120,
        ...options.bgDef,
      }),
      model: model({ offsetZ: -1 }),
      cameraBounds,
    }),
    successAssets(),
    {
      createRenderer: vi.fn().mockReturnValue(renderer),
      loadGLTF,
      requestAnimationFrame: (cb) => {
        rafState.callback = cb;
        return 1;
      },
      cancelAnimationFrame: vi.fn(),
    },
  );
  await vi.waitFor(() => {
    expect(renderer.render).toHaveBeenCalled();
  });
  const viewport = root.querySelector(
    ".model-preview__viewport",
  ) as HTMLElement;
  const canvas = viewport.querySelector("canvas") as HTMLCanvasElement;
  Object.defineProperty(canvas, "clientWidth", { value: 320 });
  /** Runs the frame that was asked for, if one was. */
  const frame = (timestamp = 0): void => {
    const callback = rafState.callback;
    rafState.callback = null;
    callback?.(timestamp);
  };
  const press = (key: string): void => {
    viewport.dispatchEvent(
      new KeyboardEvent("keydown", { key, cancelable: true }),
    );
    frame();
  };
  return { control, renderer, node, viewport, frame, press };
}

describe("renderModelPreview — no 3D content", () => {
  it("renders nothing for a null stage", () => {
    const root = document.createElement("div");
    root.appendChild(document.createElement("span"));
    renderModelPreview(root, null, { status: "none" });
    expect(root.children.length).toBe(0);
  });

  it("renders nothing when modelAssets is 'none' (no [Model] data)", () => {
    const root = document.createElement("div");
    renderModelPreview(root, stage(), { status: "none" });
    expect(root.children.length).toBe(0);
    expect(root.querySelector("wuik-viewport-3d")).toBeNull();
  });
});

describe("renderModelPreview — asset resolution failures", () => {
  const failureCases: ModelAssetsResolution[] = [
    { status: "model-not-found", referencedName: "mystage.glb" },
    {
      status: "model-ambiguous",
      referencedName: "mystage.glb",
      candidates: [],
    },
    {
      status: "model-read-error",
      fileName: "mystage.glb",
      message: "disk error",
    },
    { status: "environment-not-found", referencedName: "env.hdr" },
    {
      status: "environment-ambiguous",
      referencedName: "env.hdr",
      candidates: [],
    },
    {
      status: "environment-read-error",
      fileName: "env.hdr",
      message: "disk error",
    },
  ];

  for (const failure of failureCases) {
    it(`shows a failure banner, not a 3D viewport, for ${failure.status}`, () => {
      const root = document.createElement("div");
      renderModelPreview(
        root,
        stage({ bgDef: bgDef({ modelFile: "mystage.glb" }) }),
        failure,
      );
      expect(root.querySelector("wuik-viewport-3d")).toBeNull();
      const banner = root.querySelector(".model-preview__error");
      expect(banner).not.toBeNull();
      expect(banner?.textContent?.length ?? 0).toBeGreaterThan(0);
    });
  }

  it("re-translates an already-shown failure banner in place on a live locale change", async () => {
    const root = document.createElement("div");
    renderModelPreview(
      root,
      stage({ bgDef: bgDef({ modelFile: "mystage.glb" }) }),
      { status: "model-not-found", referencedName: "mystage.glb" },
    );
    expect(
      root.querySelector(".model-preview__error-heading")?.textContent,
    ).toBe("3D preview unavailable");

    const instance = await initAppI18n();
    await instance.changeLanguage("fr");

    expect(
      root.querySelector(".model-preview__error-heading")?.textContent,
    ).toBe("Aperçu 3D indisponible");
    expect(
      root.querySelector(".model-preview__error-body")?.textContent,
    ).toContain("introuvable");

    await instance.changeLanguage("en");
  });
});

describe("renderModelPreview — success path", () => {
  it("mounts a viewport with a canvas and constructs a renderer from it", () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const loadGLTF = vi.fn().mockReturnValue(new Promise(() => {})); // never resolves — just checking mount

    renderModelPreview(
      root,
      stage({ bgDef: bgDef({ modelFile: "mystage.glb" }) }),
      successAssets(),
      { createRenderer, loadGLTF },
    );

    const viewport = root.querySelector(".model-preview__viewport");
    expect(viewport).not.toBeNull();
    const canvas = viewport?.querySelector("canvas");
    expect(canvas).not.toBeNull();
    expect(createRenderer).toHaveBeenCalledWith(canvas);
    expect(loadGLTF).toHaveBeenCalledWith(modelBytes);
  });

  it("shows a loading spinner from the moment the viewport mounts, removed once the first frame renders", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    let resolveGLTF: (value: { scene: unknown }) => void = () => {};
    const loadGLTF = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveGLTF = resolve;
      }),
    );

    renderModelPreview(
      root,
      stage({ bgDef: bgDef({ modelFile: "mystage.glb" }) }),
      successAssets(),
      { createRenderer, loadGLTF },
    );

    const loadingStatus = root.querySelector('[role="status"]');
    expect(loadingStatus).not.toBeNull();
    expect(loadingStatus?.querySelector("wuik-spinner")).not.toBeNull();

    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    resolveGLTF({ scene: sceneChild });

    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
    expect(root.querySelector('[role="status"]')).toBeNull();
  });

  it("shows the failure banner when the renderer can't be constructed (no WebGL)", async () => {
    const root = document.createElement("div");
    const createRenderer = vi.fn().mockReturnValue(null);

    renderModelPreview(root, stage(), successAssets(), { createRenderer });
    await vi.waitFor(() => {
      expect(root.querySelector(".model-preview__error")).not.toBeNull();
    });

    expect(root.querySelector("wuik-viewport-3d")).toBeNull();
  });

  it("shows the failure banner when the glTF fails to load, and disposes the renderer", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const loadGLTF = vi.fn().mockRejectedValue(new Error("corrupt glTF"));

    renderModelPreview(root, stage(), successAssets(), {
      createRenderer,
      loadGLTF,
    });
    await vi.waitFor(() => {
      expect(root.querySelector(".model-preview__error")).not.toBeNull();
    });

    expect(root.querySelector("wuik-viewport-3d")).toBeNull();
    expect(renderer.dispose).toHaveBeenCalled();
  });

  it("performs a warm-up render once the glTF has loaded", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: sceneChild, animations: [] } as any);

    renderModelPreview(root, stage(), successAssets(), {
      createRenderer,
      loadGLTF,
    });
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
  });

  it("looks at the model through the game's camera, which holds the [Model] offset and scale", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: new Object3D() } as any);

    renderModelPreview(
      root,
      stage({
        bgDef: bgDef({ fov: 90, near: 1, far: 100, resolvedZOffset: 120 }),
        model: model({
          offsetX: 0.5,
          offsetZ: -1,
          scaleX: 2,
          scaleY: 2,
          scaleZ: 2,
        }),
      }),
      successAssets(),
      { createRenderer, loadGLTF },
    );
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });

    // X = 2 * 0.5 + 0.5 = 1.5 at depth -1: 160 + 160 * (3/4) * 1.5 = 340 pixels.
    expect(originPixel(renderer, 0.5)).toBeCloseTo(340, 3);
  });

  it("loads and applies the environment texture when .hdr bytes were resolved", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: sceneChild, animations: [] } as any);
    const envTexture = {};
    const loadEnvironment = vi.fn().mockReturnValue(envTexture);
    const envBytes = new Uint8Array([9, 9]);

    renderModelPreview(
      root,
      stage(),
      successAssets({
        environmentBytes: envBytes,
        environmentFileName: "env.hdr",
      }),
      { createRenderer, loadGLTF, loadEnvironment },
    );
    await vi.waitFor(() => {
      expect(loadEnvironment).toHaveBeenCalledWith(renderer, envBytes);
    });
  });

  it("pans the camera when the viewport is dragged, coalescing the render through requestAnimationFrame", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: new Object3D() } as any);
    const rafState: { callback: FrameRequestCallback | null } = {
      callback: null,
    };
    const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafState.callback = cb;
      return 1;
    });
    const cancelAnimationFrame = vi.fn();

    renderModelPreview(
      root,
      stage({
        bgDef: bgDef({ fov: 90, near: 1, far: 100, resolvedZOffset: 120 }),
        model: model({ offsetZ: -1 }),
        cameraBounds: { left: -1000, right: 1000, high: 0, low: 0 },
      }),
      successAssets(),
      { createRenderer, loadGLTF, requestAnimationFrame, cancelAnimationFrame },
    );
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
    renderer.render.mockClear();

    const viewport = root.querySelector(
      ".model-preview__viewport",
    ) as HTMLElement;
    const canvas = viewport.querySelector("canvas") as HTMLCanvasElement;
    Object.defineProperty(canvas, "clientWidth", { value: 320 });
    viewport.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100 }));
    viewport.dispatchEvent(new MouseEvent("pointermove", { clientX: 110 }));

    expect(requestAnimationFrame).toHaveBeenCalledTimes(1);
    rafState.callback?.(0);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    // Dragging 10 pixels right moves the camera 10 left, so the origin lands 10 right of the centre.
    expect(originPixel(renderer, 0)).toBeCloseTo(170, 3);
  });

  it("keeps the camera inside the stage's bounds in the game window", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: new Object3D() } as any);
    const rafState: { callback: FrameRequestCallback | null } = {
      callback: null,
    };
    renderModelPreview(
      root,
      stage({
        bgDef: bgDef({ fov: 90, near: 1, far: 100, resolvedZOffset: 120 }),
        model: model({ offsetZ: -1 }),
        cameraBounds: { left: -5, right: 5, high: 0, low: 0 },
      }),
      successAssets(),
      {
        createRenderer: vi.fn().mockReturnValue(renderer),
        loadGLTF,
        requestAnimationFrame: (cb) => {
          rafState.callback = cb;
          return 1;
        },
        cancelAnimationFrame: vi.fn(),
      },
    );
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
    const viewport = root.querySelector(
      ".model-preview__viewport",
    ) as HTMLElement;
    const canvas = viewport.querySelector("canvas") as HTMLCanvasElement;
    Object.defineProperty(canvas, "clientWidth", { value: 320 });
    viewport.dispatchEvent(new MouseEvent("pointerdown", { clientX: 0 }));
    viewport.dispatchEvent(new MouseEvent("pointermove", { clientX: 100 }));
    rafState.callback?.(0);

    // The bounds are -5..5: the camera stops at -5, the origin 5 pixels right.
    expect(originPixel(renderer, 0)).toBeCloseTo(165, 3);
  });

  it("keeps the renderer and camera in sync with the host's resized CSS size", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: sceneChild, animations: [] } as any);
    const ro = fakeResizeObserverCtor();

    renderModelPreview(root, stage(), successAssets(), {
      createRenderer,
      loadGLTF,
      ResizeObserverCtor: ro.ctor,
    });
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
    renderer.setSize.mockClear();

    ro.fire([
      {
        contentBoxSize: [{ inlineSize: 400, blockSize: 300 }],
        // biome-ignore lint/suspicious/noExplicitAny: minimal ResizeObserverEntry double
      } as any,
    ]);

    expect(renderer.setSize).toHaveBeenCalledWith(400, 300, false);
  });

  it("ignores a degenerate 0x0 resize observation instead of sizing the renderer to zero", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: sceneChild, animations: [] } as any);
    const ro = fakeResizeObserverCtor();

    renderModelPreview(root, stage(), successAssets(), {
      createRenderer,
      loadGLTF,
      ResizeObserverCtor: ro.ctor,
    });
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
    renderer.setSize.mockClear();

    ro.fire([
      {
        contentBoxSize: [{ inlineSize: 0, blockSize: 0 }],
        // biome-ignore lint/suspicious/noExplicitAny: minimal ResizeObserverEntry double
      } as any,
    ]);

    expect(renderer.setSize).not.toHaveBeenCalled();
  });

  it("re-renders when the WebGL context is restored after being lost", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: sceneChild, animations: [] } as any);

    renderModelPreview(root, stage(), successAssets(), {
      createRenderer,
      loadGLTF,
    });
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
    renderer.render.mockClear();

    renderer.domElement.dispatchEvent(new Event("webglcontextrestored"));

    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });
  });

  it("disposes the previous renderer and stops listening when called again on the same root", async () => {
    const root = document.createElement("div");
    const renderer = fakeRenderer();
    const createRenderer = vi.fn().mockReturnValue(renderer);
    const sceneChild = { position: { set: vi.fn() }, scale: { set: vi.fn() } };
    const loadGLTF = vi
      .fn()
      // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      .mockResolvedValue({ scene: sceneChild, animations: [] } as any);

    renderModelPreview(root, stage(), successAssets(), {
      createRenderer,
      loadGLTF,
    });
    await vi.waitFor(() => {
      expect(renderer.render).toHaveBeenCalled();
    });

    renderModelPreview(root, null, { status: "none" });

    expect(renderer.dispose).toHaveBeenCalled();
    expect(root.children.length).toBe(0);
  });
});

describe("renderModelPreview — camera keys, vertical drag and Step", () => {
  const bounds = { left: -5, right: 5, high: -3, low: 20 };

  it("moves the camera 8 stage units with an arrow key, and stops at the stage's bounds", async () => {
    const { renderer, press } = await mountMovable({
      left: -20,
      right: 12,
      high: 0,
      low: 0,
    });
    press("ArrowRight");
    // The camera went 8 right: the origin lands 8 pixels left of the centre.
    expect(originPixel(renderer, 0)).toBeCloseTo(152, 3);
    press("ArrowRight");
    // The right bound is 12: the second press stops there.
    expect(originPixel(renderer, 0)).toBeCloseTo(148, 3);
    for (let i = 0; i < 5; i++) press("ArrowLeft");
    // The left bound is -20.
    expect(originPixel(renderer, 0)).toBeCloseTo(180, 3);
  });

  it("moves the camera up and down within boundhigh and boundlow", async () => {
    const { renderer, press } = await mountMovable(bounds);
    const start = originPixelY(renderer);
    press("ArrowDown");
    // The camera went 8 down: the picture goes 8 pixels up.
    expect(originPixelY(renderer)).toBeCloseTo(start - 8, 3);
    press("ArrowUp");
    press("ArrowUp");
    // boundhigh is -3: the camera stops 3 above where it started.
    expect(originPixelY(renderer)).toBeCloseTo(start + 3, 3);
    for (let i = 0; i < 5; i++) press("ArrowDown");
    // boundlow is 20.
    expect(originPixelY(renderer)).toBeCloseTo(start - 20, 3);
  });

  it("moves the camera up and down when the viewport is dragged vertically, inside the bounds", async () => {
    const { renderer, viewport, frame } = await mountMovable(bounds);
    const start = originPixelY(renderer);
    viewport.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 0, clientY: 100 }),
    );
    viewport.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 0, clientY: 90 }),
    );
    frame();
    // Dragging 10 pixels up moves the camera 10 down.
    expect(originPixelY(renderer)).toBeCloseTo(start - 10, 3);
    viewport.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 0, clientY: -500 }),
    );
    frame();
    expect(originPixelY(renderer)).toBeCloseTo(start - 20, 3);
  });

  it("ignores a key that is not an arrow", async () => {
    const { renderer, viewport, press } = await mountMovable(bounds);
    const before = renderer.render.mock.calls.length;
    const event = new KeyboardEvent("keydown", { key: "a", cancelable: true });
    viewport.dispatchEvent(event);
    press("a");
    expect(event.defaultPrevented).toBe(false);
    expect(renderer.render.mock.calls.length).toBe(before);
  });

  it("is a focus stop labelled with how to move the camera", async () => {
    const { viewport } = await mountMovable(bounds);
    expect(viewport.tabIndex).toBe(0);
    expect(viewport.getAttribute("role")).toBe("group");
    expect(viewport.getAttribute("aria-label")).toBe(
      "Stage: drag it or use the arrow keys to move the camera",
    );
  });

  it("goes one tick forward with step, and no more however long it waits", async () => {
    const { control, node, frame, renderer } = await mountMovable(bounds);
    expect(node.position.x).toBe(0);
    renderer.render.mockClear();
    control?.step();
    frame(5000);
    expect(node.position.x).toBeCloseTo(0.1, 4);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    control?.step();
    frame(9000);
    expect(node.position.x).toBeCloseTo(0.2, 4);
  });

  it("puts the animation and the camera back at their start with reset after steps and a key", async () => {
    const { control, node, frame, press, renderer } =
      await mountMovable(bounds);
    const start = originPixelY(renderer);
    control?.step();
    control?.step();
    frame();
    press("ArrowDown");
    control?.reset();
    frame();
    expect(node.position.x).toBe(0);
    expect(originPixelY(renderer)).toBeCloseTo(start, 3);
  });
});
