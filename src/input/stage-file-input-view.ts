// The stage folder input: a `<wuik-file-drop-zone directory>` takes the
// folder (picker and drag-and-drop), a `<wuik-radio-group>` asks which `.def`
// is the stage when a folder holds several, and a failed load puts the zone in
// its error state. This app hard-errors, by name, when the referenced sprite
// sheet can't be resolved -- see
// .vibe/decisions/001-sprite-sheet-resolved-by-basename-with-case-insensitive-fallback.md.
//
// The currently-displayed status/error text is kept as a small unformatted
// `StatusDescriptor`, so a live locale change (see .vibe/decisions/006) can
// re-format it without re-running the load that produced it.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { GatheredFile } from "./folder-entries.ts";
import {
  type StageFolderInputOptions,
  type StageFolderInputResult,
  loadStageFromChosenEntry,
  loadStageFromFolderFiles,
} from "./stage-file-input.ts";

/** What a successful folder load hands over: the stage, its files and its resolved assets. */
export type StageLoaded = Extract<
  StageFolderInputResult,
  { status: "success" }
>;

export interface StageFileInputViewOptions {
  /** Called once a folder's stage and its sprite sheet have both loaded successfully. */
  onLoaded: (result: StageLoaded) => void;
  /** Forwarded to the read/parse/resolve layer; injectable for testing. */
  fileOptions?: StageFolderInputOptions;
  /** Shorthand for `fileOptions.bridgeOptions`; ignored if `fileOptions` is also given. */
  bridgeOptions?: StageFolderInputOptions["bridgeOptions"];
}

type Phase = "idle" | "loading" | "needs-selection" | "done";

type ErrorResult = Exclude<
  StageFolderInputResult,
  { status: "success" | "needs-selection" }
>;

type StatusDescriptor =
  | { kind: "none" }
  | { kind: "reading" }
  | { kind: "readingFile"; fileName: string }
  | { kind: "success"; fileName: string; sffFileName: string }
  | { kind: "needsSelection"; count: number }
  | { kind: "error"; result: ErrorResult };

function formatStatus(descriptor: StatusDescriptor): string {
  switch (descriptor.kind) {
    case "none":
      return "";
    case "reading":
      return t("input.reading", "Reading…");
    case "readingFile":
      return t("input.readingFile", "Reading {{fileName}}…", {
        fileName: descriptor.fileName,
      });
    case "success":
      return t(
        "input.success",
        "Loaded {{fileName}}. Sprite sheet: {{sffFileName}}.",
        {
          fileName: descriptor.fileName,
          sffFileName: descriptor.sffFileName,
        },
      );
    case "needsSelection":
      return t(
        "input.needsSelection",
        "Found {{count}} possible stage files — pick which one to load.",
        { count: String(descriptor.count) },
      );
    case "error":
      return formatErrorMessage(descriptor.result);
  }
}

function formatErrorMessage(result: ErrorResult): string {
  switch (result.status) {
    case "no-files":
      return t(
        "input.errorNoFiles",
        "This folder is empty — pick a folder that contains the stage's .def file.",
      );
    case "no-candidate":
      return t(
        "input.errorNoCandidate",
        "No .def file found in this folder — expected one like stage.def.",
      );
    case "read-error":
      return t(
        "input.errorReadFile",
        "Could not read {{fileName}}: {{message}}",
        {
          fileName: result.fileName,
          message: result.message,
        },
      );
    case "parse-error":
      return t(
        "input.errorParseFile",
        "Could not parse {{fileName}}: {{message}}",
        { fileName: result.fileName, message: result.message },
      );
    case "not-a-stage":
      return t(
        "input.errorNotAStage",
        "{{fileName}} is not a stage: it has no [BGDef] section.",
        { fileName: result.fileName },
      );
    case "sprite-not-found":
      return result.referencedName === ""
        ? t(
            "input.errorSpriteNotReferenced",
            "{{fileName}} doesn't reference a sprite sheet.",
            { fileName: result.fileName },
          )
        : t(
            "input.errorSpriteNotFound",
            '{{fileName}} references "{{referencedName}}", but that file wasn\'t found anywhere in the folder.',
            {
              fileName: result.fileName,
              referencedName: result.referencedName,
            },
          );
    case "sprite-ambiguous":
      return t(
        "input.errorSpriteAmbiguous",
        '{{fileName}} references "{{referencedName}}", but {{count}} files in the folder share that name — could not tell which one to use.',
        {
          fileName: result.fileName,
          referencedName: result.referencedName,
          count: String(result.candidates.length),
        },
      );
    case "sprite-read-error":
      return t(
        "input.errorSpriteReadFile",
        "Could not read {{sffFileName}}: {{message}}",
        { sffFileName: result.sffFileName, message: result.message },
      );
  }
}

