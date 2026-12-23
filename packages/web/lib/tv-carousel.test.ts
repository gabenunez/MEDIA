import { describe, expect, it } from "vitest";
import { carouselFitLayout, carouselPageScrollLeft } from "./tv-carousel";

describe("carousel whole-card layout", () => {
  it("keeps an exactly filled home shelf at the full viewport width", () => {
    const layout = carouselFitLayout({
      availableWidth: 1216,
      paddingStart: 0,
      paddingEnd: 0,
      cardWidth: 287.125,
      gap: 22.5,
      itemCount: 8,
      fitCards: false,
    });

    expect(layout.visibleCount).toBe(4);
    expect(layout.rowWidth).toBe(1216);
    expect(layout.fittedCardWidth).toBeNull();
  });

  it("clips a fractional home remainder instead of exposing part of the next card", () => {
    const layout = carouselFitLayout({
      availableWidth: 1100,
      paddingStart: 0,
      paddingEnd: 0,
      cardWidth: 240,
      gap: 20,
      itemCount: 8,
      fitCards: false,
    });

    expect(layout.visibleCount).toBe(4);
    expect(layout.rowWidth).toBe(1020);
  });

  it("resizes non-home carousel cards to fill an exact whole-card viewport", () => {
    const landscape = carouselFitLayout({
      availableWidth: 1216,
      paddingStart: 0,
      paddingEnd: 0,
      cardWidth: 304,
      gap: 20,
      itemCount: 7,
      fitCards: true,
    });
    expect(landscape.visibleCount).toBe(4);
    expect(landscape.rowWidth).toBe(1216);
    expect(landscape.fittedCardWidth).toBeCloseTo(289);

    const posters = carouselFitLayout({
      availableWidth: 1216,
      paddingStart: 0,
      paddingEnd: 0,
      cardWidth: 160,
      gap: 20,
      itemCount: 10,
      fitCards: true,
    });
    expect(posters.visibleCount).toBe(7);
    expect(posters.rowWidth).toBe(1216);
    expect(posters.fittedCardWidth).toBeCloseTo(156.571, 2);
  });

  it("leaves a row alone when every card already fits", () => {
    const layout = carouselFitLayout({
      availableWidth: 1216,
      paddingStart: 32,
      paddingEnd: 32,
      cardWidth: 304,
      gap: 16,
      itemCount: 3,
      fitCards: true,
    });

    expect(layout.visibleCount).toBe(3);
    expect(layout.rowWidth).toBe(1216);
    expect(layout.fittedCardWidth).toBeNull();
  });
});

describe("carousel paging", () => {
  it("advances and returns by exact visible-card pages", () => {
    const stride = 309.625;
    const maxScroll = stride * 4;
    const forward = carouselPageScrollLeft({
      scrollLeft: 0,
      stride,
      visibleCount: 4,
      itemCount: 8,
      maxScroll,
      direction: 1,
    });
    expect(forward).toBe(maxScroll);

    expect(carouselPageScrollLeft({
      scrollLeft: forward,
      stride,
      visibleCount: 4,
      itemCount: 8,
      maxScroll,
      direction: -1,
    })).toBe(0);
  });

  it("clamps the final page to whole remaining cards", () => {
    const stride = 309.625;
    const maxScroll = stride * 2;
    expect(carouselPageScrollLeft({
      scrollLeft: 0,
      stride,
      visibleCount: 4,
      itemCount: 6,
      maxScroll,
      direction: 1,
    })).toBe(maxScroll);
  });
});
