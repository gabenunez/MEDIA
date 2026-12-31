"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_PROFILE_LANGUAGE,
  MOVIE_RATINGS,
  PROFILE_AVATAR_COLORS,
  PROFILE_LANGUAGE_OPTIONS,
  TV_RATINGS,
  normalizeLanguageCode,
} from "@media-app/shared";
import {
  api,
  type ProfileDetail,
  type ProfileSearchResult,
  type UserProfile,
} from "@/lib/api";
import { invalidateApiCache } from "@/lib/api-cache";
import { useProfiles } from "@/components/profile-provider";
import { ProfileAvatar } from "@/components/profile-avatar";
import { preloadProfileAvatar } from "@/lib/profile-avatar-cache";
import { ProfileAvatarPicker } from "@/components/profile-avatar-picker";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface ProfileDraft {
  name: string;
  avatarColor: string;
  defaultLanguage: string;
  isChild: boolean;
  movieRatingLimit: string;
  tvRatingLimit: string;
  hideUnrated: boolean;
  pin: string;
  removePin: boolean;
}

function draftFromProfile(profile: ProfileDetail | UserProfile): ProfileDraft {
  return {
    name: profile.name,
    avatarColor: profile.avatarColor,
    defaultLanguage: normalizeLanguageCode(profile.defaultLanguage) ?? DEFAULT_PROFILE_LANGUAGE,
    isChild: profile.isChild,
    movieRatingLimit: profile.movieRatingLimit,
    tvRatingLimit: profile.tvRatingLimit,
    hideUnrated: profile.hideUnrated,
    pin: "",
    removePin: false,
  };
}

function emptyDraft(color: string): ProfileDraft {
  return {
    name: "",
    avatarColor: color,
    defaultLanguage: DEFAULT_PROFILE_LANGUAGE,
    isChild: false,
    movieRatingLimit: "PG",
    tvRatingLimit: "TV-PG",
    hideUnrated: true,
    pin: "",
    removePin: false,
  };
}

function profileRoleLabel(profile: { id: number; isChild: boolean }): "Owner" | "Adult" | "Kids" {
  if (profile.isChild) return "Kids";
  return profile.id === 1 ? "Owner" : "Adult";
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors after:absolute after:-inset-2 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-45",
        checked ? "bg-primary" : "bg-muted",
      )}
    >
      <span
        className={cn(
          "block h-5 w-5 rounded-full bg-background shadow transition-transform",
          checked ? "translate-x-5" : "translate-x-0",
        )}
      />
    </button>
  );
}

