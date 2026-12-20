"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import Markdown, { type Components } from "react-markdown";
import type { ChangelogRelease } from "@/lib/changelog";

const pageSize = 12;

const inlineMarkdown: Components = {
  p: ({ children }) => <span>{children}</span>,
};

export function ChangelogExplorer({ releases }: { releases: ChangelogRelease[] }) {
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(pageSize);
  const needle = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!needle) return releases;
    return releases.filter((release) => {
      const haystack = [
        release.version,
        release.date,
        ...release.sections.flatMap((section) => [section.title, ...section.items]),
      ].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [needle, releases]);

  return (
    <div>
      <div className="changelog-tools">
        <label className="search-field">
          <Search aria-hidden="true" />
          <span className="sr-only">Search releases</span>
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setVisible(pageSize);
            }}
            placeholder="Search versions or changes"
          />
        </label>
        <span className="changelog-count" role="status">
          {filtered.length} {filtered.length === 1 ? "release" : "releases"}
        </span>
      </div>

      <div className="release-list" key={needle}>
        {filtered.slice(0, visible).map((release, index) => (
          <details className="disclosure" key={release.version} open={index === 0}>
            <summary>
              <span className="release-version">
                v{release.version}
                {release.isBeta ? <span className="beta-label">Beta</span> : null}
                {release === releases[0] && (
                  <span className="latest-label">{release.isBeta ? "Latest beta" : "Latest"}</span>
                )}
              </span>
              <time dateTime={release.date}>{release.date}</time>
            </summary>
            <div className="disclosure-body prose">
              {release.sections.map((section) => (
                <section className="release-section" key={section.title}>
                  <h2>{section.title}</h2>
                  <ul>
                    {section.items.map((item) => (
                      <li key={item}>
                        <Markdown components={inlineMarkdown}>{item}</Markdown>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </details>
        ))}
      </div>

      {filtered.length === 0 && <p className="empty-state">No releases match your search.</p>}

      {visible < filtered.length && (
        <button type="button" className="button button-secondary load-more" onClick={() => setVisible((count) => count + pageSize)}>
          Show more releases
        </button>
      )}
    </div>
  );
}
