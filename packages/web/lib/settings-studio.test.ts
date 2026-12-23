import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SETTINGS_STUDIO_SECTIONS,
  SETTINGS_STUDIO_TABS,
  settingsStudioSection,
  settingsStudioSectionIndex,
  settingsStudioTabForHash,
} from "./settings-studio";

describe("Settings Studio navigation", () => {
  it("maps every existing settings section to exactly one Studio tab", () => {
    expect(SETTINGS_STUDIO_TABS.map((tab) => tab.label)).toEqual([
      "Libraries",
      "Playback",
      "Connections",
      "Household",
      "System",
    ]);
    expect(SETTINGS_STUDIO_SECTIONS.map((section) => section.label)).toEqual([
      "Media Libraries",
      "Library Decks",
      "Video encoding",
      "Missing download aliases",
      "Downloads on this device",
      "Background jobs",
      "Playback sessions",
      "API keys",
      "Import from Plex",
      "Reverse proxy",
      "Profiles",
      "Updates",
      "Password",
      "System status",
    ]);
    expect(new Set(SETTINGS_STUDIO_SECTIONS.map((section) => section.id)).size).toBe(
      SETTINGS_STUDIO_SECTIONS.length,
    );
    for (const tab of SETTINGS_STUDIO_TABS) {
      expect(SETTINGS_STUDIO_SECTIONS.some((section) => section.tab === tab.id)).toBe(true);
    }
  });

  it("resolves setting IDs and legacy hash links to their Studio tab", () => {
    expect(settingsStudioSection("api-keys")).toMatchObject({
      label: "API keys",
      tab: "connections",
    });
    expect(settingsStudioSectionIndex("background-jobs")).toBe(5);
    expect(settingsStudioTabForHash("#api-keys")).toBe("connections");
    expect(settingsStudioTabForHash("#system-status")).toBe("system");
    expect(settingsStudioTabForHash("#unknown")).toBeNull();
  });

  it("renders every settings section expanded inside its Studio tab", () => {
    const componentsRoot = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "components");
    const appRoot = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "app", "settings");
    for (const file of [
      "api-keys-settings.tsx",
      "alias-manager.tsx",
      "update-manager.tsx",
      "transcode-sessions-settings.tsx",
      "background-jobs-settings.tsx",
    ]) {
      expect(readFileSync(path.join(componentsRoot, file), "utf8")).not.toMatch(/\bcollapsible\b/);
    }
    expect(readFileSync(path.join(appRoot, "settings-client.tsx"), "utf8")).not.toMatch(
      /\bcollapsible\b|defaultOpen=/,
    );
  });
});
