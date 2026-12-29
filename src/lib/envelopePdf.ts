// Envelopes as a PDF (owner request 2026-12-29): printing the HTML page let the browser add its own header and
// footer (date, time, "Envelopes", about:blank). A PDF prints exactly what's on it, one envelope-size page each.
import { PDFDocument, StandardFonts } from "pdf-lib";
import { addressLines, ENVELOPES, type EnvelopeSize, type LabelRow } from "./labels";

const PT = 72; // points per inch
/** The built-in PDF font only has Western characters; anything else prints as "?" instead of failing. */
export const pdfSafe = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function envelopesPdf(rows: LabelRow[], returnAddress: string, size: EnvelopeSize = "a7"): Promise<Uint8Array> {
  const { w, h } = ENVELOPES[size] ?? ENVELOPES.a7;
  const doc = await PDFDocument.create();
  doc.setTitle("Envelopes");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ret = returnAddress.split("\n").map((l) => pdfSafe(l.trim())).filter(Boolean).slice(0, 4);
  const retSize = w >= 7 ? 9 : 8, big = w >= 7 ? 13 : 11.5;
  const toLeft = w * 0.36 * PT, toTop = h * 0.42 * PT, toWidth = (w - w * 0.36 - 0.3) * PT;
  const fit = (text: string, sz: number) => { let t = text; while (t.length > 1 && font.widthOfTextAtSize(t, sz) > toWidth) t = t.slice(0, -1); return t; };
  for (const r of rows.filter((x) => x.address?.trim())) {
    const page = doc.addPage([w * PT, h * PT]);
    ret.forEach((l, i) => page.drawText(l, { x: 0.35 * PT, y: h * PT - 0.3 * PT - retSize - i * retSize * 1.25, size: retSize, font }));
    const lines = [r.name, ...addressLines(r.address!)].map(pdfSafe);
    const sz = Math.max(...lines.map((l) => l.length)) > 36 ? big - 2 : big;
    lines.forEach((l, i) => page.drawText(fit(l, sz), { x: toLeft, y: h * PT - toTop - sz - i * sz * 1.3, size: sz, font }));
  }
  return doc.save();
}
