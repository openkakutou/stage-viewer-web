import { describe, expect, it } from "vitest";
import type { BGElement } from "../wasm/types.ts";
import { linkedLayerOf } from "./layer-link.ts";

function layer(name: string, positionLink = false): BGElement {
  return { name, positionLink } as BGElement;
}

describe("linkedLayerOf", () => {
  it("is the index of the nearest layer before it that has no positionlink", () => {
    const layers = [layer("sky"), layer("floor"), layer("shadow", true)];

    expect(linkedLayerOf(layers, 2)).toBe(1);
  });

  it("goes past the layers before it that are linked themselves", () => {
    const layers = [
      layer("sky"),
      layer("floor"),
      layer("a", true),
      layer("b", true),
    ];

    expect(linkedLayerOf(layers, 3)).toBe(1);
  });

  it("is the first layer when every layer before it is linked", () => {
    const layers = [layer("first", true), layer("a", true), layer("b", true)];

    expect(linkedLayerOf(layers, 2)).toBe(0);
  });

  it("is none for a layer without positionlink and for the first layer", () => {
    const layers = [layer("first", true), layer("second")];

    expect(linkedLayerOf(layers, 0)).toBeNull();
    expect(linkedLayerOf(layers, 1)).toBeNull();
  });
});
