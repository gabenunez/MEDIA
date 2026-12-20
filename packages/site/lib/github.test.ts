import { afterEach, describe, expect, it, vi } from "vitest";
import { getLatestRelease } from "./github";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("getLatestRelease", () => {
  it("includes pre-releases and preserves the beta flag", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            tag_name: "v0.1.409",
            name: "MEDIA! v0.1.409",
            published_at: "2026-12-20T00:00:00Z",
            html_url: "https://github.com/gabenunez/MEDIA/releases/tag/v0.1.409",
            body: "- **Release** — TV usability and theme music",
            prerelease: true,
            draft: false,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchMock;

    const release = await getLatestRelease();

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/repos/gabenunez/MEDIA/releases?per_page=1",
      expect.any(Object),
    );
    expect(release).toMatchObject({
      tag: "v0.1.409",
      version: "0.1.409",
      isPrerelease: true,
      source: "github",
      highlight: "Release — TV usability and theme music",
    });
  });

  it("falls back to the checked-in changelog when GitHub is unavailable", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));

    const release = await getLatestRelease();

    expect(release?.source).toBe("changelog");
    expect(release?.isPrerelease).toBe(false);
  });
});
