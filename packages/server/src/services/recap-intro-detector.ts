import { spawn } from "node:child_process";
import type { PlaybackMarker } from "@media-app/shared";

const RECAP_SCAN_SECONDS = 90;
const SAMPLE_INTERVAL_SECONDS = 1;
const RECAP_START_WINDOW_SECONDS = 10;
const CUE_JOIN_GAP_SECONDS = 4;
const CANDIDATE_RUN_GAP_SECONDS = 2;
const MIN_CANDIDATE_RUN_SECONDS = 3;
const MIN_RECAP_SECONDS = 4;

const FRAME_WIDTH = 960;
const FRAME_HEIGHT = 144;
const FRAME_BYTES = FRAME_WIDTH * FRAME_HEIGHT;
// Matches the lower-third area used by Dance Moms for Previously On and
// Coming Up. The crop is normalized, so it works across 720p, 1080p, and 4K.
const CROP_FILTER = "crop=iw*0.45:ih*0.09:iw*0.085:ih*0.705";
const LOCAL_RADIUS = 6;
const LOCAL_DELTA = 25;
const BRIGHT_THRESHOLD = 195;
const VISUAL_SCORE_MIN = 0.05;
const OCR_PICK_LIMIT = 4;
const OCR_TIMEOUT_MS = 15_000;

export type RecapCueKind = "previously-on" | "coming-up";

export interface RecapFrameScore {
  timeSec: number;
  score: number;
}

export interface RecapCandidateFrame extends RecapFrameScore {
  data: Buffer;
}

export interface RecapCandidateRun {
  startSec: number;
  endSec: number;
}

export interface RecapConfirmedRun extends RecapCandidateRun {
  cue: RecapCueKind;
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const above = previous[j]!;
      const substitution = diagonal + (left[i - 1] === right[j - 1] ? 0 : 1);
      previous[j] = Math.min(previous[j]! + 1, previous[j - 1]! + 1, substitution);
      diagonal = above;
    }
  }
  return previous[right.length]!;
}

function containsFuzzyTarget(text: string, target: string, maxDistance: number): boolean {
  if (text.includes(target)) return true;
  const minLength = Math.max(1, target.length - 3);
  const maxLength = target.length + 4;
  for (let length = minLength; length <= maxLength; length += 1) {
    for (let start = 0; start + length <= text.length; start += 1) {
      if (editDistance(text.slice(start, start + length), target) <= maxDistance) return true;
    }
  }
  return false;
}

/**
 * Recognize the two opening-cue lower-thirds used by recap-style shows.
 * OCR on low-resolution video is noisy, so the comparison tolerates small
 * edit distances such as DREVIOUSLY or PREVIGUSLY.
 */
export function parseRecapCueText(text: string): RecapCueKind | null {
  const normalized = text
    .toUpperCase()
    .replace(/[0158]/g, (digit) => ({ "0": "O", "1": "I", "5": "S", "8": "B" }[digit] ?? digit))
    .replace(/[^A-Z]/g, "");
  if (!normalized) return null;
  if (containsFuzzyTarget(normalized, "PREVIOUSLYON", 4)) return "previously-on";
  if (containsFuzzyTarget(normalized, "COMINGUP", 3)) return "coming-up";
  return null;
}

export function findRecapCandidateRuns(frames: readonly RecapFrameScore[]): RecapCandidateRun[] {
  const candidates = frames
    .filter((frame) => frame.score >= VISUAL_SCORE_MIN)
    .sort((left, right) => left.timeSec - right.timeSec);
  const runs: RecapCandidateRun[] = [];
  let current: { startSec: number; lastSec: number; count: number } | null = null;
  for (const frame of candidates) {
    if (!current || frame.timeSec - current.lastSec > CANDIDATE_RUN_GAP_SECONDS + SAMPLE_INTERVAL_SECONDS) {
      if (current && current.count >= 2) {
        const endSec = current.lastSec + SAMPLE_INTERVAL_SECONDS;
        if (endSec - current.startSec >= MIN_CANDIDATE_RUN_SECONDS) {
          runs.push({ startSec: current.startSec, endSec });
        }
      }
      current = { startSec: frame.timeSec, lastSec: frame.timeSec, count: 1 };
    } else {
      current.lastSec = frame.timeSec;
      current.count += 1;
    }
  }
  if (current && current.count >= 2) {
    const endSec = current.lastSec + SAMPLE_INTERVAL_SECONDS;
    if (endSec - current.startSec >= MIN_CANDIDATE_RUN_SECONDS) {
      runs.push({ startSec: current.startSec, endSec });
    }
  }
  return runs;
}

