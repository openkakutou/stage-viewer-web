import { describe, expect, it } from "vitest";
import { buildVariantPixels } from "./blend-draw.ts";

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
