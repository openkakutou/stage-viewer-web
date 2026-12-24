import { describe, expect, it } from "vitest";
import type { StageData } from "../wasm/types.ts";
import {
  GAME_VIEW,
  canvasFactor,
  gameWindowCamera,
  overviewCamera,
} from "./background-camera.ts";

function stageWith(
  bgDef: Partial<StageData["bgDef"]>,
  cameraBounds = { left: -100, right: 300, high: -60, low: 20 },
): StageData {
  return {
    bgDef: { localCoordWidth: 320, zoomOut: 1, ...bgDef },
    cameraBounds,
  } as unknown as StageData;
}

describe("canvasFactor", () => {
  it("is 1 for a 320-wide stage and grows with the localcoord width", () => {
    expect(canvasFactor(320)).toBe(1);
    expect(canvasFactor(640)).toBe(2);
    expect(canvasFactor(1280)).toBe(4);
    // 425 is a little over 1.33 times 320: two canvas pixels per view pixel.
    expect(canvasFactor(425)).toBe(2);
  });

  it("is never below 1", () => {
    expect(canvasFactor(100)).toBe(1);
  });
});

describe("gameWindowCamera", () => {
  it("starts at the origin, panned by panX, at zoom 1 for a stage that does not zoom", () => {
    const stage = stageWith({});
    expect(gameWindowCamera(stage, 0)).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(gameWindowCamera(stage, 12).x).toBe(12);
  });

  // The zoom a match opens at with the two fighters 140 apart (Ikemen GO's
  // camera.go: the view holds both and `tension` each side, held between
  // zoomout and zoomin). The numbers are worked by hand from the real stages'
  // own keys; the cases further down were also run in the real game.

  it("holds the start zoom to zoomin: Training (startzoom 1, zoomin 0.8) plays at 0.8", () => {
    const training = stageWith(
      { startZoom: 1, zoomIn: 0.8, zoomOut: 0.5, localCoordWidth: 1280 },
      { left: -1420, right: 1420, high: -1400, low: 0 },
    );

    // MinScale = max(0.5, min(0.8, 320 / (320 + 2840 / 4))) = 0.5; min(0.8, 1) = 0.8.
    expect(gameWindowCamera(training, 0).zoom).toBe(0.8);
  });

  it("does not let the zoom fall under what the narrow camera bounds allow: EXShadowPokemonGym", () => {
    const gym = stageWith(
      { startZoom: undefined, zoomIn: 0.8, zoomOut: 0.66 },
      { left: -56, right: 56, high: -148, low: 0 },
    );

    // MinScale = max(0.66, min(0.8, 320 / 432 = 0.7407)) = 0.7407; the zoom is
    // max(0.7407, min(0.8, 1)) = 0.8.
    expect(gameWindowCamera(gym, 0).zoom).toBe(0.8);
  });

  // Real Ikemen GO, Training with startzoom 0.55 (zoomin 0.8, zoomout 0.5): the
  // camera's zoom is 0.8 at every tick from the first (the game's dump), so the
  // start zoom does not hold the opening zoom under zoomin.
  it("ignores startzoom: startzoom 0.6 with zoomin 0.8 opens at 0.8, as the game does", () => {
    const stage = stageWith(
      { startZoom: 0.6, zoomIn: 0.8, zoomOut: 0.5 },
      { left: -1000, right: 1000, high: -100, low: 0 },
    );

    expect(gameWindowCamera(stage, 0).zoom).toBe(0.8);
  });

  it("lifts the zoom to MinScale when the start zoom is under it: zoomin = zoomout = 0.84", () => {
    const stage = stageWith(
      { startZoom: 0.5, zoomIn: 0.84, zoomOut: 0.84 },
      { left: -100, right: 100, high: -10, low: 0 },
    );

    // MinScale = max(0.84, min(0.84, 320 / 520)) = 0.84.
    expect(gameWindowCamera(stage, 0).zoom).toBe(0.84);
  });

  it("ignores a start zoom when nothing zooms: a match plays a stage with zoomin and zoomout at 1 at zoom 1", () => {
    expect(gameWindowCamera(stageWith({ startZoom: 0.83 }), 0).zoom).toBe(1);
  });

  it("takes a degenerate start zoom as 1", () => {
    const stage = stageWith({ startZoom: 0, zoomIn: 0.8, zoomOut: 0.5 });

    expect(gameWindowCamera(stage, 0).zoom).toBe(0.8);
  });

  // Checked against the real program: Training with autozoom, boundhigh -100 and
  // tension 400 (localcoord 1280x720, so localscl 0.25) opens a round, the two
  // fighters 140 apart, at the zoom 0.9412 (the game's own dump, camera zoom at
  // ticks 30 to 280), not at its startzoom 1: the camera holds both fighters and
  // `tension` each side, 320 / (140 + 2 * 100) = 0.94118 (camera.go:361, 447).
  it("opens at what the camera holds of the two fighters at the round start, not at startzoom: autozoom with a large tension", () => {
    const stage = stageWith(
      {
        localCoordWidth: 1280,
        localCoordHeight: 720,
        autoZoom: true,
        tension: 400,
        startZoom: 1,
        zoomIn: 1,
      },
      { left: -1420, right: 1420, high: -100, low: 0 },
    );

    expect(gameWindowCamera(stage, 0).zoom).toBeCloseTo(320 / 340, 6);
  });

  it("zooms with autozoom, which makes zoomout 5/8, and starts at 1 where zoomin stays 1", () => {
    const stage = stageWith(
      { autoZoom: true },
      { left: -1000, right: 1000, high: -100, low: 0 },
    );

    expect(gameWindowCamera(stage, 0).zoom).toBe(1);
  });
});

