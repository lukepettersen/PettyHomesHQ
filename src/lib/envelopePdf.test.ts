import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { envelopesPdf, pdfSafe } from "./envelopePdf";

describe("envelopes PDF", () => {
  it("one envelope-size page per address, none for people without one", async () => {
    const bytes = await envelopesPdf([{ name: "Erin Hoerchler", address: "2523 Clinton Avenue, Minneapolis, MN 55404" }, { name: "No Address", address: null }], "Petty Homes\n9 9th Ave N\nHopkins, MN 55343", "a7");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeGreaterThan(height);
  });
  it("swaps characters the PDF font can't draw", () => {
    expect(pdfSafe("O’Brien – 李")).toBe("O'Brien - ?");
  });
});
