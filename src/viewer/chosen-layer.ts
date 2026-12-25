// The line under the stage that names the layer chosen, by a click on the stage
// or in the list, with its row (how it moves, its `.def` lines) one click away. It is
// always there, saying what a click does while none is chosen: a line that came
// with the first click would resize the stage under the pointer.
import { t } from "../i18n/i18n.ts";

export interface ChosenLayer {
  index: number;
  /** Its place among the layers under the click, 1 for the front one; absent for a layer chosen in the list. */
  place?: number;
  count?: number;
}

export interface ChosenLayerOptions {
  nameOf: (index: number) => string;
  /** Shows the layer's row in the Layers section; without it there is no such action. */
  onShowInLayers?: () => void;
}

export interface ChosenLayerLine {
  element: HTMLElement;
  show(chosen: ChosenLayer): void;
  /** The click met no layer. */
  showNothing(): void;
  retranslate(): void;
}

export function buildChosenLayerLine(
  options: ChosenLayerOptions,
): ChosenLayerLine {
  const element = document.createElement("div");
  element.className = "chosen-layer";
  const text = document.createElement("span");
  text.className = "chosen-layer__text";
  text.setAttribute("role", "status");
  element.appendChild(text);

  let chosen: ChosenLayer | null = null;
  let hasMissed = false;

  const { onShowInLayers } = options;
  let row: HTMLElement | null = null;
  if (onShowInLayers !== undefined) {
    row = document.createElement("wuik-button");
    row.setAttribute("variant", "secondary");
    row.className = "chosen-layer__row";
    row.addEventListener("click", onShowInLayers);
    element.appendChild(row);
  }

  function sentence(): string {
    if (chosen === null) {
      if (hasMissed) {
        return t("chosenLayer.nothing", "No layer is seen there.");
      }
      return t(
        "chosenLayer.hint",
        "Click the stage to choose the layer you point at.",
      );
    }
    const layer = options.nameOf(chosen.index);
    if (chosen.count === undefined || chosen.count < 2) return layer;
    const values = {
      layer,
      place: String(chosen.place),
      count: String(chosen.count),
    };
    if (chosen.place === chosen.count) {
      return t(
        "chosenLayer.lastOf",
        "{{layer}} · {{place}} of {{count}} layers here: click again for the one in front",
        values,
      );
    }
    return t(
      "chosenLayer.oneOf",
      "{{layer}} · {{place}} of {{count}} layers here: click again for the one behind",
      values,
    );
  }

  function show(): void {
    text.textContent = sentence();
    text.title = text.textContent;
    if (row !== null) {
      row.textContent = t("chosenLayer.showInLayers", "Show in Layers");
      row.hidden = chosen === null;
    }
  }
  show();

  return {
    element,
    show(next) {
      chosen = next;
      show();
    },
    showNothing() {
      chosen = null;
      hasMissed = true;
      show();
    },
    retranslate: show,
  };
}
