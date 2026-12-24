import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, revalidate } from "./route";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("GET /api/update-feed", () => {
  it("serves the cached stable and beta releases without exposing GitHub directly", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify([
      {
        tag_name: "v2.0.0-beta.1",
        name: "MEDIA! v2.0.0-beta.1",
        published_at: "2026-12-23T00:00:00Z",
        html_url: "https://github.com/gabenunez/MEDIA/releases/tag/v2.0.0-beta.1",
        body: "- Beta notes",
        prerelease: true,
        draft: false,
      },
      {
        tag_name: "v1.9.0",
        name: "MEDIA! v1.9.0",
        published_at: "2026-12-22T00:00:00Z",
        html_url: "https://github.com/gabenunez/MEDIA/releases/tag/v1.9.0",
        body: "- Stable notes",
        prerelease: false,
        draft: false,
      },
    ]), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await GET();
    const payload = await response.json() as { version: number; releases: Array<Record<string, unknown>> };

    expect(revalidate).toBe(300);
    expect(response.headers.get("cache-control")).toContain("s-maxage=300");
    expect(payload.version).toBe(1);
    expect(payload.releases).toHaveLength(2);
    expect(payload.releases).toEqual(expect.arrayContaining([
      expect.objectContaining({
        tag_name: "v2.0.0-beta.1",
        prerelease: true,
        body: "- Beta notes",
      }),
      expect.objectContaining({
        tag_name: "v1.9.0",
        prerelease: false,
        body: "- Stable notes",
      }),
    ]));
  });
});
