"use client";

import { useMemo, useState } from "react";
import { Search, Sparkles } from "lucide-react";
import type { ChangelogRelease } from "@/lib/changelog";

export function ChangelogExplorer({ releases }: { releases: ChangelogRelease[] }) {
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(12);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return releases;
    return releases.filter((release) => {
      const haystack = [
        release.version,
        release.date,
        ...release.sections.flatMap((section) => [section.title, ...section.items]),
      ].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [query, releases]);
  const shown = filtered.slice(0, visible);

  return (
    <div className="changelog-explorer">
      <div className="changelog-tools">
        <label className="search-field">
          <Search aria-hidden="true" />
          <span className="sr-only">Search releases</span>
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setVisible(12);
            }}
            placeholder="Search versions or changes..."
          />
        </label>
        <span className="changelog-count">
          {filtered.length} {filtered.length === 1 ? "release" : "releases"}
        </span>
      </div>

      <div className="release-list">
        {shown.map((release, index) => (
          <article className="release-card" key={release.version}>
            <header className="release-header">
              <div>
                <p className="release-kicker">{index === 0 && !query ? "Latest release" : "Release"}</p>
                <h2>v{release.version}</h2>
              </div>
              <time>{release.date}</time>
            </header>
            {release.sections.map((section) => (
              <section className="release-section" key={section.title}>
                <h3>{section.title}</h3>
                <ul>
                  {section.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </section>
            ))}
          </article>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <Sparkles aria-hidden="true" />
          <h2>No matching changes</h2>
          <p>Try a version number, platform, or feature like “player” or “Plex”.</p>
        </div>
      ) : null}

      {visible < filtered.length ? (
        <div className="load-more-wrap">
          <button type="button" className="button button-secondary" onClick={() => setVisible((count) => count + 20)}>
            Show more releases
          </button>
        </div>
      ) : null}
    </div>
  );
}
