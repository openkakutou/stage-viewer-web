import path from "node:path";
import { fileURLToPath } from "node:url";
import { waitForVisualReady } from "@openkakutou/web-ui-kit/testing/visual-preset";
import { type Page, expect, test } from "@playwright/test";

/**
 * Runtime check of the controls of a real 3D stage (backlog item 027) on a real
 * browser: `fixtures/cvs2london` has an animated model, camera bounds and a
 * zoom range (zoomout 0.8, zoomin 1). The claim is "this control changes the
 * picture, and Reset gives the first one back", so the canvas is compared with
 * itself, not with a baseline.
 */

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "cvs2london",
);

async function openStage(page: Page): Promise<void> {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(FIXTURE);
  await expect(page.locator(".model-preview__canvas")).toBeVisible();
  // The canvas is there before the model: a picture taken under the "Loading 3D
  // preview…" is one no control gives back.
  await expect(page.locator(".model-preview__loading")).toHaveCount(0);
  await waitForVisualReady(page);
  await expectPictureStill(page);
}

/** Waits for two pictures in a row to be the same: the size of the canvas follows its box a frame after the model is drawn. */
async function expectPictureStill(page: Page): Promise<void> {
  let last = await picture(page);
  await expect
    .poll(async () => {
      const next = await picture(page);
      const same = next.equals(last);
      last = next;
      return same;
    })
    .toBe(true);
}

/** The picture of the model, as bytes. The model draws on demand, so a caller polls. */
function picture(page: Page): Promise<Buffer> {
  return page.locator(".model-preview__canvas").screenshot();
}

async function expectPictureChanged(page: Page, from: Buffer): Promise<void> {
  await expect.poll(async () => (await picture(page)).equals(from)).toBe(false);
}

async function expectPictureBack(page: Page, to: Buffer): Promise<void> {
  await expect.poll(async () => (await picture(page)).equals(to)).toBe(true);
}

function button(page: Page, label: string) {
  return page.locator("wuik-button", { hasText: label });
}

test("the arrow keys move a 3D stage's camera and Reset puts it back", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);

  await page.locator(".background-preview__stack").focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expectPictureChanged(page, first);
  const moved = await picture(page);
  // cvs2london starts on its lowest camera position (boundlow 0), so up is the way.
  await page.keyboard.press("ArrowUp");
  await expectPictureChanged(page, moved);

  await button(page, "Reset").click();
  await expectPictureBack(page, first);
});

test("Step plays the model's animation tick by tick, and Reset goes back to tick 0", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);

  // cvs2london's moving parts (a car crossing in the distance over 23 s) come into
  // view only after about 8 s of ticks (measured: no change up to 480 steps in
  // the game window, one at 480): 600 clicks, made in the page to be quick.
  await page.evaluate(() => {
    const step = [...document.querySelectorAll("wuik-button")].find(
      (element) => element.textContent === "Step",
    ) as HTMLElement;
    for (let i = 0; i < 600; i++) step.click();
  });
  await expectPictureChanged(page, first);

  await button(page, "Reset").click();
  await expectPictureBack(page, first);
});

const timeline = (page: Page) =>
  page.locator(".background-preview__timeline wuik-slider input");
const readout = (page: Page) =>
  page.locator(".background-preview__timeline-readout");

test("the timeline goes to any tick by pointer and by keys, forward and back, to the same picture", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);
  await expect(readout(page)).toHaveText(
    "Tick 0 · 0.00 s · Loop: 1370 ticks (22.83 s)",
  );

  // A jump with the pointer: the slider's value is a tick.
  await timeline(page).fill("700");
  await expect(readout(page)).toContainText("Tick 700 · 11.67 s");
  await expectPictureChanged(page, first);
  const at700 = await picture(page);
  await timeline(page).fill("0");
  await expectPictureBack(page, first);

  // The keys: a second with Page Up, the ends with End and Home, a tick with an arrow.
  await timeline(page).focus();
  await page.keyboard.press("PageUp");
  await expect(readout(page)).toContainText("Tick 60 · 1.00 s");
  await page.keyboard.press("PageDown");
  await expect(readout(page)).toContainText("Tick 0 ·");
  await page.keyboard.press("ArrowRight");
  await expect(readout(page)).toContainText("Tick 1 ·");
  await page.keyboard.press("End");
  await expect(readout(page)).toContainText("Tick 1370 ·");
  await page.keyboard.press("Home");
  await expect(readout(page)).toContainText("Tick 0 ·");
  await expectPictureBack(page, first);

  // The same tick gives the same picture whichever way it is reached.
  await timeline(page).fill("700");
  await expectPictureBack(page, at700);
});

test("playing goes on from the tick the timeline was moved to", async ({
  page,
}) => {
  await openStage(page);

  await timeline(page).fill("600");
  await button(page, "Play").click();

  await expect
    .poll(async () => {
      const text = (await readout(page).textContent()) ?? "";
      return Number(/Tick (\d+)/.exec(text)?.[1] ?? 0);
    })
    .toBeGreaterThan(620);
  await button(page, "Pause").click();
});

test("the fighters' distance zooms the camera out, and Reset puts it back", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);

  await page
    .locator(".background-preview__distance wuik-slider input")
    .fill("1000");
  await expectPictureChanged(page, first);

  await button(page, "Reset").click();
  await expectPictureBack(page, first);
});

