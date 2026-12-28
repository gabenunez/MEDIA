"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, Search, X } from "lucide-react";
import {
  api,
  type SubtitleMatchConfidence,
  type SubtitleSearchResult,
  type SubtitleTimingAssessment,
  type SubtitleTrack,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { TvWatchSideSheet } from "@/components/tv/tv-watch-settings-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { focusFirstWatchMenuItem, focusTvItem } from "@/lib/tv-focus";

const MATCH_LABELS: Record<SubtitleMatchConfidence, string> = {
  exact: "Exact file match",
  strong: "Strong match",
  possible: "Possible match",
  unverified: "Unverified",
  mismatch: "Frame rate differs",
};

const MATCH_BADGE_CLASSES: Record<SubtitleMatchConfidence, string> = {
  exact: "border-accent/40 bg-accent/15 text-accent",
  strong: "border-primary/40 bg-primary/15 text-primary",
  possible: "border-amber-300/35 bg-amber-300/10 text-amber-200",
  unverified: "border-white/10 bg-white/[0.06] text-muted-foreground",
  mismatch: "border-red-400/35 bg-red-400/10 text-red-300",
};

function subtitleResultKey(result: SubtitleSearchResult) {
  return `${result.provider ?? "opensubtitles"}:${result.id}:${result.fileId}`;
}

function subtitleResultMeta(result: SubtitleSearchResult) {
  const parts = [
    result.sourceLabel ||
      (result.provider === "wyzie" ? "Wyzie" : "OpenSubtitles"),
    result.hearingImpaired ? "HI" : null,
    result.uploader || null,
  ].filter(Boolean);
  return parts.join(" · ");
}

function normalizedMatchConfidence(result: SubtitleSearchResult): SubtitleMatchConfidence {
  return result.matchConfidence in MATCH_LABELS ? result.matchConfidence : "unverified";
}

function isRecommendedMatch(result: SubtitleSearchResult) {
  const confidence = normalizedMatchConfidence(result);
  return confidence === "exact" || confidence === "strong";
}

function formatTimingSpan(milliseconds: number) {
  const totalSeconds = Math.max(1, Math.round(Math.abs(milliseconds) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
  if (minutes > 0) return `${minutes} min`;
  return `${seconds} sec`;
}

/** Only gross runtime differences produce a notice; small offsets need manual sync. */
function subtitleTimingNotice(timing: SubtitleTimingAssessment): string | null {
  if (timing.differenceMs === null) return null;
  const span = formatTimingSpan(timing.differenceMs);
  if (timing.verdict === "ends-early") {
    return `Timing check: the subtitle ends about ${span} before the video. It may be for a different cut or episode. It is selected — try another result, or close this window to keep it.`;
  }
  if (timing.verdict === "ends-late") {
    return `Timing check: the subtitle runs about ${span} past the end of the video. It may be for a different frame rate or cut. It is selected — try another result, or close this window to keep it.`;
  }
  return null;
}

function SubtitleMatchBadge({ confidence }: { confidence: SubtitleMatchConfidence }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none",
        MATCH_BADGE_CLASSES[confidence],
      )}
    >
      {MATCH_LABELS[confidence]}
    </span>
  );
}

