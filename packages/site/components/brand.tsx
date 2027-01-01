import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="MEDIA! home">
      <BrandLogo />
    </Link>
  );
}
