import fs from "node:fs";
import path from "node:path";

export interface ChangelogSection {
  title: string;
  items: string[];
}

export interface ChangelogRelease {
  version: string;
  date: string;
  isBeta?: boolean;
  sections: ChangelogSection[];
}

export function parseChangelog(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  const headers = [...markdown.matchAll(/^##\s+([^\s]+)\s+[—-]\s+([^\n]+)$/gm)];

  for (let index = 0; index < headers.length; index++) {
    const header = headers[index];
    const next = headers[index + 1];
    const body = markdown.slice((header.index ?? 0) + header[0].length, next?.index ?? markdown.length);
    const isBeta = /^>\s*\*\*Beta\b/im.test(body);
    const sections: ChangelogSection[] = [];
    let section: ChangelogSection | null = null;
    let currentItem: string | null = null;

    const flushItem = () => {
      if (!section || !currentItem) return;
      section.items.push(currentItem.trim());
      currentItem = null;
    };

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith("### ")) {
        flushItem();
        section = { title: line.slice(4).trim(), items: [] };
        sections.push(section);
        continue;
      }
      if (line.startsWith("- ")) {
        flushItem();
        currentItem = line.slice(2).trim();
        continue;
      }
      if (currentItem && line) currentItem += ` ${line}`;
      else if (currentItem && !line) flushItem();
    }
    flushItem();

    releases.push({
      version: header[1] ?? "",
      date: header[2]?.trim() ?? "",
      ...(isBeta ? { isBeta: true } : {}),
      sections,
    });
  }

  return releases;
}

export function getChangelogReleases(): ChangelogRelease[] {
  const file = path.resolve(process.cwd(), "../..", "CHANGELOG.md");
  return parseChangelog(fs.readFileSync(file, "utf8"));
}
