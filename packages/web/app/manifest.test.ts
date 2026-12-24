import { afterEach, describe, expect, it, vi } from "vitest";

describe("web app manifest", () => {
  it("keeps root paths when no public prefix is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "");
    vi.stubEnv("MEDIA_PUBLIC_PREFIX", "");
    vi.resetModules();
    const { default: manifest } = await import("./manifest");
    const result = manifest();
    expect(result.start_url).toBe("/");
    expect(result.scope).toBe("/");
    expect(result.id).toBe("/");
    expect(result.icons?.[0]?.src).toBe("/icons/icon-192.png");
    vi.unstubAllEnvs();
  });

  it("prefixes start_url, scope, and icons under /media-app", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/media-app");
    vi.resetModules();
    const { default: manifest } = await import("./manifest");
    const result = manifest();
    expect(result.start_url).toBe("/media-app/");
    expect(result.scope).toBe("/media-app/");
    expect(result.id).toBe("/media-app/");
    expect(result.icons?.map((icon) => icon.src)).toEqual([
      "/media-app/icons/icon-192.png",
      "/media-app/icons/icon-512.png",
      "/media-app/icons/icon-512-maskable.png",
    ]);
    vi.unstubAllEnvs();
  });
});


describe("Apple touch icon path", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefixes the touch icon under the configured public path", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/reel");
    vi.resetModules();
    const { appleTouchIconPath } = await import("@/lib/metadata-icons");
    expect(appleTouchIconPath()).toBe("/reel/icons/icon-192.png");
  });
});
