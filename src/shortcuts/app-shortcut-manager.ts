// The shared keyboard-shortcut manager for this app's actions, wired through
// `web-ui-kit`'s own `ShortcutManager`, as `lifebar-editor` and `stage-editor`
// do. A single module-level instance: the keydown dispatcher, the shortcuts
// panel and each button's live label must all see the same bindings.
import { ShortcutManager } from "@openkakutou/web-ui-kit";
import { registerAppShortcuts } from "./app-shortcuts.ts";

// Scoped to this app: the kit's default key is shared by every app of the same
// origin, which would leak one app's rebindings into another's.
const STORAGE_KEY = "stage-viewer-web-shortcuts";

/** Builds a fresh manager with this app's actions registered; tests give it a storage of their own. */
export function createAppShortcutManager(storage?: Storage): ShortcutManager {
  const manager = new ShortcutManager({ storageKey: STORAGE_KEY, storage });
  registerAppShortcuts(manager);
  return manager;
}

export const appShortcutManager = createAppShortcutManager();
