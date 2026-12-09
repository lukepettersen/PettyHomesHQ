// Field map (owner request 2026-12-09, SPEC.md §7.5): the facts HQ reads from deal questions, which question on each
// form supplies each one, and what HQ uses it for. Linking a question to a fact gives that question the fact's key, so
// every feature (checklists, calendar invites, Sales, merge fields, weekly emails, Pipeline cards) reads it with no
// other change. Pure, unit tested in fieldMap.test.ts.
import { KEY_DATES, type FieldType, type PaSection } from "./pa";

export type FormId = "buyerPa" | "sellerPa" | "buyerFile" | "listingFile";
export const FORMS: [FormId, string][] = [["buyerPa", "Buyer contract"], ["sellerPa", "Seller contract"], ["buyerFile", "Buyer file"], ["listingFile", "Listing file"]];
export const formLabel = (f: FormId) => FORMS.find(([k]) => k === f)![1];

export type HqField = {
  key: string; label: string; group: string;
  /** Question types that can supply it. */
  types: FieldType[];
  /** The forms it can come from. */
  on: FormId[];
  /** Stored in its own column (address, price, contract dates, commission): the question can be reworded, not swapped. */
  builtIn?: boolean;
  /** What HQ does with it, in plain words. */
  uses: string[];
};

const PA: FormId[] = ["buyerPa", "sellerPa"];
const PA_LISTING: FormId[] = ["buyerPa", "sellerPa", "listingFile"];
const TEXT: FieldType[] = ["text"];
const DATE: FieldType[] = ["date", "date-na"];

export const HQ_FIELDS: HqField[] = [
  { key: "address", label: "Property address", group: "The property", types: TEXT, on: ["buyerPa", "sellerPa", "buyerFile", "listingFile"], builtIn: true,
    uses: ["Pipeline cards", "Calendar invite titles", "Sales", "Weekly emails", "ShowingTime matching", "Merge field {address}"] },
  { key: "price", label: "Price", group: "The property", types: ["money"], on: ["buyerPa", "sellerPa", "buyerFile", "listingFile"], builtIn: true,
    uses: ["Pipeline cards and totals", "Sales (price; list price from the listing file)", "Merge field {price}"] },
  { key: "ptype", label: "Property type", group: "The property", types: ["choice"], on: PA_LISTING, uses: ["Checklists: Only when Condo / townhome", "Contract box"] },
  { key: "year", label: "Year built", group: "The property", types: ["number", "text"], on: PA_LISTING, uses: ["Checklists: Only when Built before 1978", "Contract box"] },
  { key: "hoa", label: "HOA?", group: "The property", types: ["yesno"], on: PA_LISTING, uses: ["Checklists: Only when HOA property", "HOA doc rescission date (only with an HOA)", "Weekly contingency email"] },
  { key: "newc", label: "New construction?", group: "The property", types: ["yesno"], on: PA_LISTING, uses: ["Checklists: Only when New construction", "Contract box"] },

  { key: "commission", label: "Commission %", group: "Commission (owner only)", types: ["pct", "text"], on: PA_LISTING, builtIn: true,
    uses: ["Sales commission", "Merge field {commission_amount}", "Hidden from anyone without See commissions"] },
  { key: "bac", label: "BAC", group: "Commission (owner only)", types: ["money", "text"], on: ["buyerPa", "sellerPa", "buyerFile", "listingFile"], builtIn: true,
    uses: ["Commission box", "Hidden from anyone without See commissions"] },
  { key: "referralPct", label: "Referral %", group: "Commission (owner only)", types: ["pct"], on: PA, uses: ["Sales referral %"] },
  { key: "sc", label: "Seller contributions", group: "Contract terms", types: ["moneypct", "money"], on: PA, uses: ["Sales contributions", "Contract box", "Submit offer fills it in"] },
  { key: "em", label: "Earnest money", group: "Contract terms", types: ["money"], on: PA, uses: ["Contract box", "Submit offer fills it in"] },
  { key: "emTo", label: "Earnest money to", group: "Contract terms", types: ["client", "text"], on: PA, uses: ["Contract box"] },
  { key: "fin", label: "Buyer's financing", group: "Contract terms", types: ["choice"], on: PA, uses: ["Checklists: Only when FHA / VA loan", "Sales lender (Cash)", "Contract box"] },
  { key: "defect", label: "Material defect clause?", group: "Contract terms", types: ["yesno"], on: PA, uses: ["Checklists: Only when YES / NO material defect clause"] },

  { key: "finalAcceptance", label: "Final Acceptance", group: "Dates", types: DATE, on: PA, builtIn: true,
    uses: ["Checklists (dates count from it)", "Calendar invites", "Merge field {final_acceptance_date}"] },
  { key: "inspAppt", label: "Inspection appointment", group: "Dates", types: ["datetime"], on: PA,
    uses: ["Checklists (dates count from it)", "Calendar invites", "Merge field {inspection_appointment}"] },
  { key: "inspection", label: "Inspection deadline", group: "Dates", types: DATE, on: PA, builtIn: true,
    uses: ["Checklists", "Calendar invites", "Weekly contingency email", "Merge field {inspection_date}"] },
  { key: "writtenStatement", label: "Written Statement", group: "Dates", types: DATE, on: PA, builtIn: true,
    uses: ["Checklists (and Only when Written statement included)", "Calendar invites", "Weekly contingency email", "Merge field {written_statement_date}"] },
  { key: "hoaRescission", label: "HOA doc rescission", group: "Dates", types: DATE, on: PA, builtIn: true,
    uses: ["Checklists", "Calendar invites", "Weekly contingency email"] },
  { key: "closing", label: "Close date", group: "Dates", types: DATE, on: PA, builtIn: true,
    uses: ["Under Contract board", "Checklists", "Calendar invites", "Weekly closings email", "Sales close date", "Merge field {closing_date}"] },
  { key: "consult", label: "Consult date", group: "Dates", types: ["date"], on: ["buyerFile", "listingFile"], uses: ["Checklists (consult steps)"] },
  { key: "repExpires", label: "Buyer rep expires", group: "Dates", types: ["date"], on: ["buyerFile"], uses: ["Pipeline card (Rep expires)"] },
  { key: "photos", label: "Photos scheduled", group: "Dates", types: ["date"], on: ["listingFile"], uses: ["Pipeline card (Photos)"] },
  { key: "active", label: "Active date", group: "Dates", types: ["date"], on: ["listingFile"], uses: ["Pipeline card (days on market)", "Filled in when the listing moves to Active"] },

  { key: "lenderName", label: "Lender name", group: "People", types: TEXT, on: PA, uses: ["Sales lender", "Merge field {lender_name}"] },
  { key: "lenderCompany", label: "Lender company", group: "People", types: TEXT, on: PA, uses: ["Sales lender (when there's no name)"] },
  { key: "lender", label: "Lender", group: "People", types: TEXT, on: ["buyerFile"], uses: ["Merge field {lender_name} before there's a contract"] },
  { key: "titleCompany", label: "Title company", group: "People", types: TEXT, on: PA, uses: ["Merge field {title_company}"] },
];

