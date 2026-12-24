import { describe, expect, it, vi } from "vitest";
import { createAppShortcutManager } from "./app-shortcut-manager.ts";
import {
  APP_SHORTCUT_ACTIONS,
  handleAppShortcutKeydown,
  isEditableTarget,
} from "./app-shortcuts.ts";

function storage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

function handlers() {
  return {
    onPlayPause: vi.fn(),
    onStep: vi.fn(),
    onStepBack: vi.fn(),
    onReset: vi.fn(),
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
  };
}

function key(
  name: string,
  target: EventTarget | null = document.body,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, "target", { value: target });
  return event;
}

describe("the app's shortcuts", () => {
  it("names six actions, none on a key the page uses itself (Space, arrows, Page Up and Down, Home, End, Tab, Enter)", () => {
    const page = new Set([
      " ",
      "Space",
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
      "Tab",
      "Enter",
      "Escape",
    ]);

    expect(APP_SHORTCUT_ACTIONS.map((action) => action.id)).toEqual([
      "play-pause",
      "step",
      "step-back",
      "reset",
      "zoom-in",
      "zoom-out",
    ]);
    for (const action of APP_SHORTCUT_ACTIONS) {
      expect(page.has(action.defaultKey)).toBe(false);
      expect(action.defaultKey).not.toMatch(/Ctrl|Meta|Alt/);
    }
  });

  it("calls the action whose key was pressed, and keeps the page's key from doing its own thing", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();
    const cases: Array<[string, keyof ReturnType<typeof handlers>]> = [
      ["p", "onPlayPause"],
      ["P", "onPlayPause"],
      [".", "onStep"],
      [",", "onStepBack"],
      ["r", "onReset"],
      ["=", "onZoomIn"],
      ["-", "onZoomOut"],
    ];

    for (const [name, handler] of cases) {
      const event = key(name);
      expect(handleAppShortcutKeydown(event, manager, handled)).toBe(true);
      expect(handled[handler]).toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it("leaves a key with a modifier to the browser: Ctrl+R reloads, Ctrl+P prints", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();

    const reload = key("r", document.body, { ctrlKey: true });
    const print = key("p", document.body, { metaKey: true });

    expect(handleAppShortcutKeydown(reload, manager, handled)).toBe(false);
    expect(handleAppShortcutKeydown(print, manager, handled)).toBe(false);
    expect(reload.defaultPrevented).toBe(false);
    expect(handled.onReset).not.toHaveBeenCalled();
  });

  it("leaves a key typed in a field, or chosen in a list, to that control", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();
    const text = document.createElement("input");
    const select = document.createElement("select");
    const area = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");

    for (const target of [text, select, area, editable]) {
      const event = key("p", target);
      expect(handleAppShortcutKeydown(event, manager, handled)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(handled.onPlayPause).not.toHaveBeenCalled();
  });

  it("leaves a key typed in a kit control's own select or field to it: the event's target is the control, the select is in its shadow", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();
    const host = document.createElement("div");
    const inner = host.attachShadow({ mode: "open" });
    const select = document.createElement("select");
    inner.appendChild(select);
    document.body.appendChild(host);
    let result: boolean | undefined;
    document.addEventListener(
      "keydown",
      (event) => {
        result = handleAppShortcutKeydown(event, manager, handled);
      },
      { once: true },
    );

    select.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "p",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );

    expect(result).toBe(false);
    expect(handled.onPlayPause).not.toHaveBeenCalled();
    host.remove();
  });

  it("acts from a button or the slider, where a letter means nothing", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();
    const range = document.createElement("input");
    range.type = "range";

    expect(handleAppShortcutKeydown(key("p", range), manager, handled)).toBe(
      true,
    );
    expect(
      handleAppShortcutKeydown(
        key("p", document.createElement("button")),
        manager,
        handled,
      ),
    ).toBe(true);
  });

  it("does nothing for a key no action owns, or one already handled", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();
    const taken = key("p");
    taken.preventDefault();

    expect(handleAppShortcutKeydown(key("x"), manager, handled)).toBe(false);
    expect(handleAppShortcutKeydown(taken, manager, handled)).toBe(false);
    expect(handled.onPlayPause).not.toHaveBeenCalled();
  });

  it("follows a rebinding: the new key acts, the old one no longer does", () => {
    const manager = createAppShortcutManager(storage());
    const handled = handlers();

    expect(manager.rebind("play-pause", "K").ok).toBe(true);

    expect(handleAppShortcutKeydown(key("k"), manager, handled)).toBe(true);
    expect(handleAppShortcutKeydown(key("p"), manager, handled)).toBe(false);
    expect(handled.onPlayPause).toHaveBeenCalledTimes(1);
  });

  it("keeps a rebinding under this app's own storage key", () => {
    const store = storage();
    createAppShortcutManager(store).rebind("step", "N");

    expect(createAppShortcutManager(store).getBinding("step")).toBe("N");
    expect(store.getItem("stage-viewer-web-shortcuts")).not.toBeNull();
  });
});

describe("isEditableTarget", () => {
  it("is true for a text field, a text area, a list and an editable region, false for a button, a range and the page", () => {
    const input = (type: string) => {
      const element = document.createElement("input");
      element.type = type;
      return element;
    };
    expect(isEditableTarget(input("text"))).toBe(true);
    expect(isEditableTarget(input("search"))).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    expect(isEditableTarget(document.createElement("select"))).toBe(true);
    expect(isEditableTarget(input("range"))).toBe(false);
    expect(isEditableTarget(input("checkbox"))).toBe(false);
    expect(isEditableTarget(document.createElement("button"))).toBe(false);
    expect(isEditableTarget(document.body)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
