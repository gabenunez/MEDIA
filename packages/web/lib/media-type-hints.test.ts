import { beforeEach, describe, expect, it } from "vitest";
import { invalidateApiCache, seedApiCache } from "./api-cache";
import { peekMediaType, rememberMediaType } from "./media-type-hints";

describe("media loading type hints", () => {
  beforeEach(() => invalidateApiCache());

  it("remembers the type supplied by a poster before navigation", () => {
    rememberMediaType(801, "movie");
    expect(peekMediaType(801)).toBe("movie");
  });

  it("falls back to the prefetched media payload", () => {
    seedApiCache("media:802", { type: "tv" });
    expect(peekMediaType(802)).toBe("tv");
  });
});
