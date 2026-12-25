// The app's name and its sections, in the order the section list shows them:
// shared by the launch screen (one line per section) and the workspace shell.

// The app's own brand name -- a proper noun, deliberately never translated.
export const APP_TITLE = "Stage Viewer";

export type SectionId = "preview" | "layers" | "details" | "files";

export interface SectionInfo {
  id: SectionId;
  labelKey: string;
  labelDefault: string;
  /** One sentence at the top of the section. */
  helpKey: string;
  helpDefault: string;
  /** What the launch screen says the section shows (after its name). */
  featureKey: string;
  featureDefault: string;
}

export const SECTIONS: readonly SectionInfo[] = [
  {
    id: "preview",
    labelKey: "shell.section.preview",
    labelDefault: "Preview",
    helpKey: "shell.help.preview",
    helpDefault:
      "The stage as a match shows it. Drag it or use the arrow keys to move the camera and see the parallax.",
    featureKey: "launchScreen.features.preview",
    featureDefault:
      "the stage as a match shows it, with its camera, animations and controllers.",
  },
  {
    id: "layers",
    labelKey: "shell.section.layers",
    labelDefault: "Layers",
    helpKey: "shell.help.layers",
    helpDefault:
      "Every background layer, back to front. Select one, or click it on the stage, to outline it and see how it moves.",
    featureKey: "launchScreen.features.layers",
    featureDefault: "every background layer, to outline, hide or show alone.",
  },
  {
    id: "details",
    labelKey: "shell.section.details",
    labelDefault: "Details",
    helpKey: "shell.help.details",
    helpDefault: "Name, author, camera bounds and stage boundaries.",
    featureKey: "launchScreen.features.details",
    featureDefault: "name, author, camera bounds and stage boundaries.",
  },
  {
    id: "files",
    labelKey: "shell.section.files",
    labelDefault: "Files",
    helpKey: "shell.help.files",
    helpDefault: "The files of the folder this stage was read from.",
    featureKey: "launchScreen.features.files",
    featureDefault:
      "the stage file, sprite sheet and 3D model it was read from.",
  },
];
