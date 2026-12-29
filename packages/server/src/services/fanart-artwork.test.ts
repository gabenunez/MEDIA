import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "@media-app/shared";
import { FanartArtworkService } from "./fanart-artwork.js";
import type { MetadataService } from "./metadata.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("FanartArtworkService inline logos", () => {
  it("reuses the processed Home logo instead of reading and base64 encoding it again", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "media-fanart-inline-"));
    roots.push(dataDir);
    const logoDir = path.join(dataDir, "cache", "logos");
    fs.mkdirSync(logoDir, { recursive: true });
    const presentation = path.join(logoDir, "v2-movie-50-en-readable-v5.png");
    const inline = `${presentation}.inline-v1.webp`;
    const webp = await sharp({
      create: { width: 320, height: 106, channels: 4, background: { r: 20, g: 40, b: 50, alpha: 1 } },
    }).webp().toBuffer();
    fs.writeFileSync(presentation, webp);
    fs.writeFileSync(inline, webp);

    const config = {
      metadata: { fanart_api_key: "test-key", language: "en-US" },
      data_dir: dataDir,
    } as AppConfig;
    const service = new FanartArtworkService(config, {
      getTvdbId: async () => null,
    } as unknown as Pick<MetadataService, "getTvdbId">);
    const item = { type: "movie" as const, tmdbId: 50 };

    const first = await service.cachedLogo(item, { prepareInline: true });
    expect(first?.dataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(first?.inlineSize).toEqual({ width: 320, height: 106 });

    fs.rmSync(inline);
    const second = await service.cachedLogo(item, { prepareInline: true });
    expect(second).toEqual(first);
  });
});
