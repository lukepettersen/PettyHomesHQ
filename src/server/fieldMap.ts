import "server-only";
import { db } from "@/server/db";
import { logActivity } from "@/server/activity";
import { loadForm } from "@/server/pa";
import { loadFileForm } from "@/server/files";
import { syncContract } from "@/server/google";
import { syncSaleFromPa } from "@/server/sales";
import { factsOf, recheckConditions, redateContract } from "@/server/automation";
import { INVITES_KEY } from "@/server/contractInvites";
import { mergeKey } from "@/lib/merge";
import { moveAnswers, questionsOf, renameMergeTokens, type FormId } from "@/lib/fieldMap";
import type { PaSection } from "@/lib/pa";

// Field map (SPEC.md §7.5): re-linking a question moves the answers already saved under its old key, then redoes what
// reads them (checklist "Only when" and dates, calendar invites, Sales), and points merge fields and calendar invite
// rules at the new key when the old one is gone from every form.

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {});

export async function loadAllForms(): Promise<Record<FormId, PaSection[]>> {
  const [buyerPa, sellerPa, buyerFile, listingFile] = await Promise.all([loadForm("buyer"), loadForm("seller"), loadFileForm("buyer"), loadFileForm("listing")]);
  return { buyerPa, sellerPa, buyerFile, listingFile };
}

/** After a form is saved with re-keyed questions: move saved answers and refresh what depends on them. */
export async function applyRenames(form: FormId, renames: Record<string, string>, userId: string): Promise<{ moved: number }> {
  const pairs = Object.entries(renames).filter(([a, b]) => a !== b);
  if (!pairs.length) return { moved: 0 };
  let moved = 0;
  if (form === "buyerPa" || form === "sellerPa") {
    const side = form === "buyerPa" ? "buyer" : "seller";
    const pas = await db.purchaseAgreement.findMany({ where: { side, deletedAt: null }, select: { id: true, state: true, answers: true, writtenStatementNA: true } });
    for (const pa of pas) {
      const next = moveAnswers(obj(pa.answers), renames);
      if (!next) continue;
      moved++;
      await db.$transaction(async (tx) => {
        await tx.purchaseAgreement.update({ where: { id: pa.id }, data: { answers: next } });
        if (pa.state === "active") {
          await redateContract(tx, pa.id);
          await recheckConditions(tx, pa.id, factsOf(pa.answers, pa.writtenStatementNA), userId);
        }
      });
      if (pa.state === "active") await syncContract(pa.id);
      if (pa.state === "active" || (await db.sale.findUnique({ where: { paId: pa.id }, select: { id: true } }))) await syncSaleFromPa(pa.id);
    }
  } else {
    const kind = form === "buyerFile" ? "buyer" : "listing";
    const files = await db.clientFile.findMany({ where: { kind, deletedAt: null }, select: { id: true, info: true } });
    for (const f of files) {
      const next = moveAnswers(obj(f.info), renames);
      if (!next) continue;
      moved++;
      await db.clientFile.update({ where: { id: f.id }, data: { info: next } });
    }
  }

  // Keys gone from every form: merge fields in text/email templates and calendar invite rules follow the question.
  const all = await loadAllForms();
  const live = new Set(Object.values(all).flatMap((s) => questionsOf(s).map((q) => q.key)));
  const gone = pairs.filter(([from]) => !live.has(from));
  const tokens = gone.map(([from, to]) => [mergeKey(from), mergeKey(to)] as [string, string]).filter(([a, b]) => a !== b);
  let templates = 0;
  if (tokens.length) {
    const rows = await db.messageTemplate.findMany({ select: { id: true, subject: true, body: true } });
    for (const t of rows) {
      const subject = renameMergeTokens(t.subject, tokens), body = renameMergeTokens(t.body, tokens);
      if (subject !== t.subject || body !== t.body) { templates++; await db.messageTemplate.update({ where: { id: t.id }, data: { subject, body } }); }
    }
  }
  let invites = 0;
  if (form === "buyerPa" || form === "sellerPa") {
    const row = await db.appSetting.findUnique({ where: { key: INVITES_KEY } });
    const rules = Array.isArray(row?.value) ? (row.value as Record<string, unknown>[]) : null;
    const goneMap = new Map(gone);
    if (rules?.some((r) => goneMap.has(String(r.date)))) {
      const out = rules.map((r) => {
        const to = goneMap.get(String(r.date));
        if (!to) return r;
        invites++;
        // Another invite already covers this date for these deals: keep the settings but turn this one off (no doubles).
        const side = r.side ?? "both";
        const covered = rules.some((o) => o !== r && o.date === to && o.on !== false && ((o.side ?? "both") === "both" || o.side === side));
        return { ...r, date: to, ...(covered ? { on: false } : {}) };
      });
      await db.appSetting.update({ where: { key: INVITES_KEY }, data: { value: out as never } });
    }
  }
  const what = [moved && `moved the answers on ${moved} ${form.endsWith("Pa") ? "contract" : "file"}${moved === 1 ? "" : "s"}`,
    templates && `updated merge fields in ${templates} template${templates === 1 ? "" : "s"}`, invites && `updated ${invites} calendar invite${invites === 1 ? "" : "s"}`].filter(Boolean);
  await logActivity(userId, "update", "fieldMap", form, `Re-linked ${pairs.length} question${pairs.length === 1 ? "" : "s"}${what.length ? `; ${what.join(", ")}` : ""}`);
  return { moved };
}
