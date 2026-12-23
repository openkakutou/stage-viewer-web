// The Files section: which files of the folder the stage was read from.
import { t } from "../i18n/i18n.ts";
import type { ModelAssetsResolution } from "../input/model-assets.ts";

export interface FilesPanelData {
  relativePath: string;
  sffRelativePath: string;
  modelAssets: ModelAssetsResolution;
}

function modelText(assets: ModelAssetsResolution): string {
  switch (assets.status) {
    case "none":
      return t("files.modelNone", "None: a 2D stage");
    case "success":
      if (assets.environmentFileName === null) return assets.modelFileName;
      return t("files.modelLit", "{{model}}, lit by {{environment}}", {
        model: assets.modelFileName,
        environment: assets.environmentFileName,
      });
    case "model-not-found":
      return t("files.notFound", "{{name}} was not found in the folder", {
        name: assets.referencedName,
      });
    case "model-ambiguous":
      return t("files.ambiguous", "{{name}} matches several files", {
        name: assets.referencedName,
      });
    case "model-read-error":
      return t("files.readError", "{{name}} could not be read", {
        name: assets.fileName,
      });
    case "environment-not-found":
      return t("files.notFound", "{{name}} was not found in the folder", {
        name: assets.referencedName,
      });
    case "environment-ambiguous":
      return t("files.ambiguous", "{{name}} matches several files", {
        name: assets.referencedName,
      });
    case "environment-read-error":
      return t("files.readError", "{{name}} could not be read", {
        name: assets.fileName,
      });
  }
}

/** Renders the files of the loaded stage into `root`, replacing its previous content. */
export function renderFilesPanel(
  root: HTMLElement,
  data: FilesPanelData,
): void {
  root.replaceChildren();
  const panel = document.createElement("wuik-panel");
  panel.className = "files-panel";
  const list = document.createElement("dl");
  list.className = "files-panel__list";
  const rows: Array<[string, string]> = [
    [t("files.stageFile", "Stage file"), data.relativePath],
    [t("files.spriteSheet", "Sprite sheet"), data.sffRelativePath],
    [t("files.model", "3D model"), modelText(data.modelAssets)],
  ];
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    row.className = "files-panel__row";
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = value;
    row.append(term, detail);
    list.appendChild(row);
  }
  panel.appendChild(list);
  root.appendChild(panel);
}
