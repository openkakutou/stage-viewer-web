import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY, createThemeSwitch, startTheme } from "./theme.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
  window.localStorage.clear();
});

describe("startTheme", () => {
  it("puts the system's theme on the page before anything is drawn: light when it asks for light", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("light"),
    }));

    startTheme();

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("is dark when the system says nothing, as the kit's tokens are", () => {
    vi.stubGlobal("matchMedia", undefined);

    startTheme();

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("starts on the theme the user chose last time, kept under this app's own key", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");

    startTheme();

    expect(THEME_STORAGE_KEY).toBe("stage-viewer-web-theme");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });
});

describe("createThemeSwitch", () => {
  it("is the kit's compact switch on this app's key", () => {
    const element = createThemeSwitch();

    expect(element.tagName.toLowerCase()).toBe("wuik-theme-switch");
    expect(element.getAttribute("storage-key")).toBe(THEME_STORAGE_KEY);
    expect(element.hasAttribute("compact")).toBe(true);
  });
});
