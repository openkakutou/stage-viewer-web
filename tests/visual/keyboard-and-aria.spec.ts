import path from "node:path";
import { fileURLToPath } from "node:url";
import { waitForVisualReady } from "@openkakutou/web-ui-kit/testing/visual-preset";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * What a keyboard user and a screen reader are given, in the real browser:
 * the accessibility tree Chromium builds for each screen (Playwright's
 * `ariaSnapshot`, kept as a YAML file per screen, made in the pinned
 * container like the baselines: delete a file to make it again, then read
 * it), and the Tab walk of the screens, counted. Same approach as web-ui-kit's
 * `tests/visual/aria-tree.spec.ts`.
 */

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "dengeki-subway",
);

async function loadStage(page: Page): Promise<void> {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(FIXTURE);
  await expect(page.locator(".background-preview__stack")).toBeVisible();
  await expect(
    page.locator(".background-preview__stack .background-preview__canvas"),
  ).toBeVisible();
  // The sprites arrive one by one: the picture is whole when the status is gone.
  await expect(page.locator(".background-preview__status")).toHaveCount(0, {
    timeout: 90_000,
  });
  await waitForVisualReady(page);
}

/** The control that has the focus, down through the shadow roots: its role and name. */
async function focusedControl(page: Page): Promise<string> {
  return page.evaluate(() => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    if (!active || active === document.body) return "body";
    const host = (active.getRootNode() as ShadowRoot).host ?? active;
    const named =
      host.getAttribute?.("aria-label") ?? active.getAttribute("aria-label");
    return `${host.localName}: ${named ?? active.textContent?.trim() ?? ""}`;
  });
}

async function tabsToLeaveSection(
  page: Page,
  sectionLabel: string,
): Promise<string[]> {
  await page.getByRole("tab", { name: sectionLabel }).click();
  await page.getByRole("tab", { name: sectionLabel }).focus();
  const stops: string[] = [];
  for (let press = 0; press < 80; press += 1) {
    await page.keyboard.press("Tab");
    const control = await focusedControl(page);
    if (control === "body") break;
    stops.push(control);
  }
  return stops;
}

test("the launch screen has the accessibility tree its snapshot says", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("body")).toMatchAriaSnapshot({
    name: "launch.aria.yml",
  });
});

test("the toolbar and each section have the accessibility tree their snapshot says", async ({
  page,
}) => {
  await loadStage(page);
  await expect(
    page.locator('wuik-toolbar[slot="toolbar"]'),
  ).toMatchAriaSnapshot({
    name: "toolbar.aria.yml",
  });
  for (const [index, id] of [
    "preview",
    "layers",
    "details",
    "files",
  ].entries()) {
    await page.locator('wuik-tabs [role="tab"]').nth(index).click();
    await expect(
      page.locator("wuik-tab-panel:not([hidden])"),
    ).toMatchAriaSnapshot({
      name: `section-${id}.aria.yml`,
    });
  }
});

test("the Open dialog and the Shortcuts dialog have the tree their snapshot says", async ({
  page,
}) => {
  await loadStage(page);
  await page.locator('[data-action="open-stage"]').click();
  await expect(
    page.locator(".workspace-shell__open-dialog"),
  ).toMatchAriaSnapshot({
    name: "dialog-open.aria.yml",
  });
  await page.keyboard.press("Escape");
  await page.locator('[data-action="shortcuts"]').click();
  await expect(
    page.locator(".workspace-shell__shortcuts-dialog"),
  ).toMatchAriaSnapshot({
    name: "dialog-shortcuts.aria.yml",
  });
});

test("the Layers list takes a handful of Tab presses to cross, not three for each of its rows", async ({
  page,
}) => {
  await loadStage(page);
  const stops = await tabsToLeaveSection(page, "Layers");
  // The panel, its help, the stage (one stop); what plays it and frames it (the
  // timeline, Play, Step, Reset, the speed, the view, the distance, the marks);
  // the list (one stop), then the three actions of the row that is current (Hide, Show alone, See the source).
  expect(stops).toHaveLength(15);
  expect(stops.filter((stop) => stop.startsWith("wuik-list-row"))).toHaveLength(
    1,
  );
  const row = stops.findIndex((stop) => stop.startsWith("wuik-list-row"));
  expect(stops.slice(row + 1)).toHaveLength(3);
});

test("the arrow keys walk the layers, and the actions of the row that has the focus follow it", async ({
  page,
}) => {
  await loadStage(page);
  await page.getByRole("tab", { name: "Layers" }).click();
  const rows = page.locator("wuik-list-row");
  await rows.nth(0).locator("button").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(2).locator("button")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page
      .getByRole("button", {
        name: /^Hide 0 · normal · layer 0 · \(-1000, 1310\)/,
      })
      .first(),
  ).toBeFocused();
});

test("on a 390 px screen the toolbar takes two rows at most", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadStage(page);
  const toolbar = page.locator('wuik-toolbar[slot="toolbar"]');
  const box = await toolbar.boundingBox();
  if (!box) throw new Error("the toolbar has no box");
  // A control is 34 px tall: two rows and their gaps are under 100 px, three are not.
  expect(box.height).toBeLessThan(110);
  // The visible controls of the toolbar (the dialogs it holds are closed: no box).
  const tops = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        'wuik-toolbar[slot="toolbar"] wuik-button, wuik-toolbar[slot="toolbar"] wuik-theme-switch, wuik-toolbar[slot="toolbar"] wuik-locale-switcher',
      ),
    ]
      .map((el) => el.getBoundingClientRect())
      .filter((rect) => rect.height > 0)
      .map((rect) => Math.round(rect.top)),
  );
  // One row for the actions: their tops differ by a few pixels at most (a select is shorter than a button).
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(10);
});

test("the stage is beside the Layers list, so that choosing a layer outlines it in sight", async ({
  page,
}) => {
  await loadStage(page);
  await page.getByRole("tab", { name: "Layers" }).click();
  const stage = page.locator(
    ".layers-layout__stage .background-preview__stack",
  );
  const list = page.locator(".layers-layout__list");
  await expect(stage).toBeVisible();
  await expect(list).toBeVisible();
  const stageBox = await stage.boundingBox();
  const listBox = await list.boundingBox();
  if (!stageBox || !listBox) throw new Error("no box");
  expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(listBox.x + 1);
  // Choosing a layer draws its outline on the stage the same moment, in sight.
  await page.locator("wuik-list-row").nth(2).click();
  await expect(page.locator("wuik-list-row").nth(2)).toHaveAttribute(
    "selected",
    "",
  );
  await expect(stage).toBeVisible();
  // And back in the Preview the stage is where it was.
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(
    page.locator(
      ".workspace-shell__section-content--preview .background-preview__stack",
    ),
  ).toBeVisible();
});

test("on a 390 px screen the stage is above the Layers list, which scrolls on its own", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadStage(page);
  await page.getByRole("tab", { name: "Layers" }).click();
  const stage = page.locator(
    ".layers-layout__stage .background-preview__stack",
  );
  const list = page.locator(".layers-layout__list");
  await expect(stage).toBeVisible();
  const stageBox = await stage.boundingBox();
  const listBox = await list.boundingBox();
  if (!stageBox || !listBox) throw new Error("no box");
  expect(stageBox.y + stageBox.height).toBeLessThanOrEqual(listBox.y + 1);
  expect(listBox.height).toBeGreaterThan(120);
  expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(390);
});
