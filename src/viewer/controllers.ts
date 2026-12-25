// The background controllers of a stage ([BGCtrlDef] and [BGCtrl]): which layers
// each acts on, and what it says in one line. No DOM.
import { t } from "../i18n/i18n.ts";
import type { BGCtrl, BGCtrlDef, BGElement } from "../wasm/types.ts";

/** A controller of the stage, and where it stands. */
export interface StageController {
  group: BGCtrlDef;
  controller: BGCtrl;
  /** Its place among the controllers of every group, in the order of the file. */
  order: number;
  /** The ids it names, its own or its group's; `null` for every layer. */
  ids: readonly number[] | null;
}

/** Ikemen GO's rule (stage.go:1687-1720 and 1776-1785, as the stage library's `ctrlTargets`): the controller's ids, else its group's; none, or -1 alone, is every layer. */
export function controllersOfStage(
  groups: readonly BGCtrlDef[] | null,
): StageController[] {
  const found: StageController[] = [];
  for (const group of groups ?? []) {
    for (const controller of group.controllers ?? []) {
      let ids: readonly number[] | null = controller.ctrlIds ?? [];
      if (ids.length === 0) ids = group.ctrlIds ?? [];
      const isEveryLayer =
        ids.length === 0 || (ids.length === 1 && ids[0] === -1);
      if (isEveryLayer) ids = null;
      found.push({ group, controller, order: found.length, ids });
    }
  }
  return found;
}

export function actsOn(entry: StageController, layer: BGElement): boolean {
  if (entry.ids === null) return true;
  const id = layer.id ?? 0;
  return id >= 0 && entry.ids.includes(id);
}

export function controllersOf(
  groups: readonly BGCtrlDef[] | null,
  layer: BGElement,
): StageController[] {
  return controllersOfStage(groups).filter((entry) => actsOn(entry, layer));
}

/** A controller in one line: its group, what it does, when, and the values it writes. */
export function describeController({
  group,
  controller,
}: Pick<StageController, "group" | "controller">): string {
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
