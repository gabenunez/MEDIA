import { describe, expect, it } from "vitest";
import { parseChangelog } from "./changelog";

describe("parseChangelog", () => {
  it("groups release sections and preserves wrapped bullets", () => {
    const releases = parseChangelog(`# Changelog

## 0.2.0 — 2027-01-02

### TV

- First item
  continues here.
- Second item

### Web

- Web item

## 0.1.0 — 2027-01-01

### Core

- Launch
`);

    expect(releases).toEqual([
      {
        version: "0.2.0",
        date: "2027-01-02",
        sections: [
          { title: "TV", items: ["First item continues here.", "Second item"] },
          { title: "Web", items: ["Web item"] },
        ],
      },
      {
        version: "0.1.0",
        date: "2027-01-01",
        sections: [{ title: "Core", items: ["Launch"] }],
      },
    ]);
  });
});
