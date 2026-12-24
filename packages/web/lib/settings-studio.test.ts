import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SETTINGS_STUDIO_SECTIONS,
  SETTINGS_STUDIO_TABS,
  isSettingsStudioTabId,
  settingsStudioSection,
  settingsStudioSectionIndex,
  settingsStudioTabForHash,
  settingsStudioTabForPath,
  settingsStudioTabPath,
} from "./settings-studio";

describe("Settings Studio navigation", () => {
  it("maps every existing settings section to exactly one Studio tab", () => {
    expect(SETTINGS_STUDIO_TABS.map((tab) => tab.label)).toEqual([
      "Libraries",
      "Playback",
      "Connections",
      "System",
    ]);
    expect(SETTINGS_STUDIO_SECTIONS.map((section) => section.label)).toEqual([
      "Media Libraries",
      "Library Decks",
      "Video encoding",
      "Theme music",
      "Missing download aliases",
      "Background jobs",
      "Playback sessions",
      "API keys",
      "Import from Plex",
      "Reverse proxy",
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
    expect(settingsStudioSection("profiles")).toBeNull();
    expect(settingsStudioSectionIndex("background-jobs")).toBe(5);
    expect(settingsStudioTabForHash("#api-keys")).toBe("connections");
    expect(settingsStudioTabForHash("#system-status")).toBe("system");
    expect(settingsStudioTabForHash("#unknown")).toBeNull();
    expect(settingsStudioTabPath("connections")).toBe("/settings/connections/");
    expect(settingsStudioTabForPath("/settings/playback/")).toBe("playback");
    expect(settingsStudioTabForPath("/media-app/settings/system")).toBe("system");
    expect(settingsStudioTabForPath("/settings/")).toBeNull();
    expect(settingsStudioTabForPath("/settings/unknown/")).toBeNull();
    expect(isSettingsStudioTabId("household")).toBe(false);
    expect(isSettingsStudioTabId("unknown")).toBe(false);
  });

  it("renders every settings section expanded inside its Studio tab", () => {
    const componentsRoot = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "components");
    const appRoot = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "app", "settings");
    for (const file of [
      "api-keys-settings.tsx",
      "alias-manager.tsx",
      "update-manager.tsx",
      "playback-activity-settings.tsx",
      "background-jobs-settings.tsx",
      "theme-music-settings-panel.tsx",
    ]) {
      expect(readFileSync(path.join(componentsRoot, file), "utf8")).not.toMatch(/\bcollapsible\b/);
    }
    expect(readFileSync(path.join(appRoot, "settings-client.tsx"), "utf8")).not.toMatch(
      /\bcollapsible\b|defaultOpen=/,
    );
    for (const tab of SETTINGS_STUDIO_TABS) {
      const page = readFileSync(path.join(appRoot, tab.id, "page.tsx"), "utf8");
      expect(page).toContain(`initialTab="${tab.id}"`);
    }
  });
});
