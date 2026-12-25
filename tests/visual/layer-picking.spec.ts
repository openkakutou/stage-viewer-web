import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * A click on the stage chooses the layer seen there, on the real canvas, with
 * the real pixels of `fixtures/bgctrl-room`: one sprite of 57 by 103 whose
 * axis is at x 25, drawn twice, `blinker` from x 35 and `mover` from x 195 of
 * the 320 of the picture. The sprite has transparent corners.
 */

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "bgctrl-room",
);

async function loadStage(page: Page): Promise<void> {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(FIXTURE);
  await expect(page.locator(".background-preview__canvas")).toBeVisible();
  await expect(page.locator(".background-preview__status")).toHaveCount(0, {
    timeout: 90_000,
  });
}

/** For each half of the picture, a pixel that is drawn and one of the sprite's box that is not. */
async function pointsOf(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      ".background-preview__canvas",
    );
    const context = canvas?.getContext("2d");
    if (!canvas || !context) throw new Error("canvas not ready");
    const { data, width, height } = context.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const isDrawn = (x: number, y: number) =>
      [0, 1, 2].some((c) => data[(y * width + x) * 4 + c] !== data[c]);
    /** A point whose neighbours are all as it is, so that a click a pixel off is on the same thing. */
    const find = (from: number, to: number, top: number, drawn: boolean) => {
      for (let y = top; y < height - 3; y++) {
        for (let x = from; x < to; x++) {
          const isSame = [-2, 0, 2].every((dx) =>
            [-2, 0, 2].every((dy) => isDrawn(x + dx, y + dy) === drawn),
          );
          if (isSame) return { x: (x + 0.5) / width, y: (y + 0.5) / height };
        }
      }
      throw new Error("no such pixel");
    };
    return {
      blinker: find(37, 90, 3, true),
      mover: find(197, 250, 3, true),
      background: find(120, 180, 100, false),
    };
  });
}

async function clickAt(
  page: Page,
  { x, y }: { x: number; y: number },
): Promise<void> {
  const box = await page.locator(".background-preview__canvas").boundingBox();
  if (box === null) throw new Error("no canvas");
  await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
}

const line = (page: Page) => page.locator(".chosen-layer__text");

test("a click chooses the layer drawn there, and none where nothing is", async ({
  page,
}) => {
  await loadStage(page);
  const points = await pointsOf(page);

  await clickAt(page, points.blinker);
  await expect(line(page)).toContainText("blinker");
  await clickAt(page, points.mover);
  await expect(line(page)).toContainText("mover");
  await clickAt(page, points.background);
  await expect(line(page)).toHaveText("No layer is seen there.");
});

test("a click never moves the stage, so the next one is on the same place", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await loadStage(page);
    const canvas = page.locator(".background-preview__canvas");
    const before = await canvas.boundingBox();
    const points = await pointsOf(page);

    await clickAt(page, points.mover);
    await expect(line(page)).toContainText("mover");

    expect(await canvas.boundingBox()).toEqual(before);
  }
});

test("'Show in Layers' opens the section on the layer's row, where the stage plays", async ({
  page,
}) => {
  await loadStage(page);
  await clickAt(page, (await pointsOf(page)).mover);
  await page.getByRole("button", { name: "Show in Layers" }).click();

  const layers = page.locator("wuik-tab-panel:not([hidden])");
  await expect(
    layers.locator(".background-preview__row[selected]"),
  ).toContainText("mover");
  await layers.getByRole("button", { name: "Step" }).click();
  await expect(
    layers.locator(".background-preview__timeline-readout"),
  ).toContainText("Tick 1 ");
});
