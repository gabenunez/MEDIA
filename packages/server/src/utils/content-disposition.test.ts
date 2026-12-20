import { describe, expect, it } from "vitest";
import { attachmentContentDisposition } from "./content-disposition.js";

describe("attachmentContentDisposition", () => {
  it("keeps a normal filename intact", () => {
    expect(attachmentContentDisposition("Movie (2026).mkv")).toBe(
      "attachment; filename=\"Movie (2026).mkv\"; filename*=UTF-8''Movie%20%282026%29.mkv",
    );
  });

  it("provides an ASCII fallback for unicode filenames", () => {
    expect(attachmentContentDisposition("Amélie \"final\".mp4")).toContain(
      "filename=\"Am_lie _final_.mp4\"",
    );
  });

  it("strips line breaks from header values", () => {
    expect(attachmentContentDisposition("Movie\r\nEvil.mkv")).not.toContain("\r");
    expect(attachmentContentDisposition("Movie\r\nEvil.mkv")).not.toContain("\n");
  });
});
