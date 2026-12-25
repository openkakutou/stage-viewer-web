import { describe, expect, it, vi } from "vitest";
import type { BGCtrl, BGCtrlDef, BGElement } from "../wasm/types.ts";
import { buildLayerFacts, controllersOf } from "./layer-facts.ts";

function layer(overrides: Partial<BGElement> = {}): BGElement {
  return {
    name: "cloud",
    type: "normal",
    id: 3,
    startX: 0,
    startY: 10,
    deltaX: 0.5,
    deltaY: 1,
    tileX: 0,
    tileY: 0,
    velocityX: 0,
    velocityY: 0,
    sinX: null,
    sinY: null,
    ...overrides,
  } as BGElement;
}

function controller(overrides: Partial<BGCtrl> = {}): BGCtrl {
  return { type: "velset", ctrlIds: null, time: 60, params: [], ...overrides };
}

function group(
  name: string,
  ctrlIds: number[] | null,
  controllers: BGCtrl[] | null,
): BGCtrlDef {
  return { name, ctrlIds, loopTime: 0, controllers };
}

describe("controllersOf", () => {
  it("gives the controllers whose list, or whose group's list, has the layer's id, with their place in the file", () => {
    const groups = [
      group("wind", [3], [controller(), controller({ ctrlIds: [4] })]),
      group("empty", null, null),
      group("rain", [4], [controller({ ctrlIds: [1, 3], type: "visible" })]),
    ];

    const found = controllersOf(groups, layer());

    expect(
      found.map(({ group, controller, order }) => [
        group.name,
        controller.type,
        order,
      ]),
    ).toEqual([
      ["wind", "velset", 0],
      ["rain", "visible", 2],
    ]);
  });

  it("takes an absent list, or -1 alone, for every layer, and any other negative id for none", () => {
    const groups = [
      group("all", null, [controller()]),
      group("all too", [-1], [controller()]),
      group("none", [-1, -3], [controller()]),
    ];

    const found = controllersOf(groups, layer({ id: undefined }));

    expect(found.map(({ group }) => group.name)).toEqual(["all", "all too"]);
  });

  it("gives none for a stage without controllers", () => {
    expect(controllersOf(null, layer())).toEqual([]);
  });
});

describe("buildLayerFacts", () => {
  function facts(element: HTMLElement): Record<string, string> {
    const terms = [...element.querySelectorAll("dt")];
    return Object.fromEntries(
      terms.map((term) => [
        term.textContent ?? "",
        term.nextElementSibling?.textContent ?? "",
      ]),
    );
  }

  it("says how the layer moves: with the camera, by itself, to and fro, under the keys of the .def", () => {
    const element = buildLayerFacts({
      layer: layer({
        velocityX: -1.5,
        sinY: { radius: 10, loopTime: 120, phase: 90 },
      }),
      groups: null,
    });

    expect(facts(element)).toEqual({
      "Moves with the camera (delta)": "0.5, 1",
      "Moves by itself, a tick (velocity)": "-1.5, 0",
      "Swings sideways (sin.x)": "no",
      "Swings up and down (sin.y)": "10 either way, every 120 ticks, from 90°",
      "Id for the controllers (id)": "3",
    });
  });

  it("says a layer with no velocity does not move by itself", () => {
    const element = buildLayerFacts({ layer: layer(), groups: null });

    expect(facts(element)["Moves by itself, a tick (velocity)"]).toBe("no");
  });

  it("lists the controllers that act on it, what they do and when, each with its source", () => {
    const onSeeController = vi.fn();
    const groups = [
      group("wind", [9], [controller()]),
      group(
        "storm",
        [3],
        [controller({ params: [{ key: "x", value: "2" }], time: 30 })],
      ),
    ];

    const element = buildLayerFacts({
      layer: layer(),
      groups,
      onSeeController,
    });

    const rows = element.querySelectorAll(".layer-facts__controller");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain("storm · velset · tick 30 · x = 2");
    rows[0]?.querySelector<HTMLElement>("wuik-button")?.click();
    expect(onSeeController).toHaveBeenCalledWith(1);
  });

  it("takes the time a controller writes as a list from its own key", () => {
    const element = buildLayerFacts({
      layer: layer(),
      groups: [
        group("", null, [
          controller({
            time: 0,
            params: [{ key: "time", value: "10, 20" }],
          }),
        ]),
      ],
    });

    expect(
      element.querySelector(".layer-facts__controller")?.textContent,
    ).toContain("(unnamed) · velset · tick 10, 20");
  });

  it("says no controller acts on it when none does", () => {
    const element = buildLayerFacts({ layer: layer(), groups: [] });

    expect(element.textContent).toContain("No controller acts on this layer.");
  });
});
