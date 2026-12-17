import { inflateRawSync } from "node:zlib";

// Reading an uploaded file's words for the Claude app connector (owner request 2026-12-17). Server-side only (uses
// node:zlib); pure, unit tested in docText.test.ts. PDFs are read with unpdf in src/server/mcpRead.ts.

export type DocKind = "pdf" | "text" | "image" | "word" | "other";

/** Images Claude can look at directly. */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

export function docKind(name: string, contentType: string): DocKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const ct = contentType.toLowerCase().split(";")[0].trim();
  if (ct === "application/pdf" || ext === "pdf") return "pdf";
  if (ext === "docx" || ct === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "word";
  if ((IMAGE_TYPES as readonly string[]).includes(ct) || ["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) return "image";
  if (ct.startsWith("text/") || ["application/json", "application/xml", "application/csv"].includes(ct) || ["txt", "csv", "md", "json", "xml", "html", "htm", "eml", "vcf", "ics"].includes(ext)) return "text";
  return "other";
}

/** The image type to send Claude (from the stored type, else the file name). */
export function imageType(name: string, contentType: string): string {
  const ct = contentType.toLowerCase().split(";")[0].trim();
  if ((IMAGE_TYPES as readonly string[]).includes(ct)) return ct;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : "image/jpeg";
}

/** One file out of a .zip (a .docx is a zip). null when it isn't there or can't be read. */
export function zipEntry(zip: Uint8Array, path: string): Uint8Array | null {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) return null;
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= zip.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) return null;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(zip.subarray(p + 46, p + 46 + nameLen));
    if (name === path) {
      if (local + 30 > zip.length || v.getUint32(local, true) !== 0x04034b50) return null;
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = zip.subarray(start, start + size);
      try { return method === 0 ? data : method === 8 ? new Uint8Array(inflateRawSync(data)) : null; } catch { return null; }
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m);

/** The words in a Word (.docx) file, one paragraph per line. null when it isn't a readable .docx. */
export function wordText(bytes: Uint8Array): string | null {
  const xml = zipEntry(bytes, "word/document.xml");
  if (!xml) return null;
  const s = new TextDecoder().decode(xml)
    .replace(/<w:tab\/>/g, "\t").replace(/<w:br[^>]*\/>/g, "\n").replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decode(s).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
