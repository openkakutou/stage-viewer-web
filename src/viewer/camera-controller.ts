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
  /** The camera at its start, at the zoom of the round start. */
  reset(): void;
}

/** `onChange` is called after every change of the camera, so the host draws again. */
export function createCameraController(
  stage: StageData,
  onChange: () => void,
): CameraController {
  let mode: ViewMode = "game-window";
  let position: CameraPosition = { x: 0, y: 0 };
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
      position = { x: 0, y: 0 };
      distance = null;
      onChange();
    },
  };
}

function label(): string {
  return t(
    "background.stageLabel",
    "Stage: drag it or use the arrow keys to move the camera",
  );
}

/**
 * Makes `target` (the box of the stage) a focus stop that the arrow keys move
 * the camera in, and `pointer` (what the pointer lands on) draggable. The
 * camera goes against the drag, sideways and up and down. Returns what
 * re-translates the label.
 */
export function bindCameraInput(
  target: HTMLElement,
  pointer: HTMLElement,
  controller: CameraController,
  localCoordWidth: number,
): () => void {
  target.tabIndex = 0;
  target.setAttribute("role", "group");
  target.setAttribute("aria-label", label());

  target.addEventListener("keydown", (event) => {
    if (!controller.movable()) return;
    const step = arrowKeyStep(event.key);
    if (step === null) return;
    event.preventDefault();
    const at = controller.position();
    controller.moveTo({ x: at.x + step.x, y: at.y + step.y });
  });

  let drag: { x: number; y: number; from: CameraPosition } | null = null;
  pointer.addEventListener("pointerdown", (event) => {
    if (!controller.movable()) return;
    drag = {
      x: event.clientX,
      y: event.clientY,
      from: controller.position(),
    };
    const pointerId = (event as PointerEvent).pointerId;
    if (pointerId !== undefined) pointer.setPointerCapture?.(pointerId);
  });
  pointer.addEventListener("pointermove", (event) => {
    if (drag === null) return;
    const width = pointer.getBoundingClientRect().width;
    if (width <= 0) return;
    // Screen pixels to a stage unit: the view is GAME_VIEW.width pixels across
    // the stage, and a stage unit is `localScale` view pixels; y moves by the
    // zoom as well, as `moduleCamera` scales it.
    const localScale = GAME_VIEW.width / localCoordWidth;
    const screenPerUnit = (width / GAME_VIEW.width) * localScale;
    const zoom = controller.camera().zoom;
    controller.moveTo({
      x: drag.from.x - (event.clientX - drag.x) / screenPerUnit,
      y: drag.from.y - (event.clientY - drag.y) / (screenPerUnit * zoom),
    });
  });
  const endDrag = (): void => {
    drag = null;
  };
  pointer.addEventListener("pointerup", endDrag);
  pointer.addEventListener("pointercancel", endDrag);

  return () => target.setAttribute("aria-label", label());
}
