// The three.js half of drawing a 3D stage as Ikemen GO does (the rules are in
// model-material.ts and model-animation.ts): reads the node animations of a
// loaded glTF, and when the stage has neither light nor environment (Ikemen GO
// then draws the model unlit, src/model.go:2338 @ 54d4148a) swaps each
// material for the shader of its fragments (src/shaders/model.frag.glsl) and
// puts the meshes in its drawing order. A model with a light or an
// environment keeps the materials three.js built, lit.
import type * as THREE from "three";
import {
  type AnimationData,
  AnimationPlayer,
  readAnimationExtras,
} from "./model-animation.ts";
import {
  type DrawNode,
  type GltfMaterialLike,
  type GltfSampler,
  type GltfTextureTransform,
  drawOrder,
  extraFlag,
  ikemenSampling,
  ikemenTextureMatrix,
  materialState,
  nodeBlend,
} from "./model-material.ts";

interface GltfJson {
  nodes?: { extras?: unknown }[];
  materials?: (GltfMaterialLike & {
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: {
        extensions?: { KHR_texture_transform?: GltfTextureTransform };
      };
    };
  })[];
  textures?: { sampler?: number }[];
  samplers?: GltfSampler[];
  accessors?: { count: number }[];
  animations?: {
    extras?: unknown;
    samplers: { input: number; output: number; interpolation?: string }[];
    channels: {
      sampler: number;
      target: {
        node?: number;
        path: string;
        extensions?: Record<string, unknown>;
      };
    }[];
  }[];
}

interface Association {
  nodes?: number;
  textures?: number;
  materials?: number;
}

/** What the loader's parser gives, narrowed to what this module reads. */
export interface GltfParserLike {
  json: GltfJson;
  associations: Map<unknown, Association>;
  getDependency(type: string, index: number): Promise<unknown>;
}

export interface StageModelSource {
  readonly parser: GltfParserLike;
  /** The glTF's scenes, as three.js groups; Ikemen GO draws scene 0 behind the fighters and scene 1 in front. */
  readonly scenes: THREE.Object3D[];
  readonly animations: AnimationData[];
  readonly nodes: ReadonlyMap<number, THREE.Object3D>;
}

interface AttributeLike {
  count: number;
  itemSize: number;
  getComponent(index: number, component: number): number;
}

function readAccessor(attribute: AttributeLike): number[] {
  const values: number[] = [];
  for (let i = 0; i < attribute.count; i++) {
    for (let c = 0; c < attribute.itemSize; c++)
      values.push(attribute.getComponent(i, c));
  }
  return values;
}

const CHANNEL_PATHS = new Set(["translation", "rotation", "scale", "weights"]);

/** Reads the animations of a loaded glTF; a channel Ikemen GO does not move by a node (animation pointers) is left out. */
export async function readStageModelSource(
  parser: GltfParserLike,
  scenes: THREE.Object3D[],
): Promise<StageModelSource> {
  const animations: AnimationData[] = [];
  const nodes = new Map<number, THREE.Object3D>();
  for (const definition of parser.json.animations ?? []) {
    const channels: AnimationData["channels"][number][] = [];
    for (const channel of definition.channels) {
      const nodeIndex = channel.target.node;
      const sampler = definition.samplers[channel.sampler];
      if (nodeIndex === undefined || sampler === undefined) continue;
      if (!CHANNEL_PATHS.has(channel.target.path)) continue;
      if (!nodes.has(nodeIndex)) {
        nodes.set(
          nodeIndex,
          (await parser.getDependency("node", nodeIndex)) as THREE.Object3D,
        );
      }
      const times = readAccessor(
        (await parser.getDependency(
          "accessor",
          sampler.input,
        )) as AttributeLike,
      );
      const values = readAccessor(
        (await parser.getDependency(
          "accessor",
          sampler.output,
        )) as AttributeLike,
      );
      const interpolation =
        sampler.interpolation === "STEP" ||
        sampler.interpolation === "CUBICSPLINE"
          ? sampler.interpolation
          : "LINEAR";
      const keys = times.length * (interpolation === "CUBICSPLINE" ? 3 : 1);
      const path = channel.target
        .path as AnimationData["channels"][number]["path"];
      const size = keys > 0 ? Math.round(values.length / keys) : 0;
      channels.push({
        node: nodeIndex,
        path,
        interpolation,
        times,
        size,
        values,
      });
    }
    animations.push({ channels, ...readAnimationExtras(definition.extras) });
  }
  return { parser, scenes, animations, nodes };
}

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
#include <common>
#include <color_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
void main() {
	vUv = uv;
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <skinbase_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
}
`;

// model.frag.glsl without light: the premultiplied texture to linear (power
// 2.2), times the factor and the vertex colour, premultiplied by the alpha,
// back to gamma and straight again. three.js hands the texture straight, so
// it is premultiplied here, as Ikemen GO's Go images are.
const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
#include <color_pars_fragment>
uniform sampler2D map;
uniform int textured;
uniform vec4 factor;
uniform float cutoff;
uniform int blended;
uniform mat3 uvTransform;
void main() {
	vec4 c = vec4(1.0);
	if (textured != 0) {
		c = texture2D(map, (uvTransform * vec3(vUv, 1.0)).xy);
		c.rgb *= c.a;
		c.rgb = pow(c.rgb, vec3(2.2));
	}
	vec4 vertexColor = vec4(1.0);
	#if defined( USE_COLOR_ALPHA )
		vertexColor = vColor;
	#elif defined( USE_COLOR )
		vertexColor = vec4(vColor, 1.0);
	#endif
	c *= factor * vertexColor;
	float a = c.a;
	c.rgb *= a;
	if (blended == 1) {
		if (a <= 0.0) discard;
	} else {
		if (a < cutoff) discard;
		a = 1.0;
	}
	vec3 straight = clamp(pow(c.rgb, vec3(1.0 / 2.2)) / a, 0.0, 1.0);
	gl_FragColor = vec4(straight * a, a);
}
`;

