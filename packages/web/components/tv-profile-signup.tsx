"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, ShieldCheck, Users } from "lucide-react";
import {
  DEFAULT_PROFILE_LANGUAGE,
  PROFILE_AVATAR_COLORS,
  normalizeLanguageCode,
} from "@media-app/shared";
import { api, type UserProfile } from "@/lib/api";
import { ProfileAvatar } from "@/components/profile-avatar";
import { isServerOwner } from "@/lib/profile-owner";
import { cn } from "@/lib/utils";

const PIN_PATTERN = /^\d{4,8}$/;

function nextProfileColor(profiles: UserProfile[]): string {
  const used = new Set(profiles.map((profile) => profile.avatarColor));
  return PROFILE_AVATAR_COLORS.find((color) => !used.has(color)) ?? PROFILE_AVATAR_COLORS[0];
}

export function TvProfileSignupDialog({
  profiles,
  actor,
  onCancel,
  onCreated,
}: {
  profiles: UserProfile[];
  actor: UserProfile | null;
  onCancel: () => void;
  onCreated: (profile: UserProfile, pin?: string) => void;
}) {
  const firstProfile = profiles.length === 0;
  const canChooseAdult = firstProfile || isServerOwner(actor);
  const actorRequiresPin = Boolean(actor?.hasPin);
  const [name, setName] = useState("");
  const [avatarColor, setAvatarColor] = useState(() => nextProfileColor(profiles));
  const [isChild, setIsChild] = useState(!canChooseAdult);
  const [pin, setPin] = useState("");
  const [verifyPin, setVerifyPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nameRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Enter a profile name");
      nameRef.current?.focus({ preventScroll: true });
      return;
    }
    if (pin && !PIN_PATTERN.test(pin)) {
      setError("Profile PIN must be 4 to 8 digits");
      return;
    }
    if (actorRequiresPin && !PIN_PATTERN.test(verifyPin)) {
      setError("Enter your current 4 to 8 digit PIN");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const result = await api.createProfile({
        name: trimmedName,
        avatarColor,
        defaultLanguage: normalizeLanguageCode(actor?.defaultLanguage) ?? DEFAULT_PROFILE_LANGUAGE,
        isChild: canChooseAdult ? isChild : true,
        ...(pin ? { pin } : {}),
        ...(actorRequiresPin ? { verifyPin } : {}),
      });
      onCreated(result.profile, pin || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create profile");
      setSaving(false);
    }
  }

  const previewName = name.trim() || "New";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tv-profile-signup-title"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <form
        data-tv-row=""
        data-tv-content-row=""
        data-tv-flow-grid=""
        data-tv-focus-trap=""
        onSubmit={(event) => void handleSubmit(event)}
        className="max-h-[calc(100vh-1.5rem)] w-full max-w-2xl overflow-y-auto rounded-[24px] bg-card p-5 shadow-2xl ring-1 ring-border/80"
      >
        <div className="flex items-center gap-3.5">
          <ProfileAvatar name={previewName} color={avatarColor} className="h-14 w-14 text-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-primary">Profiles</p>
            <h2 id="tv-profile-signup-title" className="mt-0.5 text-xl font-extrabold tracking-[-0.035em]">
              {firstProfile ? "Create your profile" : "Add a profile"}
            </h2>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
              {firstProfile
                ? "This first profile becomes the household Owner."
                : canChooseAdult
                  ? "Pick a name and color now. You can adjust limits later."
                  : "New profiles from this account are Kids profiles."}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <label className="grid gap-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground">Profile name</span>
            <input
              ref={nameRef}
              data-tv-item=""
              tabIndex={0}
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter a name"
              aria-label="Profile name"
              autoComplete="off"
              maxLength={40}
              disabled={saving}
              className="tv-focus-button h-11 w-full rounded-xl bg-muted/50 px-4 text-base font-semibold outline-none ring-primary/60 placeholder:font-normal placeholder:text-muted-foreground focus:ring-2 disabled:opacity-60"
            />
          </label>

          <fieldset>
            <legend className="text-[11px] font-semibold text-muted-foreground">Profile color</legend>
            <div className="mt-1.5 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Profile color">
              {PROFILE_AVATAR_COLORS.map((color) => {
                const selected = avatarColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${color} profile color`}
                    data-tv-item=""
                    tabIndex={0}
                    disabled={saving}
                    onClick={() => setAvatarColor(color)}
                    className={cn(
                      "tv-focus-button rounded-lg p-0.5 transition-transform focus-visible:outline-none",
                      selected && "ring-2 ring-primary ring-offset-2 ring-offset-card",
                    )}
                  >
                    <ProfileAvatar name={previewName} color={color} className="h-9 w-9 text-sm" />
                  </button>
                );
              })}
            </div>
          </fieldset>

          {firstProfile ? (
            <div className="flex items-center gap-3 rounded-xl bg-primary/8 px-3.5 py-2.5 text-sm">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/12 text-primary">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-bold">Owner profile</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Full household control</span>
              </span>
            </div>
          ) : canChooseAdult ? (
            <fieldset>
              <legend className="text-[11px] font-semibold text-muted-foreground">Profile type</legend>
              <div className="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Profile type">
                {[
                  { child: false, title: "Adult", detail: "Full library access" },
                  { child: true, title: "Kids", detail: "PG and TV-PG limits" },
                ].map((option) => {
                  const selected = isChild === option.child;
                  return (
                    <button
                      key={option.title}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-tv-item=""
                      tabIndex={0}
                      disabled={saving}
                      onClick={() => setIsChild(option.child)}
                      className={cn(
                        "tv-focus-button rounded-xl px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none",
                        selected
                          ? "bg-primary/15 shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.55)]"
                          : "bg-muted/35 shadow-[inset_0_0_0_1px_rgba(210,239,234,0.1)] hover:bg-muted/50",
                      )}
                    >
                      <span className="block text-sm font-bold">{option.title}</span>
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">{option.detail}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : (
            <div className="flex items-center gap-3 rounded-xl bg-muted/35 px-3.5 py-2.5 text-sm">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-muted/70 text-muted-foreground">
                <Users className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-bold">Kids profile</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">PG and TV-PG limits by default</span>
              </span>
            </div>
          )}

          <div className={cn("grid gap-2.5", actorRequiresPin && "sm:grid-cols-2")}>
            <label className="grid gap-1.5">
              <span className="text-[11px] font-semibold text-muted-foreground">
                Profile PIN <span className="font-normal">(optional)</span>
              </span>
              <input
                data-tv-item=""
                tabIndex={0}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(event) => {
                  setPin(event.target.value.replace(/\D/g, ""));
                  if (error) setError(null);
                }}
                placeholder="4–8 digits"
                aria-label="New profile PIN"
                maxLength={8}
                disabled={saving}
                className="tv-focus-button h-11 w-full rounded-xl bg-muted/50 px-4 text-base tracking-[0.18em] outline-none ring-primary/60 placeholder:tracking-normal placeholder:text-muted-foreground focus:ring-2 disabled:opacity-60"
              />
            </label>
            {actorRequiresPin ? (
              <label className="grid gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Your PIN <span className="font-normal">(required)</span>
                </span>
                <input
                  data-tv-item=""
                  tabIndex={0}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={verifyPin}
                  onChange={(event) => {
                    setVerifyPin(event.target.value.replace(/\D/g, ""));
                    if (error) setError(null);
                  }}
                  placeholder="Confirm your PIN"
                  aria-label="Your current profile PIN"
                  maxLength={8}
                  disabled={saving}
                  className="tv-focus-button h-11 w-full rounded-xl bg-muted/50 px-4 text-base tracking-[0.18em] outline-none ring-primary/60 placeholder:tracking-normal placeholder:text-muted-foreground focus:ring-2 disabled:opacity-60"
                />
              </label>
            ) : null}
          </div>
        </div>

        {error ? (
          <p className="mt-3 rounded-xl bg-red-500/10 px-3.5 py-2 text-xs text-red-300" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            data-tv-item=""
            tabIndex={0}
            disabled={saving}
            onClick={onCancel}
            className="tv-focus-button inline-flex h-11 items-center justify-center rounded-xl bg-muted/60 px-5 text-sm font-semibold text-foreground disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-tv-item=""
            tabIndex={0}
            disabled={saving || !name.trim()}
            className="tv-focus-button inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
            Create profile
          </button>
        </div>
      </form>
    </div>
  );
}
