import { describe, expect, it } from "vitest";
import { validateProfileAvatarFile } from "./profile-avatar-picker";

describe("validateProfileAvatarFile", () => {
  it("accepts large source images before client-side compression", () => {
    const file = new File([new Uint8Array(6 * 1024 * 1024)], "large.jpg", {
      type: "image/jpeg",
    });

    expect(validateProfileAvatarFile(file)).toBeNull();
  });

  it("still rejects unsupported file types", () => {
    const file = new File(["document"], "notes.txt", { type: "text/plain" });

    expect(validateProfileAvatarFile(file)).toBe("Choose a JPG, PNG, WebP, or GIF image.");
  });
});
