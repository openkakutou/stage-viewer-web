import { afterEach, describe, expect, it } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import { createDefSourceDialog } from "./def-source-dialog.ts";

const source = {
  firstLine: 8,
  lastLine: 10,
  text: "[BG sky]\ntype = normal\ndelta = 0.5, 0.5",
  markedLine: 10,
};

afterEach(async () => {
  await (await initAppI18n()).changeLanguage("en");
});

describe("the source dialog", () => {
  it("opens on the lines of the .def with the file's own line numbers and the line marked", () => {
    const dialog = createDefSourceDialog();

    dialog.show("Source of the layer sky", "room.def", source);

    const field = dialog.element.querySelector("wuik-code-field");
    expect(dialog.element.hasAttribute("open")).toBe(true);
    expect(field?.getAttribute("first-line")).toBe("8");
    expect(field?.getAttribute("marked-line")).toBe("10");
    expect(field?.getAttribute("value")).toBe(source.text);
    expect(field?.hasAttribute("readonly")).toBe(true);
    expect(dialog.element.querySelector("[slot=heading]")?.textContent).toBe(
      "Source of the layer sky",
    );
    expect(
      dialog.element.querySelector(".def-source__caption")?.textContent,
    ).toBe("room.def, lines 8 to 10");
  });

  it("says no line was found, and shows no code, when the file has no such section", () => {
    const dialog = createDefSourceDialog();

    dialog.show("Source of the layer sky", "room.def", null);

    expect(dialog.element.querySelector("wuik-code-field")).toBeNull();
    expect(dialog.element.querySelector(".def-source__none")?.textContent).toBe(
      "No line of room.def could be found for it.",
    );
  });

  it("says the lines in French after a change of language, for a dialog already open", async () => {
    const dialog = createDefSourceDialog();
    dialog.show("Source", "room.def", source);

    await (await initAppI18n()).changeLanguage("fr");

    expect(
      dialog.element.querySelector(".def-source__caption")?.textContent,
    ).toBe("room.def, lignes 8 à 10");
    dialog.destroy();
  });
});
