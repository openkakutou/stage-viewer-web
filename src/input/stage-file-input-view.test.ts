import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import { resetWasmBridgeForTests } from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import { renderStageFileInput } from "./stage-file-input-view.ts";

const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testBridgeOptions: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "stage.wasm"))),
};

const testdataDir = path.resolve(import.meta.dirname, "..", "wasm", "testdata");
const sampleDefText = readFileSync(
  path.join(testdataDir, "sample.def"),
  "utf-8",
);

/** A file and its path relative to the folder's parent, as `<wuik-file-drop-zone directory>` reports them. */
function entry(name: string, relativePath: string, contents = "x") {
  return { file: new File([contents], name), relativePath };
}

type Entry = ReturnType<typeof entry>;

function status(root: HTMLElement): HTMLElement {
  return root.querySelector('[role="status"]') as HTMLElement;
}

function dropZone(root: HTMLElement): HTMLElement {
  return root.querySelector("wuik-file-drop-zone") as HTMLElement;
}

function dispatchSelected(root: HTMLElement, entries: Entry[]): void {
  dropZone(root).dispatchEvent(
    new CustomEvent("wuik-files-selected", {
      detail: {
        files: entries.map((e) => e.file),
        paths: entries.map((e) => e.relativePath),
      },
      bubbles: true,
    }),
  );
}

async function selectFolder(
  root: HTMLElement,
  entries: Entry[],
): Promise<void> {
  dispatchSelected(root, entries);
  await vi.waitFor(
    () => {
      if (status(root).textContent?.includes("Reading")) {
        throw new Error("still loading");
      }
    },
    { timeout: 5000 },
  );
}

const stageEntry = () => entry("stage.def", "pack/stage.def", sampleDefText);
const sheetEntry = () => entry("stage0.sff", "pack/stage0.sff", "sff-bytes");

function render(onLoaded = vi.fn()): HTMLElement {
  const root = document.createElement("div");
  renderStageFileInput(root, { onLoaded, bridgeOptions: testBridgeOptions });
  return root;
}

