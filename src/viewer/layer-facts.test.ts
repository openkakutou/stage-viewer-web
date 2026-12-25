import { describe, expect, it, vi } from "vitest";
import type { BGCtrl, BGCtrlDef, BGElement } from "../wasm/types.ts";
import { controllersOf } from "./controllers.ts";
import { buildLayerFacts } from "./layer-facts.ts";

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
      "Follows another layer (positionlink)": "no",
      "Window that hides the rest (maskwindow)": "no",
      "Id for the controllers (id)": "3",
    });
  });

  it("names the layer a linked layer follows, and says its own delta is not read, as Ikemen GO takes the delta of the layer it follows", () => {
    const element = buildLayerFacts({
      layer: layer({ name: "shadow", positionLink: true }),
      linkedLayer: layer({ name: "floor" }),
      groups: null,
    });

    expect(facts(element)["Follows another layer (positionlink)"]).toBe(
      "floor",
    );
    expect(facts(element)["Moves with the camera (delta)"]).toBe(
      "not read: it moves with floor",
    );
  });

  it("says a linked layer that has no layer to follow follows none", () => {
    const element = buildLayerFacts({
      layer: layer({ positionLink: true }),
      linkedLayer: null,
      groups: null,
    });

    expect(facts(element)["Follows another layer (positionlink)"]).toBe(
      "yes, but no layer comes before it",
    );
  });

  it("gives the mask window as written, with how its corners count", () => {
    const element = buildLayerFacts({
      layer: layer({ maskWindow: [-50, 10, 50, 90] }),
      groups: null,
    });

    expect(facts(element)["Window that hides the rest (maskwindow)"]).toBe(
      "-50, 10 to 50, 90 (x from the middle of the view, the far corner left out)",
    );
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

  describe("the animation of an anim layer", () => {
    function animated(times: number[], onSeeAnimation = vi.fn()) {
      const element = buildLayerFacts({
        layer: layer({ type: "anim", actionNumber: 12 }),
        groups: null,
        animation: {
          frames: times.map((time) => ({
            sprite: { group: 0, image: 0 },
            time,
          })),
          loopStart: 0,
        },
        onSeeAnimation,
      });
      return { element, onSeeAnimation };
    }
    const said = (times: number[]) =>
      facts(animated(times).element)["Plays an animation (actionno)"];

    it("says how long its frames last, which is what makes it fast or slow", () => {
      expect(said([2, 2, 2])).toBe("12: 3 frames, 2 ticks each, 6 in all");
      expect(said([2, 5])).toBe("12: 2 frames, 2, 5 ticks, 7 in all");
      expect(said([4, 4, 4, 4, 4, 4, 9, 9])).toBe(
        "12: 8 frames, 4, 4, 4, 4, 4, 4… ticks, 42 in all",
      );
    });

    it("says the last frame stays when its time is -1", () => {
      expect(said([3, -1])).toBe("12: 2 frames, 3 ticks, then the last stays");
      expect(said([-1])).toBe("12: 1 frame, which stays");
    });

    it("shows the lines of its action", () => {
      const { element, onSeeAnimation } = animated([2, 2]);

      element
        .querySelector<HTMLElement>(".layer-facts__animation-source")
        ?.click();

      expect(onSeeAnimation).toHaveBeenCalledWith(12);
    });

    it("is not spoken of for another type, and is said missing when the stage has none", () => {
      expect(
        facts(buildLayerFacts({ layer: layer(), groups: null })),
      ).not.toHaveProperty("Plays an animation (actionno)");
      const missing = buildLayerFacts({
        layer: layer({ type: "anim", actionNumber: 12 }),
        groups: null,
      });
      expect(facts(missing)["Plays an animation (actionno)"]).toBe(
        "12: the stage has no such action",
      );
      expect(
        missing.querySelector(".layer-facts__animation-source"),
      ).toBeNull();
    });
  });

  describe("a wide layer where the camera sees the farthest", () => {
    async function said(reach: { left: number; right: number } | null) {
      const element = buildLayerFacts({
        layer: layer(),
        groups: null,
        reach: Promise.resolve(reach),
      });
      await Promise.resolve();
      return facts(element)["At the ends of the camera, zoomed out"];
    }

    it("covers the screen, or stops before an edge by so many pixels of its picture", async () => {
      expect(await said({ left: 0, right: 0 })).toBe("covers the screen");
      expect(await said({ left: 31, right: 0 })).toBe(
        "its picture is 31 px short on the left",
      );
      expect(await said({ left: 0, right: 40 })).toBe(
        "its picture is 40 px short on the right",
      );
      expect(await said({ left: 31, right: 40 })).toBe(
        "its picture is 31 px short on the left, 40 px on the right",
      );
    });

    it("is not spoken of for a layer that is not wide", async () => {
      expect(await said(null)).toBeUndefined();
    });
  });

  it("says no controller acts on it when none does", () => {
    const element = buildLayerFacts({ layer: layer(), groups: [] });

    expect(element.textContent).toContain("No controller acts on this layer.");
  });
});
