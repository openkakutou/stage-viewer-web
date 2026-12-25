// The lines of the `.def` a layer, a controller or a setting was read from,
// found in the file's own text: the stage library does not say which line a
// section stands on. A section is found by its header, the n-th of that name
// as Ikemen GO reads sections; a key is the first of its name in the section.
// Pure: no DOM.

export interface DefSourceRequest {
  /** The header's text without the brackets, e.g. `BG sky`, `StageInfo`, `BGCtrlDef wind`; case and spaces do not count. */
  section: string;
  /** Which of the sections of that name, from 0 (the layers of one name come in order). */
  nth?: number;
  /** A key of the section to mark; the section's header is marked when absent or not written. */
  key?: string;
}

export interface DefSource {
  /** The line of the header, 1 for the first line of the file. */
  firstLine: number;
  lastLine: number;
  text: string;
  markedLine: number;
}

const LINE_END = /\r\n|\r|\n/;

function withoutComment(line: string): string {
  const at = line.indexOf(";");
  if (at < 0) return line;
  return line.slice(0, at);
}

function normalized(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The name in a header line, or `null` when the line is not a header. */
function headerName(line: string): string | null {
  const match = /^\s*\[([^\]]*)\]/.exec(withoutComment(line));
  if (match === null) return null;
  return normalized(match[1] as string);
}

export function findDefSource(
  text: string,
  request: DefSourceRequest,
): DefSource | null {
  const lines = text.split(LINE_END);
  const wanted = normalized(request.section);
  let seen = 0;
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (headerName(lines[index] as string) !== wanted) continue;
    if (seen === (request.nth ?? 0)) {
      start = index;
      break;
    }
    seen += 1;
  }
  if (start < 0) return null;
  return sectionAt(lines, start, request.key);
}

/**
 * The section of the stage's `order`-th background controller, from 0, in the
 * order of the file: the library gives a controller no name, and the names
 * after `BGCtrl` are often the same ones. A controller before any `[BGCtrlDef]`
 * belongs to no group and does not count.
 */
export function findControllerSource(
  text: string,
  order: number,
): DefSource | null {
  const lines = text.split(LINE_END);
  let inGroups = false;
  let seen = 0;
  for (const [index, line] of lines.entries()) {
    const kind = headerName(line)?.split(" ")[0];
    if (kind === "bgctrldef") inGroups = true;
    if (kind !== "bgctrl" || !inGroups) continue;
    if (seen === order) return sectionAt(lines, index);
    seen += 1;
  }
  return null;
}

/** The section whose header is `lines[start]`, with the line of `key` marked. */
function sectionAt(
  lines: readonly string[],
  start: number,
  wantedKey?: string,
): DefSource {
  let end = start;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (headerName(lines[index] as string) !== null) break;
    if ((lines[index] as string).trim() !== "") end = index;
  }

  let marked = start;
  if (wantedKey !== undefined) {
    const key = normalized(wantedKey);
    for (let index = start + 1; index <= end; index += 1) {
      const line = withoutComment(lines[index] as string);
      const equals = line.indexOf("=");
      if (equals < 0) continue;
      if (normalized(line.slice(0, equals)) === key) {
        marked = index;
        break;
      }
    }
  }

  return {
    firstLine: start + 1,
    lastLine: end + 1,
    text: lines.slice(start, end + 1).join("\n"),
    markedLine: marked + 1,
  };
}

/**
 * The section of the layer at `index`: its `[BG name]`, the n-th of that name
 * among the layers in the order of the file.
 */
export function layerSourceRequest(
  elements: readonly { name: string }[],
  index: number,
): DefSourceRequest {
  const name = normalized(elements[index]?.name ?? "");
  let nth = 0;
  for (let before = 0; before < index; before += 1) {
    if (normalized(elements[before]?.name ?? "") === name) nth += 1;
  }
  return { section: `BG ${name}`, nth };
}