/** Keys stored in their own columns or tables: never renamed by a re-link. */
export const COLUMN_KEYS = new Set<string>([...KEY_DATES.map(([k]) => k), "address", "price", "commission", "bac", "writtenStatement_na"]);
/** Questions on a form that could supply this fact (right type; built-in questions stay with their own fact). */
export const candidatesFor = (field: HqField, secs: PaSection[]) => questionsOf(secs).filter((q) => q.key === field.key || (field.types.includes(q.type) && !COLUMN_KEYS.has(q.key)));
const HQ_KEYS = new Set(HQ_FIELDS.map((f) => f.key));
export const isHqKey = (k: string) => HQ_KEYS.has(k);
export const hqField = (k: string) => HQ_FIELDS.find((f) => f.key === k);

export type Question = { key: string; label: string; type: FieldType; section: string };
/** Each question once: a key asked in two sections (the listing's address before and after listing) is one question. */
export const questionsOf = (secs: PaSection[]): Question[] => {
  const seen = new Set<string>();
  return secs.flatMap((s) => s.fields.filter((f) => !seen.has(f.key) && seen.add(f.key)).map((f) => ({ key: f.key, label: f.label, type: f.type, section: s.name })));
};


/** The fact → question key today for one form ("" = not asked). */
export function currentLinks(form: FormId, secs: PaSection[]): Record<string, string> {
  const keys = new Set(questionsOf(secs).map((q) => q.key));
  return Object.fromEntries(HQ_FIELDS.filter((f) => f.on.includes(form)).map((f) => [f.key, keys.has(f.key) ? f.key : ""]));
}

