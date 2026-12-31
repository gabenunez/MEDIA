"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronRight,
  Loader2,
  Plus,
  Users,
} from "lucide-react";
import { useProfiles } from "@/components/profile-provider";
import { ProfileAvatar } from "@/components/profile-avatar";
import { TvSpatialNav } from "@/components/tv/tv-spatial-nav";
import { TvProfileSignupDialog } from "@/components/tv-profile-signup";
import { focusTvItem } from "@/lib/tv-focus";
import { invalidateApiCache } from "@/lib/api-cache";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { useTvMode } from "@/lib/tv-mode";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { api, type UserProfile } from "@/lib/api";

export function ProfileChooser({
  mode,
  insideTvShell = false,
}: {
  mode: "gate" | "page";
  insideTvShell?: boolean;
}) {
  const router = useRouter();
  const isTv = useTvMode();
  const { profiles, currentProfile, selected, switchProfile, upsertProfile } = useProfiles();
  const containerRef = useRef<HTMLDivElement>(null);
  const pinInputRef = useRef<HTMLInputElement>(null);
  const [pinProfile, setPinProfile] = useState<UserProfile | null>(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [addProfileOpen, setAddProfileOpen] = useState(false);

  const canManage = Boolean(currentProfile && !currentProfile.isChild);
  const firstProfile = profiles.length === 0;
  const canAddProfile = canManage || (isTv && firstProfile);
  const modalOpen = Boolean(pinProfile || addProfileOpen);

  useEffect(() => {
    if (!isTv) return;
    markTvBootContentReady();
    const frame = requestAnimationFrame(() => {
      const target =
        containerRef.current?.querySelector<HTMLElement>(
          "[data-profile-grid] [data-tv-item]",
        ) ?? containerRef.current?.querySelector<HTMLElement>("[data-tv-item]");
      if (target) focusTvItem(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [isTv]);

  useEffect(() => {
    if (!pinProfile) return;
    const frame = requestAnimationFrame(() => {
      pinInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pinProfile]);

  async function enterProfile(profile: UserProfile, pinValue?: string) {
    setBusyId(profile.id);
    setPinError(null);
    try {
      await switchProfile(profile.id, pinValue);
      // Warm the newly selected profile before routing Home so the previous
      // profile's catalog is never painted and the switch feels immediate.
      await api.getHome().catch(() => undefined);
      setPinProfile(null);
      setPin("");
      if (isTv || mode === "page" || (selected && profile.id === currentProfile?.id)) {
        router.replace(routes.home());
      }
    } catch (err) {
      setPinError(err instanceof Error ? err.message : "Could not switch profile");
    } finally {
      setBusyId(null);
    }
  }

  function chooseProfile(profile: UserProfile) {
    if (busyId != null) return;
    if (selected && profile.id === currentProfile?.id) {
      if (mode === "page") router.replace(routes.home());
      return;
    }
    if (profile.hasPin) {
      setPin("");
      setPinError(null);
      setPinProfile(profile);
      return;
    }
    void enterProfile(profile);
  }

  function handleAddProfile() {
    if (!canAddProfile) return;
    if (isTv) {
      setNotice(null);
      setAddProfileOpen(true);
      return;
    }
    if (profiles.length > 1 && !selected) {
      setNotice("Choose a profile first to manage profiles.");
      return;
    }
    router.push(routes.profiles());
  }

  function handleProfileCreated(profile: UserProfile, pinValue?: string) {
    upsertProfile(profile);
    invalidateApiCache();
    setAddProfileOpen(false);
    void enterProfile(profile, pinValue);
  }

  const chooser = (
    <div
      ref={containerRef}
      data-profile-chooser=""
      data-tv-scroll-viewport={isTv ? "" : undefined}
      data-tv-focus-trap={isTv ? "" : undefined}
      className={cn(
        "fixed inset-0 z-[70] overflow-y-auto bg-background text-foreground",
        isTv && "tv-ui !overflow-y-auto",
      )}
    >
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_75%_15%,rgba(47,255,229,0.12),transparent_34%),radial-gradient(ellipse_at_12%_90%,rgba(217,255,92,0.05),transparent_28%)]" />
      <div className="pointer-events-none fixed inset-0 opacity-20 [background-image:linear-gradient(rgba(47,255,229,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(47,255,229,0.08)_1px,transparent_1px)] [background-size:86px_86px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_72%)]" />

      <div className="relative mx-auto flex min-h-full w-full max-w-6xl flex-col px-5 py-6 sm:px-8 lg:px-10">
        <header
          className="flex items-center justify-between gap-4"
          inert={modalOpen ? true : undefined}
          aria-hidden={modalOpen ? true : undefined}
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 items-center text-2xl font-black tracking-[-0.08em]">
              <span className="text-primary">M</span>
              <span className="text-accent">!</span>
            </span>
            <span className="hidden text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground sm:inline">
              Profiles
            </span>
          </div>
          {mode === "page" && canManage && !isTv ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => router.push(routes.profiles())}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                Manage profiles
              </button>
            </div>
          ) : null}
        </header>

        <main
          className={cn("flex flex-1 flex-col items-center justify-center", isTv ? "py-2" : "py-8")}
          inert={modalOpen ? true : undefined}
          aria-hidden={modalOpen ? true : undefined}
        >
          <p className={cn("font-extrabold uppercase tracking-[0.2em] text-primary", isTv ? "text-[9px]" : "text-[11px]")}>
            {isTv ? "MEDIA!" : "Profiles"}
          </p>
          <h1 className={cn("text-center font-extrabold tracking-[-0.055em]", isTv ? "mt-2 text-[clamp(1.75rem,6vh,2.8rem)]" : "mt-3 text-4xl sm:text-5xl")}>
            Who&apos;s watching?
          </h1>
          <div
            data-profile-grid=""
            data-tv-row={isTv ? "" : undefined}
            data-tv-content-row={isTv ? "" : undefined}
            data-tv-flow-grid={isTv ? "" : undefined}
            className={cn(
              "flex w-full flex-wrap items-stretch justify-center",
              isTv ? "mt-4 max-w-none gap-3" : "mt-9 max-w-5xl gap-4",
            )}
          >
            {profiles.map((profile) => {
              const isCurrent = selected && profile.id === currentProfile?.id;
              const busy = busyId === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  data-tv-item={isTv ? "" : undefined}
                  tabIndex={isTv ? 0 : undefined}
                  aria-label={`${profile.name}${profile.hasPin ? ". PIN required." : "."}`}
                  onClick={() => chooseProfile(profile)}
                  disabled={busy}
                  className={cn(
                    "group relative flex flex-col items-center rounded-3xl bg-card/85 text-center shadow-[inset_0_0_0_1px_rgba(210,239,234,0.08),0_18px_46px_rgba(0,0,0,0.22)] transition duration-150 hover:-translate-y-0.5 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
                    isTv
                      ? "tv-focus-card min-h-[min(15rem,39vh)] flex-[1_1_8rem] min-w-[8rem] max-w-[13rem] justify-center px-3 py-3.5"
                      : "w-[13.5rem] max-w-full shrink-0 px-5 py-6",
                  )}
                >
                  {isCurrent ? (
                    <span className="absolute right-3 top-3 grid h-6 w-6 place-items-center rounded-full bg-primary/12 text-primary">
                      <Check className="h-3.5 w-3.5" strokeWidth={2.8} aria-hidden="true" />
                    </span>
                  ) : null}
                  {busy ? (
                    <span className="absolute inset-0 z-10 grid place-items-center rounded-[inherit] bg-card/70">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
                    </span>
                  ) : null}
                  <ProfileAvatar
                    name={profile.name}
                    color={profile.avatarColor}
                    src={profile.avatarPath}
                    className={isTv ? "h-[clamp(3.25rem,10vh,5rem)] w-[clamp(3.25rem,10vh,5rem)] text-3xl" : "h-20 w-20 text-4xl"}
                  />
                  <span className={cn("font-bold tracking-[-0.025em]", isTv ? "mt-3 text-base" : "mt-4 text-lg sm:text-xl")}>
                    {profile.name}
                  </span>
                </button>
              );
            })}

            {canAddProfile ? (
              <button
                type="button"
                data-tv-item={isTv ? "" : undefined}
                tabIndex={isTv ? 0 : undefined}
                onClick={handleAddProfile}
                className={cn(
                  "flex flex-col items-center justify-center rounded-3xl bg-card/35 text-center shadow-[inset_0_0_0_1px_rgba(210,239,234,0.14)] transition hover:bg-card/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
                  isTv
                    ? "tv-focus-card min-h-[min(15rem,39vh)] flex-[1_1_8rem] min-w-[8rem] max-w-[9.5rem] px-3 py-3.5"
                    : "w-[9.5rem] max-w-full shrink-0 px-4 py-6",
                )}
              >
                <span className={cn("grid place-items-center rounded-2xl bg-muted/75 text-muted-foreground shadow-[inset_0_0_0_1px_rgba(210,239,234,0.1)]", isTv ? "h-10 w-10" : "h-14 w-14")}>
                  <Plus className={isTv ? "h-5 w-5" : "h-6 w-6"} aria-hidden="true" />
                </span>
                <span className={cn("font-semibold text-foreground/85", isTv ? "mt-2 text-xs" : "mt-3 text-sm")}>
                  {isTv && firstProfile ? "Create profile" : "Add profile"}
                </span>
                <span className={cn("text-muted-foreground", isTv ? "mt-0.5 text-[9px]" : "mt-1 text-[10px]")}>
                  {isTv
                    ? firstProfile
                      ? "Become the Owner"
                      : "New household profile"
                    : "Family member or guest"}
                </span>
              </button>
            ) : null}
          </div>

        </main>

      </div>

      {notice ? (
        <div className="fixed bottom-6 left-1/2 z-[85] -translate-x-1/2 rounded-xl bg-card px-4 py-2.5 text-xs shadow-2xl ring-1 ring-border/80">
          {notice}
        </div>
      ) : null}

      {pinProfile ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            data-tv-row={isTv ? "" : undefined}
            data-tv-content-row={isTv ? "" : undefined}
            data-tv-flow-grid={isTv ? "" : undefined}
            data-tv-focus-trap={isTv ? "" : undefined}
            onSubmit={(event) => {
              event.preventDefault();
              if (!pin.trim()) return;
              void enterProfile(pinProfile, pin);
            }}
            className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl ring-1 ring-border/80"
          >
            <div className="flex items-start gap-3">
              <ProfileAvatar
                name={pinProfile.name}
                color={pinProfile.avatarColor}
                src={pinProfile.avatarPath}
                className="h-11 w-11 text-lg"
              />
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">Enter PIN for {pinProfile.name}</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  An adult PIN is required to open this profile.
                </p>
              </div>
            </div>
            <input
              ref={pinInputRef}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              placeholder="4–8 digit PIN"
              aria-label={`PIN for ${pinProfile.name}`}
              data-tv-item={isTv ? "" : undefined}
              tabIndex={isTv ? 0 : undefined}
              className={cn(
                "mt-5 flex h-12 w-full rounded-xl bg-muted/50 px-4 text-base tracking-[0.25em] outline-none ring-primary/60 placeholder:tracking-normal focus:ring-2",
                isTv && "tv-focus-button",
              )}
            />
            {pinError ? (
              <p className="mt-2 text-xs text-red-400" role="alert">{pinError}</p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                data-tv-item={isTv ? "" : undefined}
                tabIndex={isTv ? 0 : undefined}
                onClick={() => {
                  setPinProfile(null);
                  setPin("");
                  setPinError(null);
                }}
                className={cn(
                  "inline-flex h-10 items-center rounded-xl bg-muted/60 px-4 text-sm font-semibold text-foreground",
                  isTv && "tv-focus-button",
                )}
              >
                Cancel
              </button>
              <button
                type="submit"
                data-tv-item={isTv ? "" : undefined}
                tabIndex={isTv ? 0 : undefined}
                disabled={pin.length < 4 || busyId === pinProfile.id}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50",
                  isTv && "tv-focus-button",
                )}
              >
                {busyId === pinProfile.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Unlock
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {addProfileOpen ? (
        <TvProfileSignupDialog
          profiles={profiles}
          actor={currentProfile}
          onCancel={() => setAddProfileOpen(false)}
          onCreated={handleProfileCreated}
        />
      ) : null}
    </div>
  );

  if (isTv && !insideTvShell) {
    return <TvSpatialNav>{chooser}</TvSpatialNav>;
  }
  return chooser;
}
