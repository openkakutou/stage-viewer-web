import { describe, expect, it } from "vitest";
import { buildStageLoading } from "./stage-loading.ts";

function parts(element: HTMLElement) {
  return {
    text: element.querySelector(".stage-loading__text")?.textContent,
    count: element.querySelector(".stage-loading__count")?.textContent,
    bar: element.querySelector("wuik-progress"),
  };
}

describe("buildStageLoading", () => {
  it("says the sheet is being read before the number of pictures is known, with a bar that has no value", () => {
    const { element } = buildStageLoading();

    expect(element.getAttribute("role")).toBe("status");
    expect(parts(element).text).toBe("Reading the sprite sheet…");
    expect(parts(element).count).toBe("");
    expect(parts(element).bar?.hasAttribute("value")).toBe(false);
  });

  it("counts the pictures in sight and in the bar", () => {
    const loading = buildStageLoading();

    loading.showProgress(12, 48);

    const { text, count, bar } = parts(loading.element);
    expect(text).toBe("Loading the pictures…");
    expect(count).toBe("12 of 48 pictures");
    expect(bar?.getAttribute("value")).toBe("12");
    expect(bar?.getAttribute("max")).toBe("48");
    expect(bar?.getAttribute("value-text")).toBe("12 of 48 pictures");
  });

  it("does not have the count read out at every picture: only the sentence is announced", () => {
    const { element, showProgress } = buildStageLoading();

    showProgress(1, 2);

    const count = element.querySelector(".stage-loading__count");
    expect(count?.getAttribute("aria-hidden")).toBe("true");
  });

  it("gives the middle of the stage to the picture once there is one", () => {
    const loading = buildStageLoading();

    loading.makeRoom();

    expect(loading.element.classList).toContain("stage-loading--aside");
  });
});
