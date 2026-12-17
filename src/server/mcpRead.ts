import "server-only";
import { db } from "@/server/db";
import { loadForm } from "@/server/pa";
import { loadFileForm } from "@/server/files";
import { loadSales } from "@/server/sales";
import { LIVE_STEPS } from "@/server/tasks";
import { formatPhone, isoFromDate, todayCentral, dateFromIso } from "@/lib/normalize";
import { KEY_DATES } from "@/lib/pa";
import { clampInt } from "@/lib/mcp";
import { boardForClaude, clip, daysBetween, fileSide, groupPipeline, isoArg, labelAnswers, safeInfo, sideArg } from "@/lib/mcpRead";
import { loadBoard } from "@/server/whiteboard";
import { NOTE_COLORS, plainText } from "@/lib/whiteboard";
import { getFile, storageConnected } from "@/server/storage";
import { docKind, imageType, wordText } from "@/lib/docText";
import { sizeLabel } from "@/lib/documents";
import { stillWaiting } from "@/lib/events";

// Read-only connector tools (owner request 2026-12-17; SPEC.md §12). Every function here only reads: no create,
// update, upsert or delete, no activity log, no texts or emails (mcpRead.test.ts checks this file for writes).
// The connector is owner-only (src/server/mcp.ts userForToken); commission, BAC and Sales money are read only after
// isOwner() checks that again here.

type Args = Record<string, unknown>;
async function isOwner(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { isOwner: true, status: true } });
  return !!u?.isOwner && u.status !== "DISABLED";
}
const money = (c: { commission: string; bac: string } | null | undefined) => (c ? { commission: c.commission || null, bac: c.bac || null } : { commission: null, bac: null });
const s = (a: Args, k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
const iso = (d: Date | null | undefined) => (d ? isoFromDate(d) : null);
const json = (v: unknown) => JSON.stringify(v);

async function salesPipeline(a: Args) {
  const today = isoFromDate(todayCentral());
  const [files, statuses] = await Promise.all([
    db.clientFile.findMany({
      where: { deletedAt: null, closedAt: null, person: { deletedAt: null } },
      select: { id: true, kind: true, personId: true, statusId: true, statusSince: true, address: true, price: true, info: true, person: { select: { name: true } }, status: { select: { name: true } },
        contracts: { where: { deletedAt: null, state: "active" }, select: { id: true }, take: 1 } },
      orderBy: { statusSince: "asc" },
    }),
    db.pipelineStatus.findMany({ where: { kind: { in: ["buyer", "listing"] } }, orderBy: { position: "asc" }, select: { id: true, name: true, kind: true } }),
  ]);
  const grouped = groupPipeline(
    files.map((f) => ({ id: f.id, kind: f.kind, personId: f.personId, personName: f.person.name, statusId: f.statusId, status: f.status?.name ?? null, statusSince: f.statusSince.toISOString(), address: f.address, price: f.price, info: f.info, contractId: f.contracts[0]?.id ?? null })),
    { buyer: statuses.filter((x) => x.kind === "buyer"), listing: statuses.filter((x) => x.kind === "listing") },
    today, { side: sideArg(a.side), stage: s(a, "stage") },
  );
  const total = grouped.reduce((n, g) => n + g.stages.reduce((m, st) => m + st.files.length, 0), 0);
  return total ? json({ today, sides: grouped }) : s(a, "stage") ? `No open files at the stage "${s(a, "stage")}".` : "No open seller or buyer files.";
}

const paSelect = {
  id: true, side: true, state: true, address: true, price: true, endedOn: true, dateStatus: true, writtenStatementNA: true,
  finalAcceptance: true, inspection: true, writtenStatement: true, hoaRescission: true, closing: true,
  file: { select: { id: true, personId: true, person: { select: { name: true } } } },
} as const;
type PaRow = { id: string; side: string; state: string; address: string; price: number; endedOn: Date | null; dateStatus: unknown; writtenStatementNA: boolean; finalAcceptance: Date | null; inspection: Date | null; writtenStatement: Date | null; hoaRescission: Date | null; closing: Date | null; file: { id: string; personId: string; person: { name: string } } };
function paLine(p: PaRow) {
  const st = (p.dateStatus && typeof p.dateStatus === "object" ? p.dateStatus : {}) as Record<string, string>;
  const dates = Object.fromEntries(KEY_DATES.map(([k, label]) => [label, k === "writtenStatement" && p.writtenStatementNA ? "N/A" : iso(p[k]) ? `${iso(p[k])}${st[k] && st[k] !== "pending" ? ` (${st[k]})` : ""}` : null]));
  return { transaction_id: p.id, client: p.file.person.name, person_id: p.file.personId, file_id: p.file.id, side: p.side, address: p.address, price: p.price,
    state: p.state === "fell_through" ? "fell through" : p.state, ended: iso(p.endedOn), key_dates: dates };
}

async function listTransactions(a: Args, owner: boolean) {
  const state = ["active", "closed", "fell_through", "all"].includes(s(a, "state")) ? s(a, "state") : "active";
  const side = sideArg(a.side), year = clampInt(a.year, 0, 2100, 0);
  const rows = await db.purchaseAgreement.findMany({
    where: { deletedAt: null, file: { deletedAt: null, person: { deletedAt: null }, ...(s(a, "person_id") ? { personId: s(a, "person_id") } : {}) },
      ...(state !== "all" ? { state } : {}), ...(side ? { side } : {}),
      ...(year >= 1990 && state !== "active" ? { endedOn: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } } : {}) },
    select: { ...paSelect, commission: owner ? { select: { commission: true, bac: true } } : false }, orderBy: state === "active" ? [{ closing: { sort: "asc", nulls: "last" } }] : [{ endedOn: { sort: "desc", nulls: "last" } }], take: clampInt(a.limit, 1, 200, 50),
  });
  return rows.length ? json(rows.map((p) => ({ ...paLine(p), ...(owner ? money(p.commission) : {}) }))) : "No transactions match.";
}