type Three = typeof THREE;

interface MeshLike extends THREE.Object3D {
  isMesh?: boolean;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
  morphTargetInfluences?: number[];
}

function isMesh(object: THREE.Object3D): object is MeshLike {
  return (object as MeshLike).isMesh === true;
}

export interface PreparedStageModel {
  /** Whether Ikemen GO draws it unlit: no light in the model and no environment. */
  readonly unlit: boolean;
  /** Whether any animation can move a node. */
  readonly animated: boolean;
  /** The ticks of the longest animation that loops for ever, or `null` when none does. */
  readonly loopTicks: number | null;
  /** Advances the animations by one 1/60 s step and moves the nodes. */
  step(): void;
  /** Goes to tick `ticks` as that many steps from the first one do (the clocks are stepped, the nodes moved once). */
  seek(ticks: number): void;
  /** Back to the first step, the nodes where the file puts them. */
  reset(): void;
}

export function prepareStageModel(
  three: Three,
  source: StageModelSource,
  hasEnvironment: boolean,
): PreparedStageModel {
  const { parser } = source;
  const scene = source.scenes[0];
  let hasLight = false;
  scene?.traverse((object) => {
    if ((object as THREE.Light).isLight === true) hasLight = true;
  });
  const unlit = !hasLight && !hasEnvironment;

  if (scene !== undefined && unlit) {
    makeUnlit(three, parser, scene);
  }

  const player = new AnimationPlayer(source.animations);
  const rest = new Map<
    THREE.Object3D,
    { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }
  >();
  for (const object of source.nodes.values()) {
    rest.set(object, {
      p: object.position.clone(),
      q: object.quaternion.clone(),
      s: object.scale.clone(),
    });
  }
  const animated = source.animations.some(
    (animation) => animation.channels.length > 0,
  );

  function moveNodes(): void {
    for (const sampled of player.sample()) {
      const object = source.nodes.get(sampled.node);
      if (object === undefined) continue;
      const [x = 0, y = 0, z = 0, w = 1] = sampled.values;
      if (sampled.path === "translation") object.position.set(x, y, z);
      if (sampled.path === "scale") object.scale.set(x, y, z);
      if (sampled.path === "rotation") object.quaternion.set(x, y, z, w);
      if (sampled.path === "weights") setWeights(object, sampled.values);
    }
  }

  function putNodesAtRest(): void {
    for (const [object, saved] of rest) {
      object.position.copy(saved.p);
      object.quaternion.copy(saved.q);
      object.scale.copy(saved.s);
    }
  }

  return {
    unlit,
    animated,
    loopTicks: player.loopTicks(),
    step() {
      player.step();
      moveNodes();
    },
    seek(ticks) {
      player.reset();
      putNodesAtRest();
      for (let tick = 0; tick < ticks; tick++) player.step();
      if (ticks > 0) moveNodes();
    },
    reset() {
      player.reset();
      putNodesAtRest();
    },
  };
}

function setWeights(object: THREE.Object3D, weights: number[]): void {
  const targets: THREE.Object3D[] = [object, ...object.children];
  for (const target of targets) {
    if (!isMesh(target) || target.morphTargetInfluences === undefined) continue;
    weights.forEach((weight, i) => {
      if (target.morphTargetInfluences)
        target.morphTargetInfluences[i] = weight;
    });
  }
}

/** The mesh of a node and its children that are not nodes themselves (the primitives of a mesh with several). */
function meshesOf(parser: GltfParserLike, node: THREE.Object3D): MeshLike[] {
  const meshes: MeshLike[] = [];
  if (isMesh(node)) meshes.push(node);
  for (const child of node.children) {
    const isNode = parser.associations.get(child)?.nodes !== undefined;
    if (isMesh(child) && !isNode) meshes.push(child);
  }
  return meshes;
}

