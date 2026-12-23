// The Layers section's list: one row per BG element, back to front as the
// stage declares them, each with what it is, a status when its sprite or
// animation cannot be resolved, and two actions, hide and show alone. This
// file only builds the DOM and reports clicks; which layers are drawn is
// `layer-visibility.ts`.
import { t } from "../i18n/i18n.ts";
import type { BGElement } from "../wasm/types.ts";
import {
  type LayerVisibility,
  MODEL_LAYER,
  isLayerVisible,
} from "./layer-visibility.ts";

export interface LayerListOptions {
  elements: readonly BGElement[];
  /** The stage has a 3D model: its row comes first (it is drawn behind the 2D layers) and answers to `MODEL_LAYER`. */
  hasModel?: boolean;
  statusLabelOf: (index: number) => string;
  onSelect: (index: number) => void;
  onToggleHidden: (index: number) => void;
  onToggleAlone: (index: number) => void;
}

export interface LayerList {
  element: HTMLElement;
  /** Updates the status label of the given rows (animated layers change with the tick). */
  refreshStatuses: (indices: Iterable<number>) => void;
  /** Re-translates every row's text and action labels in place. */
  retranslate: () => void;
  setSelected: (index: number) => void;
  /** Shows each row's actions as the visibility state has them. */
  showVisibility: (visibility: LayerVisibility) => void;
}

interface Row {
  row: HTMLElement;
  main: HTMLElement;
  status: HTMLElement;
  hide: HTMLElement;
  alone: HTMLElement;
}

export function rowSummaryText(element: BGElement): string {
  return t(
    "background.rowSummary",
    "{{name}} · {{type}} · layer {{layerNo}} · ({{startX}}, {{startY}})",
    {
      name: element.name || t("background.unnamed", "(unnamed)"),
      type: element.type,
      layerNo: String(element.layerNo),
      startX: String(element.startX),
      startY: String(element.startY),
    },
  );
}

function statusText(label: string): string {
  return label ? ` · ${label}` : "";
}

function actionButton(className: string): HTMLElement {
  const button = document.createElement("wuik-button");
  button.setAttribute("variant", "ghost");
  button.className = className;
  return button;
}

export function buildLayerList(options: LayerListOptions): LayerList {
  const element = document.createElement("div");
  element.className = "background-preview__rows";
  const rows = new Map<number, Row>();
  let visibility: LayerVisibility | null = null;

  // One row per layer: the model (index MODEL_LAYER) then every 2D element.
  const layers: Array<{
    index: number;
    summary: () => string;
    status: string;
  }> = [];
  if (options.hasModel) {
    layers.push({
      index: MODEL_LAYER,
      summary: () => t("background.modelRow", "3D model"),
      status: "",
    });
  }
  options.elements.forEach((layer, index) => {
    layers.push({
      index,
      summary: () => rowSummaryText(layer),
      status: options.statusLabelOf(index),
    });
  });

  for (const { index, summary, status: initialStatus } of layers) {
    const item = document.createElement("div");
    item.className = "background-preview__item";

    const row = document.createElement("wuik-list-row");
    row.className = "background-preview__row";
    row.dataset.elementIndex = String(index);
    const main = document.createElement("span");
    main.className = "background-preview__row-main";
    const status = document.createElement("span");
    status.className = "background-preview__row-status";
    row.append(main, status);
    row.addEventListener("click", () => options.onSelect(index));

    const hide = actionButton("background-preview__hide");
    hide.addEventListener("click", () => options.onToggleHidden(index));
    const alone = actionButton("background-preview__alone");
    alone.addEventListener("click", () => options.onToggleAlone(index));

    item.append(row, hide, alone);
    element.appendChild(item);
    rows.set(index, { row, main, status, hide, alone });
    main.textContent = summary();
    status.textContent = statusText(initialStatus);
  }

  function showActions(): void {
    for (const [index, entry] of rows) {
      const visible = visibility === null || isLayerVisible(visibility, index);
      const isAlone = visibility !== null && visibility.alone === index;
      const hiddenByUser = visibility?.hidden.has(index) ?? false;
      entry.hide.textContent = hiddenByUser
        ? t("background.show", "Show")
        : t("background.hide", "Hide");
      entry.hide.setAttribute("aria-pressed", String(hiddenByUser));
      entry.alone.textContent = t("background.showAlone", "Show alone");
      entry.alone.setAttribute("aria-pressed", String(isAlone));
      entry.row.classList.toggle("background-preview__row--off", !visible);
    }
  }
  showActions();

  return {
    element,
    refreshStatuses(indices) {
      for (const index of indices) {
        const entry = rows.get(index);
        if (entry) {
          entry.status.textContent = statusText(options.statusLabelOf(index));
        }
      }
    },
    retranslate() {
      for (const { index, summary } of layers) {
        const entry = rows.get(index);
        if (!entry) continue;
        entry.main.textContent = summary();
        if (index !== MODEL_LAYER) {
          entry.status.textContent = statusText(options.statusLabelOf(index));
        }
      }
      showActions();
    },
    setSelected(selected) {
      for (const [index, entry] of rows) {
        entry.row.toggleAttribute("selected", index === selected);
      }
    },
    showVisibility(next) {
      visibility = next;
      showActions();
    },
  };
}
