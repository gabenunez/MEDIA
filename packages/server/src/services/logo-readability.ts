import sharp, { type OverlayOptions } from "sharp";

type Rgb = readonly [number, number, number];
const DARK: Rgb = [11, 16, 23];
const LIGHT: Rgb = [247, 245, 239];
const MIN_CONTRAST = 4.5;
const MIN_LARGE_LOGO_CONTRAST = 3;
const MIN_READABLE_SHARE = 0.7;

const linear = Array.from({ length: 256 }, (_, value) => {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b];
}

function readableShare(data: Buffer, background: Rgb, minimumContrast: number): number {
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
    if ((Math.max(base, blended) + 0.05) / (Math.min(base, blended) + 0.05) >= minimumContrast) {
      readable += weight;
    }
  }
  return foreground >= (data.length / 4) * 0.045 ? readable / foreground : 0;
}

function lightRimOpacity(data: Buffer): number {
  for (const opacity of [0.58, 0.68, 0.77, 0.85]) {
    // Estimate the rim over a dark backdrop, with a margin for its feathered edge.
    const blend = (channel: 0 | 1 | 2) =>
      Math.round(DARK[channel] + (LIGHT[channel] - DARK[channel]) * opacity * 0.84);
    if (readableShare(data, [blend(0), blend(1), blend(2)], MIN_LARGE_LOGO_CONTRAST) >= MIN_READABLE_SHARE) return opacity;
  }
  return 0.93;
}

async function haloLayer(
  alpha: Buffer,
  width: number,
  height: number,
  pad: number,
  style: { color: Rgb; spread: number; blur: number; opacity: number },
): Promise<OverlayOptions> {
  // Expand the visible glyphs, then feather the edge. The alpha mask keeps
  // the shadow out of the empty parts of the canvas.
  const { data, info } = await sharp(alpha, { raw: { width, height, channels: 1 } })
    .extend({ left: pad, right: pad, top: pad, bottom: pad, background: "black" })
    .erode(style.spread)
    .blur(style.blur)
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(data.length * 4);
  for (let i = 0; i < data.length; i++) {
    const p = i * 4;
    rgba[p] = style.color[0];
    rgba[p + 1] = style.color[1];
    rgba[p + 2] = style.color[2];
    rgba[p + 3] = Math.round(data[i] * style.opacity);
  }
  return { input: rgba, raw: { width: info.width, height: info.height, channels: 4 }, left: 0, top: 0 };
}

/**
 * Check contrast at banner size, then reinforce the lettering with a
 * feathered shadow or rim. Return null when the plain title is clearer.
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
  let solidPixels = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 38) clearPixels++;
    if (data[i] >= 192) solidPixels++;
  }
  if (clearPixels < info.width * info.height * 0.03) return null;

  let dark = readableShare(data, DARK, MIN_CONTRAST);
  let light = readableShare(data, LIGHT, MIN_CONTRAST);
  let needsOutline = false;
  if (Math.max(dark, light) < MIN_READABLE_SHARE) {
    // The large title uses a 3:1 contrast floor. Mixed light and dark inks
    // can still fail both backings, even when each ink is individually legible.
    dark = readableShare(data, DARK, MIN_LARGE_LOGO_CONTRAST);
    light = readableShare(data, LIGHT, MIN_LARGE_LOGO_CONTRAST);
    if (Math.max(dark, light) < MIN_READABLE_SHARE) {
      needsOutline = solidPixels >= info.width * info.height * 0.045
        && Math.min(dark, light) >= 0.15
        && dark + light >= MIN_READABLE_SHARE;
      if (!needsOutline) return null;
    }
  }

  const size = Math.min(width, height);
  const lightRim = !needsOutline && light > dark;
  const spread = Math.min(6, Math.max(1, Math.round(size * (lightRim ? 0.016 : 0.035))));
  const blur = Math.min(9, Math.max(0.65, size * (lightRim ? 0.010 : 0.028)));
  const pad = Math.ceil(spread + blur * 3);
  const alpha = await source.ensureAlpha().extractChannel("alpha").toColourspace("b-w").raw().toBuffer();
  const layers = [await haloLayer(alpha, width, height, pad, {
    color: lightRim ? LIGHT : DARK,
    spread,
    blur,
    opacity: lightRim ? lightRimOpacity(data) : 0.76,
  })];
  if (needsOutline) {
    layers.push(await haloLayer(alpha, width, height, pad, {
      color: LIGHT,
      spread: Math.max(1, Math.round(spread * 0.55)),
      blur: 0.5,
      opacity: 0.95,
    }));
  }
  layers.push({ input: image, left: pad, top: pad });
  return sharp({
    create: { width: width + 2 * pad, height: height + 2 * pad, channels: 4, background: "transparent" },
  })
    .composite(layers)
    .png()
    .toBuffer();
}
