import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/server/activity";
import { UserError } from "@/server/safe";
import { cleanOther, type OtherIncome } from "@/lib/otherIncome";
import type { RefPerson } from "@/lib/referralBoard";
import { dateFromIso, formatPhone, isoFromDate, todayCentral } from "@/lib/normalize";
import {
  clientNameOf, commissionPctOf, contactNameFor, importKeyOf, streetOf, lenderLabel, matchSale, moneyFor, readSalesCsv, referralPctOf, sourceLabel,
  cleanDashboard, cleanStartYear, relayoutDashboard, cleanSaleColumns, type ImportRow, type MatchPerson, type StatSale,
} from "@/lib/sales";

// Sales (owner request 2026-11-22; SPEC.md §7.6). OWNER ONLY: every function here that reads or writes a sale's money,
// or lists sales, starts with ownerOnly(user). The one exception is loadPersonSales, which never selects SaleMoney:
// it's the Past Sales card on a contact (address, date, side, status), shown to everyone.

export type SalesUser = { id: string; isOwner: boolean };
/** Throws unless it's the owner. Checked on the server for every sales read and write (not just hidden in the UI). */
export function ownerOnly(user: SalesUser | null | undefined): asserts user is SalesUser {
  if (!user?.isOwner) throw new UserError("Only the owner can see sales.");
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {});

// ---------- A contact's Past Sales card (everyone; no money) ----------

/** Deals with the owner: address, date, side, status. Never money (no SaleMoney in the select). */
export async function loadPersonSales(personId: string) {
  const rows = await db.sale.findMany({
    where: { deletedAt: null, status: { not: "fell_through" }, people: { some: { personId } } },
    orderBy: [{ closeDate: { sort: "desc", nulls: "first" } }],
    select: { id: true, address: true, city: true, closeDate: true, side: true, status: true },
  });
  return rows.map((r) => ({ id: r.id, address: [r.address, r.city].filter(Boolean).join(", "), date: r.closeDate ? isoFromDate(r.closeDate) : null, side: r.side, status: r.status }));
}

// ---------- The owner's Sales tab ----------

