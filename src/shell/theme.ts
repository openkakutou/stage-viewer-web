// The theme comes from the kit (`createThemeController`, `<wuik-theme-switch>`,
// web-ui-kit 0.25), as in the other apps: the system's theme at first, then the
// user's choice, remembered under this app's own key. This file only holds the
// key.
import { createThemeController } from "@openkakutou/web-ui-kit";

export const THEME_STORAGE_KEY = "stage-viewer-web-theme";

/** Sets the page's starting theme: call it first in the entry module, before anything is drawn. */
export function startTheme(): void {
  createThemeController(THEME_STORAGE_KEY).start();
}

/** The kit's switch between dark and light, compact: one short word, the full text as its accessible name (the toolbar has no room for the long one in French). */
export function createThemeSwitch(): HTMLElement {
  const element = document.createElement("wuik-theme-switch");
  element.setAttribute("storage-key", THEME_STORAGE_KEY);
  element.setAttribute("compact", "");
  return element;
}
