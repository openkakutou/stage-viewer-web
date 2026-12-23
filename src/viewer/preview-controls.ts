// The row of controls under the stage: play or pause, step, reset, and the
// choice between the game window and the overview. Builds the DOM and
// reports what the user asked for; the preview owns what each does.
import { t } from "../i18n/i18n.ts";
import type { ModelPreviewControl } from "./model-preview.ts";

export type ViewMode = "overview" | "game-window";

export interface TransportControls {
  element: HTMLElement;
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

  localeRefreshers.push(() => {
    play.textContent = playLabel();
    step.textContent = stepLabel();
    reset.textContent = resetLabel();
  });
  element.append(play, step, reset);

  return {
    element,
    showPlaying(next) {
      playing = next;
      play.textContent = playLabel();
      step.toggleAttribute("disabled", next);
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

/**
 * The controls of a model-only stage: play, step and reset the animations, and the
 * same overview / game window choice as a 2D stage, the game window being what
 * the game's camera shows at the round start.
 */
export function buildModelControls(
  control: ModelPreviewControl | undefined,
  localeRefreshers: Array<() => void>,
): HTMLElement {
  let playing = false;
  const controls = document.createElement("wuik-toolbar");
  controls.className = "background-preview__controls";

  const playPauseLabel = (): string =>
    playing ? t("background.pause", "Pause") : t("background.play", "Play");
  const stepLabel = (): string => t("background.step", "Step");
  const step = button(stepLabel);
  step.addEventListener("click", () => control?.step());
  const playPause = button(playPauseLabel);
  playPause.addEventListener("click", () => {
    playing = !playing;
    playPause.textContent = playPauseLabel();
    step.toggleAttribute("disabled", playing);
    control?.setPlaying(playing);
  });

  const resetLabel = (): string => t("background.reset", "Reset");
  const reset = button(resetLabel);
  reset.addEventListener("click", () => control?.reset());

  const viewModeSelect = buildViewModeSelect(
    "game-window",
    (next) => control?.setViewMode(next),
    localeRefreshers,
  );

  localeRefreshers.push(() => {
    playPause.textContent = playPauseLabel();
    step.textContent = stepLabel();
    reset.textContent = resetLabel();
  });

  controls.append(playPause, step, reset, viewModeSelect);
  return controls;
}
