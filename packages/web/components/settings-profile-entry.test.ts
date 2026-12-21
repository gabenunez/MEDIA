import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsProfileEntry } from "./settings-profile-entry";

const state = vi.hoisted(() => ({ profiles: [] as unknown[] }));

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

  it("renders a compact link to profile setup when no profile exists", () => {
    const html = renderToStaticMarkup(createElement(SettingsProfileEntry));

    expect(html).toContain('href="/profiles/"');
    expect(html).toContain("Profiles");
    expect(html).toContain("Not set up");
    expect(html).toContain("Set up profiles");
  });

  it("disappears once profiles are configured", () => {
    state.profiles = [{ id: 1, name: "Gabe" }];

    expect(renderToStaticMarkup(createElement(SettingsProfileEntry))).toBe("");
  });
});
