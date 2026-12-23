import { describe, expect, it } from "vitest";
import { renderFilesPanel } from "./files-panel.ts";

const base = {
  relativePath: "pack/stage.def",
  sffRelativePath: "pack/art/stage0.sff",
};

function rows(root: HTMLElement): string[][] {
  return Array.from(root.querySelectorAll(".files-panel__row")).map((row) => [
    row.querySelector("dt")?.textContent ?? "",
    row.querySelector("dd")?.textContent ?? "",
  ]);
}

describe("renderFilesPanel", () => {
  it("lists the stage file and the sprite sheet with their folder-relative paths", () => {
    const root = document.createElement("div");
    renderFilesPanel(root, { ...base, modelAssets: { status: "none" } });

    expect(rows(root)).toEqual([
      ["Stage file", "pack/stage.def"],
      ["Sprite sheet", "pack/art/stage0.sff"],
      ["3D model", "None: a 2D stage"],
    ]);
  });

  it("names the model and its lighting file when a 3D stage loaded them", () => {
    const root = document.createElement("div");
    renderFilesPanel(root, {
      ...base,
      modelAssets: {
        status: "success",
        modelBytes: new Uint8Array(),
        modelFileName: "ship.glb",
        environmentBytes: new Uint8Array(),
        environmentFileName: "sky.hdr",
      },
    });

    expect(rows(root)[2]).toEqual(["3D model", "ship.glb, lit by sky.hdr"]);
  });

  it("says a model file is missing instead of listing it as loaded", () => {
    const root = document.createElement("div");
    renderFilesPanel(root, {
      ...base,
      modelAssets: { status: "model-not-found", referencedName: "ship.glb" },
    });

    expect(rows(root)[2]).toEqual([
      "3D model",
      "ship.glb was not found in the folder",
    ]);
  });

  it("replaces its previous content on a second render", () => {
    const root = document.createElement("div");
    renderFilesPanel(root, { ...base, modelAssets: { status: "none" } });
    renderFilesPanel(root, { ...base, modelAssets: { status: "none" } });

    expect(root.querySelectorAll(".files-panel")).toHaveLength(1);
  });
});
