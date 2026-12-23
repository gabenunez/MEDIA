export interface CarouselFitInput {
  /** Full width available to the row, before the row's own padding. */
  availableWidth: number;
  paddingStart: number;
  paddingEnd: number;
  cardWidth: number;
  gap: number;
  itemCount: number;
  /** Resize cards to fill the viewport. When false, clip the row at the last whole card. */
  fitCards: boolean;
}

export interface CarouselFitLayout {
  visibleCount: number;
  rowWidth: number;
  fittedCardWidth: number | null;
}

/**
 * Keep a carousel viewport on a whole-card boundary. Rows can either resize
 * cards to fill the viewport exactly or clip their fractional remainder.
 */
export function carouselFitLayout(input: CarouselFitInput): CarouselFitLayout {
  const availableWidth = Math.max(0, input.availableWidth);
  const paddingStart = Math.max(0, input.paddingStart);
  const paddingEnd = Math.max(0, input.paddingEnd);
  const gap = Math.max(0, input.gap);
  const cardWidth = Math.max(1, input.cardWidth);
  const itemCount = Math.max(1, input.itemCount);
  const innerWidth = Math.max(1, availableWidth - paddingStart - paddingEnd);
  const stride = cardWidth + gap;
  const rawVisible = (innerWidth + gap) / stride;
  const visibleCount = Math.max(
    1,
    Math.floor(rawVisible + (input.fitCards ? 0.5 : 0.05)),
  );

  if (itemCount <= visibleCount) {
    return {
      visibleCount: itemCount,
      rowWidth: availableWidth,
      fittedCardWidth: null,
    };
  }

  if (input.fitCards) {
    const fittedCardWidth = Math.max(
      1,
      (innerWidth - (visibleCount - 1) * gap) / visibleCount,
    );
    return {
      visibleCount,
      rowWidth: Math.min(availableWidth, Math.ceil(paddingStart + innerWidth)),
      fittedCardWidth,
    };
  }

  const cardsSpan = visibleCount * stride - gap;
  const wholeRowWidth = Math.min(
    availableWidth,
    Math.ceil(paddingStart + cardsSpan),
  );
  return {
    visibleCount,
    rowWidth: availableWidth - wholeRowWidth < 0.75 ? availableWidth : wholeRowWidth,
    fittedCardWidth: null,
  };
}

export function carouselPageScrollLeft(input: {
  scrollLeft: number;
  stride: number;
  visibleCount: number;
  itemCount: number;
  maxScroll: number;
  direction: -1 | 1;
}): number {
  if (input.stride <= 0 || input.visibleCount <= 0) return Math.max(0, input.scrollLeft);
  const maxIndex = Math.max(0, input.itemCount - input.visibleCount);
  const currentIndex = Math.max(
    0,
    Math.min(maxIndex, Math.round(input.scrollLeft / input.stride)),
  );
  const nextIndex = Math.max(
    0,
    Math.min(maxIndex, currentIndex + input.direction * input.visibleCount),
  );
  return Math.max(0, Math.min(input.maxScroll, nextIndex * input.stride));
}
