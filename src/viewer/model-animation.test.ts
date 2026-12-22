import { describe, expect, it } from "vitest";
import {
  type AnimationChannel,
  type AnimationData,
  AnimationPlayer,
  readAnimationExtras,
} from "./model-animation.ts";

function translation(
  times: number[],
  xs: number[],
  interpolation: AnimationChannel["interpolation"] = "LINEAR",
): AnimationChannel {
  return {
    node: 0,
    path: "translation",
    interpolation,
    times,
    size: 3,
    values: xs.flatMap((x) => [x, 0, 0]),
  };
}

function animation(
  channels: AnimationChannel[],
  extras: Partial<AnimationData> = {},
): AnimationData {
  return { channels, enabled: true, loopCount: -1, ...extras };
}

function playTicks(player: AnimationPlayer, ticks: number): void {
  for (let i = 0; i < ticks; i++) player.step();
}

describe("AnimationPlayer", () => {
  it("leaves the nodes as they are before the first step", () => {
    const player = new AnimationPlayer([
      animation([translation([0, 1], [0, 6])]),
    ]);
    expect(player.sample()).toEqual([]);
  });

  it("interpolates linearly: half a second in, half way between 0 and 6", () => {
    const player = new AnimationPlayer([
      animation([translation([0, 1], [0, 6])]),
    ]);
    playTicks(player, 30);
    expect(player.sample()[0]?.values[0]).toBeCloseTo(3, 4);
  });

  it("loops on its own length: 1.5 s into a 1 s animation is half a second in", () => {
    const player = new AnimationPlayer([
      animation([translation([0, 1], [0, 6])]),
    ]);
    playTicks(player, 90);
    expect(player.sample()[0]?.values[0]).toBeCloseTo(3, 4);
  });

  it("holds a STEP channel on the key it left until the next one", () => {
    const channel = translation([0, 1, 2], [0, 10, 20], "STEP");
    const player = new AnimationPlayer([animation([channel])]);
    playTicks(player, 30);
    expect(player.sample()[0]?.values[0]).toBe(0);
    playTicks(player, 60);
    expect(player.sample()[0]?.values[0]).toBe(10);
  });

  it("extrapolates the first two keys of a channel shorter than its animation, as Ikemen GO does", () => {
    const short = translation([0, 1], [0, 6]);
    const long = { ...translation([0, 2], [0, 0]), node: 1 };
    const player = new AnimationPlayer([animation([short, long])]);
    playTicks(player, 90);
    expect(player.sample()[0]?.values[0]).toBeCloseTo(9, 3);
  });

  it("takes the inverse, not the opposite, of a first rotation key whose dot with the second is negative", () => {
    const s = Math.SQRT1_2;
    const rotation: AnimationChannel = {
      node: 0,
      path: "rotation",
      interpolation: "LINEAR",
      times: [0, 1],
      size: 4,
      values: [s, 0, 0, s, 0, 0, 0, -1],
    };
    const player = new AnimationPlayer([animation([rotation])]);
    playTicks(player, 30);
    const [x, y, z, w] = player.sample()[0]?.values ?? [];
    expect(x).toBeCloseTo(-0.92388, 4);
    expect(y).toBeCloseTo(0, 6);
    expect(z).toBeCloseTo(0, 6);
    expect(w).toBeCloseTo(-0.38268, 4);
  });

  it("stops after loopCount loops and stays on the last key", () => {
    const player = new AnimationPlayer([
      animation([translation([0, 1], [0, 6])], { loopCount: 1 }),
    ]);
    playTicks(player, 150);
    expect(player.sample()[0]?.values[0]).toBeCloseTo(6, 4);
  });

  it("plays nothing for a disabled animation", () => {
    const player = new AnimationPlayer([
      animation([translation([0, 1], [0, 6])], { enabled: false }),
    ]);
    playTicks(player, 30);
    expect(player.sample()).toEqual([]);
  });

  it("starts again from the first step after a reset", () => {
    const player = new AnimationPlayer([
      animation([translation([0, 1], [0, 6])]),
    ]);
    playTicks(player, 45);
    player.reset();
    expect(player.sample()).toEqual([]);
    playTicks(player, 30);
    expect(player.sample()[0]?.values[0]).toBeCloseTo(3, 4);
  });
});

describe("readAnimationExtras", () => {
  it("enables every animation looping forever when it has no extras", () => {
    expect(readAnimationExtras(undefined)).toEqual({
      enabled: true,
      loopCount: -1,
    });
  });

  it("disables an animation whose enabled extra is the string 0 or false, only", () => {
    expect(readAnimationExtras({ enabled: "0" }).enabled).toBe(false);
    expect(readAnimationExtras({ enabled: "false" }).enabled).toBe(false);
    expect(readAnimationExtras({ enabled: false }).enabled).toBe(true);
  });

  it("reads the loop count", () => {
    expect(readAnimationExtras({ loopCount: 2 }).loopCount).toBe(2);
  });
});
