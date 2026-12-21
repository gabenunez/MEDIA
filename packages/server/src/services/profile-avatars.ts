import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { PROFILE_AVATAR_MAX_BYTES } from "@media-app/shared";

const AVATAR_PREFIX = "profile-avatar-";
const AVATAR_SIZE = 512;

export class ProfileAvatarService {
  constructor(private readonly dataDir: string) {}

  private get imageDir(): string {
    return path.join(this.dataDir, "cache", "images");
  }

  private filenameFor(avatarPath: string | null | undefined): string | null {
    if (!avatarPath?.startsWith("/api/images/")) return null;
    const filename = path.basename(avatarPath);
    if (filename !== avatarPath.slice("/api/images/".length)) return null;
    if (!filename.startsWith(AVATAR_PREFIX) || !filename.endsWith(".webp")) return null;
    return filename;
  }

  async save(profileId: number, input: Buffer): Promise<string> {
    if (input.length === 0) throw new Error("Choose an image to upload.");
    if (input.length > PROFILE_AVATAR_MAX_BYTES) {
      throw new Error("Profile pictures must be 5 MB or smaller.");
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
    try {
      fs.unlinkSync(path.join(this.imageDir, filename));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("Failed to remove profile avatar:", err);
      }
    }
  }
}
