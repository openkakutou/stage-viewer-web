import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import ts from "typescript";

/**
 * Pixel checks of `drawBlendedSprite` in a real browser canvas (jsdom has no
 * 2D context). Every expected value is worked out by hand from Ikemen GO's
 * renderer (src/render.go renderWithBlending, @54d4148a), not from this
 * code's own formula; see docs/blending.md for the derivations.
 *
 * Behind: B = (200, 100, 50), opaque. Sprite colour C = (100, 200, 40).
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(
  path.join(here, "..", "..", "src", "viewer", "blend-draw.ts"),
  "utf-8",
);
// The module is plain TypeScript with type-only imports: stripping types is
// enough to run it in the page.
const moduleCode = `${
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
}\nwindow.blendDraw = { drawBlendedSprite, paintCopy, paintPlacement };`;

type Rgb = [number, number, number];
interface Case {
  name: string;
  mode: "none" | "add" | "sub" | "subadd";
  src: number;
  dst: number;
  masked: boolean;
  sprite: [number, number, number, number];
  expected: Rgb;
}

// "out" is each comment's hand computation; A is the sprite's alpha / 255,
// s = src / 255, d = dst / 255.
const cases: Case[] = [
  // out = B * (1 - A) + C * A
  {
    name: "opaque sprite replaces what is behind",
    mode: "none",
    src: 255,
    dst: 0,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [100, 200, 40],
  },
  // A = 128/255: 200*.498 + 100*.502 = 149.8; 100*.498 + 200*.502 = 150.2; 50*.498 + 40*.502 = 45.0
  {
    name: "half-transparent sprite mixes with what is behind",
    mode: "none",
    src: 255,
    dst: 0,
    masked: true,
    sprite: [100, 200, 40, 128],
    expected: [150, 150, 45],
  },
  // out = B + C * A = (300, 300, 90) -> clamped (255, 255, 90)
  {
    name: "add 255,255 adds and clamps",
    mode: "add",
    src: 255,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [255, 255, 90],
  },
  // out = B + C * A * s, A = 128/255 and s = 1: (250.2, 200.4, 70.1)
  {
    name: "add with a half-transparent sprite adds half of it",
    mode: "add",
    src: 255,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 128],
    expected: [250, 200, 70],
  },
  // out = B + C * s, s = 128/255 = .502: (250.2, 200.4, 70.1)
  {
    name: "addalpha 128 (src 128, dst 255) adds half",
    mode: "add",
    src: 128,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [250, 200, 70],
  },
  // out = B * (1 - A) + C * A * s = C * s: (50.2, 100.4, 20.1)
  {
    name: "src 128, dst 0 is half-opaque over black",
    mode: "add",
    src: 128,
    dst: 0,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [50, 100, 20],
  },
  // out = B * d + C, d = 128/255 = .502 (add1): (100.4, 50.2, 25.1) + (100, 200, 40) = (200.4, 250.2, 65.1)
  {
    name: "add1 (src 255, dst 128) darkens what is behind by half before adding",
    mode: "add",
    src: 255,
    dst: 128,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [200, 250, 65],
  },
  // out = B * (1 - A * (1 - d)) + C * A * s with A = 1, s = .392, d = .196: B * .196 + C * .392
  // = (39.2, 19.6, 9.8) + (39.2, 78.4, 15.7) = (78.4, 98, 25.5)
  {
    name: "src 100, dst 50 darkens and adds",
    mode: "add",
    src: 100,
    dst: 50,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [78, 98, 25],
  },
  // out = max(0, B - C * A) = (100, -100 -> 0, 10)
  {
    name: "sub 255,255 subtracts and stops at 0",
    mode: "sub",
    src: 255,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [100, 0, 10],
  },
  // s = 100/255 = .392: (200 - 39.2, 100 - 78.4, 50 - 15.7) = (160.8, 21.6, 34.3)
  {
    name: "sub 100,255 subtracts a part of it",
    mode: "sub",
    src: 100,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [161, 22, 34],
  },
  // A = .502: (200 - 50.2, 100 - 100.4 -> 0, 50 - 20.1) = (149.8, 0, 29.9)
  {
    name: "sub with a half-transparent sprite",
    mode: "sub",
    src: 255,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 128],
    expected: [150, 0, 30],
  },
  // out = max(0, B - mean(C)) + C, mean(C) = 113.33: (86.7, 0, 0) + (100, 200, 40) = (186.7, 200, 40)
  {
    name: "subadd 255,255 subtracts the grey of the sprite then adds it",
    mode: "subadd",
    src: 255,
    dst: 255,
    masked: true,
    sprite: [100, 200, 40, 255],
    expected: [187, 200, 40],
  },
  // Index 0 (0,0,0,0): masked leaves what is behind
  {
    name: "masked palette index 0 leaves what is behind",
    mode: "none",
    src: 255,
    dst: 0,
    masked: true,
    sprite: [0, 0, 0, 0],
    expected: [200, 100, 50],
  },
  // Unmasked: Ikemen GO forces alpha 1, the pixel is its colour times its alpha: black
  {
    name: "unmasked palette index 0 is drawn black",
    mode: "none",
    src: 255,
    dst: 0,
    masked: false,
    sprite: [0, 0, 0, 0],
    expected: [0, 0, 0],
  },
  // Unmasked add of a transparent pixel adds black: nothing
  {
    name: "unmasked palette index 0 adds nothing",
    mode: "add",
    src: 255,
    dst: 255,
    masked: false,
    sprite: [0, 0, 0, 0],
    expected: [200, 100, 50],
  },
  // Unmasked half-transparent PNG pixel: colour times alpha, opaque: (50.2, 100.4, 20.1)
  {
    name: "unmasked half-transparent pixel is its premultiplied colour, opaque",
    mode: "none",
    src: 255,
    dst: 0,
    masked: false,
    sprite: [100, 200, 40, 128],
    expected: [50, 100, 20],
  },
];

// The sprite worker gives bitmaps, a browser that cannot make them the module's
// pixels: both are drawn alike.
const forms = ["pixels", "bitmap"] as const;

for (const form of forms) {
  for (const c of cases) {
    test(`${form}: ${c.name}`, async ({ page }) => {
      await page.setContent("<canvas id=c width=1 height=1></canvas>");
      await page.addScriptTag({ type: "module", content: moduleCode });
      await page.waitForFunction(() => "blendDraw" in window);

      const pixel = await page.evaluate(
        async (input) => {
          const canvas = document.getElementById("c") as HTMLCanvasElement;
          const ctx = canvas.getContext("2d", {
            willReadFrequently: true,
          }) as CanvasRenderingContext2D;
          ctx.fillStyle = "rgb(200,100,50)";
          ctx.fillRect(0, 0, 1, 1);
          const draw = (
            window as unknown as {
              blendDraw: { drawBlendedSprite: (...args: unknown[]) => void };
            }
          ).blendDraw.drawBlendedSprite;
          let image: Uint8Array | ImageBitmap = new Uint8Array(input.sprite);
          if (input.form === "bitmap") {
            image = await createImageBitmap(
              new ImageData(new Uint8ClampedArray(input.sprite), 1, 1),
              { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" },
            );
          }
          draw(ctx, {
            kind: "sprite",
            factor: 1,
            elementIndex: 0,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            placement: {
              drawn: true,
              x: 0,
              y: 0,
              width: 1,
              height: 1,
              bottomX: 0,
              bottomWidth: 1,
              firstX: 0,
              countX: 1,
              stepX: 1,
              bottomStepX: 1,
              firstY: 0,
              countY: 1,
              stepY: 1,
              clipX: 0,
              clipY: 0,
              clipW: 1,
              clipH: 1,
            },
            pixelWidth: 1,
            pixelHeight: 1,
            image,
            blend: {
              mode: input.mode,
              src: input.src,
              dst: input.dst,
              masked: input.masked,
            },
          });
          return Array.from(ctx.getImageData(0, 0, 1, 1).data);
        },
        { ...c, form },
      );

      expect(pixel[3]).toBe(255);
      for (let i = 0; i < 3; i++) {
        // Canvas stores premultiplied 8-bit colour: one level of rounding per pass.
        expect(
          Math.abs((pixel[i] as number) - (c.expected[i] as number)),
        ).toBeLessThanOrEqual(1);
      }
    });
  }
}

// Where the sprite lands (backlog item 024): the module's placement, in canvas
// pixels, drawn by `paintPlacement`. Each case draws a 2x2 sprite on an
// 8x4 canvas, opaque (`none`, 255, 0), over black; the sprite's pixels are
// red (255,0,0) top-left, green top-right, blue bottom-left, white bottom-right.
interface PlaceCase {
  name: string;
  placement: Record<string, number | boolean>;
  /** Pixels to read, as [x, y] -> expected [r, g, b] (or null for untouched black). */
  expected: [number, number, Rgb | null][];
}

