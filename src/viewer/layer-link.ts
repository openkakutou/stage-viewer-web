// Which layer a layer with `positionlink` follows, as the stage library reads
// it (stage's `linkOf`, from Ikemen GO src/stage.go:1654-1664): the nearest
// layer before it that has no `positionlink`, or the first layer when every
// one before it has it. The library moves the linked layer itself; this is
// only the name the page gives. Pure: no DOM.
import type { BGElement } from "../wasm/types.ts";

/** The index of the layer the layer at `index` follows; `null` for a layer that follows none (no `positionlink`, or the first layer). */
export function linkedLayerOf(
  layers: readonly BGElement[],
  index: number,
): number | null {
  if (index === 0) return null;
  if (layers[index]?.positionLink !== true) return null;
  let link = index - 1;
  while (link > 0 && layers[link]?.positionLink === true) link -= 1;
  return link;
}
