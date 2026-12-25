import { describe, expect, it } from "vitest";
import { buildVariantPixels, paintCopy, paintPlacement } from "./blend-draw.ts";

// Two pixels: an opaque one, (100, 200, 40, 255), and a half-transparent one,
// (100, 200, 40, 128); then palette index 0, (0, 0, 0, 0).
const pixels = new Uint8Array([
  100, 200, 40, 255, 100, 200, 40, 128, 0, 0, 0, 0,
]);

describe("buildVariantPixels", () => {
  it("keeps the colours and alpha of a masked sprite", () => {
    expect(Array.from(buildVariantPixels(pixels, "color", true))).toEqual(
      Array.from(pixels),
    );
  });

  it("reads the bytes of a masked sprite in place, with no pass over its pixels (a sheet's large sprite is millions of them)", () => {
    const variant = buildVariantPixels(pixels, "color", true);

    expect(variant.buffer).toBe(pixels.buffer);
    expect(variant.byteOffset).toBe(pixels.byteOffset);
  });

  it("makes a black silhouette with the sprite's own alpha when masked", () => {
    expect(Array.from(buildVariantPixels(pixels, "black", true))).toEqual([
      0, 0, 0, 255, 0, 0, 0, 128, 0, 0, 0, 0,
    ]);
  });

  it("averages the three channels for the grey pass, (100 + 200 + 40) / 3 = 113.33", () => {
    expect(Array.from(buildVariantPixels(pixels, "gray", true))).toEqual([
      113, 113, 113, 255, 113, 113, 113, 128, 0, 0, 0, 0,
    ]);
  });

  it("draws an unmasked sprite opaque over black: colour times alpha, alpha 255 (Ikemen GO forces alpha 1 with mask -1)", () => {
    // 200 * 128 / 255 = 100.39, 100 * 128 / 255 = 50.2, 40 * 128 / 255 = 20.08.
    expect(Array.from(buildVariantPixels(pixels, "color", false))).toEqual([
      100, 200, 40, 255, 50, 100, 20, 255, 0, 0, 0, 255,
    ]);
  });

  it("makes the unmasked silhouette fully opaque, and the unmasked grey pass the mean of the premultiplied colour", () => {
    expect(Array.from(buildVariantPixels(pixels, "black", false))).toEqual([
      0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255,
    ]);
    // Half-transparent pixel: (50 + 100 + 20) / 3 = 56.67.
    expect(Array.from(buildVariantPixels(pixels, "gray", false))).toEqual([
      113, 113, 113, 255, 57, 57, 57, 255, 0, 0, 0, 255,
    ]);
  });
});

type Call = { op: string; args: number[] };

