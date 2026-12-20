import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkForUpdates,
  normalizeReleaseTag,
  prepareUpdateApply,
  selectLatestRelease,
  type GitHubRelease,
} from "./updates.js";

const originalFetch = globalThis.fetch;

function release(
  version: string,
  prerelease = false,
  overrides: Partial<GitHubRelease> = {},
): GitHubRelease {
  return {
    tag_name: `v${version}`,
    name: `MEDIA! v${version}`,
    html_url: `https://github.com/gabenunez/MEDIA/releases/tag/v${version}`,
    body: "",
    published_at: "2026-12-20T12:00:00Z",
    draft: false,
    prerelease,
    ...overrides,
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("normalizeReleaseTag", () => {
  it("accepts stable and prerelease tags with or without a v prefix", () => {
    expect(normalizeReleaseTag("v1.0.0")).toBe("v1.0.0");
    expect(normalizeReleaseTag("1.0.0")).toBe("v1.0.0");
    expect(normalizeReleaseTag("1.0.2-beta.1")).toBe("v1.0.2-beta.1");
  });

  it("rejects invalid tags", () => {
    expect(() => normalizeReleaseTag("latest")).toThrow("Invalid release tag");
  });
});

describe("selectLatestRelease", () => {
  it("uses only stable releases by default", () => {
    const stable = release("1.2.0");
    const selected = selectLatestRelease([
      release("2.0.0", true),
      release("1.3.0", false, { draft: true }),
      release("1.1.0"),
      stable,
    ]);

    expect(selected).toBe(stable);
  });

  it("includes prereleases when beta releases are enabled", () => {
    const beta = release("1.0.2-beta.2", true);
    const selected = selectLatestRelease([
      release("1.0.1"),
      release("1.0.2-beta.1", true),
      release("1.0.3-beta.1", false, { draft: true }),
      beta,
      release("1.0.0"),
    ], true);

    expect(selected).toBe(beta);
  });

  it("prefers a stable release over its older prerelease", () => {
    const stable = release("1.0.2");
    expect(selectLatestRelease([
      release("1.0.2-beta.2", true),
      stable,
    ], true)).toBe(stable);
  });

  it("ignores non-semver tags", () => {
    expect(selectLatestRelease([release("nightly")], true)).toBeNull();
  });
});

describe("checkForUpdates", () => {
  it("respects the beta release preference when checking GitHub", async () => {
    const stable = release("99.1.0");
    const beta = release("99.2.0", true);
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify([beta, stable]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock;

    const stableOnly = await checkForUpdates(true, { includeBetaReleases: false });
    const withBeta = await checkForUpdates(true, { includeBetaReleases: true });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/repos/gabenunez/MEDIA/releases?per_page=100",
      expect.anything(),
    );
    expect(stableOnly).toMatchObject({
      latestVersion: "99.1.0",
      latestIsPrerelease: false,
      includeBetaReleases: false,
    });
    expect(withBeta).toMatchObject({
      latestVersion: "99.2.0",
      latestIsPrerelease: true,
      includeBetaReleases: true,
    });
  });
});

describe("prepareUpdateApply", () => {
  it("rejects when already on the requested release", async () => {
    await expect(prepareUpdateApply("v0.1.70")).rejects.toThrow(
      "You are already on the latest release",
    );
  });
});
