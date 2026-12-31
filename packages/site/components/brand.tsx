import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";

export function Brand({ priority = false }: { priority?: boolean }) {
  return (
    <Link href="/" className="brand" aria-label="MEDIA! home">
      <BrandLogo priority={priority} />
    </Link>
  );
}
