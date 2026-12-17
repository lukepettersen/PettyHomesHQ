// Read-only tools for the Claude app connector (owner request 2026-12-17): the sales pipeline, transactions, tasks,
// notes, contacts, listings, deal files, appointments, showings, events and Sales; the whiteboard, uploaded files and
// the events waitlist. Pure helpers, unit tested in
// mcpRead.test.ts; the database reads are in src/server/mcpRead.ts, which never creates, changes or deletes anything.
// Commission, BAC and Sales money are included only after re-checking that the caller is the owner.

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
type ReadTool = { name: string; title: string; description: string; inputSchema: object; annotations: typeof read };

export const READ_TOOLS: ReadTool[] = [
  { name: "sales_pipeline", title: "Sales pipeline", annotations: read,
    description: "Every open seller (listing) and buyer file in HQ, grouped by side and pipeline stage in board order: client, stage, days in stage, address and list price (sellers), what they're looking for (buyers), list date, and whether it's under contract. Read-only; no commission.",
    inputSchema: { type: "object", properties: { side: { type: "string", enum: ["seller", "buyer", "both"], description: "Which side (default both)" }, stage: str("Only this stage name, or \"\" for all") } } },
  { name: "list_transactions", title: "Transactions", annotations: read,
    description: "Purchase agreements (transactions): client, side, address, price, state, key dates (final acceptance, inspection, written statement, HOA rescission, closing) with met/waived/extended, and the end date. Commission and BAC included (the connector is owner-only). Read-only.",
    inputSchema: { type: "object", properties: {
      state: { type: "string", enum: ["active", "closed", "fell_through", "all"], description: "Default active" },
      side: { type: "string", enum: ["seller", "buyer", "both"], description: "Default both" },
      year: num("Closed or fell through in this year (with state closed/fell_through/all), or 0"), person_id: str("Only this contact's, or \"\""),
      limit: num("How many (1-200, default 50)") } } },
  { name: "transaction_details", title: "Transaction details", annotations: read,
    description: "One purchase agreement in full: every answer on its form by question, key dates with status, and the people on it (lender, title, other agent…), commission and BAC. Read-only.",
    inputSchema: { type: "object", properties: { transaction_id: str("Id from list_transactions or sales_pipeline") }, required: ["transaction_id"] } },
  { name: "list_tasks", title: "Tasks", annotations: read,
    description: "Tasks in HQ with title, due date and time, type, who it's assigned to, the contact, and done or not. Filter by contact, assignee, dates and open/done. Read-only.",
    inputSchema: { type: "object", properties: {
      status: { type: "string", enum: ["open", "done", "all"], description: "Default open" }, person_id: str("Only this contact's, or \"\""),
      assignee: str("Teammate first name, \"me\" for the owner, or \"\" for everyone"), due_from: str("YYYY-MM-DD or \"\""), due_to: str("YYYY-MM-DD or \"\""),
      overdue_only: { type: "boolean", description: "Only open tasks due before today" }, limit: num("How many (1-200, default 50)") } } },
  { name: "list_notes", title: "Notes and timeline", annotations: read,
    description: "Timeline entries (notes, calls, texts, emails, completed tasks), newest first, for one contact or across HQ since a date. Read-only.",
    inputSchema: { type: "object", properties: {
      person_id: str("Contact id, or \"\" for everyone"), kinds: { type: "array", items: { type: "string", enum: ["note", "call", "text", "email", "task", "system"] }, description: "Only these kinds (default note and call)" },
      since: str("YYYY-MM-DD or \"\""), limit: num("How many (1-100, default 30)") } } },
  { name: "list_contacts", title: "Contacts", annotations: read,
    description: "Browse HQ contacts with stage, source, tags, first phone and email, who referred them, and last contact. Filter by name, stage, source, tag or partner type; page with offset. Read-only.",
    inputSchema: { type: "object", properties: {
      query: str("Name or part of one, or \"\""), stage: str("Stage name, or \"\""), source: str("Source name, or \"\""), tag: str("Tag name, or \"\""),
      partner_type: { type: "string", enum: ["", "realtor", "lender", "title", "inspector", "tc", "attorney", "other"], description: "Industry partners only, or \"\"" },
      limit: num("How many (1-200, default 50)"), offset: num("Skip this many (default 0)") } } },
  { name: "list_listings", title: "Listings", annotations: read,
    description: "Listing (seller) files: address, client, stage, list price, list date and days on market, listing agreement dates, showings booked, and contract status. Open ones by default. Read-only.",
    inputSchema: { type: "object", properties: { include_closed: { type: "boolean", description: "Also closed listings (default false)" }, limit: num("How many (1-200, default 50)") } } },
  { name: "file_details", title: "Deal file details", annotations: read,
    description: "One seller or buyer file in full: stage, every answer on its form by question, deal notes, offers written, its transactions, commission and BAC. Read-only.",
    inputSchema: { type: "object", properties: { file_id: str("Id from sales_pipeline or list_listings") }, required: ["file_id"] } },
  { name: "list_appointments", title: "Appointments", annotations: read,
    description: "HQ appointments (calls, consults, showings, other) between two dates, or for one contact: date, time, type, title, location, contact. Read-only.",
    inputSchema: { type: "object", properties: { from: str("YYYY-MM-DD (default today)"), to: str("YYYY-MM-DD (default 30 days on)"), person_id: str("Only this contact's (any date), or \"\""), limit: num("How many (1-200, default 100)") } } },
  { name: "list_showings", title: "Showings", annotations: read,
    description: "ShowingTime showings between two dates: on our listings (someone showing them) and ones we booked for buyers; address, date, time, status, seller. Read-only.",
    inputSchema: { type: "object", properties: { from: str("YYYY-MM-DD (default 30 days ago)"), to: str("YYYY-MM-DD (default 30 days on)"), side: { type: "string", enum: ["listing", "buyer", "both"], description: "Default both" }, limit: num("How many (1-200, default 100)") } } },
  { name: "list_events", title: "Client events", annotations: read,
    description: "Client events (games, parties) with their dates, and who is invited, confirmed or sent tickets for each. Upcoming by default. Read-only.",
    inputSchema: { type: "object", properties: { include_past: { type: "boolean", description: "Also past dates (default false)" }, limit: num("How many events (1-50, default 20)") } } },
  { name: "list_sales", title: "Sales (owner only)", annotations: read,
    description: "The owner's Sales records (closed, pending, fell through): client, address, side, close date, source, price, list price, gross and net commission, split, paid or not. Filter by year, status and side. Owner only. Read-only.",
    inputSchema: { type: "object", properties: { year: num("Close year, or 0 for all"), status: { type: "string", enum: ["closed", "pending", "fell_through", "all"], description: "Default all" },
      side: { type: "string", enum: ["seller", "buyer", "both"], description: "Default both" }, limit: num("How many (1-500, default 100)") } } },
  { name: "read_whiteboard", title: "Whiteboard (owner only)", annotations: read,
    description: "Everything on the owner's whiteboard: sticky notes (with color), text boxes and contact cards, top to bottom, left to right, with their groups. Owner only. Read-only.",
    inputSchema: { type: "object", properties: {} } },
  { name: "list_documents", title: "Uploaded files", annotations: read,
    description: "Files uploaded to contacts' Files cards (PDFs, photos, Word files…): name, type, size, date, contact. Use read_document to read one. Read-only.",
    inputSchema: { type: "object", properties: { person_id: str("Only this contact's files, or \"\""), query: str("Part of the file name, or \"\""), limit: num("How many (1-200, default 50)") } } },
  { name: "read_document", title: "Read an uploaded file", annotations: read,
    description: "Reads one uploaded file: the words of a PDF, Word (.docx) or text/CSV file, or shows a photo (JPG, PNG, GIF, WebP). Scanned PDFs with no text layer can't be read yet. Read-only.",
    inputSchema: { type: "object", properties: { document_id: str("Id from list_documents") }, required: ["document_id"] } },
  { name: "event_waitlist", title: "Events waitlist", annotations: read,
    description: "Who is on each event's waitlist (e.g. Wants Wolves Tickets): name, tier (A/B/C), note, games they'd like, how they joined, since when, and whether they still have no game. Read-only.",
    inputSchema: { type: "object", properties: { event_id: str("Only this event (id from list_events), or \"\""), waiting_only: { type: "boolean", description: "Only people who don't have a game yet (default true)" } } } },
];
export const READ_TOOL_NAMES = new Set(READ_TOOLS.map((t) => t.name));

