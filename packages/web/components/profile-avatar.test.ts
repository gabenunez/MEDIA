import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileAvatar } from "./profile-avatar";

const image = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    image.props = props;
    return createElement("img", {
      src: String(props.src),
      alt: String(props.alt ?? ""),
      "data-optimized": String(!props.unoptimized),
    });
  },
}));

beforeEach(() => {
  image.props = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ProfileAvatar", () => {
  it("requests uploaded profile pictures directly without the image optimizer", () => {
    const src = "/api/images/profile-avatar-1-test.webp";
    const html = renderToStaticMarkup(createElement(ProfileAvatar, {
      name: "Gabe",
      color: "cyan",
      src,
      className: "h-14 w-14 text-2xl",
    }));

    expect(html).toContain(src);
    expect(html).toContain('data-optimized="false"');
    expect(html).not.toContain(">G<");
    expect(image.props).toMatchObject({
      src,
      fill: true,
      sizes: "96px",
      quality: 80,
      loading: "eager",
      fetchPriority: "high",
      unoptimized: true,
    });
  });

  it("includes the public prefix on direct profile picture requests", () => {
    vi.stubEnv("MEDIA_PUBLIC_PREFIX", "/media-app");
    const html = renderToStaticMarkup(createElement(ProfileAvatar, {
      name: "Gabe",
      src: "/api/images/profile-avatar-1-test.webp",
    }));

    expect(html).toContain('src="/media-app/api/images/profile-avatar-1-test.webp"');
    expect(html).toContain('data-optimized="false"');
    expect(image.props).toMatchObject({
      src: "/media-app/api/images/profile-avatar-1-test.webp",
      unoptimized: true,
    });
  });

  it("keeps local blob previews on Next Image without optimizer requests", () => {
    renderToStaticMarkup(createElement(ProfileAvatar, {
      name: "Gabe",
      src: "blob:profile-preview",
    }));

    expect(image.props).toMatchObject({
      src: "blob:profile-preview",
      unoptimized: true,
    });
  });

  it("falls back to the colored initial when no picture is set", () => {
    const html = renderToStaticMarkup(createElement(ProfileAvatar, {
      name: "Gabe",
      color: "rose",
    }));

    expect(html).toContain(">G<");
    expect(image.props).toBeNull();
  });
});
