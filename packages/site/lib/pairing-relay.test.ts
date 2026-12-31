import { describe, expect, it } from "vitest";
import { isAlreadyExistsError } from "./pairing-relay";

describe("pairing relay conflict detection", () => {
  it("recognizes Vercel Blob's existing-path error even when it is a generic BlobError", () => {
    expect(
      isAlreadyExistsError(
        new Error(
          "Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.",
        ),
      ),
    ).toBe(true);
    expect(isAlreadyExistsError(new Error("Vercel Blob: service unavailable"))).toBe(false);
  });
});
