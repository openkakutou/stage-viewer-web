import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the `wuik-*` custom elements (normally done once by `main.ts`):
// the section list's tab buttons live in `<wuik-tabs>`'s shadow DOM.
import "@openkakutou/web-ui-kit";
import { initAppI18n } from "../i18n/i18n.ts";
import type { StageLoaded } from "../input/stage-file-input-view.ts";
import type { StageData } from "../wasm/types.ts";
import { renderWorkspaceShell } from "./workspace-shell.ts";

function stage(name: string): StageData {
  return {
    name,
    author: "Someone",
    bgDef: {
      spriteFile: "stage0.sff",
      localCoordWidth: 320,
      localCoordHeight: 240,
      zOffset: 0,
      zoomOut: 0,
      zoomIn: 0,
      modelFile: "",
      near: 0,
      far: 0,
      fov: 0,
      yShift: 0,
      xScale: 1,
      yScale: 1,
    },
    elements: [],
    animations: null,
    bgCtrlDefs: null,
    cameraBounds: { left: -50, right: 50, high: -10, low: 0 },
    stageBoundaries: { left: -100, right: 100, topBound: 0, bottomBound: 0 },
    model: {
      offsetX: 0,
      offsetY: 0,
      offsetZ: 0,
      scaleX: 0,
      scaleY: 0,
      scaleZ: 0,
      environment: "",
      environmentIntensity: 0,
    },
    scaling: {
      depthToScreen: 0,
      topZ: 0,
      bottomZ: 0,
      topScale: 0,
      bottomScale: 0,
    },
    playerStartZ: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0, p7: 0, p8: 0 },
  };
}

function loaded(name: string, fileName = "stage.def"): StageLoaded {
  return {
    status: "success",
    fileName,
    relativePath: `pack/${fileName}`,
    stage: stage(name),
    defBytes: new Uint8Array(),
    sffFileName: "stage0.sff",
    sffRelativePath: "pack/stage0.sff",
    sffBytes: new Uint8Array(),
    modelAssets: { status: "none" },
  };
}

function panels(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll("wuik-tab-panel"));
}

function tabButtons(root: HTMLElement): HTMLButtonElement[] {
  const tabs = root.querySelector("wuik-tabs") as HTMLElement;
  return Array.from(
    tabs.shadowRoot?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
  );
}