describe("overviewCamera", () => {
  const noBounds = { left: 0, right: 0, high: 0, low: 0 };

  // Horizontally: centred on the bounds, zoomed out until the bounds plus one
  // view at the widest zoom out fit the 320-pixel canvas. Vertically: the
  // bottom edge of the overview is the bottom edge of the game window at the
  // camera's lowest position; y is worked by hand below from the module's
  // placement of a layer with delta 1: screen y = zoom*k*s - a*camY + offset,
  // offset = ground*(1-zoom) - aspect correction (or, with zoomanchorbottom,
  // 240 - zoom*(240 + correction)), so s at the bottom (240) of the game
  // window gives camY = ((zoom/gameZoom)*(240 + a*gameCamY - offset(gameZoom))
  // + offset(zoom) - 240)/a.

  it("on a stage with wide bounds, is centred on them and zoomed out until the bounds plus one view fit the width", () => {
    // Bounds -100..300 are 400 wide, zoomout 0.5 makes one view 640: 1040
    // across 320 pixels, zoom 4/13. Ground 200 (320x240, no correction), game
    // zoom 1, lowest camera y = boundlow 20: offset(1) = 0, so the bottom is
    // 240 + 20 = 260; offset(4/13) = 200*(9/13) = 1800/13.
    // y = (4/13)*260 + 1800/13 - 240 = 80 + 138.4615 - 240 = -21.538 = -280/13.
    const camera = overviewCamera(
      stageWith({ zoomOut: 0.5, resolvedZOffset: 200 }),
      0,
    );
    expect(camera.x).toBe(100);
    expect(camera.zoom).toBeCloseTo(4 / 13, 10);
    expect(camera.y).toBeCloseTo(-280 / 13, 10);
  });

  it("on a stage without bounds and without zoom out, is the game window at its lowest camera: same zoom, y 0", () => {
    // zoom 1 = game zoom, so offset terms cancel: y = bottom - 240 = 0.
    expect(
      overviewCamera(stageWith({ resolvedZOffset: 200 }, noBounds), 0),
    ).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("on a stage with vertical bounds, does not let their height drive the zoom down", () => {
    // Bounds -200..200 at localcoord 640 (units of 0.5 pixel): 200 + 320 =
    // 520 across, zoom 8/13, although the height -600..0 is 300 pixels (zoom
    // 240/540 = 4/9 by the old rule). hires: a = 0.5; ground 100*0.5 = 50;
    // lowest camera y 0. offset(1) = 0, offset(8/13) = 50*(5/13) = 250/13.
    // y = ((8/13)*240 + 250/13 - 240)/0.5 = ((1920+250)/13 - 240)/0.5
    //   = (166.923 - 240)/0.5 = -146.154 = -1900/13.
    const camera = overviewCamera(
      stageWith(
        {
          localCoordWidth: 640,
          localCoordHeight: 480,
          hires: true,
          resolvedZOffset: 100,
        },
        { left: -200, right: 200, high: -600, low: 0 },
      ),
      0,
    );
    expect(camera.zoom).toBeCloseTo(8 / 13, 10);
    expect(camera.y).toBeCloseTo(-1900 / 13, 10);
  });

  it("keeps the ground in a 16:9 stage, where the aspect correction moves it 60 pixels", () => {
    // localcoord 1280x720: scale 0.25, height 180 < 240: gap 60, overdrawlow 0
    // -> correction -60. Ground 650*0.25 = 162.5; zoomout 0.4; bounds
    // -250..250 are 125 + 320/0.4 = 925 across, zoom 64/185; lowest y 0.
    // offset(1) = 0 + 60 = 60: bottom = 240 - 60 = 180.
    // offset(zoom) = 162.5*(121/185) + 60.
    // y = zoom*180 + offset(zoom) - 240 = 62.270 + 106.284 + 60 - 240 = -11.446.
    const camera = overviewCamera(
      stageWith(
        {
          localCoordWidth: 1280,
          localCoordHeight: 720,
          resolvedZOffset: 650,
          zoomOut: 0.4,
        },
        { left: -250, right: 250, high: -1200, low: 0 },
      ),
      0,
    );
    expect(camera.zoom).toBeCloseTo(64 / 185, 10);
    expect(camera.y).toBeCloseTo(
      (64 / 185) * 180 + 162.5 * (121 / 185) + 60 - 240,
      10,
    );
    expect(camera.y).toBeCloseTo(-11.446, 3);
  });

  it("with zoomanchorbottom, keeps the bottom of the screen instead of the ground", () => {
    // offset(z) = 240 - z*240 (no correction). Bounds -100..100 and zoomout 1:
    // 200 + 320 = 520, zoom 8/13; lowest camera y 20, game zoom 1: bottom =
    // 240 + 20 = 260 - offset(1) 0. y = (8/13)*260 + 240*(5/13) - 240 =
    // 160 + 92.308 - 240 = 12.308 = 160/13.
    const camera = overviewCamera(
      stageWith(
        { zoomAnchorBottom: true, resolvedZOffset: 200 },
        { left: -100, right: 100, high: -50, low: 20 },
      ),
      0,
    );
    expect(camera.zoom).toBeCloseTo(8 / 13, 10);
    expect(camera.y).toBeCloseTo(160 / 13, 10);
  });

  it("starts from startx, which the bounds are not relative to", () => {
    const camera = overviewCamera(
      stageWith({ cameraStartX: 40, resolvedZOffset: 200 }),
      0,
    );
    expect(camera.x).toBe(60);
  });

  it("falls back to a zoomout of 1 when it is 0 or above 1", () => {
    expect(overviewCamera(stageWith({ zoomOut: 0 }, noBounds), 0).zoom).toBe(1);
    expect(overviewCamera(stageWith({ zoomOut: 1.4 }, noBounds), 0).zoom).toBe(
      1,
    );
  });

  it("is moved by the pan", () => {
    expect(overviewCamera(stageWith({}), 7).x).toBe(107);
  });
});

describe("GAME_VIEW", () => {
  it("is Ikemen GO's 320 by 240", () => {
    expect(GAME_VIEW).toEqual({ width: 320, height: 240 });
  });
});
