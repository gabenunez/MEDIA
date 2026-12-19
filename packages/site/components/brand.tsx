import Link from "next/link";

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="MEDIA! home">
      MEDIA<span>!</span>
    </Link>
  );
}
