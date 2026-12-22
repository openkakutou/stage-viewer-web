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
});
