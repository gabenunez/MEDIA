import { spawn } from "node:child_process";
import type { MediaChapter, PlaybackMarker } from "@media-app/shared";

// Persisted across upgrades. Bump a local version only when that local
// detector's output changes; API passes use their own versioned columns.
export const PLAYBACK_INTRODB_ANALYZER_VERSION = 1;
export const PLAYBACK_MARKER_ANALYZER_VERSION = 3;
export const PLAYBACK_INTRO_ANALYZER_VERSION = 4;
export const INTRO_AUDIO_HOP_SECONDS = 0.25;

const AUDIO_SAMPLE_RATE = 8000;
const AUDIO_FRAME_SAMPLES = AUDIO_SAMPLE_RATE;
const AUDIO_BANDS = [160, 300, 500, 800, 1250, 1900] as const;
export const AUDIO_FEATURE_STRIDE = 1 + AUDIO_BANDS.length;
const MIN_AUDIO_RMS = 0.004;
const INTRO_MIN_SECONDS = 8;
const INTRO_MAX_SECONDS = 120;
const INTRO_CORE_SECONDS = 10;
const INTRO_MAX_SHIFT_SECONDS = 300;
const INTRO_CORE_THRESHOLD = 0.82;
const INTRO_MATCH_CORE_THRESHOLD = 0.86;
const INTRO_FALLBACK_CORE_THRESHOLD = 0.82;
const INTRO_FALLBACK_AVERAGE_THRESHOLD = 0.79;
const INTRO_EXTENSION_SECONDS = 3;
const INTRO_EXTENSION_THRESHOLD = 0.58;
const INTRO_INTERVAL_FLOOR = 0.68;
const INTRO_SEED_COUNT = 4;
const INTRO_PEER_COUNT = 6;
const INTRO_SMOOTH_SECONDS = 0.5;
const INTRO_CORE_DEDUPE_SECONDS = 4;
const INTRO_CLUSTER_SECONDS = 8;
const INTRO_CORE_SLIDE_SECONDS = 2;

type IntroEpisode = SeasonAudioFeatures & { stepSeconds: number; frameCount: number };
type IntroCoreCandidate = { shift: number; refCoreStart: number; coreScore: number };
type IntroGrownInterval = { refStart: number; refEnd: number; score: number };

const VISUAL_WIDTH = 64;
const VISUAL_HEIGHT = 36;
const VISUAL_FRAME_BYTES = VISUAL_WIDTH * VISUAL_HEIGHT;
export const VISUAL_FEATURE_STRIDE = 4;
const VISUAL_SAMPLE_SECONDS = 2;
const CREDITS_MIN_RUN_SAMPLES = 10;
const CREDITS_MAX_POST_SCENE_MS = 3 * 60_000;

export interface SeasonAudioFeatures {
  episodeId: number;
  durationMs: number;
  features: Float32Array;
  /** Seconds between adjacent feature frames. Defaults to 1 for legacy data. */
  stepSeconds?: number;
}

export interface SeasonIntroMatch {
  episodeId: number;
  marker: PlaybackMarker;
}

/** Keep the highest-priority valid marker of each kind across sources. */
export function mergePlaybackMarkers(
  ...groups: ReadonlyArray<readonly PlaybackMarker[]>
): PlaybackMarker[] {
  const priority: Record<PlaybackMarker["source"], number> = {
    manual: 4,
    introdb: 3,
    chapters: 2,
    hybrid: 1,
  };
  const byKind = new Map<PlaybackMarker["kind"], PlaybackMarker>();
  for (const marker of groups.flat()) {
    if (marker.endMs <= marker.startMs || marker.skipToMs <= marker.startMs) continue;
    const existing = byKind.get(marker.kind);
    if (!existing || priority[marker.source] > priority[existing.source]) {
      byKind.set(marker.kind, marker);
    }
  }
  return [...byKind.values()];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lowPriorityFfmpegArgs(args: string[]): { command: string; args: string[] } {
  if (process.platform === "linux" || process.platform === "darwin") {
    return { command: "nice", args: ["-n", "19", "ffmpeg", ...args] };
  }
  return { command: "ffmpeg", args };
}

function abortError(signal?: AbortSignal): Error {
  const error = new Error("Playback marker analysis aborted");
  error.name = "AbortError";
  if (signal?.reason instanceof Error) return signal.reason;
  return error;
}

async function runLowPriorityFfmpeg(
  args: string[],
  signal: AbortSignal | undefined,
  onStdout: (chunk: Buffer) => void,
): Promise<void> {
  signal?.throwIfAborted();
  const { command, args: fullArgs } = lowPriorityFfmpegArgs(args);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, fullArgs, {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => {
      child.kill("SIGKILL");
      finish(() => reject(abortError(signal)));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", (chunk: Buffer) => {
      if (!settled) onStdout(chunk);
    });
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) => {
      if (settled) return;
      if (signal?.aborted) return finish(() => reject(abortError(signal)));
      if (code === 0) return finish(resolve);
      finish(() => reject(new Error(`ffmpeg marker extraction exited with code ${code ?? "unknown"}`)));
    });
  });
}

