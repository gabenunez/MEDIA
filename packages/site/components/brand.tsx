import Link from "next/link";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className={compact ? "brand brand-compact" : "brand"} aria-label="MEDIA! home">
      <span className="brand-word">MEDIA</span>
      <span className="brand-bang">!</span>
    </Link>
  );
}
