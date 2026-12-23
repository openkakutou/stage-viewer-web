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
  await waitForVisualReady(page);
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

test("the fighters' distance zooms the camera out, and Reset puts it back", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);

  await page.locator("wuik-slider input").fill("100");
  await expectPictureChanged(page, first);

  await button(page, "Reset").click();
  await expectPictureBack(page, first);
});

test("hiding the model row empties the picture and showing it brings it back", async ({
  page,
}) => {
  await openStage(page);
  const first = await picture(page);

  await page.locator("wuik-tabs button", { hasText: "Layers" }).click();
  await page.locator(".background-preview__hide").first().click();
  await page.locator("wuik-tabs button", { hasText: "Preview" }).click();
  await expectPictureChanged(page, first);

  await page.locator("wuik-tabs button", { hasText: "Layers" }).click();
  await page.locator(".background-preview__hide").first().click();
  await page.locator("wuik-tabs button", { hasText: "Preview" }).click();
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
  await page.locator("wuik-tabs button").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("wuik-tabs button[aria-selected=true]")).toHaveText(
    "Layers",
  );

  // Tab: the section, the model's row, Hide, Show alone.
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-tab-panel");
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-list-row > button");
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
  await page.locator("wuik-tabs button", { hasText: "Layers" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("wuik-tabs button[aria-selected=true]")).toHaveText(
    "Details",
  );
  await page.keyboard.press("Tab");
  expect(await focusChain(page)).toBe("wuik-tab-panel");
});
