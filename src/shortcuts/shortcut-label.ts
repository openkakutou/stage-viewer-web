// Shows an action's live key on its button, as a tooltip and for assistive
// technology: a shortcut nobody can discover barely counts as one. Same file
// as `lifebar-editor`'s and `stage-editor`'s `shortcut-label.ts`.
import type { ShortcutManager } from "@openkakutou/web-ui-kit";

export function formatShortcutTitle(
  baseLabel: string,
  key: string | undefined,
): string {
  return key === undefined ? baseLabel : `${baseLabel} (${key})`;
}

/**
 * Sets `element`'s `title` and `aria-keyshortcuts` to `actionId`'s binding on
 * `manager` and keeps them live as the user rebinds it. Returns what stops
 * listening: the manager outlives any one render of `element`.
 */
export function bindShortcutLabel(
  element: HTMLElement,
  manager: ShortcutManager,
  actionId: string,
  baseLabel: string,
): () => void {
  function apply(): void {
    const key = manager.getBinding(actionId);
    element.title = formatShortcutTitle(baseLabel, key);
    if (key === undefined) {
      element.removeAttribute("aria-keyshortcuts");
    } else {
      element.setAttribute("aria-keyshortcuts", key);
    }
  }

  function handleChange(event: Event): void {
    if ((event as CustomEvent<{ id: string }>).detail.id === actionId) {
      apply();
    }
  }

  apply();
  manager.addEventListener("change", handleChange);
  return () => manager.removeEventListener("change", handleChange);
}