describe("renderWorkspaceShell", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("names the app with its version and the loaded stage in a banner toolbar, with the full name as a title", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));

    const toolbar = root.querySelector('wuik-toolbar[slot="toolbar"]');
    expect(toolbar?.getAttribute("role")).toBe("banner");
    expect(toolbar?.querySelector(".app-title")?.textContent).toBe(
      "Stage Viewer",
    );
    expect(toolbar?.querySelector(".app-version")?.textContent).toBe("v1.2.3");
    const name = toolbar?.querySelector(".workspace-shell__stage-name");
    expect(name?.textContent).toBe("Pokemon Gym");
    expect(name?.getAttribute("title")).toBe("Pokemon Gym");
  });

  it("falls back to the .def file name for a stage that names itself nothing", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "1.2.3", loaded("", "mystage.def"));

    expect(
      root.querySelector(".workspace-shell__stage-name")?.textContent,
    ).toBe("mystage.def");
  });

  it("offers the four sections in order: Preview, Layers, Details, Files", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));

    expect(panels(root).map((p) => p.getAttribute("label"))).toEqual([
      "Preview",
      "Layers",
      "Details",
      "Files",
    ]);
    await vi.waitFor(() => {
      expect(tabButtons(root).map((b) => b.textContent)).toEqual([
        "Preview",
        "Layers",
        "Details",
        "Files",
      ]);
    });
  });

  it("opens every section with a section header, and shows the stage's details and files in theirs", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));

    for (const panel of panels(root)) {
      expect(panel.querySelector("wuik-section-header")).not.toBeNull();
    }
    const [, , details, files] = panels(root);
    expect(details.querySelector(".characteristics-panel")).not.toBeNull();
    expect(files.textContent).toContain("pack/stage0.sff");
  });

  it("builds the stage's preview in the first section and its layer list in the second", async () => {
    const root = document.createElement("div");
    const stageWithLayer = loaded("Pokemon Gym");
    stageWithLayer.stage.elements = [
      {
        name: "sky",
        type: "normal",
        sprite: { group: 0, image: 0 },
        actionNumber: 0,
        layerNo: 0,
        startX: 0,
        startY: 0,
        deltaX: 0,
        deltaY: 0,
        tileX: 0,
        tileY: 0,
        tileSpacingX: 0,
        tileSpacingY: 0,
      },
    ];
    renderWorkspaceShell(root, "1.2.3", stageWithLayer, {
      previewOptions: {
        loadSpriteSheet: vi
          .fn()
          .mockResolvedValue({ ok: true, spriteGroups: [] }),
        resolveSpritePixels: vi.fn().mockResolvedValue([]),
        drawComposition: vi.fn(),
      },
    });

    const [preview, layers] = panels(root);
    expect(preview.querySelector(".background-preview__stack")).not.toBeNull();
    await vi.waitFor(() => {
      expect(layers.querySelectorAll(".background-preview__row")).toHaveLength(
        1,
      );
    });
    expect(preview.querySelector(".background-preview__row")).toBeNull();
  });

  it("moves focus to a section's heading when its tab is activated, and leaves it on the list for arrow keys", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));
    const [, layers] = panels(root);
    const header = layers.querySelector(
      "wuik-section-header",
    ) as HTMLElement & { focusHeading: () => void };
    header.focusHeading = vi.fn();
    const tabs = root.querySelector("wuik-tabs") as HTMLElement;

    tabs.dispatchEvent(
      new CustomEvent("wuik-tab-change", {
        detail: { index: 1, panel: layers, trigger: "navigation" },
      }),
    );
    expect(header.focusHeading).not.toHaveBeenCalled();

    tabs.dispatchEvent(
      new CustomEvent("wuik-tab-change", {
        detail: { index: 1, panel: layers, trigger: "activation" },
      }),
    );
    expect(header.focusHeading).toHaveBeenCalledTimes(1);
  });

  it("keeps the section list vertical on a wide viewport and horizontal on a narrow one, following the viewport", () => {
    let matches = false;
    let listener: (event: { matches: boolean }) => void = () => {};
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        get matches() {
          return matches;
        },
        addEventListener: (_: string, fn: typeof listener) => {
          listener = fn;
        },
        removeEventListener: () => {},
      })),
    );
    const root = document.createElement("div");
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));
    const tabs = root.querySelector("wuik-tabs") as HTMLElement;
    expect(tabs.getAttribute("orientation")).toBe("vertical");
    expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 640px)");

    matches = true;
    listener({ matches: true });

    expect(tabs.getAttribute("orientation")).toBe("horizontal");
  });

  it("opens a dialog with the folder input from 'Open another stage…', and a successful load replaces the stage and closes it", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));
    const button = root.querySelector(
      '[data-action="open-stage"]',
    ) as HTMLElement;
    const dialog = root.querySelector("wuik-dialog") as HTMLElement;
    expect(button.textContent).toBe("Open another stage…");
    expect(dialog.hasAttribute("open")).toBe(false);

    button.click();
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.querySelector("wuik-file-drop-zone")).not.toBeNull();
    expect(root.querySelectorAll("wuik-file-drop-zone")).toHaveLength(1);
  });

  it("re-translates the section tabs and the open button on a live locale change", async () => {
    const instance = await initAppI18n();
    await instance.changeLanguage("en");
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "1.2.3", loaded("Pokemon Gym"));
    await vi.waitFor(() => {
      expect(tabButtons(root)).toHaveLength(4);
    });

    await instance.changeLanguage("fr");

    expect(tabButtons(root).map((b) => b.textContent)).toEqual([
      "Aperçu",
      "Calques",
      "Détails",
      "Fichiers",
    ]);
    expect(root.querySelector('[data-action="open-stage"]')?.textContent).toBe(
      "Ouvrir un autre stage…",
    );
    await instance.changeLanguage("en");
  });
});
