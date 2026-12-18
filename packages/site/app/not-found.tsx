import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";

export default function NotFound() {
  return (
    <section className="not-found">
      <div className="not-found-icon"><Compass aria-hidden="true" /></div>
      <p className="eyebrow">404</p>
      <h1>This screen is off the map.</h1>
      <p>The page you were looking for moved or never made it past the credits.</p>
      <Link className="button button-primary" href="/"><ArrowLeft aria-hidden="true" /> Back to MEDIA!</Link>
    </section>
  );
}
