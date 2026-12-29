import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkForUpdates,
  dismissUpdateFailure,
  getCurrentVersion,
  getUpdateProgress,
  isUpdateInProgress,
  normalizeReleaseTag,
  prepareUpdateApply,
  selectLatestRelease,
  DEFAULT_UPDATE_FEED_URL,
  type UpdateRelease,
} from "./updates.js";

const originalFetch = globalThis.fetch;

function release(
  version: string,
  prerelease = false,
  overrides: Partial<UpdateRelease> = {},
): UpdateRelease {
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

describe("getCurrentVersion", () => {
  it("caches the release version across frequent health checks", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-version-cache-"));
    const previousReleaseDir = process.env.MEDIA_RELEASE_DIR;
    delete process.env.MEDIA_RELEASE_DIR;
    try {
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "1.2.3" }));
      expect(getCurrentVersion(dir)).toBe("1.2.3");
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "9.9.9" }));
      expect(getCurrentVersion(dir)).toBe("1.2.3");
    } finally {
      if (previousReleaseDir === undefined) delete process.env.MEDIA_RELEASE_DIR;
      else process.env.MEDIA_RELEASE_DIR = previousReleaseDir;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("checkForUpdates", () => {
  it("respects the beta release preference from the website update feed", async () => {
    const stable = release("99.1.0");
    const beta = release("99.2.0", true);
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ version: 1, releases: [beta, stable] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock;

    const stableOnly = await checkForUpdates(true, { includeBetaReleases: false });
    const withBeta = await checkForUpdates(true, { includeBetaReleases: true });

    expect(fetchMock).toHaveBeenCalledWith(
      DEFAULT_UPDATE_FEED_URL,
      expect.objectContaining({
        headers: expect.objectContaining({ Accept: "application/json" }),
      }),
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

  it("reports an invalid update feed instead of calling GitHub directly", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ releases: "invalid" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const status = await checkForUpdates(true, { includeBetaReleases: true });
    expect(status.updateCheckWarning).toBe("Update feed returned invalid data");
    expect(status.latestVersion).toBeNull();
  });
});

describe("prepareUpdateApply", () => {
  it("rejects when already on the requested release", async () => {
    await expect(prepareUpdateApply("v0.1.70")).rejects.toThrow(
      "You are already on the latest release",
    );
  });
});

describe("persisted update failures", () => {
  it("keeps the detailed failure reason after the updater exits and allows dismissal", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "media-update-failure-"));
    const configDir = path.join(home, ".config", "media-app");
    fs.mkdirSync(configDir, { recursive: true });
    const startedAt = "2026-12-24T00:12:36.319Z";
    const updatedAt = "2026-12-24T00:14:25.448Z";
    fs.writeFileSync(
      path.join(configDir, "update-progress.json"),
      JSON.stringify({
        phase: "failed",
        message: "Update failed: Candidate release did not pass health checks",
        error: "Candidate release did not pass health checks\n\nError [ERR_REQUIRE_ESM]: require() failed",
        releaseTag: "v1.1.1-beta.17",
        startedAt,
        updatedAt,
      }),
    );
    vi.stubEnv("HOME", home);
    try {
      expect(isUpdateInProgress()).toBe(false);
      expect(getUpdateProgress()).toMatchObject({
        phase: "failed",
        releaseTag: "v1.1.1-beta.17",
        error: expect.stringContaining("ERR_REQUIRE_ESM"),
        elapsedMs: 109129,
      });
      expect(dismissUpdateFailure()).toBe(true);
      expect(getUpdateProgress()).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
