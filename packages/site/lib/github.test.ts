import { afterEach, describe, expect, it, vi } from "vitest";
import { getChangelogReleases } from "./changelog";
import { getLatestReleases } from "./github";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function releasePayload(overrides: Record<string, unknown>) {
  return {
    name: "MEDIA! release",
    published_at: "2026-12-20T00:00:00Z",
    body: "- **Release** — highlights",
    draft: false,
    ...overrides,
  };
}

describe("getLatestReleases", () => {
  it("returns the newest stable and newest beta separately", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          releasePayload({
            tag_name: "v1.0.1",
            name: "MEDIA! v1.0.1",
            html_url: "https://github.com/gabenunez/MEDIA/releases/tag/v1.0.1",
            body: "- **Direct downloads** — save originals",
            prerelease: true,
          }),
          releasePayload({
            tag_name: "v1.0.0",
            name: "MEDIA! v1.0.0",
            html_url: "https://github.com/gabenunez/MEDIA/releases/tag/v1.0.0",
            body: "- **First stable release** — ready for everyday use",
            prerelease: false,
          }),
          releasePayload({
            tag_name: "v0.1.409",
            name: "MEDIA! v0.1.409",
            html_url: "https://github.com/gabenunez/MEDIA/releases/tag/v0.1.409",
            prerelease: true,
          }),
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchMock;

    const releases = await getLatestReleases();

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/repos/gabenunez/MEDIA/releases?per_page=100",
      expect.objectContaining({ next: { revalidate: 300 } }),
    );
    expect(releases.stable).toMatchObject({
      tag: "v1.0.0",
      version: "1.0.0",
      isPrerelease: false,
      source: "github",
      highlight: "First stable release — ready for everyday use",
      notes: "- **First stable release** — ready for everyday use",
    });
    expect(releases.beta).toMatchObject({
      tag: "v1.0.1",
      version: "1.0.1",
      isPrerelease: true,
      source: "github",
      highlight: "Direct downloads — save originals",
    });
  });

  it("falls back to both channels in the checked-in changelog when GitHub is unavailable", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));

    const releases = await getLatestReleases();
    const changelog = getChangelogReleases();
    const expectedStable = changelog.find((release) => !release.version.includes("-"));
    const expectedBeta = changelog.find((release) => release.version.includes("-"));
    expect(expectedStable).toBeDefined();
    expect(expectedBeta).toBeDefined();

    expect(releases.stable).toMatchObject({
      tag: `v${expectedStable!.version}`,
      isPrerelease: false,
      source: "changelog",
    });
    expect(releases.beta).toMatchObject({
      tag: `v${expectedBeta!.version}`,
      isPrerelease: true,
      source: "changelog",
    });
  });
});