function ColorPicker({
  value,
  onChange,
  previewName,
}: {
  value: string;
  onChange: (color: string) => void;
  previewName: string;
}) {
  return (
    <div
      className="mx-auto grid w-[11.5rem] grid-cols-3 justify-items-center gap-x-3 gap-y-4 sm:mx-0 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2"
      role="radiogroup"
      aria-label="Profile color"
    >
      {PROFILE_AVATAR_COLORS.map((color) => {
        const selected = value === color;
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${color} profile color`}
            onClick={() => onChange(color)}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-xl transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 sm:h-auto sm:w-auto sm:place-items-stretch sm:rounded-lg sm:p-0.5",
              selected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
            )}
          >
            <ProfileAvatar
              name={previewName}
              color={color}
              className="h-9 w-9 text-sm sm:h-8 sm:w-8"
            />
          </button>
        );
      })}
    </div>
  );
}

function RatingChipRow({
  labels,
  value,
  onChange,
  disabled,
}: {
  labels: readonly string[];
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const selectedIndex = Math.max(0, labels.indexOf(value));
  return (
    <div className={cn("grid gap-1.5", labels.length === 5 ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-3 sm:grid-cols-6", disabled && "opacity-40")}>
      {labels.map((label, index) => {
        const selected = index === selectedIndex;
        const allowed = index <= selectedIndex;
        return (
          <button
            key={label}
            type="button"
            disabled={disabled}
            onClick={() => onChange(label)}
            className={cn(
              "flex h-11 items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55 disabled:cursor-default sm:h-9",
              selected
                ? "bg-primary text-primary-foreground"
                : allowed
                  ? "bg-primary/10 text-primary"
                  : "bg-muted/55 text-muted-foreground/65 hover:text-foreground",
            )}
          >
            {label}
            {selected ? <Check className="h-3 w-3" strokeWidth={2.7} aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  );
}

function ProfileTitleRow({
  item,
  action,
}: {
  item: {
    id: number;
    title: string;
    year?: number | null;
    type: "movie" | "tv";
    posterPath?: string | null;
    contentRating?: string | null;
  };
  action?: React.ReactNode;
}) {
  const [posterFailed, setPosterFailed] = useState(false);
  const posterUrl = api.imageUrl(item.posterPath, { hd: false });
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-muted/25 px-2 py-1.5">
      <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-muted/70">
        {posterUrl && !posterFailed ? (
          <MediaImage
            src={posterUrl}
            alt=""
            width={36}
            height={36}
            className="h-9 w-9 object-cover"
            onError={() => setPosterFailed(true)}
          />
        ) : (
          <MediaArtPlaceholder variant="poster" seed={item.id} mediaType={item.type} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold">{item.title}</p>
        <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
          {item.type === "tv" ? "Series" : "Movie"}
          {item.year ? ` · ${item.year}` : ""}
          {item.contentRating ? ` · ${item.contentRating}` : " · Unrated"}
        </p>
      </div>
      {action}
    </div>
  );
}

export function ProfileManager() {
  const { profiles, currentProfile, upsertProfile, removeProfile } = useProfiles();
  const actorIsOwner = currentProfile?.id === 1;
  const initialSelectedId: number | "new" =
    currentProfile?.id ??
    profiles.find((profile) => actorIsOwner || profile.isChild)?.id ??
    "new";
  const [selectedId, setSelectedId] = useState<number | "new">(initialSelectedId);
  const [detail, setDetail] = useState<ProfileDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft>(() => {
    const base = emptyDraft("cyan");
    const childOnly = initialSelectedId === "new" &&
      profiles.length > 0 &&
      currentProfile != null &&
      !actorIsOwner;
    return childOnly ? { ...base, isChild: true } : base;
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ProfileSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [verifyPin, setVerifyPin] = useState("");
  const [verifyPinError, setVerifyPinError] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarRemove, setAvatarRemove] = useState(false);
  const searchRequest = useRef(0);
  const skipDetailLoadRef = useRef<number | null>(null);
  const verifyPinRef = useRef<HTMLInputElement>(null);

  const loadDetail = useCallback(async (profileId: number) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const next = await api.getProfile(profileId);
      setDetail(next);
      setDraft(draftFromProfile(next));
      setAvatarFile(null);
      setAvatarPreviewUrl(null);
      setAvatarRemove(false);
      setMessage(null);
      setSearch("");
      setSearchResults([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load profile");
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId === "new") {
      setDetail(null);
      return;
    }
    if (skipDetailLoadRef.current === selectedId) {
      skipDetailLoadRef.current = null;
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (selectedId === "new") return;
    if (profiles.some((profile) => profile.id === selectedId)) return;
    const editable = profiles.filter(
      (profile) => actorIsOwner || profile.isChild || profile.id === currentProfile?.id,
    );
    const fallback = editable.find((profile) => profile.id === currentProfile?.id)?.id ?? editable[0]?.id;
    if (fallback != null) setSelectedId(fallback);
    else if (profiles.length > 0) setSelectedId("new");
  }, [actorIsOwner, profiles, currentProfile?.id, selectedId]);

  useEffect(() => {
    if (!detail) {
      setSearchResults([]);
      return;
    }
    const query = search.trim();
    if (!query) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const request = ++searchRequest.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api
        .searchProfileExclusions(detail.id, query)
        .then(({ results }) => {
          if (request === searchRequest.current) setSearchResults(results.slice(0, 6));
        })
        .catch(() => {
          if (request === searchRequest.current) setSearchResults([]);
        })
        .finally(() => {
          if (request === searchRequest.current) setSearching(false);
        });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [detail, search]);

  useEffect(() => {
    if (!verifyDialogOpen) return;
    const frame = requestAnimationFrame(() => verifyPinRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || saving) return;
      setVerifyDialogOpen(false);
      setVerifyPin("");
      setVerifyPinError(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [saving, verifyDialogOpen]);

  useEffect(() => () => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
  }, [avatarPreviewUrl]);

  const usedColors = useMemo(
    () => new Set(profiles.filter((profile) => profile.id !== detail?.id).map((profile) => profile.avatarColor)),
    [profiles, detail?.id],
  );
  const nextNewColor = PROFILE_AVATAR_COLORS.find((color) => !usedColors.has(color)) ?? "cyan";
  const firstProfile = selectedId === "new" && profiles.length === 0;
  const childOnlyNew = selectedId === "new" && profiles.length > 0 && currentProfile != null && !actorIsOwner;
  const ownerProfile = selectedId !== "new" && detail?.id === 1;
  const childRoleLocked = !actorIsOwner && selectedId !== "new" && detail?.isChild === true;
  const selfAdultLimited = !actorIsOwner &&
    selectedId !== "new" &&
    detail?.id === currentProfile?.id &&
    detail?.isChild === false;
  const avatarSrc = avatarPreviewUrl ?? (avatarRemove ? null : detail?.avatarPath ?? null);
  const hasCustomAvatar = Boolean(
    avatarFile || avatarPreviewUrl || (!avatarRemove && detail?.avatarPath),
  );

  function chooseNewProfile() {
    setSelectedId("new");
    setDetail(null);
    const next = emptyDraft(nextNewColor);
    if (profiles.length > 0 && currentProfile != null && currentProfile.id !== 1) {
      next.isChild = true;
    }
    setDraft(next);
    setAvatarFile(null);
    setAvatarPreviewUrl(null);
    setAvatarRemove(false);
    setMessage(null);
    setError(null);
    setSearch("");
    setSearchResults([]);
  }

  function selectAvatar(file: File, previewUrl: string) {
    setError(null);
    setMessage(null);
    setAvatarFile(file);
    setAvatarPreviewUrl(previewUrl);
    setAvatarRemove(false);
  }

  function removeAvatar() {
    setError(null);
    setMessage(null);
    setAvatarFile(null);
    setAvatarPreviewUrl(null);
    setAvatarRemove(Boolean(detail?.avatarPath));
  }

  async function saveProfile(verifyPinValue?: string) {
    const name = draft.name.trim();
    if (!name) {
      setError("Profile name is required");
      return;
    }
    const requiresPin = Boolean(currentProfile?.hasPin);
    if (requiresPin && verifyPinValue === undefined) {
      setVerifyPin("");
      setVerifyPinError(null);
      setVerifyDialogOpen(true);
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    if (verifyPinValue !== undefined) setVerifyPinError(null);
    try {
      const creating = selectedId === "new";
      const payload = selfAdultLimited
        ? {
            name,
            defaultLanguage: draft.defaultLanguage,
            ...(requiresPin && verifyPinValue ? { verifyPin: verifyPinValue } : {}),
          }
        : {
            name,
            avatarColor: draft.avatarColor,
            defaultLanguage: draft.defaultLanguage,
            isChild: firstProfile || ownerProfile
              ? false
              : childOnlyNew || childRoleLocked
                ? true
                : draft.isChild,
            movieRatingLimit: draft.movieRatingLimit,
            tvRatingLimit: draft.tvRatingLimit,
            hideUnrated: draft.hideUnrated,
            ...(draft.pin.trim() ? { pin: draft.pin.trim() } : {}),
            ...(draft.removePin ? { removePin: true } : {}),
            ...(requiresPin && verifyPinValue ? { verifyPin: verifyPinValue } : {}),
          };
      const result =
        creating
          ? await api.createProfile(payload)
          : await api.updateProfile(selectedId, payload);
      let savedProfile = result.profile;
      if (avatarFile) {
        savedProfile = (await api.uploadProfileAvatar(savedProfile.id, avatarFile, verifyPinValue)).profile;
      } else if (avatarRemove) {
        savedProfile = (await api.deleteProfileAvatar(savedProfile.id, verifyPinValue)).profile;
      }
      if (avatarFile) await preloadProfileAvatar(savedProfile.avatarPath);
      upsertProfile(savedProfile);
      setDetail(savedProfile);
      setDraft(draftFromProfile(savedProfile));
      setAvatarFile(null);
      setAvatarPreviewUrl(null);
      setAvatarRemove(false);
      if (savedProfile.id !== selectedId) {
        skipDetailLoadRef.current = savedProfile.id;
        setSelectedId(savedProfile.id);
      }
      invalidateApiCache();
      setVerifyDialogOpen(false);
      setVerifyPin("");
      setVerifyPinError(null);
      setMessage(creating ? "Profile created." : "Profile saved.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save profile";
      if (verifyPinValue !== undefined) setVerifyPinError(message);
      else setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteProfile() {
    if (!detail || detail.id === 1) return;
    if (!window.confirm(`Delete ${detail.name}? Their watch history and favorites will be removed.`)) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.deleteProfile(detail.id);
      const fallback =
        selectedId !== "new" && selectedId !== detail.id
          ? selectedId
          : currentProfile && currentProfile.id !== detail.id
            ? currentProfile.id
            : profiles.find((profile) => profile.id !== detail.id)?.id ?? 1;
      removeProfile(detail.id);
      invalidateApiCache();
      setSelectedId(fallback);
      setMessage("Profile deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete profile");
    } finally {
      setSaving(false);
    }
  }

  async function addExclusion(mediaItemId: number) {
    if (!detail) return;
    try {
      const result = await api.addProfileExclusion(detail.id, mediaItemId);
      setDetail(result.profile);
      upsertProfile(result.profile);
      invalidateApiCache();
      setMessage("Title hidden for this profile.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not hide title");
    }
  }

  async function removeExclusion(mediaItemId: number) {
    if (!detail) return;
    setRemovingId(mediaItemId);
    try {
      const result = await api.removeProfileExclusion(detail.id, mediaItemId);
      setDetail(result.profile);
      upsertProfile(result.profile);
      invalidateApiCache();
      setMessage("Title is visible again.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore title");
    } finally {
      setRemovingId(null);
    }
  }

  const isNew = selectedId === "new";
  const childActive = draft.isChild;
  const ratingSummary = childActive
    ? `Up to ${draft.movieRatingLimit} movies and ${draft.tvRatingLimit} TV`
    : "Full library access";

  return (
    <Card id="profiles" className="scroll-mt-24">
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Users className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold">
                {firstProfile ? "Set up your first profile" : "Manage profiles"}
              </h2>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
                {firstProfile
                  ? "Create the owner profile to get started. You can add adult and child profiles, ratings, and hidden titles next."
                  : actorIsOwner
                    ? "Choose a profile to edit its color, PIN, and controls. The Owner is protected from other accounts."
                    : "Choose your profile to update your name, picture, and language, or a Kids profile to manage its controls."}
              </p>
            </div>
          </div>
          {!firstProfile ? (
            <Button type="button" size="sm" className="h-11 w-full sm:h-9 sm:w-auto" onClick={chooseNewProfile}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {actorIsOwner ? "Add profile" : "Add child"}
            </Button>
          ) : null}
        </div>

        {!actorIsOwner && profiles.length > 0 ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-[11px] text-muted-foreground">
            <Lock className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <span className="font-semibold text-foreground">View only:</span>{" "}
              You can edit your own name, picture, and language, and Kids profiles. Other Owner and Adult profiles are locked.
            </span>
          </div>
        ) : null}

        <div className={cn(
          "flex flex-wrap gap-2 rounded-2xl bg-muted/25 p-2",
          !actorIsOwner && profiles.length > 0 ? "mt-3" : "mt-4",
        )}>
          {profiles.map((profile) => {
            const editable = !currentProfile || actorIsOwner || profile.isChild || profile.id === currentProfile.id;
            const role = profileRoleLabel(profile);
            return (
              <button
                key={profile.id}
                type="button"
                aria-label={`${profile.name}, ${role} profile${editable ? "" : ", view only"}`}
                disabled={!editable}
                title={!editable ? "Only the owner can edit other Owner and Adult profiles" : undefined}
                onClick={() => setSelectedId(profile.id)}
                className={cn(
                  "flex h-11 max-w-full min-w-0 items-center gap-2 rounded-xl px-2 pr-3 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55",
                  selectedId === profile.id
                    ? "bg-card text-foreground shadow-sm ring-1 ring-primary/25"
                    : "text-muted-foreground hover:bg-card/55 hover:text-foreground",
                  !editable && "cursor-not-allowed opacity-55 hover:bg-transparent hover:text-muted-foreground",
                )}
              >
                <ProfileAvatar
                  name={profile.name}
                  color={profile.avatarColor}
                  src={profile.avatarPath}
                  className="h-7 w-7 text-xs"
                />
                <span className="min-w-0 truncate">{profile.name}</span>
                <span className={cn("shrink-0 text-[10px] font-medium", profile.isChild ? "text-accent" : "text-muted-foreground")}>
                  {role}
                </span>
                {!editable ? <Lock className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
              </button>
            );
          })}
          {isNew ? (
            <div className="flex h-11 items-center gap-2 rounded-xl bg-card px-3 text-xs font-semibold ring-1 ring-primary/25">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-muted/60 text-muted-foreground">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              New profile
            </div>
          ) : null}
        </div>

        {message ? <p className="mt-3 text-xs text-accent" role="status">{message}</p> : null}
        {error ? <p className="mt-3 text-xs text-red-400" role="alert">{error}</p> : null}

        {isNew ? (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <ProfileEditor
              draft={draft}
              setDraft={setDraft}
              isNew
              firstProfile={firstProfile}
              forceChild={childOnlyNew}
              avatarSrc={avatarSrc}
              hasCustomAvatar={hasCustomAvatar}
              onAvatarSelect={selectAvatar}
              onAvatarRemove={removeAvatar}
              onAvatarError={setError}
              onSave={() => void saveProfile()}
              onDiscard={chooseNewProfile}
              saving={saving}
            />
            <div className="rounded-2xl bg-muted/25 p-4">
              <div className="flex items-center gap-3">
                <ProfileAvatar
                  name={draft.name || "?"}
                  color={draft.avatarColor}
                  src={avatarSrc}
                  className="h-14 w-14 text-2xl"
                />
                <div>
                  <p className="text-sm font-semibold">{draft.name.trim() || "New profile"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{ratingSummary}</p>
                </div>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                After creating the profile you can hide specific movies or series and review exactly how many titles will remain visible.
              </p>
            </div>
          </div>
        ) : loadingDetail ? (
          <div className="mt-4 space-y-3">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
              <Skeleton className="h-64 w-full rounded-2xl" />
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          </div>
        ) : detail ? (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <ProfileEditor
              draft={draft}
              setDraft={setDraft}
              isNew={false}
              detail={detail}
              isCurrent={detail.id === currentProfile?.id}
              ownerProfile={detail.id === 1}
              childRoleLocked={childRoleLocked}
              selfAdultLimited={selfAdultLimited}
              avatarSrc={avatarSrc}
              hasCustomAvatar={hasCustomAvatar}
              onAvatarSelect={selectAvatar}
              onAvatarRemove={removeAvatar}
              onAvatarError={setError}
              onSave={() => void saveProfile()}
              onDiscard={() => {
                setDraft(draftFromProfile(detail));
                setAvatarFile(null);
                setAvatarPreviewUrl(null);
                setAvatarRemove(false);
                setError(null);
                setMessage(null);
              }}
              onDelete={() => void deleteProfile()}
              saving={saving}
            />

            <div className="min-w-0 space-y-3">
              <div className="rounded-2xl bg-muted/25 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{detail.name}&apos;s library</p>
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.05em] text-primary">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    Filtered
                  </span>
                </div>
                <div className="mt-3 flex gap-6">
                  <div>
                    <p className="text-2xl font-bold tracking-tight">{detail.stats.visibleTitles}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">Visible titles</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold tracking-tight text-foreground/80">{detail.stats.hiddenTitles}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">Hidden titles</p>
                  </div>
                </div>
                <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span
                    className="bg-primary"
                    style={{
                      width: `${detail.stats.totalTitles ? (detail.stats.visibleTitles / detail.stats.totalTitles) * 100 : 0}%`,
                    }}
                  />
                  <span
                    className="bg-muted-foreground/25"
                    style={{
                      width: `${detail.stats.totalTitles ? (detail.stats.hiddenByRating / detail.stats.totalTitles) * 100 : 0}%`,
                    }}
                  />
                  <span
                    className="bg-accent"
                    style={{
                      width: `${detail.stats.totalTitles ? (detail.stats.handPickedExclusions / detail.stats.totalTitles) * 100 : 0}%`,
                    }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                  <span>{detail.stats.visibleTitles} visible</span>
                  <span>{detail.stats.hiddenByRating} by rating</span>
                  <span>{detail.stats.handPickedExclusions} hand-picked</span>
                </div>
                {detail.isChild && detail.stats.hiddenByRating > 0 ? (
                  <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
                    Titles without a recognized rating stay hidden while “Hide unrated titles” is on. Refresh metadata after adding a TMDB key to improve coverage.
                  </p>
                ) : null}
              </div>

              <div className="rounded-2xl bg-muted/25 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Hide specific titles</p>
                  <span className="rounded-full bg-accent/10 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.05em] text-accent">
                    {detail.exclusions.length} hidden
                  </span>
                </div>
                <div className="mt-3 flex h-10 items-center gap-2 rounded-xl bg-background/55 px-3 ring-1 ring-border/50">
                  {searching ? (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  )}
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Find a movie or series..."
                    aria-label="Find a movie or series to hide"
                    className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-xs"
                  />
                  {search ? (
                    <button
                      type="button"
                      aria-label="Clear title search"
                      onClick={() => setSearch("")}
                      className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground sm:h-6 sm:w-6"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {searchResults.length > 0 ? (
                  <div className="mt-2 space-y-1.5" aria-label="Title search results">
                    {searchResults.map((item) => {
                      const blocked = !detail.isChild ? false : !item.allowedByRating;
                      return (
                        <ProfileTitleRow
                          key={`search-${item.id}`}
                          item={item}
                          action={
                            item.excluded ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Hidden
                              </span>
                            ) : blocked ? (
                              <span className="text-[10px] font-medium text-muted-foreground">
                                Rating blocks
                              </span>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-9 rounded-lg px-3 text-[11px] sm:h-7 sm:px-2.5 sm:text-[10px]"
                                onClick={() => void addExclusion(item.id)}
                              >
                                Hide
                              </Button>
                            )
                          }
                        />
                      );
                    })}
                  </div>
                ) : null}

                <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.07em] text-muted-foreground">
                  Hand-picked exclusions
                </p>
                <div className="mt-1.5 space-y-1.5">
                  {detail.exclusions.length ? (
                    detail.exclusions.map((item) => (
                      <ProfileTitleRow
                        key={item.id}
                        item={item}
                        action={
                          <button
                            type="button"
                            aria-label={`Remove ${item.title} exclusion`}
                            disabled={removingId === item.id}
                            onClick={() => void removeExclusion(item.id)}
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50 sm:h-7 sm:w-7"
                          >
                            {removingId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        }
                      />
                    ))
                  ) : (
                    <p className="rounded-xl bg-background/35 px-3 py-3 text-[11px] leading-relaxed text-muted-foreground">
                      No hand-picked exclusions. Search above to hide an otherwise allowed title.
                    </p>
                  )}
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
                  Hidden titles stay out of Home, Browse, Search, Favorites, and Continue Watching for this profile. Nothing is deleted from your library.
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>

      {verifyDialogOpen && currentProfile ? (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => {
            if (saving) return;
            setVerifyDialogOpen(false);
            setVerifyPin("");
            setVerifyPinError(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-profile-pin-title"
            onSubmit={(event) => {
              event.preventDefault();
              const pin = verifyPin.trim();
              if (pin.length < 4 || saving) return;
              void saveProfile(pin);
            }}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl ring-1 ring-border/80"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="verify-profile-pin-title" className="text-lg font-bold">Verify your PIN</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Enter {currentProfile.name}&apos;s PIN to {selectedId === "new" ? "create this profile" : "save changes"}.
                </p>
              </div>
            </div>
            <input
              ref={verifyPinRef}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={verifyPin}
              onChange={(event) => setVerifyPin(event.target.value.replace(/\D/g, ""))}
              placeholder="4–8 digit PIN"
              aria-label={`${currentProfile.name}'s PIN`}
              className="mt-5 flex h-12 w-full rounded-xl bg-muted/50 px-4 text-base tracking-[0.25em] outline-none ring-primary/60 placeholder:tracking-normal focus:ring-2"
            />
            {verifyPinError ? (
              <p className="mt-2 text-xs text-red-400" role="alert">{verifyPinError}</p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setVerifyDialogOpen(false);
                  setVerifyPin("");
                  setVerifyPinError(null);
                }}
                className="inline-flex h-10 items-center rounded-xl bg-muted/60 px-4 text-sm font-semibold text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifyPin.length < 4 || saving}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Verify and save
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </Card>
  );
}

function ProfileEditor({
  draft,
  setDraft,
  isNew,
  firstProfile,
  forceChild,
  detail,
  isCurrent,
  ownerProfile,
  childRoleLocked,
  selfAdultLimited,
  avatarSrc,
  hasCustomAvatar,
  onAvatarSelect,
  onAvatarRemove,
  onAvatarError,
  onSave,
  onDiscard,
  onDelete,
  saving,
}: {
  draft: ProfileDraft;
  setDraft: React.Dispatch<React.SetStateAction<ProfileDraft>>;
  isNew: boolean;
  firstProfile?: boolean;
  forceChild?: boolean;
  detail?: ProfileDetail;
  isCurrent?: boolean;
  ownerProfile?: boolean;
  childRoleLocked?: boolean;
  selfAdultLimited?: boolean;
  avatarSrc?: string | null;
  hasCustomAvatar: boolean;
  onAvatarSelect: (file: File, previewUrl: string) => void;
  onAvatarRemove: () => void;
  onAvatarError: (message: string) => void;
  onSave: () => void;
  onDiscard: () => void;
  onDelete?: () => void;
  saving: boolean;
}) {
  const update = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const canSave = draft.name.trim().length > 0 && !saving;

  return (
    <div className="rounded-2xl bg-muted/25 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <ProfileAvatarPicker
          hasCustomAvatar={hasCustomAvatar}
          previewName={draft.name}
          previewColor={draft.avatarColor}
          src={avatarSrc}
          className="h-14 w-14 text-2xl"
          onSelect={onAvatarSelect}
          onRemove={onAvatarRemove}
          onError={onAvatarError}
          saving={saving}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder="Profile name"
              aria-label="Profile name"
              maxLength={40}
              className="h-10 max-w-[220px] bg-background/55 text-base font-bold"
            />
            {!isNew && isCurrent ? (
              <span className="rounded-full bg-primary/10 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.06em] text-primary">
                Current profile
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            {draft.isChild
              ? "Watch history, favorites, ratings, and exclusions are filtered for this profile."
              : "Watch history and favorites stay separate, with full library access."}
          </p>
        </div>
        <div className="flex w-full items-center justify-between gap-3 rounded-xl bg-background/45 px-3 py-2.5 sm:w-auto sm:justify-start">
          <div className="min-w-0 text-left sm:text-right">
            <p className="text-xs font-semibold">
              {firstProfile
                ? "Owner"
                : ownerProfile
                  ? "Owner"
                  : selfAdultLimited
                    ? "Adult profile"
                    : forceChild
                      ? "Child profile"
                      : childRoleLocked
                        ? "Child profile"
                        : "Child account"}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              {firstProfile
                ? "Full household control"
                : ownerProfile
                  ? "Protected from other profiles"
                  : selfAdultLimited
                    ? "Name, picture, and language"
                    : forceChild
                      ? "New profiles from this account are kids"
                      : childRoleLocked
                        ? "Only the owner can make this an adult profile"
                        : "Apply content limits"}
            </p>
          </div>
          {firstProfile || ownerProfile ? (
            <span
              title="Owner profiles are always adult profiles"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
          ) : selfAdultLimited ? (
            <span
              title="Adults can edit their own name and profile picture"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
            </span>
          ) : (
            <Toggle
              checked={forceChild || childRoleLocked ? true : draft.isChild}
              onChange={(next) => update("isChild", next)}
              label="Child account"
              disabled={forceChild || childRoleLocked}
            />
          )}
        </div>
      </div>

      <div className="mt-4 border-t border-border/50 pt-4">
        <label htmlFor="profile-default-language" className="text-xs font-semibold">
          Default language
        </label>
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
          Picks the best available audio track and prefills subtitle searches.
        </p>
        <select
          id="profile-default-language"
          aria-label="Default language"
          value={draft.defaultLanguage}
          onChange={(event) => update("defaultLanguage", event.target.value)}
          className="mt-2.5 h-11 w-full max-w-xs rounded-lg bg-background/55 px-3 text-base outline-none ring-primary/60 focus:ring-2 sm:h-10 sm:text-sm"
        >
          {PROFILE_LANGUAGE_OPTIONS.map((language) => (
            <option key={language.code} value={language.code}>
              {language.name}
            </option>
          ))}
        </select>
      </div>

      {!selfAdultLimited ? (
        <div className="mt-4 border-t border-border/50 pt-4">
          <p className="text-xs font-semibold">Profile color</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Used as the fallback avatar when no photo is uploaded.
          </p>
          <div className="mt-2.5">
            <ColorPicker
              value={draft.avatarColor}
              onChange={(color) => update("avatarColor", color)}
              previewName={draft.name.trim() || "?"}
            />
          </div>
        </div>
      ) : null}

      {!selfAdultLimited ? (
        <>
          <div className="mt-4 border-t border-border/50 pt-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">Content ratings</p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  Titles above the allowed rating stay out of browsing, search, and Continue Watching.
                </p>
              </div>
            </div>

            <div className={cn("mt-3 space-y-3", !draft.isChild && "opacity-60")}>
              <div className="rounded-xl bg-background/45 p-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold">Movies</span>
                  <span className="text-[10px] font-medium text-muted-foreground">
                    Allowed up to {draft.movieRatingLimit}
                  </span>
                </div>
                <RatingChipRow
                  labels={MOVIE_RATINGS}
                  value={draft.movieRatingLimit}
                  onChange={(next) => update("movieRatingLimit", next)}
                  disabled={!draft.isChild}
                />
              </div>
              <div className="rounded-xl bg-background/45 p-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold">TV shows</span>
                  <span className="text-[10px] font-medium text-muted-foreground">
                    Allowed up to {draft.tvRatingLimit}
                  </span>
                </div>
                <RatingChipRow
                  labels={TV_RATINGS}
                  value={draft.tvRatingLimit}
                  onChange={(next) => update("tvRatingLimit", next)}
                  disabled={!draft.isChild}
                />
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-background/45 px-3 py-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold">Hide unrated titles</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    Recommended for child accounts because unknown ratings may be above the limit.
                  </p>
                </div>
                <Toggle
                  checked={draft.hideUnrated}
                  onChange={(next) => update("hideUnrated", next)}
                  label="Hide unrated titles"
                  disabled={!draft.isChild}
                />
              </div>
            </div>
          </div>

          <div className="mt-4 border-t border-border/50 pt-4">
            <p className="text-xs font-semibold">Adult PIN</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Optional 4–8 digit PIN required when this profile is selected. Leave blank to keep the current PIN.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                value={draft.pin}
                onChange={(event) => update("pin", event.target.value.replace(/\D/g, ""))}
                placeholder={detail?.hasPin ? "Change PIN" : "Set PIN (optional)"}
                aria-label="Profile PIN"
                className="h-10 max-w-[190px] bg-background/55 tracking-[0.2em] placeholder:tracking-normal"
              />
              {detail?.hasPin ? (
                <label className="group inline-flex cursor-pointer select-none items-center gap-2 text-[11px] font-medium text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={draft.removePin}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setDraft((current) => ({
                        ...current,
                        removePin: checked,
                        pin: checked ? "" : current.pin,
                      }));
                    }}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid h-4 w-4 shrink-0 place-items-center rounded-[5px] border transition-colors duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-primary/55 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background",
                      draft.removePin
                        ? "border-primary bg-primary text-primary-foreground shadow-[0_0_14px_hsl(var(--primary)/0.22)]"
                        : "border-border/80 bg-background/55 text-transparent group-hover:border-primary/55",
                    )}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                  </span>
                  Remove PIN
                </label>
              ) : null}
              {detail?.hasPin && !draft.removePin ? (
                <span className="rounded-full bg-accent/10 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.05em] text-accent">
                  PIN set
                </span>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/50 pt-4">
        <Button type="button" onClick={onSave} disabled={!canSave}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {isNew ? "Create profile" : "Save changes"}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-11 sm:h-9" onClick={onDiscard} disabled={saving}>
          {isNew ? "Clear" : "Discard"}
        </Button>
        {!isNew && detail && detail.id !== 1 && !isCurrent && onDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDelete}
            disabled={saving}
            className="ml-auto h-11 text-red-300 hover:bg-red-500/10 hover:text-red-200 sm:h-9"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Delete profile
          </Button>
        ) : null}
      </div>
    </div>
  );
}
