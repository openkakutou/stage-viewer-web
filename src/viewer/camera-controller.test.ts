import { describe, expect, it, vi } from "vitest";
import type { StageData } from "../wasm/types.ts";
import {
  bindCameraInput,
  createCameraController,
} from "./camera-controller.ts";

// Only the fields the camera reads. Localcoord 320 (a stage unit is a view
// pixel), bounds -100..300 across and -60..20 up and down, zoomout 0.5.
function stage(
  bgDef: Partial<StageData["bgDef"]> = {},
  bounds = { left: -100, right: 300, high: -60, low: 20 },
): StageData {
  return {
    cameraBounds: bounds,
    bgDef: {
      localCoordWidth: 320,
      localCoordHeight: 240,
      zoomOut: 0.5,
      zoomIn: 1,
      ...bgDef,
    },
  } as StageData;
}

describe("createCameraController", () => {
  it("opens on the game window at the zoom a round starts at, at the camera's start", () => {
    const controller = createCameraController(stage({ zoomIn: 0.8 }), vi.fn());

    expect(controller.viewMode()).toBe("game-window");
    expect(controller.camera()).toEqual({ x: 0, y: 0, zoom: 0.8 });
  });

  it("moves inside the bounds at the zoom and tells the host once per move", () => {
    const onChange = vi.fn();
    const controller = createCameraController(stage(), onChange);

    controller.moveTo({ x: 50, y: 10 });
    // y is in view pixels times the zoom, as the module takes it.
    expect(controller.camera()).toEqual({ x: 50, y: 10, zoom: 1 });
    controller.moveTo({ x: 9999, y: -9999 });
    // At zoom 1 with zoomout 0.5 the camera reaches 160 beyond the bounds each side.
    expect(controller.position()).toEqual({ x: 460, y: -60 });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("zooms out with the fighters' distance and draws the layers for that zoom", () => {
    const controller = createCameraController(stage(), vi.fn());

    // 320 / (300 + 100) = 0.8
    controller.setFightersDistance(300);
    expect(controller.camera().zoom).toBe(0.8);
    controller.setFightersDistance(1000);
    expect(controller.camera().zoom).toBe(0.5);
  });

  it("brings the camera back inside the narrower bounds when the zoom goes out", () => {
    const controller = createCameraController(stage(), vi.fn());
    controller.moveTo({ x: 460, y: 0 });

    // At zoom 0.5 the sideways bounds are -100..300 again.
    controller.setFightersDistance(1000);

    expect(controller.position().x).toBe(300);
  });

  it("goes back to the round start with reset: the camera at its start and the zoom of the round start", () => {
    const controller = createCameraController(stage({ zoomIn: 0.8 }), vi.fn());
    controller.moveTo({ x: 20, y: -5 });
    controller.setFightersDistance(1000);

    controller.reset();

    expect(controller.camera()).toEqual({ x: 0, y: 0, zoom: 0.8 });
    expect(controller.fightersDistance()).toBeNull();
  });

  it("does not move in the overview, which shows everything the camera can reach", () => {
    const onChange = vi.fn();
    const controller = createCameraController(stage(), onChange);
    controller.setViewMode("overview");
    onChange.mockClear();

    controller.moveTo({ x: 50, y: 10 });

    expect(controller.position()).toEqual({ x: 0, y: 0 });
    expect(controller.movable()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps where the camera was when the view goes to the overview and back", () => {
    const controller = createCameraController(stage(), vi.fn());
    controller.moveTo({ x: 50, y: 10 });

    controller.setViewMode("overview");
    controller.setViewMode("game-window");

    expect(controller.position()).toEqual({ x: 50, y: 10 });
  });

  it("has no zoom control when the stage does not zoom", () => {
    expect(
      createCameraController(
        stage({ zoomIn: 1, zoomOut: 1 }),
        vi.fn(),
      ).zoomEnabled(),
    ).toBe(false);
    expect(createCameraController(stage(), vi.fn()).zoomEnabled()).toBe(true);
  });
});

describe("bindCameraInput", () => {
  function bound(bgDef: Partial<StageData["bgDef"]> = {}) {
    const target = document.createElement("div");
    const pointer = document.createElement("canvas");
    target.append(pointer);
    pointer.getBoundingClientRect = () =>
      ({ width: 640, height: 480 }) as DOMRect;
    const controller = createCameraController(stage(bgDef), vi.fn());
    bindCameraInput(target, pointer, controller, 320);
    return { target, pointer, controller };
  }
  const key = (target: HTMLElement, name: string): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
  };
  const pointerEvent = (
    target: HTMLElement,
    type: string,
    clientX: number,
    clientY: number,
  ) => {
    target.dispatchEvent(new MouseEvent(type, { clientX, clientY }));
  };

  it("makes the stage a focus stop labelled with how to move it", () => {
    const { target } = bound();

    expect(target.tabIndex).toBe(0);
    expect(target.getAttribute("role")).toBe("group");
    expect(target.getAttribute("aria-label")).toBe(
      "Stage: drag it or use the arrow keys to move the camera",
    );
  });

  it("says a click chooses a layer when it does", () => {
    const target = document.createElement("div");
    bindCameraInput(
      target,
      target,
      createCameraController(stage(), vi.fn()),
      320,
      vi.fn(),
    );

    expect(target.getAttribute("aria-label")).toBe(
      "Stage: drag it or use the arrow keys to move the camera, click it to choose a layer",
    );
  });

  it("moves the camera 8 units with an arrow key and ignores other keys", () => {
    const { target, controller } = bound();

    const handled = key(target, "ArrowRight");
    const other = key(target, "a");

    expect(controller.position()).toEqual({ x: 8, y: 0 });
    expect(handled.defaultPrevented).toBe(true);
    expect(other.defaultPrevented).toBe(false);
  });

  it("does not move with the keys in the overview", () => {
    const { target, controller } = bound();
    controller.setViewMode("overview");

    key(target, "ArrowRight");

    expect(controller.position()).toEqual({ x: 0, y: 0 });
  });

  it("moves against a drag, sideways and up and down: the view is 640 pixels across, so 2 pixels a unit", () => {
    const { pointer, controller } = bound();

    pointerEvent(pointer, "pointerdown", 300, 200);
    pointerEvent(pointer, "pointermove", 280, 190);

    // 20 pixels left is 10 units right; 10 pixels up is 5 units down (zoom 1).
    expect(controller.position()).toEqual({ x: 10, y: 5 });
  });

  it("scales the vertical drag by the zoom, as the module takes y", () => {
    const { pointer, controller } = bound({ zoomIn: 0.8, zoomOut: 0.5 });

    pointerEvent(pointer, "pointerdown", 300, 200);
    pointerEvent(pointer, "pointermove", 300, 180);

    // 20 pixels up is 10 units at 2 pixels a unit, / zoom 0.8 = 12.5.
    expect(controller.position().y).toBeCloseTo(12.5, 6);
  });

  it("stops following the pointer once it is released", () => {
    const { pointer, controller } = bound();
    pointerEvent(pointer, "pointerdown", 300, 200);
    pointerEvent(pointer, "pointerup", 300, 200);

    pointerEvent(pointer, "pointermove", 100, 200);

    expect(controller.position()).toEqual({ x: 0, y: 0 });
  });
});
