import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  type GltfParserLike,
  type StageModelSource,
  prepareStageModel,
} from "./model-stage-scene.ts";

/** A scene of three mesh nodes: an opaque one, a blended one and a node with `trans: ADD`, each child of the previous. */
function fixture(options: { light?: boolean } = {}) {
  const scene = new THREE.Group();
  const associations = new Map<
    unknown,
    { nodes?: number; materials?: number; textures?: number }
  >();
  const meshes: THREE.Mesh[] = [];
  const materials = [
    new THREE.MeshStandardMaterial(),
    new THREE.MeshStandardMaterial(),
  ];
  associations.set(materials[0], { materials: 0 });
  associations.set(materials[1], { materials: 1 });
  const make = (index: number, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    associations.set(mesh, { nodes: index });
    meshes.push(mesh);
    return mesh;
  };
  const opaque = make(0, materials[0] as THREE.Material);
  const blended = make(1, materials[1] as THREE.Material);
  const added = make(2, materials[0] as THREE.Material);
  opaque.add(blended);
  blended.add(added);
  scene.add(opaque);
  if (options.light) scene.add(new THREE.DirectionalLight());
  const parser: GltfParserLike = {
    json: {
      nodes: [{}, {}, { extras: { trans: "ADD" } }],
      materials: [
        { alphaMode: "OPAQUE", doubleSided: false },
        {
          alphaMode: "BLEND",
          doubleSided: true,
          pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 0.5] },
        },
      ],
    },
    associations,
    getDependency: async () => undefined,
  };
  return { scene, parser, meshes, opaque, blended, added };
}

function sourceOf(
  parts: ReturnType<typeof fixture>,
  animations: StageModelSource["animations"] = [],
  nodes: StageModelSource["nodes"] = new Map(),
): StageModelSource {
  return { parser: parts.parser, scenes: [parts.scene], animations, nodes };
}

describe("prepareStageModel", () => {
  it("draws a model without light nor environment with Ikemen GO's shader, and keeps three.js's materials otherwise", () => {
    const unlit = fixture();
    expect(prepareStageModel(THREE, sourceOf(unlit), false).unlit).toBe(true);
    expect(unlit.opaque.material).toBeInstanceOf(THREE.ShaderMaterial);

    const withEnvironment = fixture();
    expect(
      prepareStageModel(THREE, sourceOf(withEnvironment), true).unlit,
    ).toBe(false);
    expect(withEnvironment.opaque.material).toBeInstanceOf(
      THREE.MeshStandardMaterial,
    );

    const withLight = fixture({ light: true });
    expect(prepareStageModel(THREE, sourceOf(withLight), false).unlit).toBe(
      false,
    );
    expect(withLight.opaque.material).toBeInstanceOf(
      THREE.MeshStandardMaterial,
    );
  });

  it("blends a blend material with the alpha, a trans ADD node by adding, and draws an opaque one without blending", () => {
    const parts = fixture();
    prepareStageModel(THREE, sourceOf(parts), false);
    const opaque = parts.opaque.material as THREE.ShaderMaterial;
    const blended = parts.blended.material as THREE.ShaderMaterial;
    const added = parts.added.material as THREE.ShaderMaterial;

    expect(opaque.blending).toBe(THREE.NoBlending);
    expect(opaque.transparent).toBe(false);
    expect(opaque.side).toBe(THREE.FrontSide);

    expect([blended.blending, blended.blendSrc, blended.blendDst]).toEqual([
      THREE.CustomBlending,
      THREE.OneFactor,
      THREE.OneMinusSrcAlphaFactor,
    ]);
    expect(blended.transparent).toBe(true);
    expect(blended.side).toBe(THREE.DoubleSide);
    expect(blended.uniforms.factor?.value.w).toBe(0.5);

    expect([added.blendSrc, added.blendDst]).toEqual([
      THREE.OneFactor,
      THREE.OneFactor,
    ]);
    expect(added.transparent).toBe(true);
  });

  it("orders the meshes as Ikemen GO: the opaque first, then the blended, children before their parent", () => {
    const parts = fixture();
    prepareStageModel(THREE, sourceOf(parts), false);
    // opaque: [opaque]; blended pass, children first: added, then blended.
    expect(parts.opaque.renderOrder).toBe(0);
    expect(parts.added.renderOrder).toBe(1);
    expect(parts.blended.renderOrder).toBe(2);
  });

  it("moves a node by its animation, one step at a time, and puts it back on reset", () => {
    const parts = fixture();
    const nodes = new Map<number, THREE.Object3D>([[0, parts.opaque]]);
    const prepared = prepareStageModel(
      THREE,
      sourceOf(
        parts,
        [
          {
            enabled: true,
            loopCount: -1,
            channels: [
              {
                node: 0,
                path: "translation",
                interpolation: "LINEAR",
                times: [0, 1],
                size: 3,
                values: [0, 0, 0, 6, 0, 0],
              },
            ],
          },
        ],
        nodes,
      ),
      true,
    );
    expect(prepared.animated).toBe(true);

    for (let i = 0; i < 30; i++) prepared.step();
    expect(parts.opaque.position.x).toBeCloseTo(3, 4);

    prepared.reset();
    expect(parts.opaque.position.x).toBe(0);
  });

  it("reports a model without animation as not animated", () => {
    const parts = fixture();
    expect(prepareStageModel(THREE, sourceOf(parts), true).animated).toBe(
      false,
    );
  });
});

describe("prepareStageModel — seek and the loop", () => {
  function moving() {
    const parts = fixture();
    const nodes = new Map<number, THREE.Object3D>([[0, parts.opaque]]);
    const prepared = prepareStageModel(
      THREE,
      sourceOf(
        parts,
        [
          {
            enabled: true,
            loopCount: -1,
            channels: [
              {
                node: 0,
                path: "translation",
                interpolation: "LINEAR",
                times: [0, 1],
                size: 3,
                values: [0, 0, 0, 6, 0, 0],
              },
            ],
          },
        ],
        nodes,
      ),
      true,
    );
    return { parts, prepared };
  }

  it("goes to tick N as N steps do, forward and back, and to tick 0 as a reset does", () => {
    const { parts, prepared } = moving();

    prepared.seek(30);
    expect(parts.opaque.position.x).toBeCloseTo(3, 4);
    prepared.seek(10);
    expect(parts.opaque.position.x).toBeCloseTo(1, 4);
    prepared.seek(0);
    expect(parts.opaque.position.x).toBe(0);
  });

  it("goes on from the tick it went to: 30 then 1 step is tick 31, and a loop wraps", () => {
    const { parts, prepared } = moving();

    prepared.seek(30);
    prepared.step();
    expect(parts.opaque.position.x).toBeCloseTo(3.1, 4);
    // One second is 60 ticks: 75 ticks is a quarter of the second loop.
    prepared.seek(75);
    expect(parts.opaque.position.x).toBeCloseTo(1.5, 3);
  });

  it("gives the length of its longest looping animation in ticks", () => {
    expect(moving().prepared.loopTicks).toBe(60);
  });

  it("has no loop length for a model without animation", () => {
    expect(
      prepareStageModel(THREE, sourceOf(fixture()), true).loopTicks,
    ).toBeNull();
  });
});
