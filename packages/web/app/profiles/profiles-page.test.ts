import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

function read(relativePath: string) {
  return readFileSync(path.join(webRoot, relativePath), "utf8");
}

describe("standalone profiles page", () => {
  it("renders profile management outside settings", () => {
    const profilesPage = read("app/profiles/client.tsx");
    const settings = read("app/settings/settings-client.tsx");

    expect(profilesPage).toContain("ProfileManager");
    expect(profilesPage).toContain("routes.profilesSwitch()");
    expect(settings).not.toContain("ProfileManager");
  });

  it("routes profile management and switching to their own pages", () => {
    const navbar = read("components/navbar.tsx");
    const chooser = read("components/profile-chooser.tsx");

    expect(navbar).toContain("href={routes.profiles()}");
    expect(navbar).not.toContain("routes.settings()}#profiles");
    expect(chooser).not.toContain("routes.settings()}#profiles");
    expect(chooser).toContain("router.push(routes.profiles())");
  });
});
