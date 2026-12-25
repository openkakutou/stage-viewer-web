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
//
// Where the sprite goes is the module's `BGPlacement` (canvas pixels): copies
// (tiles) of a quad whose top and bottom edges may differ in width and offset (a
// parallax layer), possibly mirrored, cut to a clip rectangle. A rectangle is one
// `drawImage`; a quad whose edges only slide (a shear) is one `drawImage` under a
// skew transform, exact; a quad whose edges differ in width (a trapezoid) is cut
// into horizontal bands 1 view pixel high, each drawn as a rectangle at the
// width and offset of its middle (see `paintCopy`). Ikemen GO gives every
// pixel row its own width; a band is within half of one band's change of it.
// Copies and bands wholly outside the canvas or the clip window are not painted.
// A tiled rectangle layer (many copies edge to edge or with a gap) is one fill
// of a repeated pattern, with the same pixels as drawing the copies one by one.
// shortcut: for a paletted sprite the colour of index 0 is not in the pixels
// the module gives (it comes as (0,0,0,0)), so it is black here and the
// palette's own colour there; upgrade when the module also gives that colour.
import type { SpriteImage } from "../wasm/sheet-decoder.ts";
import type { BGPlacement } from "../wasm/types.ts";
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
  if (variant === "color" && masked) {
    // The sprite as it is: a view of its bytes, not a copy of millions of them.
    return new Uint8ClampedArray(
      pixels.buffer as ArrayBuffer,
      pixels.byteOffset,
      pixels.length,
    );
  }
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

/** What a pass draws from: the sprite's own bitmap, or a canvas holding one variant of it. */
export type SpriteSurface = HTMLCanvasElement | ImageBitmap;

const variantCache = new WeakMap<SpriteImage, Map<string, HTMLCanvasElement>>();

/**
 * Draws a variant of a sprite's bitmap on `context` with the canvas's own
 * operations, which read no pixel: only the grey one, which none can do, takes
 * the pixels back.
 */
function drawBitmapVariant(
  context: CanvasRenderingContext2D,
  command: SpriteCommand,
  bitmap: ImageBitmap,
  variant: SpriteVariant,
): void {
  const { pixelWidth: width, pixelHeight: height, blend } = command;
  context.fillStyle = "#000";
  if (variant === "black") {
    if (blend.masked) {
      context.drawImage(bitmap, 0, 0);
      context.globalCompositeOperation = "source-in";
    }
    context.fillRect(0, 0, width, height);
    return;
  }
  // Over black, a colour is itself times its alpha, and opaque.
  if (!blend.masked) context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  if (variant === "color") return;
  const { data } = context.getImageData(0, 0, width, height);
  const gray = buildVariantPixels(
    new Uint8Array(data.buffer),
    "gray",
    blend.masked,
  );
  context.putImageData(new ImageData(gray, width, height), 0, 0);
}

/** What a pass draws: the sprite's bitmap as it is, or the variant as a canvas, built once per sprite (a sprite is drawn every frame). */
function variantSurface(
  command: SpriteCommand,
  variant: SpriteVariant,
  createCanvas: CanvasFactory,
): SpriteSurface | null {
  const { image, blend, pixelWidth: width, pixelHeight: height } = command;
  const isBitmap = !(image instanceof Uint8Array);
  if (isBitmap && variant === "color" && blend.masked) return image;

  const key = `${variant}:${blend.masked}`;
  let variants = variantCache.get(image);
  if (!variants) {
    variants = new Map();
    variantCache.set(image, variants);
  }
  const cached = variants.get(key);
  if (cached) return cached;

  const made = newCanvas(width, height, createCanvas);
  if (made === null) return null;
  if (isBitmap) {
    drawBitmapVariant(made.context, command, image, variant);
  } else {
    const bytes = buildVariantPixels(image, variant, blend.masked);
    made.context.putImageData(new ImageData(bytes, width, height), 0, 0);
  }
  variants.set(key, made.canvas);
  return made.canvas;
}