function makeUnlit(
  three: Three,
  parser: GltfParserLike,
  scene: THREE.Object3D,
): void {
  const cache = new Map<string, THREE.ShaderMaterial>();

  const build = (node: THREE.Object3D): DrawNode<MeshLike> => {
    const index = parser.associations.get(node)?.nodes;
    const extras =
      index === undefined ? undefined : parser.json.nodes?.[index]?.extras;
    const trans = nodeBlend(extras);
    const layer = (extras as { layerNumber?: unknown } | undefined)
      ?.layerNumber;
    const children = node.children
      .filter((child) => parser.associations.get(child)?.nodes !== undefined)
      .map(build);
    const meshes = meshesOf(parser, node).map((mesh) => {
      const original = mesh.material;
      const materialIndex = parser.associations.get(original)?.materials;
      const definition =
        materialIndex === undefined
          ? undefined
          : parser.json.materials?.[materialIndex];
      const state = materialState(definition);
      const blended = state.mode === "blend" || trans !== "none";
      const key = `${original.uuid}|${trans}|${extraFlag(extras, "disableZTest")}|${extraFlag(extras, "disableZWrite")}|${mesh.geometry.getAttribute("color")?.itemSize ?? 0}`;
      let material = cache.get(key);
      if (material === undefined) {
        material = unlitMaterial(
          three,
          parser,
          original,
          definition,
          trans,
          extras,
          mesh,
        );
        cache.set(key, material);
      }
      mesh.material = material;
      return { item: mesh, blended };
    });
    return {
      children,
      meshes,
      layer: typeof layer === "number" ? layer : undefined,
    };
  };

  const roots = scene.children
    .filter((child) => parser.associations.get(child)?.nodes !== undefined)
    .map(build);
  let order = 0;
  for (const layer of [-1, 0, 1]) {
    for (const mesh of drawOrder(roots, layer, 0)) {
      mesh.renderOrder = order;
      order += 1;
    }
  }
  scene.traverse((object) => {
    // Ikemen GO culls a node only when it has neither skin nor morph targets.
    if (
      isMesh(object) &&
      ((object as THREE.SkinnedMesh).isSkinnedMesh ||
        object.morphTargetInfluences !== undefined)
    ) {
      object.frustumCulled = false;
    }
  });
}

function unlitMaterial(
  three: Three,
  parser: GltfParserLike,
  original: THREE.Material,
  definition: GltfJson["materials"] extends (infer M)[] | undefined
    ? M | undefined
    : never,
  trans: ReturnType<typeof nodeBlend>,
  extras: unknown,
  mesh: MeshLike,
): THREE.ShaderMaterial {
  const state = materialState(definition);
  const map = (original as THREE.MeshStandardMaterial).map ?? null;
  if (map !== null) sampleLikeIkemen(parser, map);
  const m = ikemenTextureMatrix(
    definition?.pbrMetallicRoughness?.baseColorTexture?.extensions
      ?.KHR_texture_transform,
  );
  const colorAttribute = mesh.geometry.getAttribute("color");
  const material = new three.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      map: { value: map },
      textured: { value: map === null ? 0 : 1 },
      factor: { value: new three.Vector4(...state.factor) },
      cutoff: { value: state.cutoff },
      blended: { value: state.mode === "blend" ? 1 : 0 },
      uvTransform: {
        value: new three.Matrix3().set(
          m[0] ?? 1,
          m[1] ?? 0,
          m[2] ?? 0,
          m[3] ?? 0,
          m[4] ?? 1,
          m[5] ?? 0,
          0,
          0,
          1,
        ),
      },
    },
  });
  material.vertexColors = colorAttribute !== undefined;
  material.toneMapped = false;
  material.side = state.doubleSided ? three.DoubleSide : three.FrontSide;
  material.depthFunc = three.LessDepth;
  material.depthTest = !extraFlag(extras, "disableZTest");
  material.depthWrite = !extraFlag(extras, "disableZWrite");
  if (state.mode === "blend" || trans !== "none") {
    material.transparent = true;
    material.blending = three.CustomBlending;
    material.blendEquation =
      trans === "subtract" ? three.ReverseSubtractEquation : three.AddEquation;
    material.blendSrc =
      trans === "multiply" ? three.DstColorFactor : three.OneFactor;
    material.blendDst = blendDestination(three, trans);
  } else {
    material.blending = three.NoBlending;
  }
  return material;
}

function blendDestination(
  three: Three,
  trans: ReturnType<typeof nodeBlend>,
): THREE.BlendingDstFactor {
  if (trans === "add" || trans === "subtract") return three.OneFactor;
  return three.OneMinusSrcAlphaFactor;
}

/** The sampler Ikemen GO builds for the texture, and the values three.js gets raw: the shader does the gamma. */
function sampleLikeIkemen(
  parser: GltfParserLike,
  texture: THREE.Texture,
): void {
  const index = parser.associations.get(texture)?.textures;
  const samplerIndex =
    index === undefined ? undefined : parser.json.textures?.[index]?.sampler;
  const sampler =
    samplerIndex === undefined
      ? undefined
      : parser.json.samplers?.[samplerIndex];
  const sampling = ikemenSampling(sampler);
  texture.magFilter = sampling.magFilter as THREE.MagnificationTextureFilter;
  texture.minFilter = sampling.minFilter as THREE.MinificationTextureFilter;
  texture.wrapS = sampling.wrapS as THREE.Wrapping;
  texture.wrapT = sampling.wrapT as THREE.Wrapping;
  texture.colorSpace = "";
  texture.needsUpdate = true;
}
