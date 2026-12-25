// The camera of the preview, one for every kind of stage: where the user has
// put it, at which view and at which zoom, and the mouse and keys that move
// it. A 2D stage's layers and a 3D stage's model and layers are all placed for
// `camera()`. The game window moves inside the camera's bounds at the current
// zoom; the overview shows everything the camera can reach, so nothing moves
// there (decision 004 of .ux).
import { t } from "../i18n/i18n.ts";
import type { BGCamera, StageData } from "../wasm/types.ts";
import { GAME_VIEW, overviewCamera } from "./background-camera.ts";
import {
  type CameraPosition,
  arrowKeyStep,
  cameraRange,
  clampCamera,
  moduleCamera,
} from "./camera-state.ts";
import {
  matchZoomEnabled,
  roundStartZoom,
  zoomAtDistance,
} from "./match-zoom.ts";
import { roundStartPosition } from "./round-start.ts";

export type ViewMode = "overview" | "game-window";

export interface CameraController {
  viewMode(): ViewMode;
  setViewMode(mode: ViewMode): void;
  /** The camera the layers and the model are placed for. */
  camera(): BGCamera;
  position(): CameraPosition;
  /** Whether the camera can be moved: in the game window only. */
  movable(): boolean;
  moveTo(next: CameraPosition): void;
  /** The distance of the two fighters, in view pixels; `null` is the round start. */
  fightersDistance(): number | null;
  setFightersDistance(distance: number | null): void;
  /** The zoom the game's camera has with the fighters at that distance, whatever the view. */
  matchZoom(): number;
  /** Whether the stage zooms with the fighters' distance at all. */
  zoomEnabled(): boolean;
  /** The camera where a round starts, at its zoom. */
  reset(): void;
}

/** `onChange` is called after every change of the camera, so the host draws again. */
export function createCameraController(
  stage: StageData,
  onChange: () => void,
): CameraController {
  let mode: ViewMode = "game-window";
  let position: CameraPosition = roundStartPosition(stage);
  let distance: number | null = null;

  function zoom(): number {
    if (distance === null) return roundStartZoom(stage);
    return zoomAtDistance(stage, distance);
  }

  function keepInside(): void {
    position = clampCamera(position, cameraRange(stage, zoom()));
  }

  return {
    viewMode: () => mode,
    setViewMode(next) {
      mode = next;
      onChange();
    },
    camera() {
      if (mode === "overview") return overviewCamera(stage, 0);
      return moduleCamera(stage, position, zoom());
    },
    position: () => position,
    movable: () => mode === "game-window",
    moveTo(next) {
      if (mode !== "game-window") return;
      position = clampCamera(next, cameraRange(stage, zoom()));
      onChange();
    },
    fightersDistance: () => distance,
    setFightersDistance(next) {
      distance = next;
      keepInside();
      onChange();
    },
    matchZoom: zoom,
    zoomEnabled: () => matchZoomEnabled(stage),
    reset() {
      position = roundStartPosition(stage);
      distance = null;
      onChange();
    },
  };
}

function label(isClickable: boolean): string {
  if (isClickable) {
    return t(
      "background.stageLabelClick",
      "Stage: drag it or use the arrow keys to move the camera, click it to choose a layer",
    );
  }
  return t(
    "background.stageLabel",
    "Stage: drag it or use the arrow keys to move the camera",
  );
}

/** How far the pointer goes, in pixels of the page, before a press is a drag and not a click. */
const DRAG_FROM = 4;

/**
 * Makes `target` (the box of the stage) a focus stop that the arrow keys move
 * the camera in, and `pointer` (what the pointer lands on) draggable. The
 * camera goes against the drag, sideways and up and down. A press that lets go
 * where it began is a click, reported to `onClick` in any view. Returns what
 * re-translates the label.
 */
export function bindCameraInput(
  target: HTMLElement,
  pointer: HTMLElement,
  controller: CameraController,
  localCoordWidth: number,
  onClick?: (event: MouseEvent) => void,
): () => void {
  const isClickable = onClick !== undefined;
  target.tabIndex = 0;
  target.setAttribute("role", "group");
  target.setAttribute("aria-label", label(isClickable));

  target.addEventListener("keydown", (event) => {
    if (!controller.movable()) return;
    const step = arrowKeyStep(event.key);
    if (step === null) return;
    event.preventDefault();
    const at = controller.position();
    controller.moveTo({ x: at.x + step.x, y: at.y + step.y });
  });

  let press: {
    x: number;
    y: number;
    from: CameraPosition;
    isDrag: boolean;
  } | null = null;
  pointer.addEventListener("pointerdown", (event) => {
    press = {
      x: event.clientX,
      y: event.clientY,
      from: controller.position(),
      isDrag: false,
    };
    const pointerId = (event as PointerEvent).pointerId;
    if (pointerId !== undefined) pointer.setPointerCapture?.(pointerId);
  });
  pointer.addEventListener("pointermove", (event) => {
    if (press === null) return;
    const right = event.clientX - press.x;
    const down = event.clientY - press.y;
    if (Math.hypot(right, down) >= DRAG_FROM) press.isDrag = true;
    if (!press.isDrag || !controller.movable()) return;
    const width = pointer.getBoundingClientRect().width;
    if (width <= 0) return;
    // Screen pixels to a stage unit: the view is GAME_VIEW.width pixels across
    // the stage, and a stage unit is `localScale` view pixels; y moves by the
    // zoom as well, as `moduleCamera` scales it.
    const localScale = GAME_VIEW.width / localCoordWidth;
    const screenPerUnit = (width / GAME_VIEW.width) * localScale;
    const zoom = controller.camera().zoom;
    controller.moveTo({
      x: press.from.x - right / screenPerUnit,
      y: press.from.y - down / (screenPerUnit * zoom),
    });
  });
  pointer.addEventListener("pointerup", (event) => {
    const isClick = press !== null && !press.isDrag;
    press = null;
    if (isClick && event.button === 0) onClick?.(event);
  });
  pointer.addEventListener("pointercancel", () => {
    press = null;
  });

  return () => target.setAttribute("aria-label", label(isClickable));
}
