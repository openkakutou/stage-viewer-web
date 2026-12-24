import { describe, expect, it } from "vitest";
import { createAppShortcutManager } from "./app-shortcut-manager.ts";
import { bindShortcutLabel, formatShortcutTitle } from "./shortcut-label.ts";

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}

describe("formatShortcutTitle", () => {
  it("adds the key in brackets, or is the label alone", () => {
    expect(formatShortcutTitle("Play", "P")).toBe("Play (P)");
    expect(formatShortcutTitle("Play", undefined)).toBe("Play");
  });
});

describe("bindShortcutLabel", () => {
  it("gives a button the key of its action as a title and for assistive technology, and keeps it live", () => {
    const manager = createAppShortcutManager(memory());
    const button = document.createElement("button");

    const unbind = bindShortcutLabel(button, manager, "play-pause", "Play");

    expect(button.title).toBe("Play (P)");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("P");
    manager.rebind("play-pause", "K");
    expect(button.title).toBe("Play (K)");
    unbind();
    manager.rebind("play-pause", "J");
    expect(button.title).toBe("Play (K)");
  });

  it("shows only the label for an action that is not registered", () => {
    const button = document.createElement("button");

    bindShortcutLabel(button, createAppShortcutManager(memory()), "nope", "X");

    expect(button.title).toBe("X");
    expect(button.hasAttribute("aria-keyshortcuts")).toBe(false);
  });
});
