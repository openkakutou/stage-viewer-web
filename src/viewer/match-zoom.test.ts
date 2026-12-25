import { describe, expect, it } from "vitest";
import type { StageData } from "../wasm/types.ts";
import {
  matchZoomEnabled,
  maxFightersDistance,
  roundStartZoom,
  startDistance,
  zoomAtDistance,
} from "./match-zoom.ts";

function stageWith(
  bgDef: Partial<StageData["bgDef"]>,
  cameraBounds = { left: -100, right: 300, high: -60, low: 20 },
): StageData {
  return {
    bgDef: {
      localCoordWidth: 320,
      localCoordHeight: 240,
      zoomOut: 1,
      ...bgDef,
    },
    cameraBounds,
  } as unknown as StageData;
}

// The camera of a match (Ikemen GO camera.go): the view must hold both
// fighters and `tension` on each side, so the scale is the game's width over
// (distance + 2 * tension * localscl) (camera.go:361, 447), held
// between zoomout (hardLimit, :693-698) and zoomin (:412). Numbers by hand.
describe("zoomAtDistance", () => {
  const zooming = { zoomOut: 0.5, zoomIn: 1, tension: 50 };

  it("zooms out as the fighters go apart: 320 / (distance + 100) between zoomout and zoomin", () => {
    const stage = stageWith(zooming);

    expect(zoomAtDistance(stage, 0)).toBe(1); // 3.2, held to zoomin
    expect(zoomAtDistance(stage, 220)).toBe(1); // 320 / 320
    expect(zoomAtDistance(stage, 300)).toBe(0.8); // 320 / 400
    expect(zoomAtDistance(stage, 1000)).toBe(0.5); // 0.29, held to zoomout
  });

  it("counts the tension in the stage's localcoord: a 640 stage has localscl 0.5", () => {
    const stage = stageWith({ ...zooming, localCoordWidth: 640 });

    // 320 / (270 + 2 * 50 * 0.5) = 1; 320 / (590 + 50) = 0.5.
    expect(zoomAtDistance(stage, 270)).toBe(1);
    expect(zoomAtDistance(stage, 590)).toBe(0.5);
    expect(zoomAtDistance(stage, 430)).toBeCloseTo(320 / 480, 10);
  });

  it("reads a tension of 0 as written and a missing one as 50", () => {
    expect(zoomAtDistance(stageWith({ ...zooming, tension: 0 }), 400)).toBe(
      0.8,
    );
    expect(zoomAtDistance(stageWith({ zoomOut: 0.5, zoomIn: 1 }), 300)).toBe(
      0.8,
    );
  });

  it("never goes above zoomin when zoomin is raised above 1", () => {
    const stage = stageWith({ zoomOut: 1, zoomIn: 1.25, tension: 50 });

    expect(zoomAtDistance(stage, 0)).toBe(1.25);
    expect(zoomAtDistance(stage, 156)).toBe(1.25); // 320 / 256
    expect(zoomAtDistance(stage, 220)).toBe(1); // 320 / 320
  });

  it("holds an autozoom stage to the height term of its MinScale", () => {
    // autozoom makes zoomout 5/8. localscl 1, no aspect correction: boundH =
    // min(0, boundhigh + 240 - 240) = -60, so the height gives 240 / 300 = 0.8,
    // over the width's 320 / (320 + 400) = 0.444 and zoomout 0.625 (camera.go:172-196).
    const stage = stageWith({ autoZoom: true, tension: 50 });

    expect(zoomAtDistance(stage, 1000)).toBe(0.8);
  });

  it("gives the width term when it is the larger: bounds of 100 units at autozoom", () => {
    // xminscl = 320 / (320 + 100) = 0.762; boundhigh 0 gives yminscl 240 / 240 = 1,
    // so MinScale = max(0.625, min(1, 1)) = 1: the stage cannot zoom out at all.
    const stage = stageWith(
      { autoZoom: true },
      { left: 0, right: 100, high: 0, low: 0 },
    );

    expect(zoomAtDistance(stage, 1000)).toBe(1);
  });

  it("counts a boundhigh above zero in the height term", () => {
    // boundhigh 30: boundH = min(0, 30 + 240 - 240) = 0, then + 30 = 30;
    // yminscl = 240 / (240 - min(0, 30)) = 1.
    const stage = stageWith(
      { autoZoom: true },
      { left: 0, right: 1000, high: 30, low: 30 },
    );

    expect(zoomAtDistance(stage, 1000)).toBe(1);
  });

  it("leaves the height out of the term when verticalfollow is 0 or less", () => {
    const stage = stageWith({ autoZoom: true, verticalFollow: 0 });

    // boundH = 0 so the height term is 1... except that a boundhigh below 0 is not
    // added (it is only added above 0): yminscl = 240 / 240 = 1 again.
    expect(zoomAtDistance(stage, 1000)).toBe(1);
  });

  it("adds the zoomout bound extension of a stage that does not autozoom to the width term", () => {
    // zoomin 1, zoomout 0.5 (camera.go:130-137): each bound moves out by
    // (1 - 0.5) * 100 * 0.5 * 2 * 2 * 1.6 = 160, so xminscl = 320 / (320 + 400 + 320).
    // That is under zoomout: the floor is zoomout, 0.5, as the hard limit says.
    const stage = stageWith(zooming);

    expect(zoomAtDistance(stage, 5000)).toBe(0.5);
  });
});

