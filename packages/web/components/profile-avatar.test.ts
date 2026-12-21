import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

describe("ProfileAvatar", () => {
  it("uses Next Image with optimization for uploaded profile pictures", () => {
    const src = "/api/images/profile-avatar-1-test.webp";
    const html = renderToStaticMarkup(createElement(ProfileAvatar, {
      name: "Gabe",
      color: "cyan",
      src,
      className: "h-14 w-14 text-2xl",
    }));

    expect(html).toContain(src);
    expect(html).toContain('data-optimized="true"');
    expect(html).not.toContain(">G<");
    expect(image.props).toMatchObject({
      src,
      fill: true,
      sizes: "96px",
      quality: 80,
      unoptimized: false,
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
