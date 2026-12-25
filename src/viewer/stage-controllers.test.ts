import { afterEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import type { BGCtrl, BGCtrlDef, BGElement } from "../wasm/types.ts";
import { buildStageControllers } from "./stage-controllers.ts";

function controller(overrides: Partial<BGCtrl> = {}): BGCtrl {
  return { type: "velset", ctrlIds: null, time: 60, params: [], ...overrides };
}

function group(
  name: string,
  ctrlIds: number[] | null,
  controllers: BGCtrl[],
  loopTime = 0,
): BGCtrlDef {
  return { name, ctrlIds, loopTime, controllers };
}

const layers = [
  { name: "sky", id: 0 },
  { name: "cloud", id: 3 },
  { name: "bird", id: 4 },
] as BGElement[];

/** Unfolds the list, as a click on its summary does. */
function unfold(element: HTMLElement): void {
  const details = element.querySelector("details") as HTMLDetailsElement;
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
}

const texts = (element: HTMLElement, selector: string) =>
  [...element.querySelectorAll(selector)].map((found) =>
    found.querySelector("span")?.textContent?.trim(),
  );

describe("buildStageControllers", () => {
  afterEach(async () => {
    await (await initAppI18n()).changeLanguage("en");
  });

  it("lists every controller of the stage in the order of the file, with what it acts on, once unfolded", () => {
    const element = buildStageControllers({
      layers,
      groups: [
        group("wind", [3, 4], [controller(), controller({ ctrlIds: [4] })], 90),
        group("all", null, [controller({ type: "visible", time: 5 })]),
      ],
    });

    expect(element.querySelector("summary")?.textContent).toBe(
      "Every controller (3)",
    );
    expect(
      element.querySelectorAll("details .stage-controllers__item"),
    ).toHaveLength(0);
    unfold(element);

    expect(texts(element, "details .stage-controllers__item")).toEqual([
      "wind · velset · tick 60 · acts on cloud · id 3, bird · id 4",
      "wind · velset · tick 60 · acts on bird · id 4",
      "all · visible · tick 5 · acts on every layer",
    ]);
  });

  it("puts the controllers that act on no layer first, in sight, with why and their source", () => {
    const onSeeController = vi.fn();
    const element = buildStageControllers({
      layers,
      groups: [
        group("wind", [3], [controller()]),
        group("lost", [7, 8], [controller({ type: "posset" })]),
      ],
      onSeeController,
    });

    expect(element.querySelector(".stage-controllers__lost")?.textContent).toBe(
      "1 controller acts on no layer: no layer has its id.",
    );
    const lost = element.querySelectorAll(
      ".stage-controllers__lost-list .stage-controllers__item",
    );
    expect(lost).toHaveLength(1);
    expect(lost[0]?.textContent).toContain(
      "lost · posset · tick 60 · id 7, 8, no such layer",
    );
    lost[0]?.querySelector<HTMLElement>("wuik-button")?.click();
    expect(onSeeController).toHaveBeenCalledWith(1);
  });

  it("says a stage has no controller", () => {
    const element = buildStageControllers({ layers, groups: null });

    expect(element.textContent).toContain(
      "This stage has no background controller.",
    );
    expect(element.querySelector("details")).toBeNull();
  });

  it("names a few of many layers, and speaks French", async () => {
    await (await initAppI18n()).changeLanguage("fr");
    const many = Array.from(
      { length: 9 },
      (_, i) => ({ name: `n${i}`, id: i < 7 ? 5 : 0 }) as BGElement,
    );
    const element = buildStageControllers({
      layers: many,
      groups: [group("g", [5], [controller()])],
    });
    unfold(element);

    expect(texts(element, "details .stage-controllers__item")).toEqual([
      "g · velset · tick 60 · agit sur n0 · id 5, n1 · id 5, n2 · id 5, n3 · id 5 et 3 de plus",
    ]);
  });
});