/** "seller" | "buyer" | null (both) from what Claude sent. */
export const sideArg = (v: unknown): "seller" | "buyer" | null => (v === "seller" || v === "buyer" ? v : null);
/** A file's side: listing files are the sellers. */
export const fileSide = (kind: string): "seller" | "buyer" => (kind === "listing" ? "seller" : "buyer");
export const isoArg = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);

/** Whole days from `from` (ISO date) to `to`; null when either is missing. */
export function daysBetween(from: string | null | undefined, to: string): number | null {
  if (!from || !/^\d{4}-\d{2}-\d{2}/.test(from)) return null;
  const ms = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((ms(to) - ms(from)) / 86400000);
}

/** File answers without commission fields (they live in their own table, but never let one through). */
const SECRET = new Set(["commission", "bac"]);
export function safeInfo(info: unknown): Record<string, string> {
  if (!info || typeof info !== "object" || Array.isArray(info)) return {};
  return Object.fromEntries(Object.entries(info as Record<string, unknown>).filter(([k, v]) => !SECRET.has(k) && typeof v === "string" && v.trim()).map(([k, v]) => [k, v as string]));
}

export type PipeFile = { id: string; kind: string; personId: string; personName: string; statusId: string | null; status: string | null; statusSince: string; address: string | null; price: number | null; info: unknown; contractId: string | null };
type Stage = { id: string; name: string };