describe("maxFightersDistance", () => {
  it("is the distance at which the zoom reaches its floor: 320 / floor - 2 * tension * localscl", () => {
    expect(
      maxFightersDistance(stageWith({ zoomOut: 0.5, zoomIn: 1, tension: 50 })),
    ).toBe(540);
    expect(
      maxFightersDistance(
        stageWith({
          zoomOut: 0.5,
          zoomIn: 1,
          tension: 50,
          localCoordWidth: 640,
        }),
      ),
    ).toBe(590);
  });

  it("is 0, never negative, when the floor leaves no room", () => {
    const stage = stageWith(
      { autoZoom: true },
      { left: 0, right: 100, high: 0, low: 0 },
    );

    expect(maxFightersDistance(stage)).toBe(220);
    expect(
      maxFightersDistance(stageWith({ zoomOut: 0.9, zoomIn: 1, tension: 200 })),
    ).toBe(0);
  });
});

describe("matchZoomEnabled", () => {
  it("is true with zoomin, zoomout or autozoom, false for a stage that does not zoom", () => {
    expect(matchZoomEnabled(stageWith({ zoomIn: 0.8 }))).toBe(true);
    expect(matchZoomEnabled(stageWith({ zoomOut: 0.7 }))).toBe(true);
    expect(matchZoomEnabled(stageWith({ autoZoom: true }))).toBe(true);
    expect(matchZoomEnabled(stageWith({ zoomIn: 1, zoomOut: 1 }))).toBe(false);
    expect(matchZoomEnabled(stageWith({}))).toBe(false);
  });
});

describe("startDistance", () => {
  it("is what the stage's own start places are apart, in view pixels", () => {
    const stage = {
      ...stageWith({ localCoordWidth: 1280 }),
      playerStarts: { players: [{ x: -500 }, { x: 500 }] },
    } as StageData;

    // Otherworldly Forest: the game has them at -125 and 125.
    expect(startDistance(stage)).toBe(250);
  });

  it("is 140 for a stage that gives none", () => {
    expect(startDistance(stageWith({}))).toBe(140);
    expect(startDistance(stageWith({ localCoordWidth: 640 }))).toBe(140);
  });
});

describe("roundStartZoom", () => {
  it("is the zoom of the fighters at the stage's own places: 320 / (250 + 200)", () => {
    const stage = {
      ...stageWith({ zoomOut: 0.4, tension: 100 }),
      playerStarts: { players: [{ x: -125 }, { x: 125 }] },
    } as StageData;

    expect(roundStartZoom(stage)).toBeCloseTo(320 / 450, 10);
  });

  it("is held by tensionhigh and tensionlow, which keep their height in the view: 240 / (200 + 100)", () => {
    const stage = stageWith({
      zoomOut: 0.7,
      zoomIn: 0.9,
      tension: 90,
      tensionHigh: 200,
      tensionLow: 100,
    });

    expect(roundStartZoom(stage)).toBeCloseTo(0.8, 10);
  });

  it("does not read tensionhigh without tensionlow, as the game", () => {
    const stage = stageWith({
      zoomOut: 0.7,
      zoomIn: 0.9,
      tensionHigh: 300,
      tensionLow: null,
    });

    expect(roundStartZoom(stage)).toBe(0.9);
  });
});
