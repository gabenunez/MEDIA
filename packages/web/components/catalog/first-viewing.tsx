"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, AudioLines, Captions, ChevronDown, Clapperboard, ExternalLink, Film, FolderOpen, Images, Loader2, Play, Sparkles, Tv, Users } from "lucide-react";
import { PROFILE_AVATAR_COLORS } from "@media-app/shared";
import { MEDIA_BANG_COLOR } from "@/lib/media-brand";
import { OnboardingLibrariesForm } from "@/components/onboarding-libraries-form";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ProfileAvatarPicker } from "@/components/profile-avatar-picker";
import { useProfiles } from "@/components/profile-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Library, type UserProfile } from "@/lib/api";
import { invalidateApiCache } from "@/lib/api-cache";
import { routes } from "@/lib/routes";
import styles from "./first-viewing.module.css";

const extras = [
  { feature: "Posters and descriptions", name: "TMDB", url: "https://www.themoviedb.org/settings/api", icon: Images },
  { feature: "Find subtitles during playback", name: "OpenSubtitles", url: "https://www.opensubtitles.com/en/consumers", icon: Captions },
  { feature: "Search more subtitle sources", name: "Wyzie", url: "https://store.wyzie.io/redeem", icon: Captions },
  { feature: "TV theme music on title pages", name: "fanart.tv", url: "https://fanart.tv/get-an-api-key/", icon: AudioLines },
] as const;

type FirstViewingProps = (
  | { stage: "welcome"; onContinue: () => void }
  | {
      stage: "profiles";
      draftStorageKey?: string;
      onBack: () => void;
      onContinue: (profile?: UserProfile) => void;
      onSkip: () => void;
    }
  | {
      stage: "library";
      draftStorageKey?: string;
      libraries?: Array<Pick<Library, "id" | "name" | "type" | "path">>;
      onBack: () => void;
      onLibrarySaved: () => void | Promise<void>;
    }
  | { stage: "scan"; empty: boolean; onBack: () => void; onDismiss: () => void }
  | {
      stage: "ready";
      title: string;
      href: string;
      tmdbConfigured: boolean;
      onBack: () => void;
      onDismiss: () => void;
    }
);

