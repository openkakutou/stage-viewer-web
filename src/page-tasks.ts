// Cuts the building of a screen into several tasks, so that the page draws and
// answers in between: opening a stage of a hundred layers was one task of close
// to a second on a slow machine.

/** Runs `work` in a task of its own, after the page had a chance to draw. Returns what cancels it. */
export function inLaterTask(work: () => void): () => void {
  const timer = setTimeout(work, 0);
  return () => clearTimeout(timer);
}

/**
 * Calls `work` on every item, in order, `size` of them at a time: the first
 * ones at once, the others in later tasks. Returns what cancels those to come.
 */
export function inSlices<Item>(
  items: readonly Item[],
  size: number,
  work: (item: Item) => void,
): () => void {
  let cancel = (): void => {};
  function doFrom(start: number): void {
    for (const item of items.slice(start, start + size)) work(item);
    const next = start + size;
    if (next < items.length) cancel = inLaterTask(() => doFrom(next));
  }
  doFrom(0);
  return () => cancel();
}
