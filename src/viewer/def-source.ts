// The lines of the `.def` a layer, a controller, an action or a setting was
// read from. The stage library says where each section and key stands
// (`sectionSources`, in `SectionSource`); this module only cuts those lines out
// of the file's text, and reads no header and no key itself. Pure: no DOM.
import type { SectionSource } from "../wasm/types.ts";

export type DefSourceRequest =
  | {
      /** The name of a section as the file writes it, case free: `StageInfo`, `Camera`, `PlayerInfo`, `Model`... */
      kind: "named";
      name: string;
      /** A key of the section to mark; the section's header is marked when absent or not written. */
      key?: string;
    }
  | { kind: "element"; index: number; key?: string }
  | { kind: "ctrl"; index: number }
  | { kind: "action"; number: number };

export interface DefSource {
  /** The line of the header, 1 for the first line of the file. */
  firstLine: number;
  lastLine: number;
  text: string;
  markedLine: number;
}

function sectionOf(
  sections: readonly SectionSource[],
  request: DefSourceRequest,
): SectionSource | undefined {
  return sections.find((section) => {
    switch (request.kind) {
      case "named":
        return (
          section.kind === "named" &&
          section.name === request.name.toLowerCase()
        );
      case "element":
        return section.kind === "element" && section.index === request.index;
      case "ctrl":
        return section.kind === "ctrl" && section.index === request.index;
      case "action":
        return section.kind === "action" && section.index === request.number;
    }
  });
}

/** A setting: a section of a name, or an action. */
export type SettingRequest = Extract<
  DefSourceRequest,
  { kind: "named" | "action" }
>;

/** The header of the section a setting is read from, for the dialog's heading. */
export function sectionTitle(request: SettingRequest): string {
  if (request.kind === "action") return `[Begin Action ${request.number}]`;
  return `[${request.name}]`;
}

/**
 * The lines of the section `request` names, cut out of `text` (the file as the
 * module read it, without its byte order mark), the line of the key marked; `null`
 * when the module read no such section.
 */
export function findDefSource(
  text: string,
  sections: readonly SectionSource[],
  request: DefSourceRequest,
): DefSource | null {
  const section = sectionOf(sections, request);
  if (section === undefined) return null;

  let marked = section.firstLine;
  if ("key" in request && request.key !== undefined) {
    const wanted = request.key.toLowerCase();
    const key = section.keys.find((entry) => entry.key === wanted);
    if (key !== undefined) marked = key.line;
  }

  // The module ends a line at "\n" only; a "\r" before it is part of the line end.
  const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  return {
    firstLine: section.firstLine,
    lastLine: section.lastLine,
    text: lines.slice(section.firstLine - 1, section.lastLine).join("\n"),
    markedLine: marked,
  };
}
