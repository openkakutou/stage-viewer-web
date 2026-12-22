import { describe, expect, it } from "vitest";
import type { BGdef, Model, StageData } from "../wasm/types.ts";
import {
  type StageView,
  stageCameraMatrix,
  stageViewOf,
} from "./model-camera.ts";

const baseView: StageView = {
  localWidth: 320,
  localHeight: 240,
  fov: Math.PI / 2,
  near: 1,
  far: 100,
  yShift: 0,
  zOffset: 120,
  overdrawLow: 0,
  cutHigh: 0,
  cutLow: null,
  zoomAnchorBottom: false,
  offset: [0, 0, -1],
  scale: [1, 1, 1],
};

/** Where a model point lands in the 320x240 view, in pixels. */
function screen(
  m: number[],
  x: number,
  y: number,
  z: number,
): [number, number] {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [160 + (160 * cx) / cw, 120 - (120 * cy) / cw];
}

describe("stageCameraMatrix", () => {
  // Hand computed from the formulas of the game's item 135: ndc.x = 3/4 * Q.x / -Q.z.
  const cases: {
    name: string;
    camX: number;
    zoom: number;
    yShift: number;
    point: [number, number, number];
    want: [number, number];
  }[] = [
    {
      name: "the origin is the centre",
      camX: 0,
      zoom: 1,
      yShift: 0,
      point: [0, 0, 0],
      want: [160, 120],
    },
    {
      name: "one unit right is 120 pixels right",
      camX: 0,
      zoom: 1,
      yShift: 0,
      point: [1, 0, 0],
      want: [280, 120],
    },
    {
      name: "one unit up is 120 pixels up",
      camX: 0,
      zoom: 1,
      yShift: 0,
      point: [0, 1, 0],
      want: [160, 0],
    },
    {
      name: "zoom 2 doubles the distance",
      camX: 0,
      zoom: 2,
      yShift: 0,
      point: [1, 0, 0],
      want: [400, 120],
    },
    {
      name: "a camera at x 10 moves the origin left",
      camX: 10,
      zoom: 1,
      yShift: 0,
      point: [0, 0, 0],
      want: [150, 120],
    },
    {
      name: "yshift 0.5 moves the origin up by 60 pixels",
      camX: 0,
      zoom: 1,
      yShift: 0.5,
      point: [0, 0, 0],
      want: [160, 60],
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const view = {
        ...baseView,
        yShift: c.yShift,
        zOffset: Math.trunc(120 - 120 * c.yShift),
      };
      const m = stageCameraMatrix(view, {
        x: c.camX,
        y: 0,
        zoom: c.zoom,
        shake: 0,
      });
      const [x, y] = screen(m, ...c.point);
      expect(x).toBeCloseTo(c.want[0], 3);
      expect(y).toBeCloseTo(c.want[1], 3);
    });
  }

  it("applies the model's scale and offset before the projection", () => {
    const view = {
      ...baseView,
      scale: [2, 2, 2] as const,
      offset: [0.5, 0, -1] as const,
    };
    const m = stageCameraMatrix(view, { x: 0, y: 0, zoom: 1, shake: 0 });
    // X = 2*0.5 + 0.5 = 1.5 at depth -1 + 2*0 = -1: 160 + 160 * 0.75 * 1.5 = 340.
    expect(screen(m, 0.5, 0, 0)[0]).toBeCloseTo(340, 3);
  });
});

function bgDef(overrides: Partial<BGdef> = {}): BGdef {
  return {
    spriteFile: "",
    localCoordWidth: 1280,
    localCoordHeight: 720,
    zOffset: 0,
    zoomOut: 1,
    zoomIn: 1,
    modelFile: "a.glb",
    near: 0.1,
    far: 500,
    fov: 45,
    yShift: 0,
    xScale: 1,
    yScale: 1,
    ...overrides,
  };
}

function stageOf(def: BGdef, model: Partial<Model> = {}): StageData {
  return {
    bgDef: def,
    model: {
      offsetX: 1,
      offsetY: 2,
      offsetZ: -3,
      scaleX: 0.5,
      scaleY: 0.5,
      scaleZ: 0.5,
      ...model,
    },
  } as unknown as StageData;
}

describe("stageViewOf", () => {
  it("reads the camera and the model placement from the stage, the fov in radians", () => {
    const view = stageViewOf(
      stageOf(bgDef({ yShift: -0.35, resolvedZOffset: 600 })),
    );
    expect(view).toMatchObject({
      localWidth: 1280,
      localHeight: 720,
      near: 0.1,
      far: 500,
      yShift: -0.35,
      zOffset: 600,
      offset: [1, 2, -3],
      scale: [0.5, 0.5, 0.5],
    });
    expect(view.fov).toBeCloseTo(0.7853982, 6);
  });

  it("falls back to the module's defaults for a degenerate fov, near and far", () => {
    const view = stageViewOf(
      stageOf(
        bgDef({
          fov: 0,
          near: 0,
          far: 0,
          localCoordWidth: 0,
          localCoordHeight: 0,
        }),
      ),
    );
    expect(view).toMatchObject({
      near: 0.1,
      far: 10000,
      localWidth: 320,
      localHeight: 240,
    });
    expect(view.fov).toBeCloseTo((40 * Math.PI) / 180, 9);
  });

  it("anchors the zoom at the bottom for an autozoom stage that does not say otherwise", () => {
    expect(
      stageViewOf(stageOf(bgDef({ autoZoom: true }))).zoomAnchorBottom,
    ).toBe(true);
    expect(
      stageViewOf(stageOf(bgDef({ autoZoom: true, zoomAnchorBottom: false })))
        .zoomAnchorBottom,
    ).toBe(false);
  });
});
