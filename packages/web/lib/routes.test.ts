import { describe, expect, it } from "vitest";
import { routes } from "./routes";

describe("routes", () => {
  it("returns paths without the Next.js base path", () => {
    expect(routes.watch("movie", 116, 110)).toBe("/watch/movie/116/?media=110");
    expect(routes.watchFromStart("episode", 42, 110)).toBe(
      "/watch/episode/42/?fromStart=1&media=110",
    );
    expect(routes.login()).toBe("/login/");
    expect(routes.downloads()).toBe("/downloads/");
    expect(routes.profiles()).toBe("/profiles/");
    expect(routes.profilesSwitch()).toBe("/profiles/switch/");
    expect(routes.settings()).toBe("/settings/");
    expect(routes.settingsTab("playback")).toBe("/settings/playback/");
    expect(routes.settingsSection("media-libraries")).toBe(
      "/settings/libraries/#media-libraries",
    );
    expect(routes.settingsSection("system-status")).toBe("/settings/system/#system-status");
    expect(routes.apiKeys()).toBe("/settings/connections/#api-keys");
  });
});
