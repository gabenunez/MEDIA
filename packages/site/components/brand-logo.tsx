import { MEDIA_BANG_COLOR, MEDIA_WORDMARK_STYLE } from "../../web/lib/media-brand";

export function BrandLogo({
  label,
  className = "brand-logo",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={className}
      style={MEDIA_WORDMARK_STYLE}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      MEDIA<span style={{ color: MEDIA_BANG_COLOR }}>!</span>
    </span>
  );
}
