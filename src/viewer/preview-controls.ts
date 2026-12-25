// The row of controls under the stage: play or pause, step, reset, and the
// choice between the game window and the overview. Builds the DOM and
// reports what the user asked for; the preview owns what each does.
import type { ShortcutManager } from "@openkakutou/web-ui-kit";
import { t } from "../i18n/i18n.ts";
import { formatShortcutTitle } from "../shortcuts/shortcut-label.ts";
import type { ViewMode } from "./camera-controller.ts";

export type { ViewMode };

export interface TransportControls {
  element: HTMLElement;
  /** Stops following the shortcut manager's changes (the manager outlives the preview). */
  dispose: () => void;
  /** Shows the play or pause label, and turns Step off while playing. */
  showPlaying: (playing: boolean) => void;
}

export interface TransportOptions {
  onTogglePlay: () => void;
  onStep: () => void;
  onReset: () => void;
}

function button(label: () => string): HTMLElement {
  const el = document.createElement("wuik-button");
  el.setAttribute("variant", "secondary");
  el.textContent = label();
  return el;
}

/**
 * Play or pause, step one tick and reset, as buttons of a toolbar. Reset puts
 * the playback back at tick 0 and the camera back at its start.
 */
export function buildTransportControls(
  options: TransportOptions,
  localeRefreshers: Array<() => void>,
  shortcuts?: ShortcutManager,
): TransportControls {
  let playing = false;
  const element = document.createElement("wuik-toolbar");
  element.className = "background-preview__controls";

  const playLabel = (): string =>
    playing ? t("background.pause", "Pause") : t("background.play", "Play");
  const stepLabel = (): string => t("background.step", "Step");
  const resetLabel = (): string => t("background.reset", "Reset");

  const play = button(playLabel);
  play.addEventListener("click", options.onTogglePlay);
  const step = button(stepLabel);
  step.addEventListener("click", options.onStep);
  const reset = button(resetLabel);
  reset.addEventListener("click", options.onReset);

  // Each button says its key: a tooltip and `aria-keyshortcuts`, live.
  const showKeys = (): void => {
    if (shortcuts === undefined) return;
    const keyed: Array<[HTMLElement, string, string]> = [
      [play, "play-pause", playLabel()],
      [step, "step", stepLabel()],
      [reset, "reset", resetLabel()],
    ];
    for (const [button, actionId, label] of keyed) {
      const key = shortcuts.getBinding(actionId);
      button.title = formatShortcutTitle(label, key);
      if (key === undefined) {
        button.removeAttribute("aria-keyshortcuts");
      } else {
        button.setAttribute("aria-keyshortcuts", key);
      }
    }
  };
  showKeys();
  shortcuts?.addEventListener("change", showKeys);

  localeRefreshers.push(() => {
    play.textContent = playLabel();
    step.textContent = stepLabel();
    reset.textContent = resetLabel();
    showKeys();
  });
  element.append(play, step, reset);

  return {
    element,
    dispose: () => shortcuts?.removeEventListener("change", showKeys),
    showPlaying(next) {
      playing = next;
      play.textContent = playLabel();
      step.toggleAttribute("disabled", next);
      showKeys();
    },
  };
}

/** The overview / game window choice: a labelled `<wuik-select>`, re-translated in place on a locale change. */
export function buildViewModeSelect(
  initial: ViewMode,
  onChange: (next: ViewMode) => void,
  localeRefreshers: Array<() => void>,
): HTMLElement {
  const select = document.createElement("wuik-select");
  select.className = "background-preview__view-mode";
  select.setAttribute("value", initial);
  select.setAttribute("label", t("background.viewModeLabel", "View"));

  const overview = document.createElement("option");
  overview.value = "overview";
  overview.textContent = t("background.viewModeOverview", "Overview");
  const gameWindow = document.createElement("option");
  gameWindow.value = "game-window";
  gameWindow.textContent = t("background.viewModeGameWindow", "Game window");
  select.append(overview, gameWindow);

  select.addEventListener("wuik-change", (event) => {
    const next = (event as CustomEvent<{ value: string }>).detail.value;
    if (next === "overview" || next === "game-window") onChange(next);
  });
  localeRefreshers.push(() => {
    select.setAttribute("label", t("background.viewModeLabel", "View"));
    overview.textContent = t("background.viewModeOverview", "Overview");
    gameWindow.textContent = t("background.viewModeGameWindow", "Game window");
  });
  return select;
}

/** The playback speeds, as the clock's multiplier: a quarter, a half, normal, double. */
export const SPEEDS = [0.25, 0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];

const SPEED_TEXT: Record<Speed, string> = {
  0.25: "¼×",
  0.5: "½×",
  1: "1×",
  2: "2×",
};

