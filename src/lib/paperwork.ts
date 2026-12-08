import { z } from "zod";

// Request paperwork (owner request 2026-11-04): ask a teammate (Alyssa) to write a form up in ClickContracts.
// The form list is the owner's: listing contract, amendment, change form, cancellation, cancel & relist, other.

export type PaperField = { key: string; label: string; type: "text" | "money" | "date" | "long"; when?: string[]; hint?: string };
export type PaperOption = { key: string; label: string };
export type PaperType = { key: string; label: string; fields: PaperField[]; options?: PaperOption[] };

const address: PaperField = { key: "address", label: "Property address", type: "text" };
const offMarket: PaperField = { key: "offMarket", label: "Off-market date", type: "date" };
/** What can change on the NorthstarMLS Listing Change Form (owner 2026-11-05: only ask what Alyssa can't look up herself). */
export const CHANGE_OPTIONS: PaperOption[] = [
  { key: "price", label: "Price change" }, { key: "expiration", label: "Expiration date change" }, { key: "temp", label: "Temp. not available for showing" },
  { key: "active", label: "Back to Active" }, { key: "cancelled", label: "Cancelled" }, { key: "other", label: "Something else" },
];
/** The boxes on the Minnesota Realtors "Addendum to Purchase Agreement: Counteroffer" (owner request 2026-12-08). */
export const COUNTER_OPTIONS: PaperOption[] = [
  { key: "price", label: "Purchase price" }, { key: "earnest", label: "Earnest money" }, { key: "cash", label: "Cash %" },
  { key: "mortgage", label: "Mortgage financing %" }, { key: "closing", label: "Closing date" }, { key: "repairs", label: "FHA/lender repairs" },
  { key: "closingCosts", label: "Seller-paid closing costs" }, { key: "brokerComp", label: "Seller contribution to buyer's broker" }, { key: "other", label: "Other" },
];
export const PAPER_TYPES: PaperType[] = [
  // Buyer rep (owner request 2026-11-11): the term and what they'll pay; no property yet.
  { key: "buyerRep", label: "Buyer rep", fields: [{ key: "start", label: "Starts", type: "date" }, { key: "end", label: "Expires", type: "date" }, { key: "comp", label: "Compensation", type: "text", hint: "e.g. 2.7%" }, { key: "area", label: "Area or price range", type: "text" }] },
  // Touring agreement (owner request 2026-11-13): the short agreement to show a buyer homes before a buyer rep.
  { key: "touring", label: "Touring agreement", fields: [{ key: "homes", label: "Homes they'll tour", type: "long", hint: "Addresses, or \"any\"" }, { key: "start", label: "Starts", type: "date" }, { key: "end", label: "Expires", type: "date" }, { key: "comp", label: "Compensation", type: "text", hint: "e.g. 2.7%" }] },
  { key: "listing", label: "Listing contract", fields: [address, { key: "price", label: "List price", type: "money" }, { key: "start", label: "Listing starts", type: "date" }, { key: "end", label: "Listing expires", type: "date" }] },
  { key: "amendment", label: "Amendment", fields: [address, { key: "changes", label: "What's changing", type: "long" }] },
  { key: "counter", label: "Counteroffer", options: COUNTER_OPTIONS, fields: [
    address, { key: "paDate", label: "Purchase agreement dated", type: "date" },
    { key: "price", label: "Purchase price", type: "money", when: ["price"] },
    { key: "earnest", label: "Earnest money total", type: "money", when: ["earnest"] },
    { key: "cash", label: "Cash", type: "text", when: ["cash"], hint: "% of the sale price, e.g. 20%" },
    { key: "mortgage", label: "Mortgage financing", type: "text", when: ["mortgage"], hint: "% of the sale price, e.g. 80%" },
    { key: "closing", label: "Closing date", type: "date", when: ["closing"] },
    { key: "repairs", label: "Seller does FHA/lender repairs up to", type: "money", when: ["repairs"] },
    { key: "closingCosts", label: "Seller pays buyer's closing costs up to", type: "text", when: ["closingCosts"], hint: "$ or %, e.g. $5,000 or 3%" },
    { key: "brokerComp", label: "Seller contribution to buyer's broker", type: "text", when: ["brokerComp"], hint: "$ or %, e.g. 2.5%" },
    { key: "changes", label: "Other terms", type: "long", when: ["other"] },
  ] },
  { key: "change", label: "Change form", options: CHANGE_OPTIONS, fields: [
    address, { key: "newPrice", label: "New list price", type: "money", when: ["price"] },
    { key: "newExpires", label: "New expiration date", type: "date", when: ["expiration"] },
    { ...offMarket, when: ["temp", "cancelled"] }, { key: "changes", label: "Other changes", type: "long", when: ["other"], hint: 'Like "Bedrooms = 4"' },
  ] },
  { key: "cancel", label: "Cancellation", fields: [address, offMarket, { key: "reason", label: "Why it's cancelling", type: "long" }] },
  { key: "relist", label: "Cancel & relist", fields: [address, offMarket, { key: "newPrice", label: "New list price", type: "money" }, { key: "start", label: "New listing starts", type: "date" }, { key: "end", label: "New listing expires", type: "date" }] },
  { key: "other", label: "Other", fields: [{ key: "form", label: "Which form", type: "text" }, address] },
];

