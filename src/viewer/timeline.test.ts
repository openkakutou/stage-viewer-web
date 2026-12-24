import { describe, expect, it } from "vitest";
import type { BGAnimation, BGCtrlDef, StageData } from "../wasm/types.ts";
import {
  LONG_STAGE_TICKS,
  animationLoopTicks,
  controllerMarks,
  stageLoopTicks,
  timelineKeyTarget,
  timelineRange,
} from "./timeline.ts";

function animation(times: number[], loopStart = 0): BGAnimation {
  return {
    frames: times.map((time) => ({ sprite: { group: 0, image: 0 }, time })),
    loopStart,
  };
}

function stage(
  animations: Record<string, BGAnimation> | null,
  bgCtrlDefs: Array<Partial<BGCtrlDef>> | null = null,
): StageData {
  return {
    animations,
    bgCtrlDefs: bgCtrlDefs?.map((group) => ({
      name: "",
      ctrlIds: null,
      loopTime: 0,
      controllers: null,
      ...group,
    })),
  } as unknown as StageData;
}

describe("animationLoopTicks", () => {
  it("is the sum of the frames' times: 10 + 20 + 30 ticks is 60", () => {
    expect(animationLoopTicks(animation([10, 20, 30]))).toBe(60);
  });

  it("leaves out the frames before the loop start, which play once: 20 + 30", () => {
    expect(animationLoopTicks(animation([10, 20, 30], 1))).toBe(50);
  });

  it("has no loop when a frame holds forever (time -1) or there is no frame", () => {
    expect(animationLoopTicks(animation([10, -1]))).toBeNull();
    expect(animationLoopTicks(animation([]))).toBeNull();
  });
});

describe("stageLoopTicks", () => {
  it("is the longest of the animations, the groups' loops and the model's", () => {
    const shown = stage({ "0": animation([30, 30]), "1": animation([50]) }, [
      { loopTime: 120 },
      { loopTime: 0 },
    ]);

    expect(stageLoopTicks(shown, null)).toBe(120);
    expect(stageLoopTicks(shown, 1370)).toBe(1370);
  });

  it("is null for a stage with nothing that loops", () => {
    expect(stageLoopTicks(stage(null), null)).toBeNull();
    expect(
      stageLoopTicks(stage({ "0": animation([5, -1]) }, []), null),
    ).toBeNull();
  });

  it("counts a model alone", () => {
    expect(stageLoopTicks(stage(null), 90)).toBe(90);
  });
});

describe("timelineRange", () => {
  it("is the loop, or a minute of ticks when there is none", () => {
    expect(timelineRange(120)).toBe(120);
    expect(timelineRange(null)).toBe(LONG_STAGE_TICKS);
    expect(LONG_STAGE_TICKS).toBe(3600);
  });
});

describe("timelineKeyTarget", () => {
  it("moves a tick with the arrows, a second (60 ticks) with Page Up and Down", () => {
    expect(timelineKeyTarget("ArrowRight", 100, 1370)).toBe(101);
    expect(timelineKeyTarget("ArrowLeft", 100, 1370)).toBe(99);
    expect(timelineKeyTarget("PageUp", 100, 1370)).toBe(160);
    expect(timelineKeyTarget("PageDown", 100, 1370)).toBe(40);
  });

  it("goes to the first tick with Home and the last with End", () => {
    expect(timelineKeyTarget("Home", 700, 1370)).toBe(0);
    expect(timelineKeyTarget("End", 700, 1370)).toBe(1370);
  });

  it("stays inside 0 and the range", () => {
    expect(timelineKeyTarget("ArrowLeft", 0, 1370)).toBe(0);
    expect(timelineKeyTarget("PageDown", 30, 1370)).toBe(0);
    expect(timelineKeyTarget("PageUp", 1350, 1370)).toBe(1370);
  });

  it("gives null for a key that is not the timeline's", () => {
    expect(timelineKeyTarget("a", 5, 100)).toBeNull();
  });
});

describe("controllerMarks", () => {
  it("lists the ticks controllers act at, sorted, each once, inside the range", () => {
    const group = {
      name: "g",
      ctrlIds: null,
      loopTime: 0,
      controllers: [
        { type: "visible", ctrlIds: null, time: 90 },
        { type: "posset", ctrlIds: null, time: 30 },
        { type: "anim", ctrlIds: null, time: 30 },
        { type: "visible", ctrlIds: null, time: 500 },
      ],
    } satisfies BGCtrlDef;

    expect(controllerMarks(group, 120)).toEqual([30, 90]);
  });

  it("is empty for a group without controllers", () => {
    expect(
      controllerMarks(
        { name: "g", ctrlIds: null, loopTime: 0, controllers: null },
        120,
      ),
    ).toEqual([]);
  });
});
