// How a layer moves, under its row in the Layers list: with the camera, by
// itself, to and fro, and by which controllers of the stage, each value under
// the key the .def writes it with.
import { t } from "../i18n/i18n.ts";
import type { BGCtrl, BGCtrlDef, BGElement, BGSine } from "../wasm/types.ts";

/** A controller acting on a layer. */
export interface ActingController {
  group: BGCtrlDef;
  controller: BGCtrl;
  /** Its place among the controllers of every group, in the order of the file. */
  order: number;
}

/** Ikemen GO's rule (stage.go:1687-1720 and 1776-1785, as the stage library's `ctrlTargets`): the controller's ids, else its group's; none, or -1 alone, is every layer. */
function targets(ids: readonly number[], layerId: number): boolean {
  if (ids.length === 0) return true;
  if (ids.length === 1 && ids[0] === -1) return true;
  return layerId >= 0 && ids.includes(layerId);
}

export function controllersOf(
  groups: readonly BGCtrlDef[] | null,
  layer: BGElement,
): ActingController[] {
  const acting: ActingController[] = [];
  let order = 0;
  for (const group of groups ?? []) {
    for (const controller of group.controllers ?? []) {
      let ids = controller.ctrlIds ?? [];
      if (ids.length === 0) ids = group.ctrlIds ?? [];
      if (targets(ids, layer.id ?? 0)) {
        acting.push({ group, controller, order });
      }
      order += 1;
    }
  }
  return acting;
}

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

function factsOf(layer: BGElement): [string, string][] {
  const velocityX = layer.velocityX ?? 0;
  const velocityY = layer.velocityY ?? 0;
  let velocity = no();
  if (velocityX !== 0 || velocityY !== 0) {
    velocity = pair(velocityX, velocityY);
  }
  return [
    [
      t("layerFacts.delta", "Moves with the camera (delta)"),
      pair(layer.deltaX, layer.deltaY),
    ],
    [t("layerFacts.velocity", "Moves by itself, a tick (velocity)"), velocity],
    [t("layerFacts.sinX", "Swings sideways (sin.x)"), swing(layer.sinX)],
    [t("layerFacts.sinY", "Swings up and down (sin.y)"), swing(layer.sinY)],
    [t("layerFacts.id", "Id for the controllers (id)"), String(layer.id ?? 0)],
  ];
}

function describe({ group, controller }: ActingController): string {
  const params = controller.params ?? [];
  const written = params.find(({ key }) => key === "time")?.value;
  const values = params
    .filter(({ key }) => key !== "time")
    .map(({ key, value }) => `${key} = ${value}`);
  return [
    group.name || t("background.unnamed", "(unnamed)"),
    controller.type,
    t("layerFacts.tick", "tick {{tick}}", {
      tick: written ?? String(controller.time),
    }),
    ...values,
  ].join(" · ");
}

export interface LayerFactsOptions {
  layer: BGElement;
  groups: readonly BGCtrlDef[] | null;
  /** Opens the .def lines of the controller at `order`; without it the controllers have no such action. */
  onSeeController?: (order: number) => void;
}

export function buildLayerFacts(options: LayerFactsOptions): HTMLElement {
  const element = document.createElement("div");
  element.className = "layer-facts";
  const list = document.createElement("dl");
  list.className = "layer-facts__list";
  for (const [name, value] of factsOf(options.layer)) {
    const term = document.createElement("dt");
    term.textContent = name;
    const definition = document.createElement("dd");
    definition.textContent = value;
    list.append(term, definition);
  }
  element.appendChild(list);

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
    text.textContent = describe(entry);
    item.appendChild(text);
    const { onSeeController } = options;
    if (onSeeController !== undefined) {
      const button = document.createElement("wuik-button");
      button.setAttribute("variant", "secondary");
      button.textContent = t("background.seeSource", "See the source");
      button.setAttribute(
        "aria-label",
        t("background.seeSourceOf", "See the source of {{layer}}", {
          layer: describe(entry),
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
