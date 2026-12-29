export function countLabel(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  const normalized = Number.isFinite(count)
    ? Math.max(0, Math.trunc(count))
    : 0;
  return `${normalized} ${normalized === 1 ? singular : plural}`;
}

export function titleCountLabel(count: number): string {
  return countLabel(count, "title");
}

export function itemCountLabel(count: number): string {
  return countLabel(count, "item");
}
