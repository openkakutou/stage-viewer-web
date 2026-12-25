// The Layers section's list: one row per BG element, back to front as the
// stage declares them, each with what it is, a status when its sprite or
// animation cannot be resolved, and two actions, hide and show alone. This
// file only builds the DOM and reports clicks; which layers are drawn is
// `layer-visibility.ts`.
import { attachListNavigation } from "@openkakutou/web-ui-kit";
import { t } from "../i18n/i18n.ts";
import { inSlices } from "../page-tasks.ts";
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
  /** What is shown under a layer's row while it is selected: how it moves. */
  factsOf?: (index: number) => HTMLElement | null;
  /** Opens the `.def` lines of a 2D layer; without it the rows have no such action. */
  onSeeSource?: (index: number) => void;
}

export interface LayerList {
  element: HTMLElement;
  /** Updates the status label of the given rows (animated layers change with the tick). */
  refreshStatuses: (indices: Iterable<number>) => void;
  /** Re-translates every row's text and action labels in place. */
  retranslate: () => void;
  /** Selects a layer's row, or none; `reveal` also scrolls the list to it (it was chosen elsewhere). */
  setSelected: (index: number | null, reveal?: boolean) => void;
  /** Shows each row's actions as the visibility state has them. */
  showVisibility: (visibility: LayerVisibility) => void;
  /** Leaves the rows not built yet unbuilt. */
  destroy: () => void;
}

/** A row takes four of the kit's controls: a few rows a task, so that a stage of a hundred layers does not hold the page. */
const ROWS_AT_ONCE = 3;

interface Layer {
  index: number;
  summary: () => string;
}

interface Row {
  item: HTMLElement;
  summary: () => string;
  row: HTMLElement;
  main: HTMLElement;
  status: HTMLElement;
  hide: HTMLElement;
  alone: HTMLElement;
  /** Only a 2D layer has `.def` lines to show, and only when the list is given a way to show them. */
  source: HTMLElement | null;
}

/** A layer's name, with its `id` when it has one: layers often share a name. */
export function layerName(element: BGElement): string {
  const name = element.name || t("background.unnamed", "(unnamed)");
  const id = element.id ?? 0;
  if (id === 0) return name;
  return `${name} · id ${id}`;
}

