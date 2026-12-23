// Which layers the preview draws: every one, minus the ones hidden, or just
// one shown alone. Pure: no DOM. Layers are told apart by their element index.

/** The index the 3D model has among the layers: below every 2D element, which start at 0. */
export const MODEL_LAYER = -1;

export interface LayerVisibility {
  readonly hidden: ReadonlySet<number>;
  /** The one layer shown alone, hiding all others; `null` when none is. */
  readonly alone: number | null;
}

export const INITIAL_VISIBILITY: LayerVisibility = {
  hidden: new Set(),
  alone: null,
};

export function isLayerVisible(state: LayerVisibility, index: number): boolean {
  if (state.alone !== null) return index === state.alone;
  return !state.hidden.has(index);
}

/** Hides a layer, or shows it again. What is hidden is kept while a layer is shown alone. */
export function toggleHidden(
  state: LayerVisibility,
  index: number,
): LayerVisibility {
  const hidden = new Set(state.hidden);
  if (hidden.has(index)) {
    hidden.delete(index);
  } else {
    hidden.add(index);
  }
  return { ...state, hidden };
}

/** Shows a layer alone, or, if it already is, goes back to what was hidden before. */
export function toggleShowAlone(
  state: LayerVisibility,
  index: number,
): LayerVisibility {
  if (state.alone === index) return { ...state, alone: null };
  return { ...state, alone: index };
}

export function showAll(): LayerVisibility {
  return INITIAL_VISIBILITY;
}