export async function loadSales(user: SalesUser) {
  ownerOnly(user);
  const rows = await db.sale.findMany({ where: { deletedAt: null, status: { not: "fell_through" } }, orderBy: [{ closeDate: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    include: { money: true, people: { include: { person: { select: { id: true, name: true, deletedAt: true } } } } } });
  return rows.map((r) => ({
    id: r.id, paId: r.paId, status: r.status, side: r.side, clientName: r.clientName, address: r.address, city: r.city, zip: r.zip,
    closeDate: r.closeDate ? isoFromDate(r.closeDate) : null, source: r.source, initialSource: r.initialSource, lender: r.lender, referredFrom: r.referredFrom, onTime: r.onTime,
    review: Array.isArray(r.review) ? (r.review as { id: string; name: string; why: string }[]) : null,
    people: r.people.filter((p) => !p.person.deletedAt).map((p) => ({ id: p.person.id, name: p.person.name })),
    price: r.money?.price ?? 0, listPrice: r.money?.listPrice ?? 0, contributions: r.money?.contributions ?? 0, commissionPct: r.money?.commissionPct ?? 0,
    gross: r.money?.gross ?? 0, fees: r.money?.fees ?? 0, net: r.money?.net ?? 0, splitPct: r.money?.splitPct ?? 0, referralPct: r.money?.referralPct ?? 0, commissionPaid: r.money?.commissionPaid ?? false,
  }));
}
export type SaleView = Awaited<ReturnType<typeof loadSales>>[number];
export const statsOf = (rows: SaleView[]): StatSale[] => rows.map((r) => ({ status: r.status, side: r.side, closeDate: r.closeDate, source: r.source, referredFrom: r.referredFrom, price: r.price, listPrice: r.listPrice, gross: r.gross, net: r.net, commissionPaid: r.commissionPaid }));

export type SaleInput = {
  status: string; side: string; clientName: string; address: string; city: string; zip: string; closeDate: string | null; source: string; initialSource: string; lender: string;
  referredFrom: string; onTime: string; price: number; listPrice: number; contributions: number; commissionPct: number; gross: number; fees: number; net: number; splitPct: number; referralPct: number;
  commissionPaid: boolean; personIds: string[];
};
const saleData = (v: SaleInput) => ({ status: v.status, side: v.side, clientName: v.clientName.trim().slice(0, 120), address: v.address.trim().slice(0, 200), city: v.city.trim().slice(0, 80),
  zip: v.zip.trim().slice(0, 10), closeDate: v.closeDate ? dateFromIso(v.closeDate) : null, source: v.source.trim().slice(0, 60), initialSource: v.initialSource.trim().slice(0, 60),
  lender: v.lender.trim().slice(0, 80), referredFrom: v.referredFrom.trim().slice(0, 120), onTime: v.onTime });
const moneyData = (v: SaleInput) => ({ price: Math.round(v.price), listPrice: Math.round(v.listPrice), contributions: Math.round(v.contributions), commissionPct: v.commissionPct,
  gross: v.gross, fees: v.fees, net: v.net, splitPct: v.splitPct, referralPct: v.referralPct, commissionPaid: v.commissionPaid });

export async function saveSale(user: SalesUser, id: string | null, v: SaleInput) {
  ownerOnly(user);
  if (!v.address.trim()) throw new UserError("Add the property address.");
  if (v.status === "closed" && !v.closeDate) throw new UserError("A closed sale needs its close date.");
  const people = await db.person.findMany({ where: { id: { in: v.personIds }, deletedAt: null }, select: { id: true, referredBy: true } });
  const before = id ? (await db.sale.findUnique({ where: { id }, select: { referredFrom: true } }))?.referredFrom ?? "" : "";
  const saved = await db.$transaction(async (tx) => {
    // Picking contacts in the editor settles a review.
    const s = id ? await tx.sale.update({ where: { id, deletedAt: null }, data: { ...saleData(v), ...(people.length ? { review: Prisma.DbNull } : {}) } }) : await tx.sale.create({ data: saleData(v) });
    await tx.saleMoney.upsert({ where: { saleId: s.id }, update: moneyData(v), create: { saleId: s.id, ...moneyData(v) } });
    await tx.salePerson.deleteMany({ where: { saleId: s.id } });
    for (const p of people) await tx.salePerson.create({ data: { saleId: s.id, personId: p.id } });
    // "Referred from" on the sale fills the contact's Referred by (owner request 2026-11-26): when theirs is empty, or
    // still says what this sale said before. Someone typed by hand on the contact is left alone.
    const ref = v.referredFrom.trim();
    // Linked to the contact with that exact name when there's just one (owner request 2026-12-10).
    const match = ref ? await tx.person.findMany({ where: { name: { equals: ref, mode: "insensitive" }, deletedAt: null }, select: { id: true }, take: 2 }) : [];
    if (ref && !/^none$/i.test(ref)) for (const p of people) {
      const cur = (p.referredBy ?? "").trim();
      const refId = match.length === 1 && match[0].id !== p.id ? match[0].id : null;
      if (!cur || (before && cur === before.trim() && cur !== ref)) await tx.person.update({ where: { id: p.id }, data: { referredBy: ref.slice(0, 120), referredById: refId } });
    }
    return s;
  });
  await logActivity(user.id, id ? "update" : "create", "sale", saved.id, `${id ? "Edited" : "Added"} sale ${saved.address} (${saved.side}, ${saved.status})`);
  for (const p of people) revalidatePath(`/people/${p.id}`);
  return saved.id;
}

export async function deleteSale(user: SalesUser, id: string) {
  ownerOnly(user);
  const s = await db.sale.update({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
  await logActivity(user.id, "delete", "sale", id, `Removed sale ${s.address} (${s.side})`);
}

/** Review list: link the sale to a contact, make a new contact for it, or leave it with nobody. */
export async function resolveReview(user: SalesUser, saleId: string, how: { personId: string } | { create: true } | { none: true }) {
  ownerOnly(user);
  const s = await db.sale.findFirst({ where: { id: saleId, deletedAt: null } });
  if (!s) throw new UserError("That sale was removed.");
  let personId: string | null = null;
  if ("personId" in how) {
    const p = await db.person.findFirst({ where: { id: how.personId, deletedAt: null }, select: { id: true } });
    if (!p) throw new UserError("That contact was removed.");
    personId = p.id;
  } else if ("create" in how) personId = await newContactFor(user.id, s);
  if (personId) await db.salePerson.upsert({ where: { saleId_personId: { saleId: s.id, personId } }, update: {}, create: { saleId: s.id, personId } });
  await db.sale.update({ where: { id: s.id }, data: { review: Prisma.DbNull } });
  await logActivity(user.id, "update", "sale", s.id, `Review: ${s.address} ${"none" in how ? "left with no contact" : "linked to a contact"}`);
  if (personId) revalidatePath(`/people/${personId}`);
}

/** A new contact for a past sale nobody in HQ matched: the master file's name, the sale's address, stage Past Client. */
async function newContactFor(userId: string, s: { clientName: string; address: string; city: string; zip: string; side: string }) {
  const stage = await db.stage.findFirst({ where: { name: { equals: "Past Client", mode: "insensitive" } }, select: { id: true } });
  const full = [s.address, s.city, s.zip ? `MN ${s.zip}` : ""].filter(Boolean).join(", ");
  const name = contactNameFor(s.clientName);
  const p = await db.person.create({ data: { name, mailingName: name, stageId: stage?.id ?? null, createdById: userId,
    ...(s.side === "buyer" ? { address: full, addresses: { create: { label: "Home", value: full, mailing: true } } } : {}) } });
  return p.id;
}

// ---------- Importing the master file ----------

async function matchPeople(): Promise<MatchPerson[]> {
  const people = await db.person.findMany({ where: { deletedAt: null }, select: { id: true, name: true, address: true, addresses: { select: { value: true } }, stage: { select: { name: true } }, tags: { select: { tag: { select: { name: true } } } } } });
  return people.map((p) => ({ id: p.id, name: p.name, addresses: [...(p.address ? [p.address] : []), ...p.addresses.map((a) => a.value)],
    pastClient: /past client/i.test(p.stage?.name ?? "") || p.tags.some((t) => /past client/i.test(t.tag.name)) }));
}

export type ImportPreview = { rows: (ImportRow & { match: "sure" | "review" | "new" | "update"; who: string })[]; skipped: number };
/** What an import would do with each row: link to a contact (sure), ask the owner (review), make a contact (new), or update a sale already here. */
export async function previewSalesImport(user: SalesUser, csv: string): Promise<ImportPreview> {
  ownerOnly(user);
  const { rows, problem, skipped } = readSalesCsv(csv);
  if (problem) throw new UserError(problem);
  const people = await matchPeople();
  const name = new Map(people.map((p) => [p.id, p.name]));
  const known = new Set((await db.sale.findMany({ where: { importKey: { in: rows.map((r) => importKeyOf(r.closeDate, r.side, r.address)) } }, select: { importKey: true } })).map((s) => s.importKey));
  return { skipped, rows: rows.map((r) => {
    if (known.has(importKeyOf(r.closeDate, r.side, r.address))) return { ...r, match: "update" as const, who: "already in HQ: updated" };
    const m = matchSale(r, people);
    return m.sure.length ? { ...r, match: "sure" as const, who: m.sure.map((id) => name.get(id)).join(", ") }
      : m.maybe.length ? { ...r, match: "review" as const, who: m.maybe.map((x) => x.name).join(" / ") } : { ...r, match: "new" as const, who: contactNameFor(r.clientName) };
  }) };
}

/**
 * Saves the master file's sales. A row already imported (same close date and street) is updated; a sale HQ made from a
 * purchase agreement for the same street within 45 days of the close date takes the file's numbers. Contacts: a sure
 * match is linked, nobody found makes a new contact, and anything in between goes to the review list.
 */
export async function applySalesImport(user: SalesUser, csv: string) {
  ownerOnly(user);
  const { rows, problem } = readSalesCsv(csv);
  if (problem) throw new UserError(problem);
  const people = await matchPeople();
  let added = 0, updated = 0, review = 0, created = 0;
  for (const r of rows) {
    const key = importKeyOf(r.closeDate, r.side, r.address);
    const data = { status: r.completed ? "closed" : "pending", side: r.side, clientName: r.clientName, address: r.address, city: r.city, zip: r.zip, closeDate: dateFromIso(r.closeDate),
      source: r.source, initialSource: r.initialSource, lender: r.lender, referredFrom: r.referredFrom, onTime: r.onTime };
    const money = { price: Math.round(r.price), listPrice: Math.round(r.listPrice), contributions: Math.round(r.contributions), commissionPct: r.commissionPct, gross: r.gross,
      fees: r.fees, net: r.net, splitPct: r.splitPct, commissionPaid: r.commissionPaid };
    let sale = await db.sale.findUnique({ where: { importKey: key } });
    if (!sale) {
      // The same deal made from a purchase agreement in HQ: one sale, with the file's numbers.
      const from = new Date(Date.parse(r.closeDate) - 45 * 86400000), to = new Date(Date.parse(r.closeDate) + 45 * 86400000);
      const twin = (await db.sale.findMany({ where: { importKey: null, side: r.side, deletedAt: null, OR: [{ closeDate: { gte: from, lte: to } }, { closeDate: null }] } }))
        .find((x) => streetOf(x.address) === streetOf(r.address));
      if (twin) sale = await db.sale.update({ where: { id: twin.id }, data: { importKey: key } });
    }
    if (sale) {
      await db.sale.update({ where: { id: sale.id }, data: { ...data, deletedAt: null } });
      await db.saleMoney.upsert({ where: { saleId: sale.id }, update: money, create: { saleId: sale.id, ...money } });
      updated++;
      continue;
    }
    const m = matchSale(r, people);
    const s = await db.sale.create({ data: { ...data, importKey: key, ...(m.sure.length || !m.maybe.length ? {} : { review: m.maybe }), money: { create: money } } });
    added++;
    if (m.sure.length) for (const personId of m.sure) await db.salePerson.create({ data: { saleId: s.id, personId } });
    else if (m.maybe.length) review++;
    else {
      const personId = await newContactFor(user.id, r);
      await db.salePerson.create({ data: { saleId: s.id, personId } });
      people.push({ id: personId, name: contactNameFor(r.clientName), addresses: r.side === "buyer" ? [r.address] : [], pastClient: true });
      created++;
    }
  }
  await logActivity(user.id, "create", "sale", null, `Imported the master file: ${added} sales added, ${updated} updated, ${created} new contacts, ${review} to review`);
  revalidatePath("/sales");
  return { added, updated, created, review };
}

// ---------- Sales made from purchase agreements (replaces the owner's Google Sheet sync) ----------

/** The owner's usual split: the newest closed sale's split %, else 100. */
async function usualSplit(): Promise<number> {
  const m = await db.saleMoney.findFirst({ where: { splitPct: { gt: 0 }, sale: { status: "closed", deletedAt: null } }, orderBy: { sale: { closeDate: "desc" } }, select: { splitPct: true } });
  return m?.splitPct ?? 100;
}

/**
 * Keeps a contract's sale in step (called on add, edit, close, fall-through; never blocks saving the contract):
 * pending while active, closed with its close date when it closes, fell through when it falls through. Price,
 * commission %, list price, contributions, lender, source and referral follow the contract; the owner's own edits to
 * the money (gross, net, split, paid) are kept once the sale exists.
 */
export async function syncSaleFromPa(paId: string): Promise<void> {
  try {
    const pa = await db.purchaseAgreement.findUnique({ where: { id: paId }, include: { commission: true, file: { include: { person: { include: { source: true } } } } } });
    if (!pa) return;
    const had = await db.sale.findUnique({ where: { paId: pa.id }, include: { money: true } });
    if (pa.deletedAt || pa.file.deletedAt) { if (had) await db.sale.update({ where: { id: had.id }, data: { deletedAt: new Date() } }); return; }
    if (had?.deletedAt) return; // removed on the Sales tab: editing the contract doesn't bring it back
    const a = obj(pa.answers);
    const parts = pa.address.split(",").map((x) => x.trim());
    const zip = /\b(\d{5})\b/.exec(parts.slice(1).join(" "))?.[1] ?? "";
    const status = pa.state === "closed" ? "closed" : pa.state === "fell_through" ? "fell_through" : "pending";
    const data = { paId: pa.id, status, side: pa.side === "seller" ? "seller" : "buyer", clientName: clientNameOf(pa.file.person.name), address: parts[0] ?? pa.address,
      city: parts.length > 2 ? parts[1] : "", zip, closeDate: pa.closing, lender: lenderLabel(pa.side, a.fin ?? "", a.lenderName ?? a.lenderCompany ?? ""),
      source: had?.source || sourceLabel(pa.file.person.source?.name ?? ""), referredFrom: had?.referredFrom || (pa.file.person.referredBy ?? "") };
    const pct = commissionPctOf(pa.commission?.commission, pa.price);
    const listPrice = pa.side === "seller" ? pa.file.price ?? 0 : 0;
    const refPct = referralPctOf(a);
    const sc = a.sc ?? "";
    const contributions = /%\s*$/.test(sc) ? Math.round((pa.price * Number(sc.replace(/[%\s]/g, ""))) / 100) : Number(sc.replace(/[$,\s]/g, "")) || 0;
    if (!had) {
      const split = await usualSplit();
      const { gross, net } = moneyFor(pa.price, pct, split, refPct);
      const s = await db.sale.create({ data: { ...data, money: { create: { price: pa.price, listPrice, contributions, commissionPct: pct, gross, net, splitPct: split, referralPct: refPct, commissionPaid: false } } } });
      await db.salePerson.create({ data: { saleId: s.id, personId: pa.file.personId } });
      return;
    }
    await db.sale.update({ where: { id: had.id }, data });
    // Price or commission % changed on the contract: gross and net follow (at the sale's split).
    const m = had.money;
    if (!m) { await db.saleMoney.create({ data: { saleId: had.id, price: pa.price, listPrice, contributions, commissionPct: pct, ...moneyFor(pa.price, pct, await usualSplit(), refPct), splitPct: await usualSplit(), referralPct: refPct } }); return; }
    // Every contract term follows on each save (owner 2026-12-02: seller contributions changed on the contract but
    // the sale kept $0, because only a price or commission change used to copy anything over).
    // A closed sale's money is the owner's (owner 2026-12-02: the catch-up re-copied a closed contract with no
    // commission and zeroed its net), so contract edits only change money while the sale is pending.
    if (had.status === "closed") { await db.salePerson.upsert({ where: { saleId_personId: { saleId: had.id, personId: pa.file.personId } }, update: {}, create: { saleId: had.id, personId: pa.file.personId } }); return; }
    const upd: { price?: number; commissionPct?: number; gross?: number; net?: number; listPrice?: number; contributions?: number; referralPct?: number } = {};
    const usePct = pa.commission?.commission ? pct : m.commissionPct; // no commission on the contract: keep the sale's
    const useRef = refPct || m.referralPct; // no referral % on the contract: keep one typed on the Sales tab
    if (m.price !== pa.price || m.commissionPct !== usePct || m.referralPct !== useRef) Object.assign(upd, { price: pa.price, commissionPct: usePct, referralPct: useRef }, moneyFor(pa.price, usePct, m.splitPct || (await usualSplit()), useRef));
    if (listPrice && listPrice !== m.listPrice) upd.listPrice = listPrice;
    if (contributions !== m.contributions) upd.contributions = contributions;
    if (Object.keys(upd).length) await db.saleMoney.update({ where: { saleId: had.id }, data: upd });
    await db.salePerson.upsert({ where: { saleId_personId: { saleId: had.id, personId: pa.file.personId } }, update: {}, create: { saleId: had.id, personId: pa.file.personId } });
  } catch (e) {
    console.error("Sales: couldn't update the sale for a contract:", e instanceof Error ? e.name : "error");
  }
}

/** Once (2026-12-02): puts back the Rotman sale the catch-up zeroed (its master-file numbers), if it's still zeroed. */
export async function repairRotmanOnce(user: SalesUser) {
  ownerOnly(user);
  const key = "sales.repair.rotman";
  if (await db.appSetting.findUnique({ where: { key } })) return;
  if (!(await db.appSetting.create({ data: { key, value: new Date().toISOString() } }).then(() => true, () => false))) return;
  const sale = await db.sale.findFirst({ where: { address: { contains: "6312 Limerick", mode: "insensitive" }, deletedAt: null }, include: { money: true } });
  if (!sale?.money || (sale.money.price === 832000 && sale.money.net > 0 && sale.money.commissionPct < 10)) return;
  await db.saleMoney.update({ where: { saleId: sale.id }, data: { price: 832000, commissionPct: 2.5, gross: 20800, net: 11242.4, contributions: 1500 } });
}

/** Once (2026-12-02): re-copies every contract's terms onto its sale, so ones edited before the fix catch up. */
export async function resyncSalesOnce(user: SalesUser) {
  ownerOnly(user);
  const key = "sales.resync.2026-12-02";
  if (await db.appSetting.findUnique({ where: { key } })) return;
  const ok = await db.appSetting.create({ data: { key, value: new Date().toISOString() } }).then(() => true, () => false);
  if (!ok) return;
  const sales = await db.sale.findMany({ where: { deletedAt: null, paId: { not: null } }, select: { paId: true } });
  for (const x of sales) if (x.paId) await syncSaleFromPa(x.paId);
}

/** Once: a sale for every contract already in HQ (active or closed), so the dashboard starts complete. */
export async function backfillSales(user: SalesUser) {
  ownerOnly(user);
  if (await db.appSetting.findUnique({ where: { key: "sales.backfilled" } })) return 0;
  const created = await db.appSetting.create({ data: { key: "sales.backfilled", value: new Date().toISOString() } }).then(() => true, () => false);
  if (!created) return 0;
  const pas = await db.purchaseAgreement.findMany({ where: { deletedAt: null, state: { in: ["active", "closed"] }, file: { deletedAt: null } }, select: { id: true } });
  for (const p of pas) await syncSaleFromPa(p.id);
  return pas.length;
}

/** Who can be linked to a sale (the owner's sale editor): contacts by name, phone shown. */
export async function salePeopleOptions(user: SalesUser, q: string) {
  ownerOnly(user);
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  if (!words.length) return [];
  const rows = await db.person.findMany({ where: { deletedAt: null, AND: words.map((w) => ({ name: { contains: w, mode: "insensitive" as const } })) }, take: 8, orderBy: { name: "asc" },
    select: { id: true, name: true, phones: { take: 1, orderBy: { position: "asc" }, select: { number: true } } } });
  return rows.map((p) => ({ id: p.id, name: p.name, detail: p.phones[0] ? formatPhone(p.phones[0].number) : "" }));
}

export const todayIso = () => isoFromDate(todayCentral());

/** The owner's All sales column choice (AppSetting `sales.columns`). */
export async function loadSaleColumns(user: SalesUser) {
  ownerOnly(user);
  const row = await db.appSetting.findUnique({ where: { key: "sales.columns" } });
  return cleanSaleColumns(row?.value ?? null);
}
export async function saveSaleColumns(user: SalesUser, cols: string[]) {
  ownerOnly(user);
  const value = cleanSaleColumns(cols);
  await db.appSetting.upsert({ where: { key: "sales.columns" }, update: { value }, create: { key: "sales.columns", value } });
}

/** The owner's Sales dashboard cards (AppSetting `sales.dashboard`). */
export async function loadDashboard(user: SalesUser) {
  ownerOnly(user);
  const row = await db.appSetting.findUnique({ where: { key: "sales.dashboard" } });
  const cards = cleanDashboard(row?.value ?? null);
  // Once (owner request 2026-11-25): a saved dashboard gets the new "Commission paid" tile next to "not paid".
  if (row && !(await db.appSetting.findUnique({ where: { key: "sales.dashboard.paidAdded" } }))) {
    await db.appSetting.create({ data: { key: "sales.dashboard.paidAdded", value: true } }).catch(() => null);
    const at = cards.findIndex((c) => c.kind === "owed");
    if (at >= 0 && !cards.some((c) => c.kind === "paid")) {
      cards.splice(at + 1, 0, { id: "paid", kind: "paid", size: cards[at].size });
      await db.appSetting.update({ where: { key: "sales.dashboard" }, data: { value: cards } });
    }
  }
  if (row && !(await db.appSetting.findUnique({ where: { key: "sales.dashboard.closedAdded" } }))) {
    await db.appSetting.create({ data: { key: "sales.dashboard.closedAdded", value: true } }).catch(() => null);
    const at = cards.findIndex((c) => c.kind === "closed");
    if (at >= 0 && !cards.some((c) => c.kind === "closedOnly")) {
      cards.splice(at + 1, 0, { id: "closedOnly", kind: "closedOnly", size: cards[at].size });
      // Sales, Closed sales, Pending sales side by side (owner request 2026-11-25).
      const p = cards.findIndex((c) => c.kind === "pending");
      if (p >= 0 && p !== at + 2) { const [pc] = cards.splice(p, 1); cards.splice(cards.findIndex((c) => c.kind === "closedOnly") + 1, 0, pc); }
      await db.appSetting.update({ where: { key: "sales.dashboard" }, data: { value: cards } });
    }
  }
  // Once (owner request 2026-12-02): Future projections from the master file, at the bottom.
  if (row && !(await db.appSetting.findUnique({ where: { key: "sales.dashboard.projAdded" } }))) {
    await db.appSetting.create({ data: { key: "sales.dashboard.projAdded", value: true } }).catch(() => null);
    if (!cards.some((c) => c.kind === "projections")) { cards.push({ id: "projections", kind: "projections", size: "full" }); await db.appSetting.update({ where: { key: "sales.dashboard" }, data: { value: cards } }); }
  }
  // Once (owner-approved 2026-12-02): the new layout, keeping any extra cards after it.
  if (row && !(await db.appSetting.findUnique({ where: { key: "sales.dashboard.layout2" } }))) {
    await db.appSetting.create({ data: { key: "sales.dashboard.layout2", value: true } }).catch(() => null);
    const next = relayoutDashboard(cards);
    await db.appSetting.update({ where: { key: "sales.dashboard" }, data: { value: next } });
    return next;
  }
  return cards;
}
export async function saveDashboard(user: SalesUser, cards: unknown, startYear?: unknown) {
  ownerOnly(user);
  const value = cleanDashboard(cards);
  await db.appSetting.upsert({ where: { key: "sales.dashboard" }, update: { value }, create: { key: "sales.dashboard", value } });
  if (startYear !== undefined) {
    const y = cleanStartYear(startYear);
    await db.appSetting.upsert({ where: { key: "sales.startYear" }, update: { value: y }, create: { key: "sales.startYear", value: y } });
  }
}
/** The year the dashboard opens on (AppSetting `sales.startYear`). */
export async function loadStartYear(user: SalesUser) {
  ownerOnly(user);
  return cleanStartYear((await db.appSetting.findUnique({ where: { key: "sales.startYear" } }))?.value ?? null);
}

/** Other income by year (AppSetting `sales.otherIncome`; SPEC.md §7.6). Owner only, like everything on the Sales tab. */
export async function loadOtherIncome(user: SalesUser): Promise<OtherIncome> {
  ownerOnly(user);
  return cleanOther((await db.appSetting.findUnique({ where: { key: "sales.otherIncome" } }))?.value ?? null);
}
export async function saveOtherIncome(user: SalesUser, input: unknown) {
  ownerOnly(user);
  const before = await loadOtherIncome(user);
  const value = cleanOther(input);
  await db.appSetting.upsert({ where: { key: "sales.otherIncome" }, update: { value }, create: { key: "sales.otherIncome", value } });
  // No dollar amounts in the activity log: it isn't owner-only.
  await logActivity(user.id, "update", "setting", "sales.otherIncome", `Other income: ${before.rows.length} → ${value.rows.length} years, ${value.kinds.length} columns`);
  return value;
}

/** Once (owner request 2026-12-13: "just add all of these except the 27,000"): fills Other income from the owner's
 *  yearly sheet. Skipped when the table already has anything, so it never overwrites what the owner entered. */
const SHEET_OTHER: OtherIncome = {
  kinds: ["eXp Misc", "eXp Misc (EOY)", "Revenue Share", "EV Commission/Retainer", "ARG Q1", "ARG Q2", "ARG Q3", "ARG Q4", "Insurance"],
  rows: [
    { year: 2026, amounts: { "ARG Q1": 8894.21, "ARG Q2": 6000 } },
    { year: 2025, amounts: { "Revenue Share": 2417, "ARG Q1": 8661.46, "ARG Q2": 3403.69, "ARG Q3": 22933.43, "ARG Q4": 18256.18, Insurance: 3000 } },
    { year: 2024, amounts: { "EV Commission/Retainer": 2900, "ARG Q1": 4950, "ARG Q2": 7864.35, "ARG Q3": 13485.97, "ARG Q4": 11720.72 } },
    { year: 2023, amounts: { "eXp Misc": 2413.96, "ARG Q1": 2541.25, "ARG Q2": 3218, "ARG Q3": 7369, "ARG Q4": 7766.98 } },
    { year: 2022, amounts: { "eXp Misc": 2811.13, "eXp Misc (EOY)": 4443.75, "ARG Q1": 1500, "ARG Q2": 1500, "ARG Q3": 1500 } },
    { year: 2021, amounts: { "eXp Misc": 1107, "eXp Misc (EOY)": 1056.69 } },
    { year: 2020, amounts: { "eXp Misc": 845.8 } },
    { year: 2019, amounts: { "eXp Misc": 1185.78, "EV Commission/Retainer": 6534, "ARG Q4": 300 } },
  ],
};
export async function loadSheetOtherIncomeOnce(user: SalesUser) {
  ownerOnly(user);
  if (await db.appSetting.findUnique({ where: { key: "sales.otherIncome.loaded" } })) return;
  await db.appSetting.create({ data: { key: "sales.otherIncome.loaded", value: true } });
  if ((await loadOtherIncome(user)).rows.length) return;
  await saveOtherIncome(user, SHEET_OTHER);
}

/** Once (owner request 2026-11-26): contacts with no "Referred by" get it from their newest sale's "Referred from". */
export async function copyReferralsOnce(user: SalesUser): Promise<number> {
  ownerOnly(user);
  const flag = "sales.referralsCopied";
  if (await db.appSetting.findUnique({ where: { key: flag } })) return 0;
  if (!(await db.appSetting.create({ data: { key: flag, value: new Date().toISOString() } }).then(() => true, () => false))) return 0;
  const links = await db.salePerson.findMany({ where: { sale: { deletedAt: null, referredFrom: { not: "" } }, person: { deletedAt: null, OR: [{ referredBy: null }, { referredBy: "" }] } },
    select: { personId: true, sale: { select: { referredFrom: true, closeDate: true } } } });
  const newest = new Map<string, { ref: string; at: number }>();
  for (const l of links) {
    const ref = l.sale.referredFrom.trim(), at = l.sale.closeDate?.getTime() ?? 0;
    if (!ref || /^none$/i.test(ref)) continue;
    if (!newest.has(l.personId) || newest.get(l.personId)!.at < at) newest.set(l.personId, { ref, at });
  }
  for (const [personId, { ref }] of newest) await db.person.update({ where: { id: personId }, data: { referredBy: ref.slice(0, 120) } });
  if (newest.size) await logActivity(user.id, "update", "person", null, `Filled in "Referred by" on ${newest.size} contacts from their sales`);
  return newest.size;
}

/** Sales -> Referrals (owner request 2026-12-30): contacts with a Referred by (linked or typed), for `referrerBoard`. Owner only. */
export async function loadReferralPeople(user: SalesUser): Promise<RefPerson[]> {
  ownerOnly(user);
  const rows = await db.person.findMany({
    where: { deletedAt: null, OR: [{ referredById: { not: null } }, { AND: [{ referredBy: { not: null } }, { referredBy: { not: "" } }] }] },
    select: { id: true, name: true, referredBy: true, referrer: { select: { id: true, name: true, deletedAt: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, referredBy: r.referredBy, referrer: r.referrer && !r.referrer.deletedAt ? { id: r.referrer.id, name: r.referrer.name } : null }));
}
