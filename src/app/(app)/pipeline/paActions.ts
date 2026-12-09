"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded, UserError } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { hasPermission } from "@/server/permissions";
import { loadForm } from "@/server/pa";
import { savePaPartners } from "@/server/partners";
import { saveContractAnswers } from "@/server/paEdit";
import { syncContract } from "@/server/google";
import { syncSaleFromPa } from "@/server/sales";
import { movedInto } from "@/lib/addresses";
import { dateFromIso, isoFromDate, todayCentral } from "@/lib/normalize";
import { apptIso, closeStepsForWaived, contractAnchors, factsOf, recheckConditions, redateContract, runTrigger } from "@/server/automation";
import { applicableDates, cleanPaAnswers, formProblem, KEY_DATES, pendingKeys, type DateKey, type DateStatus, type PaSection } from "@/lib/pa";

const id = z.string().trim().min(1).max(40);
const sideSchema = z.enum(["buyer", "seller"]);
const answersSchema = z.record(z.string(), z.string().max(500));
const dateKey = z.enum(KEY_DATES.map(([k]) => k) as [DateKey, ...DateKey[]]);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {});
const label = (k: DateKey) => KEY_DATES.find(([x]) => x === k)![1];

function refresh(personId: string) {
  revalidatePath(`/people/${personId}`);
  revalidatePath("/pipeline");
}

function clean(form: PaSection[], answers: Record<string, string>, canComm: boolean) {
  try { return cleanPaAnswers(form, answers, { skipCommission: !canComm }); } catch (e) { throw new UserError((e as Error).message); }
}
const dateData = (dates: Record<DateKey, string | null>) => Object.fromEntries(KEY_DATES.map(([k]) => [k, dates[k] ? dateFromIso(dates[k]!) : null]));

// ---------- Add ----------
const partnerLinks = { partners: z.record(z.string().max(40), id).optional(), saveAsContact: z.array(z.string().max(40)).max(20).optional() };
const addSchema = z.object({ fileId: id, side: sideSchema, answers: answersSchema, ...partnerLinks });

export async function addPurchaseAgreement(input: z.input<typeof addSchema>) {
  return guarded(null, async (user) => {
    const v = addSchema.parse(input);
    const file = await db.clientFile.findFirst({ where: { id: v.fileId, deletedAt: null, closedAt: null }, include: { person: { select: { name: true } } } });
    if (!file) throw new UserError("That file was closed or deleted.");
    if (await db.purchaseAgreement.findFirst({ where: { fileId: file.id, state: "active", deletedAt: null } })) throw new UserError("This file already has an active contract. Mark it closed or fell through first.");
    const canComm = hasPermission(user.permissions, "seeCommissions");
    const form = await loadForm(v.side);
    const c = clean(form, v.answers, canComm);
    const today = isoFromDate(todayCentral());
    const pa = await db.$transaction(async (tx) => {
     const created = await tx.purchaseAgreement.create({
      data: {
        fileId: file.id, side: v.side, address: c.address, price: c.price, answers: c.answers, writtenStatementNA: c.writtenStatementNA, ...dateData(c.dates),
        // Dates already in the past when the contract is entered count as met.
        dateStatus: Object.fromEntries(KEY_DATES.filter(([k]) => c.dates[k] && c.dates[k]! < today).map(([k]) => [k, "met"])),
        createdById: user.id,
        ...(canComm && (c.commission.commission || c.commission.bac) ? { commission: { create: c.commission } } : {}),
      },
     });
     const n = await runTrigger(tx, `pa:${v.side}`, {
       personId: file.personId, fileId: file.id, paId: created.id, start: c.dates.finalAcceptance ?? today, dates: { ...c.dates, inspAppt: apptIso(c.answers) }, facts: factsOf(c.answers, c.writtenStatementNA),
     }, user.id);
     return { ...created, n };
    });
    await savePaPartners(pa.id, form, c.answers, v.partners ?? {}, v.saveAsContact ?? [], user.id);
    await logActivity(user.id, "create", "purchaseAgreement", pa.id, `Added ${v.side}-side purchase agreement for ${file.person.name}: ${c.address}${pa.n ? ` (${pa.n} tasks)` : ""}`);
    await syncContract(pa.id); // Google Calendar, when connected
    await syncSaleFromPa(pa.id); // the owner's Sales tab: a pending sale (replaces the sales Google Sheet, owner 2026-11-22)
    refresh(file.personId);
    return { id: pa.id, tasks: pa.n };
  });
}