export function buildRecapIntroMarker(
  runs: readonly RecapConfirmedRun[],
  durationMs: number,
): PlaybackMarker | null {
  if (runs.length === 0 || durationMs <= 0) return null;
  const ordered = [...runs].sort((left, right) => left.startSec - right.startSec);
  const blocks: RecapConfirmedRun[][] = [];
  for (const run of ordered) {
    const current = blocks.at(-1);
    if (current && run.startSec - current.at(-1)!.endSec <= CUE_JOIN_GAP_SECONDS) {
      current.push(run);
    } else {
      blocks.push([run]);
    }
  }
  const openingBlock = blocks.find((block) => block[0]!.startSec <= RECAP_START_WINDOW_SECONDS);
  if (!openingBlock) return null;
  const first = openingBlock[0]!;
  const last = openingBlock.at(-1)!;
  const startSec = first.startSec <= 2 ? 0 : Math.max(0, first.startSec - 0.5);
  const endSec = Math.min(durationMs / 1000, last.endSec);
  if (endSec - startSec < MIN_RECAP_SECONDS) return null;
  const startMs = Math.round(startSec * 1000);
  const endMs = Math.round(endSec * 1000);
  return {
    kind: "intro",
    startMs,
    endMs,
    skipToMs: endMs,
    confidence: 0.9,
    source: "hybrid",
  };
}

function scoreRecapFrame(frame: Uint8Array, integral: Uint32Array): number {
  const rowWidth = FRAME_WIDTH + 1;
  for (let y = 0; y < FRAME_HEIGHT; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < FRAME_WIDTH; x += 1) {
      rowSum += frame[y * FRAME_WIDTH + x]!;
      integral[(y + 1) * rowWidth + (x + 1)] = integral[y * rowWidth + (x + 1)]! + rowSum;
    }
  }
  const area = (LOCAL_RADIUS * 2 + 1) ** 2;
  let high = 0;
  let total = 0;
  for (let y = LOCAL_RADIUS + 1; y < FRAME_HEIGHT - LOCAL_RADIUS - 1; y += 1) {
    for (let x = LOCAL_RADIUS + 1; x < FRAME_WIDTH - LOCAL_RADIUS - 1; x += 1) {
      total += 1;
      const value = frame[y * FRAME_WIDTH + x]!;
      if (value < BRIGHT_THRESHOLD) continue;
      const x0 = x - LOCAL_RADIUS;
      const y0 = y - LOCAL_RADIUS;
      const x1 = x + LOCAL_RADIUS + 1;
      const y1 = y + LOCAL_RADIUS + 1;
      const sum =
        integral[y1 * rowWidth + x1]! -
        integral[y0 * rowWidth + x1]! -
        integral[y1 * rowWidth + x0]! +
        integral[y0 * rowWidth + x0]!;
      if (value - sum / area >= LOCAL_DELTA) high += 1;
    }
  }
  return total > 0 ? high / total : 0;
}

function commandPrefix(args: string[]): { command: string; args: string[] } {
  if (process.platform === "linux" || process.platform === "darwin") {
    return { command: "nice", args: ["-n", "19", ...args] };
  }
  return { command: args[0]!, args: args.slice(1) };
}

let tesseractAvailable: Promise<boolean> | null = null;

function hasTesseract(): Promise<boolean> {
  if (!tesseractAvailable) {
    tesseractAvailable = new Promise((resolve) => {
      const child = spawn("tesseract", ["--version"], { stdio: "ignore" });
      let settled = false;
      const finish = (available: boolean) => {
        if (settled) return;
        settled = true;
        resolve(available);
      };
      child.once("error", () => finish(false));
      child.once("close", (code) => finish(code === 0));
    });
  }
  return tesseractAvailable;
}

function abortError(signal?: AbortSignal): Error {
  const error = new Error("Recap intro detection aborted");
  error.name = "AbortError";
  return signal?.reason instanceof Error ? signal.reason : error;
}

