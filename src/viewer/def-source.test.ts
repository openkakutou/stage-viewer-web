import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetWasmBridgeForTests, sectionSources } from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import type { SectionSource } from "../wasm/types.ts";
import { findDefSource } from "./def-source.ts";

const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testOptions: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "stage.wasm"))),
};

/** The lines the real module gives for `text`: what the page hands to `findDefSource`. */
async function sectionsOf(text: string): Promise<SectionSource[]> {
  const result = await sectionSources(
    new Uint8Array(new TextEncoder().encode(text)),
    testOptions,
  );
  if (!result.ok) throw new Error(result.error);
  return result.sections;
}

beforeEach(() => {
  resetWasmBridgeForTests();
});

const def = [
  "[Info]", // 1
  "name = Room", // 2
  "", // 3
  "[StageInfo]", // 4
  "zoffset = 200 ; the ground", // 5
  "ZOffset = 999", // 6
  "", // 7
  "[BGDef]", // 8
  "spr = room.sff", // 9
  "", // 10
  "[BG sky]", // 11
  "type = normal", // 12
  "delta = 0.5, 0.5", // 13
  "", // 14
  "[BG Sky]", // 15
  "type = anim", // 16
  "; the second one", // 17
  "actionno = 7", // 18
  "",
  "[Begin Action 7]", // 20
  "0,0, 0,0, 5", // 21
  "[Begin Action 7]", // 22
  "1,0, 0,0, 5", // 23
  "",
  "[BGCtrlDef  wind]", // 25
  "looptime = 120", // 26
  "[BGCtrl a]", // 27
  "type = posadd", // 28
  "[BGCtrl a]", // 29
  "type = visible", // 30
].join("\r\n");

describe("findDefSource", () => {
  let sections: SectionSource[];

  beforeAll(async () => {
    sections = await sectionsOf(def);
  });

  it("gives the lines of a section, from its header to its last line that is not blank, as the module counts them", () => {
    const source = findDefSource(def, sections, { kind: "element", index: 0 });

    expect(source).toEqual({
      firstLine: 11,
      lastLine: 13,
      text: "[BG sky]\ntype = normal\ndelta = 0.5, 0.5",
      markedLine: 11,
    });
  });

  it("finds a layer by its place in the stage, not by its name: two layers of one name are two layers", () => {
    const source = findDefSource(def, sections, { kind: "element", index: 1 });

    expect(source?.firstLine).toBe(15);
    expect(source?.lastLine).toBe(18);
  });

  it("marks the line of a key as the module read it: the first of a repeated key, with the comment at its end ignored", () => {
    const source = findDefSource(def, sections, {
      kind: "named",
      name: "stageinfo",
      key: "zoffset",
    });

    expect(source?.markedLine).toBe(5);
    expect(source?.firstLine).toBe(4);
    expect(source?.lastLine).toBe(6);
  });

  it("marks the header when the section does not write the key", () => {
    const source = findDefSource(def, sections, {
      kind: "element",
      index: 0,
      key: "velocity",
    });

    expect(source?.markedLine).toBe(11);
  });

  it("finds a controller by its place among all the controllers, whatever its name", () => {
    expect(
      findDefSource(def, sections, { kind: "ctrl", index: 0 }),
    ).toMatchObject({ firstLine: 27, lastLine: 28 });
    expect(
      findDefSource(def, sections, { kind: "ctrl", index: 1 })?.firstLine,
    ).toBe(29);
  });

  it("finds the first block of an action number written twice, as Ikemen GO reads it", () => {
    const source = findDefSource(def, sections, { kind: "action", number: 7 });

    expect(source?.firstLine).toBe(20);
    expect(source?.lastLine).toBe(21);
  });

  it("counts a controller written before any group as the first controller", async () => {
    const text = "[BGCtrl lost]\ntype = anim\n[BGCtrlDef a]\n[BGCtrl]\n";
    const own = await sectionsOf(text);

    expect(
      findDefSource(text, own, { kind: "ctrl", index: 0 })?.firstLine,
    ).toBe(1);
    expect(
      findDefSource(text, own, { kind: "ctrl", index: 1 })?.firstLine,
    ).toBe(4);
  });

  it("gives nothing for a section the module did not read", () => {
    expect(
      findDefSource(def, sections, { kind: "element", index: 2 }),
    ).toBeNull();
    expect(findDefSource(def, sections, { kind: "ctrl", index: 2 })).toBeNull();
    expect(
      findDefSource(def, sections, { kind: "action", number: 8 }),
    ).toBeNull();
    expect(
      findDefSource(def, sections, { kind: "named", name: "camera" }),
    ).toBeNull();
  });

  it("counts the lines after a byte order mark as the module does, and a file with no line end at the end", async () => {
    const text = "\uFEFF[Camera] ; the camera\nboundleft = -10";
    const own = await sectionsOf(text);

    expect(
      findDefSource(text.slice(1), own, {
        kind: "named",
        name: "camera",
        key: "boundleft",
      }),
    ).toEqual({
      firstLine: 1,
      lastLine: 2,
      text: "[Camera] ; the camera\nboundleft = -10",
      markedLine: 2,
    });
  });
});
