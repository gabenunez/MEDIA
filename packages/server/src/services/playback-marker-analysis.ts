import { spawn } from "node:child_process";
import type { MediaChapter, PlaybackMarker } from "@media-app/shared";

export const PLAYBACK_MARKER_ANALYZER_VERSION = 2;

const AUDIO_SAMPLE_RATE = 8000;
const AUDIO_FRAME_SAMPLES = AUDIO_SAMPLE_RATE;
const AUDIO_BANDS = [160, 300, 500, 800, 1250, 1900] as const;
export const AUDIO_FEATURE_STRIDE = 1 + AUDIO_BANDS.length;
const MIN_AUDIO_RMS = 0.004;
const INTRO_SIMILARITY_THRESHOLD = 0.91;
const INTRO_MIN_RUN_SECONDS = 10;
const INTRO_MAX_RUN_SECONDS = 120;
const INTRO_MAX_SCAN_SECONDS = 18 * 60;
const INTRO_MAX_SHIFT_SECONDS = 240;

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
    manual: 3,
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

/**
 * Stream compact audio features directly from FFmpeg. PCM is consumed one
 * second at a time and never retained, so memory use stays proportional to
 * feature count instead of media duration.
 */
export async function extractAudioFeatures(
  filePath: string,
  options: { startSeconds: number; durationSeconds: number; signal?: AbortSignal },
): Promise<Float32Array> {
  const { startSeconds, durationSeconds, signal } = options;
  if (!(durationSeconds > 0)) return new Float32Array();
  const values: number[] = [];
  const frame = new Float32Array(AUDIO_FRAME_SAMPLES);
  let framePosition = 0;
  let carry = Buffer.alloc(0);

  const consume = (chunk: Buffer) => {
    let buffer = chunk;
    if (carry.length > 0) {
      buffer = Buffer.concat([carry, chunk]);
      carry = Buffer.alloc(0);
    }
    if (buffer.length % 2 !== 0) {
      carry = Buffer.from(buffer.subarray(buffer.length - 1));
      buffer = buffer.subarray(0, buffer.length - 1);
    }
    for (let offset = 0; offset + 1 < buffer.length; offset += 2) {
      frame[framePosition] = buffer.readInt16LE(offset) / 32768;
      framePosition += 1;
      if (framePosition === AUDIO_FRAME_SAMPLES) {
        values.push(...audioFeaturesForFrame(frame));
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

function findBestRepeatedAudioInterval(
  reference: Float32Array,
  candidate: Float32Array,
): { referenceStartSec: number; referenceEndSec: number; candidateStartSec: number; candidateEndSec: number; score: number } | null {
  const refCount = audioFrameCount(reference);
  const candCount = audioFrameCount(candidate);
  let best: { referenceStartSec: number; referenceEndSec: number; candidateStartSec: number; candidateEndSec: number; score: number } | null = null;

  for (let shift = -INTRO_MAX_SHIFT_SECONDS; shift <= INTRO_MAX_SHIFT_SECONDS; shift += 1) {
    const refStart = Math.max(0, -shift);
    const refEnd = Math.min(refCount, candCount - shift);
    let runStart = -1;
    let similaritySum = 0;
    for (let refFrame = refStart; refFrame <= refEnd; refFrame += 1) {
      const matched = refFrame < refEnd &&
        audioSimilarityAt(reference, refFrame, candidate, refFrame + shift) >= INTRO_SIMILARITY_THRESHOLD;
      if (matched) {
        if (runStart < 0) {
          runStart = refFrame;
          similaritySum = 0;
        }
        similaritySum += audioSimilarityAt(reference, refFrame, candidate, refFrame + shift);
      }
      if (!matched && runStart >= 0) {
        const length = refFrame - runStart;
        if (length >= INTRO_MIN_RUN_SECONDS && length <= INTRO_MAX_RUN_SECONDS && runStart <= INTRO_MAX_SCAN_SECONDS) {
          const score = similaritySum / length;
          if (!best || length > best.referenceEndSec - best.referenceStartSec ||
              (length === best.referenceEndSec - best.referenceStartSec && score > best.score)) {
            best = {
              referenceStartSec: runStart,
              referenceEndSec: refFrame,
              candidateStartSec: runStart + shift,
              candidateEndSec: refFrame + shift,
              score,
            };
          }
        }
        runStart = -1;
        similaritySum = 0;
      }
    }
  }
  return best;
}

function sliceAudioTemplate(features: Float32Array, startSec: number, endSec: number): Float32Array {
  const start = startSec * AUDIO_FEATURE_STRIDE;
  const end = endSec * AUDIO_FEATURE_STRIDE;
  return features.slice(start, Math.min(end, features.length));
}

function findTemplateInAudio(template: Float32Array, target: Float32Array): { startSec: number; score: number } | null {
  const templateFrames = audioFrameCount(template);
  const targetFrames = audioFrameCount(target);
  if (templateFrames < INTRO_MIN_RUN_SECONDS || targetFrames < templateFrames) return null;
  const scoreAt = (offset: number) => {
    let total = 0;
    for (let frame = 0; frame < templateFrames; frame += 1) {
      total += audioSimilarityAt(template, frame, target, offset + frame);
    }
    return total / templateFrames;
  };
  let bestOffset = -1;
  let bestScore = -1;
  for (let offset = 0; offset <= targetFrames - templateFrames; offset += 2) {
    const score = scoreAt(offset);
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }
  for (let offset = Math.max(0, bestOffset - 2); offset <= Math.min(targetFrames - templateFrames, bestOffset + 2); offset += 1) {
    const score = scoreAt(offset);
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }
  if (bestOffset < 0 || bestScore < INTRO_SIMILARITY_THRESHOLD - 0.015) return null;
  return { startSec: bestOffset, score: bestScore };
}

/**
 * Find one intro template within a single season and project it individually
 * into each episode. Scoping by season is deliberate: shows can replace their
 * opening music or title sequence between seasons.
 */
export function detectSeasonIntroMarkers(episodes: readonly SeasonAudioFeatures[]): SeasonIntroMatch[] {
  const usable = episodes.filter((episode) =>
    episode.durationMs >= 4 * 60_000 &&
    audioFrameCount(episode.features) >= INTRO_MIN_RUN_SECONDS,
  );
  if (usable.length < 2) return [];

  const referenceIndex = usable.reduce((best, episode, index) =>
    audioFrameCount(episode.features) > audioFrameCount(usable[best]!.features) ? index : best, 0);
  const reference = usable[referenceIndex]!;
  const candidateIndexes = usable
    .map((_, index) => index)
    .filter((index) => index !== referenceIndex)
    .slice(0, 6);
  const matches = candidateIndexes
    .map((index) => findBestRepeatedAudioInterval(reference.features, usable[index]!.features))
    .filter((match): match is NonNullable<typeof match> => Boolean(match));
  if (matches.length === 0) return [];

  // Keep the tightest cluster in the reference episode. A theme typically
  // returns at the same reference timestamp, while stray repeated audio lands
  // elsewhere in the episode.
  let bestCluster: typeof matches = [];
  for (const probe of matches) {
    const cluster = matches.filter((match) =>
      Math.abs(match.referenceStartSec - probe.referenceStartSec) <= 4 &&
      Math.abs(match.referenceEndSec - probe.referenceEndSec) <= 4,
    );
    if (cluster.length > bestCluster.length) bestCluster = cluster;
  }
  const requiredMatches = usable.length >= 4 ? 2 : 1;
  if (bestCluster.length < requiredMatches) return [];

  const starts = bestCluster.map((match) => match.referenceStartSec).sort((a, b) => a - b);
  const ends = bestCluster.map((match) => match.referenceEndSec).sort((a, b) => a - b);
  const templateStartSec = starts[Math.floor(starts.length / 2)]!;
  const templateEndSec = ends[Math.floor(ends.length / 2)]!;
  const templateLength = templateEndSec - templateStartSec;
  if (templateLength < INTRO_MIN_RUN_SECONDS || templateLength > INTRO_MAX_RUN_SECONDS) return [];
  const template = sliceAudioTemplate(reference.features, templateStartSec, templateEndSec);
  const referenceConfidence = bestCluster.reduce((sum, match) => sum + match.score, 0) / bestCluster.length;
  const results: SeasonIntroMatch[] = [];

  for (const episode of usable) {
    const found = episode.episodeId === reference.episodeId
      ? { startSec: templateStartSec, score: referenceConfidence }
      : findTemplateInAudio(template, episode.features);
    if (!found) continue;
    const endSec = found.startSec + templateLength;
    if (found.startSec > INTRO_MAX_SCAN_SECONDS || endSec * 1000 >= episode.durationMs) continue;
    results.push({
      episodeId: episode.episodeId,
      marker: {
        kind: "intro",
        startMs: found.startSec * 1000,
        endMs: endSec * 1000,
        skipToMs: endSec * 1000,
        confidence: clamp(found.score, 0, 1),
        source: "hybrid",
      },
    });
  }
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
