import { describe, expect, it } from "vitest";
import { applyPicks, candidatesFor, currentLinks, hqField, HQ_FIELDS, moveAnswers, renameInForm, renameMergeTokens } from "./fieldMap";
import { DEFAULT_FORMS, type PaSection } from "./pa";

const fresh = (label: string) => `q${label.replace(/\W/g, "")}`;
const seller: PaSection[] = [
  { id: "p", name: "Property", fields: [{ key: "address", label: "Address", type: "text" }, { key: "hoa", label: "HOA?", type: "yesno" }, { key: "qAssoc", label: "Association?", type: "yesno" }] },
  { id: "n", name: "Notes", showIf: "hoa=Yes", fields: [{ key: "qInsp", label: "Inspection appointment", type: "datetime" }, { key: "qHoaFee", label: "HOA fee", type: "money", showIf: "hoa=Yes" }] },
];

describe("field map", () => {
  it("lists every fact once, with uses", () => {
    const keys = HQ_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of HQ_FIELDS) expect(f.uses.length).toBeGreaterThan(0);
  });

  it("reads today's links from a form", () => {
    const links = currentLinks("sellerPa", seller);
    expect(links.hoa).toBe("hoa");
    expect(links.inspAppt).toBe("");
    expect(links.consult).toBeUndefined(); // file-only fact
    expect(currentLinks("buyerPa", DEFAULT_FORMS.buyer).inspAppt).toBe("inspAppt");
  });

  it("offers questions of the right kind", () => {
    expect(candidatesFor(hqField("inspAppt")!, seller).map((q) => q.key)).toEqual(["qInsp"]);
    expect(candidatesFor(hqField("hoa")!, seller).map((q) => q.key)).toEqual(["hoa", "qAssoc"]);
  });

  it("links a question: it takes the fact's key", () => {
    const r = applyPicks("sellerPa", seller, { inspAppt: "qInsp" }, fresh);
    expect(r.renames).toEqual({ qInsp: "inspAppt" });
    expect(r.sections[1].fields[0].key).toBe("inspAppt");
  });

  it("swapping which question supplies a fact frees the old one and fixes Show only if", () => {
    const r = applyPicks("sellerPa", seller, { hoa: "qAssoc" }, fresh);
    expect(r.renames).toEqual({ hoa: "qHOA", qAssoc: "hoa" });
    expect(r.sections[1].showIf).toBe("qHOA=Yes");
    expect(r.sections[1].fields[1].showIf).toBe("qHOA=Yes");
  });

  it("not asked frees the question", () => {
    expect(applyPicks("sellerPa", seller, { hoa: "" }, fresh).renames).toEqual({ hoa: "qHOA" });
  });

  it("refuses wrong kinds, built-ins and doubles", () => {
    expect(() => applyPicks("sellerPa", seller, { inspAppt: "qAssoc" }, fresh)).toThrow(/wrong kind/);
    expect(() => applyPicks("sellerPa", seller, { address: "" }, fresh)).toThrow(/built in/);
    expect(() => applyPicks("sellerPa", seller, { hoa: "qAssoc", newc: "qAssoc" }, fresh)).toThrow(/both/);
  });

  it("a question asked in two sections is one question", () => {
    const twice: PaSection[] = [{ id: "a", name: "Home", fields: [{ key: "address", label: "Address", type: "text" }] }, { id: "b", name: "Listing", fields: [{ key: "address", label: "Address", type: "text" }, { key: "qP", label: "Photos day", type: "date" }] }];
    const r = applyPicks("listingFile", twice, { address: "address", photos: "qP" }, fresh);
    expect(r.renames).toEqual({ qP: "photos" });
  });

  it("unchanged picks change nothing", () => {
    expect(applyPicks("sellerPa", seller, currentLinks("sellerPa", seller), fresh).renames).toEqual({});
  });

  it("moves saved answers with their question, all at once", () => {
    expect(moveAnswers({ hoa: "No", qAssoc: "Yes", x: "1" }, { hoa: "qHOA", qAssoc: "hoa" })).toEqual({ qHOA: "No", hoa: "Yes", x: "1" });
    expect(moveAnswers({ qInsp: "2026-12-10T09:00", qInsp_na: "yes" }, { qInsp: "inspAppt" })).toEqual({ inspAppt: "2026-12-10T09:00", inspAppt_na: "yes" });
    // An answer already under the new key stays when the moved question had none.
    expect(moveAnswers({ inspAppt: "2026-12-01T09:00" }, { qInsp: "inspAppt" })).toBeNull();
    // Built-in columns never move.
    expect(moveAnswers({ closing: "2026-12-01" }, { closing: "qX" })).toBeNull();
  });

  it("renames keys in Show only if", () => {
    expect(renameInForm(seller, { hoa: "h2" })[1].showIf).toBe("h2=Yes");
  });

  it("rewrites merge fields of a question that was relinked", () => {
    expect(renameMergeTokens("Hi {first_name}, see you {q_insp}", [["q_insp", "inspection_appointment"]])).toBe("Hi {first_name}, see you {inspection_appointment}");
  });
});
