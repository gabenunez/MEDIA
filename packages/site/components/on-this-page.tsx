export function OnThisPage({ links }: { links: readonly { id: string; label: string }[] }) {
  return (
    <nav className="page-index" aria-label="On this page">
      <p>On this page</p>
      <ul>
        {links.map(({ id, label }) => (
          <li key={id}><a href={`#${id}`}>{label}</a></li>
        ))}
      </ul>
    </nav>
  );
}