/** The playback speed: a labelled `<wuik-select>` of the four speeds, re-translated in place on a locale change. */
export function buildSpeedSelect(
  initial: Speed,
  onChange: (next: Speed) => void,
  localeRefreshers: Array<() => void>,
): HTMLElement {
  const select = document.createElement("wuik-select");
  select.className = "background-preview__speed";
  select.setAttribute("value", String(initial));
  select.setAttribute("label", t("background.speedLabel", "Speed"));
  for (const speed of SPEEDS) {
    const option = document.createElement("option");
    option.value = String(speed);
    option.textContent = SPEED_TEXT[speed];
    select.appendChild(option);
  }
  select.addEventListener("wuik-change", (event) => {
    const next = Number((event as CustomEvent<{ value: string }>).detail.value);
    const speed = SPEEDS.find((candidate) => candidate === next);
    if (speed !== undefined) onChange(speed);
  });
  localeRefreshers.push(() => {
    select.setAttribute("label", t("background.speedLabel", "Speed"));
  });
  return select;
}

/** The slider's steps from close (0) to far (`DISTANCE_STEPS`): fine enough that the round start's 140 pixels read as 140. */
export const DISTANCE_STEPS = 1000;

export interface DistanceControl {
  element: HTMLElement;
  /** Puts the thumb at `step` (0 close, `DISTANCE_STEPS` far) without telling anyone. */
  setStep: (step: number) => void;
  /** Shows the control, or hides it where it does nothing (the overview). */
  setVisible: (visible: boolean) => void;
}

/**
 * The distance between the two fighters, from close to far: the camera of the
 * game window zooms out as they go apart. A labelled `<wuik-slider>` whose
 * readout names the two ends and gives the distance between, re-translated
 * in place on a locale change.
 */
export function buildDistanceControl(
  initialStep: number,
  distanceOfStep: (step: number) => number,
  onChange: (step: number) => void,
  localeRefreshers: Array<() => void>,
): DistanceControl {
  const element = document.createElement("div");
  element.className = "background-preview__distance";
  const caption = document.createElement("span");
  caption.className = "background-preview__distance-caption";
  const slider = document.createElement("wuik-slider");
  slider.setAttribute("min", "0");
  slider.setAttribute("max", String(DISTANCE_STEPS));
  slider.setAttribute("step", "1");
  slider.setAttribute("value", String(initialStep));

  element.append(caption, slider);

  const translate = (): void => {
    const label = t("background.distanceLabel", "Fighters' distance");
    caption.textContent = label;
    slider.setAttribute("label", label);
  };
  // The kit's readout (also the slider's spoken value): the two ends by name,
  // the distance between in view pixels. Read at each change, so a language
  // switch shows at the next move.
  slider.formatValue = (step: number): string => {
    if (step <= 0) return t("background.distanceClose", "Close");
    if (step >= DISTANCE_STEPS) return t("background.distanceFar", "Far");
    return t("background.distancePixels", "{{distance}} px", {
      distance: String(Math.round(distanceOfStep(step))),
    });
  };
  translate();
  localeRefreshers.push(translate);

  slider.addEventListener("wuik-input", (event) => {
    const value = (event as CustomEvent<{ value: number }>).detail.value;
    onChange(Number(value));
  });

  return {
    element,
    setStep(step) {
      slider.setAttribute("value", String(step));
    },
    setVisible(visible) {
      element.hidden = !visible;
    },
  };
}

/** The switch that shows where a match stands on the stage: the ground, the fighters, the bounds. */
export function buildMarksSwitch(
  onChange: (shown: boolean) => void,
  localeRefreshers: Array<() => void>,
): HTMLElement {
  const control = document.createElement("wuik-switch");
  control.className = "background-preview__marks";
  const translate = (): void => {
    control.setAttribute(
      "label",
      t("marks.switch", "Ground, fighters and bounds"),
    );
  };
  translate();
  localeRefreshers.push(translate);
  control.addEventListener("wuik-change", () => onChange(control.checked));
  return control;
}

/** What the marks show that the .def writes. */
export type MarkedSetting = "ground" | "walls" | "camera";

/** The sources of the marks: a button for each setting they are drawn from. */
export function buildMarksSources(
  onSee: (setting: MarkedSetting) => void,
  localeRefreshers: Array<() => void>,
): HTMLElement {
  const element = document.createElement("div");
  element.className = "background-preview__marks-sources";
  element.setAttribute("role", "group");
  const caption = document.createElement("span");
  element.appendChild(caption);
  const names: [MarkedSetting, () => string][] = [
    ["ground", () => t("marks.sourceGround", "Ground")],
    ["walls", () => t("marks.sourceWalls", "Fighters")],
    ["camera", () => t("marks.sourceCamera", "Camera")],
  ];
  const buttons = names.map(([setting, name]) => {
    const source = button(name);
    source.addEventListener("click", () => onSee(setting));
    element.appendChild(source);
    return { source, name };
  });
  const translate = (): void => {
    const heading = t("marks.sources", "See the source of");
    caption.textContent = heading;
    element.setAttribute("aria-label", heading);
    for (const { source, name } of buttons) {
      source.textContent = name();
      source.setAttribute(
        "aria-label",
        t("marks.sourceOf", "{{name}}: see the source", { name: name() }),
      );
    }
  };
  translate();
  localeRefreshers.push(translate);
  return element;
}
