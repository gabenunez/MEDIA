"use client";

import { useRef, useState } from "react";
import { Loader2, Trash2, Upload } from "lucide-react";
import {
  PROFILE_AVATAR_MAX_BYTES,
  PROFILE_AVATAR_MIME_TYPES,
} from "@media-app/shared";
import { ProfileAvatarCropper } from "@/components/profile-avatar-cropper";
import { Button } from "@/components/ui/button";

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
  onSelect,
  onRemove,
  onError,
  saving = false,
}: {
  hasCustomAvatar: boolean;
  previewName: string;
  previewColor: string;
  onSelect: (file: File, previewUrl: string) => void;
  onRemove: () => void;
  onError: (message: string) => void;
  saving?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  return (
    <div className="mt-4 border-t border-border/50 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold">Profile picture</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => inputRef.current?.click()}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            Upload photo
          </Button>
          {hasCustomAvatar ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={onRemove}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove
            </Button>
          ) : null}
        </div>
      </div>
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
      <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
        JPG, PNG, WebP, or GIF up to 5 MB. Cropped square and optimized automatically.
      </p>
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
