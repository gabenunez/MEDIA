import { describe, expect, it } from "vitest";
import { usableMediaSeed } from "./use-media-page-data";

describe("usableMediaSeed", () => {
  it("rejects a server media payload from a different profile", () => {
    const kidsMedia = { id: 7, profileId: 2, title: "Kids title" };
    expect(usableMediaSeed(kidsMedia, 1)).toBeNull();
    expect(usableMediaSeed({ ...kidsMedia, profileId: 1 }, 1)).toMatchObject({ profileId: 1 });
    expect(usableMediaSeed({ id: 7, title: "Legacy" }, 1)).toBeNull();
    expect(usableMediaSeed(kidsMedia, null)).toBe(kidsMedia);
  });
});
