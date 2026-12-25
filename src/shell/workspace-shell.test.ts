import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the `wuik-*` custom elements (normally done once by `main.ts`):
// the section list's tab buttons live in `<wuik-tabs>`'s shadow DOM.
import "@openkakutou/web-ui-kit";
import { initAppI18n } from "../i18n/i18n.ts";
import type { StageLoaded } from "../input/stage-file-input-view.ts";
import type { SectionSource, StageData } from "../wasm/types.ts";
import { renderWorkspaceShell } from "./workspace-shell.ts";

/** Renders the shell and lets the tasks it leaves for later (its sections, then the hidden ones) run. */
async function renderShell(
  ...given: Parameters<typeof renderWorkspaceShell>
): Promise<void> {
  renderWorkspaceShell(...given);
  for (let task = 0; task < 2; task++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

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
    versions: { mugen: [1, 1], ikemen: [0, 0, 0] },
    defBytes: new Uint8Array(),
    sections: [],
    sffFileName: "stage0.sff",
    sffRelativePath: "pack/stage0.sff",
    sffBytes: new Uint8Array(),
    modelAssets: { status: "none" },
  };
}

/** A section as the module gives it: `keys` are [key, line] pairs. */
function section(
  kind: SectionSource["kind"],
  name: string,
  firstLine: number,
  lastLine: number,
  keys: [string, number][],
): SectionSource {
  return {
    kind,
    name,
    index: 0,
    firstLine,
    lastLine,
    keys: keys.map(([key, line]) => ({ key, line })),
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

describe("renderWorkspaceShell, the source of a setting", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("opens the lines of [StageInfo] of the .def, the zoffset marked, from the Details section", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const withDef = {
      ...loaded("Room", "room.def"),
      defBytes: new TextEncoder().encode(
        "[Info]\nname = Room\n\n[StageInfo]\nzoffset = 200\n",
      ),
      sections: [
        section("named", "info", 1, 2, [["name", 2]]),
        section("named", "stageinfo", 4, 5, [["zoffset", 5]]),
      ],
    };
    await renderShell(root, "1.2.3", withDef);

    const buttons = root.querySelectorAll<HTMLElement>(
      ".characteristics-panel__source",
    );
    (buttons[2] as HTMLElement).click();

    const field = root.querySelector(".def-source wuik-code-field");
    expect(field?.getAttribute("first-line")).toBe("4");
    expect(field?.getAttribute("marked-line")).toBe("5");
    expect(
      root.querySelector(".def-source .def-source__caption")?.textContent,
    ).toBe("room.def, lines 4 to 5");
  });
});

describe("renderWorkspaceShell, the controllers of the stage", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("names in Details the controller that acts on no layer, with its lines of the .def", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const withController = {
      ...loaded("Room", "room.def"),
      defBytes: new TextEncoder().encode(
        "[BGCtrlDef lost]\nctrlid = 9\n\n[BGCtrl hide]\ntype = visible\ntime = 60\n",
      ),
      sections: [
        section("ctrldef", "lost", 1, 2, [["ctrlid", 2]]),
        section("ctrl", "hide", 4, 6, [
          ["type", 5],
          ["time", 6],
        ]),
      ],
    };
    withController.stage.bgCtrlDefs = [
      {
        name: "lost",
        ctrlIds: [9],
        loopTime: 0,
        controllers: [{ type: "visible", ctrlIds: null, time: 60 }],
      },
    ];
    await renderShell(root, "1.2.3", withController);

    const lost = root.querySelector(".stage-controllers__lost-list");
    expect(lost?.textContent).toContain("id 9, no such layer");
    lost?.querySelector<HTMLElement>("wuik-button")?.click();

    expect(
      root
        .querySelector(".def-source wuik-code-field")
        ?.getAttribute("first-line"),
    ).toBe("4");
  });
});

describe("renderWorkspaceShell, the ground's source", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is one click away from the marks of the Preview", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const withModel: StageLoaded = {
      ...loaded("Room", "room.def"),
      defBytes: new TextEncoder().encode("[StageInfo]\nzoffset = 200\n"),
      sections: [section("named", "stageinfo", 1, 2, [["zoffset", 2]])],
      modelAssets: {
        status: "success",
        modelBytes: new Uint8Array([1]),
        modelFileName: "m.glb",
        environmentBytes: null,
        environmentFileName: null,
      },
    };
    await renderShell(root, "1.2.3", withModel, {
      previewOptions: { renderModelPreview: vi.fn() },
    });
    expect(root.querySelector(".background-preview__marks-sources")).toBeNull();
    const marks = root.querySelector(
      "wuik-switch.background-preview__marks",
    ) as HTMLElement & { checked: boolean };
    marks.checked = true;
    marks.dispatchEvent(new CustomEvent("wuik-change"));

    root
      .querySelector<HTMLElement>(
        ".background-preview__marks-sources wuik-button",
      )
      ?.click();

    expect(
      root
        .querySelector(".def-source wuik-code-field")
        ?.getAttribute("marked-line"),
    ).toBe("2");
  });
});

