import { describe, expect, it } from "vitest";
import packageJson from "../package.json";
import { appVersion } from "./version.ts";

describe("appVersion", () => {
  it("is the version package.json declares, never a second copy", () => {
    expect(appVersion).toBe(packageJson.version);
    expect(appVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
