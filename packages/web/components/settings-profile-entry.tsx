"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, ChevronRight, Loader2, Users } from "lucide-react";
import { PROFILE_AVATAR_MIME_TYPES } from "@media-app/shared";
import { api } from "@/lib/api";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ProfileAvatarCropper } from "@/components/profile-avatar-cropper";
import { validateProfileAvatarFile } from "@/components/profile-avatar-picker";
import { useProfiles } from "@/components/profile-provider";
import { routes } from "@/lib/routes";

const ACCEPT = PROFILE_AVATAR_MIME_TYPES.join(",");

export function SettingsProfileEntry() {
  const { profiles, currentProfile, upsertProfile } = useProfiles();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const verifyPinRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [verifyPinOpen, setVerifyPinOpen] = useState(false);
  const [verifyPin, setVerifyPin] = useState("");
  const [verifyPinError, setVerifyPinError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    if (!verifyPinOpen) return;
    const frame = requestAnimationFrame(() => verifyPinRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || saving) return;
      setVerifyPinOpen(false);
      setVerifyPin("");
      setVerifyPinError(null);
      setSelectedFile(null);
      setPreviewUrl(null);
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
      setVerifyPinOpen(false);
      setVerifyPin("");
      setVerifyPinError(null);
      setSelectedFile(null);
      setPreviewUrl(null);
      setError(null);
      setMessage("Profile picture updated.");
    } catch (err) {
      const nextError = err instanceof Error ? err.message : "Could not update profile picture";
      if (pin !== undefined) {
        setVerifyPinError(nextError);
      } else {
        setError(nextError);
        setSelectedFile(null);
        setPreviewUrl(null);
      }
    } finally {
      setSaving(false);
    }
  }

  function acceptCroppedPicture(file: File, nextPreviewUrl: string) {
    if (!currentProfile) {
      URL.revokeObjectURL(nextPreviewUrl);
      return;
    }
    setCropFile(null);
    setSelectedFile(file);
    setPreviewUrl(nextPreviewUrl);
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

  return (
    <div className="rounded-2xl bg-card/82 px-4 py-3 shadow-[0_18px_46px_rgba(0,0,0,0.16)]">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={`Change ${currentProfile.name}'s profile picture`}
          disabled={saving}
          onClick={() => fileInputRef.current?.click()}
          className="group relative h-12 w-12 shrink-0 rounded-[28%] outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-wait"
        >
          <ProfileAvatar
            name={currentProfile.name}
            color={currentProfile.avatarColor}
            src={previewUrl ?? currentProfile.avatarPath}
            className="h-12 w-12 text-xl"
          />
          <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-card">
            <Camera className="h-3 w-3" aria-hidden="true" />
          </span>
          {saving ? (
            <span className="absolute inset-0 grid place-items-center rounded-[28%] bg-black/55 text-white">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            </span>
          ) : null}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{currentProfile.name}</p>
          <p className="text-[11px] text-muted-foreground">
            Click your icon to change your profile picture.
          </p>
        </div>
        <span className="hidden text-[10px] font-medium text-muted-foreground sm:inline">
          {currentProfile.id === 1 ? "Owner" : "Adult"}
        </span>
      </div>

      {message ? <p className="mt-2 text-xs text-accent" role="status">{message}</p> : null}
      {error ? <p className="mt-2 text-xs text-red-400" role="alert">{error}</p> : null}

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        aria-label="Upload profile picture"
        className="sr-only"
        disabled={saving}
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          event.target.value = "";
          if (!file) return;
          const validationError = validateProfileAvatarFile(file);
          if (validationError) {
            setMessage(null);
            setError(validationError);
            return;
          }
          setMessage(null);
          setError(null);
          setCropFile(file);
        }}
      />

      {cropFile ? (
        <ProfileAvatarCropper
          file={cropFile}
          previewName={currentProfile.name}
          previewColor={currentProfile.avatarColor}
          onCancel={() => setCropFile(null)}
          onApply={acceptCroppedPicture}
        />
      ) : null}

      {verifyPinOpen ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => {
            if (saving) return;
            setVerifyPinOpen(false);
            setVerifyPin("");
            setVerifyPinError(null);
            setSelectedFile(null);
            setPreviewUrl(null);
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
              if (pin.length < 4 || !selectedFile || saving) return;
              void uploadProfilePicture(selectedFile, pin);
            }}
          >
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Camera className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="settings-verify-profile-pin-title" className="text-lg font-bold">Verify your PIN</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Enter {currentProfile.name}&apos;s PIN to update your profile picture.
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
                  setVerifyPinOpen(false);
                  setVerifyPin("");
                  setVerifyPinError(null);
                  setSelectedFile(null);
                  setPreviewUrl(null);
                }}
                className="inline-flex h-10 items-center rounded-xl bg-muted/60 px-4 text-sm font-semibold text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifyPin.length < 4 || !selectedFile || saving}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Verify and upload
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
