import { afterEach, describe, expect, it, vi } from "vitest";
import { preloadProfileAvatar, resolveProfileAvatarUrl } from "./profile-avatar-cache";

class FakeImage {
  static instances: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false;
  naturalWidth = 0;
  decoding = "auto";
  fetchPriority = "auto";
  private source = "";

  constructor() {
    FakeImage.instances.push(this);
  }

  get src() {
    return this.source;
  }

  set src(value: string) {
    this.source = value;
  }
}

afterEach(() => {
  FakeImage.instances = [];
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("profile avatar cache", () => {
  it("adds the public prefix and keeps absolute previews unchanged", () => {
    vi.stubEnv("MEDIA_PUBLIC_PREFIX", "/media-app");
    expect(resolveProfileAvatarUrl("/api/images/profile-avatar-1.webp"))
      .toBe("/media-app/api/images/profile-avatar-1.webp");
    expect(resolveProfileAvatarUrl("blob:profile-preview")).toBe("blob:profile-preview");
    expect(resolveProfileAvatarUrl(null)).toBeNull();
  });

  it("prepares an avatar once before it replaces the visible icon", async () => {
    vi.stubGlobal("Image", FakeImage);
    const first = preloadProfileAvatar("/api/images/profile-avatar-1.webp");
    const second = preloadProfileAvatar("/api/images/profile-avatar-1.webp");
    expect(FakeImage.instances).toHaveLength(1);
    const image = FakeImage.instances[0]!;
    expect(image.src).toBe("/api/images/profile-avatar-1.webp");
    expect(image.decoding).toBe("sync");
    expect(image.fetchPriority).toBe("high");

    image.complete = true;
    image.naturalWidth = 512;
    image.onload?.();
    await Promise.all([first, second]);
    await preloadProfileAvatar("/api/images/profile-avatar-1.webp");
    expect(FakeImage.instances).toHaveLength(1);
  });

  it("does not block a profile switch when an image fails", async () => {
    vi.stubGlobal("Image", FakeImage);
    const pending = preloadProfileAvatar("/api/images/missing.webp", 50);
    FakeImage.instances[0]!.onerror?.();
    await pending;
    await preloadProfileAvatar("/api/images/missing.webp", 50);
    expect(FakeImage.instances).toHaveLength(2);
  });
});