describe("renderStageFileInput", () => {
  beforeEach(() => {
    resetWasmBridgeForTests();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("offers the kit's folder drop zone in the idle state, with a folder-specific prompt", () => {
    const root = render();

    expect(dropZone(root).hasAttribute("directory")).toBe(true);
    expect(dropZone(root).textContent?.toLowerCase()).toContain("folder");
    expect(root.querySelector('input[type="file"]')).toBeNull();
    expect(dropZone(root).hasAttribute("error")).toBe(false);
  });

  it("shows a spinner while the folder's stage is loading, hides it once resolved", async () => {
    const onLoaded = vi.fn();
    const root = render(onLoaded);

    dispatchSelected(root, [stageEntry(), sheetEntry()]);

    const spinner = status(root).querySelector("wuik-spinner") as HTMLElement;
    expect(spinner.hidden).toBe(false);
    expect(dropZone(root).hasAttribute("disabled")).toBe(true);
    await vi.waitFor(
      () => {
        expect(onLoaded).toHaveBeenCalledTimes(1);
      },
      { timeout: 5000 },
    );
    expect(spinner.hidden).toBe(true);
    expect(dropZone(root).hasAttribute("disabled")).toBe(false);
  });

  it("auto-loads and reports success when exactly one candidate is picked, with its sprite sheet resolved", async () => {
    const onLoaded = vi.fn();
    const root = render(onLoaded);

    await selectFolder(root, [stageEntry(), sheetEntry()]);

    expect(onLoaded).toHaveBeenCalledTimes(1);
    const [result] = onLoaded.mock.calls[0];
    expect(result.fileName).toBe("stage.def");
    expect(result.sffFileName).toBe("stage0.sff");
    expect(status(root).textContent).toContain("stage.def");
    expect(status(root).textContent).toContain("stage0.sff");
    expect(dropZone(root).hasAttribute("error")).toBe(false);
  });

  it("asks which .def is the stage when several are found, then loads the chosen one", async () => {
    const onLoaded = vi.fn();
    const root = render(onLoaded);

    await selectFolder(root, [
      stageEntry(),
      entry("alt.def", "pack/alt.def", sampleDefText),
      sheetEntry(),
    ]);

    expect(status(root).textContent).toContain("2");
    const options = root.querySelectorAll("wuik-radio-option");
    expect(Array.from(options).map((o) => o.textContent)).toEqual([
      "pack/stage.def",
      "pack/alt.def",
    ]);
    const group = root.querySelector("wuik-radio-group") as HTMLElement;
    const confirmButton = root.querySelector(
      '[data-action="confirm-selection"]',
    ) as HTMLElement;
    expect(confirmButton.hasAttribute("disabled")).toBe(true);

    group.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value: "0" } }),
    );
    expect(confirmButton.hasAttribute("disabled")).toBe(false);
    confirmButton.dispatchEvent(new Event("click", { bubbles: true }));

    await vi.waitFor(
      () => {
        expect(onLoaded).toHaveBeenCalledTimes(1);
      },
      { timeout: 5000 },
    );
    expect(onLoaded.mock.calls[0][0].relativePath).toBe("pack/stage.def");
  });

  it("puts the drop zone in its error state, with a recovery action, when no .def file is found", async () => {
    const root = render();

    await selectFolder(root, [entry("readme.txt", "pack/readme.txt")]);

    expect(status(root).textContent?.toLowerCase()).toContain(".def");
    expect(dropZone(root).getAttribute("error")).toBe(
      "This folder could not be loaded.",
    );
    const resetButton = root.querySelector(
      '[data-action="reset"]',
    ) as HTMLElement;
    expect(resetButton.hidden).toBe(false);
  });

  it("says clearly that the file chosen is not a stage when it has no [BGDef] section", async () => {
    const root = render();

    await selectFolder(root, [
      entry("stage.def", "pack/stage.def", "[Info]\nname = A character\n"),
    ]);

    expect(status(root).textContent).toBe(
      "stage.def is not a stage: it has no [BGDef] section.",
    );
    expect(dropZone(root).hasAttribute("error")).toBe(true);
  });

  it("says it in French after a live locale change", async () => {
    await initAppI18n();
    const root = render();
    await selectFolder(root, [
      entry("stage.def", "pack/stage.def", "[BGDef\nspr = x\n"),
    ]);

    const instance = await initAppI18n();
    await instance.changeLanguage("fr");

    expect(status(root).textContent).toBe(
      "stage.def n'est pas un stage : il n'a pas de section [BGDef].",
    );
    await instance.changeLanguage("en");
  });

  it("names the exact referenced file when the sprite sheet can't be found anywhere in the folder", async () => {
    const root = render();

    await selectFolder(root, [stageEntry()]);

    expect(status(root).textContent).toContain("stage0.sff");
    expect(dropZone(root).hasAttribute("error")).toBe(true);
  });

  it("reports ambiguity when more than one file matches the referenced sprite sheet name", async () => {
    const root = render();

    await selectFolder(root, [
      stageEntry(),
      entry("stage0.sff", "pack/a/stage0.sff", "a"),
      entry("stage0.sff", "pack/b/stage0.sff", "b"),
    ]);

    expect(status(root).textContent?.toLowerCase()).toContain("stage0.sff");
    expect(dropZone(root).hasAttribute("error")).toBe(true);
  });

  it("choosing another folder clears the error and resets and focuses the drop zone", async () => {
    const root = render();
    await selectFolder(root, [entry("readme.txt", "pack/readme.txt")]);
    const zone = dropZone(root) as HTMLElement & {
      reset: () => void;
      focus: () => void;
    };
    zone.reset = vi.fn();
    zone.focus = vi.fn();

    (root.querySelector('[data-action="reset"]') as HTMLElement).dispatchEvent(
      new Event("click", { bubbles: true }),
    );

    expect(status(root).textContent).toBe("");
    expect(zone.hasAttribute("error")).toBe(false);
    expect(zone.reset).toHaveBeenCalledTimes(1);
    expect(zone.focus).toHaveBeenCalledTimes(1);
  });

  it("re-renders an already-shown error message in the new language on a live locale change", async () => {
    await initAppI18n();
    const root = render();

    await selectFolder(root, [entry("readme.txt", "pack/readme.txt")]);
    expect(status(root).textContent).toContain(".def file found");

    const instance = await initAppI18n();
    await instance.changeLanguage("fr");
    expect(status(root).textContent).toContain(".def trouvé");
    expect(dropZone(root).textContent).toContain("Sélectionnez");
    expect(dropZone(root).getAttribute("error")).toBe(
      "Ce dossier n'a pas pu être chargé.",
    );

    await instance.changeLanguage("en");
  });
});
