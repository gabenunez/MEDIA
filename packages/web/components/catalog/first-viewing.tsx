"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Clapperboard, Film, FolderOpen, KeyRound, Loader2, Play, Sparkles, Tv, Users } from "lucide-react";
import {
  DEFAULT_PROFILE_LANGUAGE,
  PROFILE_AVATAR_COLORS,
  PROFILE_LANGUAGE_OPTIONS,
  normalizeLanguageCode,
} from "@media-app/shared";
import { MediaIcon } from "@/components/media-icon";
import { OnboardingApiKeysForm } from "@/components/onboarding-api-keys-form";
import { OnboardingLibrariesForm } from "@/components/onboarding-libraries-form";
import { ProfileAvatar } from "@/components/profile-avatar";
import { preloadProfileAvatar } from "@/lib/profile-avatar-cache";
import { ProfileAvatarPicker } from "@/components/profile-avatar-picker";
import { useProfiles } from "@/components/profile-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Library, type UserProfile } from "@/lib/api";
import { invalidateApiCache } from "@/lib/api-cache";
import { routes } from "@/lib/routes";
import styles from "./first-viewing.module.css";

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
      stage: "keys";
      onBack: () => void;
      onContinue: () => void;
      onKeySaved?: () => void | Promise<void>;
    }
  | {
      stage: "ready";
      title: string;
      onBack: () => void;
      onDismiss: () => void;
    }
);

const CONFETTI_PIECES = [
  { x: -42, y: -16, rotate: 220, delay: 0, duration: 1500, color: "#2fffe5", width: 6, height: 11, round: false },
  { x: -37, y: -21, rotate: 380, delay: 40, duration: 1600, color: "#d9ff5c", width: 6, height: 12, round: false },
  { x: -32, y: -15, rotate: 540, delay: 90, duration: 1450, color: "#eafffb", width: 5, height: 10, round: true },
  { x: -27, y: -24, rotate: 300, delay: 20, duration: 1700, color: "#f6d98b", width: 6, height: 11, round: false },
  { x: -22, y: -18, rotate: 420, delay: 70, duration: 1500, color: "#c7b8f6", width: 7, height: 13, round: false },
  { x: -17, y: -22, rotate: 600, delay: 10, duration: 1650, color: "#2fffe5", width: 6, height: 12, round: false },
  { x: -12, y: -19, rotate: 260, delay: 100, duration: 1480, color: "#d9ff5c", width: 5, height: 10, round: true },
  { x: -7, y: -23, rotate: 460, delay: 30, duration: 1680, color: "#eafffb", width: 6, height: 11, round: false },
  { x: -2, y: -17, rotate: 340, delay: 80, duration: 1550, color: "#f6d98b", width: 6, height: 12, round: false },
  { x: 3, y: -21, rotate: 560, delay: 0, duration: 1620, color: "#2fffe5", width: 7, height: 12, round: false },
  { x: 8, y: -15, rotate: 280, delay: 60, duration: 1500, color: "#c7b8f6", width: 5, height: 10, round: true },
  { x: 13, y: -14, rotate: 500, delay: 120, duration: 1580, color: "#d9ff5c", width: 6, height: 11, round: false },
  { x: 18, y: -8, rotate: 400, delay: 130, duration: 1560, color: "#eafffb", width: 5, height: 9, round: true },
  { x: 23, y: -10, rotate: 320, delay: 50, duration: 1460, color: "#2fffe5", width: 6, height: 11, round: false },
  { x: 28, y: -9, rotate: 520, delay: 110, duration: 1520, color: "#f6d98b", width: 6, height: 11, round: false },
  { x: 33, y: -7, rotate: 260, delay: 35, duration: 1490, color: "#c7b8f6", width: 5, height: 10, round: true },
  { x: 38, y: -12, rotate: 620, delay: 155, duration: 1640, color: "#d9ff5c", width: 6, height: 12, round: false },
  { x: 42, y: -11, rotate: 440, delay: 140, duration: 1600, color: "#2fffe5", width: 6, height: 11, round: false },
] as const;

