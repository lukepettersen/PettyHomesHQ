import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { docKind, imageType, wordText, zipEntry } from "./docText";

/** A tiny .zip with the given files (deflated), enough for zipEntry. */
function makeZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [], centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), data = new Uint8Array(deflateRawSync(enc.encode(text)));
    const l = new Uint8Array(30 + n.length + data.length), lv = new DataView(l.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(18, data.length, true); lv.setUint16(26, n.length, true);
    l.set(n, 30); l.set(data, 30 + n.length);
    const c = new Uint8Array(46 + n.length), cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(20, data.length, true); cv.setUint16(28, n.length, true); cv.setUint32(42, offset, true);
    c.set(n, 46);
    locals.push(l); centrals.push(c); offset += l.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, centrals.length, true); ev.setUint16(10, centrals.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let p = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, p); p += part.length; }
  return out;
}

describe("docKind", () => {
  it("sorts files by what can be read", () => {
    expect(docKind("PA.pdf", "application/pdf")).toBe("pdf");
    expect(docKind("scan.PDF", "application/octet-stream")).toBe("pdf");
    expect(docKind("letter.docx", "application/octet-stream")).toBe("word");
    expect(docKind("house.jpg", "image/jpeg")).toBe("image");
    expect(docKind("house.HEIC", "image/heic")).toBe("other");
    expect(docKind("list.csv", "text/csv")).toBe("text");
    expect(docKind("notes.txt", "")).toBe("text");
    expect(docKind("old.doc", "application/msword")).toBe("other");
  });
  it("picks an image type Claude accepts", () => {
    expect(imageType("a.png", "application/octet-stream")).toBe("image/png");
    expect(imageType("a.jpg", "image/jpeg")).toBe("image/jpeg");
  });
});

describe("wordText", () => {
  it("reads the paragraphs of a .docx", () => {
    const zip = makeZip({
      "[Content_Types].xml": "<Types/>",
      "word/document.xml": '<w:document><w:body><w:p><w:r><w:t>Seller: Ann &amp; Bob</w:t></w:r></w:p><w:p><w:r><w:t>Price</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">$450,000</w:t></w:r></w:p></w:body></w:document>',
    });
    expect(wordText(zip)).toBe("Seller: Ann & Bob\nPrice\t$450,000");
    expect(new TextDecoder().decode(zipEntry(zip, "[Content_Types].xml")!)).toBe("<Types/>");
  });
  it("gives null for anything that isn't a .docx", () => {
    expect(wordText(new TextEncoder().encode("not a zip at all"))).toBeNull();
    expect(wordText(makeZip({ "other.xml": "<x/>" }))).toBeNull();
  });
});