// ---------- Edit ----------
const editSchema = z.object({ id, answers: answersSchema, ...partnerLinks });

export async function updatePurchaseAgreement(input: z.input<typeof editSchema>) {
  return guarded(null, async (user) => {
    const v = editSchema.parse(input);
    const r = await saveContractAnswers(user, v.id, v.answers);
    await savePaPartners(v.id, r.form, r.answers, v.partners ?? {}, v.saveAsContact ?? [], user.id);
    refresh(r.personId);
  });
}

// ---------- Key date tiles: + Add date, Met, Waived, Extended, Pending ----------
const dateSchema = z.object({ id, key: dateKey, status: z.enum(["pending", "met", "waived", "extended"]), date: isoDate.optional() });

export async function setKeyDate(input: z.input<typeof dateSchema>) {
  return guarded(null, async (user) => {
    const v = dateSchema.parse(input);
    const pa = await db.purchaseAgreement.findFirst({ where: { id: v.id, deletedAt: null, state: "active" }, include: { file: { include: { person: { select: { name: true } } } } } });
    if (!pa) throw new UserError("That contract is no longer active.");
    const status = obj(pa.dateStatus), orig = obj(pa.originalDates);
    const before = pa[v.key] ? isoFromDate(pa[v.key]!) : null;
    let date = before;
    if (v.status === "extended") {
      if (!v.date) throw new UserError("Pick the new date.");
      if (before && before !== v.date) orig[v.key] = orig[v.key] ?? before;
      date = v.date;
    } else if (v.date) date = v.date;
    status[v.key] = v.status as DateStatus;
    await db.$transaction(async (tx) => {
      await tx.purchaseAgreement.update({ where: { id: pa.id }, data: { [v.key]: date ? dateFromIso(date) : null, dateStatus: status, originalDates: orig } });
      await redateContract(tx, pa.id);
      if (v.status === "waived") await closeStepsForWaived(tx, pa.id, v.key);
    });
    await logActivity(user.id, "update", "purchaseAgreement", pa.id, `${label(v.key)} for ${pa.file.person.name}: ${v.status}${date ? ` (${date})` : ""}`);
    await syncContract(pa.id);
    await syncSaleFromPa(pa.id);
    refresh(pa.file.personId);
  });
}

/** Mark pending (owner request 2026-10-28): the dates before the Pending column (the inspection deadline) count as met. */
export async function markPending(paId: string) {
  return guarded(null, async (user) => {
    const pa = await db.purchaseAgreement.findFirst({ where: { id: id.parse(paId), deletedAt: null, state: "active" }, include: { file: { include: { person: { select: { name: true } } } } } });
    if (!pa) throw new UserError("That contract is no longer active.");
    const cols = await db.pipelineStatus.findMany({ where: { kind: "uc" }, orderBy: { position: "asc" } });
    const status = obj(pa.dateStatus);
    const apply = new Set(applicableDates({ answers: obj(pa.answers), writtenStatementNA: pa.writtenStatementNA }));
    const keys = pendingKeys(cols).filter((k) => apply.has(k) && !["met", "waived"].includes(status[k] ?? ""));
    if (!keys.length) return;
    for (const k of keys) status[k] = "met";
    const n = await db.$transaction(async (tx) => {
      await tx.purchaseAgreement.update({ where: { id: pa.id }, data: { dateStatus: status } });
      await redateContract(tx, pa.id);
      // "When a contract goes pending" checklists (owner request 2026-10-29), timed from today or the contract dates.
      return runTrigger(tx, `pending:${pa.side}`, { personId: pa.file.personId, fileId: pa.fileId, paId: pa.id, start: isoFromDate(todayCentral()), dates: contractAnchors(pa), facts: factsOf(pa.answers, pa.writtenStatementNA) }, user.id);
    });
    await logActivity(user.id, "update", "purchaseAgreement", pa.id, `Marked pending for ${pa.file.person.name} (${keys.map(label).join(", ")} met)${n ? ` (${n} tasks)` : ""}`);
    await syncContract(pa.id);
    refresh(pa.file.personId);
  });
}

