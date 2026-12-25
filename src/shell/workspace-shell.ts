// The persistent workspace shell: a toolbar (the stage, "Open another
// stage…", the language) and a vertical section list (horizontal under
// 640px) with exactly one section visible at a time, no page-level scroll,
// and each section's own state kept across switches. Hidden sections stay
// mounted. See .ux/screens/workspace-shell.md and
// .ux/decisions/001-stage-viewer-structure.md.
//
// "Open another stage…" opens a `<wuik-dialog>` hosting the same folder input
// the launch screen uses, rendered fresh each time it opens; only a
// successful load replaces anything. `<wuik-tabs>` has no API to relabel or
// reselect a tab, so a load re-renders each section into its existing
// container and never recreates the tabs.
import type { TabChangeDetail } from "@openkakutou/web-ui-kit";
import { getI18n, onLocaleChange, t } from "../i18n/i18n.ts";
import {
  type StageLoaded,
  renderStageFileInput,
} from "../input/stage-file-input-view.ts";
import { inLaterTask } from "../page-tasks.ts";
import { appShortcutManager } from "../shortcuts/app-shortcut-manager.ts";
import {
  handleAppShortcutKeydown,
  registerAppShortcuts,
} from "../shortcuts/app-shortcuts.ts";
import {
  type BackgroundPreviewOptions,
  type PreviewActions,
  renderBackgroundPreview,
} from "../viewer/background-preview.ts";
import { renderCharacteristicsPanel } from "../viewer/characteristics-panel.ts";
import {
  type DefSource,
  type DefSourceRequest,
  findControllerSource,
  findDefSource,
  layerSourceRequest,
} from "../viewer/def-source.ts";
import { renderFilesPanel } from "../viewer/files-panel.ts";
import { buildStageControllers } from "../viewer/stage-controllers.ts";
import { createDefSourceDialog } from "./def-source-dialog.ts";
import { APP_TITLE, SECTIONS, type SectionInfo } from "./sections.ts";
import { createThemeSwitch } from "./theme.ts";

// The kit's own `<wuik-app-shell>` restacks at this width; the section list
// turns into a horizontal strip at the same point (a media query for
// `matchMedia`, so it cannot be a design token).
const NARROW_VIEWPORT_QUERY = "(max-width: 640px)";

export interface WorkspaceShellOptions {
  /** Forwarded to the folder input's WASM bridge calls; injectable for testing. */
  bridgeOptions?: BackgroundPreviewOptions["bridgeOptions"];
  /** Forwarded to the preview; injectable for testing. */
  previewOptions?: BackgroundPreviewOptions;
}

interface Section {
  info: SectionInfo;
  /** The `<wuik-tab-panel>` itself, what `<wuik-tabs>` toggles `hidden` on. */
  panel: HTMLElement;
  header: HTMLElement;
  /** The "?" beside the heading, holding the section's sentence. */
  hint: HTMLElement;
  /** The plain container the section's own render function owns. */
  container: HTMLElement;
}

function createSection(tabs: HTMLElement, info: SectionInfo): Section {
  const panel = document.createElement("wuik-tab-panel");
  panel.setAttribute("label", t(info.labelKey, info.labelDefault));
  panel.className = "workspace-shell__section";

  const header = document.createElement("wuik-section-header");
  header.className = "workspace-shell__section-header";
  header.setAttribute("heading", t(info.labelKey, info.labelDefault));
  // The sentence is a help hint beside the heading, so the header is one line.
  const hint = document.createElement("wuik-help-hint");
  hint.slot = "help";
  header.appendChild(hint);
  showHint(hint, info);

  const container = document.createElement("div");
  container.className = `workspace-shell__section-content workspace-shell__section-content--${info.id}`;
  panel.append(header, container);

  tabs.appendChild(panel);
  return { info, panel, header, hint, container };
}

function showHint(hint: HTMLElement, info: SectionInfo): void {
  hint.setAttribute(
    "label",
    t("shell.helpLabel", "Help: {{section}}", {
      section: t(info.labelKey, info.labelDefault),
    }),
  );
  hint.textContent = t(info.helpKey, info.helpDefault);
}

/** Rewrites each section's heading, help and rendered tab button text in place (the kit has no relabel API). */
function retranslateSections(tabs: HTMLElement, sections: Section[]): void {
  const tabButtons =
    tabs.shadowRoot?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  sections.forEach((section, index) => {
    const label = t(section.info.labelKey, section.info.labelDefault);
    section.panel.setAttribute("label", label);
    section.header.setAttribute("heading", label);
    showHint(section.hint, section.info);
    const button = tabButtons?.[index];
    if (button) button.textContent = label;
  });
}

