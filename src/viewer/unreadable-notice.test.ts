import { describe, expect, it } from "vitest";
import { buildUnreadableNotice } from "./unreadable-notice.ts";

describe("buildUnreadableNotice", () => {
  it("is not shown while everything can be read", () => {
    expect(buildUnreadableNotice().element.hidden).toBe(true);
  });

  it("names each picture that cannot be read, with the reason", () => {
    const notice = buildUnreadableNotice();

    notice.showPicture(0, 12, "wrong checksum");
    notice.showPicture(5, 3, "cut short");

    expect(notice.element.hidden).toBe(false);
    expect(notice.element.getAttribute("role")).toBe("alert");
    expect(notice.element.textContent).toBe(
      "Pictures that cannot be read: 0,12 (wrong checksum) · 5,3 (cut short)",
    );
  });

  it("counts the ones it has no room to name", () => {
    const notice = buildUnreadableNotice();

    for (let image = 0; image < 9; image++) notice.showPicture(1, image, "no");

    expect(notice.element.textContent).toContain("1,5 (no) · and 3 more");
    expect(notice.element.textContent).not.toContain("1,6");
  });

  it("says why the sheet itself cannot be read", () => {
    const notice = buildUnreadableNotice();

    notice.showSheet("not a .sff file");

    expect(notice.element.textContent).toBe(
      "The sprite sheet cannot be read: not a .sff file",
    );
  });
});
