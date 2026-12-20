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

describe("beta release markers", () => {
  it("preserves an explicit beta marker for versions beyond the legacy 0.1.x range", () => {
    const releases = parseChangelog(`# Changelog

## 1.0.1 — 2026-12-20

> **Beta release.** Optional build.

### Changes

- Beta item

## 1.0.0 — 2026-12-19

### Changes

- Stable item
`);

    expect(releases.map((release) => [release.version, release.isBeta])).toEqual([
      ["1.0.1", true],
      ["1.0.0", undefined],
    ]);
  });
});
