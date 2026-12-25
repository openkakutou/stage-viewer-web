import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDrawPacer } from "./draw-pacer.ts";

/** Frames that come when asked to, and a clock the draw advances by its cost. */
function setup(costMs: number) {
  let now = 1000;
  let frames: FrameRequestCallback[] = [];
  const draw = vi.fn(() => {
    now += costMs;
  });
  const pacer = createDrawPacer(draw, {
    requestAnimationFrame: (callback) => frames.push(callback),
    now: () => now,
  });
  return {
    draw,
    pacer,
    wait(ms: number) {
      now += ms;
      vi.advanceTimersByTime(ms);
      const due = frames;
      frames = [];
      for (const frame of due) frame(now);
    },
  };
}

describe("createDrawPacer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("draws the first arrival at the next frame", () => {
    const { draw, pacer, wait } = setup(5);

    pacer.request();
    expect(draw).not.toHaveBeenCalled();
    wait(0);

    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("answers a burst of arrivals with one draw", () => {
    const { draw, pacer, wait } = setup(5);
    pacer.request();
    pacer.request();
    pacer.request();
    wait(0);

    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("leaves a draw that costs much three times its cost before the next, so the page keeps answering", () => {
    const { draw, pacer, wait } = setup(200);
    pacer.request();
    wait(0);

    pacer.request();
    wait(500);
    expect(draw).toHaveBeenCalledTimes(1);
    wait(100);
    wait(0);

    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("draws nothing once cancelled", () => {
    const { draw, pacer, wait } = setup(5);
    pacer.request();
    pacer.cancel();
    wait(0);

    expect(draw).not.toHaveBeenCalled();
  });
});