function readRawFrames(
  filePath: string,
  scanSeconds: number,
  signal?: AbortSignal,
): Promise<Buffer[]> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const prefix = commandPrefix([
      "ffmpeg",
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-ss",
      "0",
      "-t",
      scanSeconds.toFixed(3),
      "-i",
      filePath,
      "-an",
      "-sn",
      "-vf",
      `fps=${1 / SAMPLE_INTERVAL_SECONDS},${CROP_FILTER},scale=${FRAME_WIDTH}:${FRAME_HEIGHT},format=gray`,
      "-f",
      "rawvideo",
      "pipe:1",
    ]);
    const child = spawn(prefix.command, prefix.args, { stdio: ["ignore", "pipe", "ignore"] });
    const frames: Buffer[] = [];
    let carry = Buffer.alloc(0);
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
      carry = carry.length > 0 ? Buffer.concat([carry, chunk]) : Buffer.from(chunk);
      while (carry.length >= FRAME_BYTES) {
        frames.push(Buffer.from(carry.subarray(0, FRAME_BYTES)));
        carry = carry.subarray(FRAME_BYTES);
      }
    });
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) => {
      if (signal?.aborted) return finish(() => reject(abortError(signal)));
      if (code === 0) return finish(() => resolve(frames));
      finish(() => reject(new Error(`Recap intro scan exited with code ${code ?? "unknown"}`)));
    });
  });
}

function readFrameOcr(frame: Buffer, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve("");
      return;
    }
    const child = spawn("tesseract", ["-", "stdout", "--psm", "7", "-l", "eng"], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    let output = "";
    let settled = false;
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish("");
    }, OCR_TIMEOUT_MS);
    const onAbort = () => {
      child.kill("SIGKILL");
      finish("");
    };
    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(value);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.once("error", () => finish(""));
    child.once("close", (code) => finish(code === 0 ? output : ""));
    const header = Buffer.from(`P5\n${FRAME_WIDTH} ${FRAME_HEIGHT}\n255\n`, "ascii");
    child.stdin?.end(Buffer.concat([header, frame]));
  });
}

/**
 * Fallback for shows whose recap changes every episode, so audio matching
 * cannot find a repeated intro. It detects the opening "Previously on" (and
 * optional "Coming up") lower-third, confirms the wording with OCR, and marks
 * the pre-roll as an intro. Returns null when Tesseract is unavailable or no
 * opening cue is found.
 */
export async function findRecapIntroMarker(
  filePath: string,
  options: { durationMs: number; signal?: AbortSignal },
): Promise<PlaybackMarker | null> {
  const { durationMs, signal } = options;
  if (!(durationMs > 0) || !(await hasTesseract())) return null;
  const scanSeconds = Math.min(RECAP_SCAN_SECONDS, durationMs / 1000);
  if (scanSeconds < MIN_RECAP_SECONDS) return null;
  const frames = await readRawFrames(filePath, scanSeconds, signal);
  const integral = new Uint32Array((FRAME_WIDTH + 1) * (FRAME_HEIGHT + 1));
  const scored: Array<RecapFrameScore & { index: number }> = [];
  const candidates = new Map<number, RecapCandidateFrame>();
  for (const [index, frame] of frames.entries()) {
    const timeSec = index * SAMPLE_INTERVAL_SECONDS;
    const score = scoreRecapFrame(frame, integral);
    scored.push({ index, timeSec, score });
    if (score >= VISUAL_SCORE_MIN) {
      candidates.set(index, { timeSec, score, data: frame });
    }
  }
  const runs = findRecapCandidateRuns(scored);
  const confirmed: RecapConfirmedRun[] = [];
  for (const run of runs) {
    signal?.throwIfAborted();
    const runCandidates = [...candidates.values()]
      .filter((frame) => frame.timeSec >= run.startSec && frame.timeSec < run.endSec)
      .sort((left, right) => right.score - left.score);
    const picks: RecapCandidateFrame[] = [];
    for (const frame of runCandidates) {
      if (picks.every((existing) => Math.abs(existing.timeSec - frame.timeSec) >= 2)) {
        picks.push(frame);
      }
      if (picks.length >= OCR_PICK_LIMIT) break;
    }
    for (const pick of picks) {
      signal?.throwIfAborted();
      const text = await readFrameOcr(pick.data, signal);
      const cue = parseRecapCueText(text);
      if (cue) {
        confirmed.push({ ...run, cue });
        break;
      }
    }
  }
  signal?.throwIfAborted();
  return buildRecapIntroMarker(confirmed, durationMs);
}
