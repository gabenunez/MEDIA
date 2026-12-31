"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, Download, Languages, Loader2, Search, X } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { focusFirstWatchMenuItem, focusTvItem } from "@/lib/tv-focus";
import {
  PROFILE_LANGUAGE_OPTIONS,
  normalizeLanguageCode,
  type ProfileLanguageCode,
} from "@media-app/shared";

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

function SubtitleLanguageSelect({
  value,
  onChange,
}: {
  value: ProfileLanguageCode;
  onChange: (next: ProfileLanguageCode) => void;
}) {
  return (
    <label className="relative block min-w-0 flex-1 sm:max-w-xs">
      <span className="sr-only">Subtitle language</span>
      <Languages
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <select
        aria-label="Subtitle language"
        value={value}
        onChange={(event) => onChange(event.target.value as ProfileLanguageCode)}
        className="h-11 w-full appearance-none rounded-xl bg-background/65 pl-10 pr-9 text-base font-semibold text-foreground outline-none ring-1 ring-border/60 focus:ring-2 focus:ring-primary/60 sm:h-10 sm:text-sm"
      >
        {PROFILE_LANGUAGE_OPTIONS.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
    </label>
  );
}

function TvSubtitleLanguageButton({
  value,
  open,
  onToggle,
  buttonRef,
}: {
  value: ProfileLanguageCode;
  open: boolean;
  onToggle: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const selected = PROFILE_LANGUAGE_OPTIONS.find((language) => language.code === value);
  return (
    <button
      ref={buttonRef}
      type="button"
      data-tv-item=""
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={`Subtitle language: ${selected?.name ?? value}`}
      onClick={onToggle}
      className={cn(
        "tv-focus-chip tv-subtitle-language-trigger flex h-11 min-w-0 max-w-[15rem] flex-1 items-center gap-2 rounded-xl border-2 border-transparent px-3 text-left text-base font-semibold text-white outline-none",
        open ? "bg-white/10" : "bg-muted/40",
      )}
    >
      <Languages className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{selected?.name ?? value}</span>
      <ChevronDown
        className={cn(
          "h-4 w-4 shrink-0 text-white/65 transition-transform",
          open && "rotate-180",
        )}
        aria-hidden="true"
      />
    </button>
  );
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
  defaultLanguage?: string | null;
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
  defaultLanguage,
  onDownloaded,
  tv = false,
}: SubtitleSearchDialogProps) {
  const profileLanguage = normalizeLanguageCode(defaultLanguage) ?? "en";
  const [language, setLanguage] = useState<ProfileLanguageCode>(profileLanguage);
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  const [results, setResults] = useState<SubtitleSearchResult[]>([]);
  const [contextTitle, setContextTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [timingNotice, setTimingNotice] = useState<SubtitleTimingAssessment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const languageButtonRef = useRef<HTMLButtonElement>(null);
  const languagePickerRef = useRef<HTMLDivElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const firstResultRef = useRef<HTMLButtonElement>(null);
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const searchGenerationRef = useRef(0);
  const onlineSearchConfigured = opensubtitlesConfigured || wyzieConfigured;
  const sourceSummary = [
    opensubtitlesConfigured ? "OpenSubtitles" : null,
    wyzieConfigured ? "Wyzie" : null,
  ]
    .filter(Boolean)
    .join(" + ");

  useEffect(() => {
    if (!open) {
      searchGenerationRef.current += 1;
      setLoading(false);
      setResults([]);
      setLanguagePickerOpen(false);
      setTimingNotice(null);
      setError(null);
    }
  }, [open]);

  const runSearch = async (requestedLanguage = language) => {
    const generation = ++searchGenerationRef.current;
    setLoading(true);
    setTimingNotice(null);
    setError(null);
    if (resultsScrollRef.current) resultsScrollRef.current.scrollTop = 0;
    try {
      const data = await api.searchSubtitles(fileId, type, requestedLanguage);
      if (generation !== searchGenerationRef.current) return;
      const requestedCode = normalizeLanguageCode(requestedLanguage);
      const nextResults = (Array.isArray(data.results) ? data.results : []).filter(
        (result) => requestedCode === null ||
          normalizeLanguageCode(result.language) === requestedCode,
      );
      setResults(nextResults);
      if (data.context) {
        setContextTitle(
          data.context.seasonNumber !== undefined
            ? `${data.context.title} S${data.context.seasonNumber}E${data.context.episodeNumber}`
            : data.context.title,
        );
      }
      if (!nextResults.length) {
        setError("No subtitles found for that language. Try another language.");
      }
    } catch (err) {
      if (generation !== searchGenerationRef.current) return;
      setError(err instanceof Error ? err.message : "Search failed");
      setResults([]);
    } finally {
      if (generation === searchGenerationRef.current) setLoading(false);
    }
  };

  const chooseLanguage = (next: ProfileLanguageCode) => {
    setLanguage(next);
    setLanguagePickerOpen(false);
    setResults([]);
    setTimingNotice(null);
    setError(null);
    if (onlineSearchConfigured) void runSearch(next);
  };

  useEffect(() => {
    if (!open) return;
    setLanguagePickerOpen(false);
    setLanguage(profileLanguage);
    if (onlineSearchConfigured) {
      void runSearch(profileLanguage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onlineSearchConfigured, profileLanguage]);

  useEffect(() => {
    if (!open || !tv) return;

    requestAnimationFrame(() => {
      if (languagePickerOpen) {
        const selected = languagePickerRef.current?.querySelector<HTMLElement>(
          "[data-tv-item][data-tv-selected]",
        ) ?? languagePickerRef.current?.querySelector<HTMLElement>("[data-tv-item]");
        if (selected) {
          focusTvItem(selected);
          return;
        }
      }
      if (loading && languageButtonRef.current) {
        focusTvItem(languageButtonRef.current);
        return;
      }
      if (results.length > 0 && firstResultRef.current) {
        if (resultsScrollRef.current) resultsScrollRef.current.scrollTop = 0;
        focusTvItem(firstResultRef.current);
        return;
      }
      if (!focusFirstWatchMenuItem()) {
        if (closeButtonRef.current) focusTvItem(closeButtonRef.current);
      }
    });
  }, [open, tv, onlineSearchConfigured, results, loading, languagePickerOpen]);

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

  const hasRecommendedResults = results.some(isRecommendedMatch);
  const resultsHeading = hasRecommendedResults
    ? `${results.length} subtitle ${results.length === 1 ? "result" : "results"}`
    : `No strong match found · ${results.length} ${results.length === 1 ? "option" : "options"} available`;
  const timingMessage = timingNotice ? subtitleTimingNotice(timingNotice) : null;

  if (tv) {
    return (
      <TvWatchSideSheet className="tv-subtitle-search-sheet" onDismiss={onClose}>
        <aside
          data-tv-watch-menu=""
          data-tv-focus-trap=""
          role="dialog"
          aria-modal="true"
          aria-label="Search subtitles"
          className="flex h-full min-h-0 flex-col"
        >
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
                <TvSubtitleLanguageButton
                  value={language}
                  open={languagePickerOpen}
                  onToggle={() => setLanguagePickerOpen((current) => !current)}
                  buttonRef={languageButtonRef}
                />
                <TvFocusButton
                  ref={searchButtonRef}
                  onClick={() => void runSearch(language)}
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

              {languagePickerOpen ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-primary">
                      Choose language
                    </p>
                    <span className="text-xs text-muted-foreground">
                      {PROFILE_LANGUAGE_OPTIONS.length} languages
                    </span>
                  </div>
                  <div
                    ref={languagePickerRef}
                    data-tv-scroll-viewport=""
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3"
                  >
                    <div
                      role="listbox"
                      aria-label="Subtitle languages"
                      data-tv-row=""
                      data-tv-content-row=""
                      data-tv-grid=""
                      data-tv-wrap-nav=""
                      className="tv-subtitle-language-grid grid grid-cols-2 gap-2"
                    >
                      {PROFILE_LANGUAGE_OPTIONS.map((option) => (
                        <TvFocusButton
                          key={option.code}
                          variant="chip"
                          selected={option.code === language}
                          onClick={() => chooseLanguage(option.code)}
                          className="tv-subtitle-language-option flex h-11 w-full items-center px-3 text-left text-sm font-semibold text-white"
                        >
                          {option.name}
                        </TvFocusButton>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {timingMessage && (
                    <div
                      role="alert"
                      className="shrink-0 border-b border-amber-300/25 bg-amber-300/10 px-4 py-3 text-sm leading-snug text-amber-100"
                    >
                      {timingMessage}
                    </div>
                  )}

                  <div
                    ref={resultsScrollRef}
                    data-tv-scroll-viewport=""
                    className="tv-subtitle-search-results min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3"
                  >
                    {loading ? (
                      <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                        Searching subtitles...
                      </p>
                    ) : results.length ? (
                      <section aria-label="Subtitle results" aria-live="polite">
                        <h4
                          className={cn(
                            "px-1 pb-1.5 text-xs font-semibold uppercase tracking-[0.08em]",
                            hasRecommendedResults ? "text-primary" : "text-amber-200",
                          )}
                        >
                          {resultsHeading}
                        </h4>
                        <div
                          data-tv-row=""
                          data-tv-content-row=""
                          data-tv-vertical=""
                          data-tv-whole-list=""
                          className="flex flex-col"
                        >
                          {results.map((result, index) => {
                            const key = subtitleResultKey(result);
                            return (
                              <TvFocusButton
                                key={`${key}:${index}`}
                                ref={index === 0 ? firstResultRef : undefined}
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
                        </div>
                      </section>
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
            <div className="mx-5 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-muted/30 p-3">
              <SubtitleLanguageSelect
                value={language}
                onChange={chooseLanguage}
              />
              <Button onClick={() => void runSearch(language)} disabled={loading}>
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

            <div ref={resultsScrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
              {loading ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  Searching subtitles...
                </p>
              ) : results.length ? (
                <section aria-label="Subtitle results" aria-live="polite">
                  <h4
                    className={cn(
                      "px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]",
                      hasRecommendedResults ? "text-primary" : "text-amber-200",
                    )}
                  >
                    {resultsHeading}
                  </h4>
                  {results.map((result, index) => {
                    const key = subtitleResultKey(result);
                    return (
                      <div
                        key={`${key}:${index}`}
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