// ---------- Mark closed / Fell through ----------
export async function markClosed(paId: string) {
  return guarded(null, async (user) => {
    const pa = await db.purchaseAgreement.findFirst({ where: { id: id.parse(paId), deletedAt: null, state: "active" }, include: { file: { include: { person: true } } } });
    if (!pa) throw new UserError("That contract is no longer active.");
    const today = todayCentral();
    const closedOn = pa.closing && pa.closing <= today ? pa.closing : today;
    const pastClient = await db.stage.findFirst({ where: { name: { equals: "Past Client", mode: "insensitive" } } });
    await db.$transaction(async (tx) => {
      await tx.purchaseAgreement.update({ where: { id: pa.id }, data: { state: "closed", endedOn: closedOn, closing: closedOn, dateStatus: { ...obj(pa.dateStatus), closing: "met" } } });
      await tx.clientFile.update({ where: { id: pa.fileId }, data: { closedAt: new Date() } });
      if (pastClient) await tx.person.update({ where: { id: pa.file.personId }, data: { stageId: pastClient.id } });
      // Buyers get a homeiversary on the close date (SPEC.md §6.1).
      if (pa.side === "buyer") {
        await tx.importantDate.deleteMany({ where: { personId: pa.file.personId, kind: "homeiversary" } });
        await tx.importantDate.create({ data: { personId: pa.file.personId, kind: "homeiversary", date: closedOn } });
        // The home they bought becomes their Home + mailing address; the old one stays as "Previous home" (owner 2026-12-02).
        const had = await tx.address.findMany({ where: { personId: pa.file.personId }, orderBy: { position: "asc" } });
        const next = movedInto(had.map((a) => ({ label: a.label, value: a.value, mailing: a.mailing })), pa.address);
        await tx.address.deleteMany({ where: { personId: pa.file.personId } });
        await tx.address.createMany({ data: next.map((a, i) => ({ personId: pa.file.personId, label: a.label, value: a.value, mailing: a.mailing, position: i })) });
        const mail = next.find((a) => a.mailing)?.value ?? next[0]?.value ?? null;
        await tx.person.update({ where: { id: pa.file.personId }, data: { address: mail } });
      }
      // The contract's own open steps are done; the post-close template starts.
      await tx.task.updateMany({ where: { paId: pa.id, completedAt: null, deletedAt: null }, data: { completedAt: new Date() } });
      // Post-close tasks belong to the person, not the closed file, so they stay visible.
      await runTrigger(tx, `closed:${pa.side}`, { personId: pa.file.personId, fileId: null, paId: null, start: isoFromDate(closedOn), dates: contractAnchors(pa), facts: { ...factsOf(pa.answers, pa.writtenStatementNA), side: pa.side as "buyer" | "seller" } }, user.id);
    });
    await logActivity(user.id, "update", "purchaseAgreement", pa.id, `Marked closed: ${pa.address} for ${pa.file.person.name}${pa.side === "buyer" ? " (address updated to the home they bought)" : ""}`);
    await syncContract(pa.id);
    await syncSaleFromPa(pa.id); // its sale is now closed
    refresh(pa.file.personId);
    revalidatePath("/people");
  });
}

