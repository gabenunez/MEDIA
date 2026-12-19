export interface HttpByteRange {
  start: number;
  end: number;
}

function parseRangeNumber(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Parse the first byte range in a single HTTP Range header. */
export function parseHttpRange(
  range: string | undefined,
  size: number,
): HttpByteRange | null {
  if (!range?.startsWith("bytes=") || size <= 0) return null;
  const spec = range.slice("bytes=".length).split(",")[0]?.trim();
  if (!spec) return null;
  const separator = spec.indexOf("-");
  if (separator === -1) return null;

  const startRaw = spec.slice(0, separator).trim();
  const endRaw = spec.slice(separator + 1).trim();
  if (!startRaw) {
    const suffix = parseRangeNumber(endRaw);
    if (suffix == null || suffix <= 0) return null;
    return { start: Math.max(size - suffix, 0), end: size - 1 };
  }

  const start = parseRangeNumber(startRaw);
  const end = endRaw ? parseRangeNumber(endRaw) : size - 1;
  if (start == null || end == null || start < 0 || start >= size || end < start) {
    return null;
  }
  return { start, end: Math.min(end, size - 1) };
}
