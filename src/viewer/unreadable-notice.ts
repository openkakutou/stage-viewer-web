// The line under the stage that names what of its sprite sheet cannot be read.
import { t } from "../i18n/i18n.ts";

export interface UnreadableNotice {
  element: HTMLElement;
  showPicture(group: number, image: number, error: string): void;
  showSheet(error: string): void;
  retranslate(): void;
}

const NAMED_AT_MOST = 6;

export function buildUnreadableNotice(): UnreadableNotice {
  const element = document.createElement("p");
  element.className = "background-preview__unreadable";
  element.setAttribute("role", "alert");
  element.hidden = true;
  const pictures: string[] = [];
  let sheetError: string | null = null;

  function sentence(): string {
    if (sheetError !== null) {
      return t(
        "background.unreadableSheet",
        "The sprite sheet cannot be read: {{error}}",
        { error: sheetError },
      );
    }
    const named = pictures.slice(0, NAMED_AT_MOST);
    const more = pictures.length - named.length;
    if (more > 0) {
      named.push(
        t("background.unreadableMore", "and {{more}} more", {
          more: String(more),
        }),
      );
    }
    return t(
      "background.unreadablePictures",
      "Pictures that cannot be read: {{pictures}}",
      { pictures: named.join(" · ") },
    );
  }

  function show(): void {
    element.hidden = pictures.length === 0 && sheetError === null;
    if (!element.hidden) element.textContent = sentence();
  }

  return {
    element,
    showPicture(group, image, error) {
      pictures.push(`${group},${image} (${error})`);
      show();
    },
    showSheet(error) {
      sheetError = error;
      show();
    },
    retranslate: show,
  };
}