// Cancels a previous call's live locale-change subscription when
// `renderStageFileInput` is invoked again on the same root — same
// "replace, don't accumulate" rule `background-preview.ts`'s own
// `stopPlaybackByRoot` established for its own render-owned subscription.
const stopLocaleSubscriptionByRoot = new WeakMap<HTMLElement, () => void>();

/**
 * Renders the folder-based stage input into `root`, replacing its
 * previous content.
 */
export function renderStageFileInput(
  root: HTMLElement,
  options: StageFileInputViewOptions,
): void {
  stopLocaleSubscriptionByRoot.get(root)?.();
  stopLocaleSubscriptionByRoot.delete(root);
  root.replaceChildren();

  const fileOptions: StageFolderInputOptions = {
    ...options.fileOptions,
    bridgeOptions: options.fileOptions?.bridgeOptions ?? options.bridgeOptions,
  };

  let phase: Phase = "idle";
  let currentStatus: StatusDescriptor = { kind: "none" };
  let isError = false;
  let selectedIndex: number | null = null;
  let lastGatheredFiles: GatheredFile[] = [];

  const panel = document.createElement("div");
  panel.className = "stage-file-input";

  const label = document.createElement("span");
  label.className = "stage-file-input__label";
  const hint = document.createElement("span");
  hint.className = "stage-file-input__hint";

  const dropZone = document.createElement("wuik-file-drop-zone");
  dropZone.className = "stage-file-input__dropzone";
  dropZone.setAttribute("directory", "");
  dropZone.append(label, hint);
  dropZone.addEventListener("wuik-files-selected", (event) => {
    const detail = (event as CustomEvent<{ files: File[]; paths?: string[] }>)
      .detail;
    handleGathered(
      detail.files.map((file, index) => ({
        file,
        relativePath: detail.paths?.[index] ?? file.name,
      })),
    );
  });

  const selectionContainer = document.createElement("div");
  selectionContainer.className = "stage-file-input__selection";
  selectionContainer.hidden = true;

  const status = document.createElement("div");
  status.className = "stage-file-input__status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  // Two persistent children, never rebuilt: the spinner is decorative (no
  // `label` — this container's own `role="status"` is the sole accessible
  // name) and only ever has `.hidden` toggled; the `span` is the only part
  // `render()` overwrites.
  const statusSpinner = document.createElement("wuik-spinner");
  statusSpinner.setAttribute("size", "sm");
  statusSpinner.className = "stage-file-input__status-spinner";
  statusSpinner.hidden = true;
  const statusText = document.createElement("span");
  status.append(statusSpinner, statusText);

  const resetButton = document.createElement("wuik-button");
  resetButton.setAttribute("variant", "ghost");
  resetButton.className = "stage-file-input__reset";
  resetButton.dataset.action = "reset";
  resetButton.hidden = true;

  panel.append(dropZone, selectionContainer, status, resetButton);
  root.appendChild(panel);

  // Elements created by `renderSelection`, kept for a live locale change to
  // update their text in place without rebuilding the list itself (which
  // would drop the user's in-progress radio selection).
  let selectionGroup: HTMLElement | null = null;
  let selectionConfirmButton: HTMLElement | null = null;

  function renderStaticTexts(): void {
    label.textContent = t(
      "input.folderLabel",
      "Select a stage folder (containing its .def file, e.g. stage.def)",
    );
    hint.textContent = t(
      "input.dropHint",
      "…or drag and drop a stage folder here",
    );
    resetButton.textContent = t(
      "input.resetButton",
      "Choose a different folder",
    );
    selectionGroup?.setAttribute(
      "label",
      t("input.selectionPrompt", "Which file is the stage?"),
    );
    if (selectionConfirmButton) {
      selectionConfirmButton.textContent = t(
        "input.confirmSelection",
        "Load selected file",
      );
    }
  }

  function render(): void {
    dropZone.toggleAttribute("disabled", phase === "loading");
    // The zone shows the error look, not its accepted one, for a folder the
    // app could not load; the detail stays in the status line.
    if (isError) {
      dropZone.setAttribute(
        "error",
        t("input.errorShort", "This folder could not be loaded."),
      );
    } else {
      dropZone.removeAttribute("error");
    }
    dropZone.classList.toggle(
      "stage-file-input__dropzone--loading",
      phase === "loading",
    );
    status.classList.toggle("stage-file-input__status--error", isError);
    statusSpinner.hidden = phase !== "loading";
    statusText.textContent = formatStatus(currentStatus);
    resetButton.hidden = phase === "idle" || phase === "loading";
    selectionContainer.hidden = phase !== "needs-selection";
  }

  function clearSelection(): void {
    selectedIndex = null;
    selectionContainer.replaceChildren();
    selectionGroup = null;
    selectionConfirmButton = null;
  }

  function resetToIdle(): void {
    phase = "idle";
    currentStatus = { kind: "none" };
    isError = false;
    clearSelection();
    dropZone.reset();
    render();
    dropZone.focus();
  }

  function renderSelection(candidates: GatheredFile[]): void {
    clearSelection();

    const group = document.createElement("wuik-radio-group");
    group.setAttribute(
      "label",
      t("input.selectionPrompt", "Which file is the stage?"),
    );
    selectionGroup = group;

    const confirmButton = document.createElement("wuik-button");
    confirmButton.dataset.action = "confirm-selection";
    confirmButton.textContent = t(
      "input.confirmSelection",
      "Load selected file",
    );
    confirmButton.toggleAttribute("disabled", true);
    selectionConfirmButton = confirmButton;

    candidates.forEach((candidate, index) => {
      const option = document.createElement("wuik-radio-option");
      option.setAttribute("value", String(index));
      option.textContent = candidate.relativePath;
      group.appendChild(option);
    });

    group.addEventListener("wuik-change", (event) => {
      selectedIndex = Number(
        (event as CustomEvent<{ value: string }>).detail.value,
      );
      confirmButton.toggleAttribute("disabled", false);
    });

    confirmButton.addEventListener("click", () => {
      if (selectedIndex === null) return;
      const chosen = candidates[selectedIndex];
      phase = "loading";
      currentStatus = { kind: "readingFile", fileName: chosen.file.name };
      isError = false;
      render();
      void finishLoading(
        loadStageFromChosenEntry(chosen, lastGatheredFiles, fileOptions),
      );
    });

    selectionContainer.append(group, confirmButton);
  }

  async function finishLoading(
    resultPromise: Promise<StageFolderInputResult>,
  ): Promise<void> {
    const result = await resultPromise;

    if (result.status === "success") {
      phase = "done";
      isError = false;
      currentStatus = {
        kind: "success",
        fileName: result.fileName,
        sffFileName: result.sffFileName,
      };
      render();
      options.onLoaded(result);
      return;
    }

    if (result.status === "needs-selection") {
      phase = "needs-selection";
      isError = false;
      currentStatus = {
        kind: "needsSelection",
        count: result.candidates.length,
      };
      renderSelection(result.candidates);
      render();
      return;
    }

    phase = "done";
    isError = true;
    currentStatus = { kind: "error", result };
    render();
  }

  function handleGathered(files: GatheredFile[]): void {
    lastGatheredFiles = files;
    phase = "loading";
    currentStatus = { kind: "reading" };
    isError = false;
    clearSelection();
    render();
    void finishLoading(loadStageFromFolderFiles(files, fileOptions));
  }

  resetButton.addEventListener("click", resetToIdle);

  renderStaticTexts();
  render();

  // Live locale switching (backlog item 008): re-formats the currently
  // displayed status/error text from its stored descriptor, plus every
  // static label/hint/button text, in the new language — no reload, no
  // loss of the current phase/selection state.
  stopLocaleSubscriptionByRoot.set(
    root,
    onLocaleChange(() => {
      renderStaticTexts();
      render();
    }),
  );
}
