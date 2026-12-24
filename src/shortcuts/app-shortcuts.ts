// This app's keyboard shortcuts: play or pause, step, back a tick, reset and
// zoom (the fighters' distance), registered with `web-ui-kit`'s headless
// `ShortcutManager` as `lifebar-editor` and `stage-editor` register theirs, and
// dispatched from one `keydown` listener.
//
// The page keeps its own keys. Every default is a plain letter or sign, so no
// browser shortcut (Ctrl+R, Ctrl+P, Alt+arrows...) matches one, and none is a
// key the page uses (Space, the arrows, Page Up and Down, Home, End, Tab and
// Enter, which the section list, the buttons and the timeline's slider take).
// A key typed in a field, or chosen in a list (typing "p" in a `<select>`
// jumps to the option that begins with p), goes to that control.
//
// `ShortcutManager` only tracks bindings; turning a `KeyboardEvent` into the
// combo string it stores is the kit's own unexported `shortcut-key.ts`, whose
// rule `normalizeKeyCombo` below repeats (modifiers Ctrl, Meta, Alt, Shift in
// that order, a single character uppercased).
import type { ShortcutManager } from "@openkakutou/web-ui-kit";
import { t } from "../i18n/i18n.ts";

interface ActionInfo {
  id: string;
  labelKey: string;
  labelDefault: string;
  defaultKey: string;
}

export const APP_SHORTCUT_ACTIONS: readonly ActionInfo[] = [
  {
    id: "play-pause",
    labelKey: "shortcuts.action.playPause",
    labelDefault: "Play or pause",
    defaultKey: "P",
  },
  {
    id: "step",
    labelKey: "shortcuts.action.step",
    labelDefault: "Step one tick",
    defaultKey: ".",
  },
  {
    id: "step-back",
    labelKey: "shortcuts.action.stepBack",
    labelDefault: "Back one tick",
    defaultKey: ",",
  },
  {
    id: "reset",
    labelKey: "shortcuts.action.reset",
    labelDefault: "Reset",
    defaultKey: "R",
  },
  {
    id: "zoom-in",
    labelKey: "shortcuts.action.zoomIn",
    labelDefault: "Zoom in (the fighters closer)",
    defaultKey: "=",
  },
  {
    id: "zoom-out",
    labelKey: "shortcuts.action.zoomOut",
    labelDefault: "Zoom out (the fighters farther)",
    defaultKey: "-",
  },
];

export interface AppShortcutHandlers {
  onPlayPause: () => void;
  onStep: () => void;
  onStepBack: () => void;
  onReset: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}

/** Registers every action on `manager`, in the language now in use, with its saved or default key. Registering again (a language switch) renames them and keeps the keys. */
export function registerAppShortcuts(manager: ShortcutManager): void {
  for (const action of APP_SHORTCUT_ACTIONS) {
    manager.register({
      id: action.id,
      label: t(action.labelKey, action.labelDefault),
      defaultKey: action.defaultKey,
    });
  }
}

const TEXT_ENTRY_INPUT_TYPES = new Set([
  "text",
  "number",
  "email",
  "url",
  "tel",
  "password",
  "search",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
]);

/**
 * True when a key typed at `target` means something to it: a text field, a text
 * area, a list (type-ahead) or an editable region. A button, a range and the
 * page itself give a letter no meaning.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  if (target.tagName === "INPUT") {
    const type = (target as HTMLInputElement).type || "text";
    return TEXT_ENTRY_INPUT_TYPES.has(type);
  }
  return (
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

const MODIFIER_KEY_NAMES = new Set(["Shift", "Control", "Alt", "Meta"]);

interface ComboSourceEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

function normalizeKeyCombo(event: ComboSourceEvent): string | undefined {
  if (MODIFIER_KEY_NAMES.has(event.key)) return undefined;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.metaKey) parts.push("Meta");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(event.key.length === 1 ? event.key.toUpperCase() : event.key);
  return parts.join("+");
}

/** The action that owns the combo `event` is now: the live binding, default or rebound. */
export function resolveAppShortcutActionId(
  manager: ShortcutManager,
  event: ComboSourceEvent,
): string | undefined {
  const combo = normalizeKeyCombo(event);
  if (combo === undefined) return undefined;
  return manager.list().find((binding) => binding.key === combo)?.id;
}

/**
 * Calls the handler of the action whose key was pressed and stops the page's
 * own use of that key. Returns whether it acted. It does nothing for an event
 * already handled (the shortcuts panel's rebinding capture calls
 * `preventDefault()` on the key it takes but lets it bubble: without this guard
 * the key that rebinds an action would also fire it) and for a key typed where
 * it means something else.
 */
export function handleAppShortcutKeydown(
  event: KeyboardEvent,
  manager: ShortcutManager,
  handlers: AppShortcutHandlers,
): boolean {
  if (event.defaultPrevented) return false;
  // A kit control keeps its `<select>` or `<input>` in a shadow root, where the
  // event is retargeted to the control itself: the real target is first in the path.
  const target = event.composedPath()[0] ?? event.target;
  if (isEditableTarget(target)) return false;
  const actionId = resolveAppShortcutActionId(manager, event);
  if (actionId === undefined) return false;

  const byAction: Record<string, () => void> = {
    "play-pause": handlers.onPlayPause,
    step: handlers.onStep,
    "step-back": handlers.onStepBack,
    reset: handlers.onReset,
    "zoom-in": handlers.onZoomIn,
    "zoom-out": handlers.onZoomOut,
  };
  const handler = byAction[actionId];
  if (handler === undefined) return false;
  event.preventDefault();
  handler();
  return true;
}
