import { describe, expect, it } from "vitest";
import type { BGdef } from "../wasm/types.ts";
import { clearColorOf, clearColorText } from "./clear-color.ts";

function bgDef(overrides: Partial<BGdef> = {}): BGdef {
  return { ...overrides } as BGdef;
}

describe("the colour behind the layers", () => {
  it("is black when the stage writes none, as in the game (and for a module that does not give it)", () => {
    expect(clearColorOf(bgDef())).toEqual({ r: 0, g: 0, b: 0 });
  });

  it("is the bgclearcolor the stage writes", () => {
    expect(
      clearColorOf(bgDef({ clearColor: { r: 10, g: 20, b: 30 } })),
    ).toEqual({ r: 10, g: 20, b: 30 });
  });

  it("is magenta whatever bgclearcolor says when debugbg is on, as src/system.go:3713 fills it", () => {
    expect(
      clearColorOf(
        bgDef({ clearColor: { r: 10, g: 20, b: 30 }, debugBG: true }),
      ),
    ).toEqual({ r: 255, g: 0, b: 255 });
  });

  it("is written as the CSS colour the canvas fills with", () => {
    expect(clearColorText({ r: 10, g: 20, b: 30 })).toBe("rgb(10, 20, 30)");
  });
});