/**
 * The owner's picks for one form (fact key → the key, as loaded, of the question that should supply it; "" = none)
 * become re-keyed sections and renames (old key → new key). A question that loses its fact gets a fresh key of its own.
 * Built-in facts can't move. Throws a plain message for a bad pick.
 */
export function applyPicks(form: FormId, secs: PaSection[], picks: Record<string, string>, freshKey: (label: string) => string): { sections: PaSection[]; renames: Record<string, string> } {
  const qs = questionsOf(secs), byKey = new Map(qs.map((q) => [q.key, q]));
  const want = new Map<string, string>(); // question key (as loaded) → fact key
  const dropped = new Set<string>(); // fact keys whose current question is let go
  for (const [fk, qk] of Object.entries(picks)) {
    const field = hqField(fk);
    if (!field || !field.on.includes(form)) continue;
    const current = byKey.has(fk) ? fk : "";
    if (qk === current) continue;
    if (field.builtIn) throw new Error(`${field.label} is built in on the ${formLabel(form).toLowerCase()}: reword its question in Deal questions instead.`);
    if (qk) {
      const q = byKey.get(qk);
      if (!q) throw new Error(`That question is no longer on the ${formLabel(form).toLowerCase()}. Reload and try again.`);
      if (!field.types.includes(q.type)) throw new Error(`"${q.label}" can't supply ${field.label}: it's the wrong kind of question.`);
      if (COLUMN_KEYS.has(qk)) throw new Error(`"${q.label}" is built in and can't be moved to ${field.label}.`);
      if (want.has(qk)) throw new Error(`"${q.label}" is picked for both ${hqField(want.get(qk)!)!.label} and ${field.label}.`);
      want.set(qk, fk);
    }
    if (current) dropped.add(fk);
  }
  const renames: Record<string, string> = {};
  for (const q of qs) {
    // Picked for a fact → its key; held a fact that now comes from elsewhere (or nowhere) → a key of its own.
    const to = want.get(q.key) ?? (dropped.has(q.key) ? freshKey(q.label) : null);
    if (to && to !== q.key) renames[q.key] = to;
  }
  // Two questions can't end with one key.
  const after = qs.map((q) => renames[q.key] ?? q.key);
  const dup = after.find((k, i) => after.indexOf(k) !== i);
  if (dup) {
    const f = hqField(dup);
    throw new Error(`${f ? f.label : dup} would come from two questions. Pick a different question for one of them.`);
  }
  return { sections: renameInForm(secs, renames), renames };
}

/** New keys on questions and in "Show only if" rules ("hoa=Yes") within one form. */
export function renameInForm<T extends PaSection>(secs: T[], renames: Record<string, string>): T[] {
  const rule = (r?: string) => {
    if (!r) return r;
    const i = r.indexOf("=");
    const k = i < 0 ? r : r.slice(0, i);
    return renames[k] ? `${renames[k]}${i < 0 ? "" : r.slice(i)}` : r;
  };
  return secs.map((s) => ({ ...s, showIf: rule(s.showIf), fields: s.fields.map((f) => ({ ...f, key: renames[f.key] ?? f.key, showIf: rule(f.showIf) })) }));
}

/**
 * Saved answers follow their question (all renames at once, so two questions can swap). An answer already under the
 * new key is kept when the moved question had none. "<key>_na" (Date or N/A) moves too. null = nothing changed.
 */
export function moveAnswers(a: Record<string, string>, renames: Record<string, string>): Record<string, string> | null {
  const pairs = Object.entries(renames).filter(([from, to]) => from !== to && !COLUMN_KEYS.has(from) && !COLUMN_KEYS.has(to));
  if (!pairs.length) return null;
  const out = { ...a };
  for (const [from] of pairs) for (const s of ["", "_na"]) delete out[from + s];
  for (const [from, to] of pairs) for (const s of ["", "_na"]) if (a[from + s] !== undefined && a[from + s] !== "") out[to + s] = a[from + s];
  return JSON.stringify(out) === JSON.stringify(a) ? null : out;
}

/** {old_merge} → {new_merge} in a template's text, for questions whose key changed and is gone from every form. */
export function renameMergeTokens(text: string, pairs: [string, string][]): string {
  if (!pairs.length) return text;
  const map = new Map(pairs);
  return text.replace(/\{([a-z0-9_]+)\}/g, (whole, k: string) => (map.has(k) ? `{${map.get(k)}}` : whole));
}
