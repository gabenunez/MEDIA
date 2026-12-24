import { describe, expect, it } from "vitest";
import {
  shouldUseHighResolutionArtwork,
  shouldUseTvUhdArtwork,
  shouldUseWebHdArtworkForDisplay,
  tvImageUrl,
  WEB_HD_ARTWORK_MIN_EDGE,
} from "./tv-image";
import { TV_4K_HTML_CLASS } from "./tv-mode-detect";

describe("artwork resolution selection", () => {
  it("uses HD artwork for 4K and high-density web displays", () => {
    expect(WEB_HD_ARTWORK_MIN_EDGE).toBe(3200);
    expect(shouldUseWebHdArtworkForDisplay(3840, 1920, 1)).toBe(true);
    expect(shouldUseWebHdArtworkForDisplay(2560, 1920, 1.5)).toBe(true);
    expect(shouldUseWebHdArtworkForDisplay(1920, 1920, 2)).toBe(true);
    expect(shouldUseWebHdArtworkForDisplay(1920, 1920, 1)).toBe(false);
    expect(shouldUseWebHdArtworkForDisplay(1440, 1440, 2)).toBe(false);
  });

  it("selects the HD poster tier for every 4K TV surface", () => {
    const root = document.documentElement;
    const previousBridge = window.MediaAndroid;
    try {
      root.classList.add(TV_4K_HTML_CLASS);
      expect(shouldUseTvUhdArtwork()).toBe(true);
      expect(shouldUseHighResolutionArtwork()).toBe(true);

      root.classList.remove(TV_4K_HTML_CLASS);
      Object.defineProperty(window, "MediaAndroid", {
        configurable: true,
        value: { hasUhdDisplay: () => true },
      });
      expect(shouldUseHighResolutionArtwork()).toBe(true);
    } finally {
      root.classList.remove(TV_4K_HTML_CLASS);
      if (previousBridge === undefined) {
        delete (window as { MediaAndroid?: typeof window.MediaAndroid }).MediaAndroid;
      } else {
        Object.defineProperty(window, "MediaAndroid", {
          configurable: true,
          value: previousBridge,
        });
      }
    }
  });

  it("requests HD or original artwork when the display policy asks for it", () => {
    expect(tvImageUrl("/api/images/w500_poster.jpg")).toBe("/api/images/w500_poster.jpg");
    expect(tvImageUrl("/api/images/w500_poster.jpg", { hd: true })).toBe(
      "/api/images/w500_poster.jpg?hd=1",
    );
    expect(tvImageUrl("/api/images/w1280_backdrop.jpg", { hd: "original" })).toBe(
      "/api/images/w1280_backdrop.jpg?hd=original",
    );
  });
});
