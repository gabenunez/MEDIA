"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, ChevronRight, Loader2, Users } from "lucide-react";
import { api } from "@/lib/api";
import { ProfileAvatarPicker } from "@/components/profile-avatar-picker";
import { useProfiles } from "@/components/profile-provider";
import { routes } from "@/lib/routes";

type PendingAvatarAction = "upload" | "remove" | null;

export function SettingsProfileEntry() {
  const { profiles, currentProfile, upsertProfile } = useProfiles();
  const verifyPinRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAvatarAction>(null);
  const [verifyPinOpen, setVerifyPinOpen] = useState(false);
  const [verifyPin, setVerifyPin] = useState("");
  const [verifyPinError, setVerifyPinError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function clearPending() {
    setVerifyPinOpen(false);
    setVerifyPin("");
    setVerifyPinError(null);
    setPendingAction(null);
    setSelectedFile(null);
    setPreviewUrl(null);
  }

  useEffect(() => {
    if (!verifyPinOpen) return;
    const frame = requestAnimationFrame(() => verifyPinRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || saving) return;
      clearPending();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [saving, verifyPinOpen]);

  async function uploadProfilePicture(file: File, pin?: string) {
    if (!currentProfile) return;
    setSaving(true);
    if (pin !== undefined) setVerifyPinError(null);
    else setError(null);
    try {
      const result = await api.uploadProfileAvatar(currentProfile.id, file, pin);
      upsertProfile(result.profile);
      clearPending();
      setError(null);
      setMessage("Profile picture updated.");
    } catch (err) {
      const nextError = err instanceof Error ? err.message : "Could not update profile picture";
      if (pin !== undefined) setVerifyPinError(nextError);
      else {
        setError(nextError);
        clearPending();
      }
    } finally {
      setSaving(false);
    }
  }

  async function removeProfilePicture(pin?: string) {
    if (!currentProfile) return;
    setSaving(true);
    if (pin !== undefined) setVerifyPinError(null);
    else setError(null);
    try {
      const result = await api.deleteProfileAvatar(currentProfile.id, pin);
      upsertProfile(result.profile);
      clearPending();
      setError(null);
      setMessage("Profile picture removed.");
    } catch (err) {
      const nextError = err instanceof Error ? err.message : "Could not remove profile picture";
      if (pin !== undefined) setVerifyPinError(nextError);
      else {
        setError(nextError);
        clearPending();
      }
    } finally {
      setSaving(false);
    }
  }

  function choosePicture(file: File, nextPreviewUrl: string) {
    if (!currentProfile) {
      URL.revokeObjectURL(nextPreviewUrl);
      return;
    }
    setSelectedFile(file);
    setPreviewUrl(nextPreviewUrl);
    setPendingAction("upload");
    setMessage(null);
    setError(null);
    if (currentProfile.hasPin) {
      setVerifyPin("");
      setVerifyPinError(null);
      setVerifyPinOpen(true);
    } else {
      void uploadProfilePicture(file);
    }
  }

  function chooseRemove() {
    if (!currentProfile) return;
    setSelectedFile(null);
    setPreviewUrl(null);
    setPendingAction("remove");
    setMessage(null);
    setError(null);
    if (currentProfile.hasPin) {
      setVerifyPin("");
      setVerifyPinError(null);
      setVerifyPinOpen(true);
    } else {
      void removeProfilePicture();
    }
  }

  if (profiles.length === 0) {
    return (
      <Link
        href={routes.profiles()}
        className="group flex min-h-16 items-center gap-3 rounded-2xl bg-card/82 px-4 py-3 shadow-[0_18px_46px_rgba(0,0,0,0.16)] transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Users className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className="text-[15px] font-semibold">Profiles</span>
          <span className="text-[11px] text-muted-foreground">Not set up</span>
        </span>
        <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-muted/75 px-3 text-xs font-semibold text-foreground transition-colors group-hover:bg-muted">
          <span className="hidden sm:inline">Set up profiles</span>
          <span className="sm:hidden">Set up</span>
          <ChevronRight className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
        </span>
      </Link>
    );
  }

  if (!currentProfile) return null;

  const avatarSrc = previewUrl ?? currentProfile.avatarPath;
  const canSubmitPin = verifyPin.length >= 4 &&
    !saving &&
    (pendingAction === "remove" || Boolean(selectedFile));

  return (
    <div className="rounded-2xl bg-card/82 px-4 py-3 shadow-[0_18px_46px_rgba(0,0,0,0.16)]">
      <div className="flex items-center gap-3">
        <ProfileAvatarPicker
          hasCustomAvatar={Boolean(avatarSrc)}
          previewName={currentProfile.name}
          previewColor={currentProfile.avatarColor}
          src={avatarSrc}
          className="h-12 w-12 text-xl"
          onSelect={choosePicture}
          onRemove={chooseRemove}
          onError={(nextError) => {
            setMessage(null);
            setError(nextError);
          }}
          saving={saving}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{currentProfile.name}</p>
          <p className="text-[11px] text-muted-foreground">
            Click your icon to update your profile picture.
          </p>
        </div>
        <span className="hidden text-[10px] font-medium text-muted-foreground sm:inline">
          {currentProfile.id === 1 ? "Owner" : "Adult"}
        </span>
      </div>

      {message ? <p className="mt-2 text-xs text-accent" role="status">{message}</p> : null}
      {error ? <p className="mt-2 text-xs text-red-400" role="alert">{error}</p> : null}

      {verifyPinOpen ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!saving) clearPending();
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-verify-profile-pin-title"
            className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl ring-1 ring-border/80"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const pin = verifyPin.trim();
              if (!canSubmitPin) return;
              if (pendingAction === "remove") void removeProfilePicture(pin);
              else if (selectedFile) void uploadProfilePicture(selectedFile, pin);
            }}
          >
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Camera className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="settings-verify-profile-pin-title" className="text-lg font-bold">Verify your PIN</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Enter {currentProfile.name}&apos;s PIN to {pendingAction === "remove" ? "remove your profile picture" : "update your profile picture"}.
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
                onClick={clearPending}
                className="inline-flex h-10 items-center rounded-xl bg-muted/60 px-4 text-sm font-semibold text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmitPin}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {pendingAction === "remove" ? "Verify and remove" : "Verify and upload"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
