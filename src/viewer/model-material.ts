// Pure, three.js-free rules of how Ikemen GO draws the materials and the nodes
// of a 3D stage (src/model.go @ 54d4148a): the sampler it builds for a texture
// (506-575), the texture transform (1517-1535), the alpha modes (727-737), the
// `trans` extra of a node (1253-1262) and the order the nodes are drawn in
// (1832-1925, 2342-2347). Constants are the glTF (OpenGL) enums.

/** three.js's own constants for the filters and wraps, written out so this module needs no import of it. */
export const THREE_FILTER = {
  nearest: 1003,
  nearestMipmapNearest: 1004,
  linearMipmapNearest: 1005,
  linear: 1006,
  nearestMipmapLinear: 1007,
  linearMipmapLinear: 1008,
} as const;
export const THREE_WRAP = { repeat: 1000, clamp: 1001, mirror: 1002 } as const;

export interface GltfSampler {
  magFilter?: number;
  minFilter?: number;
  wrapS?: number;
  wrapT?: number;
}

export interface TextureSampling {
  magFilter: number;
  minFilter: number;
  wrapS: number;
  wrapT: number;
}

const FILTERS: Record<number, number> = {
  9728: THREE_FILTER.nearest,
  9729: THREE_FILTER.linear,
  9984: THREE_FILTER.nearestMipmapNearest,
  9985: THREE_FILTER.linearMipmapNearest,
  9986: THREE_FILTER.nearestMipmapLinear,
  9987: THREE_FILTER.linearMipmapLinear,
};
const WRAPS: Record<number, number> = {
  33071: THREE_WRAP.clamp,
  33648: THREE_WRAP.mirror,
  10497: THREE_WRAP.repeat,
};

/**
 * A texture without sampler is nearest and repeating; with one, an absent
 * filter is linear (not mipmapped) and an absent wrap repeats.
 */
export function ikemenSampling(
  sampler: GltfSampler | undefined,
): TextureSampling {
  if (sampler === undefined) {
    return {
      magFilter: THREE_FILTER.nearest,
      minFilter: THREE_FILTER.nearest,
      wrapS: THREE_WRAP.repeat,
      wrapT: THREE_WRAP.repeat,
    };
  }
  return {
    magFilter: FILTERS[sampler.magFilter ?? 0] ?? THREE_FILTER.linear,
    minFilter: FILTERS[sampler.minFilter ?? 0] ?? THREE_FILTER.linear,
    wrapS: WRAPS[sampler.wrapS ?? 0] ?? THREE_WRAP.repeat,
    wrapT: WRAPS[sampler.wrapT ?? 0] ?? THREE_WRAP.repeat,
  };
}

export interface GltfTextureTransform {
  offset?: [number, number];
  rotation?: number;
  scale?: [number, number];
}

const IDENTITY_MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function isNear(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4;
}

/**
 * A quarter turn with the T axis mirrored and no offset: (u, v) becomes
 * (-v, -u). The four Capcom vs SNK 2 stages carry it on every material.
 */
function onlySwapsAxes(
  offset: [number, number],
  rotation: number,
  scale: [number, number],
): boolean {
  return (
    isNear(rotation, Math.PI / 2) &&
    isNear(scale[0], 1) &&
    isNear(scale[1], -1) &&
    isNear(offset[0], 0) &&
    isNear(offset[1], 0)
  );
}

/**
 * KHR_texture_transform of a stage's model, row-major 3x3: Ikemen GO's
 * arithmetic (u' = c*sx*u + s*sy*v + ox, v' = -s*sx*u + c*sy*v + oy), except
 * for a transform that only swaps the axes, which gives the identity: Ikemen GO
 * did not read it until January 2025 and drew the stages that have it clean,
 * and smears them since (the game's decision 204).
 */
export function stageTextureMatrix(
  transform: GltfTextureTransform | undefined,
): number[] {
  const offset = transform?.offset ?? [0, 0];
  const scale = transform?.scale ?? [1, 1];
  const rotation = transform?.rotation ?? 0;
  if (onlySwapsAxes(offset, rotation, scale)) {
    return [...IDENTITY_MATRIX];
  }
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return [
    c * scale[0],
    s * scale[1],
    offset[0],
    -s * scale[0],
    c * scale[1],
    offset[1],
    0,
    0,
    1,
  ];
}

export interface MaterialState {
  /** `blend` discards only a transparent pixel; the others discard under the cutoff and make the rest opaque. */
  mode: "blend" | "mask" | "opaque";
  cutoff: number;
  doubleSided: boolean;
  factor: [number, number, number, number];
}

export interface GltfMaterialLike {
  alphaMode?: string;
  alphaCutoff?: number;
  doubleSided?: boolean;
  pbrMetallicRoughness?: { baseColorFactor?: number[] };
}

/** An opaque material has a cutoff of 0, a mask one 0.5 unless it says otherwise. */
export function materialState(
  material: GltfMaterialLike | undefined,
): MaterialState {
  const factor = material?.pbrMetallicRoughness?.baseColorFactor;
  const state: MaterialState = {
    mode: "opaque",
    cutoff: 0,
    doubleSided: material?.doubleSided === true,
    factor: [
      factor?.[0] ?? 1,
      factor?.[1] ?? 1,
      factor?.[2] ?? 1,
      factor?.[3] ?? 1,
    ],
  };
  if (material?.alphaMode === "BLEND") state.mode = "blend";
  if (material?.alphaMode === "MASK") {
    state.mode = "mask";
    state.cutoff = material.alphaCutoff ?? 0.5;
  }
  return state;
}

export type NodeBlend = "none" | "add" | "subtract" | "multiply";

/** The node extra `trans`: ADD, SUB or MUL; anything else, NONE included, is a normal blend. */
export function nodeBlend(extras: unknown): NodeBlend {
  if (typeof extras !== "object" || extras === null) return "none";
  const trans = (extras as Record<string, unknown>).trans;
  if (trans === "ADD") return "add";
  if (trans === "SUB") return "subtract";
  if (trans === "MUL") return "multiply";
  return "none";
}

/** An extras flag as Ikemen GO reads it: set unless absent, "0" or "false". */
export function extraFlag(extras: unknown, key: string): boolean {
  if (typeof extras !== "object" || extras === null) return false;
  const value = (extras as Record<string, unknown>)[key];
  return value !== undefined && value !== "0" && value !== "false";
}

export interface DrawNode<T> {
  children: DrawNode<T>[];
  /** The meshes of the node, in order, each with whether it is drawn in the blended pass. */
  meshes: { item: T; blended: boolean }[];
  /** Extras `layerNumber`, absent for the scene's default. */
  layer?: number;
}

/**
 * The order Ikemen GO draws the nodes of a scene in, for one layer call: the
 * opaque and masked meshes first, then the blended and `trans` ones, each in
 * node order with the children of a node before the node itself, nothing sorted.
 */
export function drawOrder<T>(
  roots: DrawNode<T>[],
  layer: number,
  defaultLayer: number,
): T[] {
  const collect = (blended: boolean): T[] => {
    const items: T[] = [];
    const visit = (node: DrawNode<T>): void => {
      for (const child of node.children) visit(child);
      if ((node.layer ?? defaultLayer) !== layer) return;
      for (const mesh of node.meshes) {
        if (mesh.blended === blended) items.push(mesh.item);
      }
    };
    for (const root of roots) visit(root);
    return items;
  };
  return [...collect(false), ...collect(true)];
}
