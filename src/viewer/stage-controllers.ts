// The background controllers of the whole stage, in the Details section: those
// that act on no layer first, in sight, then every one with what it acts on,
// folded (a stage may have a hundred).
import { t } from "../i18n/i18n.ts";
import type { BGCtrlDef, BGElement } from "../wasm/types.ts";
import {
  type StageController,
  actsOn,
  controllersOfStage,
  describeController,
} from "./controllers.ts";
import { layerName } from "./layer-list.ts";

const NAMED_AT_MOST = 4;

export interface StageControllersOptions {
  layers: readonly BGElement[];
  groups: readonly BGCtrlDef[] | null;
  /** Opens the .def lines of the controller at `order`; without it there is no such action. */
  onSeeController?: (order: number) => void;
}

function layersText(
  entry: StageController,
  layers: readonly BGElement[],
): string {
  if (entry.ids === null) {
    return t("controllers.everyLayer", "acts on every layer");
  }
  const names = layers.filter((layer) => actsOn(entry, layer)).map(layerName);
  if (names.length === 0) {
    return t("controllers.noSuchLayer", "id {{ids}}, no such layer", {
      ids: entry.ids.join(", "),
    });
  }
  const named = names.slice(0, NAMED_AT_MOST).join(", ");
  const more = names.length - NAMED_AT_MOST;
  if (more > 0) {
    return t("controllers.actsOnMore", "acts on {{layers}} and {{more}} more", {
      layers: named,
      more: String(more),
    });
  }
  return t("controllers.actsOn", "acts on {{layers}}", { layers: named });
}

export function buildStageControllers(
  options: StageControllersOptions,
): HTMLElement {
  const { layers, groups, onSeeController } = options;
  const controllers = controllersOfStage(groups);

  const element = document.createElement("wuik-panel");
  element.className = "stage-controllers";
  const heading = document.createElement("h3");
  heading.textContent = t("controllers.heading", "Background controllers");
  element.appendChild(heading);
  if (controllers.length === 0) {
    const none = document.createElement("p");
    none.textContent = t(
      "controllers.none",
      "This stage has no background controller.",
    );
    element.appendChild(none);
    return element;
  }

  function buildItem(entry: StageController): HTMLElement {
    const item = document.createElement("li");
    item.className = "stage-controllers__item";
    const text = document.createElement("span");
    const description = describeController(entry);
    text.textContent = `${description} · ${layersText(entry, layers)}`;
    item.appendChild(text);
    if (onSeeController !== undefined) {
      const button = document.createElement("wuik-button");
      button.setAttribute("variant", "secondary");
      button.textContent = t("background.seeSource", "See the source");
      button.setAttribute(
        "aria-label",
        t("background.seeSourceOf", "See the source of {{layer}}", {
          layer: description,
        }),
      );
      button.addEventListener("click", () => onSeeController(entry.order));
      item.appendChild(button);
    }
    return item;
  }

  const lost = controllers.filter(
    (entry) => !layers.some((layer) => actsOn(entry, layer)),
  );
  if (lost.length > 0) {
    const sentence = document.createElement("p");
    sentence.className = "stage-controllers__lost";
    if (lost.length === 1) {
      sentence.textContent = t(
        "controllers.lostOne",
        "1 controller acts on no layer: no layer has its id.",
      );
    } else {
      sentence.textContent = t(
        "controllers.lostMany",
        "{{number}} controllers act on no layer: no layer has their id.",
        { number: String(lost.length) },
      );
    }
    const list = document.createElement("ul");
    list.className = "stage-controllers__list stage-controllers__lost-list";
    list.append(...lost.map(buildItem));
    element.append(sentence, list);
  }

  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = t(
    "controllers.every",
    "Every controller ({{number}})",
    {
      number: String(controllers.length),
    },
  );
  const list = document.createElement("ul");
  list.className = "stage-controllers__list";
  details.append(summary, list);
  details.addEventListener("toggle", () => {
    if (!details.open || list.childElementCount > 0) return;
    list.append(...controllers.map(buildItem));
  });
  element.appendChild(details);
  return element;
}
