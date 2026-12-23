import { afterEach, describe, expect, it } from "vitest";
import { initAppI18n } from "./i18n/i18n.ts";
import { renderApp } from "./main.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("renderApp", () => {
  it("opens on the launch screen, full frame, with no toolbar until a stage is loaded", () => {
    const root = document.createElement("div");

    renderApp(root, "0.1.0");

    expect(root.querySelector(".launch-screen")).not.toBeNull();
    expect(root.querySelector("wuik-file-drop-zone")).not.toBeNull();
    expect(root.querySelector("wuik-toolbar")).toBeNull();
    expect(root.querySelector("wuik-tabs")).toBeNull();
  });

  it("keeps the language switcher on the launch screen, labelled for accessibility", () => {
    const root = document.createElement("div");

    renderApp(root, "0.1.0");

    const switcher = root.querySelector("wuik-locale-switcher");
    expect(switcher?.getAttribute("label")).toBe("Language");
  });

  it("replaces previous content instead of appending on repeated renders", () => {
    const root = document.createElement("div");

    renderApp(root, "0.1.0");
    renderApp(root, "0.2.0");

    expect(root.querySelectorAll(".launch-screen")).toHaveLength(1);
    expect(root.querySelectorAll("wuik-locale-switcher")).toHaveLength(1);
  });

  it("re-translates the locale switcher's label on a live locale change", async () => {
    const instance = await initAppI18n();
    await instance.changeLanguage("en");
    const root = document.createElement("div");
    renderApp(root, "0.1.0");

    await instance.changeLanguage("fr");

    expect(
      root.querySelector("wuik-locale-switcher")?.getAttribute("label"),
    ).toBe("Langue");
    await instance.changeLanguage("en");
  });
});
