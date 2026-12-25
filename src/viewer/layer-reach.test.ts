import { describe, expect, it } from "vitest";
import type { BGPlacement, StageData } from "../wasm/types.ts";
import { farthestCameras, reachOf } from "./layer-reach.ts";

function placement(overrides: Partial<BGPlacement>): BGPlacement {
  return {
    drawn: true,
    x: 0,
    y: 0,
    width: 320,
    height: 40,
    bottomX: 0,
    bottomWidth: 320,
    firstX: 0,
    countX: 1,
    stepX: 0,
    bottomStepX: 0,
    ...overrides,
  } as BGPlacement;
}

describe("reachOf", () => {
  it("counts what is missing at each edge in pixels of the layer's own picture", () => {
    // A picture 800 pixels wide drawn 400 wide: 10 view pixels are 20 of its own.
    const left = placement({
      x: 10,
      bottomX: 10,
      width: 400,
      bottomWidth: 400,
    });
    const right = placement({
      x: -90,
      bottomX: -90,
      width: 400,
      bottomWidth: 400,
    });

    expect(reachOf(left, right, 800)).toEqual({ left: 20, right: 20 });
  });

  it("is 0 where the picture goes past the edge", () => {
    const left = placement({
      x: -5,
      width: 500,
      bottomX: -5,
      bottomWidth: 500,
    });

    expect(reachOf(left, left, 500)).toEqual({ left: 0, right: 0 });
  });

  it("counts the copies of a tiled layer", () => {
    const tiled = placement({
      width: 200,
      bottomWidth: 200,
      firstX: -1,
      countX: 3,
      stepX: 200,
      bottomStepX: 200,
    });

    expect(reachOf(tiled, tiled, 200)).toEqual({ left: 0, right: 0 });
  });

  it("takes the shorter of the two edges of a floor in perspective", () => {
    const floor = placement({
      x: 30,
      width: 260,
      bottomX: 0,
      bottomWidth: 320,
    });

    expect(reachOf(floor, floor, 260)).toEqual({ left: 30, right: 30 });
  });

  it("says nothing of a layer that is not wide enough to be a floor or a sky", () => {
    const bird = placement({
      x: 100,
      width: 20,
      bottomX: 100,
      bottomWidth: 20,
    });

    expect(reachOf(bird, bird, 20)).toBeNull();
    expect(reachOf(undefined, bird, 20)).toBeNull();
  });
});

describe("farthestCameras", () => {
  it("looks from both ends of the camera's bounds, at the widest zoom out", () => {
    const stage = {
      bgDef: {
        localCoordWidth: 640,
        localCoordHeight: 480,
        zoomOut: 0.5,
        zoomIn: 1,
        tension: 50,
      },
      cameraBounds: { left: -100, right: 60, high: -10, low: 0 },
      stageBoundaries: { left: -2000, right: 2000 },
    } as unknown as StageData;

    expect(farthestCameras(stage)).toEqual({
      left: { x: -50, y: 0, zoom: 0.5 },
      right: { x: 30, y: 0, zoom: 0.5 },
    });
  });

  it("goes no further than the fighters take the camera (Otherworldly Forest: 320 / 440)", () => {
    const stage = {
      bgDef: {
        localCoordWidth: 1280,
        localCoordHeight: 720,
        zoomOut: 0.4,
        zoomIn: 0.8,
        tension: 0,
      },
      cameraBounds: { left: -250, right: 250, high: -1200, low: 0 },
      stageBoundaries: { left: -880, right: 880 },
      playerStarts: { players: [{ x: -500 }, { x: 500 }] },
    } as unknown as StageData;

    const { left, right } = farthestCameras(stage);

    // The game's own camera with the fighters at both of their bounds: x 0, zoom 0.7273.
    expect(left.zoom).toBeCloseTo(0.7273, 4);
    expect([left.x, right.x]).toEqual([
      expect.closeTo(0, 6),
      expect.closeTo(0, 6),
    ]);
  });
});
