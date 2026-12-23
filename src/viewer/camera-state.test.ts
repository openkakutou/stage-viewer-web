import { describe, expect, it } from "vitest";
import type { StageData } from "../wasm/types.ts";
import {
  type CameraPosition,
  KEY_STEP,
  arrowKeyStep,
  cameraRange,
  clampCamera,
  dragCamera,
  moduleCamera,
} from "./camera-state.ts";

// Only the fields the camera reads.
function stage(overrides: {
  bounds?: StageData["cameraBounds"];
  bgDef?: Partial<StageData["bgDef"]>;
}): StageData {
  return {
    cameraBounds: overrides.bounds ?? {
      left: -100,
      right: 300,
      high: -60,
      low: 20,
    },
    bgDef: { localCoordWidth: 320, localCoordHeight: 240, ...overrides.bgDef },
  } as StageData;
}

describe("cameraRange", () => {
  it("is the camera bounds, relative to where the camera starts", () => {
    const range = cameraRange(
      stage({ bgDef: { cameraStartX: 20, cameraStartY: -10 } }),
    );

    // left -100 - 20, right 300 - 20, high -60 - (-10), low 20 - (-10)
    expect(range).toEqual({ left: -120, right: 280, high: -50, low: 30 });
  });

  it("reads a missing start as 0", () => {
    expect(cameraRange(stage({}))).toEqual({
      left: -100,
      right: 300,
      high: -60,
      low: 20,
    });
  });

  it("orders edges the file wrote the wrong way round", () => {
    const range = cameraRange(
      stage({ bounds: { left: 50, right: -50, high: 10, low: -10 } }),
    );

    expect(range).toEqual({ left: -50, right: 50, high: -10, low: 10 });
  });
});

describe("clampCamera", () => {
  const range = { left: -120, right: 280, high: -50, low: 30 };

  it("leaves a position inside the bounds as it is", () => {
    expect(clampCamera({ x: 10, y: -20 }, range)).toEqual({ x: 10, y: -20 });
  });

  it("holds a position at each of the four edges", () => {
    expect(clampCamera({ x: -500, y: 0 }, range).x).toBe(-120);
    expect(clampCamera({ x: 500, y: 0 }, range).x).toBe(280);
    expect(clampCamera({ x: 0, y: -500 }, range).y).toBe(-50);
    expect(clampCamera({ x: 0, y: 500 }, range).y).toBe(30);
  });
});

describe("dragCamera", () => {
  const range = { left: -120, right: 280, high: -50, low: 30 };
  const from: CameraPosition = { x: 0, y: 0 };

  it("moves the camera against the drag: dragging the picture right shows what is to the left", () => {
    // 20 screen pixels at 2 screen pixels per stage unit = 10 stage units.
    expect(dragCamera(from, { dx: 20, dy: 0 }, { x: 2, y: 2 }, range)).toEqual({
      x: -10,
      y: 0,
    });
    expect(dragCamera(from, { dx: -20, dy: 8 }, { x: 2, y: 2 }, range)).toEqual(
      {
        x: 10,
        y: -4,
      },
    );
  });

  it("converts each axis with its own scale: y moves less per screen pixel when the zoom is below 1", () => {
    expect(dragCamera(from, { dx: 20, dy: 20 }, { x: 2, y: 1 }, range)).toEqual(
      {
        x: -10,
        y: -20,
      },
    );
  });

  it("stops at the bounds however far the drag goes", () => {
    expect(
      dragCamera(from, { dx: 10000, dy: 10000 }, { x: 2, y: 2 }, range),
    ).toEqual({
      x: -120,
      y: -50,
    });
  });
});

describe("arrowKeyStep", () => {
  it("moves the camera in the direction of the arrow, by a fixed step", () => {
    expect(arrowKeyStep("ArrowRight")).toEqual({ x: KEY_STEP, y: 0 });
    expect(arrowKeyStep("ArrowLeft")).toEqual({ x: -KEY_STEP, y: 0 });
    expect(arrowKeyStep("ArrowUp")).toEqual({ x: 0, y: -KEY_STEP });
    expect(arrowKeyStep("ArrowDown")).toEqual({ x: 0, y: KEY_STEP });
  });

  it("ignores every other key", () => {
    expect(arrowKeyStep("a")).toBeNull();
    expect(arrowKeyStep("Enter")).toBeNull();
  });
});

describe("moduleCamera", () => {
  it("turns a position in stage units into the module's view pixels, y scaled by the zoom as the module's own overview camera does", () => {
    // localcoord 640 wide: one stage unit is half a view pixel. The zoom is
    // the start zoom 0.5, between MinScale (0.4: bounds this wide leave the
    // zoomout) and zoomin 0.8.
    const wide = stage({
      bounds: { left: -3000, right: 3000, high: -60, low: 20 },
      bgDef: {
        localCoordWidth: 640,
        localCoordHeight: 480,
        startZoom: 0.5,
        zoomIn: 0.8,
        zoomOut: 0.4,
      },
    });

    const camera = moduleCamera(wide, { x: 40, y: -20 });

    expect(camera).toEqual({ x: 20, y: -5, zoom: 0.5 });
  });

  it("is the game's camera at the origin: zoom 1 for a stage that does not zoom", () => {
    expect(moduleCamera(stage({}), { x: 0, y: 0 })).toEqual({
      x: 0,
      y: 0,
      zoom: 1,
    });
  });
});
