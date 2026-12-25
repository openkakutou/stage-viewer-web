// Which layer a click on the stage is for: the one seen there, the ones behind
// it on the next clicks at the same place. Pure: the pixel of a layer is read
// by `layer-pixel.ts`.
import type { BGBlend } from "../wasm/types.ts";
import type { DrawCommand } from "./background-composition.ts";

export interface Point {
  x: number;
  y: number;
}

/** A pixel of a sprite, 0 to 255 each. */
export interface SpritePixel {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

type SpriteCommand = Extract<DrawCommand, { kind: "sprite" }>;

/** The pixel a layer has at a point of the canvas, before its blend; `null` when it cannot be read. */
export type ReadSpritePixel = (
  command: SpriteCommand,
  at: Point,
) => SpritePixel | null;

/** The least a layer must change the picture, 0 to 1, to be what one points at: a haze one does not notice is chosen in the list. */
const NOTICED = 0.06;

/** From here a layer is the one looked at, and what is in front of it a haze or a glow over it. */
const SOLID = 0.5;

/** How far apart two clicks may be and still be on the same place, in pixels of the page. */
const SAME_PLACE = 4;

/** How much a pixel drawn with `blend` changes what is behind it, 0 to 1: what it hides, or the colour it adds or takes away. */
function strength(pixel: SpritePixel, blend: BGBlend): number {
  const alpha = pixel.alpha / 255;
  const colour = Math.max(pixel.red, pixel.green, pixel.blue) / 255;
  const source = blend.src / 255;
  const behind = blend.dst / 255;
  if (blend.mode === "subadd") return alpha * colour * Math.max(source, behind);
  return alpha * Math.max(1 - behind, colour * source);
}

function strengthAt(
  command: DrawCommand,
  at: Point,
  readPixel: ReadSpritePixel,
): number {
  if (command.kind === "placeholder") {
    const isInside =
      at.x >= command.x &&
      at.y >= command.y &&
      at.x < command.x + command.width &&
      at.y < command.y + command.height;
    return isInside ? 1 : 0;
  }
  const pixel = readPixel(command, at);
  if (pixel === null) return 0;
  return strength(pixel, command.blend);
}

export interface SeenLayer {
  index: number;
  isSolid: boolean;
}

/** The layers seen at a point of the canvas, the front one first. */
export function layersSeenAt(
  plan: readonly DrawCommand[],
  at: Point,
  readPixel: ReadSpritePixel,
): SeenLayer[] {
  const seen: SeenLayer[] = [];
  for (const command of plan) {
    const shown = strengthAt(command, at, readPixel);
    if (shown < NOTICED) continue;
    seen.push({ index: command.elementIndex, isSolid: shown >= SOLID });
  }
  return seen.reverse();
}

export interface PickedLayer {
  index: number;
  /** Its place among the layers there, 1 for the front one. */
  place: number;
  count: number;
}

export interface LayerPicker {
  /** The layer to choose for a click at `at` of the page, where `layers` are seen, `chosen` being the one chosen now. */
  pick(
    at: Point,
    layers: readonly SeenLayer[],
    chosen: number | null,
  ): PickedLayer | null;
}

export function createLayerPicker(): LayerPicker {
  let last: Point | null = null;

  return {
    pick(at, layers, chosen) {
      const isSamePlace =
        last !== null &&
        Math.abs(at.x - last.x) <= SAME_PLACE &&
        Math.abs(at.y - last.y) <= SAME_PLACE;
      last = at;
      if (layers.length === 0) return null;
      const chosenOrder = layers.findIndex(({ index }) => index === chosen);
      let order = Math.max(
        0,
        layers.findIndex(({ isSolid }) => isSolid),
      );
      if (isSamePlace && chosenOrder >= 0) {
        // The one behind the layer chosen, the front one after the last.
        order = (chosenOrder + 1) % layers.length;
      }
      const picked = layers[order] as SeenLayer;
      return {
        index: picked.index,
        place: order + 1,
        count: layers.length,
      };
    },
  };
}