export async function fellThrough(paId: string) {
  return guarded(null, async (user) => {
    const pa = await db.purchaseAgreement.findFirst({ where: { id: id.parse(paId), deletedAt: null, state: "active" }, include: { file: { include: { person: { select: { name: true } } } } } });
    if (!pa) throw new UserError("That contract is no longer active.");
    // The file goes back to the status it had before the contract (it never changed).
    await db.$transaction([
      db.purchaseAgreement.update({ where: { id: pa.id }, data: { state: "fell_through", endedOn: todayCentral() } }),
      // Its open checklist steps no longer apply.
      db.task.updateMany({ where: { paId: pa.id, completedAt: null, deletedAt: null }, data: { deletedAt: new Date() } }),
    ]);
    await logActivity(user.id, "update", "purchaseAgreement", pa.id, `Fell through: ${pa.address} for ${pa.file.person.name}`);
    await syncContract(pa.id);
    await syncSaleFromPa(pa.id); // its sale: fell through (off the dashboard)
    refresh(pa.file.personId);
  });
}

// ---------- Admin → Deal questions → Purchase agreement ----------
const fieldSchema = z.object({
  key: z.string().regex(/^[A-Za-z][\w]{0,40}$/), label: z.string().trim().max(80),
  type: z.enum(["text", "money", "number", "pct", "date", "date-na", "datetime", "yesno", "choice", "client", "moneypct"]),
  hint: z.string().trim().max(120).optional(), required: z.boolean().optional(), options: z.array(z.string().trim().min(1).max(60)).max(30).optional(), showIf: z.string().max(120).optional(),
});
const sectionSchema = z.object({ id: z.string().regex(/^[\w-]{1,40}$/), name: z.string().trim().max(80), showIf: z.string().max(120).optional(), people: z.boolean().optional(), fields: z.array(fieldSchema).max(60) });

export async function saveForm(input: { side: string; sections: unknown; renames?: unknown }) {
  return guarded("manageUsers", async (user) => {
    const side = sideSchema.parse(input.side);
    const sections = z.array(sectionSchema).min(1).max(30).parse(input.sections).map((s) => ({
      ...s, showIf: s.showIf || undefined,
      fields: s.fields.map((f) => ({ ...f, showIf: f.showIf || undefined, hint: f.hint || undefined, required: f.required || undefined, options: f.type === "choice" ? f.options : undefined })),
    }));
    const problem = formProblem(sections);
    if (problem) throw new UserError(problem);
    await db.paForm.upsert({ where: { side }, update: { sections }, create: { side, sections } });
    await logActivity(user.id, "update", "paForm", side, `Saved the ${side}-side purchase agreement form (${sections.length} sections)`);
    // A date question matched to the other form's (owner 2026-12-09): this side's saved contracts keep their answers
    // under the new key, and open ones get their calendar invites redone.
    const keys = new Set(sections.flatMap((s) => s.fields.map((f) => f.key)));
    const renames = Object.entries(z.record(z.string().regex(/^[A-Za-z]\w{0,40}$/), z.string().regex(/^[A-Za-z]\w{0,40}$/)).catch({}).parse(input.renames ?? {}))
      .filter(([from, to]) => from !== to && !keys.has(from) && keys.has(to));
    if (renames.length) {
      const pas = await db.purchaseAgreement.findMany({ where: { side, deletedAt: null }, select: { id: true, state: true, answers: true } });
      let moved = 0;
      for (const pa of pas) {
        const a = { ...((pa.answers && typeof pa.answers === "object" && !Array.isArray(pa.answers) ? pa.answers : {}) as Record<string, string>) };
        let changed = false;
        for (const [from, to] of renames) for (const [f, t] of [[from, to], [`${from}_na`, `${to}_na`]]) {
          if (a[f] !== undefined) { if (!a[t]) a[t] = a[f]; delete a[f]; changed = true; }
        }
        if (!changed) continue;
        await db.purchaseAgreement.update({ where: { id: pa.id }, data: { answers: a } });
        moved++;
        if (pa.state === "active") await syncContract(pa.id);
      }
      if (moved) await logActivity(user.id, "update", "paForm", side, `Matched ${renames.length} date question${renames.length === 1 ? "" : "s"}; moved the answers on ${moved} ${side} contract${moved === 1 ? "" : "s"}`);
    }
    revalidatePath("/admin/forms");
  });
}