/** The boxes checked on a Change form ("price,expiration" in values.checks). */
export const checksOf = (values: Record<string, string>) => (values.checks ?? "").split(",").map((x) => x.trim()).filter(Boolean);
/** Fields to show: those with no "when", or whose option is checked. */
export const shownFields = (t: PaperType, values: Record<string, string>) => { const c = checksOf(values); return t.fields.filter((f) => !f.when || f.when.some((w) => c.includes(w))); };

// ---------- Steps (editable in Admin → Paperwork steps; AppSetting "paperwork.steps") ----------

/** One step; `when` is a Change form option it only applies to ("" = always). {address}, {newPrice}… fill in from the request. */
export type PaperStep = { text: string; when: string };
export type PaperSteps = Record<string, PaperStep[]>;
const st = (text: string, when = ""): PaperStep => ({ text, when });
const TOP = st("Search the listing in ClickContracts for its MLS number, then fill the top: Listing Number, Address {address}, Listing Office ID, Listing Agent ID and Listing Agent Name.");
const CHANGE_FORM = st("In ClickContracts, open the NorthstarMLS Listing Change Form and Contract Amendment for {address}.");
const DATED = st('Fill in "listing contract dated" with the original listing contract date (on the signed listing contract).');
export const DEFAULT_STEPS: PaperSteps = {
  buyerRep: [
    st("In ClickContracts, open a new Buyer Representation Agreement for {client}."),
    st("Fill in the buyers' legal names ({legal}) and contact info from their HQ page."),
    st("Term: starts {start}, expires {end}."),
    st("Compensation: {comp}."),
    st("Area / price range if the form asks: {area}."),
    st("Send it to {client} for signatures, then add the signed copy to their Files in HQ and fill in Buyer rep signed / expires on their buyer deal."),
  ],
  touring: [
    st("In ClickContracts, open a new Touring Agreement for {client}."),
    st("Fill in the buyers' legal names ({legal}) and contact info from their HQ page."),
    st("Homes they'll tour: {homes}"),
    st("Term: starts {start}, expires {end}. Compensation: {comp}."),
    st("Send it to {client} for signatures before the showing, then add the signed copy to their Files in HQ."),
  ],
  listing: [st("In ClickContracts, open a new listing contract for {client}."), st("Sellers' legal names: {legal}."), st("Property {address}, list price {price}."), st("Listing starts {start} and expires {end}."), st("Send it for signatures.")],
  amendment: [st("In ClickContracts, open an amendment to the purchase agreement for {address}."), st("Write in the changes: {changes}"), st("Send it for signatures.")],
  counter: [
    st("In ClickContracts, open the Addendum to Purchase Agreement: Counteroffer for {address}."),
    st("Fill in the purchase agreement date ({paDate}; it's on the offer) and the property address."),
    st("Check Purchase price: {price}.", "price"),
    st("Check Earnest money: a total of {earnest}.", "earnest"),
    st("Check Cash: {cash} of the sale price, which includes the earnest money.", "cash"),
    st("Check Mortgage financing: {mortgage} of the sale price.", "mortgage"),
    st("Check Closing date: {closing}.", "closing"),
    st("Check Seller agrees to complete all FHA/Lender required repairs, not to exceed {repairs}.", "repairs"),
    st("Check Seller shall pay Buyer's closing costs, prepaids, insurance and…, not to exceed {closingCosts}.", "closingCosts"),
    st("Check Seller contribution to Buyer's Broker's Compensation: {brokerComp}.", "brokerComp"),
    st("Check OTHER and write: {changes}", "other"),
    st("Send it to {client} for signatures. Remember it only counts once signed and delivered."),
  ],
  change: [
    CHANGE_FORM, TOP,
    st("Check Price Change and enter the New List Price: {newPrice}.", "price"),
    st("Check Expiration Date Change: Old Expiration Date (from the listing contract), New Expiration Date {newExpires}. If the old date has passed, it must be signed within 7 days of it; after that it has to be a new listing.", "expiration"),
    st("Check Status Change → Temp. Not Avail. For Showing, Off-Market Date {offMarket}.", "temp"),
    st("Check Status Change → Active.", "active"),
    st("Check Status Change → Cancelled, Off-Market Date {offMarket}. The owners and the broker must sign to cancel.", "cancelled"),
    st('Under OTHER, write each change as "Field = value": {changes}', "other"),
    DATED, st("Send it for signatures (owners and agent)."),
  ],
  cancel: [CHANGE_FORM, TOP, st("Check Status Change → Cancelled, Off-Market Date {offMarket}."), DATED, st("Send it for signatures. The owners and the broker must sign to cancel.")],
  relist: [CHANGE_FORM, TOP, st("Check Status Change → Cancelled, Off-Market Date {offMarket}."), DATED, st("Open a new listing contract for {client}: list price {newPrice}, starts {start}, expires {end}."), st("Send both for signatures. The owners and the broker must sign to cancel.")],
  other: [st("In ClickContracts, open {form} for {address}."), st("Send it for signatures.")],
};

