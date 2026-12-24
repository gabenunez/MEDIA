import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { PROFILE_AVATAR_MAX_BYTES } from "@media-app/shared";

const AVATAR_PREFIX = "profile-avatar-";
const AVATAR_SIZE = 512;

export function isProfileAvatarFilename(filename: string): boolean {
  return filename.startsWith(AVATAR_PREFIX) && filename.endsWith(".webp");
}

export function profileAvatarDirectory(dataDir: string): string {
  return path.join(dataDir, "profile-avatars");
}

export function legacyProfileAvatarDirectory(dataDir: string): string {
  return path.join(dataDir, "cache", "images");
}

export function resolveProfileAvatarFile(dataDir: string, filename: string): string | null {
  if (!isProfileAvatarFilename(filename) || filename !== path.basename(filename)) return null;
  const durablePath = path.join(profileAvatarDirectory(dataDir), filename);
  if (fs.existsSync(durablePath)) return durablePath;
  const legacyPath = path.join(legacyProfileAvatarDirectory(dataDir), filename);
  return fs.existsSync(legacyPath) ? legacyPath : null;
}

export class ProfileAvatarService {
  constructor(private readonly dataDir: string) {
    fs.mkdirSync(this.imageDir, { recursive: true });
    this.migrateLegacyAvatars();
  }

  private get imageDir(): string {
    return profileAvatarDirectory(this.dataDir);
  }

  private get legacyImageDir(): string {
    return legacyProfileAvatarDirectory(this.dataDir);
  }

  isAvailable(avatarPath: string | null | undefined): boolean {
    const filename = this.filenameFor(avatarPath);
    return Boolean(filename && resolveProfileAvatarFile(this.dataDir, filename));
  }

  private filenameFor(avatarPath: string | null | undefined): string | null {
    if (!avatarPath?.startsWith("/api/images/")) return null;
    const filename = path.basename(avatarPath);
    if (filename !== avatarPath.slice("/api/images/".length)) return null;
    if (!isProfileAvatarFilename(filename)) return null;
    return filename;
  }

  private migrateLegacyAvatars(): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(this.legacyImageDir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("Failed to inspect legacy profile avatars:", err);
      }
      return;
    }

    for (const entry of entries) {
      if (!entry.isFile() || !isProfileAvatarFilename(entry.name)) continue;
      const source = path.join(this.legacyImageDir, entry.name);
      const target = path.join(this.imageDir, entry.name);
      if (fs.existsSync(target)) {
        this.removeFile(source);
        continue;
      }
      try {
        fs.renameSync(source, target);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EXDEV") {
          try {
            fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
            this.removeFile(source);
          } catch (copyErr) {
            console.warn("Failed to migrate legacy profile avatar:", entry.name, copyErr);
          }
        } else if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
          console.warn("Failed to migrate legacy profile avatar:", entry.name, err);
        }
      }
    }
  }

  private removeFile(filePath: string): void {
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("Failed to remove profile avatar:", err);
      }
    }
  }

  async save(profileId: number, input: Buffer): Promise<string> {
    if (input.length === 0) throw new Error("Choose an image to upload.");
    if (input.length > PROFILE_AVATAR_MAX_BYTES) {
      throw new Error("Profile picture upload is too large.");
    }

    let output: Buffer;
    try {
      output = await sharp(input, {
        animated: false,
        limitInputPixels: 4096 * 4096,
      })
        .rotate()
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
        .webp({ lossless: true, effort: 4 })
        .toBuffer();
    } catch {
      throw new Error("Upload a valid JPG, PNG, WebP, or GIF image.");
    }

    fs.mkdirSync(this.imageDir, { recursive: true });
    const filename = `${AVATAR_PREFIX}${profileId}-${randomUUID()}.webp`;
    await fs.promises.writeFile(path.join(this.imageDir, filename), output, { flag: "wx" });
    return `/api/images/${filename}`;
  }

  delete(avatarPath: string | null | undefined): void {
    const filename = this.filenameFor(avatarPath);
    if (!filename) return;
    this.removeFile(path.join(this.imageDir, filename));
    this.removeFile(path.join(this.legacyImageDir, filename));
  }
}
