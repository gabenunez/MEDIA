"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, AudioLines, Captions, ChevronDown, ExternalLink, Film, FolderOpen, Images, Play, Sparkles } from "lucide-react";
import { LibraryForm } from "@/components/library-form";
import { ScanProgressBanner } from "@/components/scan-progress";
import { Button } from "@/components/ui/button";
import type { ServerStatus } from "@/lib/api";
import { routes } from "@/lib/routes";
import styles from "./first-viewing.module.css";

const extras = [
  { feature: "Posters and descriptions", name: "TMDB", url: "https://www.themoviedb.org/settings/api", icon: Images },
  { feature: "Find subtitles during playback", name: "OpenSubtitles", url: "https://www.opensubtitles.com/en/consumers", icon: Captions },
  { feature: "Search more subtitle sources", name: "Wyzie", url: "https://store.wyzie.io/redeem", icon: Captions },
  { feature: "TV theme music on title pages", name: "fanart.tv", url: "https://fanart.tv/get-an-api-key/", icon: AudioLines },
] as const;

type FirstViewingProps = { onDismiss: () => void } & (
  | { stage: "library"; onLibrarySaved: () => Promise<void> }
  | { stage: "scan"; scan?: ServerStatus["activeScan"]; empty: boolean }
  | { stage: "ready"; title: string; href: string; tmdbConfigured: boolean }
);

export function FirstViewing(props: FirstViewingProps) {
  const { stage, onDismiss } = props;
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (stage !== "library") heading.current?.focus();
  }, [stage]);

  const exitSetup = () => {
    onDismiss();
    document.getElementById("main-content")?.focus({ preventScroll: true });
  };

  return (
    <section className={styles.frame} aria-labelledby="first-viewing-title">
      <div className={styles.marquee} data-stage={stage}>
        <div className={styles.copy}>
          <h1 ref={heading} id="first-viewing-title" tabIndex={-1} className={styles.heading}>
            {stage === "library" ? "Your movie night starts here." : stage === "ready" ? "Lights down. Press play." : props.empty ? "No videos found yet." : "Getting the show ready."}
          </h1>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
            {stage === "library"
              ? "Give your movies and shows a home. Add one folder and pick something to watch."
              : stage === "ready"
                ? "Your library is ready to watch. Pick your first title and make yourself comfortable."
                : props.empty
                  ? "Check that your folder contains video files and that MEDIA! can read them."
                  : "MEDIA! is looking for videos in your folder. You can start watching as soon as a title appears."}
          </p>
        </div>
        <div className={styles.art} aria-hidden="true">
          <div className={`${styles.poster} ${styles.left}`}><Film /></div>
          <div className={`${styles.poster} ${styles.right}`}><Sparkles /></div>
          <div className={`${styles.poster} ${styles.center}`}>
            {stage === "library" ? <FolderOpen /> : stage === "ready" ? <Play /> : <Film />}
          </div>
        </div>
      </div>

      <div className={styles.panel}>
        {stage === "library" ? (
          <>
            <p className={styles.step}>01 <span>·</span> Your library</p>
            <h2 className="mt-2 text-xl font-semibold">Add your first library</h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">Choose a folder on the computer running MEDIA!. No API key is needed to watch.</p>
            <LibraryForm onSaved={props.onLibrarySaved} />
          </>
        ) : stage === "scan" ? (
          <>
            <p className={styles.step}>02 <span>·</span> Finding your titles</p>
            {props.scan && <ScanProgressBanner scan={props.scan} className="mt-4" />}
            {!props.scan && !props.empty && (
              <p role="status" className="mt-3 text-sm text-muted-foreground">Waiting for the first titles to appear…</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><Link href={routes.settings()}>Check library settings</Link></Button>
              <Button type="button" variant="ghost" size="sm" onClick={exitSetup}>Leave setup</Button>
            </div>
          </>
        ) : (
          <>
            <p className={styles.step}>03 <span>·</span> Now showing</p>
            <h2 className="mt-2 break-words text-xl font-semibold">{props.title}</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild>
                <Link href={props.href} onNavigate={onDismiss}>Open first title <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
              </Button>
              <Button type="button" variant="ghost" onClick={exitSetup}>Browse Home</Button>
            </div>
            <details className={styles.extras}>
              <summary className={styles.summary}>
                <span className="min-w-0">
                  <span className="block font-semibold">Make it yours <span className="ml-1 text-xs font-normal text-muted-foreground">Optional</span></span>
                  <span className="mt-1 block text-sm text-muted-foreground">Add posters, online subtitles, or TV theme music.</span>
                </span>
                <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
              </summary>
              <div className="px-4 pb-4">
                <ul className="space-y-1 rounded-xl bg-background/40 p-2">
                  {extras.filter(({ name }) => name !== "TMDB" || !props.tmdbConfigured).map(({ feature, name, url, icon: Icon }) => (
                    <li key={name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 text-sm">
                      <span className="flex items-center gap-2"><Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />{feature}</span>
                      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                        Get {name} key <ExternalLink aria-hidden="true" className="h-3 w-3" /><span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mb-3 mt-1 text-sm text-muted-foreground">Get a key from the provider, then paste it into the matching field in MEDIA!.</p>
                <Button asChild type="button" size="sm" variant="outline"><Link href={routes.apiKeys()}>Open API key settings</Link></Button>
              </div>
            </details>
          </>
        )}
      </div>
    </section>
  );
}