async function transactionDetails(a: Args, owner: boolean) {
  const p = await db.purchaseAgreement.findFirst({
    where: { id: s(a, "transaction_id"), deletedAt: null, file: { deletedAt: null } },
    select: { ...paSelect, commission: owner ? { select: { commission: true, bac: true } } : false, answers: true, originalDates: true, partners: { select: { sectionId: true, person: { select: { id: true, name: true } } } } },
  });
  if (!p) return null;
  const form = await loadForm(p.side === "seller" ? "seller" : "buyer");
  const people = p.partners.map((x) => ({ role: form.find((sec) => sec.id === x.sectionId)?.name ?? x.sectionId, name: x.person.name, person_id: x.person.id }));
  return json({ ...paLine(p), ...(owner ? money(p.commission) : {}), original_dates: p.originalDates, answers: labelAnswers(form, p.answers), people });
}

async function listTasks(a: Args, ownerId: string) {
  const status = ["open", "done", "all"].includes(s(a, "status")) ? s(a, "status") : "open";
  const today = todayCentral();
  let assigneeId: string | undefined;
  const who = s(a, "assignee").toLowerCase();
  if (who === "me") assigneeId = ownerId;
  else if (who) {
    const team = await db.user.findMany({ where: { status: { not: "DISABLED" } }, select: { id: true, name: true } });
    const m = team.find((u) => u.name.toLowerCase().split(" ")[0] === who || u.name.toLowerCase() === who);
    if (!m) return `No teammate named "${s(a, "assignee")}". Teammates: ${team.map((u) => u.name.split(" ")[0]).join(", ")}.`;
    assigneeId = m.id;
  }
  const from = isoArg(a.due_from), to = isoArg(a.due_to);
  const due = { ...(from ? { gte: dateFromIso(from) } : {}), ...(to ? { lte: dateFromIso(to) } : {}), ...(a.overdue_only === true ? { lt: today } : {}) };
  const rows = await db.task.findMany({
    where: { deletedAt: null, ...(status === "open" ? { completedAt: null, ...LIVE_STEPS } : status === "done" ? { completedAt: { not: null } } : {}),
      ...(a.overdue_only === true ? { completedAt: null } : {}),
      ...(s(a, "person_id") ? { personId: s(a, "person_id") } : {}), ...(assigneeId ? { assigneeId } : {}), ...(Object.keys(due).length ? { dueDate: due } : {}),
      OR: [{ personId: null }, { person: { deletedAt: null } }] },
    select: { id: true, title: true, notes: true, kind: true, dueDate: true, dueTime: true, repeat: true, completedAt: true, personId: true, person: { select: { name: true } }, assignee: { select: { name: true } } },
    orderBy: status === "done" ? [{ completedAt: "desc" }] : [{ dueDate: { sort: "asc", nulls: "last" } }, { dueTime: "asc" }],
    take: clampInt(a.limit, 1, 200, 50),
  });
  if (!rows.length) return "No tasks match.";
  return json(rows.map((t) => ({ task_id: t.id, title: t.title, notes: t.notes ? clip(t.notes, 500) : undefined, type: t.kind, due: iso(t.dueDate), time: t.dueTime ?? undefined,
    repeats: t.repeat ?? undefined, assignee: t.assignee?.name ?? null, contact: t.person?.name ?? null, person_id: t.personId, done: t.completedAt ? isoFromDate(t.completedAt) : false })));
}

