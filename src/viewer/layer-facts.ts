// How a layer moves, under its row in the Layers list: with the camera, by
// itself, to and fro, and by which controllers of the stage, each value under
// the key the .def writes it with.
import { t } from "../i18n/i18n.ts";
import type {
  BGAnimation,
  BGCtrlDef,
  BGElement,
  BGSine,
} from "../wasm/types.ts";
import { controllersOf, describeController } from "./controllers.ts";
import type { LayerReach } from "./layer-reach.ts";

function no(): string {
  return t("layerFacts.no", "no");
}

function pair(x: number, y: number): string {
  return `${x}, ${y}`;
}

function swing(sine: BGSine | null | undefined): string {
  if (sine === null || sine === undefined) return no();
  return t(
    "layerFacts.swing",
    "{{radius}} either way, every {{ticks}} ticks, from {{phase}}°",
    {
      radius: String(sine.radius),
      ticks: String(sine.loopTime),
      phase: String(sine.phase),
    },
  );
}

/** How many frame times are written out before the rest is left to the total. */
const TIMES_AT_MOST = 6;

/** How long the frames of a layer's action last: what makes it fast or slow. */
function animationText(
  actionNumber: number,
  animation: BGAnimation | undefined,
): string {
  const action = String(actionNumber);
  if (animation === undefined) {
    return t(
      "layerFacts.noAction",
      "{{action}}: the stage has no such action",
      { action },
    );
  }
  const times = animation.frames.map(({ time }) => time);
  const frames = String(times.length);
  const stays = times.at(-1) === -1;
  const lasting = times.filter((time) => time >= 0);
  if (stays && lasting.length === 0) {
    return t("layerFacts.oneFrame", "{{action}}: 1 frame, which stays", {
      action,
    });
  }
  let written = lasting.slice(0, TIMES_AT_MOST).join(", ");
  if (lasting.length > TIMES_AT_MOST) written += "…";
  if (stays) {
    return t(
      "layerFacts.framesThenStays",
      "{{action}}: {{frames}} frames, {{times}} ticks, then the last stays",
      { action, frames, times: written },
    );
  }
  const total = String(lasting.reduce((sum, time) => sum + time, 0));
  if (times.length > 1 && lasting.every((time) => time === lasting[0])) {
    return t(
      "layerFacts.framesAlike",
      "{{action}}: {{frames}} frames, {{time}} ticks each, {{total}} in all",
      { action, frames, time: String(lasting[0]), total },
    );
  }
  return t(
    "layerFacts.frames",
    "{{action}}: {{frames}} frames, {{times}} ticks, {{total}} in all",
    { action, frames, times: written, total },
  );
}

/** What a layer's own `delta` is worth: nothing when it follows another layer, which moves it. */
function deltaText(layer: BGElement, linkedLayer: BGElement | null): string {
  if (layer.positionLink !== true) return pair(layer.deltaX, layer.deltaY);
  if (linkedLayer === null) return t("layerFacts.deltaNotRead", "not read");
  return t("layerFacts.deltaOfLink", "not read: it moves with {{name}}", {
    name: linkedLayer.name,
  });
}

function linkText(layer: BGElement, linkedLayer: BGElement | null): string {
  if (layer.positionLink !== true) return no();
  if (linkedLayer === null) {
    return t("layerFacts.linkToNone", "yes, but no layer comes before it");
  }
  return linkedLayer.name;
}

function maskWindowText(maskWindow: BGElement["maskWindow"]): string {
  if (maskWindow === null || maskWindow === undefined) return no();
  const [x1, y1, x2, y2] = maskWindow;
  return t(
    "layerFacts.maskWindowValue",
    "{{x1}}, {{y1}} to {{x2}}, {{y2}} (x from the middle of the view, the far corner left out)",
    { x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) },
  );
}

function factsOf({
  layer,
  animation,
  linkedLayer = null,
}: LayerFactsOptions): [string, string][] {
  const velocityX = layer.velocityX ?? 0;
  const velocityY = layer.velocityY ?? 0;
  let velocity = no();
  if (velocityX !== 0 || velocityY !== 0) {
    velocity = pair(velocityX, velocityY);
  }
  const played: [string, string][] = [];
  if (layer.type === "anim") {
    played.push([
      t("layerFacts.animation", "Plays an animation (actionno)"),
      animationText(layer.actionNumber, animation),
    ]);
  }
  return [
    [
      t("layerFacts.delta", "Moves with the camera (delta)"),
      deltaText(layer, linkedLayer),
    ],
    [t("layerFacts.velocity", "Moves by itself, a tick (velocity)"), velocity],
    [t("layerFacts.sinX", "Swings sideways (sin.x)"), swing(layer.sinX)],
    [t("layerFacts.sinY", "Swings up and down (sin.y)"), swing(layer.sinY)],
    ...played,
    [
      t("layerFacts.positionLink", "Follows another layer (positionlink)"),
      linkText(layer, linkedLayer),
    ],
    [
      t("layerFacts.maskWindow", "Window that hides the rest (maskwindow)"),
      maskWindowText(layer.maskWindow),
    ],
    [t("layerFacts.id", "Id for the controllers (id)"), String(layer.id ?? 0)],
  ];
}

