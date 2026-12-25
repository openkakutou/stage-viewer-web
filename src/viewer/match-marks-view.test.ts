import { describe, expect, it } from "vitest";
import { buildMatchMarksView } from "./match-marks-view.ts";
import type { MatchMarks } from "./match-marks.ts";

const marks: MatchMarks = {
  ground: 200,
  fighters: [90, 230],
  wallLeft: -90,
  wallRight: 410,
  sight: { left: -150, right: 470, top: -25, bottom: 240 },
  zoom: 1,
  written: { wallLeft: -250, wallRight: 250 },
  groundName: "Ground (zoffset 200)",
};

function pathOf(element: Element, name: string): string[] {
  return [...element.querySelectorAll(`.match-marks__line--${name}`)].map(
    (path) => path.getAttribute("d") ?? "",
  );
}

describe("buildMatchMarksView", () => {
  it("draws the ground across the view, a figure at each fighter's place and the bounds", () => {
    const view = buildMatchMarksView();

    view.show(marks);

    expect(pathOf(view.element, "ground")).toEqual(["M 0 200 H 320"]);
    expect(pathOf(view.element, "fighter").map((d) => d.slice(0, 8))).toEqual([
      "M 90 140",
      "M 230 14",
    ]);
    expect(pathOf(view.element, "wall")).toEqual([
      "M -90 0 V 240",
      "M 410 0 V 240",
    ]);
    expect(pathOf(view.element, "sight")).toHaveLength(1);
  });

  it("names the ground and the fighters where they are", () => {
    const view = buildMatchMarksView();

    view.show(marks);

    const labels = [
      ...view.element.querySelectorAll<HTMLElement>(".match-marks__label"),
    ];
    const names = labels.map((label) => label.textContent);
    expect(names).toContain("Ground (zoffset 200)");
    const first = labels[names.indexOf("P1")];
    // 90 of 320 across, a pixel above a figure 60 high on the ground at 200.
    expect(first?.style.left).toBe("28.125%");
    expect(Number.parseFloat(first?.style.top ?? "")).toBeCloseTo(57.92, 1);
  });

  it("names the ground above its line when there is no room under it", () => {
    const view = buildMatchMarksView();
    const groundLabel = () =>
      view.element.querySelector(".match-marks__label")?.className;

    view.show(marks);
    expect(groundLabel()).toContain("--below");
    view.show({ ...marks, ground: 232 });
    expect(groundLabel()).toContain("--left");
  });

  it("names a bound out of sight at the edge it is past, with an arrow", () => {
    const view = buildMatchMarksView();
    const bounds = () =>
      [...view.element.querySelectorAll<HTMLElement>(".match-marks__label")]
        .filter((label) => label.textContent?.includes("bound"))
        .map((label) => [label.textContent, label.style.left]);

    view.show(marks);
    expect(bounds()).toEqual([
      ["← Fighters' bound (-250)", "0.625%"],
      ["Fighters' bound (250) →", "99.375%"],
    ]);

    view.show({ ...marks, wallLeft: 32, wallRight: 288 });
    expect(bounds()).toEqual([
      ["Fighters' bound (-250)", "10.625%"],
      ["Fighters' bound (250)", "89.375%"],
    ]);
  });

  it("replaces what it showed before, and says what it is to a screen reader", () => {
    const view = buildMatchMarksView();
    view.show(marks);

    view.show({ ...marks, ground: 180 });

    expect(pathOf(view.element, "ground")).toEqual(["M 0 180 H 320"]);
    expect(view.element.getAttribute("role")).toBe("img");
    expect(view.element.getAttribute("aria-label")).toContain("ground line");
  });
});
