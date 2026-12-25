import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * The browser decodes the sprites a sheet stores as PNG
 * (src/wasm/sheet-decoder.ts); the module decodes the same ones. Drawn on a
 * canvas, over nothing and over a colour, they must be the same pixel for pixel,
 * the semi-transparent ones too. Runs on the vendored sheets, and on every sheet
 * under STAGE_CORPUS_DIR when it is set.
 */

const here = path.dirname(fileURLToPath(import.meta.url));

function sheetsUnder(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf-8" })
    .filter((name) => name.toLowerCase().endsWith(".sff"))
    .map((name) => path.join(directory, name));
}

const corpus = process.env.STAGE_CORPUS_DIR;
const sheets = [
  path.join(here, "..", "..", "src", "wasm", "testdata", "v2-png.sff"),
  ...sheetsUnder(path.join(here, "fixtures")),
];
if (corpus !== undefined && existsSync(corpus)) {
  sheets.push(...sheetsUnder(corpus));
}

/** Compares every sprite of the sheet served at `/sheet.sff`; runs in the page. */
async function compareSheet(): Promise<{
  compared: number;
  translucent: number;
  different: string[];
}> {
  interface Module {
    openSheet(bytes: Uint8Array): { handle: number; spritesJSON: string };
    sheetSpritePNG(h: number, g: number, i: number): { png: Uint8Array | null };
    resolveSheetSprite(
      h: number,
      g: number,
      i: number,
    ): { pixels: Uint8Array; width: number; height: number };
    closeSheet(handle: number): void;
  }
  interface GoRuntime {
    importObject: WebAssembly.Imports;
    run(instance: WebAssembly.Instance): Promise<void>;
  }
  const scope = globalThis as unknown as {
    Go: new () => GoRuntime;
    OpenKakutouStage: Module;
  };
  new Function(await (await fetch("./wasm/wasm_exec.js")).text())();
  const go = new scope.Go();
  const wasm = await (await fetch("./wasm/stage.wasm")).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(wasm, go.importObject);
  void go.run(instance);
  const module = scope.OpenKakutouStage;

  const drawn = (
    image: CanvasImageSource,
    width: number,
    height: number,
    behind: string | null,
  ): Uint8ClampedArray => {
    const context = new OffscreenCanvas(width, height).getContext("2d", {
      willReadFrequently: true,
    }) as OffscreenCanvasRenderingContext2D;
    if (behind !== null) {
      context.fillStyle = behind;
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, width, height).data;
  };

  const result = { compared: 0, translucent: 0, different: [] as string[] };
  const bytes = await (await fetch("./sheet.sff")).arrayBuffer();
  const { handle, spritesJSON } = module.openSheet(new Uint8Array(bytes));
  for (const { group, image } of JSON.parse(spritesJSON)) {
    const { png } = module.sheetSpritePNG(handle, group, image);
    if (png === null) continue;
    const { pixels, width, height } = module.resolveSheetSprite(
      handle,
      group,
      image,
    );
    const library = new OffscreenCanvas(width, height);
    library
      .getContext("2d")
      ?.putImageData(
        new ImageData(
          new Uint8ClampedArray(pixels.buffer as ArrayBuffer),
          width,
          height,
        ),
        0,
        0,
      );
    const bitmap = await createImageBitmap(
      new Blob([png as BlobPart], { type: "image/png" }),
      { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" },
    );
    result.compared += 1;
    if (pixels.some((value, at) => at % 4 === 3 && value > 0 && value < 255)) {
      result.translucent += 1;
    }
    for (const behind of [null, "rgb(200, 100, 50)"]) {
      const want = drawn(library, width, height, behind);
      const got = drawn(bitmap, width, height, behind);
      if (want.some((value, at) => value !== got[at])) {
        result.different.push(`${group},${image} over ${behind}`);
      }
    }
    bitmap.close();
  }
  module.closeSheet(handle);
  return result;
}

for (const sheet of sheets) {
  test(`the PNG sprites of ${path.basename(sheet)} have the module's pixels`, async ({
    page,
  }) => {
    test.setTimeout(600_000);
    await page.route("**/sheet.sff", (route) =>
      route.fulfill({
        body: readFileSync(sheet),
        contentType: "application/octet-stream",
      }),
    );
    await page.goto("/");

    const result = await page.evaluate(compareSheet);

    expect(result.different).toEqual([]);
    if (path.basename(sheet) === "v2-png.sff") {
      expect(result).toMatchObject({ compared: 3, translucent: 2 });
    }
  });
}