function SubtitleResultDetails({
  result,
  tv = false,
}: {
  result: SubtitleSearchResult;
  tv?: boolean;
}) {
  const reasons = result.matchReasons ?? [];
  const confidence = normalizedMatchConfidence(result);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className={cn("font-semibold text-white", tv ? "text-base" : "text-sm")}>
          {result.language.toUpperCase()}
        </p>
        <SubtitleMatchBadge confidence={confidence} />
      </div>
      <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{result.release}</p>
      {reasons.length > 0 && (
        <p
          className={cn(
            "mt-1 text-xs leading-snug",
            confidence === "mismatch"
              ? "text-red-300"
              : confidence === "exact" || confidence === "strong"
                ? tv
                  ? "text-white/75"
                  : "text-foreground/75"
                : tv
                  ? "text-white/55"
                  : "text-muted-foreground",
          )}
        >
          {reasons.join(" · ")}
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">{subtitleResultMeta(result)}</p>
    </>
  );
}

interface SubtitleSearchDialogProps {
  open: boolean;
  onClose: () => void;
  fileId: number;
  type: "movie" | "episode";
  opensubtitlesConfigured: boolean;
  wyzieConfigured: boolean;
  onDownloaded: (track: SubtitleTrack) => void;
  tv?: boolean;
}

export function SubtitleSearchDialog({
  open,
  onClose,
  fileId,
  type,
  opensubtitlesConfigured,
  wyzieConfigured,
  onDownloaded,
  tv = false,
}: SubtitleSearchDialogProps) {
  const [languages, setLanguages] = useState("en");
  const [results, setResults] = useState<SubtitleSearchResult[]>([]);
  const [contextTitle, setContextTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [timingNotice, setTimingNotice] = useState<SubtitleTimingAssessment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const firstResultRef = useRef<HTMLButtonElement>(null);
  const onlineSearchConfigured = opensubtitlesConfigured || wyzieConfigured;
  const sourceSummary = [
    opensubtitlesConfigured ? "OpenSubtitles" : null,
    wyzieConfigured ? "Wyzie" : null,
  ]
    .filter(Boolean)
    .join(" + ");

  useEffect(() => {
    if (!open) {
      setResults([]);
      setTimingNotice(null);
      setError(null);
    }
  }, [open]);

  const runSearch = async () => {
    setLoading(true);
    setTimingNotice(null);
    setError(null);
    try {
      const data = await api.searchSubtitles(fileId, type, languages);
      setResults(data.results);
      setContextTitle(
        data.context.seasonNumber !== undefined
          ? `${data.context.title} S${data.context.seasonNumber}E${data.context.episodeNumber}`
          : data.context.title,
      );
      if (!data.results.length) {
        setError("No subtitles found. Try another language code (e.g. en, es, fr).");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && onlineSearchConfigured) {
      runSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onlineSearchConfigured]);

  useEffect(() => {
    if (!open || !tv) return;

    requestAnimationFrame(() => {
      if (results.length > 0 && firstResultRef.current) {
        focusTvItem(firstResultRef.current);
        return;
      }
      if (!focusFirstWatchMenuItem()) {
        if (closeButtonRef.current) focusTvItem(closeButtonRef.current);
      }
    });
  }, [open, tv, onlineSearchConfigured, results.length, loading]);

  const handleDownload = async (result: SubtitleSearchResult) => {
    const key = subtitleResultKey(result);
    setDownloadingId(key);
    setTimingNotice(null);
    setError(null);
    try {
      const provider = result.provider ?? "opensubtitles";
      const { track, timing } = await api.downloadSubtitle({
        fileId,
        type,
        provider,
        downloadToken: result.downloadToken,
      });
      onDownloaded(track);
      if (timing && subtitleTimingNotice(timing)) {
        // Keep the picker open so a gross runtime mismatch is visible while
        // the user can still choose another result right away.
        setTimingNotice(timing);
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setDownloadingId(null);
    }
  };

  if (!open) return null;

  const recommendedResults = results.filter(isRecommendedMatch);
  const otherResults = results.filter((result) => !isRecommendedMatch(result));
  const firstVisibleResult = recommendedResults[0] ?? otherResults[0] ?? null;
  const timingMessage = timingNotice ? subtitleTimingNotice(timingNotice) : null;

  if (tv) {
    return (
      <TvWatchSideSheet className="tv-subtitle-search-sheet">
        <aside data-tv-watch-menu="" className="flex h-full min-h-0 flex-col">
          <div
            data-tv-row=""
            data-tv-watch-menu-header=""
            className="tv-subtitle-search-header flex shrink-0 items-start justify-between gap-4 border-b border-white/10 px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold text-white">Search subtitles</h3>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                {contextTitle || sourceSummary || "Online subtitles"}
              </p>
            </div>
            <TvFocusButton
              ref={closeButtonRef}
              variant="nav"
              onClick={onClose}
              aria-label="Close"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white"
            >
              <X className="h-5 w-5" />
            </TvFocusButton>
          </div>

          {!onlineSearchConfigured ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
              <p>Add a free OpenSubtitles or Wyzie API key in Settings to search online subtitles.</p>
              <p>OpenSubtitles: opensubtitles.com → API consumers. Wyzie: store.wyzie.io/redeem.</p>
            </div>
          ) : (
            <>
              <div
                data-tv-row=""
                data-tv-content-row=""
                className="tv-subtitle-search-controls flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3"
              >
                <Input
                  value={languages}
                  onChange={(e) => setLanguages(e.target.value)}
                  placeholder="Languages (en, es, fr)"
                  className="max-w-xs bg-muted/40 text-base text-white"
                />
                <TvFocusButton
                  ref={searchButtonRef}
                  onClick={runSearch}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Search
                </TvFocusButton>
              </div>

              {timingMessage && (
                <div
                  role="alert"
                  className="shrink-0 border-b border-amber-300/25 bg-amber-300/10 px-4 py-3 text-sm leading-snug text-amber-100"
                >
                  {timingMessage}
                </div>
              )}

              <div
                data-tv-row=""
                data-tv-content-row=""
                data-tv-vertical=""
                data-tv-scroll-viewport=""
                data-tv-whole-list=""
                className="tv-subtitle-search-results min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3"
              >
                {loading ? (
                  <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                    Searching subtitles...
                  </p>
                ) : results.length ? (
                  <div>
                    {recommendedResults.length > 0 && (
                      <section aria-label="Recommended subtitle matches">
                        <h4 className="px-1 pb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-primary">
                          Recommended for this video
                        </h4>
                        {recommendedResults.map((result) => {
                          const key = subtitleResultKey(result);
                          return (
                            <TvFocusButton
                              key={key}
                              ref={result === firstVisibleResult ? firstResultRef : undefined}
                              variant="card"
                              disabled={downloadingId === key}
                              onClick={() => handleDownload(result)}
                              className="tv-subtitle-search-result mb-1.5 flex w-full items-start gap-3 rounded-xl px-4 py-3 text-left"
                            >
                              <div className="min-w-0 flex-1">
                                <SubtitleResultDetails result={result} tv />
                              </div>
                              {downloadingId === key ? (
                                <Loader2 className="mt-1 h-5 w-5 shrink-0 animate-spin text-primary" />
                              ) : (
                                <Download className="mt-1 h-5 w-5 shrink-0 text-primary" />
                              )}
                            </TvFocusButton>
                          );
                        })}
                      </section>
                    )}

                    {otherResults.length > 0 && (
                      <section
                        aria-label="Other subtitle results"
                        className={cn(recommendedResults.length > 0 && "mt-3 border-t border-white/10 pt-3")}
                      >
                        <h4
                          className={cn(
                            "px-1 pb-1.5 text-xs font-semibold uppercase tracking-[0.08em]",
                            recommendedResults.length > 0 ? "text-white/55" : "text-amber-200",
                          )}
                        >
                          {recommendedResults.length > 0 ? "Other results" : "No strong match found"}
                        </h4>
                        {recommendedResults.length === 0 && (
                          <p className="px-1 pb-2.5 text-sm leading-snug text-white/60">
                            None of these subtitles share this video&apos;s release name or enough
                            technical details to predict sync. You can still try one and adjust its
                            timing during playback.
                          </p>
                        )}
                        {otherResults.map((result) => {
                          const key = subtitleResultKey(result);
                          return (
                            <TvFocusButton
                              key={key}
                              ref={result === firstVisibleResult ? firstResultRef : undefined}
                              variant="card"
                              disabled={downloadingId === key}
                              onClick={() => handleDownload(result)}
                              className="tv-subtitle-search-result mb-1.5 flex w-full items-start gap-3 rounded-xl px-4 py-3 text-left"
                            >
                              <div className="min-w-0 flex-1">
                                <SubtitleResultDetails result={result} tv />
                              </div>
                              {downloadingId === key ? (
                                <Loader2 className="mt-1 h-5 w-5 shrink-0 animate-spin text-primary" />
                              ) : (
                                <Download className="mt-1 h-5 w-5 shrink-0 text-primary" />
                              )}
                            </TvFocusButton>
                          );
                        })}
                      </section>
                    )}
                  </div>
                ) : (
                  <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                    {error ?? "No results yet"}
                  </p>
                )}
              </div>

              {error && results.length > 0 && (
                <p className="shrink-0 border-t border-white/10 px-4 py-3 text-sm text-red-400">
                  {error}
                </p>
              )}
            </>
          )}
        </aside>
      </TvWatchSideSheet>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="media-dialog flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
          <div>
            <h3 className="text-lg font-semibold">Search subtitles</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {contextTitle || sourceSummary || "Online subtitles"}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {!onlineSearchConfigured ? (
          <div className="space-y-3 px-5 py-8 text-center text-sm text-muted-foreground">
            <p>Add a free OpenSubtitles or Wyzie API key in Settings to search online subtitles.</p>
            <p>
              OpenSubtitles:{" "}
              <a
                href="https://www.opensubtitles.com/en/consumers"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:text-accent"
              >
                API consumers
              </a>
              . Wyzie:{" "}
              <a
                href="https://store.wyzie.io/redeem"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:text-accent"
              >
                store.wyzie.io/redeem
              </a>
              .
            </p>
          </div>
        ) : (
          <>
            <div className="mx-5 mb-2 flex flex-wrap gap-2 rounded-xl bg-muted/30 p-3">
              <Input
                value={languages}
                onChange={(e) => setLanguages(e.target.value)}
                placeholder="Languages (en, es, fr)"
                className="max-w-xs"
              />
              <Button onClick={runSearch} disabled={loading}>
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Search
              </Button>
            </div>

            {timingMessage && (
              <div
                role="alert"
                className="mx-5 mb-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm leading-snug text-amber-100"
              >
                {timingMessage}
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
              {loading ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  Searching subtitles...
                </p>
              ) : results.length ? (
                <div>
                  {recommendedResults.length > 0 && (
                    <section aria-label="Recommended subtitle matches">
                      <h4 className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">
                        Recommended for this video
                      </h4>
                      {recommendedResults.map((result) => {
                        const key = subtitleResultKey(result);
                        return (
                          <div
                            key={key}
                            className="flex items-start gap-3 rounded-xl px-3 py-3 hover:bg-muted/60"
                          >
                            <div className="min-w-0 flex-1">
                              <SubtitleResultDetails result={result} />
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={downloadingId === key}
                              onClick={() => handleDownload(result)}
                            >
                              {downloadingId === key ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Download className="h-4 w-4" />
                              )}
                              Use
                            </Button>
                          </div>
                        );
                      })}
                    </section>
                  )}

                  {otherResults.length > 0 && (
                    <section
                      aria-label="Other subtitle results"
                      className={cn(
                        recommendedResults.length > 0 && "mt-3 border-t border-border/60 pt-2",
                      )}
                    >
                      <h4
                        className={cn(
                          "px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]",
                          recommendedResults.length > 0 ? "text-muted-foreground" : "text-amber-200",
                        )}
                      >
                        {recommendedResults.length > 0 ? "Other results" : "No strong match found"}
                      </h4>
                      {recommendedResults.length === 0 && (
                        <p className="px-3 pb-2 text-xs leading-relaxed text-muted-foreground">
                          None of these subtitles share this video&apos;s release name or enough
                          technical details to predict sync. You can still try one and adjust its
                          timing during playback.
                        </p>
                      )}
                      {otherResults.map((result) => {
                        const key = subtitleResultKey(result);
                        return (
                          <div
                            key={key}
                            className="flex items-start gap-3 rounded-xl px-3 py-3 hover:bg-muted/60"
                          >
                            <div className="min-w-0 flex-1">
                              <SubtitleResultDetails result={result} />
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={downloadingId === key}
                              onClick={() => handleDownload(result)}
                            >
                              {downloadingId === key ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Download className="h-4 w-4" />
                              )}
                              Use
                            </Button>
                          </div>
                        );
                      })}
                    </section>
                  )}
                </div>
              ) : (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {error ?? "No results yet"}
                </p>
              )}
            </div>

            {error && results.length > 0 && (
              <p className={cn("mx-5 mb-4 rounded-xl bg-red-400/10 px-4 py-3 text-sm text-red-300")}>
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