/** The pipeline grouped like the board: sellers then buyers, stages in board order, "No stage" last. */
export function groupPipeline(files: PipeFile[], stages: { buyer: Stage[]; listing: Stage[] }, today: string, only: { side: "seller" | "buyer" | null; stage: string }) {
  const want = only.stage.trim().toLowerCase();
  const out: { side: "seller" | "buyer"; stages: { stage: string; files: object[] }[] }[] = [];
  for (const side of ["seller", "buyer"] as const) {
    if (only.side && only.side !== side) continue;
    const order = side === "seller" ? stages.listing : stages.buyer;
    const mine = files.filter((f) => fileSide(f.kind) === side);
    const names = [...new Set([...order.map((s) => s.name), ...mine.map((f) => f.status ?? "No stage")])];
    const groups = names.map((name) => {
      const inIt = mine.filter((f) => (f.status ?? "No stage") === name);
      return {
        stage: name,
        files: inIt.map((f) => {
          const info = safeInfo(f.info);
          return {
            file_id: f.id, client: f.personName, person_id: f.personId, stage: name, days_in_stage: daysBetween(f.statusSince.slice(0, 10), today),
            ...(side === "seller"
              ? { address: f.address ?? info.address ?? null, list_price: f.price, list_date: info.active ?? null, days_on_market: info.active ? daysBetween(info.active, today) : null }
              : { looking_for: [info.areas, info.range].filter(Boolean).join(" · ") || null, price: f.price }),
            under_contract: !!f.contractId, ...(f.contractId ? { transaction_id: f.contractId } : {}),
          };
        }),
      };
    }).filter((g) => g.files.length && (!want || g.stage.toLowerCase() === want));
    out.push({ side, stages: groups });
  }
  return out;
}

/** Question labels for a form's answers, in form order; answers without a question keep their key. Commission left out. */
export function labelAnswers(sections: { name: string; fields: { key: string; label: string }[] }[], answers: unknown): { section: string; question: string; answer: string }[] {
  const a = safeInfo(answers);
  const seen = new Set<string>();
  const rows: { section: string; question: string; answer: string }[] = [];
  for (const s of sections) for (const f of s.fields) {
    if (seen.has(f.key) || !a[f.key]) continue;
    seen.add(f.key);
    rows.push({ section: s.name, question: f.label, answer: a[f.key] });
  }
  for (const [k, v] of Object.entries(a)) if (!seen.has(k)) rows.push({ section: "Other", question: k, answer: v });
  return rows;
}

/** Shortens long text for the answer (notes, emails). */
export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

const COLOR_NAMES = ["yellow", "green", "pink", "blue", "orange"];
type BoardBit = { id: string; kind: string; x: number; y: number; text: string; color?: string; personId?: string; group?: string };
/** The whiteboard as Claude reads it: top to bottom, then left to right (rows within 60px count as one row). */
export function boardForClaude(items: BoardBit[], names: Map<string, string>, colors: readonly string[], plain: (t: string) => string) {
  return [...items]
    .sort((a, b) => (Math.abs(a.y - b.y) < 60 ? a.x - b.x : a.y - b.y))
    .map((i) => i.kind === "person"
      ? { kind: "contact", name: names.get(i.personId ?? "") ?? "(deleted contact)", person_id: i.personId, group: i.group }
      : { kind: i.kind === "note" ? "sticky note" : "text", text: plain(i.text), color: i.kind === "note" ? COLOR_NAMES[colors.indexOf(i.color ?? "")] ?? undefined : undefined, group: i.group })
    .filter((i) => i.kind === "contact" || ("text" in i && !!i.text?.trim()));
}