function goertzelPower(frame: Float32Array, frequency: number): number {
  const omega = (2 * Math.PI * frequency) / AUDIO_SAMPLE_RATE;
  const coefficient = 2 * Math.cos(omega);
  let s1 = 0;
  let s2 = 0;
  for (let index = 0; index < frame.length; index += 1) {
    const s0 = frame[index]! + coefficient * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(0, s1 * s1 + s2 * s2 - coefficient * s1 * s2);
}

function audioFeaturesForFrame(frame: Float32Array): number[] {
  let sumSquares = 0;
  for (let index = 0; index < frame.length; index += 1) {
    const sample = frame[index]!;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / frame.length);
  const values = [rms];
  for (const band of AUDIO_BANDS) {
    values.push(Math.log10(1 + goertzelPower(frame, band)));
  }
  return values;
}

async function extractAudioFeaturesWithHop(
  filePath: string,
  options: {
    startSeconds: number;
    durationSeconds: number;
    signal?: AbortSignal;
    hopSeconds: number;
  },
): Promise<Float32Array> {
  const { startSeconds, durationSeconds, signal, hopSeconds } = options;
  if (!(durationSeconds > 0)) return new Float32Array();
  const hopSamples = Math.max(1, Math.round(AUDIO_SAMPLE_RATE * hopSeconds));
  const values: number[] = [];
  let byteCarry = Buffer.alloc(0);
  let sampleCarry = new Float32Array(0);

  const appendSamples = (samples: Float32Array) => {
    let data = samples;
    if (sampleCarry.length > 0) {
      data = new Float32Array(sampleCarry.length + samples.length);
      data.set(sampleCarry, 0);
      data.set(samples, sampleCarry.length);
    }
    let offset = 0;
    while (offset + AUDIO_FRAME_SAMPLES <= data.length) {
      values.push(...audioFeaturesForFrame(data.subarray(offset, offset + AUDIO_FRAME_SAMPLES)));
      offset += hopSamples;
    }
    sampleCarry = data.slice(offset);
  };

  const consume = (chunk: Buffer) => {
    let buffer = chunk;
    if (byteCarry.length > 0) {
      buffer = Buffer.concat([byteCarry, chunk]);
      byteCarry = Buffer.alloc(0);
    }
    if (buffer.length % 2 !== 0) {
      byteCarry = Buffer.from(buffer.subarray(buffer.length - 1));
      buffer = buffer.subarray(0, buffer.length - 1);
    }
    const sampleCount = buffer.length / 2;
    const samples = new Float32Array(sampleCount);
    for (let index = 0; index < sampleCount; index += 1) {
      samples[index] = buffer.readInt16LE(index * 2) / 32768;
    }
    appendSamples(samples);
  };

  await runLowPriorityFfmpeg([
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-threads",
    "1",
    "-ss",
    Math.max(0, startSeconds).toFixed(3),
    "-t",
    durationSeconds.toFixed(3),
    "-i",
    filePath,
    "-vn",
    "-sn",
    "-ac",
    "1",
    "-ar",
    String(AUDIO_SAMPLE_RATE),
    "-f",
    "s16le",
    "-acodec",
    "pcm_s16le",
    "pipe:1",
  ], signal, consume);

  return Float32Array.from(values);
}

/**
 * Stream compact audio features directly from FFmpeg. PCM is consumed one
 * window at a time and never retained, so memory use stays proportional to
 * feature count instead of media duration.
 */
export async function extractAudioFeatures(
  filePath: string,
  options: { startSeconds: number; durationSeconds: number; signal?: AbortSignal },
): Promise<Float32Array> {
  return extractAudioFeaturesWithHop(filePath, { ...options, hopSeconds: 1 });
}

/**
 * Higher-resolution, overlapping audio features for intro matching. The
 * quarter-second hop preserves sub-second alignment between episodes, while
 * the 1-second analysis window keeps the feature vector compact.
 */
export async function extractIntroAudioFeatures(
  filePath: string,
  options: { startSeconds?: number; durationSeconds: number; signal?: AbortSignal },
): Promise<Float32Array> {
  return extractAudioFeaturesWithHop(filePath, {
    startSeconds: options.startSeconds ?? 0,
    durationSeconds: options.durationSeconds,
    signal: options.signal,
    hopSeconds: INTRO_AUDIO_HOP_SECONDS,
  });
}

function baseVisualFeatures(current: Uint8Array): [number, number, number] {
  let sum = 0;
  let squareSum = 0;
  let edgeSum = 0;
  let edgeCount = 0;
  for (let index = 0; index < current.length; index += 1) {
    const value = current[index]! / 255;
    sum += value;
    squareSum += value * value;
    const x = index % VISUAL_WIDTH;
    if (x + 1 < VISUAL_WIDTH) {
      edgeSum += Math.abs(current[index]! - current[index + 1]!) / 255;
      edgeCount += 1;
    }
    const y = Math.floor(index / VISUAL_WIDTH);
    if (y + 1 < VISUAL_HEIGHT) {
      edgeSum += Math.abs(current[index]! - current[index + VISUAL_WIDTH]!) / 255;
      edgeCount += 1;
    }
  }
  const count = current.length;
  const brightness = sum / count;
  const contrast = Math.sqrt(Math.max(0, squareSum / count - brightness * brightness));
  const edge = edgeCount > 0 ? edgeSum / edgeCount : 0;
  return [brightness, contrast, edge];
}

function pixelMotion(
  current: Uint8Array,
  previous: Uint8Array,
): { changed: boolean; motion: number } {
  let difference = 0;
  let motion = 0;
  for (let index = 0; index < current.length; index += 1) {
    const absolute = Math.abs(current[index]! - previous[index]!);
    difference += absolute;
    motion += absolute / 255;
  }
  return { changed: difference > 0, motion: motion / current.length };
}

/**
 * Decode sparse grayscale samples from the ending window. Only four scalar
 * features per sample are retained in memory. Keyframe-only decoding keeps
 * 4K movie scans fast; repeated held frames have the next keyframe's motion
 * spread across the held interval so normal motion statistics stay meaningful.
 */
export async function extractVisualFeatures(
  filePath: string,
  options: { startSeconds: number; durationSeconds: number; signal?: AbortSignal },
): Promise<Float32Array> {
  const { startSeconds, durationSeconds, signal } = options;
  if (!(durationSeconds > 0)) return new Float32Array();

  const extract = async (keyframesOnly: boolean): Promise<Float32Array> => {
    const values: number[] = [];
    const current = new Uint8Array(VISUAL_FRAME_BYTES);
    let previousFrame: Uint8Array | null = null;
    let lastDistinctFrame: Uint8Array | null = null;
    let heldSamples = 0;
    let framePosition = 0;
    let carry = Buffer.alloc(0);

    const consume = (chunk: Buffer) => {
      let buffer = chunk;
      if (carry.length > 0) {
        buffer = Buffer.concat([carry, chunk]);
        carry = Buffer.alloc(0);
      }
      let offset = 0;
      while (offset < buffer.length) {
        const take = Math.min(VISUAL_FRAME_BYTES - framePosition, buffer.length - offset);
        current.set(buffer.subarray(offset, offset + take), framePosition);
        framePosition += take;
        offset += take;
        if (framePosition === VISUAL_FRAME_BYTES) {
          const [brightness, contrast, edge] = baseVisualFeatures(current);
          if (!previousFrame || !lastDistinctFrame) {
            values.push(brightness, contrast, edge, 0);
            previousFrame = Uint8Array.from(current);
            lastDistinctFrame = Uint8Array.from(current);
          } else {
            const compared = pixelMotion(current, previousFrame);
            if (!compared.changed) {
              values.push(brightness, contrast, edge, 0);
              heldSamples += 1;
            } else {
              const distinct = pixelMotion(current, lastDistinctFrame);
              const heldSpan = heldSamples + 1;
              const motionPerSample = distinct.motion / heldSpan;
              values.push(brightness, contrast, edge, 0);
              const frameIndex = values.length / VISUAL_FEATURE_STRIDE - 1;
              for (let held = 0; held < heldSpan; held += 1) {
                values[(frameIndex - held) * VISUAL_FEATURE_STRIDE + 3] = motionPerSample;
              }
              previousFrame.set(current);
              lastDistinctFrame.set(current);
              heldSamples = 0;
            }
          }
          framePosition = 0;
        }
      }
    };

    await runLowPriorityFfmpeg([
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-threads",
      "1",
      "-ss",
      Math.max(0, startSeconds).toFixed(3),
      "-t",
      durationSeconds.toFixed(3),
      ...(keyframesOnly ? ["-skip_frame", "nokey"] : []),
      "-i",
      filePath,
      "-an",
      "-sn",
      "-vf",
      `fps=1/${VISUAL_SAMPLE_SECONDS}:round=up,scale=${VISUAL_WIDTH}:${VISUAL_HEIGHT},format=gray`,
      "-f",
      "rawvideo",
      "pipe:1",
    ], signal, consume);

    return Float32Array.from(values);
  };

  const fast = await extract(true);
  const minimumFrames = Math.min(6, Math.ceil(durationSeconds / VISUAL_SAMPLE_SECONDS));
  if (fast.length / VISUAL_FEATURE_STRIDE >= minimumFrames) return fast;
  signal?.throwIfAborted();
  return extract(false);
}

function audioFrameCount(features: Float32Array): number {
  return Math.floor(features.length / AUDIO_FEATURE_STRIDE);
}

function audioEnergy(features: Float32Array, frame: number): number {
  return features[frame * AUDIO_FEATURE_STRIDE] ?? 0;
}

function audioSimilarityAt(a: Float32Array, aFrame: number, b: Float32Array, bFrame: number): number {
  const aRms = audioEnergy(a, aFrame);
  const bRms = audioEnergy(b, bFrame);
  if (aRms < MIN_AUDIO_RMS || bRms < MIN_AUDIO_RMS) return 0;
  const aOffset = aFrame * AUDIO_FEATURE_STRIDE + 1;
  const bOffset = bFrame * AUDIO_FEATURE_STRIDE + 1;
  let aMean = 0;
  let bMean = 0;
  for (let band = 0; band < AUDIO_BANDS.length; band += 1) {
    aMean += a[aOffset + band]!;
    bMean += b[bOffset + band]!;
  }
  aMean /= AUDIO_BANDS.length;
  bMean /= AUDIO_BANDS.length;
  let dot = 0;
  let aNorm = 0;
  let bNorm = 0;
  for (let band = 0; band < AUDIO_BANDS.length; band += 1) {
    const av = a[aOffset + band]! - aMean;
    const bv = b[bOffset + band]! - bMean;
    dot += av * bv;
    aNorm += av * av;
    bNorm += bv * bv;
  }
  if (aNorm <= 1e-8 || bNorm <= 1e-8) return 0;
  const spectral = dot / Math.sqrt(aNorm * bNorm);
  const energyRatio = Math.min(aRms, bRms) / Math.max(aRms, bRms);
  return clamp(spectral * (0.72 + 0.28 * energyRatio), -1, 1);
}

function framesForSeconds(seconds: number, stepSeconds: number): number {
  return Math.round(seconds / stepSeconds);
}

function smoothAudioFeatures(features: Float32Array, radiusFrames: number): Float32Array {
  if (radiusFrames <= 0) return features;
  const frames = audioFrameCount(features);
  const smoothed = new Float32Array(features.length);
  for (let frame = 0; frame < frames; frame += 1) {
    const from = Math.max(0, frame - radiusFrames);
    const to = Math.min(frames - 1, frame + radiusFrames);
    const count = to - from + 1;
    for (let column = 0; column < AUDIO_FEATURE_STRIDE; column += 1) {
      let sum = 0;
      for (let index = from; index <= to; index += 1) {
        sum += features[index * AUDIO_FEATURE_STRIDE + column] ?? 0;
      }
      smoothed[frame * AUDIO_FEATURE_STRIDE + column] = sum / count;
    }
  }
  return smoothed;
}

function findCoreCandidates(
  reference: Float32Array,
  candidate: Float32Array,
  stepSeconds: number,
): IntroCoreCandidate[] {
  const refCount = audioFrameCount(reference);
  const candCount = audioFrameCount(candidate);
  const coreFrames = framesForSeconds(INTRO_CORE_SECONDS, stepSeconds);
  const maxShift = framesForSeconds(INTRO_MAX_SHIFT_SECONDS, stepSeconds);
  const candidates: IntroCoreCandidate[] = [];

  for (let shift = -Math.min(maxShift, candCount); shift <= Math.min(maxShift, refCount); shift += 1) {
    const refStart = Math.max(0, -shift);
    const refEnd = Math.min(refCount, candCount - shift);
    const length = refEnd - refStart;
    if (length < coreFrames) continue;
    const similarities = new Float32Array(length);
    for (let index = 0; index < length; index += 1) {
      similarities[index] = audioSimilarityAt(
        reference,
        refStart + index,
        candidate,
        refStart + index + shift,
      );
    }
    let sum = 0;
    let best = -1;
    let bestStart = 0;
    for (let index = 0; index < length; index += 1) {
      sum += similarities[index]!;
      if (index >= coreFrames) sum -= similarities[index - coreFrames]!;
      if (index >= coreFrames - 1 && sum / coreFrames > best) {
        best = sum / coreFrames;
        bestStart = index - coreFrames + 1;
      }
    }
    if (best >= INTRO_CORE_THRESHOLD) {
      candidates.push({
        shift,
        refCoreStart: refStart + bestStart,
        coreScore: best,
      });
    }
  }

  candidates.sort((left, right) => right.coreScore - left.coreScore);
  const distinct: IntroCoreCandidate[] = [];
  for (const candidate of candidates) {
    if (
      distinct.every((existing) =>
        Math.abs(existing.refCoreStart - candidate.refCoreStart) * stepSeconds >
        INTRO_CORE_DEDUPE_SECONDS
      )
    ) {
      distinct.push(candidate);
    }
    if (distinct.length >= 5) break;
  }
  return distinct;
}

function growIntroInterval(
  reference: Float32Array,
  candidate: Float32Array,
  shift: number,
  coreStartFrame: number,
  stepSeconds: number,
): IntroGrownInterval {
  const refCount = audioFrameCount(reference);
  const candCount = audioFrameCount(candidate);
  const refOffset = Math.max(0, -shift);
  const refLimit = Math.min(refCount, candCount - shift);
  const length = refLimit - refOffset;
  const coreFrames = framesForSeconds(INTRO_CORE_SECONDS, stepSeconds);
  const maxIntroFrames = framesForSeconds(INTRO_MAX_SECONDS, stepSeconds);
  const extensionWindow = Math.max(1, framesForSeconds(INTRO_EXTENSION_SECONDS, stepSeconds));
  const similarities = new Float32Array(Math.max(0, length));
  for (let index = 0; index < length; index += 1) {
    similarities[index] = audioSimilarityAt(
      reference,
      refOffset + index,
      candidate,
      refOffset + index + shift,
    );
  }
  const rolling = new Float32Array(Math.max(0, length));
  let rollingSum = 0;
  for (let index = 0; index < length; index += 1) {
    rollingSum += similarities[index]!;
    if (index >= extensionWindow) rollingSum -= similarities[index - extensionWindow]!;
    rolling[index] = rollingSum / Math.min(index + 1, extensionWindow);
  }

  let start = Math.max(0, Math.min(length - coreFrames, coreStartFrame - refOffset));
  let end = Math.min(length, start + coreFrames);
  start = Math.max(0, end - coreFrames);
  let total = 0;
  for (let index = start; index < end; index += 1) total += similarities[index]!;

  while (end < length && end - start < maxIntroFrames) {
    const nextTotal = total + similarities[end]!;
    const nextLength = end - start + 1;
    if (rolling[end]! < INTRO_EXTENSION_THRESHOLD || nextTotal / nextLength < INTRO_INTERVAL_FLOOR) {
      break;
    }
    total = nextTotal;
    end += 1;
  }
  while (start > 0 && end - start < maxIntroFrames) {
    const nextTotal = total + similarities[start - 1]!;
    const nextLength = end - start + 1;
    if (rolling[start - 1]! < INTRO_EXTENSION_THRESHOLD || nextTotal / nextLength < INTRO_INTERVAL_FLOOR) {
      break;
    }
    total = nextTotal;
    start -= 1;
  }
  return {
    refStart: refOffset + start,
    refEnd: refOffset + end,
    score: end > start ? total / (end - start) : 0,
  };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function evenlySpaced<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  const picked: T[] = [];
  for (let index = 0; index < count; index += 1) {
    picked.push(items[Math.round((index * (items.length - 1)) / (count - 1))]!);
  }
  return [...new Set(picked)];
}

/**
 * Find one or more repeated audio sequences within a season and grow each
 * episode's marker independently. Scoping by season is deliberate: shows can
 * replace their opening music or title sequence between seasons.
 *
 * Instead of trusting a single arbitrary reference episode, a few
 * representative episodes propose candidate cores; the core supported by the
 * most peers wins. Matching uses sub-second alignment, smooths the similarity
 * curve, and expands around the matched core so intros with different cold
 * open lengths and slightly different durations both work.
 */
export function detectSeasonIntroMarkers(episodes: readonly SeasonAudioFeatures[]): SeasonIntroMatch[] {
  const prepared: IntroEpisode[] = episodes.map((episode) => {
    const stepSeconds = episode.stepSeconds ?? 1;
    const radius = Math.floor(INTRO_SMOOTH_SECONDS / stepSeconds);
    const features = smoothAudioFeatures(episode.features, radius);
    return {
      ...episode,
      features,
      stepSeconds,
      frameCount: audioFrameCount(features),
    };
  });
  const usable = prepared.filter((episode) =>
    episode.durationMs >= 4 * 60_000 &&
    episode.frameCount >= framesForSeconds(INTRO_MIN_SECONDS, episode.stepSeconds),
  );
  if (usable.length < 2) return [];
  const stepSeconds = usable[0]!.stepSeconds;
  const equalStep = usable.filter((episode) => episode.stepSeconds === stepSeconds);
  if (equalStep.length < 2) return [];

  const durations = equalStep.map((episode) => episode.durationMs).sort((left, right) => left - right);
  const medianDuration = durations[Math.floor(durations.length / 2)]!;
  const typical = equalStep.filter((episode) =>
    episode.durationMs >= medianDuration * 0.8 &&
    episode.durationMs <= medianDuration * 1.2,
  );
  const seedPool = typical.length >= 3 ? typical : equalStep;
  const seeds = evenlySpaced(seedPool, INTRO_SEED_COUNT);
  const requiredSupport = equalStep.length >= 8 ? 4 : equalStep.length >= 4 ? 2 : 1;

  type SeedCluster = {
    seed: IntroEpisode;
    items: Array<IntroCoreCandidate & { peer: IntroEpisode }>;
    support: number;
    medianStart: number;
    medianScore: number;
  };
  const seedClusters: SeedCluster[] = [];

  for (const seed of seeds) {
    const peers = evenlySpaced(
      equalStep.filter((episode) => episode.episodeId !== seed.episodeId),
      INTRO_PEER_COUNT,
    );
    const items: Array<IntroCoreCandidate & { peer: IntroEpisode }> = [];
    for (const peer of peers) {
      for (const candidate of findCoreCandidates(seed.features, peer.features, stepSeconds)) {
        items.push({ ...candidate, peer });
      }
    }
    const clusters: Array<{
      anchor: number;
      items: Array<IntroCoreCandidate & { peer: IntroEpisode }>;
    }> = [];
    items.sort((left, right) => right.coreScore - left.coreScore);
    for (const item of items) {
      let target: (typeof clusters)[number] | null = null;
      let bestDistance = Infinity;
      for (const cluster of clusters) {
        const distance = Math.abs(cluster.anchor - item.refCoreStart) * stepSeconds;
        if (distance <= INTRO_CLUSTER_SECONDS && distance < bestDistance) {
          target = cluster;
          bestDistance = distance;
        }
      }
      if (target) target.items.push(item);
      else clusters.push({ anchor: item.refCoreStart, items: [item] });
    }
    for (const cluster of clusters) {
      const byPeer = new Map<number, IntroCoreCandidate & { peer: IntroEpisode }>();
      for (const item of cluster.items) {
        const existing = byPeer.get(item.peer.episodeId);
        if (!existing || item.coreScore > existing.coreScore) {
          byPeer.set(item.peer.episodeId, item);
        }
      }
      const unique = [...byPeer.values()];
      if (unique.length === 0) continue;
      const candidateCluster: SeedCluster = {
        seed,
        items: unique,
        support: unique.length,
        medianStart: median(unique.map((item) => item.refCoreStart)),
        medianScore: median(unique.map((item) => item.coreScore)),
      };
      seedClusters.push(candidateCluster);
    }
  }

  const viable = seedClusters
    .filter((cluster) => cluster.support >= requiredSupport)
    .sort((left, right) =>
      right.support - left.support ||
      right.medianScore - left.medianScore,
    );
  const winner = viable[0];
  if (!winner) return [];

  const coreFrames = framesForSeconds(INTRO_CORE_SECONDS, stepSeconds);
  const minIntroFrames = framesForSeconds(INTRO_MIN_SECONDS, stepSeconds);
  const referenceBounds: IntroGrownInterval[] = [];
  for (const item of winner.items) {
    const grown = growIntroInterval(
      winner.seed.features,
      item.peer.features,
      item.shift,
      item.refCoreStart,
      stepSeconds,
    );
    if (grown.refEnd - grown.refStart >= minIntroFrames) {
      referenceBounds.push(grown);
    }
  }
  if (referenceBounds.length === 0) return [];
  const referenceStart = Math.round(median(referenceBounds.map((bounds) => bounds.refStart)));
  const referenceEnd = Math.round(median(referenceBounds.map((bounds) => bounds.refEnd)));
  if (referenceEnd - referenceStart < minIntroFrames) return [];
  const referenceConfidence = median(referenceBounds.map((bounds) => bounds.score));

  const coreSlideFrames = framesForSeconds(INTRO_CORE_SLIDE_SECONDS, stepSeconds);
  const coreStarts: number[] = [];
  for (
    let start = Math.round(referenceStart);
    start + coreFrames <= referenceEnd + 1;
    start += coreSlideFrames
  ) {
    coreStarts.push(start);
  }
  const lastCoreStart = Math.round(referenceEnd) - coreFrames;
  if (
    lastCoreStart >= 0 &&
    lastCoreStart + coreFrames <= winner.seed.frameCount &&
    !coreStarts.includes(lastCoreStart)
  ) {
    coreStarts.push(lastCoreStart);
  }
  if (coreStarts.length === 0) {
    coreStarts.push(Math.max(0, Math.min(winner.seed.frameCount - coreFrames, Math.round(referenceStart))));
  }
  const templates = coreStarts.map((start) => ({
    start,
    features: winner.seed.features.slice(
      start * AUDIO_FEATURE_STRIDE,
      (start + coreFrames) * AUDIO_FEATURE_STRIDE,
    ),
  }));

  const results: SeasonIntroMatch[] = [];
  for (const episode of equalStep) {
    if (episode.frameCount < coreFrames) continue;
    let bestCore: { offset: number; score: number; templateStart: number } | null = null;
    for (const template of templates) {
      for (let offset = 0; offset + coreFrames <= episode.frameCount; offset += 1) {
        let total = 0;
        for (let frame = 0; frame < coreFrames; frame += 1) {
          total += audioSimilarityAt(template.features, frame, episode.features, offset + frame);
        }
        const score = total / coreFrames;
        if (!bestCore || score > bestCore.score) {
          bestCore = { offset, score, templateStart: template.start };
        }
      }
    }
    if (!bestCore) continue;

    let startFrame: number;
    let endFrame: number;
    let averageScore: number;
    if (episode.episodeId === winner.seed.episodeId) {
      startFrame = referenceStart;
      endFrame = referenceEnd;
      averageScore = referenceConfidence;
    } else {
      const shift = bestCore.offset - bestCore.templateStart;
      const grown = growIntroInterval(
        winner.seed.features,
        episode.features,
        shift,
        bestCore.templateStart,
        stepSeconds,
      );
      startFrame = grown.refStart + shift;
      endFrame = grown.refEnd + shift;
      averageScore = grown.score;
    }
    const accepted =
      bestCore.score >= INTRO_MATCH_CORE_THRESHOLD ||
      (bestCore.score >= INTRO_FALLBACK_CORE_THRESHOLD &&
        averageScore >= INTRO_FALLBACK_AVERAGE_THRESHOLD);
    if (!accepted) continue;
    if (startFrame < 0 || endFrame > episode.frameCount + 1) continue;
    const startMs = Math.max(0, Math.round(startFrame * stepSeconds * 1000));
    const endMs = Math.min(episode.durationMs, Math.round(endFrame * stepSeconds * 1000));
    if (endMs - startMs < minIntroFrames * stepSeconds * 1000 - 500) continue;
    if (endMs >= episode.durationMs) continue;
    results.push({
      episodeId: episode.episodeId,
      marker: {
        kind: "intro",
        startMs,
        endMs,
        skipToMs: endMs,
        confidence: clamp(averageScore, 0, 1),
        source: "hybrid",
      },
    });
  }
  results.sort((left, right) => left.episodeId - right.episodeId);
  return results;
}

function visualMetric(features: Float32Array, frame: number, metric: number): number {
  return features[frame * VISUAL_FEATURE_STRIDE + metric] ?? 0;
}

function average(values: readonly number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

/**
 * Detect a sustained credits-like transition in the final search window.
 * Precision is favored over recall: no marker is created unless motion drops
 * clearly while visual credit cues and/or audio energy support the boundary.
 */
export function detectCreditsMarker(input: {
  audio: Float32Array;
  visual: Float32Array;
  durationMs: number;
  windowStartMs: number;
}): PlaybackMarker | null {
  const { audio, visual, durationMs, windowStartMs } = input;
  const visualFrames = Math.floor(visual.length / VISUAL_FEATURE_STRIDE);
  const minStart = 6;
  if (visualFrames < minStart + CREDITS_MIN_RUN_SAMPLES) return null;

  const audioRmsAtSample = Array.from({ length: visualFrames }, (_, sample) => {
    const startFrame = sample * VISUAL_SAMPLE_SECONDS;
    const values: number[] = [];
    for (let offset = 0; offset < VISUAL_SAMPLE_SECONDS; offset += 1) {
      if (startFrame + offset < audioFrameCount(audio)) values.push(audioEnergy(audio, startFrame + offset));
    }
    return average(values);
  });
  const motion = Array.from({ length: visualFrames }, (_, frame) => visualMetric(visual, frame, 3));
  const brightness = Array.from({ length: visualFrames }, (_, frame) => visualMetric(visual, frame, 0));
  const contrast = Array.from({ length: visualFrames }, (_, frame) => visualMetric(visual, frame, 1));

  let best: { startMs: number; skipToMs: number; score: number } | null = null;
  for (let start = minStart; start <= visualFrames - CREDITS_MIN_RUN_SAMPLES; start += 1) {
    const baselineStart = Math.max(0, start - 10);
    const baseMotion = average(motion.slice(baselineStart, start));
    const baseAudio = average(audioRmsAtSample.slice(baselineStart, start));
    const baseBrightness = average(brightness.slice(baselineStart, start));
    const baseContrast = average(contrast.slice(baselineStart, start));
    const runMotion = average(motion.slice(start, start + CREDITS_MIN_RUN_SAMPLES));
    const runAudio = average(audioRmsAtSample.slice(start, start + CREDITS_MIN_RUN_SAMPLES));
    const runBrightness = average(brightness.slice(start, start + CREDITS_MIN_RUN_SAMPLES));
    const runContrast = average(contrast.slice(start, start + CREDITS_MIN_RUN_SAMPLES));

    const motionDrop = clamp((baseMotion - runMotion) / Math.max(baseMotion, 0.006), 0, 1);
    const audioDrop = clamp((baseAudio - runAudio) / Math.max(baseAudio, 0.004), 0, 1);
    const brightnessDrop = clamp((baseBrightness - runBrightness) / Math.max(baseBrightness, 0.02), 0, 1);
    const contrastLift = clamp((runContrast - baseContrast) / Math.max(baseContrast, 0.015), 0, 1);
    const score =
      0.5 * motionDrop +
      0.24 * audioDrop +
      0.14 * brightnessDrop +
      0.12 * contrastLift;
    if (score < 0.5 || motionDrop < 0.24) continue;

    let returnSample: number | null = null;
    let reboundRun = 0;
    for (let sample = start + CREDITS_MIN_RUN_SAMPLES; sample < visualFrames; sample += 1) {
      const movingAgain = motion[sample]! >= Math.max(0.012, baseMotion * 0.82);
      const soundAgain = audioRmsAtSample[sample]! >= Math.max(0.02, baseAudio * 0.8);
      reboundRun = movingAgain && soundAgain ? reboundRun + 1 : 0;
      if (reboundRun >= 3) {
        returnSample = sample - 2;
        break;
      }
    }
    const startMs = windowStartMs + start * VISUAL_SAMPLE_SECONDS * 1000;
    const postCreditsMs = returnSample === null
      ? null
      : windowStartMs + returnSample * VISUAL_SAMPLE_SECONDS * 1000;
    // A brief quiet scene followed by minutes of story is not a credits
    // boundary. A real post-credits scene sits near the end of the file.
    if (postCreditsMs != null && durationMs - postCreditsMs > CREDITS_MAX_POST_SCENE_MS) continue;
    const skipToMs = postCreditsMs != null && postCreditsMs < durationMs - 5_000
      ? postCreditsMs
      : durationMs;
    if (skipToMs - startMs < CREDITS_MIN_RUN_SAMPLES * VISUAL_SAMPLE_SECONDS * 1000) continue;
    if (!best || score > best.score) {
      best = { startMs, skipToMs, score };
    }
  }
  if (!best) return null;
  return {
    kind: "credits",
    startMs: best.startMs,
    endMs: best.skipToMs,
    skipToMs: best.skipToMs,
    confidence: clamp(0.5 + best.score * 0.45, 0, 1),
    source: "hybrid",
  };
}

const INTRO_CHAPTER_RE = /^(?:intro|opening(?:\s+(?:credits|sequence|titles?))?|main title|title sequence)\b/i;
const CREDITS_CHAPTER_RE = /^(?:end\s+credits?|closing\s+credits?|credits|outro)\b/i;

export function markersFromChapters(
  chapters: readonly MediaChapter[] | undefined,
  durationMs: number,
): PlaybackMarker[] {
  if (!chapters?.length || !(durationMs > 0)) return [];
  const sorted = [...chapters].sort((a, b) => a.startMs - b.startMs);
  const markers: PlaybackMarker[] = [];
  for (let index = 0; index < sorted.length; index += 1) {
    const chapter = sorted[index]!;
    const nextStart = sorted[index + 1]?.startMs ?? durationMs;
    if (INTRO_CHAPTER_RE.test(chapter.title.trim())) {
      const endMs = Math.min(durationMs, nextStart > chapter.startMs ? nextStart : chapter.startMs + 90_000);
      if (endMs - chapter.startMs >= 5_000 && endMs - chapter.startMs <= 180_000) {
        markers.push({
          kind: "intro",
          startMs: chapter.startMs,
          endMs,
          skipToMs: endMs,
          confidence: 1,
          source: "chapters",
        });
      }
    } else if (CREDITS_CHAPTER_RE.test(chapter.title.trim())) {
      if (durationMs - chapter.startMs >= 10_000) {
        markers.push({
          kind: "credits",
          startMs: chapter.startMs,
          endMs: durationMs,
          skipToMs: durationMs,
          confidence: 1,
          source: "chapters",
        });
      }
    }
  }
  return markers;
}
