import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsProfileEntry } from "./settings-profile-entry";

const state = vi.hoisted(() => ({ profiles: [] as Array<Record<string, unknown>> }));

vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ profiles: state.profiles }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode } & Record<string, unknown>) =>
    createElement("a", { href, ...props }, children),
}));

describe("SettingsProfileEntry", () => {
  beforeEach(() => {
    state.profiles = [];
  });

  it("links to profile setup when no profile exists", () => {
    const html = renderToStaticMarkup(createElement(SettingsProfileEntry));

    expect(html).toContain('href="/profiles/"');
    expect(html).toContain("Profiles");
    expect(html).toContain("Not set up");
    expect(html).toContain("Set up profiles");
  });

  it("replaces profile details with an Edit profile link once configured", () => {
    state.profiles = [{ id: 1, name: "Gabe", avatarPath: "/api/images/profile-avatar-1.webp" }];
    const html = renderToStaticMarkup(createElement(SettingsProfileEntry));

    expect(html).toContain('href="/profiles/"');
    expect(html).toContain("Profiles");
    expect(html).toContain("Edit profile");
    expect(html).not.toContain("Not set up");
    expect(html).not.toContain("Gabe");
    expect(html).not.toContain("profile picture");
    expect(html).not.toContain("<img");
  });
});
