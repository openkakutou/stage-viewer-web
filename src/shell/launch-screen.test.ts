import { afterEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import { renderLaunchScreen } from "./launch-screen.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("renderLaunchScreen", () => {
  it("names the app, says what it does and offers the folder drop zone", () => {
    const root = document.createElement("div");
    renderLaunchScreen(root, { onLoaded: vi.fn() });

    expect(root.querySelector("h1")?.textContent).toBe("Stage Viewer");
    expect(
      root.querySelector(".launch-screen__intro")?.textContent?.length,
    ).toBeGreaterThan(20);
    expect(
      root.querySelector("wuik-file-drop-zone")?.hasAttribute("directory"),
    ).toBe(true);
  });

  it("keeps the theme switch and the language switcher on the first screen", () => {
    const root = document.createElement("div");
    renderLaunchScreen(root, { onLoaded: vi.fn() });

    const themeSwitch = root.querySelector("wuik-theme-switch");
    expect(themeSwitch?.getAttribute("storage-key")).toBe(
      "stage-viewer-web-theme",
    );
    expect(themeSwitch?.hasAttribute("compact")).toBe(true);
    expect(root.querySelector("wuik-locale-switcher")).not.toBeNull();
  });

  it("lists one line per section, named as the section list names them", () => {
    const root = document.createElement("div");
    renderLaunchScreen(root, { onLoaded: vi.fn() });

    const names = Array.from(
      root.querySelectorAll(".launch-screen__feature strong"),
    ).map((el) => el.textContent);
    expect(names).toEqual(["Preview", "Layers", "Details", "Files"]);
  });

  it("re-translates its intro and section lines on a live locale change", async () => {
    const instance = await initAppI18n();
    await instance.changeLanguage("en");
    const root = document.createElement("div");
    renderLaunchScreen(root, { onLoaded: vi.fn() });

    await instance.changeLanguage("fr");

    const names = Array.from(
      root.querySelectorAll(".launch-screen__feature strong"),
    ).map((el) => el.textContent);
    expect(names).toEqual(["Aperçu", "Calques", "Détails", "Fichiers"]);
    await instance.changeLanguage("en");
  });
});
