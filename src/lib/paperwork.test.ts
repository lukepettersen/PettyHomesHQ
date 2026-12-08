import { describe, expect, it } from "vitest";
import { cleanConfig, DEFAULT_STEPS, PAPER_TYPES, paperDetails, paperProblem, paperSchema, paperSteps, paperText, paperTitle } from "./paperwork";

describe("paperwork requests", () => {
  it("has the owner's forms", () => {
    expect(PAPER_TYPES.map((t) => t.label)).toEqual(["Buyer rep", "Touring agreement", "Listing contract", "Amendment", "Counteroffer", "Change form", "Cancellation", "Cancel & relist", "Other"]);
  });
  it("titles, details and the text read cleanly", () => {
    const r = paperSchema.parse({ type: "listing", values: { address: "12 Elm St, Austin, MN", price: "350000", start: "2026-11-10", end: "", junk: "x" }, notes: "Lockbox on back door" });
    expect(paperTitle(r, "Jane Smith")).toBe("Write up listing contract in ClickContracts · Jane Smith");
    expect(paperDetails(r)).toBe("Property address: 12 Elm St, Austin, MN\nList price: $350,000\nListing starts: 11/10/2026\nNotes: Lockbox on back door");
    expect(paperText(r, "Jane Smith", "Luke")).toMatch(/^HQ: Luke needs a listing contract for Jane Smith in ClickContracts\.\n/);
    expect(paperText(paperSchema.parse({ type: "amendment", values: { address: "1 A St" } }), "Jo", "Luke")).toContain("needs an amendment");
  });
  it("Other uses the form they typed and needs it", () => {
    const r = paperSchema.parse({ type: "other", values: { form: "Price reduction addendum", address: "1 A St" } });
    expect(paperTitle(r, "Jo")).toBe("Write up Price reduction addendum in ClickContracts · Jo");
    expect(paperProblem(paperSchema.parse({ type: "other", values: { address: "1 A St" } }))).toBe("Say which form.");
  });
  it("needs an address or a note, and a real form", () => {
    expect(paperProblem(paperSchema.parse({ type: "cancel", values: {} }))).toMatch(/address or a note/);
    expect(paperProblem(paperSchema.parse({ type: "cancel", values: {}, notes: "Buyer walked" }))).toBeNull();
    expect(paperSchema.safeParse({ type: "nope" }).success).toBe(false);
  });

  it("change form: only the checked boxes' steps, values filled, nothing she can look up is asked", () => {
    const r = paperSchema.parse({ type: "change", values: { address: "4385 Trenton Lane N #212", checks: "price", newPrice: "409900" } });
    expect(paperProblem(r)).toBeNull();
    expect(paperDetails(r)).toContain("Changing: Price change");
    const steps = paperSteps(r, "Susan Lach", DEFAULT_STEPS);
    expect(steps.some((s) => s.includes("New List Price: $409,900."))).toBe(true);
    expect(steps.some((s) => /Expiration/.test(s))).toBe(false);
    expect(steps.find((s) => s.includes("listing contract dated"))).toContain("(on the signed listing contract)");
    expect(steps[1]).toMatch(/^Search the listing in ClickContracts for its MLS number/);
    expect(paperProblem(paperSchema.parse({ type: "change", values: { address: "x" } }))).toBe("Check what's changing.");
  });
  it("own forms: saved with their steps; unknown ones are refused", () => {
    const cfg = cleanConfig({ custom: [{ key: "c_abcd1234", label: "Buyer rep agreement" }, { key: "bad", label: "x" }], steps: { c_abcd1234: [{ text: "Open it for {client} at {address}", when: "" }], change: [{ text: "Only this", when: "price" }] } });
    expect(cfg.custom.map((c) => c.label)).toEqual(["Buyer rep agreement"]);
    expect(cfg.steps.listing).toEqual(DEFAULT_STEPS.listing);
    const r = paperSchema.parse({ type: "c_abcd1234", values: { address: "1 A St" } });
    expect(paperTitle(r, "Jo", cfg.custom)).toBe("Write up buyer rep agreement in ClickContracts · Jo");
    expect(paperSteps(r, "Jo", cfg.steps, cfg.custom)).toEqual(["Open it for Jo at 1 A St"]);
    expect(paperProblem(r)).toBe("That form was removed. Pick another.");
  });

  it("buyer rep: no address needed, steps filled in", () => {
    const r = paperSchema.parse({ type: "buyerRep", values: { start: "2026-11-11", end: "2027-05-11", comp: "2.7%" } });
    expect(paperProblem(r)).toBeNull();
    expect(paperTitle(r, "Nicole & Garrett Hess")).toBe("Write up buyer rep in ClickContracts · Nicole & Garrett Hess");
    const steps = paperSteps(r, "Nicole & Garrett Hess", DEFAULT_STEPS);
    expect(steps[0]).toBe("In ClickContracts, open a new Buyer Representation Agreement for Nicole & Garrett Hess.");
    expect(steps).toContain("Term: starts 11/11/2026, expires 5/11/2027.");
    expect(steps).toContain("Compensation: 2.7%.");
  });
  it("fills legal names from Details, or says to get them", () => {
    const r = paperSchema.parse({ type: "buyerRep", values: {} });
    expect(paperSteps(r, "Sarah and Jake Ehresmann", DEFAULT_STEPS, [], "Sarah Ann Ehresmann, Jacob Lee Ehresmann")[1]).toBe("Fill in the buyers' legal names (Sarah Ann Ehresmann, Jacob Lee Ehresmann) and contact info from their HQ page.");
    expect(paperSteps(r, "Sarah and Jake Ehresmann", DEFAULT_STEPS)[1]).toContain("not in HQ yet");
  });
});

describe("counteroffer", () => {
  const r = { type: "counter", values: { address: "2030 Ridge Dr #32", paDate: "2026-12-07", checks: "price,closingCosts", price: "155000", closingCosts: "3%", closing: "2027-01-30" }, notes: "" };
  it("needs a box checked", () => {
    expect(paperProblem({ ...r, values: { address: "x" } })).toBe("Check what's changing.");
    expect(paperProblem(r)).toBeNull();
  });
  it("lists only the checked terms and their steps", () => {
    const d = paperDetails(r);
    expect(d).toContain("Changing: Purchase price, Seller-paid closing costs");
    expect(d).toContain("Purchase price: $155,000");
    expect(d).not.toContain("Closing date");
    const steps = paperSteps(r, "Elder", DEFAULT_STEPS);
    expect(steps.some((s) => s.includes("Purchase price: $155,000"))).toBe(true);
    expect(steps.some((s) => s.includes("not to exceed 3%"))).toBe(true);
    expect(steps.some((s) => s.includes("Closing date"))).toBe(false);
    expect(steps[1]).toContain("12/7/2026");
  });
});
