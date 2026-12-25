import { describe, expect, it } from "vitest";
import type { DrawCommand } from "./background-composition.ts";
import {
  type ReadSpritePixel,
  createLayerPicker,
  layersSeenAt,
} from "./layer-picking.ts";

const OPAQUE = { mode: "none" as const, src: 255, dst: 0, masked: true };
const WHITE = { red: 255, green: 255, blue: 255, alpha: 255 };
const BLACK = { red: 0, green: 0, blue: 0, alpha: 255 };
const NOTHING = { red: 0, green: 0, blue: 0, alpha: 0 };

function sprite(elementIndex: number, blend: object = OPAQUE): DrawCommand {
  return { kind: "sprite", elementIndex, blend } as unknown as DrawCommand;
}

/** The pixel each layer has at the point asked for. */
function pixels(byIndex: Record<number, typeof WHITE>): ReadSpritePixel {
  return (command) => byIndex[command.elementIndex] ?? null;
}

function indicesSeenAt(...given: Parameters<typeof layersSeenAt>): number[] {
  return layersSeenAt(...given).map(({ index }) => index);
}

/** Layers one sees through nothing of. */
const solid = (...indices: number[]) =>
  indices.map((index) => ({ index, isSolid: true }));

describe("layersSeenAt", () => {
  it("gives the layers from the front to the back, leaving out those with nothing there", () => {
    const plan = [sprite(4), sprite(2), sprite(7)];

    const seen = indicesSeenAt(
      plan,
      { x: 5, y: 5 },
      pixels({ 4: WHITE, 2: NOTHING, 7: BLACK }),
    );

    expect(seen).toEqual([7, 4]);
  });

  it("leaves out a black pixel of a layer that adds its colour: it shows nothing", () => {
    const add = { mode: "add", src: 255, dst: 255, masked: true };
    const plan = [sprite(0), sprite(1, add), sprite(2, add)];

    const seen = indicesSeenAt(
      plan,
      { x: 0, y: 0 },
      pixels({ 0: WHITE, 1: WHITE, 2: BLACK }),
    );

    expect(seen).toEqual([1, 0]);
  });

  it("leaves out a layer too faint to be the one looked at", () => {
    // 128 of 255 of a colour of 20 is a twenty-fifth of the scale.
    const faint = { mode: "add", src: 128, dst: 255, masked: true };
    const plan = [sprite(0), sprite(1, faint)];

    const seen = indicesSeenAt(
      plan,
      { x: 0, y: 0 },
      pixels({ 0: WHITE, 1: { red: 20, green: 10, blue: 0, alpha: 255 } }),
    );

    expect(seen).toEqual([0]);
  });

  it("counts a black pixel that darkens what is behind it", () => {
    const half = { mode: "add", src: 128, dst: 128, masked: true };

    expect(
      indicesSeenAt([sprite(3, half)], { x: 0, y: 0 }, pixels({ 3: BLACK })),
    ).toEqual([3]);
  });

  it("finds the box of a missing sprite by its bounds", () => {
    const box: DrawCommand = {
      kind: "placeholder",
      elementIndex: 6,
      x: 10,
      y: 10,
      width: 32,
      height: 32,
    };

    expect(indicesSeenAt([box], { x: 41, y: 11 }, () => null)).toEqual([6]);
    expect(indicesSeenAt([box], { x: 42, y: 11 }, () => null)).toEqual([]);
  });
});

describe("createLayerPicker", () => {
  it("chooses the layer in front, then the ones behind at the same place, then the first again", () => {
    const picker = createLayerPicker();
    const at = { x: 100, y: 50 };

    expect(picker.pick(at, solid(7, 4, 1), null)).toEqual({
      index: 7,
      place: 1,
      count: 3,
    });
    expect(picker.pick(at, solid(7, 4, 1), 7)?.index).toBe(4);
    // A hand that shakes by a pixel is still on the same place.
    expect(picker.pick({ x: 101, y: 51 }, solid(7, 4, 1), 4)?.index).toBe(1);
    expect(picker.pick(at, solid(7, 4, 1), 1)).toEqual({
      index: 7,
      place: 1,
      count: 3,
    });
  });

  it("starts from the front again at another place", () => {
    const picker = createLayerPicker();
    picker.pick({ x: 100, y: 50 }, solid(7, 4, 1), null);

    expect(picker.pick({ x: 120, y: 50 }, solid(7, 4, 1), 7)?.index).toBe(7);
  });

  it("starts from the front again when another layer was chosen in the list meanwhile", () => {
    const picker = createLayerPicker();
    const at = { x: 100, y: 50 };
    picker.pick(at, solid(7, 4, 1), null);

    expect(picker.pick(at, solid(7, 4, 1), 12)?.index).toBe(7);
  });

  it("chooses what one sees through a haze first, the haze after the last one behind", () => {
    const picker = createLayerPicker();
    const at = { x: 100, y: 50 };
    const layers = [{ index: 9, isSolid: false }, ...solid(7, 4)];

    expect(picker.pick(at, layers, null)).toEqual({
      index: 7,
      place: 2,
      count: 3,
    });
    expect(picker.pick(at, layers, 7)?.index).toBe(4);
    expect(picker.pick(at, layers, 4)?.index).toBe(9);
    expect(picker.pick(at, layers, 9)?.index).toBe(7);
  });

  it("chooses the front haze where there is nothing else", () => {
    const layers = [
      { index: 9, isSolid: false },
      { index: 2, isSolid: false },
    ];

    expect(createLayerPicker().pick({ x: 1, y: 1 }, layers, null)?.index).toBe(
      9,
    );
  });

  it("chooses nothing where nothing is drawn", () => {
    expect(createLayerPicker().pick({ x: 1, y: 1 }, [], 3)).toBeNull();
  });
});
