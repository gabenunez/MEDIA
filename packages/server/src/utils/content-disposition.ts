/** Build an attachment header with an ASCII fallback and a UTF-8 filename. */
export function attachmentContentDisposition(fileName: string): string {
  const cleaned = fileName.replace(/[\r\n]/g, "").trim() || "video";
  const fallback = cleaned
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(cleaned).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
