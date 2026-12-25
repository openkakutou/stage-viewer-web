// Backlog item 003: the first content screen shown once a stage has loaded,
// mirroring `character-viewer-web`'s own `viewer/characteristics-panel.ts`
// shape (`<wuik-panel>` root, `replaceChildren()` + null-early-return, a
// `buildStat` helper) — appears inline automatically, no tab navigation yet,
// same convention as that sibling's own
// .vibe/decisions/005-characteristics-panel-inline-no-tab-navigation-yet.md.
//
// A missing name/author is displayed as the literal text "Unknown" rather
// than a blank field or a visually distinct treatment (italics/greyed) —
// see the acceptance criteria in .vibe/backlog/003-characteristics-panel.md.
//
// Stage boundaries are shown unconditionally, alongside an explicit
// statement of whether the stage is 2D or 3D (derived from
// `bgDef.modelFile`, the same source of truth `stage` itself uses — never
// from the boundary values being zero) — see
// .vibe/decisions/002-stage-boundaries-shown-unconditionally-with-dimension-note.md.
import { t } from "../i18n/i18n.ts";
import type { StageData, StageVersions } from "../wasm/types.ts";
import { clearColorOf, clearColorText } from "./clear-color.ts";
import type { SettingRequest } from "./def-source.ts";

function unknownLabel(): string {
  return t("characteristics.unknown", "Unknown");
}

/** Asks for the lines of a section of the `.def`, with the key to mark. */
export type SeeSource = (request: SettingRequest) => void;

export function renderCharacteristicsPanel(
  root: HTMLElement,
  stage: StageData | null,
  onSeeSource?: SeeSource,
  versions?: StageVersions,
): void {
  root.replaceChildren();
  if (stage === null) return;

  const panel = document.createElement("wuik-panel");
  panel.className = "characteristics-panel";

  const name = document.createElement("h2");
  name.className = "characteristics-panel__name";
  name.textContent = stage.name || unknownLabel();

  const identity = document.createElement("dl");
  identity.className = "characteristics-panel__author";
  identity.appendChild(
    buildStat(
      t("characteristics.author", "Author"),
      stage.author || unknownLabel(),
    ),
  );

  const is3D = stage.bgDef.modelFile !== "";

  const cameraSection = buildBoundsSection(
    t("characteristics.cameraBoundsHeading", "Camera Bounds"),
    "characteristics-panel__camera-bounds",
    [
      [t("characteristics.left", "Left"), stage.cameraBounds.left],
      [t("characteristics.right", "Right"), stage.cameraBounds.right],
      [t("characteristics.high", "High"), stage.cameraBounds.high],
      [t("characteristics.low", "Low"), stage.cameraBounds.low],
    ],
  );

  const boundariesSection = buildBoundsSection(
    t("characteristics.stageBoundariesHeading", "Stage Boundaries"),
    "characteristics-panel__stage-boundaries",
    [
      [t("characteristics.left", "Left"), stage.stageBoundaries.left],
      [t("characteristics.right", "Right"), stage.stageBoundaries.right],
      [t("characteristics.top", "Top"), stage.stageBoundaries.topBound],
      [
        t("characteristics.bottom", "Bottom"),
        stage.stageBoundaries.bottomBound,
      ],
    ],
  );
  const dimension = document.createElement("p");
  dimension.className = "characteristics-panel__dimension";
  dimension.textContent = is3D
    ? t(
        "characteristics.dimension3D",
        "This is a 3D stage — Top and Bottom bounds apply.",
      )
    : t(
        "characteristics.dimension2D",
        "This is a 2D stage — Top and Bottom bounds are not used.",
      );
  boundariesSection.appendChild(dimension);

  // The ground is where the fighters stand on the stage: `zoffset`, or the
  // ground of the layer it is linked to (`zoffsetlink`).
  const ground = stage.bgDef.resolvedZOffset ?? stage.bgDef.zOffset;
  const groundSection = buildBoundsSection(
    t("characteristics.groundHeading", "Ground"),
    "characteristics-panel__ground",
    [[t("characteristics.zoffset", "Ground line (zoffset)"), ground]],
  );

  if (onSeeSource !== undefined) {
    cameraSection.appendChild(
      sourceButton(onSeeSource, {
        kind: "named",
        name: "Camera",
        key: "boundleft",
      }),
    );
    boundariesSection.appendChild(
      sourceButton(onSeeSource, {
        kind: "named",
        name: "PlayerInfo",
        key: "leftbound",
      }),
    );
    groundSection.appendChild(
      sourceButton(onSeeSource, {
        kind: "named",
        name: "StageInfo",
        key: "zoffset",
      }),
    );
  }

  const colorSection = buildClearColorSection(stage, onSeeSource);

  panel.append(
    name,
    identity,
    cameraSection,
    boundariesSection,
    groundSection,
    colorSection,
  );
  if (versions !== undefined) {
    panel.appendChild(buildVersionsSection(stage, versions, onSeeSource));
  }
  root.appendChild(panel);
}

