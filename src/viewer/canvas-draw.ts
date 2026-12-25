// Draws the composed layers of the preview on its canvas. Needs a real 2D
// canvas, so it is verified in a real browser (the visual suite), never in a
// jsdom test; `getContext("2d")` returning `null` degrades to doing nothing.
import type { BGBlend } from "../wasm/types.ts";
import type { DrawCommand } from "./background-composition.ts";
import { drawBlendedSprite } from "./blend-draw.ts";

/** How a layer is drawn when nothing says otherwise (and over a 3D layer): opaque, palette index 0 transparent. */
const DEFAULT_BLEND: BGBlend = {
  mode: "none",
  src: 255,
  dst: 0,
  masked: true,
};

/**
 * With a 3D model behind the canvas, a blend has nothing of its own to read
 * (the model is another element, composited by the page), so the layer is
 * drawn source-over; its mask is kept.
 * shortcut: a blended layer over a 3D stage is drawn plain; upgrade when a
 * real 3D stage has one.
 */
function withoutBlendOver3dLayer(
  command: Extract<DrawCommand, { kind: "sprite" }>,
  hasModelLayer: boolean,
): Extract<DrawCommand, { kind: "sprite" }> {
  if (!hasModelLayer) return command;
  return {
    ...command,
    blend: { ...DEFAULT_BLEND, masked: command.blend.masked },
  };
}

/**
 * Draws every command in `plan` onto `canvas`, in order (back to front —
 * `plan` is already sorted by `buildDrawPlan`), then outlines the selected
 * element's bounds on top, if any. `getContext("2d")` returning `null` (a
 * real, if rare, browser condition, and this project's jsdom environment
 * under some configurations) degrades to doing nothing rather than
 * throwing.
 */
export function defaultDrawComposition(
  canvas: HTMLCanvasElement,
  plan: DrawCommand[],
  selectedElementIndex: number | null,
  hasModelLayer: boolean,
  backdrop: string,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  if (hasModelLayer) {
    // Backlog item 006: a 3D model layer is composited behind this canvas
    // — stay transparent instead of painting the usual opaque surface
    // fill, so it (or its own placeholder/error banner) shows through
    // wherever no 2D sprite covers a pixel.
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    // The game fills the view with the stage's colour before it draws a layer
    // (src/system.go:3706-3727), where a layer that does not cover it shows it.
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  for (const command of plan) {
    if (command.kind === "sprite") {
      drawBlendedSprite(ctx, withoutBlendOver3dLayer(command, hasModelLayer));
    } else {
      drawPlaceholder(ctx, command);
    }
  }

  const selected = plan.find((c) => c.elementIndex === selectedElementIndex);
  if (selected) drawSelectionOutline(ctx, selected);
}

function drawPlaceholder(
  ctx: CanvasRenderingContext2D,
  command: Extract<DrawCommand, { kind: "placeholder" }>,
): void {
  const danger =
    getComputedStyle(ctx.canvas)
      .getPropertyValue("--wuik-color-error")
      .trim() || "#c0392b";
  ctx.save();
  ctx.strokeStyle = danger;
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeRect(command.x, command.y, command.width, command.height);
  ctx.beginPath();
  ctx.moveTo(command.x, command.y);
  ctx.lineTo(command.x + command.width, command.y + command.height);
  ctx.moveTo(command.x + command.width, command.y);
  ctx.lineTo(command.x, command.y + command.height);
  ctx.stroke();
  ctx.restore();
}

function drawSelectionOutline(
  ctx: CanvasRenderingContext2D,
  command: DrawCommand,
): void {
  const accent =
    getComputedStyle(ctx.canvas)
      .getPropertyValue("--wuik-color-primary")
      .trim() || "#2d7dd2";
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.strokeRect(
    command.x - 1,
    command.y - 1,
    command.width + 2,
    command.height + 2,
  );
  ctx.restore();
}