/** A context that records the transforms and the drawImage calls paintCopy makes. */
function recordingContext(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const ctx = {
    setTransform: (...args: number[]) => calls.push({ op: "transform", args }),
    drawImage: (_image: unknown, ...args: number[]) =>
      calls.push({ op: "draw", args }),
    createPattern: (source: unknown, repetition: string) => ({
      source,
      repetition,
      setTransform: (matrix: { a: number; d: number; e: number; f: number }) =>
        calls.push({
          op: "pattern",
          args: [matrix.a, matrix.d, matrix.e, matrix.f],
        }),
    }),
    fillRect: (...args: number[]) => calls.push({ op: "fill", args }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const image = {} as HTMLCanvasElement;

describe("paintCopy", () => {
  it("draws a rectangle in one call: a 10x4 sprite on a 20 wide, 12 high quad is scaled by 2 and 3", () => {
    const { ctx, calls } = recordingContext();

    paintCopy(ctx, image, 10, 4, {
      left: 5,
      top: 7,
      width: 20,
      height: 12,
      bottomLeft: 5,
      bottomWidth: 20,
    });

    expect(calls).toEqual([
      { op: "transform", args: [2, 0, 0, 3, 5, 7] },
      { op: "draw", args: [0, 0] },
      { op: "transform", args: [1, 0, 0, 1, 0, 0] },
    ]);
  });

  it("skews a quad whose bottom edge is shifted by 8 over 4 source rows: 2 pixels a row", () => {
    const { ctx, calls } = recordingContext();

    paintCopy(ctx, image, 10, 4, {
      left: 5,
      top: 7,
      width: 20,
      height: 12,
      bottomLeft: 13,
      bottomWidth: 20,
    });

    expect(calls[0]).toEqual({ op: "transform", args: [2, 0, 2, 3, 5, 7] });
  });

  it("mirrors with a negative scale, the quad starting at its left edge", () => {
    const { ctx, calls } = recordingContext();

    paintCopy(ctx, image, 10, 4, {
      left: 30,
      top: 0,
      width: -20,
      height: 12,
      bottomLeft: 30,
      bottomWidth: -20,
    });

    expect(calls[0]).toEqual({ op: "transform", args: [-2, 0, 0, 3, 30, 0] });
  });

  it("cuts a trapezoid into one band per canvas pixel row, each at the width of its middle", () => {
    const { ctx, calls } = recordingContext();

    // 4 source rows on a quad 4 high: 4 bands of one row. Width goes 100 -> 60
    // and the left edge 0 -> 20; band k is centred at (k + 0.5)/4 of the way.
    paintCopy(ctx, image, 10, 4, {
      left: 0,
      top: 0,
      width: 100,
      height: 4,
      bottomLeft: 20,
      bottomWidth: 60,
    });

    const transforms = calls.filter((c) => c.op === "transform").slice(0, 4);
    // Middle 0.125: width 95, left 2.5; 0.375: 85, 7.5; 0.625: 75, 12.5; 0.875: 65, 17.5.
    expect(transforms.map((c) => c.args[0])).toEqual([9.5, 8.5, 7.5, 6.5]);
    expect(transforms.map((c) => c.args[4])).toEqual([2.5, 7.5, 12.5, 17.5]);
    expect(transforms.map((c) => c.args[5])).toEqual([0, 1, 2, 3]);
    const draws = calls.filter((c) => c.op === "draw");
    expect(draws.map((c) => c.args[1])).toEqual([0, 1, 2, 3]);
  });

  it("cuts a trapezoid whose edges barely move into bands of the given height: 8 high with bands of 2 is 4 bands, each a quarter of the quad", () => {
    const { ctx, calls } = recordingContext();

    paintCopy(
      ctx,
      image,
      8,
      8,
      {
        left: 0,
        top: 0,
        width: 100,
        height: 8,
        bottomLeft: 0,
        bottomWidth: 99.5,
      },
      { bandHeight: 2 },
    );

    const draws = calls.filter((c) => c.op === "draw");
    // Source rows 0-1, 2-3, 4-5, 6-7 for the quad's rows 0-2, 2-4, 4-6, 6-8.
    expect(draws.map((c) => [c.args[1], c.args[3]])).toEqual([
      [0, 2],
      [2, 2],
      [4, 2],
      [6, 2],
    ]);
    const tops = calls
      .filter((c) => c.op === "transform" && c.args[0] !== 1)
      .map((c) => c.args[5]);
    expect(tops).toEqual([0, 2, 4, 6]);
  });

  it("skips the bands that fall outside the visible rectangle: only the top 4 of 8 rows are visible, so 2 of 4 bands", () => {
    const { ctx, calls } = recordingContext();

    paintCopy(
      ctx,
      image,
      8,
      8,
      {
        left: 0,
        top: 0,
        width: 100,
        height: 8,
        bottomLeft: 0,
        bottomWidth: 99.5,
      },
      {
        bandHeight: 2,
        visible: { left: -1000, top: 0, right: 1000, bottom: 4 },
      },
    );

    expect(calls.filter((c) => c.op === "draw")).toHaveLength(2);
  });

  it("cuts a trapezoid finer, down to one band per row, when its edges move more than half a pixel between bands", () => {
    const { ctx, calls } = recordingContext();

    // The right edge moves by 40 pixels over 8 rows: 5 pixels per row.
    paintCopy(
      ctx,
      image,
      8,
      8,
      {
        left: 0,
        top: 0,
        width: 100,
        height: 8,
        bottomLeft: 0,
        bottomWidth: 60,
      },
      { bandHeight: 4 },
    );

    expect(calls.filter((c) => c.op === "draw")).toHaveLength(8);
  });

  it("draws nothing for a rectangle that falls outside the visible rectangle", () => {
    const { ctx, calls } = recordingContext();

    paintCopy(
      ctx,
      image,
      10,
      4,
      {
        left: 500,
        top: 0,
        width: 20,
        height: 12,
        bottomLeft: 500,
        bottomWidth: 20,
      },
      { visible: { left: 0, top: 0, right: 100, bottom: 100 } },
    );

    expect(calls).toEqual([]);
  });
});

describe("paintPlacement", () => {
  it("paints each tile at its own step: 3 copies 25 apart from -1", () => {
    const { ctx, calls } = recordingContext();

    paintPlacement(ctx, image, 10, 4, {
      drawn: true,
      x: 50,
      y: 0,
      width: 20,
      height: 8,
      bottomX: 50,
      bottomWidth: 20,
      firstX: -1,
      countX: 3,
      stepX: 25,
      bottomStepX: 25,
      firstY: 0,
      countY: 1,
      stepY: 8,
      clipX: 0,
      clipY: 0,
      clipW: 100,
      clipH: 100,
    });

    const lefts = calls
      .filter((c) => c.op === "transform" && c.args[0] !== 1)
      .map((c) => c.args[4]);
    expect(lefts).toEqual([25, 50, 75]);
  });

  it("skips the copies that fall outside the visible rectangle: of 3 copies 25 apart only the middle one is visible", () => {
    const { ctx, calls } = recordingContext();

    paintPlacement(
      ctx,
      image,
      10,
      4,
      {
        drawn: true,
        x: 50,
        y: 0,
        width: 20,
        height: 8,
        bottomX: 50,
        bottomWidth: 20,
        firstX: -1,
        countX: 3,
        stepX: 25,
        bottomStepX: 25,
        firstY: 0,
        countY: 1,
        stepY: 8,
        clipX: 0,
        clipY: 0,
        clipW: 100,
        clipH: 100,
      },
      { visible: { left: 46, top: 0, right: 74, bottom: 100 } },
    );

    const lefts = calls
      .filter((c) => c.op === "transform" && c.args[0] !== 1)
      .map((c) => c.args[4]);
    expect(lefts).toEqual([50]);
  });
});

describe("paintPlacement of a tiled rectangle layer", () => {
  const tiled = {
    drawn: true,
    x: 10,
    y: 20,
    width: 6,
    height: 4,
    bottomX: 10,
    bottomWidth: 6,
    firstX: -1,
    countX: 3,
    stepX: 6,
    bottomStepX: 6,
    firstY: 0,
    countY: 2,
    stepY: 4,
    clipX: 0,
    clipY: 0,
    clipW: 100,
    clipH: 100,
  };

  it("fills the copies' extent with one repeated pattern whose transform gives the scale and the origin", () => {
    const { ctx, calls } = recordingContext();

    // A 3x2 sprite drawn 6x4 (scale 2): 3 copies from -1 and 2 rows are
    // x 4..22 (copy 0 at 10, the first at 4, the last ends at 22), y 20..28.
    paintPlacement(ctx, image, 3, 2, tiled);

    expect(calls.filter((c) => c.op === "draw")).toEqual([]);
    expect(calls.filter((c) => c.op === "pattern")).toEqual([
      { op: "pattern", args: [2, 2, 10, 20] },
    ]);
    expect(calls.filter((c) => c.op === "fill")).toEqual([
      { op: "fill", args: [4, 20, 18, 8] },
    ]);
  });

  it("mirrors with a negative scale and fills the extent the mirrored copies cover", () => {
    const { ctx, calls } = recordingContext();

    // Mirrored: copy 0 spans 4..10 and goes left; steps are -6.
    paintPlacement(ctx, image, 3, 2, {
      ...tiled,
      x: 10,
      width: -6,
      bottomX: 10,
      bottomWidth: -6,
      stepX: -6,
      bottomStepX: -6,
      firstX: 0,
      countX: 2,
    });

    expect(calls.filter((c) => c.op === "pattern")).toEqual([
      { op: "pattern", args: [-2, 2, 10, 20] },
    ]);
    // Copies span 4..10 and -2..4: x -2..10.
    expect(calls.filter((c) => c.op === "fill")).toEqual([
      { op: "fill", args: [-2, 20, 12, 8] },
    ]);
  });

  it("keeps to the visible rectangle", () => {
    const { ctx, calls } = recordingContext();

    paintPlacement(ctx, image, 3, 2, tiled, {
      visible: { left: 8, top: 0, right: 14, bottom: 100 },
    });

    expect(calls.filter((c) => c.op === "fill")).toEqual([
      { op: "fill", args: [8, 20, 6, 8] },
    ]);
  });

  it("draws copy by copy for a single copy, a trapezoid and a sheared layer", () => {
    for (const placement of [
      { ...tiled, countX: 1, countY: 1 },
      { ...tiled, bottomWidth: 4 },
      { ...tiled, bottomX: 14, bottomStepX: 6 },
    ]) {
      const { ctx, calls } = recordingContext();

      paintPlacement(ctx, image, 3, 2, placement);

      expect(calls.filter((c) => c.op === "fill")).toEqual([]);
      expect(calls.filter((c) => c.op === "draw").length).toBeGreaterThan(0);
    }
  });

  it("draws copy by copy when the steps leave a gap that is not a whole number of source pixels", () => {
    const { ctx, calls } = recordingContext();

    // 3 source pixels across 6 canvas pixels, step 7: a gap of 1 canvas pixel
    // is half a source pixel.
    paintPlacement(ctx, image, 3, 2, { ...tiled, stepX: 7, bottomStepX: 7 });

    expect(calls.filter((c) => c.op === "fill")).toEqual([]);
    expect(calls.filter((c) => c.op === "draw").length).toBe(6);
  });
});