function reachText({ left, right }: LayerReach): string {
  const values = { left: String(left), right: String(right) };
  if (left > 0 && right > 0) {
    return t(
      "layerFacts.shortBoth",
      "its picture is {{left}} px short on the left, {{right}} px on the right",
      values,
    );
  }
  if (left > 0) {
    return t(
      "layerFacts.shortLeft",
      "its picture is {{left}} px short on the left",
      values,
    );
  }
  if (right > 0) {
    return t(
      "layerFacts.shortRight",
      "its picture is {{right}} px short on the right",
      values,
    );
  }
  return t("layerFacts.covers", "covers the screen");
}

export interface LayerFactsOptions {
  layer: BGElement;
  /** The layer `layer` follows with `positionlink` (`linkedLayerOf`); `null` when there is none. */
  linkedLayer?: BGElement | null;
  groups: readonly BGCtrlDef[] | null;
  /** Opens the .def lines of the controller at `order`; without it the controllers have no such action. */
  onSeeController?: (order: number) => void;
  /** The action an `anim` layer plays, when the stage has it. */
  animation?: BGAnimation;
  /** Opens the .def lines of an action; without it the animation has no such action. */
  onSeeAnimation?: (actionNumber: number) => void;
  /** Whether the layer covers the screen where the camera sees the farthest; `null` for one that is not wide. Its line comes with the answer. */
  reach?: Promise<LayerReach | null>;
}

export function buildLayerFacts(options: LayerFactsOptions): HTMLElement {
  const element = document.createElement("div");
  element.className = "layer-facts";
  const list = document.createElement("dl");
  list.className = "layer-facts__list";
  function addFact(name: string, value: string): void {
    const term = document.createElement("dt");
    term.textContent = name;
    const definition = document.createElement("dd");
    definition.textContent = value;
    list.append(term, definition);
  }
  for (const [name, value] of factsOf(options)) addFact(name, value);
  void options.reach?.then((reach) => {
    if (reach === null) return;
    addFact(
      t("layerFacts.reach", "At the ends of the camera, zoomed out"),
      reachText(reach),
    );
  });
  element.appendChild(list);

  const { layer, animation, onSeeAnimation } = options;
  if (
    layer.type === "anim" &&
    animation !== undefined &&
    onSeeAnimation !== undefined
  ) {
    const source = document.createElement("wuik-button");
    source.setAttribute("variant", "secondary");
    source.className = "layer-facts__animation-source";
    source.textContent = t(
      "layerFacts.seeAnimation",
      "See the frames of the animation",
    );
    source.addEventListener("click", () => onSeeAnimation(layer.actionNumber));
    element.appendChild(source);
  }

  const acting = controllersOf(options.groups, options.layer);
  const heading = document.createElement("p");
  heading.className = "layer-facts__heading";
  if (acting.length === 0) {
    heading.textContent = t(
      "layerFacts.noController",
      "No controller acts on this layer.",
    );
    element.appendChild(heading);
    return element;
  }
  heading.textContent = t(
    "layerFacts.controllers",
    "Controllers that act on this layer ({{count}})",
    { count: String(acting.length) },
  );
  const controllers = document.createElement("ul");
  controllers.className = "layer-facts__controllers";
  for (const entry of acting) {
    const item = document.createElement("li");
    item.className = "layer-facts__controller";
    const text = document.createElement("span");
    text.textContent = describeController(entry);
    item.appendChild(text);
    const { onSeeController } = options;
    if (onSeeController !== undefined) {
      const button = document.createElement("wuik-button");
      button.setAttribute("variant", "secondary");
      button.textContent = t("background.seeSource", "See the source");
      button.setAttribute(
        "aria-label",
        t("background.seeSourceOf", "See the source of {{layer}}", {
          layer: describeController(entry),
        }),
      );
      button.addEventListener("click", () => onSeeController(entry.order));
      item.appendChild(button);
    }
    controllers.appendChild(item);
  }
  element.append(heading, controllers);
  return element;
}
