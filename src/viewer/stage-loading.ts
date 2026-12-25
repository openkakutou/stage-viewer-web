// What the stage shows while its pictures come: in the middle of it until the
// picture is whole, then along its bottom edge for those only a later moment
// of the stage shows.
import { t } from "../i18n/i18n.ts";

export interface StageLoading {
  element: HTMLElement;
  showProgress(done: number, total: number): void;
  /** The picture is whole: leaves it the middle of the stage. */
  makeRoom(): void;
  retranslate(): void;
}

export function buildStageLoading(): StageLoading {
  let progress: { done: number; total: number } | null = null;

  const element = document.createElement("div");
  element.className = "background-preview__status stage-loading";
  element.setAttribute("role", "status");
  const text = document.createElement("span");
  text.className = "stage-loading__text";
  // The bar says the count to a screen reader that asks for it; in the status
  // it would be read out at every picture.
  const count = document.createElement("span");
  count.className = "stage-loading__count";
  count.setAttribute("aria-hidden", "true");
  const bar = document.createElement("wuik-progress");
  const card = document.createElement("div");
  card.className = "stage-loading__card";
  card.append(text, count, bar);
  element.appendChild(card);

  function show(): void {
    let sentence = t("background.readingSheet", "Reading the sprite sheet…");
    let counted = "";
    if (progress !== null) {
      sentence = t("background.loadingPictures", "Loading the pictures…");
      counted = t("background.pictureCount", "{{done}} of {{total}} pictures", {
        done: String(progress.done),
        total: String(progress.total),
      });
      bar.setAttribute("value", String(progress.done));
      bar.setAttribute("max", String(progress.total));
      bar.setAttribute("value-text", counted);
    }
    // Written only when it changes: the status is read out when it does.
    if (text.textContent !== sentence) text.textContent = sentence;
    count.textContent = counted;
    bar.setAttribute("label", sentence);
  }
  show();

  return {
    element,
    showProgress(done, total) {
      progress = { done, total };
      show();
    },
    makeRoom() {
      element.classList.add("stage-loading--aside");
    },
    retranslate: show,
  };
}