const basePlacement = {
  drawn: true,
  x: 0,
  y: 0,
  width: 4,
  height: 4,
  bottomX: 0,
  bottomWidth: 4,
  firstX: 0,
  countX: 1,
  stepX: 4,
  bottomStepX: 4,
  firstY: 0,
  countY: 1,
  stepY: 4,
  clipX: 0,
  clipY: 0,
  clipW: 8,
  clipH: 4,
};

const RED: Rgb = [255, 0, 0];
const GREEN: Rgb = [0, 255, 0];
const BLUE: Rgb = [0, 0, 255];
const WHITE: Rgb = [255, 255, 255];

const placeCases: PlaceCase[] = [
  {
    name: "a rectangle scales the sprite: each sprite pixel covers 2x2",
    placement: basePlacement,
    expected: [
      [0, 0, RED],
      [1, 1, RED],
      [3, 0, GREEN],
      [0, 3, BLUE],
      [3, 3, WHITE],
      [4, 0, null],
    ],
  },
  {
    name: "a negative width mirrors the sprite about its left edge: the quad starts at 4 and goes back to 0",
    placement: {
      ...basePlacement,
      x: 4,
      width: -4,
      bottomX: 4,
      bottomWidth: -4,
    },
    expected: [
      [0, 0, GREEN],
      [3, 0, RED],
      [0, 3, WHITE],
      [3, 3, BLUE],
    ],
  },
  {
    name: "tiles repeat the sprite at the step: two copies 4 apart",
    placement: { ...basePlacement, countX: 2 },
    expected: [
      [0, 0, RED],
      [4, 0, RED],
      [7, 3, WHITE],
    ],
  },
  {
    name: "the clip rectangle cuts the sprite: only the first 2 columns are drawn",
    placement: { ...basePlacement, clipW: 2 },
    expected: [
      [1, 0, RED],
      [2, 0, null],
      [3, 0, null],
    ],
  },
  {
    // The bottom edge is 2 wide and starts at 1: row 3 (the last, v = 0.875)
    // is 4 - 0.875*2 = 2.25 wide from 0.875: x 1 and 2 are the sprite, 0 and 3 are not.
    name: "a trapezoid narrows towards the bottom edge, which converges on the middle",
    placement: { ...basePlacement, bottomX: 1, bottomWidth: 2 },
    expected: [
      [0, 0, RED],
      [3, 0, GREEN],
      [0, 3, null],
      [3, 3, null],
      [1, 3, BLUE],
      [2, 3, WHITE],
    ],
  },
  {
    name: "a bottom edge shifted by 2 shears the sprite: the last row starts 2 further right",
    placement: { ...basePlacement, bottomX: 2 },
    expected: [
      [1, 0, RED],
      [0, 3, null],
      [2, 3, BLUE],
      [4, 3, WHITE],
    ],
  },
];

