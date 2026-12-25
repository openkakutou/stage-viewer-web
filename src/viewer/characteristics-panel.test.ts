import { describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import type { StageData } from "../wasm/types.ts";
import { renderCharacteristicsPanel } from "./characteristics-panel.ts";

function stageWith(overrides: Partial<StageData> = {}): StageData {
  return {
    name: "Training Room",
    author: "Elecbyte",
    bgDef: {
      spriteFile: "stage0.sff",
      localCoordWidth: 320,
      localCoordHeight: 240,
      zOffset: 220,
      zoomOut: 0.75,
      zoomIn: 1.5,
      modelFile: "",
      near: 0,
      far: 0,
      fov: 0,
      yShift: 0,
      xScale: 1,
      yScale: 1,
    },
    elements: null,
    animations: null,
    bgCtrlDefs: null,
    cameraBounds: { left: -180, right: 180, high: -240, low: 0 },
    stageBoundaries: { left: -1000, right: 1000, topBound: 0, bottomBound: 0 },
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
    ...overrides,
  };
}

describe("renderCharacteristicsPanel", () => {
  it("displays the stage's name and author when both are set", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(root, stageWith());

    expect(root.textContent).toContain("Training Room");
    const author = root.querySelector(".characteristics-panel__author dd");
    expect(author?.textContent).toBe("Elecbyte");
  });

  it('displays "Unknown" for a missing author, without affecting the name', () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(root, stageWith({ author: "" }));

    const name = root.querySelector(".characteristics-panel__name");
    expect(name?.textContent).toBe("Training Room");
    const author = root.querySelector(".characteristics-panel__author dd");
    expect(author?.textContent).toBe("Unknown");
  });

  it('displays "Unknown" independently for a stage missing both name and author', () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(root, stageWith({ name: "", author: "" }));

    const name = root.querySelector(".characteristics-panel__name");
    expect(name?.textContent).toBe("Unknown");
    const author = root.querySelector(".characteristics-panel__author dd");
    expect(author?.textContent).toBe("Unknown");
  });

  it("displays the stage's camera bounds", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(
      root,
      stageWith({
        cameraBounds: { left: -180, right: 180, high: -240, low: 0 },
      }),
    );

    const stats = root.querySelectorAll(
      ".characteristics-panel__camera-bounds dd",
    );
    expect(Array.from(stats).map((dd) => dd.textContent)).toEqual([
      "-180",
      "180",
      "-240",
      "0",
    ]);
  });

  it("displays a 2D stage's boundaries and states the stage is 2D", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(
      root,
      stageWith({
        bgDef: { ...stageWith().bgDef, modelFile: "" },
        stageBoundaries: {
          left: -1000,
          right: 1000,
          topBound: 0,
          bottomBound: 0,
        },
      }),
    );

    const stats = root.querySelectorAll(
      ".characteristics-panel__stage-boundaries dd",
    );
    expect(Array.from(stats).map((dd) => dd.textContent)).toEqual([
      "-1000",
      "1000",
      "0",
      "0",
    ]);
    const dimension = root.querySelector(".characteristics-panel__dimension");
    expect(dimension?.textContent).toContain("2D");
  });

  it("displays a 3D stage's top/bottom boundaries and states the stage is 3D", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(
      root,
      stageWith({
        bgDef: { ...stageWith().bgDef, modelFile: "arena.md3" },
        stageBoundaries: {
          left: -1000,
          right: 1000,
          topBound: 500,
          bottomBound: -100,
        },
      }),
    );

    const stats = root.querySelectorAll(
      ".characteristics-panel__stage-boundaries dd",
    );
    expect(Array.from(stats).map((dd) => dd.textContent)).toEqual([
      "-1000",
      "1000",
      "500",
      "-100",
    ]);
    const dimension = root.querySelector(".characteristics-panel__dimension");
    expect(dimension?.textContent).toContain("3D");
  });

  it("renders nothing when no stage is loaded", () => {
    const root = document.createElement("div");
    root.textContent = "placeholder";

    renderCharacteristicsPanel(root, null);

    expect(root.textContent).toBe("");
  });
});

