// The timeline under the stage: a slider over the stage's ticks (the loop, or a
// minute), what tick it is and how long the loop is, and, folded, one lane for
// each controller group with a mark at every tick one of its controllers acts.
// Builds the DOM and reports where the user asked to go; the preview does the
// going.
import { t } from "../i18n/i18n.ts";
import type { BGCtrlDef } from "../wasm/types.ts";
import {
  TICKS_PER_SECOND,
  controllerMarks,
  timelineKeyTarget,
  timelineRange,
} from "./timeline.ts";

export interface TimelineOptions {
  /** The loop's length in ticks, or `null` for no loop. */
  loop: number | null;
  groups: readonly BGCtrlDef[];
  /** The user asked to go to this tick (pointer or key). */
  onSeek: (tick: number) => void;
}

export interface Timeline {
  element: HTMLElement;
  /** Shows the tick the stage is at. */
  setTick: (tick: number) => void;
  /** Changes the loop's length (a 3D model's is known once it has loaded). */
  setLoop: (loop: number | null) => void;
}

function seconds(ticks: number): string {
  return (ticks / TICKS_PER_SECOND).toFixed(2);
}

export function buildTimeline(
  options: TimelineOptions,
  localeRefreshers: Array<() => void>,
): Timeline {
  let loop = options.loop;
  let range = timelineRange(loop);
  let tick = 0;

  const element = document.createElement("div");
  element.className = "background-preview__timeline";

  const slider = document.createElement("wuik-slider");
  slider.className = "background-preview__timeline-slider";
  slider.setAttribute("min", "0");
  slider.setAttribute("step", "1");
  slider.setAttribute("max", String(range));
  slider.setAttribute("value", "0");
  // The readout under it says the tick, with its time and the loop.
  slider.setAttribute("hide-readout", "");

  const readout = document.createElement("p");
  readout.className = "background-preview__timeline-readout";

  element.append(slider, readout);

  slider.addEventListener("wuik-input", (event) => {
    const value = (event as CustomEvent<{ value: number }>).detail.value;
    options.onSeek(Number(value));
  });
  // The arrows are the slider's own (a tick each); the rest go through the
  // timeline's keys.
  slider.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key.startsWith("Arrow")) return;
    const target = timelineKeyTarget(key, tick, range);
    if (target === null) return;
    event.preventDefault();
    options.onSeek(target);
  });

  /** Where in the loop a tick is, for the slider: past the end, the pass's own position. */
  function sliderValue(): number {
    if (tick <= range) return tick;
    if (loop === null) return range;
    return ((tick - 1) % range) + 1;
  }

  function loopText(): string {
    if (loop === null) return t("timeline.noLoop", "No loop");
    return t("timeline.loop", "Loop: {{ticks}} ticks ({{seconds}} s)", {
      ticks: String(loop),
      seconds: seconds(loop),
    });
  }

  function showTick(): void {
    slider.setAttribute("value", String(sliderValue()));
    readout.textContent = [
      t("timeline.tick", "Tick {{tick}} · {{seconds}} s", {
        tick: String(tick),
        seconds: seconds(tick),
      }),
      loopText(),
    ].join(" · ");
  }

  const translate = (): void => {
    slider.setAttribute("label", t("timeline.label", "Timeline"));
    showTick();
  };

  // One lane for each controller group, folded, built when first unfolded: a
  // stage may have hundreds of marks nobody looks at.
  let laneMarks: Array<() => void> | null = null;
  if (options.groups.length > 0) {
    const details = document.createElement("details");
    details.className = "background-preview__timeline-groups";
    const summary = document.createElement("summary");
    const lanes = document.createElement("div");
    lanes.className = "background-preview__lanes";
    details.append(summary, lanes);
    element.appendChild(details);

    function buildLane(group: BGCtrlDef): () => void {
      const lane = document.createElement("div");
      lane.className = "background-preview__lane";
      const name = document.createElement("span");
      name.className = "background-preview__lane-name";
      const track = document.createElement("div");
      track.className = "background-preview__lane-track";
      track.setAttribute("aria-hidden", "true");
      lane.append(name, track);
      lanes.appendChild(lane);

      const showLane = (): void => {
        const label = group.name || t("background.unnamed", "(unnamed)");
        const ticks = controllerMarks(group, range);
        name.textContent = label;
        lane.setAttribute(
          "aria-label",
          t("timeline.lane", "{{name}}: controllers at ticks {{ticks}}", {
            name: label,
            ticks: ticks.join(", "),
          }),
        );
        track.replaceChildren(
          ...ticks.map((markTick) => {
            const mark = document.createElement("span");
            mark.className = "background-preview__mark";
            mark.style.left = `${(markTick / range) * 100}%`;
            return mark;
          }),
        );
      };
      return showLane;
    }
    details.addEventListener("toggle", () => {
      if (!details.open || laneMarks !== null) return;
      laneMarks = options.groups.map(buildLane);
      showLanes();
    });
    // The lanes scroll when there are many: a focus stop, so the keys scroll them.
    lanes.tabIndex = 0;
    lanes.setAttribute("role", "group");
    const showSummary = (): void => {
      const text = t("timeline.groups", "Controller groups ({{count}})", {
        count: String(options.groups.length),
      });
      summary.textContent = text;
      lanes.setAttribute("aria-label", text);
    };
    localeRefreshers.push(showSummary);
    showSummary();
  }

  function showLanes(): void {
    for (const showLane of laneMarks ?? []) showLane();
  }
  translate();
  localeRefreshers.push(() => {
    translate();
    showLanes();
  });

  return {
    element,
    setTick(next) {
      tick = Math.max(0, Math.floor(next));
      showTick();
    },
    setLoop(next) {
      loop = next;
      range = timelineRange(loop);
      slider.setAttribute("max", String(range));
      showLanes();
      showTick();
    },
  };
}