for (const c of placeCases) {
  test(`placement: ${c.name}`, async ({ page }) => {
    await page.setContent("<canvas id=c width=8 height=4></canvas>");
    await page.addScriptTag({ type: "module", content: moduleCode });
    await page.waitForFunction(() => "blendDraw" in window);

    const pixels = await page.evaluate(
      (input) => {
        const canvas = document.getElementById("c") as HTMLCanvasElement;
        const ctx = canvas.getContext("2d", {
          willReadFrequently: true,
        }) as CanvasRenderingContext2D;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, 8, 4);
        const draw = (
          window as unknown as {
            blendDraw: { drawBlendedSprite: (...args: unknown[]) => void };
          }
        ).blendDraw.drawBlendedSprite;
        draw(ctx, {
          kind: "sprite",
          factor: 1,
          elementIndex: 0,
          x: 0,
          y: 0,
          width: 4,
          height: 4,
          placement: input.placement,
          pixelWidth: 2,
          pixelHeight: 2,
          image: new Uint8Array([
            255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
          ]),
          blend: { mode: "none", src: 255, dst: 0, masked: true },
        });
        return input.expected.map(([x, y]) =>
          Array.from(ctx.getImageData(x as number, y as number, 1, 1).data),
        );
      },
      { placement: c.placement, expected: c.expected },
    );

    c.expected.forEach(([, , want], i) => {
      const got = pixels[i] as number[];
      if (want === null) {
        expect(got.slice(0, 3), `pixel ${i} untouched`).toEqual([0, 0, 0]);
      } else {
        expect(got.slice(0, 3), `pixel ${i}`).toEqual(want);
      }
    });
  });
}