export function rowSummaryText(element: BGElement): string {
  const summary = t(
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
  const id = element.id ?? 0;
  if (id === 0) return summary;
  return `${summary} · id ${id}`;
}

function statusText(label: string): string {
  return label ? ` · ${label}` : "";
}

function actionButton(className: string): HTMLElement {
  const button = document.createElement("wuik-button");
  // Secondary, not ghost: a ghost button looks like plain text in a list.
  button.setAttribute("variant", "secondary");
  button.className = className;
  return button;
}

export function buildLayerList(options: LayerListOptions): LayerList {
  const element = document.createElement("div");
  element.className = "background-preview__rows";
  const rows = new Map<number, Row>();

  // One row per layer: the model (index MODEL_LAYER) then every 2D element.
  const layers: Layer[] = [];
  if (options.hasModel) {
    layers.push({
      index: MODEL_LAYER,
      summary: () => t("background.modelRow", "3D model"),
    });
  }
  options.elements.forEach((layer, index) => {
    layers.push({
      index,
      summary: () => rowSummaryText(layer),
    });
  });

  let visibility: LayerVisibility | null = null;
  let selected: number | null = null;
  let facts: HTMLElement | null = null;
  // The row whose actions are in the Tab order: the one the focus is on or,
  // with the focus elsewhere, the selected one.
  let current: Row | null = null;

  function addRow({ index, summary }: Layer): void {
    const item = document.createElement("div");
    item.className = "background-preview__item";

    const row = document.createElement("wuik-list-row");
    row.className = "background-preview__row";
    row.dataset.elementIndex = String(index);
    const main = document.createElement("span");
    main.className = "background-preview__row-main";
    main.textContent = summary();
    const status = document.createElement("span");
    status.className = "background-preview__row-status";
    row.append(main, status);
    row.addEventListener("click", () => options.onSelect(index));

    const hide = actionButton("background-preview__hide");
    hide.addEventListener("click", () => options.onToggleHidden(index));
    const alone = actionButton("background-preview__alone");
    alone.addEventListener("click", () => options.onToggleAlone(index));

    item.append(row, hide, alone);
    let source: HTMLElement | null = null;
    const { onSeeSource } = options;
    if (onSeeSource !== undefined && index !== MODEL_LAYER) {
      source = actionButton("background-preview__source");
      source.addEventListener("click", () => onSeeSource(index));
      item.appendChild(source);
    }
    const entry = { item, summary, row, main, status, hide, alone, source };
    rows.set(index, entry);
    showStatusOf(index, entry);
    showActionsOf(index, entry);
    element.appendChild(item);
    if (index === selected) {
      row.toggleAttribute("selected", true);
      showFacts();
    }
    if (current === null) current = entry;
    placeActionStopOf(entry);
  }

  function showStatusOf(index: number, entry: Row): void {
    if (index === MODEL_LAYER) return;
    // Called at each tick for the animated layers: written only when it changes.
    const text = statusText(options.statusLabelOf(index));
    if (entry.status.textContent !== text) entry.status.textContent = text;
  }

  function showActionsOf(index: number, entry: Row): void {
    const visible = visibility === null || isLayerVisible(visibility, index);
    const isAlone = visibility !== null && visibility.alone === index;
    const hiddenByUser = visibility?.hidden.has(index) ?? false;
    const layer = entry.summary();
    entry.hide.textContent = hiddenByUser
      ? t("background.show", "Show")
      : t("background.hide", "Hide");
    // Each name says which layer it is for (a list of "Hide, Hide, Hide"
    // tells a screen reader nothing), the visible text coming first.
    entry.hide.setAttribute(
      "aria-label",
      hiddenByUser
        ? t("background.showLayer", "Show {{layer}}", { layer })
        : t("background.hideLayer", "Hide {{layer}}", { layer }),
    );
    entry.alone.setAttribute(
      "aria-label",
      t("background.showLayerAlone", "Show {{layer}} alone", { layer }),
    );
    entry.hide.setAttribute("aria-pressed", String(hiddenByUser));
    entry.alone.textContent = t("background.showAlone", "Show alone");
    entry.alone.setAttribute("aria-pressed", String(isAlone));
    if (entry.source !== null) {
      entry.source.textContent = t("background.seeSource", "See the source");
      entry.source.setAttribute(
        "aria-label",
        t("background.seeSourceOf", "See the source of {{layer}}", { layer }),
      );
    }
    entry.row.classList.toggle("background-preview__row--off", !visible);
  }

  function showActions(): void {
    for (const [index, entry] of rows) showActionsOf(index, entry);
  }

  // One tab stop on the rows (arrow keys, Home, End and type-to-find from the
  // kit), and the actions of one row only in the Tab order: a stage with forty
  // layers took a hundred and twenty presses of Tab to cross.
  function placeActionStopOf(entry: Row): void {
    const tabIndex = entry === current ? 0 : -1;
    const actions = [entry.hide, entry.alone];
    if (entry.source !== null) actions.push(entry.source);
    for (const action of actions) {
      const inner = action.shadowRoot?.querySelector("button");
      if (inner) inner.tabIndex = tabIndex;
    }
  }
  function moveActionStop(next: Row): void {
    if (next === current) return;
    const previous = current;
    current = next;
    if (previous !== null) placeActionStopOf(previous);
    placeActionStopOf(next);
  }
  element.addEventListener("focusin", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(
      ".background-preview__item",
    );
    const entry = [...rows.values()].find(
      (candidate) => candidate.item === item,
    );
    if (entry) moveActionStop(entry);
  });

  function showFacts(): void {
    facts?.remove();
    facts = null;
    if (selected === null) return;
    facts = options.factsOf?.(selected) ?? null;
    if (facts !== null) rows.get(selected)?.item.appendChild(facts);
  }

  const cancelRows = inSlices(layers, ROWS_AT_ONCE, addRow);
  attachListNavigation(element);

  return {
    element,
    refreshStatuses(indices) {
      for (const index of indices) {
        const entry = rows.get(index);
        if (entry !== undefined) showStatusOf(index, entry);
      }
    },
    retranslate() {
      for (const [index, entry] of rows) {
        entry.main.textContent = entry.summary();
        showStatusOf(index, entry);
      }
      showActions();
      showFacts();
    },
    setSelected(index, reveal = false) {
      if (selected !== null) {
        rows.get(selected)?.row.toggleAttribute("selected", false);
      }
      selected = index;
      if (index === null) {
        showFacts();
        return;
      }
      const entry = rows.get(index);
      entry?.row.toggleAttribute("selected", true);
      showFacts();
      if (reveal) entry?.item.scrollIntoView?.({ block: "nearest" });
      if (entry !== undefined && !element.contains(document.activeElement)) {
        moveActionStop(entry);
      }
    },
    showVisibility(next) {
      visibility = next;
      showActions();
    },
    destroy: cancelRows,
  };
}
