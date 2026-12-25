import { describe, expect, it } from "vitest";
import {
  findControllerSource,
  findDefSource,
  layerSourceRequest,
} from "./def-source.ts";

const def = [
  "[Info]", // 1
  "name = Room", // 2
  "", // 3
  "[StageInfo]", // 4
  "zoffset = 200 ; the ground", // 5
  "ZOffset = 999", // 6
  "", // 7
  "[BG sky]", // 8
  "type = normal", // 9
  "delta = 0.5, 0.5", // 10
  "", // 11
  "[BG Sky]", // 12
  "type = anim", // 13
  "; the second one", // 14
  "",
  "[BGCtrlDef  wind]", // 16
  "looptime = 120", // 17
  "[BGCtrl a]", // 18
  "type = posadd", // 19
  "[BGCtrl b]", // 20
  "type = visible", // 21
].join("\r\n");

describe("findDefSource", () => {
  it("gives the lines of a section, from its header to the line before the next one, without the blank lines that close it", () => {
    const source = findDefSource(def, { section: "BG sky" });

    expect(source).toEqual({
      firstLine: 8,
      lastLine: 10,
      text: "[BG sky]\ntype = normal\ndelta = 0.5, 0.5",
      markedLine: 8,
    });
  });

  it("finds the n-th section of a name, whatever its case, as the layers of a name come in order", () => {
    const source = findDefSource(def, { section: "BG sky", nth: 1 });

    expect(source?.firstLine).toBe(12);
    expect(source?.lastLine).toBe(14);
  });

  it("marks the first line of a key, whatever its case, as Ikemen GO reads a duplicate key, with the comment at its end ignored", () => {
    const source = findDefSource(def, { section: "StageInfo", key: "ZOFFSET" });

    expect(source?.markedLine).toBe(5);
    expect(source?.firstLine).toBe(4);
    expect(source?.lastLine).toBe(6);
  });

  it("marks the header when the section does not write the key", () => {
    const source = findDefSource(def, { section: "BG sky", key: "velocity" });

    expect(source?.markedLine).toBe(8);
  });

  it("finds a controller group and one of its controllers, the spaces of a header collapsed", () => {
    expect(findDefSource(def, { section: "BGCtrlDef wind" })?.firstLine).toBe(
      16,
    );
    expect(findDefSource(def, { section: "BGCtrl b" })?.firstLine).toBe(20);
  });

  it("gives nothing for a section the file does not have", () => {
    expect(findDefSource(def, { section: "BG ghost" })).toBeNull();
    expect(findDefSource(def, { section: "BG sky", nth: 2 })).toBeNull();
  });

  it("takes a header with a comment after it and a file with a lone carriage return or none at the end", () => {
    const text = "[Camera] ; the camera\nboundleft = -10";

    expect(
      findDefSource(text, { section: "Camera", key: "boundleft" }),
    ).toEqual({
      firstLine: 1,
      lastLine: 2,
      text: "[Camera] ; the camera\nboundleft = -10",
      markedLine: 2,
    });
  });
});

describe("findControllerSource", () => {
  it("finds a controller by its place in the file, whatever its name", () => {
    expect(findControllerSource(def, 0)).toMatchObject({
      firstLine: 18,
      lastLine: 19,
    });
    expect(findControllerSource(def, 1)?.firstLine).toBe(20);
  });

  it("does not count a controller written before any group, which the game does not read", () => {
    const text = "[BGCtrl lost]\ntype = anim\n[BGCtrlDef a]\n[BGCtrl]\n";

    expect(findControllerSource(text, 0)?.firstLine).toBe(4);
  });

  it("gives nothing for a controller the file does not have", () => {
    expect(findControllerSource(def, 2)).toBeNull();
  });
});

describe("layerSourceRequest", () => {
  const elements = [{ name: "Sky" }, { name: "floor" }, { name: "sky" }];

  it("names the section of a layer by its name", () => {
    expect(layerSourceRequest(elements, 1)).toEqual({
      section: "BG floor",
      nth: 0,
    });
  });

  it("counts the layers of the same name, whatever the case, that come before it", () => {
    expect(layerSourceRequest(elements, 2)).toEqual({
      section: "BG sky",
      nth: 1,
    });
  });
});
