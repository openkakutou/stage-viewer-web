import { describe, expect, it } from "vitest";
import type { StageData } from "../wasm/types.ts";
import { roundStartPosition } from "./round-start.ts";

// Each stage is a real one's settings, and each place what the running Ikemen
// GO dumped for it with two Kung Fu Men standing (docs/testing.md).
function stageWith(
  bgDef: Record<string, unknown>,
  cameraBounds: StageData["cameraBounds"],
  starts: [number, number] = [-70, 70],
): StageData {
  return {
    bgDef: {
      localCoordWidth: 320,
      localCoordHeight: 240,
      zoomIn: 1,
      zoomOut: 1,
      tensionLow: null,
      verticalFollow: null,
      ...bgDef,
    },
    cameraBounds,
    playerStarts: { players: starts.map((x) => ({ x, y: 0 })) },
  } as unknown as StageData;
}

describe("roundStartPosition", () => {
  it("rests on boundlow when the floor tension pushes the camera down past it (ColdTourRussia NoZoom: 8)", () => {
    const stage = stageWith(
      {
        localCoordWidth: 640,
        localCoordHeight: 480,
        resolvedZOffset: 432,
        tension: 50,
        floorTension: 35,
        verticalFollow: 0.7,
      },
      { left: -192, right: 192, high: -480, low: 8 },
      [-140, 140],
    );

    expect(roundStartPosition(stage)).toEqual({ x: 0, y: 8 });
  });

  it("rests on boundlow when tensionlow is written (ColdTourRussia Zoom: 15)", () => {
    const stage = stageWith(
      {
        localCoordWidth: 640,
        localCoordHeight: 480,
        resolvedZOffset: 460,
        zoomIn: 0.9,
        zoomOut: 0.75,
        tension: 50,
        tensionHigh: 250,
        tensionLow: -30,
        floorTension: 30,
      },
      { left: -84, right: 84, high: -350, low: 15 },
      [-140, 140],
    );

    expect(roundStartPosition(stage)).toEqual({ x: 0, y: 15 });
  });

  it("starts above the origin when boundlow is (Dengeki_Subway: -24)", () => {
    const stage = stageWith(
      {
        resolvedZOffset: 200,
        zoomOut: 0.8,
        tension: 60,
        tensionHigh: 90,
        tensionLow: 20,
        floorTension: 90,
        verticalFollow: 0.9,
      },
      { left: -600, right: 600, high: -550, low: -24 },
    );

    expect(roundStartPosition(stage)).toEqual({ x: 0, y: -24 });
  });

  it("follows the floor tension by verticalfollow when boundlow leaves the room", () => {
    const stage = stageWith(
      { floorTension: 40, tension: 50 },
      { left: -100, right: 100, high: -50, low: 100 },
    );

    // 40 * 0.2, the game's own verticalfollow.
    expect(roundStartPosition(stage).y).toBe(8);
  });

  it("starts at startx, moved only as far as the fighters' tension asks", () => {
    const bounds = { left: -100, right: 100, high: -6, low: 0 };
    const near = stageWith({ cameraStartX: 10, tension: 50 }, bounds);
    // 160 either side of 40 is -120 to 200: the fighter at -70 is at 50 of the
    // left edge, inside a tension of 60 by 10.
    const far = stageWith({ cameraStartX: 40, tension: 60 }, bounds);

    expect(roundStartPosition(near).x).toBe(10);
    expect(roundStartPosition(far).x).toBe(30);
  });

  it("follows the fighters at startzoom first, then goes to its zoom (a copy of The Garage with a startx of 40)", () => {
    const stage = stageWith(
      {
        cameraStartX: 40,
        cameraStartY: -20,
        resolvedZOffset: 230,
        startZoom: 0.83,
        zoomIn: 0.9,
        zoomOut: 0.7,
        tension: 90,
        tensionHigh: 200,
        tensionLow: 100,
      },
      { left: -100, right: 100, high: -6, low: 0 },
    );

    // The game's camera: 32.771.
    expect(roundStartPosition(stage).x).toBeCloseTo(32.771, 3);
    expect(roundStartPosition(stage).y).toBe(0);
  });

  it("centres on two fighters the view cannot hold with their tension", () => {
    const stage = stageWith(
      { cameraStartX: 90, tension: 50 },
      { left: -200, right: 200, high: -6, low: 0 },
      [-200, 300],
    );

    expect(roundStartPosition(stage).x).toBe(50);
  });
});
