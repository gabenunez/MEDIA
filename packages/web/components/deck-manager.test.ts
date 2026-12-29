import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LibraryDeck } from "@/lib/api";
import { DeckManager } from "./deck-manager";

function deck(overrides: Partial<LibraryDeck>): LibraryDeck {
  return {
    id: 1,
    name: "Weekend",
    paths: ["/movies"],
    sortOrder: 0,
    itemCount: 1,
    libraryNames: ["Movies"],
    createdAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

describe("DeckManager counts", () => {
  it("uses singular and plural labels for titles and folders", () => {
    const html = renderToStaticMarkup(createElement(DeckManager, {
      libraries: [{
        id: 1,
        name: "Movies",
        type: "movies",
        path: "/movies",
        pathExists: true,
        itemCount: 1,
      }],
      decks: [
        deck({ id: 1 }),
        deck({
          id: 2,
          name: "Marathon",
          paths: ["/movies", "/tv"],
          itemCount: 2,
          libraryNames: ["Movies", "TV Shows"],
        }),
      ],
      onChange: vi.fn(),
    }));

    expect(html).toContain("1 title / 1 folder / Movies");
    expect(html).toContain("2 titles / 2 folders / Movies, TV Shows");
    expect(html).not.toContain("folderss");
  });
});