export type PaperConfig = { steps: PaperSteps; custom: PaperType[] };

/** The saved setup: steps per form (defaults for built-in forms with none saved) and the owner's own forms. */
export function cleanConfig(v: unknown): PaperConfig {
  const src = v && typeof v === "object" ? (v as { steps?: unknown; custom?: unknown }) : {};
  const custom = (Array.isArray(src.custom) ? src.custom : []).map((c) => (c && typeof c === "object" ? c as { key?: unknown; label?: unknown } : {}))
    .filter((c) => typeof c.key === "string" && /^c_[a-z0-9]{4,24}$/.test(c.key) && typeof c.label === "string" && c.label.trim())
    .slice(0, 40).map((c) => customType(String(c.key), String(c.label).trim().slice(0, 60)));
  const saved = src.steps && typeof src.steps === "object" ? (src.steps as Record<string, unknown>) : {};
  const steps: PaperSteps = {};
  for (const t of allTypes(custom)) {
    const rows = Array.isArray(saved[t.key]) ? (saved[t.key] as unknown[]) : null;
    const opts = (t.options ?? []).map((o) => o.key);
    steps[t.key] = rows
      ? rows.map((r) => (r && typeof r === "object" ? r as Partial<PaperStep> : {})).map((r) => ({ text: String(r.text ?? "").trim().slice(0, 500), when: opts.includes(String(r.when)) ? String(r.when) : "" })).filter((r) => r.text).slice(0, 40)
      : DEFAULT_STEPS[t.key] ?? [];
  }
  return { steps, custom };
}

/** The placeholders a form's steps can use, for the Admin hint. */
export const placeholdersFor = (t: PaperType) => ["client", "legal", ...t.fields.map((f) => f.key), "notes"];

/** Forms the owner added in Admin → Paperwork steps: a name and steps, with the property address to fill in. */
export const customType = (key: string, label: string): PaperType => ({ key, label, fields: [address] });
/** Every form in the Request paperwork pop-up: the built-in ones, the owner's own, then Other. */
export const allTypes = (custom: PaperType[] = []) => [...PAPER_TYPES.filter((t) => t.key !== "other"), ...custom, PAPER_TYPES.find((t) => t.key === "other")!];
export const paperType = (key: string, custom: PaperType[] = []) => allTypes(custom).find((t) => t.key === key) ?? null;

