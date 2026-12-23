import { describe, expect, it } from "vitest";
import {
  normalizeMovieRating,
  normalizeTvRating,
  profileAllowsContentRating,
} from "./profiles.js";

describe("profile rating rules", () => {
  it("normalizes common movie and TV rating variants", () => {
    expect(normalizeMovieRating("pg13")).toBe("PG-13");
    expect(normalizeMovieRating("nc-17")).toBe("NC-17");
    expect(normalizeTvRating("tv-y7-fv")).toBe("TV-Y7");
    expect(normalizeTvRating("TV MA")).toBe("TV-MA");
  });

  it("blocks titles above the profile limit and follows the unrated toggle", () => {
    const rules = {
      isChild: true,
      movieRatingLimit: "PG",
      tvRatingLimit: "TV-PG",
      hideUnrated: true,
    };
    expect(profileAllowsContentRating(rules, "movie", "PG")).toBe(true);
    expect(profileAllowsContentRating(rules, "movie", "PG-13")).toBe(false);
    expect(profileAllowsContentRating(rules, "tv", "TV-PG")).toBe(true);
    expect(profileAllowsContentRating(rules, "tv", "TV-14")).toBe(false);
    expect(profileAllowsContentRating(rules, "movie", null)).toBe(false);
    expect(profileAllowsContentRating({ ...rules, hideUnrated: false }, "movie", null)).toBe(true);
  });
});