async function listNotes(a: Args) {
  const kinds = Array.isArray(a.kinds) ? (a.kinds as unknown[]).filter((k): k is string => typeof k === "string" && ["note", "call", "text", "email", "task", "system"].includes(k)) : [];
  const since = isoArg(a.since);
  const rows = await db.timelineEntry.findMany({
    where: { deletedAt: null, person: { deletedAt: null }, kind: { in: kinds.length ? kinds : ["note", "call"] },
      ...(s(a, "person_id") ? { personId: s(a, "person_id") } : {}), ...(since ? { createdAt: { gte: dateFromIso(since) } } : {}) },
    select: { id: true, kind: true, body: true, outcome: true, createdAt: true, personId: true, person: { select: { name: true } }, author: { select: { name: true } } },
    orderBy: { createdAt: "desc" }, take: clampInt(a.limit, 1, 100, 30),
  });
  if (!rows.length) return "No notes match.";
  return json(rows.map((e) => ({ id: e.id, kind: e.kind, contact: e.person.name, person_id: e.personId, by: e.author?.name ?? null,
    at: e.createdAt.toLocaleString("en-US", { timeZone: "America/Chicago", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
    outcome: e.outcome ?? undefined, text: clip(e.body, 2000) })));
}

async function listContacts(a: Args) {
  const q = s(a, "query"), stage = s(a, "stage"), source = s(a, "source"), tag = s(a, "tag"), partner = s(a, "partner_type");
  const ci = (v: string) => ({ equals: v, mode: "insensitive" as const });
  const rows = await db.person.findMany({
    where: { deletedAt: null, ...(q ? { name: { contains: q, mode: "insensitive" } } : {}), ...(stage ? { stage: { name: ci(stage) } } : {}),
      ...(source ? { source: { name: ci(source) } } : {}), ...(tag ? { tags: { some: { tag: { name: ci(tag) } } } } : {}), ...(partner ? { partnerType: partner } : {}) },
    select: { id: true, name: true, company: true, partnerType: true, referredBy: true, lastContactAt: true, stage: { select: { name: true } }, source: { select: { name: true } },
      tags: { select: { tag: { select: { name: true } } } }, phones: { select: { number: true }, orderBy: { position: "asc" }, take: 1 }, emails: { select: { address: true }, orderBy: { position: "asc" }, take: 1 },
      referrer: { select: { name: true, deletedAt: true } } },
    orderBy: { name: "asc" }, skip: clampInt(a.offset, 0, 100000, 0), take: clampInt(a.limit, 1, 200, 50),
  });
  if (!rows.length) return "No contacts match.";
  return json(rows.map((p) => ({ person_id: p.id, name: p.name, stage: p.stage?.name ?? null, source: p.source?.name ?? null, tags: p.tags.map((t) => t.tag.name),
    phone: p.phones[0] ? formatPhone(p.phones[0].number) : null, email: p.emails[0]?.address ?? null, company: p.company ?? undefined, partner_type: p.partnerType ?? undefined,
    referred_by: p.referrer && !p.referrer.deletedAt ? p.referrer.name : p.referredBy ?? undefined, last_contact: iso(p.lastContactAt) })));
}

async function listListings(a: Args) {
  const today = isoFromDate(todayCentral());
  const rows = await db.clientFile.findMany({
    where: { kind: "listing", deletedAt: null, person: { deletedAt: null }, ...(a.include_closed === true ? {} : { closedAt: null }) },
    select: { id: true, personId: true, address: true, price: true, info: true, closedAt: true, statusSince: true, person: { select: { name: true } }, status: { select: { name: true } },
      contracts: { where: { deletedAt: null }, select: { id: true, state: true, price: true, closing: true, endedOn: true }, orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: [{ closedAt: { sort: "desc", nulls: "first" } }, { statusSince: "asc" }], take: clampInt(a.limit, 1, 200, 50),
  });
  if (!rows.length) return "No listings.";
  const showings = await db.showing.groupBy({ by: ["sellerId"], where: { side: "listing", status: { not: "cancelled" }, sellerId: { in: rows.map((r) => r.personId) } }, _count: { _all: true } });
  const count = new Map(showings.map((x) => [x.sellerId, x._count._all]));
  return json(rows.map((f) => {
    const info = safeInfo(f.info), c = f.contracts[0];
    return { file_id: f.id, address: f.address ?? info.address ?? null, client: f.person.name, person_id: f.personId, side: fileSide("listing"),
      stage: f.closedAt ? "Closed" : f.status?.name ?? "No stage", list_price: f.price, list_date: info.active ?? null,
      days_on_market: info.active ? daysBetween(info.active, iso(c?.endedOn) ?? today) : null,
      listing_agreement: { signed: info.lcSigned ?? null, expires: info.lcExpires ?? null }, photos: info.photos ?? null, showings: count.get(f.personId) ?? 0,
      contract: c ? { transaction_id: c.id, state: c.state === "fell_through" ? "fell through" : c.state, price: c.price, closing: iso(c.closing) } : null };
  }));
}


async function fileDetails(a: Args, owner: boolean) {
  const f = await db.clientFile.findFirst({
    where: { id: s(a, "file_id"), deletedAt: null, person: { deletedAt: null } },
    select: { id: true, kind: true, personId: true, statusId: true, statusSince: true, address: true, price: true, info: true, closedAt: true, notes: true, notesAt: true, notesBy: true, createdAt: true,
      person: { select: { name: true } }, status: { select: { name: true } }, commission: owner ? { select: { commission: true, bac: true } } : false,
      offers: { where: { deletedAt: null }, select: { summary: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 20 },
      contracts: { where: { deletedAt: null }, select: paSelect, orderBy: { createdAt: "desc" } } },
  });
  if (!f) return null;
  const form = await loadFileForm(f.kind === "listing" ? "listing" : "buyer");
  return json({ file_id: f.id, side: fileSide(f.kind), client: f.person.name, person_id: f.personId, stage: f.closedAt ? "Closed" : f.status?.name ?? "No stage",
    stage_since: iso(f.statusSince), opened: iso(f.createdAt), closed: iso(f.closedAt), address: f.address, price: f.price, ...(owner ? money(f.commission) : {}),
    answers: labelAnswers(form, f.info), deal_notes: f.notes ? { text: clip(f.notes, 5000), by: f.notesBy, at: iso(f.notesAt) } : null,
    offers: f.offers.map((o) => ({ at: iso(o.createdAt), summary: clip(o.summary, 2000) })), transactions: f.contracts.map(paLine) });
}

async function listAppointments(a: Args) {
  const today = todayCentral();
  const from = isoArg(a.from), to = isoArg(a.to), person = s(a, "person_id");
  const range = person && !from && !to ? {} : { date: { gte: from ? dateFromIso(from) : today, lte: to ? dateFromIso(to) : new Date(today.getTime() + 30 * 86400000) } };
  const rows = await db.appointment.findMany({
    where: { deletedAt: null, person: { deletedAt: null }, ...(person ? { personId: person } : {}), ...range },
    select: { id: true, type: true, title: true, date: true, start: true, end: true, location: true, personId: true, person: { select: { name: true } } },
    orderBy: [{ date: "asc" }, { start: "asc" }], take: clampInt(a.limit, 1, 200, 100),
  });
  return rows.length ? json(rows.map((x) => ({ id: x.id, date: iso(x.date), start: x.start, end: x.end, type: x.type, title: x.title, location: x.location || undefined, contact: x.person.name, person_id: x.personId })))
    : "No appointments in that range.";
}

async function listShowings(a: Args) {
  const today = todayCentral();
  const from = isoArg(a.from), to = isoArg(a.to), side = s(a, "side");
  const rows = await db.showing.findMany({
    where: { date: { gte: from ? dateFromIso(from) : new Date(today.getTime() - 30 * 86400000), lte: to ? dateFromIso(to) : new Date(today.getTime() + 30 * 86400000) },
      ...(side === "listing" || side === "buyer" ? { side } : {}) },
    select: { id: true, side: true, address: true, date: true, start: true, end: true, status: true, total: true, sellerId: true, seller: { select: { name: true, deletedAt: true } } },
    orderBy: [{ date: "asc" }, { start: "asc" }], take: clampInt(a.limit, 1, 200, 100),
  });
  return rows.length ? json(rows.map((x) => ({ id: x.id, side: x.side === "buyer" ? "we showed it to a buyer" : "someone showed our listing", address: x.address, date: iso(x.date), start: x.start, end: x.end,
    status: x.status, total_showings: x.total ?? undefined, seller: x.seller && !x.seller.deletedAt ? x.seller.name : null, seller_id: x.seller && !x.seller.deletedAt ? x.sellerId : null })))
    : "No showings in that range.";
}

async function listEvents(a: Args) {
  const today = todayCentral();
  const events = await db.event.findMany({
    where: { deletedAt: null, ...(a.include_past === true ? {} : { slots: { some: { date: { gte: today } } } }) },
    select: { id: true, name: true, type: true, location: true, notes: true,
      slots: { where: a.include_past === true ? {} : { date: { gte: today } }, orderBy: [{ date: "asc" }, { time: "asc" }], select: { id: true, date: true, time: true, title: true, opponent: true, location: true, details: true } } },
    orderBy: { createdAt: "desc" }, take: clampInt(a.limit, 1, 50, 20),
  });
  if (!events.length) return "No events.";
  const slotIds = events.flatMap((e) => e.slots.map((x) => x.id));
  const people = await db.eventAttendee.findMany({ where: { slotId: { in: slotIds }, person: { deletedAt: null } }, select: { slotId: true, status: true, personId: true, person: { select: { name: true } } } });
  return json(events.map((e) => ({ event_id: e.id, name: e.name, type: e.type || undefined, location: e.location || undefined, notes: e.notes ? clip(e.notes, 1000) : undefined,
    dates: e.slots.map((x) => ({ date: iso(x.date), time: x.time, title: x.title || x.opponent || undefined, location: x.location || undefined, details: x.details || undefined,
      people: people.filter((p) => p.slotId === x.id).map((p) => ({ name: p.person.name, person_id: p.personId, status: p.status })) })) })));
}

async function listSales(a: Args, userId: string) {
  const year = clampInt(a.year, 0, 2100, 0), status = s(a, "status"), side = sideArg(a.side);
  const rows = (await loadSales({ id: userId, isOwner: true }))
    .filter((r) => (!year || r.closeDate?.startsWith(String(year))) && (!["closed", "pending", "fell_through"].includes(status) || r.status === status) && (!side || r.side === side))
    .slice(0, clampInt(a.limit, 1, 500, 100));
  return rows.length ? json(rows.map((r) => ({ sale_id: r.id, status: r.status, side: r.side, client: r.clientName, people: r.people, address: [r.address, r.city, r.zip].filter(Boolean).join(", "),
    close_date: r.closeDate, source: r.source || undefined, initial_source: r.initialSource || undefined, referred_from: r.referredFrom || undefined, lender: r.lender || undefined,
    price: r.price, list_price: r.listPrice || undefined, contributions: r.contributions || undefined, commission_pct: r.commissionPct, gross: r.gross, fees: r.fees || undefined, net: r.net,
    split_pct: r.splitPct, referral_pct: r.referralPct || undefined, commission_paid: r.commissionPaid, from_hq_contract: !!r.paId }))) : "No sales match.";
}

async function readWhiteboard(ownerId: string) {
  const items = await loadBoard(ownerId);
  const ids = [...new Set(items.map((i) => i.personId).filter((x): x is string => !!x))];
  const people = ids.length ? await db.person.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true } }) : [];
  const out = boardForClaude(items, new Map(people.map((p) => [p.id, p.name])), NOTE_COLORS, plainText);
  return out.length ? json(out) : "The whiteboard is empty.";
}

async function listDocuments(a: Args) {
  const q = s(a, "query"), personId = s(a, "person_id");
  const rows = await db.document.findMany({
    where: { deletedAt: null, person: { deletedAt: null }, ...(personId ? { personId } : {}), ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) },
    select: { id: true, name: true, size: true, contentType: true, createdAt: true, personId: true, person: { select: { name: true } } },
    orderBy: { createdAt: "desc" }, take: clampInt(a.limit, 1, 200, 50),
  });
  return rows.length ? json(rows.map((d) => ({ document_id: d.id, name: d.name, kind: docKind(d.name, d.contentType), size: sizeLabel(d.size), uploaded: iso(d.createdAt), contact: d.person.name, person_id: d.personId }))) : "No uploaded files match.";
}

const MAX_READ = 25 * 1024 * 1024, MAX_IMAGE = 4 * 1024 * 1024, MAX_TEXT = 80_000;
/** An image comes back for Claude to look at; everything else as words. */
export type ReadOut = string | { text: string; image: { data: string; mimeType: string } };

async function readDocument(a: Args): Promise<ReadOut | null> {
  const d = await db.document.findFirst({ where: { id: s(a, "document_id"), deletedAt: null, person: { deletedAt: null } }, select: { name: true, size: true, contentType: true, key: true, person: { select: { name: true } } } });
  if (!d) return null;
  if (!storageConnected()) return "File storage isn't connected, so HQ can't open files right now.";
  const kind = docKind(d.name, d.contentType);
  const head = `${d.name} (${d.person.name}'s files)`;
  if (kind === "other") return `${head}: HQ can't read this kind of file yet (it reads PDF, Word .docx, text/CSV and JPG/PNG/GIF/WebP photos).`;
  if (d.size > (kind === "image" ? MAX_IMAGE : MAX_READ)) return `${head} is too big to read here (${sizeLabel(d.size)}).`;
  const bytes = await getFile(d.key);
  if (kind === "image") return { text: head, image: { data: Buffer.from(bytes).toString("base64"), mimeType: imageType(d.name, d.contentType) } };
  let text: string | null;
  if (kind === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const r = await extractText(pdf, { mergePages: false });
    text = r.text.map((t, i) => `--- Page ${i + 1} ---\n${t.trim()}`).join("\n\n");
    if (!r.text.some((t) => t.trim())) return `${head}: this PDF has no text in it (it's probably a scan), so it can't be read yet. ${r.totalPages} page(s).`;
  } else if (kind === "word") {
    text = wordText(bytes);
    if (text === null) return `${head}: this Word file couldn't be opened.`;
  } else text = new TextDecoder().decode(bytes);
  return `${head}:\n\n${clip(text, MAX_TEXT)}`;
}

async function eventWaitlist(a: Args) {
  const eventId = s(a, "event_id"), waitingOnly = a.waiting_only !== false;
  const events = await db.event.findMany({
    where: { deletedAt: null, ...(eventId ? { id: eventId } : { interests: { some: {} } }) },
    select: { id: true, name: true, waitlistLabel: true,
      slots: { select: { id: true, date: true, title: true, opponent: true } },
      attendees: { select: { personId: true, status: true } },
      interests: { where: { person: { deletedAt: null } }, orderBy: { createdAt: "asc" }, select: { id: true, personId: true, tier: true, note: true, source: true, slotIds: true, createdAt: true, person: { select: { name: true } } } } },
    orderBy: { createdAt: "desc" },
  });
  if (!events.length) return eventId ? "Unknown event_id: use list_events first." : "No one is on a waitlist.";
  return json(events.map((e) => {
    const waiting = new Set(stillWaiting(e.interests, e.attendees).map((i) => i.id));
    const slot = new Map(e.slots.map((x) => [x.id, `${iso(x.date)} ${x.title || x.opponent || ""}`.trim()]));
    return { event_id: e.id, event: e.name, waitlist: e.waitlistLabel || `Waitlist: ${e.name}`,
      people: e.interests.filter((i) => !waitingOnly || waiting.has(i.id)).map((i) => ({ name: i.person.name, person_id: i.personId, tier: i.tier || undefined, note: i.note || undefined,
        wants: i.slotIds.length ? i.slotIds.map((x) => slot.get(x) ?? "?") : undefined, joined: i.source, since: iso(i.createdAt), still_waiting: waiting.has(i.id) })) };
  }));
}

/** Runs one read-only tool. null when the id given doesn't exist (the caller says so). */
export async function runReadTool(name: string, a: Args, ownerId: string): Promise<ReadOut | null> {
  const owner = await isOwner(ownerId);
  switch (name) {
    case "sales_pipeline": return salesPipeline(a);
    case "list_transactions": return listTransactions(a, owner);
    case "transaction_details": return (await transactionDetails(a, owner)) ?? "Unknown transaction_id: use list_transactions first.";
    case "file_details": return (await fileDetails(a, owner)) ?? "Unknown file_id: use sales_pipeline or list_listings first.";
    case "list_appointments": return listAppointments(a);
    case "list_showings": return listShowings(a);
    case "list_events": return listEvents(a);
    case "list_sales": return owner ? listSales(a, ownerId) : "Sales is the owner's only.";
    case "list_tasks": return listTasks(a, ownerId);
    case "list_notes": return listNotes(a);
    case "list_contacts": return listContacts(a);
    case "list_listings": return listListings(a);
    case "read_whiteboard": return owner ? readWhiteboard(ownerId) : "The whiteboard is the owner's only.";
    case "list_documents": return listDocuments(a);
    case "read_document": return (await readDocument(a)) ?? "Unknown document_id: use list_documents first.";
    case "event_waitlist": return eventWaitlist(a);
    default: return null;
  }
}