/** The colour the game fills the view with behind the layers: `bgclearcolor`, or magenta with `debugbg`. */
function buildClearColorSection(
  stage: StageData,
  onSeeSource: SeeSource | undefined,
): HTMLElement {
  const color = clearColorOf(stage.bgDef);
  const written = `${color.r}, ${color.g}, ${color.b}`;
  const debug = stage.bgDef.debugBG === true;
  let value = written;
  if (debug) {
    value = t(
      "characteristics.clearColorDebug",
      "{{color}} (magenta: debugbg is on)",
      { color: written },
    );
  }
  const section = buildBoundsSection(
    t("characteristics.clearColorHeading", "Colour behind the layers"),
    "characteristics-panel__clear-color",
    [[t("characteristics.clearColor", "Colour (bgclearcolor)"), value]],
  );
  const swatch = document.createElement("span");
  swatch.className = "characteristics-panel__swatch";
  swatch.style.backgroundColor = clearColorText(color);
  section.querySelector("dd")?.prepend(swatch);
  if (onSeeSource !== undefined) {
    let key = "bgclearcolor";
    if (debug) key = "debugbg";
    section.appendChild(
      sourceButton(onSeeSource, { kind: "named", name: "BGDef", key }),
    );
  }
  return section;
}

/** The version as the game reads it, with a word when the file writes none (the module then gives its default). */
function versionText(numbers: number[], written: string | undefined): string {
  const version = numbers.join(".");
  if (written !== "") return version;
  return t("characteristics.versionNotWritten", "{{version}} (not written)", {
    version,
  });
}

function buildVersionsSection(
  stage: StageData,
  versions: StageVersions,
  onSeeSource: SeeSource | undefined,
): HTMLElement {
  const section = buildBoundsSection(
    t("characteristics.versionsHeading", "Versions"),
    "characteristics-panel__versions",
    [
      [
        t("characteristics.mugenVersion", "MUGEN version (mugenversion)"),
        versionText(versions.mugen, stage.mugenVersion),
      ],
      [
        t("characteristics.ikemenVersion", "Ikemen GO version (ikemenversion)"),
        versionText(versions.ikemen, stage.ikemenVersion),
      ],
    ],
  );
  if (onSeeSource !== undefined) {
    section.appendChild(
      sourceButton(onSeeSource, {
        kind: "named",
        name: "Info",
        key: "mugenversion",
      }),
    );
  }
  return section;
}

function buildBoundsSection(
  heading: string,
  modifier: string,
  fields: Array<[string, number | string]>,
): HTMLElement {
  const section = document.createElement("section");
  section.className = modifier;
  const h3 = document.createElement("h3");
  h3.textContent = heading;
  const stats = document.createElement("dl");
  for (const [label, value] of fields) {
    stats.appendChild(buildStat(label, String(value)));
  }
  section.append(h3, stats);
  return section;
}

function buildStat(label: string, value: string): HTMLElement {
  const container = document.createElement("div");
  container.className = "characteristics-panel__stat";
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value;
  container.append(dt, dd);
  return container;
}

function sourceButton(
  onSeeSource: SeeSource,
  request: SettingRequest,
): HTMLElement {
  const button = document.createElement("wuik-button");
  button.setAttribute("variant", "secondary");
  button.className = "characteristics-panel__source";
  button.textContent = t("background.seeSource", "See the source");
  button.addEventListener("click", () => onSeeSource(request));
  return button;
}