const defaultCreateCanvas: CanvasFactory = () =>
  document.createElement("canvas");

/** Tolerance, in canvas pixels, under which two edges count as equal. */
const SAME_EDGE = 0.01;

/** A trapezoid is cut into bands this many view pixels high (times the canvas factor in canvas pixels): the game's native build cuts it into rows of 2 view pixels, which shows as steps in a sky seen from afar. */
const TRAPEZOID_VIEW_ROW = 1;

/** The most a band's edges may move from the next band's, in canvas pixels, before the band is cut finer. */
const MAX_STEP = 0.5;

/** A rectangle of the canvas (canvas pixels): what is worth painting. */
export interface Visible {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PaintOptions {
  /** Makes the canvases a pattern is built from. Defaults to `document.createElement("canvas")`. */
  createCanvas?: CanvasFactory;
  /** Canvas pixels one band of a trapezoid is high; 1 when absent. */
  bandHeight?: number;
  /** Copies and bands that fall wholly outside it are not painted. */
  visible?: Visible;
}

/** Whether the box spanned by the x and y values touches `visible`. */
function touches(
  xs: readonly number[],
  ys: readonly number[],
  visible: Visible | undefined,
): boolean {
  if (visible === undefined) return true;
  return (
    Math.max(...xs) > visible.left &&
    Math.min(...xs) < visible.right &&
    Math.max(...ys) > visible.top &&
    Math.min(...ys) < visible.bottom
  );
}

/**
 * Paints one copy of the sprite `image` (`sw` by `sh` pixels) on a quad whose
 * top edge starts at `left` and is `width` wide at `top`, `height` high, and
 * whose bottom edge starts at `bottomLeft` and is `bottomWidth` wide. A negative
 * width or height mirrors the sprite. The canvas transform is the identity
 * before and after.
 */
export function paintCopy(
  ctx: CanvasRenderingContext2D,
  image: SpriteSurface,
  sw: number,
  sh: number,
  quad: {
    left: number;
    top: number;
    width: number;
    height: number;
    bottomLeft: number;
    bottomWidth: number;
  },
  options: PaintOptions = {},
): void {
  const { left, top, width, height, bottomLeft, bottomWidth } = quad;
  const { visible } = options;
  const bandHeight = options.bandHeight ?? 1;
  const copyXs = [left, left + width, bottomLeft, bottomLeft + bottomWidth];
  if (!touches(copyXs, [top, top + height], visible)) return;
  const sameWidth = Math.abs(bottomWidth - width) < SAME_EDGE;
  if (sameWidth) {
    // A rectangle, or a parallelogram when the bottom edge is shifted.
    const shear = (bottomLeft - left) / sh;
    ctx.setTransform(width / sw, 0, shear, height / sh, left, top);
    ctx.drawImage(image, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }
  // As many bands as the edges drift by whole half pixels, so that no step
  // shows, and at least one band per `bandHeight`; never more than a row each.
  const drift = Math.max(
    Math.abs(bottomLeft - left),
    Math.abs(bottomLeft + bottomWidth - (left + width)),
  );
  const bands = Math.max(
    1,
    Math.min(
      sh,
      Math.ceil(Math.abs(height)),
      Math.max(
        Math.ceil(Math.abs(height) / bandHeight),
        Math.ceil(drift / MAX_STEP),
      ),
    ),
  );
  for (let band = 0; band < bands; band++) {
    const from = band / bands;
    const to = (band + 1) / bands;
    const middle = (from + to) / 2;
    const rowFrom = Math.round(from * sh);
    const rows = Math.max(1, Math.round(to * sh) - rowFrom);
    const bandLeft = left + middle * (bottomLeft - left);
    const bandWidth = width + middle * (bottomWidth - width);
    const bandTop = top + from * height;
    const bandHeightDrawn = (to - from) * height;
    if (
      !touches(
        [bandLeft, bandLeft + bandWidth],
        [bandTop, bandTop + bandHeightDrawn],
        visible,
      )
    ) {
      continue;
    }
    ctx.setTransform(
      bandWidth / sw,
      0,
      0,
      bandHeightDrawn / rows,
      bandLeft,
      bandTop,
    );
    ctx.drawImage(image, 0, rowFrom, sw, rows, 0, 0, sw, rows);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** How many copies of a period a block of pre-drawn copies may hold, per axis, and how many pixels it may cover. */
const MAX_PERIOD_COPIES = 64;
const MAX_BLOCK_PIXELS = 1 << 20;

/** The sprite and the gap after it, at the sprite's own resolution, when the copies are not edge to edge. */
const paddedTiles = new WeakMap<
  SpriteSurface,
  { width: number; height: number; tile: HTMLCanvasElement | null }
>();

/** A block of pre-drawn copies that repeats exactly: what a pattern is made of when the scale or the origin is fractional. */
const drawnBlocks = new WeakMap<
  SpriteSurface,
  { key: string; block: HTMLCanvasElement | null }
>();

/** Whether `value` is a whole number, up to the rounding of the module's arithmetic. */
function isWhole(value: number): boolean {
  return Math.abs(value - Math.round(value)) < 1e-6;
}

/** The smallest number of copies, up to `MAX_PERIOD_COPIES`, whose steps add up to a whole number of pixels, or 0. */
function wholePeriod(step: number): number {
  for (let copies = 1; copies <= MAX_PERIOD_COPIES; copies++) {
    if (isWhole(copies * step)) return copies;
  }
  return 0;
}

function newCanvas(
  width: number,
  height: number,
  createCanvas: CanvasFactory,
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  const canvas = createCanvas();
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  return { canvas, context };
}

/**
 * The pattern source for a layer whose scale and origin are whole numbers: the
 * sprite itself, or the sprite and its gap at the sprite's own resolution.
 */
function spriteTile(
  image: SpriteSurface,
  sw: number,
  sh: number,
  padWidth: number,
  padHeight: number,
  createCanvas: CanvasFactory,
): SpriteSurface | null {
  if (padWidth === sw && padHeight === sh) return image;
  const cached = paddedTiles.get(image);
  if (
    cached !== undefined &&
    cached.width === padWidth &&
    cached.height === padHeight
  ) {
    return cached.tile;
  }
  const made = newCanvas(padWidth, padHeight, createCanvas);
  made?.context.drawImage(image, 0, 0);
  paddedTiles.set(image, {
    width: padWidth,
    height: padHeight,
    tile: made?.canvas ?? null,
  });
  return made?.canvas ?? null;
}

/**
 * The pattern source for a layer whose scale or origin is fractional: a block
 * of copies drawn one by one (so each pixel is what drawing every copy gives),
 * as many as make the steps a whole number of pixels, with the copies of the
 * neighbouring periods that overlap the block wrapped in, so that the block
 * repeats exactly. `x` and
 * `y` are the origin of copy 0 relative to the block's corner.
 */
function drawnBlock(
  image: SpriteSurface,
  sw: number,
  sh: number,
  placement: BGPlacement,
  corner: { x: number; y: number },
  periods: { x: number; y: number },
  createCanvas: CanvasFactory,
): HTMLCanvasElement | null {
  const { width, height, stepX, stepY } = placement;
  const blockWidth = Math.round(periods.x * Math.abs(stepX));
  const blockHeight = Math.round(periods.y * Math.abs(stepY));
  if (blockWidth * blockHeight > MAX_BLOCK_PIXELS) return null;
  const left = placement.x - corner.x;
  const top = placement.y - corner.y;
  const key = [
    sw,
    sh,
    width,
    height,
    stepX,
    stepY,
    left,
    top,
    blockWidth,
    blockHeight,
  ].join(",");
  const cached = drawnBlocks.get(image);
  if (cached !== undefined && cached.key === key) return cached.block;
  const made = newCanvas(blockWidth, blockHeight, createCanvas);
  if (made) {
    const { context } = made;
    context.imageSmoothingEnabled = false;
    const reachX = Math.ceil(Math.abs(width) / Math.abs(stepX));
    const reachY = Math.ceil(Math.abs(height) / Math.abs(stepY));
    for (let j = -reachY - 1; j <= periods.y + reachY; j++) {
      for (let i = -reachX - 1; i <= periods.x + reachX; i++) {
        paintCopy(context, image, sw, sh, {
          left: left + i * stepX,
          top: top + j * stepY,
          width,
          height,
          bottomLeft: left + i * stepX,
          bottomWidth: width,
        });
      }
    }
  }
  drawnBlocks.set(image, { key, block: made?.canvas ?? null });
  return made?.canvas ?? null;
}

/**
 * Paints the copies of a tiled rectangle layer with one fill of a repeated
 * pattern instead of one `drawImage` each, over the extent of the copies asked
 * for. With a whole scale and origin the pattern is the sprite (and its gap)
 * scaled by the pattern's transform, negative when mirrored; otherwise it is a
 * block of copies drawn one by one, which gives the same pixels as drawing
 * every copy. Returns false, painting nothing, when the layer is not that: one
 * copy, a trapezoid, a shear, copies that overlap, a step that does not add up
 * to whole pixels, or a canvas that cannot be made.
 */
function paintTiledRectangle(
  ctx: CanvasRenderingContext2D,
  image: SpriteSurface,
  sw: number,
  sh: number,
  placement: BGPlacement,
  options: PaintOptions,
): boolean {
  if (typeof ctx.createPattern !== "function") return false;
  if (placement.countX * placement.countY <= 1) return false;
  const { x, y, width, height, stepX, stepY } = placement;
  const rectangle =
    Math.abs(placement.bottomWidth - width) < SAME_EDGE &&
    Math.abs(placement.bottomX - x) < SAME_EDGE &&
    Math.abs(placement.bottomStepX - stepX) < SAME_EDGE;
  if (!rectangle || width === 0 || height === 0) return false;
  // Copies that overlap are drawn one over the other, as a pattern cannot.
  if (Math.abs(stepX) < Math.abs(width) - 1e-6) return false;
  if (Math.abs(stepY) < Math.abs(height) - 1e-6) return false;
  if (stepX * width < 0 || stepY * height < 0) return false;
  const createCanvas = options.createCanvas ?? defaultCreateCanvas;

  let source: SpriteSurface | null;
  let transform: { a: number; d: number; e: number; f: number };
  const wholeScale = isWhole(width / sw) && isWhole(height / sh);
  if (wholeScale && isWhole(x) && isWhole(y)) {
    const padWidth = (sw * stepX) / width;
    const padHeight = (sh * stepY) / height;
    if (!isWhole(padWidth) || !isWhole(padHeight)) return false;
    source = spriteTile(
      image,
      sw,
      sh,
      Math.round(padWidth),
      Math.round(padHeight),
      createCanvas,
    );
    transform = { a: width / sw, d: height / sh, e: x, f: y };
  } else {
    const periodX = wholePeriod(Math.abs(stepX));
    const periodY = wholePeriod(Math.abs(stepY));
    if (periodX === 0 || periodY === 0) return false;
    const corner = { x: Math.floor(x), y: Math.floor(y) };
    source = drawnBlock(
      image,
      sw,
      sh,
      placement,
      corner,
      { x: periodX, y: periodY },
      createCanvas,
    );
    transform = { a: 1, d: 1, e: corner.x, f: corner.y };
  }
  if (source === null) return false;
  const pattern = ctx.createPattern(source, "repeat");
  if (pattern === null) return false;
  pattern.setTransform({ ...transform, b: 0, c: 0 });

  const lastX = placement.firstX + placement.countX - 1;
  const lastY = placement.firstY + placement.countY - 1;
  const xs = [
    x + placement.firstX * stepX,
    x + placement.firstX * stepX + width,
    x + lastX * stepX,
    x + lastX * stepX + width,
  ];
  const ys = [
    y + placement.firstY * stepY,
    y + placement.firstY * stepY + height,
    y + lastY * stepY,
    y + lastY * stepY + height,
  ];
  // A pixel is part of a copy when its centre is: the fill covers whole pixels,
  // as drawing the copies does, rather than blending a partly covered edge.
  let left = Math.round(Math.min(...xs));
  let right = Math.round(Math.max(...xs));
  let top = Math.round(Math.min(...ys));
  let bottom = Math.round(Math.max(...ys));
  const { visible } = options;
  if (visible !== undefined) {
    left = Math.max(left, visible.left);
    right = Math.min(right, visible.right);
    top = Math.max(top, visible.top);
    bottom = Math.min(bottom, visible.bottom);
  }
  if (right > left && bottom > top) {
    ctx.fillStyle = pattern;
    ctx.fillRect(left, top, right - left, bottom - top);
  }
  return true;
}

/** Paints every copy (tile) `placement` asks for, cut to its clip rectangle by the caller. */
export function paintPlacement(
  ctx: CanvasRenderingContext2D,
  image: SpriteSurface,
  sw: number,
  sh: number,
  placement: BGPlacement,
  options: PaintOptions = {},
): void {
  if (paintTiledRectangle(ctx, image, sw, sh, placement, options)) {
    return;
  }
  for (let j = placement.firstY; j < placement.firstY + placement.countY; j++) {
    for (
      let i = placement.firstX;
      i < placement.firstX + placement.countX;
      i++
    ) {
      paintCopy(
        ctx,
        image,
        sw,
        sh,
        {
          left: placement.x + i * placement.stepX,
          top: placement.y + j * placement.stepY,
          width: placement.width,
          height: placement.height,
          bottomLeft: placement.bottomX + i * placement.bottomStepX,
          bottomWidth: placement.bottomWidth,
        },
        options,
      );
    }
  }
}

/**
 * Draws a resolved sprite command with its blend. The canvas behind must be
 * opaque for `sub` and `subadd` (they read what is behind).
 */
export function drawBlendedSprite(
  ctx: CanvasRenderingContext2D,
  command: SpriteCommand,
  createCanvas: CanvasFactory = defaultCreateCanvas,
): void {
  const { blend, placement } = command;
  const src = blend.src / 255;
  const dst = blend.dst / 255;
  const clipLeft = Math.floor(placement.clipX);
  const clipTop = Math.floor(placement.clipY);
  const clipRight = Math.ceil(placement.clipX + placement.clipW);
  const clipBottom = Math.ceil(placement.clipY + placement.clipH);

  const draw = (
    variant: SpriteVariant,
    operation: GlobalCompositeOperation,
    alpha: number,
  ): void => {
    const surface = variantSurface(command, variant, createCanvas);
    if (!surface) return;
    ctx.globalCompositeOperation = operation;
    ctx.globalAlpha = alpha;
    paintPlacement(
      ctx,
      surface,
      command.pixelWidth,
      command.pixelHeight,
      placement,
      {
        createCanvas,
        bandHeight: TRAPEZOID_VIEW_ROW * command.factor,
        visible: {
          left: Math.max(clipLeft, 0),
          top: Math.max(clipTop, 0),
          right: Math.min(clipRight, ctx.canvas.width),
          bottom: Math.min(clipBottom, ctx.canvas.height),
        },
      },
    );
  };
  // Inverting the whole clip rectangle, which covers every copy: B becomes 1 - B.
  const invert = (): void => {
    ctx.globalCompositeOperation = "difference";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";
    ctx.fillRect(clipLeft, clipTop, clipRight - clipLeft, clipBottom - clipTop);
  };
  const subtract = (variant: SpriteVariant, alpha: number): void => {
    invert();
    draw(variant, "lighter", alpha);
    invert();
  };

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.beginPath();
  ctx.rect(clipLeft, clipTop, clipRight - clipLeft, clipBottom - clipTop);
  ctx.clip();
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
