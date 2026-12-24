import { describe, expect, it, vi } from "vitest";

describe("base path helpers", () => {
  it("prefixes app paths when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/media-app");
    vi.resetModules();
    const { withBasePath, stripBasePath } = await import("./base-path");
    expect(withBasePath("/media/5/")).toBe("/media-app/media/5/");
    expect(withBasePath("/")).toBe("/media-app/");
    expect(stripBasePath("/media-app/media/5/")).toBe("/media/5/");
    expect(stripBasePath("/media-app")).toBe("/");
    vi.unstubAllEnvs();
  });

  it("does not double-prefix already-prefixed paths", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/media-app");
    vi.resetModules();
    const { withBasePath } = await import("./base-path");
    expect(withBasePath("/media-app/api/stream/1")).toBe("/media-app/api/stream/1");
    expect(withBasePath("/media-app/api/subtitles/12?offset=1.5")).toBe(
      "/media-app/api/subtitles/12?offset=1.5",
    );
    expect(withBasePath("/media-app")).toBe("/media-app");
    expect(withBasePath("/media-app/")).toBe("/media-app/");
    vi.unstubAllEnvs();
  });

  it("leaves paths unchanged when no base path is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "");
    vi.stubEnv("MEDIA_PUBLIC_PREFIX", "");
    vi.resetModules();
    const { withBasePath, stripBasePath } = await import("./base-path");
    expect(withBasePath("/media/5/")).toBe("/media/5/");
    expect(stripBasePath("/media-app/media/5/")).toBe("/media-app/media/5/");
    vi.unstubAllEnvs();
  });
});