// A tiled rectangle layer is painted with one pattern fill (paintPlacement); its
// pixels must be those of drawing the copies one by one (paintCopy). A 3x2
// sprite of six different colours is tiled on a 40x20 canvas, with integer and
// fractional sizes and steps, a gap between the copies, and mirrored.
const tiledCases: {
  name: string;
  placement: Record<string, number | boolean>;
}[] = [
  {
    name: "integer scale, copies edge to edge",
    placement: {
      x: 2,
      y: 1,
      width: 6,
      height: 4,
      stepX: 6,
      stepY: 4,
      firstX: 0,
      countX: 5,
      firstY: 0,
      countY: 3,
    },
  },
  {
    name: "integer scale with a gap of a whole source pixel between the copies",
    placement: {
      x: 2,
      y: 1,
      width: 6,
      height: 4,
      stepX: 8,
      stepY: 6,
      firstX: 0,
      countX: 4,
      firstY: 0,
      countY: 3,
    },
  },
  {
    name: "fractional scale and origin, copies edge to edge",
    placement: {
      x: 1.25,
      y: 0.5,
      width: 4.5,
      height: 3.25,
      stepX: 4.5,
      stepY: 3.25,
      firstX: 0,
      countX: 8,
      firstY: 0,
      countY: 5,
    },
  },
  {
    name: "fractional scale with a gap",
    placement: {
      x: 1.25,
      y: 0.5,
      width: 4.5,
      height: 3.25,
      stepX: 6,
      stepY: 13 / 3,
      firstX: 0,
      countX: 6,
      firstY: 0,
      countY: 4,
    },
  },
  {
    // 160/37: the steps add up to a whole number of pixels after 37 copies.
    name: "a step that is whole only after 37 copies",
    placement: {
      x: 1.5135135135135136,
      y: 0.7567567567567568,
      width: 4.324324324324325,
      height: 4.324324324324325,
      stepX: 4.324324324324325,
      stepY: 4.324324324324325,
      firstX: -1,
      countX: 10,
      firstY: -1,
      countY: 5,
    },
  },
  {
    name: "mirrored on x and y",
    placement: {
      x: 38,
      y: 19,
      width: -6,
      height: -4,
      stepX: -6,
      stepY: -4,
      firstX: 0,
      countX: 6,
      firstY: 0,
      countY: 4,
    },
  },
  {
    name: "copies starting before the origin",
    placement: {
      x: 20,
      y: 10,
      width: 6,
      height: 4,
      stepX: 6,
      stepY: 4,
      firstX: -3,
      countX: 6,
      firstY: -2,
      countY: 5,
    },
  },
];

for (const c of tiledCases) {
  test(`tiled rectangle: ${c.name} is the same as drawing the copies one by one`, async ({
    page,
  }) => {
    await page.setContent(
      "<canvas id=a width=40 height=20></canvas><canvas id=b width=40 height=20></canvas>",
    );
    await page.addScriptTag({ type: "module", content: moduleCode });
    await page.waitForFunction(
      () => (window as unknown as { blendDraw?: unknown }).blendDraw,
    );

    const mismatched = await page.evaluate((input) => {
      const lib = (
        window as unknown as {
          blendDraw: {
            paintCopy: (...args: unknown[]) => void;
            paintPlacement: (...args: unknown[]) => void;
          };
        }
      ).blendDraw;
      const source = document.createElement("canvas");
      source.width = 3;
      source.height = 2;
      const sctx = source.getContext("2d") as CanvasRenderingContext2D;
      const colours = ["#f00", "#0f0", "#00f", "#ff0", "#0ff", "#f0f"];
      colours.forEach((colour, i) => {
        sctx.fillStyle = colour;
        sctx.fillRect(i % 3, Math.floor(i / 3), 1, 1);
      });
      const p = {
        drawn: true,
        bottomX: input.x,
        bottomWidth: input.width,
        bottomStepX: input.stepX,
        clipX: 0,
        clipY: 0,
        clipW: 40,
        clipH: 20,
        ...input,
      };
      const read = (id: string) => {
        const ctx = (
          document.getElementById(id) as HTMLCanvasElement
        ).getContext("2d", {
          willReadFrequently: true,
        }) as CanvasRenderingContext2D;
        ctx.fillStyle = "#222";
        ctx.fillRect(0, 0, 40, 20);
        ctx.imageSmoothingEnabled = false;
        return ctx;
      };
      const viaPattern = read("a");
      lib.paintPlacement(viaPattern, source, 3, 2, p);
      const copies = read("b");
      for (let j = p.firstY; j < p.firstY + p.countY; j++) {
        for (let i = p.firstX; i < p.firstX + p.countX; i++) {
          lib.paintCopy(copies, source, 3, 2, {
            left: p.x + i * p.stepX,
            top: p.y + j * p.stepY,
            width: p.width,
            height: p.height,
            bottomLeft: p.bottomX + i * p.bottomStepX,
            bottomWidth: p.bottomWidth,
          });
        }
      }
      const a = viaPattern.getImageData(0, 0, 40, 20).data;
      const b = copies.getImageData(0, 0, 40, 20).data;
      let count = 0;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.max(
          Math.abs((a[i] ?? 0) - (b[i] ?? 0)),
          Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0)),
          Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0)),
        );
        if (d > 8) count++;
      }
      return count;
    }, c.placement);

    expect(mismatched, "pixels that differ by more than 8/255").toBe(0);
  });
}
