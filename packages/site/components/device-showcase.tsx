import Image from "next/image";

export function TvShowcase({
  src,
  alt,
  className = "",
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <div className={`tv-device ${className}`}>
      <div className="tv-screen">
        <Image src={src} alt={alt} width={1920} height={1080} priority={priority} sizes="(max-width: 900px) 100vw, 70vw" />
        <div className="screen-shine" aria-hidden="true" />
      </div>
      <div className="tv-stand" aria-hidden="true" />
    </div>
  );
}

export function BrowserShowcase({
  src,
  alt,
  className = "",
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <div className={`browser-device ${className}`}>
      <div className="browser-bar" aria-hidden="true">
        <span /><span /><span />
        <div className="browser-address">localhost:8096</div>
      </div>
      <Image src={src} alt={alt} width={1600} height={1000} priority={priority} sizes="(max-width: 900px) 100vw, 62vw" />
    </div>
  );
}
