import { describe, expect, it, vi } from "vitest";
import type { BGCtrlDef } from "../wasm/types.ts";
import { buildTimeline } from "./timeline-view.ts";

function group(name: string, times: number[]): BGCtrlDef {
  return {
    name,
    ctrlIds: null,
    loopTime: 0,
    controllers: times.map((time) => ({
      type: "visible",
      ctrlIds: null,
      time,
    })),
  };
}

function build(
  options: { loop?: number | null; groups?: BGCtrlDef[] } = {},
  onSeek = vi.fn(),
) {
  const timeline = buildTimeline(
    {
      loop: options.loop === undefined ? 120 : options.loop,
      groups: options.groups ?? [],
      onSeek,
    },
    [],
  );
  const slider = timeline.element.querySelector("wuik-slider") as HTMLElement;
  const readout = timeline.element.querySelector(
    ".background-preview__timeline-readout",
  ) as HTMLElement;
  return { timeline, slider, readout, onSeek };
}

const key = (target: HTMLElement, name: string) => {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
};

describe("buildTimeline", () => {
  it("is a slider from tick 0 to the end of the loop, labelled, at tick 0", () => {
    const { slider } = build({ loop: 1370 });

    expect(slider.getAttribute("min")).toBe("0");
    expect(slider.getAttribute("max")).toBe("1370");
    expect(slider.getAttribute("step")).toBe("1");
    expect(slider.getAttribute("value")).toBe("0");
    expect(slider.getAttribute("label")).toBe("Timeline");
    expect(slider.hasAttribute("hide-readout")).toBe(true);
  });

  it("goes to the tick the pointer puts the slider at", () => {
    const { slider, onSeek } = build();

    slider.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value: 77 } }),
    );

    expect(onSeek).toHaveBeenCalledWith(77);
  });

  it("moves a second with Page Up and Down, to the ends with Home and End, and leaves the arrows to the slider", () => {
    const { timeline, slider, onSeek } = build({ loop: 1370 });
    timeline.setTick(100);

    const pageUp = key(slider, "PageUp");
    key(slider, "PageDown");
    key(slider, "Home");
    key(slider, "End");
    const arrow = key(slider, "ArrowRight");

    expect(onSeek.mock.calls.map((call) => call[0])).toEqual([
      160, 40, 0, 1370,
    ]);
    expect(pageUp.defaultPrevented).toBe(true);
    expect(arrow.defaultPrevented).toBe(false);
  });

  it("shows the tick and the time, and the loop's length, or that there is none", () => {
    const { timeline, readout } = build({ loop: 1370 });

    timeline.setTick(90);

    expect(readout.textContent).toBe(
      "Tick 90 · 1.50 s · Loop: 1370 ticks (22.83 s)",
    );
    timeline.setLoop(null);
    expect(readout.textContent).toBe("Tick 90 · 1.50 s · No loop");
  });

  it("puts the slider at the tick, wraps it into the loop and gives the minute as its range with no loop", () => {
    const { timeline, slider } = build({ loop: 120 });

    timeline.setTick(75);
    expect(slider.getAttribute("value")).toBe("75");
    timeline.setTick(130);
    // Past the loop it shows where in the loop the tick is: 130 is 10 into the second pass.
    expect(slider.getAttribute("value")).toBe("10");
    timeline.setTick(240);
    expect(slider.getAttribute("value")).toBe("120");
    timeline.setLoop(null);
    expect(slider.getAttribute("max")).toBe("3600");
    timeline.setTick(5000);
    expect(slider.getAttribute("value")).toBe("3600");
  });

  it("has no group list for a stage without controllers", () => {
    expect(build().timeline.element.querySelector("details")).toBeNull();
  });

  function unfold(element: HTMLElement): HTMLDetailsElement {
    const details = element.querySelector("details") as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    return details;
  }

  it("folds the controller groups by default, one lane a group with a mark at each tick", () => {
    const { timeline } = build({
      loop: 120,
      groups: [group("blink", [30, 90]), group("", [60])],
    });
    const details = timeline.element.querySelector(
      "details",
    ) as HTMLDetailsElement;

    expect(details.open).toBe(false);
    expect(details.querySelector("summary")?.textContent).toBe(
      "Controller groups (2)",
    );
    unfold(timeline.element);
    const lanes = details.querySelectorAll(".background-preview__lane");
    expect(lanes).toHaveLength(2);
    expect(lanes[0]?.getAttribute("aria-label")).toBe(
      "blink: controllers at ticks 30, 90",
    );
    expect(lanes[1]?.getAttribute("aria-label")).toBe(
      "(unnamed): controllers at ticks 60",
    );
    const marks = lanes[0]?.querySelectorAll<HTMLElement>(
      ".background-preview__mark",
    );
    expect(Array.from(marks ?? []).map((mark) => mark.style.left)).toEqual([
      "25%",
      "75%",
    ]);
  });

  it("keeps 50 groups in one scrolling list, folded", () => {
    const groups = Array.from({ length: 50 }, (_, i) => group(`g${i}`, [i]));
    const { timeline } = build({ loop: 120, groups });

    const details = timeline.element.querySelector(
      "details",
    ) as HTMLDetailsElement;
    expect(details.open).toBe(false);
    // Built when they are first asked for.
    expect(details.querySelector(".background-preview__lane")).toBeNull();
    unfold(timeline.element);
    const list = details.querySelector(".background-preview__lanes");
    expect(list?.querySelectorAll(".background-preview__lane")).toHaveLength(
      50,
    );
  });

  it("moves the marks when the range changes", () => {
    const { timeline } = build({ loop: 120, groups: [group("g", [30])] });
    unfold(timeline.element);

    timeline.setLoop(60);

    const mark = timeline.element.querySelector<HTMLElement>(
      ".background-preview__mark",
    );
    expect(mark?.style.left).toBe("50%");
  });
});
