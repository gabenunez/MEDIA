export const REMOVE_LOCAL_DOWNLOAD_CONFIRM =
  "Remove this download from this device? The original on your MEDIA! server is not deleted.";

export const REMOVE_ALL_LOCAL_DOWNLOADS_CONFIRM =
  "Remove every downloaded title from this device? Nothing on your MEDIA! server is deleted.";

export { formatByteSize as formatDownloadSize } from "@/lib/utils";

export function sumOfflineBytes(
  items: Array<{ bytes?: number | null }>,
): number {
  return items.reduce((total, item) => {
    const bytes = item.bytes;
    return total + (typeof bytes === "number" && Number.isFinite(bytes) && bytes > 0
      ? bytes
      : 0);
  }, 0);
}