function ReadyConfetti() {
  return (
    <div className={styles.confetti} data-testid="ready-confetti" aria-hidden="true">
      {CONFETTI_PIECES.map((piece, index) => (
        <span
          key={index}
          className={styles.confettiPiece}
          style={{
            "--confetti-x": `${piece.x}vw`,
            "--confetti-y": `${piece.y}vh`,
            "--confetti-rotate": `${piece.rotate}deg`,
            "--confetti-delay": `${piece.delay}ms`,
            "--confetti-duration": `${piece.duration}ms`,
            "--confetti-color": piece.color,
            "--confetti-width": `${piece.width}px`,
            "--confetti-height": `${piece.height}px`,
            "--confetti-radius": piece.round ? "999px" : "2px",
          } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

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

  const [readyLeaving, setReadyLeaving] = useState(false);
  const readyTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (readyTimer.current !== null) window.clearTimeout(readyTimer.current);
  }, []);

  const handleGoToLibrary = () => {
    if (props.stage !== "ready" || readyTimer.current !== null) return;
    setReadyLeaving(true);
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    readyTimer.current = window.setTimeout(() => {
      readyTimer.current = null;
      props.onDismiss();
      document.getElementById("main-content")?.focus({ preventScroll: true });
    }, reducedMotion ? 160 : 540);
  };

  if (stage === "welcome") {
    return <WelcomeStage headingRef={heading} onContinue={props.onContinue} />;
  }

  if (props.stage === "ready") {
    return (
      <section
        className={`${styles.frame} ${styles.readyFrame}`}
        aria-labelledby="first-viewing-title"
        data-testid="ready-frame"
        data-ready-leaving={readyLeaving ? "true" : undefined}
      >
        <ReadyConfetti />
        <div className={styles.readyTop}>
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
          <p className={styles.step}>05 <span>·</span> Now showing</p>
        </div>
        <div className={styles.readyMain}>
          <div className={styles.readyCopy}>
            <h1 ref={heading} id="first-viewing-title" tabIndex={-1} className={styles.readyHeading}>
              You're ready to go!
            </h1>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground md:mx-0">
              Your library is set up and ready to browse.
            </p>
          </div>
          <div className={styles.readyArt} aria-hidden="true">
            <div className={`${styles.poster} ${styles.left}`}><Film /></div>
            <div className={`${styles.poster} ${styles.right}`}><Sparkles /></div>
            <div className={`${styles.poster} ${styles.center}`}><Play /></div>
          </div>
        </div>
        <div className={styles.readyFooter}>
          <div className="min-w-0">
            <h2 className="break-words text-xl font-semibold">{props.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">First up in your library.</p>
          </div>
          <Button
            type="button"
            onClick={handleGoToLibrary}
            disabled={readyLeaving}
            className="min-h-11 shrink-0 px-5"
          >
            Go to your library
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      </section>
    );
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
            ) : stage === "keys" ? (
              "Make it yours."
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
                : stage === "keys"
                  ? "Add posters, online subtitles, or TV theme music. Every key is optional."
                  : props.empty
                    ? "Check that your folder contains video files and that MEDIA! can read them."
                    : "MEDIA! is looking for videos in your folder. You can start watching as soon as a title appears."}
          </p>
        </div>
        <div className={styles.art} aria-hidden="true">
          <div className={`${styles.poster} ${styles.left}`}><Film /></div>
          <div className={`${styles.poster} ${styles.right}`}><Sparkles /></div>
          <div className={`${styles.poster} ${styles.center}`}>
            {stage === "profiles" ? <Users /> : stage === "library" ? <FolderOpen /> : stage === "keys" ? <KeyRound /> : <Film />}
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
              <p className={styles.step}>03 <span>·</span> Finding your titles</p>
            </div>
            {!props.empty && (
              <p role="status" className="mt-3 text-sm text-muted-foreground">Waiting for the first titles to appear…</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><Link href={routes.settingsSection("media-libraries")}>Check library settings</Link></Button>
              <Button type="button" variant="ghost" size="sm" onClick={exitSetup}>Leave setup</Button>
            </div>
          </>
        ) : (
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
              <p className={styles.step}>04 <span>·</span> API keys</p>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold">Add API keys</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Optional
              </span>
            </div>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">
              Choose any services you use. You can skip this and add keys later in Settings.
            </p>
            <OnboardingApiKeysForm
              onContinue={props.onContinue}
              onKeySaved={props.onKeySaved}
            />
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
          <MediaIcon background={false} />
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
  defaultLanguage: string;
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
    return {
      name: value.name,
      avatarColor: value.avatarColor,
      defaultLanguage: normalizeLanguageCode(value.defaultLanguage) ?? DEFAULT_PROFILE_LANGUAGE,
    };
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
  const [defaultLanguage, setDefaultLanguage] = useState<string>(
    savedDraft?.defaultLanguage ??
      normalizeLanguageCode(existingProfile?.defaultLanguage) ??
      DEFAULT_PROFILE_LANGUAGE,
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
      defaultLanguage !== (normalizeLanguageCode(existingProfile.defaultLanguage) ?? DEFAULT_PROFILE_LANGUAGE) ||
      hasAvatarChanges
    ),
  );

  useEffect(() => {
    if (!draftStorageKey || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({ name, avatarColor, defaultLanguage } satisfies ProfileDraftState),
      );
    } catch {
      // Draft persistence is a convenience when storage is available.
    }
  }, [draftStorageKey, name, avatarColor, defaultLanguage]);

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
          defaultLanguage,
        })).profile;
      } else {
        profile = (await api.createProfile({
          name: trimmedName,
          avatarColor,
          defaultLanguage,
        })).profile;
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
      if (avatarFile) await preloadProfileAvatar(profile.avatarPath);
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

        <div>
          <label htmlFor="onboarding-profile-language" className="text-xs font-semibold">
            Default language
          </label>
          <select
            id="onboarding-profile-language"
            value={defaultLanguage}
            onChange={(event) => setDefaultLanguage(event.target.value)}
            disabled={saving}
            className="mt-2 h-11 w-full max-w-xs rounded-lg bg-background/55 px-3 text-base outline-none ring-primary/60 focus:ring-2"
          >
            {PROFILE_LANGUAGE_OPTIONS.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>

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
          You can set this up later from the Profiles link in Settings.
        </p>
      </form>
    </>
  );
}
