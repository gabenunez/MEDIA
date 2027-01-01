export const MEDIA_BRAND_CYAN = "#2fffe5";
export const MEDIA_BANG_COLOR = "#D9FF5C";

/** The in-app wordmark, also used by the public website. */
export const MEDIA_WORDMARK_STYLE = {
  color: `var(--media-brand-cyan, ${MEDIA_BRAND_CYAN})`,
  fontFamily: "system-ui, sans-serif",
  fontWeight: 900,
  letterSpacing: "-0.055em",
  lineHeight: 1,
  whiteSpace: "nowrap",
} as const;