export const paperSchema = z.object({
  type: z.string().refine((k) => !!paperType(k) || /^c_[a-z0-9]{4,24}$/.test(k), "Pick which form."),
  values: z.record(z.string(), z.string().trim().max(2000)).default({}),
  notes: z.string().trim().max(4000).default(""),
});
export type PaperRequest = z.infer<typeof paperSchema>;

const money = (v: string) => { const n = Number(v.replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? `$${n.toLocaleString("en-US")}` : v; };
const day = (v: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : v; };
const show = (f: PaperField, v: string) => (f.type === "money" ? money(v) : f.type === "date" ? day(v) : v);

/** The form's name as it reads in the task ("listing contract", or what they typed for Other). */
export function formName(r: PaperRequest, custom: PaperType[] = []): string {
  const t = paperType(r.type, custom);
  if (!t) return "a form";
  return t.key === "other" ? (r.values.form?.trim() || "a form") : t.label.toLowerCase();
}

/** The task title: "Write up listing contract in ClickContracts · Jane Smith". */
export function paperTitle(r: PaperRequest, personName: string, custom: PaperType[] = []): string {
  return `Write up ${formName(r, custom)} in ClickContracts · ${personName}`;
}

/** What's filled in, one per line ("List price: $350,000"), then the notes. Blank fields are left out. */
export function paperDetails(r: PaperRequest, custom: PaperType[] = []): string {
  const t = paperType(r.type, custom);
  if (!t) return r.notes ? `Notes: ${r.notes}` : "";
  const checks = checksOf(r.values).map((k) => t.options?.find((o) => o.key === k)?.label).filter(Boolean);
  const lines = [...(checks.length ? [`Changing: ${checks.join(", ")}`] : []), ...shownFields(t, r.values).filter((f) => f.key !== "form" && r.values[f.key]?.trim()).map((f) => `${f.label}: ${show(f, r.values[f.key].trim())}`)];
  if (r.notes) lines.push(`Notes: ${r.notes}`);
  return lines.join("\n");
}

/** Something to act on: Other needs its form named, and there has to be an address or a note. */
export function paperProblem(r: PaperRequest, custom: PaperType[] = []): string | null {
  if (!paperType(r.type, custom)) return "That form was removed. Pick another.";
  if (r.type === "other" && !r.values.form?.trim()) return "Say which form.";
  const t = paperType(r.type, custom)!;
  if (t.fields.some((f) => f.key === "address") && !r.values.address?.trim() && !r.notes) return "Add the property address or a note.";
  if ((r.type === "change" || r.type === "counter") && !checksOf(r.values).length) return "Check what's changing.";
  return null;
}

/** The text to the teammate's cell. A YES reply checks the task off. */
export function paperText(r: PaperRequest, personName: string, from: string, custom: PaperType[] = []): string {
  const d = paperDetails(r, custom);
  return `HQ: ${from} needs ${aOrAn(formName(r, custom))} for ${personName} in ClickContracts.${d ? `\n${d}` : ""}\nThe steps are on the task in HQ. Reply YES when it's written up and ready to sign.`;
}

/** "an amendment", "a listing contract". */
export const aOrAn = (s: string) => (/^(a |an |the )/i.test(s) ? s : `${/^[aeiou]/i.test(s) ? "an" : "a"} ${s}`);

/**
 * The steps for this request with its values filled in: steps for unchecked Change form boxes are left out, and a
 * blank value reads "____" (the listing contract date says where to find it).
 */
export function paperSteps(r: PaperRequest, personName: string, steps: PaperSteps, custom: PaperType[] = [], legalNames = ""): string[] {
  const t = paperType(r.type, custom);
  if (!t) return [];
  const checks = checksOf(r.values);
  const fieldOf = (k: string) => t.fields.find((f) => f.key === k);
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (k === "client") return personName;
    if (k === "legal") return legalNames.trim() || "____ (not in HQ yet: ask them, and save it in Details → Legal names)";
    if (k === "notes") return r.notes || "____";
    const v = r.values[k]?.trim();
    if (v) { const f = fieldOf(k); return f ? show(f, v) : v; }
    return "____";
  });
  return (steps[t.key] ?? []).filter((s) => !s.when || checks.includes(s.when)).map((s) => fill(s.text));
}

export const SOURCE_PREFIX = "paperwork:";