function focusSectionHeading(panel: HTMLElement): void {
  const header = panel.querySelector<
    HTMLElement & { focusHeading?: () => void }
  >("wuik-section-header");
  header?.focusHeading?.();
}

/**
 * Calls `apply(narrow)` now and each time the viewport crosses the narrow
 * width: `tabs` are vertical on a wide viewport and horizontal on a narrow
 * one, and the toolbar's actions take their short text on a narrow one. `window.matchMedia` is absent in some test
 * environments: the list then simply stays vertical.
 */
function followNarrowViewport(apply: (narrow: boolean) => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(NARROW_VIEWPORT_QUERY);
  const onChange = (event: { matches: boolean }): void => apply(event.matches);
  apply(query.matches);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function stageDisplayName(loaded: StageLoaded): string {
  const name = loaded.stage.name.trim();
  if (name !== "") return name;
  return loaded.fileName;
}

// Torn down at the top of every call, before a fresh one is made, so a
// subscription from a previous call never fires against content no longer on
// the page.
let currentUnsubscribeLocaleChange: (() => void) | undefined;
let currentStopFollowingViewport: (() => void) | undefined;
let currentStopShortcuts: (() => void) | undefined;
let currentCancelFirstLoad: (() => void) | undefined;

/** Renders the workspace shell into `root`, replacing its previous content. */
export function renderWorkspaceShell(
  root: HTMLElement,
  version: string,
  loaded: StageLoaded,
  options: WorkspaceShellOptions = {},
): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentStopFollowingViewport?.();
  currentStopFollowingViewport = undefined;
  currentStopShortcuts?.();
  currentStopShortcuts = undefined;
  currentCancelFirstLoad?.();
  currentCancelFirstLoad = undefined;
  root.replaceChildren();

  const shell = document.createElement("wuik-app-shell");

  const toolbar = document.createElement("wuik-toolbar");
  toolbar.slot = "toolbar";
  toolbar.setAttribute("role", "banner");
  const toolbarRow = document.createElement("div");
  toolbarRow.className = "workspace-shell__toolbar";

  const title = document.createElement("span");
  title.className = "app-title";
  title.textContent = APP_TITLE;
  const versionLabel = document.createElement("span");
  versionLabel.className = "app-version";
  versionLabel.textContent = `v${version}`;
  const brand = document.createElement("div");
  brand.className = "workspace-shell__brand";
  brand.append(title, versionLabel);

  const stageName = document.createElement("span");
  stageName.className = "workspace-shell__stage-name";

  function showStageName(next: StageLoaded): void {
    const name = stageDisplayName(next);
    stageName.textContent = name;
    stageName.title = name;
  }
  showStageName(loaded);

  const actions = document.createElement("div");
  actions.className = "workspace-shell__actions";

  const openButton = document.createElement("wuik-button");
  openButton.setAttribute("variant", "secondary");
  openButton.dataset.action = "open-stage";
  // On a narrow screen the toolbar's actions fit one row with a short text
  // here; the full text stays the accessible name (label in name).
  let narrow = false;
  function showOpenLabel(): void {
    const full = t("shell.openStage", "Open another stage…");
    if (narrow) {
      openButton.textContent = t("shell.openStageShort", "Open…");
      openButton.setAttribute("aria-label", full);
    } else {
      openButton.textContent = full;
      openButton.removeAttribute("aria-label");
    }
  }
  showOpenLabel();

  const openDialog = document.createElement("wuik-dialog");
  openDialog.className = "workspace-shell__open-dialog";
  const openHeading = document.createElement("span");
  openHeading.slot = "heading";
  openHeading.textContent = t("shell.openDialog.heading", "Open another stage");
  const openInputContainer = document.createElement("div");
  openDialog.append(openHeading, openInputContainer);

  const localeSwitcher = document.createElement("wuik-locale-switcher");
  localeSwitcher.className = "locale-switcher";
  localeSwitcher.setAttribute("label", t("app.languageLabel", "Language"));
  localeSwitcher.i18n = getI18n();

  // The keyboard shortcuts: a button opening the kit's panel (it lists and
  // rebinds them), in a dialog as `lifebar-editor` does.
  const shortcutsButton = document.createElement("wuik-button");
  shortcutsButton.setAttribute("variant", "secondary");
  shortcutsButton.dataset.action = "shortcuts";
  const shortcutsDialog = document.createElement("wuik-dialog");
  shortcutsDialog.className = "workspace-shell__shortcuts-dialog";
  const shortcutsHeading = document.createElement("span");
  shortcutsHeading.slot = "heading";
  const shortcutsPanel = document.createElement("wuik-shortcuts-panel");
  // The actions are named in the language now in use (they were registered
  // when the module loaded, before the language was known).
  registerAppShortcuts(appShortcutManager);
  shortcutsPanel.manager = appShortcutManager;
  shortcutsDialog.append(shortcutsHeading, shortcutsPanel);
  function showShortcutsText(): void {
    const full = t("shell.shortcuts", "Shortcuts");
    // A glyph on a narrow screen (the toolbar's actions then fit one row),
    // the full text staying its accessible name.
    if (narrow) {
      shortcutsButton.setAttribute("icon", "");
      shortcutsButton.textContent = "⌨";
      shortcutsButton.setAttribute("aria-label", full);
    } else {
      shortcutsButton.removeAttribute("icon");
      shortcutsButton.textContent = full;
      shortcutsButton.removeAttribute("aria-label");
    }
    shortcutsHeading.textContent = t("shortcuts.heading", "Keyboard shortcuts");
  }
  showShortcutsText();
  shortcutsButton.addEventListener("click", () => {
    shortcutsDialog.toggleAttribute("open", true);
  });

  actions.append(
    openButton,
    openDialog,
    shortcutsButton,
    shortcutsDialog,
    createThemeSwitch(),
    localeSwitcher,
  );
  toolbarRow.append(brand, stageName, actions);
  toolbar.appendChild(toolbarRow);
  shell.appendChild(toolbar);

  const tabs = document.createElement("wuik-tabs");
  tabs.setAttribute("orientation", "vertical");
  tabs.className = "workspace-shell__nav";
  currentStopFollowingViewport = followNarrowViewport((isNarrow) => {
    narrow = isNarrow;
    let orientation = "vertical";
    if (isNarrow) {
      orientation = "horizontal";
    }
    tabs.setAttribute("orientation", orientation);
    showOpenLabel();
    showShortcutsText();
  });

  // `<wuik-tabs>` selects index 0 first, with no API to change it: Preview
  // is created first so the shell opens on it.
  const sections = SECTIONS.map((info) => createSection(tabs, info));
  const [preview, layers, details, files] = sections;
  // The Layers section is the stage beside the list of its layers (above it
  // on a narrow screen): choosing a layer outlines it where it can be seen.
  // The stage itself is the Preview's, moved here while Layers is shown.
  const layersStage = document.createElement("div");
  layersStage.className = "layers-layout__stage";
  const layersList = document.createElement("div");
  layersList.className = "layers-layout__list";
  layers.container.classList.add("layers-layout");
  layers.container.append(layersStage, layersList);

  shell.appendChild(tabs);
  root.appendChild(shell);

  let currentLoaded = loaded;
  // What the keys do: the preview's own buttons, reached from anywhere on the
  // page, the keys the page and its controls use being left to them.
  let previewActions: PreviewActions | undefined;
  const onKeydown = (event: KeyboardEvent): void => {
    handleAppShortcutKeydown(event, appShortcutManager, {
      onPlayPause: () => previewActions?.togglePlay(),
      onStep: () => previewActions?.step(),
      onStepBack: () => previewActions?.stepBack(),
      onReset: () => previewActions?.reset(),
      onZoomIn: () => previewActions?.zoomIn(),
      onZoomOut: () => previewActions?.zoomOut(),
    });
  };
  window.addEventListener("keydown", onKeydown);
  currentStopShortcuts = () => window.removeEventListener("keydown", onKeydown);

  /** Where the stage and what plays it sat in the Preview (a marker) while they are beside the Layers list. */
  let borrowedStage: { panel: HTMLElement; home: Comment } | undefined;

  function lendStageToLayers(): void {
    if (borrowedStage !== undefined) return;
    const panel = preview.container.querySelector<HTMLElement>(
      ".background-preview",
    );
    if (panel === null) return;
    const home = document.createComment("stage");
    panel.replaceWith(home);
    layersStage.appendChild(panel);
    borrowedStage = { panel, home };
  }

  function returnStageToPreview(): void {
    if (borrowedStage === undefined) return;
    borrowedStage.home.replaceWith(borrowedStage.panel);
    borrowedStage = undefined;
  }

  // The lines of the .def a layer or a setting was read from, in a popup.
  const sourceDialog = createDefSourceDialog();
  shell.appendChild(sourceDialog.element);
  function showSource(
    heading: string,
    find: (text: string) => DefSource | null,
  ): void {
    const text = new TextDecoder().decode(currentLoaded.defBytes);
    sourceDialog.show(heading, currentLoaded.fileName, find(text));
  }
  function seeControllerSource(order: number): void {
    showSource(
      t("defSource.headingController", "Source of the controller"),
      (text) => findControllerSource(text, order),
    );
  }
  function seeSettingSource(request: DefSourceRequest): void {
    showSource(
      t("defSource.headingSection", "Source of {{name}}", {
        name: `[${request.section}]`,
      }),
      (text) => findDefSource(text, request),
    );
  }
  function seeLayerSource(index: number): void {
    const elements = currentLoaded.stage.elements ?? [];
    showSource(
      t("defSource.headingLayer", "Source of the layer {{name}}", {
        name: elements[index]?.name ?? "",
      }),
      (text) => findDefSource(text, layerSourceRequest(elements, index)),
    );
  }

  /** (Re)renders every section into its existing container for `next`. */
  function loadIntoSections(next: StageLoaded): void {
    returnStageToPreview();
    currentLoaded = next;
    showStageName(next);
    previewActions = renderBackgroundPreview(
      preview.container,
      next.stage,
      next.sffBytes,
      {
        bridgeOptions: options.bridgeOptions,
        shortcutManager: appShortcutManager,
        modelAssets: next.modelAssets,
        ...options.previewOptions,
        layersRoot: layersList,
        onSeeSource: seeLayerSource,
        onSeeController: seeControllerSource,
        onSeeSetting: seeSettingSource,
        onShowInLayers: () => tabs.select(sections.indexOf(layers)),
      },
    );
    if (tabs.selectedIndex === sections.indexOf(layers)) lendStageToLayers();
    // Two sections nobody sees yet.
    inLaterTask(showDetailsAndFiles);
  }
  function showDetailsAndFiles(): void {
    renderCharacteristicsPanel(
      details.container,
      currentLoaded.stage,
      seeSettingSource,
    );
    details.container.appendChild(
      buildStageControllers({
        layers: currentLoaded.stage.elements ?? [],
        groups: currentLoaded.stage.bgCtrlDefs,
        onSeeController: seeControllerSource,
      }),
    );
    renderFilesPanel(files.container, currentLoaded);
  }
  // In a task of its own: the frame of the workspace is drawn first.
  currentCancelFirstLoad = inLaterTask(() => loadIntoSections(loaded));

  // The folder input is rendered fresh every time the dialog opens, so a
  // cancelled or failed previous attempt never leaks into the next one. A
  // load that finishes after the dialog was dismissed must not swap the
  // workspace under the user.
  openButton.addEventListener("click", () => {
    if (openDialog.hasAttribute("open")) return;
    renderStageFileInput(openInputContainer, {
      onLoaded: (next) => {
        if (!openDialog.hasAttribute("open")) return;
        openDialog.toggleAttribute("open", false);
        loadIntoSections(next);
      },
      bridgeOptions: options.bridgeOptions,
    });
    openDialog.toggleAttribute("open", true);
  });

  // An arrow key (or Home/End) moves between sections without leaving the
  // section list, so it can be pressed again; activating an entry (click,
  // Enter, Space) moves focus to the section's heading, even for the entry
  // already selected (`trigger`, kit 0.24).
  tabs.addEventListener("wuik-tab-change", (event) => {
    const detail = (event as CustomEvent<TabChangeDetail>).detail;
    if (detail.panel === layers.panel) {
      lendStageToLayers();
    } else {
      returnStageToPreview();
    }
    if (detail.trigger === "activation") focusSectionHeading(detail.panel);
  });
  focusSectionHeading(preview.panel);

  const unsubscribeShellLocale = onLocaleChange(() => {
    localeSwitcher.setAttribute("label", t("app.languageLabel", "Language"));
    retranslateSections(tabs, sections);
    showOpenLabel();
    // The actions' names follow the language; their keys stay.
    registerAppShortcuts(appShortcutManager);
    shortcutsPanel.manager = appShortcutManager;
    showShortcutsText();
    openHeading.textContent = t(
      "shell.openDialog.heading",
      "Open another stage",
    );
    showDetailsAndFiles();
  });
  currentUnsubscribeLocaleChange = () => {
    unsubscribeShellLocale();
    sourceDialog.destroy();
  };
}
