#!/usr/bin/env node
/**
 * Trim a log file by age and size without replacing its inode.
 *
 * Usage: node scripts/prune-logs.mjs <logFile> [retentionDays] [maxBytes]
 *
 * Active slot and gateway logs are written through long-lived append file
 * descriptors. Rewriting the file in place keeps those writers attached and
 * preserves bytes appended while the prune runs.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const DAY_MS = 24 * 60 * 60 * 1000;
const READ_BUFFER_BYTES = 1024 * 1024;

export const DEFAULT_RETENTION_DAYS = 7;
export const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

function lineTimestamp(line) {
  const marker = line.indexOf('"time":');
  if (marker === -1) return null;
  const match = line.slice(marker + 7).match(/^\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function countNewlines(buffer) {
  let count = 0;
  let index = -1;
  while ((index = buffer.indexOf(0x0a, index + 1)) !== -1) count++;
  return count;
}

function alignToNextLineStart(fd, offset, fileSize) {
  if (offset <= 0) return 0;
  if (offset >= fileSize) return fileSize;
  const buffer = Buffer.allocUnsafe(64 * 1024);
  let position = offset;
  while (position < fileSize) {
    const read = fs.readSync(
      fd,
      buffer,
      0,
      Math.min(buffer.length, fileSize - position),
      position,
    );
    if (read <= 0) break;
    const newline = buffer.subarray(0, read).indexOf(0x0a);
    if (newline !== -1) return position + newline + 1;
    position += read;
  }
  return fileSize;
}

function copyRange(sourceFd, destinationFd, sourceStart, sourceEnd, destinationStart, buffer) {
  let sourcePosition = sourceStart;
  let destinationPosition = destinationStart;
  let bytes = 0;
  let newlines = 0;
  let lastByte = 0x0a;
  while (sourcePosition < sourceEnd) {
    const read = fs.readSync(
      sourceFd,
      buffer,
      0,
      Math.min(buffer.length, sourceEnd - sourcePosition),
      sourcePosition,
    );
    if (read <= 0) break;
    const chunk = buffer.subarray(0, read);
    fs.writeSync(destinationFd, chunk, 0, read, destinationPosition);
    newlines += countNewlines(chunk);
    lastByte = chunk[read - 1];
    sourcePosition += read;
    destinationPosition += read;
    bytes += read;
  }
  return {
    bytes,
    lines: newlines + (bytes > 0 && lastByte !== 0x0a ? 1 : 0),
    end: destinationPosition,
  };
}

async function scanForRetentionStart(logFile, fileSize, cutoff) {
  let offset = 0;
  let retentionStart = 0;
  let lineCount = 0;
  const input = fs.createReadStream(logFile, {
    encoding: "utf8",
    start: 0,
    end: fileSize - 1,
  });
  const reader = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of reader) {
    lineCount++;
    const consumed = Buffer.byteLength(line, "utf8") + 1;
    const timestamp = lineTimestamp(line);
    if (timestamp !== null && timestamp < cutoff) {
      retentionStart = Math.min(offset + consumed, fileSize);
    }
    offset += consumed;
  }
  return { lineCount, retentionStart };
}

function replaceLogWithTemp(logFile, tmpFile, snapshotSize) {
  const logFd = fs.openSync(logFile, "r+");
  const tmpFd = fs.openSync(tmpFile, "r");
  try {
    const buffer = Buffer.allocUnsafe(READ_BUFFER_BYTES);
    let writePosition = 0;
    let tempPosition = 0;
    while (true) {
      const read = fs.readSync(tmpFd, buffer, 0, buffer.length, tempPosition);
      if (read <= 0) break;
      fs.writeSync(logFd, buffer, 0, read, writePosition);
      tempPosition += read;
      writePosition += read;
    }

    let copiedThrough = snapshotSize;
    for (let pass = 0; pass < 8; pass++) {
      const currentSize = fs.fstatSync(logFd).size;
      if (currentSize <= copiedThrough) break;
      const preserved = copyRange(
        logFd,
        logFd,
        copiedThrough,
        currentSize,
        writePosition,
        buffer,
      );
      writePosition = preserved.end;
      copiedThrough = currentSize;
    }
    fs.ftruncateSync(logFd, writePosition);
  } finally {
    fs.closeSync(tmpFd);
    fs.closeSync(logFd);
  }
}

export async function pruneLogFile(
  logFile,
  retentionDays = DEFAULT_RETENTION_DAYS,
  maxBytes = DEFAULT_MAX_BYTES,
) {
  if (!logFile || !fs.existsSync(logFile)) {
    return { kept: 0, removed: 0, skipped: true };
  }

  const stat = fs.statSync(logFile);
  if (!stat.isFile() || stat.size === 0) {
    return { kept: 0, removed: 0, skipped: false };
  }

  const safeRetentionDays = Number.isFinite(retentionDays) && retentionDays >= 0
    ? retentionDays
    : DEFAULT_RETENTION_DAYS;
  const safeMaxBytes = Number.isFinite(maxBytes) && maxBytes > 0
    ? Math.floor(maxBytes)
    : 0;
  const cutoff = Date.now() - safeRetentionDays * DAY_MS;
  const snapshotSize = stat.size;
  const { lineCount, retentionStart } = await scanForRetentionStart(
    logFile,
    snapshotSize,
    cutoff,
  );

  let sizeStart = 0;
  if (safeMaxBytes > 0 && snapshotSize > safeMaxBytes) {
    const scanFd = fs.openSync(logFile, "r");
    try {
      sizeStart = alignToNextLineStart(scanFd, snapshotSize - safeMaxBytes, snapshotSize);
    } finally {
      fs.closeSync(scanFd);
    }
  }

  const startOffset = Math.max(retentionStart, sizeStart);
  if (startOffset <= 0) {
    return { kept: lineCount, removed: 0, skipped: false };
  }

  const tmpFile = path.join(
    path.dirname(logFile),
    `.${path.basename(logFile)}.prune-${process.pid}.tmp`,
  );
  let keptLines = 0;
  try {
    const sourceFd = fs.openSync(logFile, "r");
    const tempFd = fs.openSync(tmpFile, "w", stat.mode & 0o777);
    try {
      if (startOffset < snapshotSize) {
        const buffer = Buffer.allocUnsafe(READ_BUFFER_BYTES);
        keptLines = copyRange(
          sourceFd,
          tempFd,
          startOffset,
          snapshotSize,
          0,
          buffer,
        ).lines;
      }
    } finally {
      fs.closeSync(tempFd);
      fs.closeSync(sourceFd);
    }
    replaceLogWithTemp(logFile, tmpFile, snapshotSize);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }

  return {
    kept: keptLines,
    removed: Math.max(0, lineCount - keptLines),
    skipped: false,
  };
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (invokedDirectly) {
  const logFile = process.argv[2];
  const retentionDays = process.argv[3] === undefined
    ? DEFAULT_RETENTION_DAYS
    : Number(process.argv[3]);
  const maxBytes = process.argv[4] === undefined
    ? DEFAULT_MAX_BYTES
    : Number(process.argv[4]);
  if (!logFile) {
    console.error("Usage: node scripts/prune-logs.mjs <logFile> [retentionDays] [maxBytes]");
    process.exit(1);
  }
  pruneLogFile(logFile, retentionDays, maxBytes)
    .then(({ kept, removed, skipped }) => {
      if (skipped) return;
      if (removed > 0) {
        console.log(`Pruned ${removed} log line(s); kept ${kept}`);
      }
    })
    .catch((err) => {
      console.error(`Log prune failed: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    });
}
