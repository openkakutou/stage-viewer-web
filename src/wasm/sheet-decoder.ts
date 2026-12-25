// Turns the sprites of a sheet the module keeps into images to draw. A sprite
// the sheet stores as a PNG is decoded by the browser, which does it in native
// code and outside this thread; any other, or a PNG the browser refuses, by the
// module. Runs in the sprite worker, and in the page when there is no worker.
import { resolveSheetSprite, sheetSpritePNG } from "./bridge.ts";

/** A sprite ready to draw; the module's pixels (straight RGBA) in a browser that cannot make a bitmap of them. */
export type SpriteImage = ImageBitmap | Uint8Array;

export type SpriteImageResult =
  | { ok: true; image: SpriteImage; width: number; height: number }
  | { ok: false; error: string };

export type SpriteRequests = readonly (readonly [number, number])[];

/** How many sprites are decoded at once: the browser decodes each PNG in a thread of its own. */
const DECODED_AT_ONCE = 4;

// A canvas holds premultiplied colours, so a bitmap made so is drawn as it is,
// with the pixels `putImageData` would give; and the game reads no colour
// profile (checked on real sprites, tests/visual/sprite-pixels.spec.ts).
const AS_THE_PIXELS_ARE: ImageBitmapOptions = {
  premultiplyAlpha: "premultiply",
  colorSpaceConversion: "none",
};

async function imageOfPNG(png: Uint8Array): Promise<SpriteImageResult | null> {
  if (typeof createImageBitmap !== "function") return null;
  const file = new Blob([png as BlobPart], { type: "image/png" });
  try {
    const image = await createImageBitmap(file, AS_THE_PIXELS_ARE);
    return { ok: true, image, width: image.width, height: image.height };
  } catch {
    return null;
  }
}

async function imageOfPixels(
  pixels: Uint8Array,
  width: number,
  height: number,
): Promise<SpriteImage> {
  if (typeof createImageBitmap !== "function") return pixels;
  const bytes = new Uint8ClampedArray(
    pixels.buffer as ArrayBuffer,
    pixels.byteOffset,
    pixels.length,
  );
  try {
    return await createImageBitmap(
      new ImageData(bytes, width, height),
      AS_THE_PIXELS_ARE,
    );
  } catch {
    return pixels;
  }
}

async function decodeSprite(
  handle: number,
  group: number,
  image: number,
): Promise<SpriteImageResult> {
  const png = sheetSpritePNG(handle, group, image);
  if (png !== null) {
    const decoded = await imageOfPNG(png);
    if (decoded !== null) return decoded;
  }
  const result = resolveSheetSprite(handle, group, image);
  if (!result.ok) return result;
  const { pixels, width, height } = result;
  return {
    ok: true,
    image: await imageOfPixels(pixels, width, height),
    width,
    height,
  };
}

/** How long sprites are decoded in a row, in milliseconds, before what waits in the thread has its turn. */
const TURN_MS = 20;

/**
 * Lets the thread do what waits (a tick to place, a frame). By a message, not a
 * timer: a timer waits at least 4 ms, which a sheet of hundreds of small sprites
 * paid hundreds of times.
 */
function giveWay(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/**
 * Decodes the sprites of an opened sheet, started in the order asked, and hands
 * each over as it comes. Ends early when `cancelled` says so.
 */
export async function decodeSprites(
  handle: number,
  requests: SpriteRequests,
  onSprite: (group: number, image: number, result: SpriteImageResult) => void,
  cancelled: () => boolean = () => false,
): Promise<void> {
  let next = 0;
  let turnStart = performance.now();
  async function decodeInTurn(): Promise<void> {
    while (next < requests.length && !cancelled()) {
      const [group, image] = requests[next] as readonly [number, number];
      next += 1;
      const result = await decodeSprite(handle, group, image);
      if (cancelled()) return;
      onSprite(group, image, result);
      if (performance.now() - turnStart < TURN_MS) continue;
      await giveWay();
      turnStart = performance.now();
    }
  }
  await Promise.all(Array.from({ length: DECODED_AT_ONCE }, decodeInTurn));
}
