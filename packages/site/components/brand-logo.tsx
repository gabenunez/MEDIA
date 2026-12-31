import Image from "next/image";

export function BrandLogo({
  alt = "",
  className = "brand-logo",
  priority = false,
}: {
  alt?: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/media-logo.svg"
      alt={alt}
      width={744}
      height={170}
      priority={priority}
      unoptimized
      className={className}
    />
  );
}
