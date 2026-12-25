import { afterEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import { buildChosenLayerLine } from "./chosen-layer.ts";

function build() {
  const options = {
    nameOf: (index: number) => `layer ${index}`,
    onShowInLayers: vi.fn(),
  };
  const line = buildChosenLayerLine(options);
  const text = () =>
    line.element.querySelector(".chosen-layer__text")?.textContent;
  const buttons = () => [
    ...line.element.querySelectorAll<HTMLElement>("wuik-button"),
  ];
  return { line, options, text, buttons };
}

describe("buildChosenLayerLine", () => {
  afterEach(async () => {
    await (await initAppI18n()).changeLanguage("en");
  });

  it("says what a click on the stage does while no layer is chosen", () => {
    const { text, buttons } = build();

    expect(text()).toBe("Click the stage to choose the layer you point at.");
    expect(buttons().every((button) => button.hidden)).toBe(true);
  });

  it("names the layer chosen by a click and how many are there, with its row a click away", () => {
    const { line, options, text, buttons } = build();

    line.show({ index: 4, place: 2, count: 5 });

    expect(text()).toBe(
      "layer 4 · 2 of 5 layers here: click again for the one behind",
    );
    const [row] = buttons();
    expect(row?.textContent).toBe("Show in Layers");
    row?.click();
    expect(options.onShowInLayers).toHaveBeenCalledOnce();
  });

  it("says the next click comes back to the front, on the last layer there", () => {
    const { line, text } = build();

    line.show({ index: 4, place: 5, count: 5 });

    expect(text()).toBe(
      "layer 4 · 5 of 5 layers here: click again for the one in front",
    );
  });

  it("does not speak of others for a layer chosen in the list, or alone at its place", () => {
    const { line, text } = build();

    line.show({ index: 1 });
    expect(text()).toBe("layer 1");
    line.show({ index: 3, place: 1, count: 1 });
    expect(text()).toBe("layer 3");
  });

  it("says there is nothing where the click met no layer, and speaks French", async () => {
    const { line, text } = build();

    line.showNothing();
    expect(text()).toBe("No layer is seen there.");

    await (await initAppI18n()).changeLanguage("fr");
    line.retranslate();
    expect(text()).toBe("Aucun calque n'est visible à cet endroit.");
  });
});
