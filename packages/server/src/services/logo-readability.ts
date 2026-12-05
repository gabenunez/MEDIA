import sharp from "sharp";

type Rgb = readonly [number, number, number];
const BACKINGS = [
  { rgb: [11, 16, 23], fill: "#0b1017" },
  { rgb: [247, 245, 239], fill: "#f7f5ef" },
] as const;
const MIN_CONTRAST = 4.5;
const MIN_READABLE_SHARE = 0.7;

const linear = Array.from({ length: 256 }, (_, value) => {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b];
}

function readableShare(data: Buffer, background: Rgb): number {
  const base = luminance(...background);
  let foreground = 0;
  let readable = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const alpha = data[i + 3] / 255;
    const weight = alpha ** 2; // Faint antialiasing should not dominate the score.
    const blended = luminance(
      Math.round(background[0] + (data[i] - background[0]) * alpha),
      Math.round(background[1] + (data[i + 1] - background[1]) * alpha),
      Math.round(background[2] + (data[i + 2] - background[2]) * alpha),
    );
    foreground += weight;
    if ((Math.max(base, blended) + 0.05) / (Math.min(base, blended) + 0.05) >= MIN_CONTRAST) {
      readable += weight;
    }
  }
  return foreground >= (data.length / 4) * 0.045 ? readable / foreground : 0;
}

/**
 * A conservative contrast check at a small banner size. Give the artwork a
 * predictable background so a bright or busy backdrop cannot wash it out.
 * Return null when the plain title is a better choice.
 */
export async function prepareReadableLogo(image: Buffer, maxPixels: number): Promise<Buffer | null> {
  const source = sharp(image, { limitInputPixels: maxPixels });
  const { width, height } = await source.metadata();
  const { data, info } = await source.clone()
    .resize({ width: 256, height: 80, fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb").ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });

  // Reject tiny/squeezed artwork and opaque rectangles mislabeled as clear logos.
  if (info.width < 24 || info.height < 8) return null;
  let clearPixels = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 38) clearPixels++;
  if (clearPixels < info.width * info.height * 0.03) return null;

  const dark = readableShare(data, BACKINGS[0].rgb);
  const light = readableShare(data, BACKINGS[1].rgb);
  if (Math.max(dark, light) < MIN_READABLE_SHARE) return null;

  const { fill } = BACKINGS[light > dark ? 1 : 0];
  const pad = Math.max(2, Math.round(Math.min(width, height) * 0.08));
  const canvasWidth = width + 2 * pad;
  const canvasHeight = height + 2 * pad;
  const backing = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}"><rect width="100%" height="100%" rx="${pad}" fill="${fill}"/></svg>`,
  );
  return sharp(backing, { limitInputPixels: maxPixels * 2 })
    .composite([{ input: image, left: pad, top: pad }])
    .png()
    .toBuffer();
}
