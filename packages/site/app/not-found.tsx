import Link from "next/link";

export default function NotFound() {
  return (
    <section className="container not-found">
      <h1>Page not found</h1>
      <p>Check the address or return to the homepage.</p>
      <Link className="button button-primary" href="/">Back to home</Link>
    </section>
  );
}
