// Reads the pixel one layer has at a point of the preview's canvas, by drawing
// that layer alone, plain, on a canvas of one pixel: its tiles, its trapezoid
// and its clip are then the ones the preview draws. Needs a real 2D canvas, so
// it is verified in a real browser (`tests/visual/layer-picking.spec.ts`).
import { drawBlendedSprite } from "./blend-draw.ts";
import type { ReadSpritePixel } from "./layer-picking.ts";

export function createSpritePixelReader(): ReadSpritePixel {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  return (command, at) => {
    if (context === null) return null;
    const { placement } = command;
    const left = Math.floor(at.x);
    const top = Math.floor(at.y);
    context.clearRect(0, 0, 1, 1);
    drawBlendedSprite(context, {
      ...command,
      blend: { mode: "none", src: 255, dst: 0, masked: command.blend.masked },
      placement: {
        ...placement,
        x: placement.x - left,
        y: placement.y - top,
        bottomX: placement.bottomX - left,
        clipX: placement.clipX - left,
        clipY: placement.clipY - top,
      },
    });
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    return {
      red: red as number,
      green: green as number,
      blue: blue as number,
      alpha: alpha as number,
    };
  };
}
