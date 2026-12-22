// Draws a sprite onto a 2D canvas with the blend Ikemen GO gives its layer
// (src/render.go, `renderWithBlending`, @54d4148a). With A the sprite pixel's
// alpha, C its colour, B what is behind it, s = src / 255 and d = dst / 255
// (all 0 to 1), Ikemen GO renders in passes, each clamped to 0..1:
//
//   none, add  B * (1 - A * (1 - d)) + C * A * s     (d = 0, s = 1: source-over;
//                                                       d = 1, s = 1: B + C * A)
//   sub        max(0, B * (1 - A * (1 - d)) - C * A * s)
//   subadd     max(0, B - mean(C) * A * d) + C * A * s
//
// Canvas 2D has source-over, `lighter` (add) and `globalAlpha`, but no
// subtraction and no factor on what is behind. Each pass is made of those:
//  - B * (1 - A * k) is a black copy of the sprite drawn source-over at alpha k;
//  - + C * A * s is the sprite drawn `lighter` at alpha s;
//  - a subtraction is 1 - ((1 - B) + X): invert with `difference` and white,
//    draw X `lighter`, invert back. Inverting twice returns B exactly where
//    nothing was drawn, so the rectangle only has to cover the sprite.
// Each step stores 8-bit premultiplied colour: expect an error of one level
// per pass, two on a half-transparent edge (checked in
// tests/visual/blend-pixels.spec.ts, derivations in docs/blending.md).
//
// With mask -1 (`blend.masked` false) Ikemen GO forces the sprite's alpha to 1
// and keeps its colour premultiplied (src/shaders/sprite_lib.frag.glsl:126-133),
// so a pixel is drawn as C * A, opaque: palette index 0 as black.
// shortcut: for a paletted sprite the colour of index 0 is not in the pixels
// the module gives (it comes as (0,0,0,0)), so it is black here and the
// palette's own colour there; upgrade when the module also gives that colour.
import type { DrawCommand } from "./background-composition.ts";

type SpriteCommand = Extract<DrawCommand, { kind: "sprite" }>;

/** The pixels a pass draws: the sprite, its black silhouette, or its grey (channel mean). */
export type SpriteVariant = "color" | "black" | "gray";

/**
 * The RGBA bytes of one variant of a sprite. `masked` false is Ikemen GO's
 * mask -1: colour times alpha, alpha 255.
 */
export function buildVariantPixels(
  pixels: Uint8Array,
  variant: SpriteVariant,
  masked: boolean,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3] as number;
    let red = pixels[i] as number;
    let green = pixels[i + 1] as number;
    let blue = pixels[i + 2] as number;
    if (!masked) {
      red = Math.round((red * alpha) / 255);
      green = Math.round((green * alpha) / 255);
      blue = Math.round((blue * alpha) / 255);
    }
    const drawnAlpha = masked ? alpha : 255;
    if (variant === "color") {
      out[i] = red;
      out[i + 1] = green;
      out[i + 2] = blue;
    } else if (variant === "gray") {
      const mean = Math.round((red + green + blue) / 3);
      out[i] = mean;
      out[i + 1] = mean;
      out[i + 2] = mean;
    }
    out[i + 3] = drawnAlpha;
  }
  return out;
}

type CanvasFactory = () => HTMLCanvasElement;

const variantCache = new WeakMap<Uint8Array, Map<string, HTMLCanvasElement>>();

/** The sprite's variant as a canvas, built once per pixel buffer (a sprite is drawn every frame). */
function variantCanvas(
  command: SpriteCommand,
  variant: SpriteVariant,
  createCanvas: CanvasFactory,
): HTMLCanvasElement | null {
  const key = `${variant}:${command.blend.masked}`;
  let variants = variantCache.get(command.pixels);
  if (!variants) {
    variants = new Map();
    variantCache.set(command.pixels, variants);
  }
  const cached = variants.get(key);
  if (cached) return cached;

  const canvas = createCanvas();
  canvas.width = command.pixelWidth;
  canvas.height = command.pixelHeight;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const bytes = buildVariantPixels(
    command.pixels,
    variant,
    command.blend.masked,
  );
  context.putImageData(
    new ImageData(bytes, command.pixelWidth, command.pixelHeight),
    0,
    0,
  );
  variants.set(key, canvas);
  return canvas;
}

const defaultCreateCanvas: CanvasFactory = () =>
  document.createElement("canvas");

/**
 * Draws a resolved sprite command with its blend. The canvas behind must be
 * opaque for `sub` and `subadd` (they read what is behind).
 */
export function drawBlendedSprite(
  ctx: CanvasRenderingContext2D,
  command: SpriteCommand,
  createCanvas: CanvasFactory = defaultCreateCanvas,
): void {
  const { blend } = command;
  const src = blend.src / 255;
  const dst = blend.dst / 255;

  const draw = (
    variant: SpriteVariant,
    operation: GlobalCompositeOperation,
    alpha: number,
  ): void => {
    const canvas = variantCanvas(command, variant, createCanvas);
    if (!canvas) return;
    ctx.globalCompositeOperation = operation;
    ctx.globalAlpha = alpha;
    ctx.drawImage(canvas, command.x, command.y, command.width, command.height);
  };
  // Inverting a whole pixel rectangle that covers the sprite: B becomes 1 - B.
  const invert = (): void => {
    const left = Math.floor(command.x);
    const top = Math.floor(command.y);
    const right = Math.ceil(command.x + command.width);
    const bottom = Math.ceil(command.y + command.height);
    ctx.globalCompositeOperation = "difference";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";
    ctx.fillRect(left, top, right - left, bottom - top);
  };
  const subtract = (variant: SpriteVariant, alpha: number): void => {
    invert();
    draw(variant, "lighter", alpha);
    invert();
  };

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (blend.mode === "subadd") {
    if (dst > 0) subtract("gray", dst);
    if (src > 0) draw("color", "lighter", src);
  } else if (blend.mode === "sub") {
    if (src === 0 && dst === 1) {
      // Fully transparent: Ikemen GO draws nothing.
    } else {
      if (dst < 1) draw("black", "source-over", 1 - dst);
      if (src > 0) subtract("color", src);
    }
  } else if (src === 1 && dst === 0) {
    draw("color", "source-over", 1);
  } else if (src === 1 && dst === 1) {
    draw("color", "lighter", 1);
  } else if (src === 0 && dst === 1) {
    // Fully transparent: Ikemen GO draws nothing.
  } else {
    if (dst < 1) draw("black", "source-over", 1 - dst);
    if (src > 0) draw("color", "lighter", src);
  }
  ctx.restore();
}