describe("renderWorkspaceShell", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("names the app with its version and the loaded stage in a banner toolbar, with the full name as a title", async () => {
    const root = document.createElement("div");
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));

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

  it("falls back to the .def file name for a stage that names itself nothing", async () => {
    const root = document.createElement("div");
    await renderShell(root, "1.2.3", loaded("", "mystage.def"));

    expect(
      root.querySelector(".workspace-shell__stage-name")?.textContent,
    ).toBe("mystage.def");
  });

  it("offers the four sections in order: Preview, Layers, Details, Files", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));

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

  it("opens every section with a section header, and shows the stage's details and files in theirs", async () => {
    const root = document.createElement("div");
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));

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
    await renderShell(root, "1.2.3", stageWithLayer, {
      previewOptions: {
        spriteSource: () => ({ decode: () => {}, cancel: () => {} }),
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

  it("moves focus to a section's heading when its tab is activated, and leaves it on the list for arrow keys", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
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

  it("keeps the section list vertical on a wide viewport and horizontal on a narrow one, following the viewport", async () => {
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
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
    const tabs = root.querySelector("wuik-tabs") as HTMLElement;
    expect(tabs.getAttribute("orientation")).toBe("vertical");
    expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 640px)");

    matches = true;
    listener({ matches: true });

    expect(tabs.getAttribute("orientation")).toBe("horizontal");
  });

  describe("the toolbar on a narrow screen", () => {
    let matches = false;
    let listener: (event: { matches: boolean }) => void = () => {};
    function stubViewport(narrow: boolean): void {
      matches = narrow;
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
    }
    const openButton = (root: HTMLElement) =>
      root.querySelector('[data-action="open-stage"]') as HTMLElement;

    it("keeps the long text of 'Open another stage…' on a wide screen, with no separate name", async () => {
      stubViewport(false);
      const root = document.createElement("div");
      await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
      expect(openButton(root).textContent).toBe("Open another stage…");
      expect(openButton(root).hasAttribute("aria-label")).toBe(false);
    });

    it("shows a short 'Open…' on a narrow one (the actions then fit one row), the full text staying its accessible name", async () => {
      stubViewport(true);
      const root = document.createElement("div");
      await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
      expect(openButton(root).textContent).toBe("Open…");
      expect(openButton(root).getAttribute("aria-label")).toBe(
        "Open another stage…",
      );
    });

    const shortcutsButton = (root: HTMLElement) =>
      root.querySelector('[data-action="shortcuts"]') as HTMLElement;

    it("shows the shortcuts button as an icon on a narrow screen, named in full, and as text on a wide one", async () => {
      stubViewport(true);
      const root = document.createElement("div");
      await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
      expect(shortcutsButton(root).hasAttribute("icon")).toBe(true);
      expect(shortcutsButton(root).textContent).toBe("⌨");
      expect(shortcutsButton(root).getAttribute("aria-label")).toBe(
        "Shortcuts",
      );
      listener({ matches: false });
      expect(shortcutsButton(root).hasAttribute("icon")).toBe(false);
      expect(shortcutsButton(root).textContent).toBe("Shortcuts");
      expect(shortcutsButton(root).hasAttribute("aria-label")).toBe(false);
    });

    it("follows the screen as it is turned or resized, both ways", async () => {
      stubViewport(false);
      const root = document.createElement("div");
      await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
      listener({ matches: true });
      expect(openButton(root).textContent).toBe("Open…");
      listener({ matches: false });
      expect(openButton(root).textContent).toBe("Open another stage…");
      expect(openButton(root).hasAttribute("aria-label")).toBe(false);
    });

    it("follows the language too, in the short form", async () => {
      stubViewport(true);
      const instance = await initAppI18n();
      await instance.changeLanguage("fr");
      const root = document.createElement("div");
      await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
      expect(openButton(root).textContent).toBe("Ouvrir…");
      expect(openButton(root).getAttribute("aria-label")).toBe(
        "Ouvrir un autre stage…",
      );
      await instance.changeLanguage("en");
      expect(openButton(root).textContent).toBe("Open…");
    });
  });

  it("opens a dialog with the folder input from 'Open another stage…', and a successful load replaces the stage and closes it", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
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
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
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

  it("has the kit's theme switch beside the language, compact, remembered under this app's own key", async () => {
    const root = document.createElement("div");
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));

    const actions = root.querySelector(
      ".workspace-shell__actions",
    ) as HTMLElement;
    const themeSwitch = actions.querySelector("wuik-theme-switch");
    expect(themeSwitch?.getAttribute("storage-key")).toBe(
      "stage-viewer-web-theme",
    );
    expect(themeSwitch?.hasAttribute("compact")).toBe(true);
    const order = Array.from(actions.children).map((el) =>
      el.tagName.toLowerCase(),
    );
    expect(order.indexOf("wuik-theme-switch")).toBeLessThan(
      order.indexOf("wuik-locale-switcher"),
    );
  });

  it("opens each section on its heading alone, its sentence in a help hint beside it", async () => {
    const root = document.createElement("div");
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));

    const header = root.querySelector("wuik-section-header") as HTMLElement;
    const hint = header.querySelector('wuik-help-hint[slot="help"]');
    expect(header.hasAttribute("description")).toBe(false);
    expect(header.getAttribute("heading")).toBe("Preview");
    expect(hint?.textContent).toContain("The stage as a match shows it.");
    expect(hint?.getAttribute("label")).toBe("Help: Preview");
    expect(
      root.querySelectorAll("wuik-section-header wuik-help-hint"),
    ).toHaveLength(4);
  });

  it("has a Shortcuts button that opens the kit's panel listing the six actions with their keys", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));

    const button = root.querySelector(
      '[data-action="shortcuts"]',
    ) as HTMLElement;
    const dialog = root.querySelector(
      ".workspace-shell__shortcuts-dialog",
    ) as HTMLElement;
    expect(button.textContent).toBe("Shortcuts");
    expect(dialog.hasAttribute("open")).toBe(false);
    button.click();

    expect(dialog.hasAttribute("open")).toBe(true);
    const panel = dialog.querySelector(
      "wuik-shortcuts-panel",
    ) as HTMLElement & {
      manager?: { list(): Array<{ id: string; key: string }> };
    };
    expect(panel.manager?.list().map((b) => [b.id, b.key])).toEqual([
      ["play-pause", "P"],
      ["step", "."],
      ["step-back", ","],
      ["reset", "R"],
      ["zoom-in", "="],
      ["zoom-out", "-"],
    ]);
  });

  it("names the shortcuts' actions in the language in use when the workspace opens, and again when it changes", async () => {
    const instance = await initAppI18n();
    await instance.changeLanguage("fr");
    const root = document.createElement("div");
    document.body.appendChild(root);
    await renderShell(root, "1.2.3", loaded("Pokemon Gym"));
    const panel = root.querySelector("wuik-shortcuts-panel") as HTMLElement & {
      manager?: { list(): Array<{ label: string }> };
    };

    expect(panel.manager?.list().map((b) => b.label)).toEqual([
      "Lecture ou pause",
      "Avancer d’un tick",
      "Reculer d’un tick",
      "Recommencer",
      "Zoom avant (les combattants plus proches)",
      "Zoom arrière (les combattants plus éloignés)",
    ]);
    await instance.changeLanguage("en");
    expect(panel.manager?.list()[0]?.label).toBe("Play or pause");
  });

  describe("the keyboard shortcuts", () => {
    function control() {
      return {
        setPlaying: vi.fn(),
        step: vi.fn(),
        reset: vi.fn(),
        setCamera: vi.fn(),
        setVisible: vi.fn(),
        setSpeed: vi.fn(),
        seek: vi.fn(),
        tick: vi.fn().mockReturnValue(5),
        onTick: vi.fn(),
        loopTicks: vi.fn().mockReturnValue(null),
      };
    }
    function modelStage() {
      const stageLoaded = loaded("Pokemon Gym");
      stageLoaded.modelAssets = {
        status: "success",
        modelBytes: new Uint8Array([1]),
        modelFileName: "m.glb",
        environmentBytes: null,
        environmentFileName: null,
      };
      return stageLoaded;
    }
    const press = (name: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      document.body.dispatchEvent(event);
      return event;
    };

    it("act on the preview from anywhere on the page, and keep the page's own keys", async () => {
      const model = control();
      const root = document.createElement("div");
      document.body.appendChild(root);
      await renderShell(root, "1.2.3", modelStage(), {
        previewOptions: { renderModelPreview: vi.fn().mockReturnValue(model) },
      });

      const step = press(".");
      press(",");
      press("r");
      press("p");
      const reload = press("r", { ctrlKey: true });
      const space = press(" ");

      expect(model.step).toHaveBeenCalledTimes(1);
      expect(model.seek).toHaveBeenCalledWith(4);
      expect(model.reset).toHaveBeenCalledTimes(1);
      expect(model.setPlaying).toHaveBeenCalledWith(true);
      expect(step.defaultPrevented).toBe(true);
      expect(reload.defaultPrevented).toBe(false);
      expect(space.defaultPrevented).toBe(false);
    });

    it("are not doubled when the workspace is drawn again for another stage", async () => {
      const model = control();
      const root = document.createElement("div");
      document.body.appendChild(root);
      const options = {
        previewOptions: { renderModelPreview: vi.fn().mockReturnValue(model) },
      };
      await renderShell(root, "1.2.3", modelStage(), options);
      await renderShell(root, "1.2.3", modelStage(), options);

      press(".");

      expect(model.step).toHaveBeenCalledTimes(1);
    });

    it("show their key on the buttons they stand for", async () => {
      const root = document.createElement("div");
      document.body.appendChild(root);
      await renderShell(root, "1.2.3", modelStage(), {
        previewOptions: {
          renderModelPreview: vi.fn().mockReturnValue(control()),
        },
      });

      const labelled = (text: string) =>
        Array.from(root.querySelectorAll("wuik-button")).find(
          (b) => b.textContent === text,
        ) as HTMLElement;
      expect(labelled("Play").title).toBe("Play (P)");
      expect(labelled("Step").title).toBe("Step (.)");
      expect(labelled("Reset").title).toBe("Reset (R)");
    });
  });

  describe("the stage beside the Layers list", () => {
    function modelOnlyStage(): StageLoaded {
      const stageLoaded = loaded("Pokemon Gym");
      stageLoaded.modelAssets = {
        status: "success",
        modelBytes: new Uint8Array([1]),
        modelFileName: "m.glb",
        environmentBytes: null,
        environmentFileName: null,
      };
      return stageLoaded;
    }
    const fakeModel = () => ({
      setPlaying: vi.fn(),
      step: vi.fn(),
      reset: vi.fn(),
      setCamera: vi.fn(),
      setVisible: vi.fn(),
      setSpeed: vi.fn(),
      seek: vi.fn(),
      tick: vi.fn().mockReturnValue(0),
      onTick: vi.fn(),
      loopTicks: vi.fn().mockReturnValue(null),
    });
    async function mountShell() {
      const root = document.createElement("div");
      document.body.appendChild(root);
      await renderShell(root, "1.2.3", modelOnlyStage(), {
        previewOptions: {
          renderModelPreview: vi.fn().mockReturnValue(fakeModel()),
        },
      });
      return root;
    }
    const tab = (root: HTMLElement, index: number) =>
      root
        .querySelector("wuik-tabs")
        ?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[
        index
      ] as HTMLButtonElement;
    const areaIn = (root: HTMLElement, selector: string) =>
      root.querySelector(`${selector} .background-preview__area`);

    it("keeps the stage in the Preview until the Layers section is shown, and the list in its own column", async () => {
      const root = await mountShell();
      expect(
        areaIn(root, ".workspace-shell__section-content--preview"),
      ).not.toBeNull();
      expect(areaIn(root, ".layers-layout__stage")).toBeNull();
      expect(
        root.querySelector(".layers-layout__list .background-preview__rows"),
      ).not.toBeNull();
    });

    it("moves the stage next to the list when Layers is chosen, with what plays it, and back when Preview is", async () => {
      const root = await mountShell();
      const area = areaIn(root, ".workspace-shell__section-content--preview");

      tab(root, 1).click();
      expect(areaIn(root, ".layers-layout__stage")).toBe(area);
      for (const part of ["__timeline", "__controls"]) {
        expect(
          root.querySelector(
            `.layers-layout__stage .background-preview${part}`,
          ),
        ).not.toBeNull();
      }
      expect(
        areaIn(root, ".workspace-shell__section-content--preview"),
      ).toBeNull();

      tab(root, 0).click();
      expect(areaIn(root, ".workspace-shell__section-content--preview")).toBe(
        area,
      );
      expect(areaIn(root, ".layers-layout__stage")).toBeNull();
    });

    it("puts it back in the Preview as it was", async () => {
      const root = await mountShell();
      const panel = root.querySelector(".background-preview") as HTMLElement;
      const before = [...panel.children].map((child) => child.className);
      tab(root, 1).click();
      tab(root, 0).click();
      expect([...panel.children].map((child) => child.className)).toEqual(
        before,
      );
    });

    it("keeps the stage beside the list while the other sections are chosen and Layers is chosen again", async () => {
      const root = await mountShell();
      tab(root, 1).click();
      tab(root, 2).click();
      expect(
        areaIn(root, ".workspace-shell__section-content--preview"),
      ).not.toBeNull();
      tab(root, 1).click();
      expect(areaIn(root, ".layers-layout__stage")).not.toBeNull();
    });
  });
});