test("hiding the model row empties the picture and showing it brings it back", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);

  await page.locator("wuik-tabs [role=tab]", { hasText: "Layers" }).click();
  await page.locator(".background-preview__hide").first().click();
  await page.locator("wuik-tabs [role=tab]", { hasText: "Preview" }).click();
  await expectPictureChanged(page, first);

  await page.locator("wuik-tabs [role=tab]", { hasText: "Layers" }).click();
  await page.locator(".background-preview__hide").first().click();
  await page.locator("wuik-tabs [role=tab]", { hasText: "Preview" }).click();
  await expectPictureBack(page, first);
});

/** What has the focus, from the page down through the shadow roots: tag names, joined. */
function focusChain(page: Page): Promise<string> {
  return page.evaluate(() => {
    const names: string[] = [];
    let element: Element | null = document.activeElement;
    while (element) {
      names.push(element.tagName.toLowerCase());
      element = element.shadowRoot?.activeElement ?? null;
    }
    return names.join(" > ");
  });
}

test("the layer rows and the Details section are reached and used with the keyboard alone", async ({
  page,
}) => {
  await openStage(page);

  // The section list takes the arrow keys; the Layers section is one down.
  await page.locator("wuik-tabs [role=tab]").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.locator("wuik-tabs [role=tab][aria-selected=true]"),
  ).toHaveText("Layers");

  // Tab: the section, its help, the stage, what plays it, the model's row, Hide, Show alone.
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-tab-panel");
  // The "?" beside the heading holds the section's sentence.
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-help-hint > button");
  // The stage is beside the list now: one stop of its own, before the list.
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("div");
  const played: string[] = [];
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("Tab");
    played.push(await focusChain(page));
    if (played.at(-1) === "wuik-list-row > button") break;
  }
  expect(played[0]).toBe("wuik-slider > input");
  expect(played).toContain("wuik-button > button");
  expect(played.at(-1)).toBe("wuik-list-row > button");
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".background-preview__row").first(),
  ).toHaveAttribute("selected", "");
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-button > button");
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".background-preview__hide").first(),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".background-preview__alone").first(),
  ).toHaveAttribute("aria-pressed", "true");

  // The Details section is a focus stop of its own.
  await page.locator("wuik-tabs [role=tab]", { hasText: "Layers" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.locator("wuik-tabs [role=tab][aria-selected=true]"),
  ).toHaveText("Details");
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-tab-panel");
});

const tickOf = async (page: Page): Promise<number> => {
  const text = (await readout(page).textContent()) ?? "";
  return Number(/Tick (\d+)/.exec(text)?.[1] ?? Number.NaN);
};

test("the shortcut keys play, step, go back a tick, reset and zoom, from anywhere on the page", async ({
  page,
}) => {
  test.slow();
  await openStage(page);

  await page.keyboard.press(".");
  await page.keyboard.press(".");
  await page.keyboard.press(".");
  await expect.poll(() => tickOf(page)).toBe(3);
  await page.keyboard.press(",");
  await expect.poll(() => tickOf(page)).toBe(2);
  await page.keyboard.press("r");
  await expect.poll(() => tickOf(page)).toBe(0);

  await page.keyboard.press("p");
  await expect(button(page, "Pause")).toBeVisible();
  await expect.poll(() => tickOf(page)).toBeGreaterThan(5);
  await page.keyboard.press("p");
  await expect(button(page, "Play")).toBeVisible();

  const distance = page.locator(
    ".background-preview__distance wuik-slider input",
  );
  const before = Number(await distance.inputValue());
  await page.keyboard.press("-");
  await expect
    .poll(async () => Number(await distance.inputValue()))
    .toBe(before + 50);
  await page.keyboard.press("=");
  await expect
    .poll(async () => Number(await distance.inputValue()))
    .toBe(before);

  // The page's own keys stay the page's: Space does not play, and a letter typed in the language list is that list's.
  await page.keyboard.press("r");
  const stopped = await tickOf(page);
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  expect(await tickOf(page)).toBe(stopped);
  await page.locator("wuik-locale-switcher select").focus();
  await page.keyboard.press("p");
  await expect(button(page, "Play")).toBeVisible();
});

test("the speed changes how fast it plays: a quarter and double, over the same second", async ({
  page,
}) => {
  await openStage(page);
  const speed = page.locator(".background-preview__speed select");

  await speed.selectOption("0.25");
  await button(page, "Play").click();
  await page.waitForTimeout(2000);
  await button(page, "Pause").click();
  const slow = await tickOf(page);

  await button(page, "Reset").click();
  await speed.selectOption("2");
  await button(page, "Play").click();
  await page.waitForTimeout(2000);
  await button(page, "Pause").click();
  const fast = await tickOf(page);

  // Two seconds: 30 ticks at a quarter, 240 at double (the frames are clamped, so allow the clock's slack).
  expect(slow).toBeLessThan(60);
  expect(fast).toBeGreaterThan(slow * 3);
});

test("the theme switch changes the page's theme, on the first screen and in the toolbar, and keeps it", async ({
  page,
}) => {
  await page.goto("/");
  const theme = () =>
    page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  const first = await theme();
  await page.locator("wuik-theme-switch").click();
  const toggled = await theme();
  expect(toggled).not.toBe(first);

  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(FIXTURE);
  await expect(page.locator(".model-preview__canvas")).toBeVisible();
  expect(await theme()).toBe(toggled);
  await page.locator("wuik-theme-switch").click();
  expect(await theme()).toBe(first);
  await page.reload();
  expect(await theme()).toBe(first);
});
