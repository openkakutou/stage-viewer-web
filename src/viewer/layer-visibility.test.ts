import { describe, expect, it } from "vitest";
import {
  INITIAL_VISIBILITY,
  isLayerVisible,
  showAll,
  toggleHidden,
  toggleShowAlone,
} from "./layer-visibility.ts";

describe("layer visibility", () => {
  it("shows every layer at first", () => {
    expect(isLayerVisible(INITIAL_VISIBILITY, 0)).toBe(true);
    expect(isLayerVisible(INITIAL_VISIBILITY, 41)).toBe(true);
  });

  it("hides a layer, and shows it again on the next toggle, leaving the others alone", () => {
    const hidden = toggleHidden(INITIAL_VISIBILITY, 3);

    expect(isLayerVisible(hidden, 3)).toBe(false);
    expect(isLayerVisible(hidden, 2)).toBe(true);
    expect(isLayerVisible(toggleHidden(hidden, 3), 3)).toBe(true);
  });

  it("shows one layer alone: every other layer is hidden, whatever was hidden before", () => {
    const alone = toggleShowAlone(toggleHidden(INITIAL_VISIBILITY, 5), 5);

    expect(isLayerVisible(alone, 5)).toBe(true);
    expect(isLayerVisible(alone, 4)).toBe(false);
    expect(isLayerVisible(alone, 6)).toBe(false);
  });

  it("shows alone again the same layer to go back to what was hidden before", () => {
    const hidden = toggleHidden(INITIAL_VISIBILITY, 2);
    const back = toggleShowAlone(toggleShowAlone(hidden, 5), 5);

    expect(isLayerVisible(back, 2)).toBe(false);
    expect(isLayerVisible(back, 4)).toBe(true);
  });

  it("moves the 'alone' from one layer to another", () => {
    const moved = toggleShowAlone(toggleShowAlone(INITIAL_VISIBILITY, 1), 2);

    expect(isLayerVisible(moved, 2)).toBe(true);
    expect(isLayerVisible(moved, 1)).toBe(false);
  });

  it("showAll brings back every layer, hidden or not alone", () => {
    const state = toggleShowAlone(toggleHidden(INITIAL_VISIBILITY, 1), 2);

    const all = showAll();

    expect(isLayerVisible(all, 1)).toBe(true);
    expect(isLayerVisible(all, 9)).toBe(true);
    expect(isLayerVisible(state, 9)).toBe(false);
  });
});
