// The timeline under the stage: what its range is, where a key takes it, and
// where the stage's controllers act. Pure: no DOM.
import type { BGAnimation, BGCtrlDef, StageData } from "../wasm/types.ts";

/** Ikemen GO steps a stage 60 times a second. */
export const TICKS_PER_SECOND = 60;
/** The range of the timeline of a stage with no loop: a minute of ticks. */
export const LONG_STAGE_TICKS = 3600;
/** How far Page Up and Page Down move: a second. */
const PAGE_TICKS = TICKS_PER_SECOND;

/**
 * The ticks one pass of an animation's loop takes: its frames from the loop
 * start on (the ones before play once). `null` when it has none or a frame
 * holds for ever (`time` -1).
 */
export function animationLoopTicks(animation: BGAnimation): number | null {
  const frames = animation.frames.slice(animation.loopStart);
  let total = 0;
  for (const frame of frames) {
    if (frame.time < 0) return null;
    total += frame.time;
  }
  if (total <= 0) return null;
  return total;
}

/**
 * The longest loop of the stage, in ticks: of its animations, of its
 * controller groups (`loopTime`) and, for a 3D stage, of its model
 * (`modelTicks`); `null` when nothing loops.
 */
export function stageLoopTicks(
  stage: StageData,
  modelTicks: number | null,
): number | null {
  let longest = 0;
  for (const animation of Object.values(stage.animations ?? {})) {
    longest = Math.max(longest, animationLoopTicks(animation) ?? 0);
  }
  for (const group of stage.bgCtrlDefs ?? []) {
    longest = Math.max(longest, group.loopTime);
  }
  longest = Math.max(longest, modelTicks ?? 0);
  if (longest <= 0) return null;
  return longest;
}

/** The last tick of the timeline: the loop, or a minute when the stage has none. */
export function timelineRange(loop: number | null): number {
  if (loop === null) return LONG_STAGE_TICKS;
  return loop;
}

/** Where a key takes the timeline from `tick`, held to 0 and `range`; `null` for a key that is not the timeline's. */
export function timelineKeyTarget(
  key: string,
  tick: number,
  range: number,
): number | null {
  let target: number;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      target = tick + 1;
      break;
    case "ArrowLeft":
    case "ArrowDown":
      target = tick - 1;
      break;
    case "PageUp":
      target = tick + PAGE_TICKS;
      break;
    case "PageDown":
      target = tick - PAGE_TICKS;
      break;
    case "Home":
      target = 0;
      break;
    case "End":
      target = range;
      break;
    default:
      return null;
  }
  return Math.min(Math.max(target, 0), range);
}

/** The ticks a group's controllers act at, sorted, each once, up to `range`. */
export function controllerMarks(group: BGCtrlDef, range: number): number[] {
  const ticks = new Set<number>();
  for (const controller of group.controllers ?? []) {
    if (controller.time >= 0 && controller.time <= range) {
      ticks.add(controller.time);
    }
  }
  return [...ticks].sort((a, b) => a - b);
}
