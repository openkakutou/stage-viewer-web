// The popup that shows the lines of the `.def` a layer or a setting was read
// from: the file's name and the lines it stands on, read only, the line asked
// for marked (the kit's `<wuik-code-field>`, `first-line` and `marked-line`).
import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { DefSource } from "../viewer/def-source.ts";

export interface DefSourceDialog {
  element: HTMLElement;
  /** Opens the dialog on `source`, or says there is none when it is `null`. */
  show(heading: string, file: string, source: DefSource | null): void;
  destroy(): void;
}

export function createDefSourceDialog(): DefSourceDialog {
  const dialog = document.createElement("wuik-dialog");
  dialog.className = "def-source";
  const heading = document.createElement("span");
  heading.slot = "heading";
  const body = document.createElement("div");
  body.className = "def-source__body";
  dialog.append(heading, body);

  let shown: { file: string; source: DefSource | null } | null = null;

  function showBody(): void {
    body.replaceChildren();
    if (shown === null) return;
    const { file, source } = shown;
    if (source === null) {
      const none = document.createElement("p");
      none.className = "def-source__none";
      none.textContent = t(
        "defSource.none",
        "No line of {{file}} could be found for it.",
        { file },
      );
      body.appendChild(none);
      return;
    }
    const caption = document.createElement("p");
    caption.className = "def-source__caption";
    caption.textContent = t(
      "defSource.lines",
      "{{file}}, lines {{first}} to {{last}}",
      {
        file,
        first: String(source.firstLine),
        last: String(source.lastLine),
      },
    );
    const field = document.createElement("wuik-code-field");
    field.className = "def-source__code";
    field.setAttribute("label", file);
    field.setAttribute("readonly", "");
    field.setAttribute("first-line", String(source.firstLine));
    field.setAttribute("marked-line", String(source.markedLine));
    field.setAttribute("value", source.text);
    body.append(caption, field);
  }

  const unsubscribe = onLocaleChange(showBody);

  return {
    element: dialog,
    destroy: unsubscribe,
    show(headingText, file, source) {
      heading.textContent = headingText;
      shown = { file, source };
      showBody();
      dialog.toggleAttribute("open", true);
    },
  };
}
