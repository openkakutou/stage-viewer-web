import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * Runtime check of BGCtrl playback (backlog item 019) on a real browser
 * with the real `stage` and `sff` WASM modules: `fixtures/bgctrl-room`
 * pairs a `.def` with two controllers (hide `blinker` at tick 60 = 1 s,
 * move `mover` 40 px right at tick 30 = 0.5 s) with the `v1-basic.sff`
 * sprite sheet (one 57x103 sprite). Pixels are read back from the canvas
 * rather than compared to a baseline: the claim is "this layer is there
 * / gone / moved", not how it looks.
 */

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "bgctrl-room",
);

// Sprite 0,0 is 57 wide with its axis at x=25; the game window is 320 wide,
// so stage x maps to canvas x + 160. blinker starts at stage x -100, mover
// at 60, i.e. sprite left edges at canvas x 35 and 195 (235 once moved).
const CANVAS_MIDDLE_X = 160;
const HIDE_TICK = 60; // `time` of the hide controller in the fixture's .def
const TICK_RATE_HZ = 60;

interface Columns {
  blinker: boolean;
  moverLeft: number | null;
}

async function readColumns(page: import("@playwright/test").Page) {
  return page.evaluate((middle): Columns => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      ".background-preview__canvas",
    );
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) throw new Error("canvas not ready");
    const { data, width, height } = ctx.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    // The surface fill is whatever the corner pixel is: nothing is drawn there.
    const surface = data.slice(0, 4);
    const drawnColumns = new Set<number>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const differs = [0, 1, 2, 3].some((c) => data[i + c] !== surface[c]);
        if (differs) drawnColumns.add(x);
      }
    }
    const right = [...drawnColumns].filter((x) => x >= middle);
    return {
      blinker: [...drawnColumns].some((x) => x < middle),
      moverLeft: right.length > 0 ? Math.min(...right) : null,
    };
  }, CANVAS_MIDDLE_X);
}

function button(page: import("@playwright/test").Page, label: string) {
  return page.locator("wuik-button", { hasText: label });
}

test("a BGCtrl hides one layer at 1 s and moves another at 0.5 s, and Reset restores tick 0", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(FIXTURE);
  await expect(page.locator(".background-preview__canvas")).toBeVisible();
  // The sprites arrive one by one: the picture is whole when the status is gone.
  await expect(page.locator(".background-preview__status")).toHaveCount(0, {
    timeout: 90_000,
  });

  // Game window: a fixed 320x240 canvas, so canvas x is stage x + 160.
  await page.evaluate(() => {
    document.querySelector("wuik-radio-group")?.dispatchEvent(
      new CustomEvent("wuik-change", {
        detail: { value: "game-window" },
        bubbles: true,
      }),
    );
  });
  await expect
    .poll(() => page.evaluate(() => document.querySelector("canvas")?.width))
    .toBe(320);

  // Tick 0: both layers drawn, mover at its start position.
  await expect
    .poll(() => readColumns(page))
    .toEqual({
      blinker: true,
      moverLeft: 195,
    });

  const startedAt = Date.now();
  await button(page, "Play").click();

  await expect
    .poll(async () => (await readColumns(page)).moverLeft, { timeout: 5000 })
    .toBe(235);
  await expect
    .poll(async () => (await readColumns(page)).blinker, { timeout: 5000 })
    .toBe(false);
  const hiddenAfterMs = Date.now() - startedAt;
  // Tick 60 at 60 ticks/s is 1000 ms of playback; allow a quarter second
  // for the first frame, the click timing and the polling interval.
  expect(hiddenAfterMs).toBeGreaterThanOrEqual(
    (HIDE_TICK / TICK_RATE_HZ) * 1000 - 250,
  );

  await button(page, "Pause").click();
  await expect
    .poll(() => readColumns(page))
    .toEqual({
      blinker: false,
      moverLeft: 235,
    });

  await button(page, "Reset").click();
  await expect
    .poll(() => readColumns(page))
    .toEqual({
      blinker: true,
      moverLeft: 195,
    });
});

test("the timeline jumps to a tick of the controllers, forward and back, and lists the groups folded", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(FIXTURE);
  await expect(page.locator(".background-preview__canvas")).toBeVisible();
  // The sprites arrive one by one: the picture is whole when the status is gone.
  await expect(page.locator(".background-preview__status")).toHaveCount(0, {
    timeout: 90_000,
  });
  await page.evaluate(() => {
    document.querySelector("wuik-radio-group")?.dispatchEvent(
      new CustomEvent("wuik-change", {
        detail: { value: "game-window" },
        bubbles: true,
      }),
    );
  });
  const slider = page.locator(
    ".background-preview__timeline wuik-slider input",
  );

  // The groups are listed, folded; a lane for each, a mark at the tick it acts.
  const groups = page.locator(".background-preview__timeline-groups");
  await expect(groups).not.toHaveAttribute("open", "");
  await groups.locator("summary").click();
  await expect(groups.locator(".background-preview__lane")).toHaveCount(2);
  await expect(groups.locator(".background-preview__mark")).toHaveCount(2);

  // Tick 90, with no playing: the blinker is hidden (tick 60) and the mover moved (tick 30).
  await slider.fill("90");
  await expect
    .poll(() => readColumns(page))
    .toEqual({ blinker: false, moverLeft: 235 });
  // Back to tick 10: both as at the start but the mover, who moves at tick 30, not yet.
  await slider.fill("10");
  await expect
    .poll(() => readColumns(page))
    .toEqual({ blinker: true, moverLeft: 195 });
  // Page Up goes a second on: tick 70.
  await slider.focus();
  await page.keyboard.press("PageUp");
  await expect
    .poll(() => readColumns(page))
    .toEqual({ blinker: false, moverLeft: 235 });
});
