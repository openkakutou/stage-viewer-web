// The overview's camera against the real `stage` module (backlog item 024):
// a layer with delta 1 that touches the bottom of the game window at the
// camera's lowest position must touch the bottom of the overview. The hand
// worked cases are in background-camera.test.ts; here the module places the
// layer with both cameras, so a wrong reading of its ground, zoom or aspect
// correction fails.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  closeStage,
  drawStage,
  loadStage,
  openStage,
  resetWasmBridgeForTests,
  setStageSprites,
} from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import type { BGCamera } from "../wasm/types.ts";
import {
  GAME_VIEW,
  gameWindowCamera,
  overviewCamera,
} from "./background-camera.ts";

const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testOptions: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "stage.wasm"))),
};

beforeEach(() => {
  resetWasmBridgeForTests();
});

// A sprite whose axis is its bottom-left corner: the layer's bottom edge is
// the screen y of its start.
const SPRITE = {
  group: 0,
  image: 0,
  width: 10,
  height: 10,
  axisX: 0,
  axisY: 10,
  palette: 0,
};

function defText(stageInfo: string[], camera: string[]): string {
  return [
    // stage v0.37 floors the camera of a stage with no mugenversion 1.0/1.1:
    // these cases measure the unfloored placement.
    "[Info]",
    "mugenversion = 1.1",
    "[StageInfo]",
    ...stageInfo,
    "[Camera]",
    ...camera,
    "[BGDef]",
    "spr = a.sff",
    "[BG near]",
    "type = normal",
    "spriteno = 0,0",
    "start = 0,0",
    "[BG far]",
    "type = normal",
    "spriteno = 0,0",
    "start = 0,100",
    "",
  ].join("\n");
}

const cases: { name: string; stageInfo: string[]; camera: string[] }[] = [
  {
    name: "a 320x240 stage with a ground, zoomout 0.5 and wide bounds",
    stageInfo: ["localcoord = 320,240", "zoffset = 200"],
    camera: [
      "boundleft = -100",
      "boundright = 300",
      "boundhigh = -60",
      "boundlow = 20",
      "zoomout = 0.5",
    ],
  },
  {
    name: "a 16:9 stage, whose aspect correction moves the ground",
    stageInfo: ["localcoord = 1280,720", "zoffset = 650"],
    camera: [
      "boundleft = -250",
      "boundright = 250",
      "boundhigh = -1200",
      "boundlow = 0",
      "zoomin = 0.8",
      "zoomout = 0.4",
    ],
  },
  {
    name: "a hires stage with a start zoom and a lowest camera below 0",
    stageInfo: ["localcoord = 640,480", "zoffset = 400", "hires = 1"],
    camera: [
      "boundleft = -200",
      "boundright = 200",
      "boundhigh = -144",
      "boundlow = 40",
      "startzoom = 0.83",
      "zoomout = 0.83",
    ],
  },
  {
    name: "a stage whose zoom keeps the bottom of the screen",
    stageInfo: ["localcoord = 320,240", "zoffset = 226"],
    camera: [
      "boundleft = -272",
      "boundright = 272",
      "boundhigh = -144",
      "boundlow = 10",
      "zoomanchor = 1",
    ],
  },
];

describe("overviewCamera, against the module's placement", () => {
  for (const c of cases) {
    it(`a delta-1 layer touching the bottom of the game window at the lowest camera touches the bottom of the overview: ${c.name}`, async () => {
      const loaded = await loadStage(
        new Uint8Array(
          new TextEncoder().encode(defText(c.stageInfo, c.camera)),
        ),
        testOptions,
      );
      if (!loaded.ok) throw new Error(loaded.error);
      const stage = loaded.stage;
      const localScale = GAME_VIEW.width / stage.bgDef.localCoordWidth;
      const game = gameWindowCamera(stage, 0);
      const lowestGame: BGCamera = {
        x: 0,
        y: stage.cameraBounds.low * localScale * game.zoom,
        zoom: game.zoom,
      };

      const opened = await openStage(stage, testOptions);
      if (!opened.ok) throw new Error(opened.error);
      const handle = opened.handle;
      const table = await setStageSprites(handle, [SPRITE], testOptions);
      if (!table.ok) throw new Error(table.error);

      async function bottoms(camera: BGCamera): Promise<[number, number]> {
        const drawn = await drawStage(
          handle,
          0,
          camera,
          GAME_VIEW,
          testOptions,
        );
        if (!drawn.ok) throw new Error(drawn.error);
        const [near, far] = drawn.layers.map((layer) => layer.placement);
        if (!near || !far) throw new Error("no placement");
        return [near.y + near.height, far.y + far.height];
      }

      // Screen y is linear in a layer's start: find the start that touches the
      // bottom of the game window, then see where it lands in the overview.
      const [gameNear, gameFar] = await bottoms(lowestGame);
      const gameSlope = (gameFar - gameNear) / 100;
      const start = (GAME_VIEW.height - gameNear) / gameSlope;
      const [overviewNear, overviewFar] = await bottoms(
        overviewCamera(stage, 0),
      );
      const overviewSlope = (overviewFar - overviewNear) / 100;

      await closeStage(handle, testOptions);

      expect(overviewNear + overviewSlope * start).toBeCloseTo(
        GAME_VIEW.height,
        6,
      );
    });
  }
});
