import { describe, expect, it } from "vitest";
import type { StageData } from "../wasm/types.ts";
import { overviewCamera } from "./background-camera.ts";
import { matchMarks, overviewFightersCamera } from "./match-marks.ts";

// Every expected place is worked out from Ikemen GO's own formulas (char.go:185
// and :186, camera.go:336, @54d4148a), on the 320 by 240 view whose middle is 160:
// x = (stage x - camera x) * zoom + 160, y = ground level - camera y.
function stageWith(
  bgDef: Record<string, unknown> = {},
  more: Partial<StageData> = {},
): StageData {
  return {
    bgDef: {
      localCoordWidth: 320,
      localCoordHeight: 240,
      zOffset: 200,
      resolvedZOffset: 200,
      zoomOut: 1,
      zoomIn: 1,
      ...bgDef,
    },
    cameraBounds: { left: -150, right: 150, high: -25, low: 0 },
    stageBoundaries: { left: -900, right: 900, topBound: 0, bottomBound: 0 },
    playerStarts: { players: [{ x: -70 }, { x: 70 }] },
    ...more,
  } as unknown as StageData;
}

const START = { x: 0, y: 0, zoom: 1 };

describe("matchMarks", () => {
  it("puts the ground at zoffset and the fighters at the stage's own round-start places", () => {
    const marks = matchMarks(stageWith(), START, null, 1);

    expect(marks.ground).toBe(200);
    expect(marks.fighters).toEqual([90, 230]);
  });

  it("follows the camera: 10 to the right and 20 up, the ground goes 10 left and 20 down", () => {
    const marks = matchMarks(stageWith(), { x: 10, y: -20, zoom: 1 }, null, 1);

    expect(marks.ground).toBe(220);
    expect(marks.fighters).toEqual([80, 220]);
  });

  it("puts the fighters at the distance chosen, around the middle of their start places", () => {
    const stage = stageWith(
      {},
      { playerStarts: { players: [{ x: -50 }, { x: 90 }] } },
    );

    // Middle 20, 100 either side: -80 and 120.
    expect(matchMarks(stage, START, 200, 1).fighters).toEqual([80, 280]);
  });

  it("keeps the fighters inside the stage's bounds, as the game does", () => {
    const stage = stageWith(
      {},
      {
        stageBoundaries: { left: -100, right: 60, topBound: 0, bottomBound: 0 },
      },
    );

    expect(matchMarks(stage, START, 400, 1).fighters).toEqual([60, 220]);
  });

  it("leaves the ground where it is when the camera zooms out, and brings the fighters closer", () => {
    const marks = matchMarks(
      stageWith({ zoomOut: 0.5 }),
      { x: 0, y: 0, zoom: 0.5 },
      null,
      0.5,
    );

    expect(marks.ground).toBe(200);
    expect(marks.fighters).toEqual([125, 195]);
  });

  it("lowers the ground when the zoom keeps the bottom of the screen: 240 - 0.5 * 40", () => {
    const marks = matchMarks(
      stageWith({ zoomOut: 0.5, zoomAnchorBottom: true }),
      { x: 0, y: 0, zoom: 0.5 },
      null,
      0.5,
    );

    expect(marks.ground).toBe(220);
  });

  it("brings a stage of 1280 by 960 to the view: a unit is a quarter of a view pixel", () => {
    const stage = stageWith(
      { localCoordWidth: 1280, localCoordHeight: 960, resolvedZOffset: 800 },
      {
        playerStarts: { players: [{ x: -280 }, { x: 280 }] },
        stageBoundaries: {
          left: -1000,
          right: 1000,
          topBound: 0,
          bottomBound: 0,
        },
      },
    );

    const marks = matchMarks(stage, START, null, 1);

    expect(marks.ground).toBe(200);
    expect(marks.fighters).toEqual([90, 230]);
    expect([marks.wallLeft, marks.wallRight]).toEqual([-90, 410]);
  });

  it("keeps the values the .def gives them, in the stage's own units", () => {
    const stage = stageWith(
      {
        localCoordWidth: 1280,
        localCoordHeight: 960,
        zOffset: 800,
        resolvedZOffset: 800,
      },
      {
        stageBoundaries: {
          left: 900,
          right: -1000,
          topBound: 0,
          bottomBound: 0,
        },
      },
    );

    const marks = matchMarks(stage, START, null, 1);

    expect(marks.written).toEqual({ wallLeft: -1000, wallRight: 900 });
    expect(marks.groundName).toBe("Ground (zoffset 800)");
  });

  it("frames what the camera can show at the edge of its bounds", () => {
    const { sight } = matchMarks(stageWith(), START, null, 1);

    // Sideways 150 either way of the start and half a view more; up 25, down 0.
    expect(sight).toEqual({ left: -150, right: 470, top: -25, bottom: 240 });
  });

  it("ends sideways where the fighters stop taking the camera: their bound and the tension", () => {
    // Otherworldly Forest: bounds -62.5 to 62.5 and zoomout 0.4 reach 462 either
    // way, the fighters stop at 220 with no tension; the game's camera stopped
    // at -20 at zoom 0.8, its left edge at -220.
    const stage = stageWith(
      { zoomIn: 0.8, zoomOut: 0.4, tension: 0 },
      {
        cameraBounds: { left: -62.5, right: 62.5, high: -300, low: 0 },
        stageBoundaries: {
          left: -220,
          right: 220,
          topBound: 0,
          bottomBound: 0,
        },
      },
    );

    const { sight } = matchMarks(stage, { x: 0, y: 0, zoom: 0.8 }, null, 0.8);

    expect([sight.left, sight.right]).toEqual([-16, 336]);
  });

  it("takes the game's default start places from a stage that gives none", () => {
    const stage = stageWith({}, { playerStarts: undefined });

    expect(matchMarks(stage, START, null, 1).fighters).toEqual([90, 230]);
  });
});

// The overview's bottom edge is that of the game window at its lowest camera, so
// all the camera can show ends there.
describe("overviewFightersCamera", () => {
  it("is the overview's own camera for a stage whose art is not hires", () => {
    const stage = stageWith({ zoomOut: 0.8 });

    const camera = overviewFightersCamera(stage);

    expect(camera.y).toBeCloseTo(overviewCamera(stage, 0).y, 6);
    expect(matchMarks(stage, camera, null, 1).sight.bottom).toBeCloseTo(240, 6);
  });

  it("keeps the ground in the picture of a hires stage, whose layers follow the camera by half", () => {
    const stage = stageWith({ hires: true });

    const marks = matchMarks(stage, overviewFightersCamera(stage), null, 1);

    // Bounds 300 across and a view of 320: zoom 320 / 620; the ground is 40
    // above the bottom in the game window, 40 * 320 / 620 in the overview.
    expect(marks.sight.bottom).toBeCloseTo(240, 6);
    expect(marks.ground).toBeCloseTo(240 - (40 * 320) / 620, 6);
  });
});
