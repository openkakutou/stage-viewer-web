import { describe, expect, it } from "vitest";
import {
  type DrawNode,
  drawOrder,
  extraFlag,
  ikemenSampling,
  materialState,
  nodeBlend,
  stageTextureMatrix,
} from "./model-material.ts";

describe("ikemenSampling", () => {
  it("makes a texture without sampler nearest and repeating", () => {
    expect(ikemenSampling(undefined)).toEqual({
      magFilter: 1003,
      minFilter: 1003,
      wrapS: 1000,
      wrapT: 1000,
    });
  });

  it("makes an undefined filter of a sampler linear, and an undefined wrap repeating", () => {
    expect(ikemenSampling({})).toEqual({
      magFilter: 1006,
      minFilter: 1006,
      wrapS: 1000,
      wrapT: 1000,
    });
  });

  it("maps the glTF filters and wraps to three's", () => {
    expect(
      ikemenSampling({
        magFilter: 9728,
        minFilter: 9987,
        wrapS: 33071,
        wrapT: 33648,
      }),
    ).toEqual({ magFilter: 1003, minFilter: 1008, wrapS: 1001, wrapT: 1002 });
  });
});

describe("stageTextureMatrix", () => {
  it("is the identity without a transform", () => {
    const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    stageTextureMatrix(undefined).forEach((value, i) =>
      expect(value).toBeCloseTo(identity[i] ?? 0, 9),
    );
  });

  it("turns a quarter turn the other way than the glTF text: (1,0) goes to (0.5, -1.75)", () => {
    const m = stageTextureMatrix({
      offset: [0.5, 0.25],
      rotation: Math.PI / 2,
      scale: [2, 3],
    });
    const u = m[0] * 1 + m[1] * 0 + m[2];
    const v = m[3] * 1 + m[4] * 0 + m[5];
    expect(u).toBeCloseTo(0.5, 6);
    expect(v).toBeCloseTo(-1.75, 6);
  });

  it("leaves the coordinates alone for a quarter turn with the T axis mirrored and no offset, the cvs2 stages' transform (decision 204 of the game)", () => {
    const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    stageTextureMatrix({
      offset: [0, 0],
      rotation: Math.PI / 2,
      scale: [1, -1],
    }).forEach((value, i) => expect(value).toBeCloseTo(identity[i] ?? 0, 9));
    stageTextureMatrix({
      offset: [0.00009, -0.00009],
      rotation: 1.5707,
      scale: [1.00009, -0.99991],
    }).forEach((value, i) => expect(value).toBeCloseTo(identity[i] ?? 0, 9));
  });

  it("applies every other transform, each number just outside 1e-4 included", () => {
    const turned = [
      { offset: [0.0002, 0], rotation: Math.PI / 2, scale: [1, -1] },
      { offset: [0, 0], rotation: Math.PI / 2 + 0.0002, scale: [1, -1] },
      { offset: [0, 0], rotation: Math.PI / 2, scale: [1.0002, -1] },
      { offset: [0, 0], rotation: Math.PI / 2, scale: [1, -0.9998] },
      { offset: [0, 0], rotation: Math.PI / 2, scale: [1, 1] },
      { offset: [0, 0], rotation: 0, scale: [1, -1] },
      { offset: [0, 0.0002], rotation: Math.PI / 2, scale: [1, -1] },
    ] as const;
    for (const t of turned) {
      const m = stageTextureMatrix({
        offset: [...t.offset],
        rotation: t.rotation,
        scale: [...t.scale],
      });
      const c = Math.cos(t.rotation);
      const s = Math.sin(t.rotation);
      const expected = [
        c * t.scale[0],
        s * t.scale[1],
        t.offset[0],
        -s * t.scale[0],
        c * t.scale[1],
        t.offset[1],
        0,
        0,
        1,
      ];
      m.forEach((value, i) => expect(value).toBeCloseTo(expected[i] ?? 0, 9));
    }
  });
});

describe("materialState", () => {
  it("cuts an opaque material at 0 and a mask at 0.5 unless it says otherwise", () => {
    expect(materialState({ alphaMode: "OPAQUE" })).toMatchObject({
      mode: "opaque",
      cutoff: 0,
    });
    expect(materialState({ alphaMode: "MASK" })).toMatchObject({
      mode: "mask",
      cutoff: 0.5,
    });
    expect(materialState({ alphaMode: "MASK", alphaCutoff: 0.2 }).cutoff).toBe(
      0.2,
    );
  });

  it("reads the factor, defaulting to white, and the double side", () => {
    expect(
      materialState({
        alphaMode: "BLEND",
        doubleSided: true,
        pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 1, 0.25] },
      }),
    ).toEqual({
      mode: "blend",
      cutoff: 0,
      doubleSided: true,
      factor: [1, 0.5, 1, 0.25],
    });
    expect(materialState(undefined).factor).toEqual([1, 1, 1, 1]);
  });
});

describe("nodeBlend and extraFlag", () => {
  it("reads trans ADD, SUB and MUL; anything else is a normal blend", () => {
    expect(nodeBlend({ trans: "ADD" })).toBe("add");
    expect(nodeBlend({ trans: "SUB" })).toBe("subtract");
    expect(nodeBlend({ trans: "MUL" })).toBe("multiply");
    expect(nodeBlend({ trans: "NONE" })).toBe("none");
    expect(nodeBlend(undefined)).toBe("none");
  });

  it("sets a flag unless it is absent, 0 or false", () => {
    expect(extraFlag({ disableZTest: "1" }, "disableZTest")).toBe(true);
    expect(extraFlag({ disableZTest: "false" }, "disableZTest")).toBe(false);
    expect(extraFlag({}, "disableZTest")).toBe(false);
  });
});

describe("drawOrder", () => {
  const node = (
    name: string,
    blended: boolean[],
    children: DrawNode<string>[] = [],
    layer?: number,
  ): DrawNode<string> => ({
    children,
    meshes: blended.map((b, i) => ({ item: `${name}${i}`, blended: b })),
    layer,
  });

  it("draws the opaque meshes first, then the blended ones, children before their parent, nothing sorted", () => {
    const tree = [
      node("a", [true, false], [node("b", [true]), node("c", [false])]),
      node("d", [false]),
    ];
    expect(drawOrder(tree, 0, 0)).toEqual(["c0", "a1", "d0", "b0", "a0"]);
  });

  it("keeps the nodes of the called layer, the scene's default layer for a node that names none", () => {
    const tree = [
      node("a", [false], [], 1),
      node("b", [false]),
      node("c", [false], [], -1),
    ];
    expect(drawOrder(tree, 0, 0)).toEqual(["b0"]);
    expect(drawOrder(tree, 1, 0)).toEqual(["a0"]);
    expect(drawOrder(tree, 1, 1)).toEqual(["a0", "b0"]);
    expect(drawOrder(tree, -1, 0)).toEqual(["c0"]);
  });
});