export function FirstViewing(props: FirstViewingProps) {
  const { stage } = props;
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (stage !== "library" && stage !== "profiles") heading.current?.focus();
  }, [stage]);

  const exitSetup = () => {
    if ("onDismiss" in props) props.onDismiss();
    document.getElementById("main-content")?.focus({ preventScroll: true });
  };

  if (stage === "welcome") {
    return <WelcomeStage headingRef={heading} onContinue={props.onContinue} />;
  }

  return (
    <section className={styles.frame} aria-labelledby="first-viewing-title">
      <div className={styles.marquee} data-stage={stage}>
        <div className={styles.copy}>
          <h1
            ref={heading}
            id="first-viewing-title"
            tabIndex={-1}
            className={`${styles.heading} ${stage === "library" ? styles.libraryHeading : ""}`}
          >
            {stage === "profiles" ? (
              "Who's watching?"
            ) : stage === "library" ? (
              <>
                <span className={styles.headingLine}>Your movie night</span>{" "}
                <span className={styles.headingLine}>starts here.</span>
              </>
            ) : stage === "ready" ? (
              "Lights down. Press play."
            ) : props.empty ? (
              "No videos found yet."
            ) : (
              "Getting the show ready."
            )}
          </h1>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
            {stage === "profiles"
              ? "Set up your profile now, or skip it for now. You can add child accounts, rating limits, and hidden titles from Profiles later."
              : stage === "library"
                ? "Give your movies and shows a home. Add one or more folders."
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
            {stage === "profiles" ? <Users /> : stage === "library" ? <FolderOpen /> : stage === "ready" ? <Play /> : <Film />}
          </div>
        </div>
      </div>

      <div className={styles.panel}>
        {stage === "profiles" ? (
          <ProfileSetupForm
            draftStorageKey={props.draftStorageKey}
            onBack={props.onBack}
            onContinue={props.onContinue}
            onSkip={props.onSkip}
          />
        ) : stage === "library" ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={props.onBack}
                className="-ml-2 h-8 px-2 text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <p className={styles.step}>02 <span>·</span> Your library</p>
            </div>
            <h2 className="mt-2 text-xl font-semibold">Add your folders</h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">
              Choose one or more folders. Name each one anything you like.
            </p>
            <OnboardingLibrariesForm
              libraries={props.libraries}
              draftStorageKey={props.draftStorageKey}
              onSaved={props.onLibrarySaved}
            />
          </>
        ) : stage === "scan" ? (
          <>
            <p className={styles.step}>03 <span>·</span> Finding your titles</p>
            {!props.empty && (
              <p role="status" className="mt-3 text-sm text-muted-foreground">Waiting for the first titles to appear…</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><Link href={routes.settings()}>Check library settings</Link></Button>
              <Button type="button" variant="ghost" size="sm" onClick={props.onBack}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={exitSetup}>Leave setup</Button>
            </div>
          </>
        ) : (
          <>
            <p className={styles.step}>04 <span>·</span> Now showing</p>
            <h2 className="mt-2 break-words text-xl font-semibold">{props.title}</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild>
                <Link href={props.href} onNavigate={props.onDismiss}>Open first title <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
              </Button>
              <Button type="button" variant="outline" onClick={props.onBack}>
                <ArrowLeft className="h-4 w-4" />
                Back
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

const WELCOME_EXIT_MS = 620;
const WELCOME_REDUCED_EXIT_MS = 160;

function WelcomeStage({
  headingRef,
  onContinue,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onContinue: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const continueTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (continueTimer.current !== null) window.clearTimeout(continueTimer.current);
  }, []);

  const handleContinue = () => {
    if (leaving) return;
    setLeaving(true);
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    continueTimer.current = window.setTimeout(
      onContinue,
      reducedMotion ? WELCOME_REDUCED_EXIT_MS : WELCOME_EXIT_MS,
    );
  };

  return (
    <section
      className={styles.welcome}
      data-leaving={leaving ? "true" : "false"}
      aria-labelledby="welcome-title"
      data-testid="welcome-stage"
    >
      <div className={styles.welcomeGrid} aria-hidden="true" />
      <div className={styles.welcomePosters} aria-hidden="true">
        <span className={`${styles.welcomePoster} ${styles.welcomePosterOne}`}><Film /></span>
        <span className={`${styles.welcomePoster} ${styles.welcomePosterTwo}`}><Tv /></span>
        <span className={`${styles.welcomePoster} ${styles.welcomePosterThree}`}><Sparkles /></span>
        <span className={`${styles.welcomePoster} ${styles.welcomePosterFour}`}><Clapperboard /></span>
      </div>

      <div
        className={styles.welcomeSurface}
        aria-hidden="true"
        onClick={handleContinue}
      />

      <div className={styles.welcomeContent}>
        <div className={styles.welcomeMark} aria-hidden="true">
          <svg viewBox="0 0 108 108" focusable="false">
            <path
              fill="#2FFFE5"
              d="M27.05,36.27 H38.03 Q42.7,48.4 46.34,63.12 Q49.59,49 54.49,36.27 H65.47 V71.24 H58.31 V52.48 Q58.31,47.38 58.55,42.29 Q54.1,58.16 49.39,71.24 H43.32 Q38.03,57.18 33.93,42.29 Q34.18,47.38 34.18,52.48 V71.24 H27.05 Z"
            />
            <path
              fill={MEDIA_BANG_COLOR}
              d="M72.95,36.27 H80.56 L79.98,60.18 H73.53 Z M81.01,67.73 A4.25,4.02 0,1 1,72.51 67.73 A4.25,4.02 0,1 1,81.01 67.73 Z"
            />
          </svg>
        </div>
        <h1 ref={headingRef} id="welcome-title" tabIndex={-1} className={styles.welcomeTitle}>
          <span>Welcome to</span>{" "}
          <strong>
            <span className={styles.welcomeWord}>MEDIA</span><span className={styles.welcomeBang}>!</span>
          </strong>
        </h1>
        <button
          type="button"
          className={styles.welcomeAction}
          aria-label="Continue to setup"
          disabled={leaving}
          onClick={handleContinue}
        >
          <span>Continue</span>
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

interface ProfileDraftState {
  name: string;
  avatarColor: string;
}

interface AvatarDraftState {
  file: File | null;
  remove: boolean;
}

const avatarDrafts = new Map<string, AvatarDraftState>();
const DEFAULT_AVATAR_DRAFT_KEY = "media:onboarding-avatar";

function readProfileDraft(key?: string): ProfileDraftState | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as Partial<ProfileDraftState> | null;
    if (!value || typeof value.name !== "string" || typeof value.avatarColor !== "string") return null;
    return { name: value.name, avatarColor: value.avatarColor };
  } catch {
    return null;
  }
}

function ProfileSetupForm({
  draftStorageKey,
  onBack,
  onContinue,
  onSkip,
}: {
  draftStorageKey?: string;
  onBack: () => void;
  onContinue: (profile?: UserProfile) => void;
  onSkip: () => void;
}) {
  const { profiles, upsertProfile } = useProfiles();
  const existingProfile = profiles[0] ?? null;
  const [savedDraft] = useState(() => readProfileDraft(draftStorageKey));
  const [name, setName] = useState(savedDraft?.name ?? existingProfile?.name ?? "");
  const [avatarColor, setAvatarColor] = useState<string>(
    savedDraft?.avatarColor ?? existingProfile?.avatarColor ?? PROFILE_AVATAR_COLORS[0],
  );
  const avatarDraftKey = draftStorageKey ? `${draftStorageKey}:avatar` : DEFAULT_AVATAR_DRAFT_KEY;
  const [avatarDraft, setAvatarDraft] = useState<AvatarDraftState>(() =>
    avatarDrafts.get(avatarDraftKey) ?? { file: null, remove: false },
  );
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewName = name.trim() || "?";
  const avatarFile = avatarDraft.file;
  const hasExistingAvatar = Boolean(existingProfile?.avatarPath && !avatarDraft.remove);
  const hasAvatarChanges = Boolean(avatarFile) || avatarDraft.remove;
  const hasChanges = Boolean(
    existingProfile && (
      name.trim() !== existingProfile.name ||
      avatarColor !== existingProfile.avatarColor ||
      hasAvatarChanges
    ),
  );

  useEffect(() => {
    if (!draftStorageKey || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(draftStorageKey, JSON.stringify({ name, avatarColor } satisfies ProfileDraftState));
    } catch {
      // Draft persistence is a convenience when storage is available.
    }
  }, [draftStorageKey, name, avatarColor]);

  useEffect(() => {
    if (avatarFile) avatarDrafts.set(avatarDraftKey, avatarDraft);
    else if (avatarDraft.remove) avatarDrafts.set(avatarDraftKey, avatarDraft);
    else avatarDrafts.delete(avatarDraftKey);
  }, [avatarDraft, avatarDraftKey, avatarFile]);

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [avatarFile]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;
    if (existingProfile && !hasChanges) {
      onContinue(existingProfile);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let profile: UserProfile;
      if (existingProfile) {
        profile = (await api.updateProfile(existingProfile.id, {
          name: trimmedName,
          avatarColor,
        })).profile;
      } else {
        profile = (await api.createProfile({ name: trimmedName, avatarColor })).profile;
      }
      if (avatarDraft.remove && existingProfile?.avatarPath) {
        profile = (await api.deleteProfileAvatar(profile.id)).profile;
      } else if (avatarFile) {
        try {
          profile = (await api.uploadProfileAvatar(profile.id, avatarFile)).profile;
        } catch (uploadError) {
          console.warn("Profile saved, but profile picture upload failed", uploadError);
        }
      }
      avatarDrafts.delete(avatarDraftKey);
      invalidateApiCache();
      upsertProfile(profile);
      onContinue(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile");
      setSaving(false);
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onBack}
          disabled={saving}
          className="-ml-2 h-8 px-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <p className={styles.step}>01 <span>·</span> Profiles</p>
      </div>
      <h2 className="mt-2 text-xl font-semibold">
        {existingProfile ? "Your profile" : "Set up your first profile"}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {existingProfile
          ? "Update your details or continue to library setup. You can add more profiles later."
          : "This first profile becomes the owner account. You can add more adult and child profiles later."}
      </p>
      <form onSubmit={(event) => void saveProfile(event)} className="mt-5 space-y-4">
        <div>
          <label htmlFor="onboarding-profile-name" className="text-xs font-semibold">Profile name</label>
          <div className="mt-2 flex items-center gap-3">
            <ProfileAvatarPicker
              hasCustomAvatar={Boolean(avatarFile) || hasExistingAvatar}
              previewName={previewName}
              previewColor={avatarColor}
              src={avatarPreviewUrl ?? (hasExistingAvatar ? existingProfile?.avatarPath : null)}
              className="h-12 w-12 text-xl"
              onSelect={(file) => {
                setError(null);
                setAvatarDraft({ file, remove: false });
              }}
              onRemove={() => {
                setAvatarDraft({ file: null, remove: true });
              }}
              onError={setError}
              saving={saving}
            />
            <Input
              id="onboarding-profile-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your name"
              maxLength={40}
              autoFocus
              disabled={saving}
              className="h-11 bg-background/55 text-base font-bold"
            />
          </div>
        </div>

        <fieldset disabled={saving}>
          <legend className="text-xs font-semibold">Profile color</legend>
          <div className="mt-2.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Profile color">
            {PROFILE_AVATAR_COLORS.map((color) => {
              const selected = avatarColor === color;
              return (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={`${color} profile color`}
                  onClick={() => setAvatarColor(color)}
                  className={`rounded-lg p-0.5 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                    selected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""
                  }`}
                >
                  <ProfileAvatar name={previewName} color={color} className="h-8 w-8 text-sm" />
                </button>
              );
            })}
          </div>
        </fieldset>

        {error ? <p className="text-xs text-red-400" role="alert">{error}</p> : null}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="submit" disabled={!name.trim() || saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {existingProfile ? (hasChanges ? "Save and continue" : "Continue") : "Create profile"}
          </Button>
          {!existingProfile ? (
            <Button type="button" variant="ghost" size="sm" onClick={onSkip} disabled={saving}>
              Skip for now
            </Button>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          You can set this up later under Settings → Profiles.
        </p>
      </form>
    </>
  );
}
