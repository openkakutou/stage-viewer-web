import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inLaterTask, inSlices } from "./page-tasks.ts";

describe("page tasks", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does the work in a later task, and not at all once cancelled", () => {
    const work = vi.fn();
    const cancelled = vi.fn();

    inLaterTask(work);
    inLaterTask(cancelled)();
    expect(work).not.toHaveBeenCalled();
    vi.runAllTimers();

    expect(work).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("does the first slice at once and one more each task, in order", () => {
    const done: number[] = [];

    inSlices([1, 2, 3, 4, 5], 2, (item) => done.push(item));

    expect(done).toEqual([1, 2]);
    vi.advanceTimersToNextTimer();
    expect(done).toEqual([1, 2, 3, 4]);
    vi.advanceTimersToNextTimer();
    expect(done).toEqual([1, 2, 3, 4, 5]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves the slices to come undone once cancelled", () => {
    const done: number[] = [];

    inSlices([1, 2, 3], 1, (item) => done.push(item))();
    vi.runAllTimers();

    expect(done).toEqual([1]);
  });
});
