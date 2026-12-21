"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Trash2, Upload } from "lucide-react";
import {
  PROFILE_AVATAR_MAX_BYTES,
  PROFILE_AVATAR_MIME_TYPES,
} from "@media-app/shared";
import { ProfileAvatarCropper } from "@/components/profile-avatar-cropper";
import { ProfileAvatar } from "@/components/profile-avatar";
import { cn } from "@/lib/utils";

const ACCEPT = PROFILE_AVATAR_MIME_TYPES.join(",");

export function validateProfileAvatarFile(file: File): string | null {
  if (!(PROFILE_AVATAR_MIME_TYPES as readonly string[]).includes(file.type)) {
    return "Choose a JPG, PNG, WebP, or GIF image.";
  }
  if (file.size > PROFILE_AVATAR_MAX_BYTES) {
    return "Profile pictures must be 5 MB or smaller.";
  }
  return null;
}

export function ProfileAvatarPicker({
  hasCustomAvatar,
  previewName,
  previewColor,
  src,
  className,
  textClassName,
  onSelect,
  onRemove,
  onError,
  saving = false,
}: {
  hasCustomAvatar: boolean;
  previewName: string;
  previewColor: string;
  src?: string | null;
  className?: string;
  textClassName?: string;
  onSelect: (file: File, previewUrl: string) => void;
  onRemove: () => void;
  onError: (message: string) => void;
  saving?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={`Change ${previewName.trim() || "profile"} picture`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        disabled={saving}
        onClick={() => setMenuOpen((open) => !open)}
        className={cn(
          "group relative block rounded-[28%] outline-none transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-wait disabled:opacity-70",
          className,
        )}
      >
        <ProfileAvatar
          name={previewName || "?"}
          color={previewColor}
          src={src}
          className={className}
          textClassName={textClassName}
        />
        <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-card">
          <Camera className="h-3 w-3" aria-hidden="true" />
        </span>
      </button>

      {menuOpen ? (
        <div
          role="menu"
          className="absolute left-0 top-[calc(100%+10px)] z-[80] w-44 rounded-xl bg-card p-1.5 shadow-[0_18px_46px_rgba(0,0,0,0.45)] ring-1 ring-border/80"
        >
          <button
            type="button"
            role="menuitem"
            disabled={saving}
            onClick={() => {
              setMenuOpen(false);
              inputRef.current?.click();
            }}
            className="flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Upload className="h-4 w-4 text-primary" aria-hidden="true" />
            Upload photo
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={saving || !hasCustomAvatar}
            onClick={() => {
              setMenuOpen(false);
              onRemove();
            }}
            className="flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Remove photo
          </button>
        </div>
      ) : null}

      <input
        ref={inputRef}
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
            onError(validationError);
            return;
          }
          onError("");
          setCropFile(file);
        }}
      />

      {cropFile ? (
        <ProfileAvatarCropper
          file={cropFile}
          previewName={previewName}
          previewColor={previewColor}
          onCancel={() => setCropFile(null)}
          onApply={(file, previewUrl) => {
            setCropFile(null);
            onSelect(file, previewUrl);
          }}
        />
      ) : null}
    </div>
  );
}
