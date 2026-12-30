import { describe, expect, it } from "vitest";
import { profileCookieHeader } from "./profile-cookie";

describe("profileCookieHeader", () => {
  it("scopes internal server requests to the selected profile", () => {
    expect(profileCookieHeader("2.signed-value")).toBe("media_profile=2.signed-value");
    expect(profileCookieHeader("  ")).toBeUndefined();
    expect(profileCookieHeader(undefined)).toBeUndefined();
  });
});
