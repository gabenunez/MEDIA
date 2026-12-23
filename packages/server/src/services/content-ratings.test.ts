import { describe, expect, it } from "vitest";
import {
  extractMovieContentRating,
  extractTvContentRating,
} from "./metadata.js";

describe("TMDB maturity ratings", () => {
  it("prefers the US theatrical movie certification", () => {
    expect(
      extractMovieContentRating({
        release_dates: {
          results: [
            {
              iso_3166_1: "GB",
              release_dates: [{ certification: "R", type: 3 }],
            },
            {
              iso_3166_1: "US",
              release_dates: [
                { certification: "", type: 3 },
                { certification: "PG-13", type: 3 },
              ],
            },
          ],
        },
      } as never),
    ).toBe("PG-13");
  });

  it("normalizes US television ratings and falls back to other regions", () => {
    expect(
      extractTvContentRating({
        content_ratings: {
          results: [
            { iso_3166_1: "US", rating: "TV-Y7-FV" },
            { iso_3166_1: "CA", rating: "TV-PG" },
          ],
        },
      } as never),
    ).toBe("TV-Y7");

    expect(
      extractTvContentRating({
        content_ratings: {
          results: [{ iso_3166_1: "GB", rating: "TV-14" }],
        },
      } as never),
    ).toBe("TV-14");
  });

  it("treats unknown or missing certifications as unrated", () => {
    expect(extractMovieContentRating({} as never)).toBeNull();
    expect(
      extractMovieContentRating({
        release_dates: {
          results: [{ iso_3166_1: "US", release_dates: [{ certification: "NR" }] }],
        },
      } as never),
    ).toBeNull();
  });
});