describe("renderCharacteristicsPanel, the ground and the source of the settings", () => {
  it("shows where the ground is, the zoffset the stage's fighters stand on, which no other section gave", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(root, stageWith());

    const ground = root.querySelector(".characteristics-panel__ground");
    expect(ground?.querySelector("h3")?.textContent).toBe("Ground");
    expect(ground?.textContent).toContain("220");
  });

  it("says the ground it uses when the stage links it to a layer's own", () => {
    const root = document.createElement("div");
    const base = stageWith();

    renderCharacteristicsPanel(
      root,
      stageWith({ bgDef: { ...base.bgDef, zOffset: 0, resolvedZOffset: 300 } }),
    );

    const ground = root.querySelector(".characteristics-panel__ground");
    expect(ground?.textContent).toContain("300");
  });

  it("offers the lines of [Camera], [PlayerInfo], [StageInfo] and of the colour behind the layers when it is given a way to show them", () => {
    const root = document.createElement("div");
    const onSeeSource = vi.fn();

    renderCharacteristicsPanel(root, stageWith(), onSeeSource);

    const buttons = [
      ...root.querySelectorAll<HTMLElement>(".characteristics-panel__source"),
    ];
    for (const button of buttons) button.click();
    expect(buttons.map((button) => button.textContent)).toEqual([
      "See the source",
      "See the source",
      "See the source",
      "See the source",
    ]);
    expect(onSeeSource.mock.calls.map((call) => call[0])).toEqual([
      { kind: "named", name: "Camera", key: "boundleft" },
      { kind: "named", name: "PlayerInfo", key: "leftbound" },
      { kind: "named", name: "StageInfo", key: "zoffset" },
      { kind: "named", name: "BGDef", key: "bgclearcolor" },
    ]);
  });

  describe("the colour behind the layers", () => {
    function colourOf(root: HTMLElement): string | undefined {
      return root.querySelector(".characteristics-panel__clear-color dd")
        ?.textContent;
    }

    it("is black, 0, 0, 0, for a stage that writes none", () => {
      const root = document.createElement("div");

      renderCharacteristicsPanel(root, stageWith());

      expect(colourOf(root)).toBe("0, 0, 0");
    });

    it("is the bgclearcolor the stage writes, with a swatch of it", () => {
      const root = document.createElement("div");
      const stage = stageWith();
      stage.bgDef.clearColor = { r: 10, g: 20, b: 30 };

      renderCharacteristicsPanel(root, stage);

      expect(colourOf(root)).toBe("10, 20, 30");
      const swatch = root.querySelector<HTMLElement>(
        ".characteristics-panel__swatch",
      );
      expect(swatch?.style.backgroundColor).toBe("rgb(10, 20, 30)");
    });

    it("is magenta, as the game shows it, when debugbg is on, whatever bgclearcolor says, and the source to see is debugbg", () => {
      const root = document.createElement("div");
      const onSeeSource = vi.fn();
      const stage = stageWith();
      stage.bgDef.clearColor = { r: 10, g: 20, b: 30 };
      stage.bgDef.debugBG = true;

      renderCharacteristicsPanel(root, stage, onSeeSource);

      expect(colourOf(root)).toBe("255, 0, 255 (magenta: debugbg is on)");
      root
        .querySelector<HTMLElement>(
          ".characteristics-panel__clear-color .characteristics-panel__source",
        )
        ?.click();
      expect(onSeeSource).toHaveBeenCalledWith({
        kind: "named",
        name: "BGDef",
        key: "debugbg",
      });
    });
  });

  describe("the versions", () => {
    it("gives the versions of [Info] as Ikemen GO reads them, with the lines they are written on", () => {
      const root = document.createElement("div");
      const onSeeSource = vi.fn();

      renderCharacteristicsPanel(root, stageWith(), onSeeSource, {
        mugen: [1, 1],
        ikemen: [0, 99, 1],
      });

      const rows = [
        ...root.querySelectorAll(".characteristics-panel__versions dl > div"),
      ].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.textContent,
      ]);
      expect(rows).toEqual([
        ["MUGEN version (mugenversion)", "1.1"],
        ["Ikemen GO version (ikemenversion)", "0.99.1"],
      ]);
      root
        .querySelector<HTMLElement>(
          ".characteristics-panel__versions .characteristics-panel__source",
        )
        ?.click();
      expect(onSeeSource).toHaveBeenCalledWith({
        kind: "named",
        name: "Info",
        key: "mugenversion",
      });
    });

    it("says a version the file does not write is read as the default, not written", () => {
      const root = document.createElement("div");
      const stage = stageWith({ mugenVersion: "1.1", ikemenVersion: "" });

      renderCharacteristicsPanel(root, stage, undefined, {
        mugen: [1, 1],
        ikemen: [0, 0, 0],
      });

      const values = [
        ...root.querySelectorAll(".characteristics-panel__versions dd"),
      ].map((value) => value.textContent);
      expect(values).toEqual(["1.1", "0.0.0 (not written)"]);
    });

    it("is not shown when the page has none to give", () => {
      const root = document.createElement("div");

      renderCharacteristicsPanel(root, stageWith());

      expect(root.querySelector(".characteristics-panel__versions")).toBeNull();
    });

    it("is said in French", async () => {
      const root = document.createElement("div");
      const instance = await initAppI18n();
      await instance.changeLanguage("fr");
      const stage = stageWith();
      stage.bgDef.debugBG = true;

      renderCharacteristicsPanel(root, stage, undefined, {
        mugen: [1, 1],
        ikemen: [0, 0, 0],
      });

      expect(
        root.querySelector(".characteristics-panel__versions h3")?.textContent,
      ).toBe("Versions");
      expect(
        root.querySelector(".characteristics-panel__versions dt")?.textContent,
      ).toBe("Version de MUGEN (mugenversion)");
      expect(
        root.querySelector(".characteristics-panel__clear-color h3")
          ?.textContent,
      ).toBe("Couleur derrière les calques");
      expect(
        root.querySelector(".characteristics-panel__clear-color dd")
          ?.textContent,
      ).toBe("255, 0, 255 (magenta : debugbg est actif)");
      await instance.changeLanguage("en");
    });
  });

  it("names the ground and the source in French", async () => {
    const root = document.createElement("div");
    const instance = await initAppI18n();
    await instance.changeLanguage("fr");

    renderCharacteristicsPanel(root, stageWith(), vi.fn());

    expect(
      root.querySelector(".characteristics-panel__ground h3")?.textContent,
    ).toBe("Sol");
    expect(
      root.querySelector(".characteristics-panel__source")?.textContent,
    ).toBe("Voir la source");
    await instance.changeLanguage("en");
  });

  it("has no such button without a way to show the lines", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(root, stageWith());

    expect(root.querySelector(".characteristics-panel__source")).toBeNull();
  });
});
