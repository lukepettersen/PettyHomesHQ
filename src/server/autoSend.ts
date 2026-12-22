import "server-only";
import { loadAttachments, templateAttachments } from "@/server/attachments";
import { canText } from "@/lib/texting";
import { pickListingTemplate } from "@/lib/showingTime";
import { db } from "@/server/db";
import { UserError } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { advanceAfterDone } from "@/server/automation";
import { sendTextAs } from "@/server/texting";
import { groupReady, textNumbersAsGroup } from "@/server/groupText";
import { sendGmail } from "@/server/google";
import { mergeFor } from "@/server/merge";
import { loadForm } from "@/server/pa";
import { fill } from "@/lib/merge";
import { toPlain } from "@/lib/email";
import { isoFromDate, normalizePhone } from "@/lib/normalize";
import { centralToUtc, quietNow } from "@/lib/scheduledText";
import { partnerFromAnswers } from "@/lib/partners";
import { resolveRecipients, type DealPersonContact } from "@/lib/autoSend";
import type { AutoSend, Phase } from "@/lib/templates";
import type { Side } from "@/lib/pa";
import type { SessionUser } from "@/server/auth";

// Checklist steps that send a text or email by themselves (owner request 2026-10-29). Called every minute with the
// scheduled texts (/api/cron/scheduled-texts). The task's due date and time are the send time, so a step re-dated
// with the contract simply goes out at its new time.

const asAuto = (v: unknown): AutoSend | null => (v && typeof v === "object" && Array.isArray((v as AutoSend).to) ? (v as AutoSend) : null);

/** When an automatic step goes out: its due date at its due time (Central), 9:00am if it somehow has none. */
export const autoSendAt = (t: { dueDate: Date | null; dueTime: string | null; autoSend: unknown }) =>
  t.dueDate ? centralToUtc(isoFromDate(t.dueDate), t.dueTime ?? (asAuto(t.autoSend)?.time === "now" ? "00:00" : asAuto(t.autoSend)?.time) ?? "09:00") : null;

/** The step's message template filled in for its person and deal, as the sender (null when no template is picked).
 *  Same lookup as Draft text/email: the template picked, else one named like the step's old typed name. */
export async function autoMessage(t: { templateId: string | null; stepId: string | null; kind: string; personId: string | null; paId: string | null; fileId: string | null; showingId?: string | null }, su: SessionUser) {
  const tpl = t.templateId ? await db.taskTemplate.findUnique({ where: { id: t.templateId } }) : null;
  const step = (Array.isArray(tpl?.phases) ? (tpl!.phases as unknown as Phase[]) : []).flatMap((p) => p.steps).find((s) => s.id === t.stepId);
  // A showing step can use the listing's own template, found by the showing's address (owner request 2026-11-01).
  const showing = step?.matchListing && t.showingId ? await db.showing.findUnique({ where: { id: t.showingId }, select: { address: true } }) : null;
  const own = showing ? pickListingTemplate(await db.messageTemplate.findMany({ where: { kind: t.kind }, orderBy: { name: "asc" } }), showing.address) : null;
  const msg = own ?? (step?.messageId ? await db.messageTemplate.findUnique({ where: { id: step.messageId } })
    : step?.message ? await db.messageTemplate.findFirst({ where: { kind: t.kind, name: { equals: step.message, mode: "insensitive" } } }) : null);
  if (!msg) return null;
  const { values, label } = await mergeFor(su, t.personId, { paId: t.paId, fileId: t.fileId, showingId: t.showingId });
  return { body: fill(msg.body, values), subject: fill(msg.subject, values), label, attachments: t.kind === "email" ? templateAttachments(msg.attachments) : [] };
}

/** The person an automatic step sends as: its "from" teammate, else whoever it's assigned to, else the owner. */
export async function autoSender(t: { autoSend: unknown; assigneeId: string | null }): Promise<SessionUser | null> {
  const auto = asAuto(t.autoSend);
  const team = await db.user.findMany({ where: { status: { not: "DISABLED" } }, include: { role: true } });
  const u = (auto?.from ? team.find((x) => x.name.split(/\s+/)[0].toLowerCase() === auto.from.toLowerCase()) : null) ?? team.find((x) => x.id === t.assigneeId) ?? team.find((x) => x.isOwner);
  return u ? { id: u.id, name: u.name, email: u.email, role: u.role.name, permissions: u.role.permissions, isOwner: u.isOwner } : null;
}

export async function sendDueAutoTasks(now = new Date()): Promise<number> {
  const quiet = quietNow(now);
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const due = (await db.task.findMany({
    where: { autoState: "pending", completedAt: null, deletedAt: null, dueDate: { lte: today }, kind: { in: ["text", "email"] } },
    orderBy: { dueDate: "asc" }, take: 50,
  })).filter((t) => (autoSendAt(t)?.getTime() ?? Infinity) <= now.getTime())
    // Texts wait out quiet hours (8pm–8am Central) and go at 8am; emails go any time.
    .filter((t) => t.kind !== "text" || !quiet).slice(0, 20);
  let sent = 0;
  for (const t of due) {
    const claim = await db.task.updateMany({ where: { id: t.id, autoState: "pending", completedAt: null }, data: { autoState: "sending" } });
    if (!claim.count) continue;
    let senderId: string | null = null;
    try {
      const auto = asAuto(t.autoSend);
      if (!auto || !t.personId) throw new UserError("This step isn't set up to send by itself any more.");
      const team = await db.user.findMany({ where: { status: { not: "DISABLED" } }, include: { role: true } });
      const sender = (auto.from ? team.find((u) => u.name.split(/\s+/)[0].toLowerCase() === auto.from.toLowerCase()) : null) ?? team.find((u) => u.id === t.assigneeId) ?? team.find((u) => u.isOwner);
      if (!sender) throw new UserError("Nobody on the team can send it.");
      senderId = sender.id;
      const su: SessionUser = { id: sender.id, name: sender.name, email: sender.email, role: sender.role.name, permissions: sender.role.permissions, isOwner: sender.isOwner };

      // The message: the step's template, filled in for this person and deal at send time.
      const filled = await autoMessage(t, su);
      if (!filled) throw new UserError("No message template is picked for this step (Admin → Checklists).");
      const { body, subject, attachments } = filled;
      // Says which details are blank, so it's clear what to fill in (owner report 2026-11-02).
      const blank = [...new Set([...body.missing, ...(t.kind === "email" ? subject.missing : [])])].map(filled.label);
      if (blank.length) throw new UserError(`Not filled in for this person: ${blank.join(", ")}. Fill ${blank.length === 1 ? "it" : "them"} in, or send it by hand from the step.`);

      // Who it goes to.
      const person = await db.person.findFirst({ where: { id: t.personId, deletedAt: null }, include: { phones: { orderBy: { position: "asc" } }, emails: { orderBy: { position: "asc" } } } });
      if (!person) throw new UserError("That person was deleted.");
      const pa = t.paId ? await db.purchaseAgreement.findUnique({ where: { id: t.paId }, include: { partners: { include: { person: { select: { name: true, emails: { take: 1, orderBy: { position: "asc" } }, phones: { take: 1, orderBy: { position: "asc" } } } } } } } })
        : t.fileId ? await db.purchaseAgreement.findFirst({ where: { fileId: t.fileId, state: "active", deletedAt: null }, include: { partners: { include: { person: { select: { name: true, emails: { take: 1, orderBy: { position: "asc" } }, phones: { take: 1, orderBy: { position: "asc" } } } } } } } }) : null;
      const deal: DealPersonContact[] = [];
      if (pa) {
        const answers = (pa.answers ?? {}) as Record<string, string>;
        for (const sec of (await loadForm(pa.side as Side)).filter((x) => x.people)) {
          const typed = partnerFromAnswers(sec, answers), picked = pa.partners.find((x) => x.sectionId === sec.id)?.person;
          deal.push({ sectionId: sec.id, role: sec.name, name: picked?.name ?? typed.name, email: picked?.emails[0]?.address ?? typed.email, phone: picked?.phones[0]?.number ?? typed.phone });
        }
      }
      const kind = t.kind === "email" ? "email" : "text";
      const r = resolveRecipients(kind, auto.to, {
        clientName: person.name, clientPhones: person.phones.filter((x) => canText(x.label)).map((x) => x.normalized), clientEmails: person.emails.map((x) => x.address), deal,
        team: team.map((u) => ({ first: u.name.split(/\s+/)[0], name: u.name, email: u.email, cell: u.forwardTo ? normalizePhone(u.forwardTo) : null })),
      });
      if (!(kind === "text" ? r.numbers : r.emails).length) throw new UserError(`Nobody to send it to: no ${kind === "text" ? "phone number" : "email"} on file for ${r.missing.join(", ") || "the people picked"}.`);

      if (kind === "text") {
        if (r.numbers.length > 1 && (await groupReady())) await textNumbersAsGroup(sender, { numbers: r.numbers, body: body.text, auto: "checklist" });
        else for (const n of r.numbers) await sendTextAs(sender, { personId: person.phones.some((x) => x.normalized === n) ? person.id : null, to: n, body: body.text, typed: true, auto: "checklist" });
      } else {
        const files = await loadAttachments(attachments); // the template's files (owner request 2026-12-17)
        const res = await sendGmail({ to: r.emails, subject: subject.text, body: body.text, signature: true, attachments: files, asUserId: sender.id });
        if (!res.ok) throw new UserError(res.error);
        await db.timelineEntry.create({ data: { personId: person.id, kind: "email", gmailId: res.id ? `${res.id}:${person.id}` : null, body: `To ${r.emails.join(", ")} · ${subject.text}\n\n${toPlain(body.text)}${files.length ? `\n\n📎 ${files.map((f) => f.name).join(", ")}` : ""}`, authorId: sender.id } });
        await db.person.update({ where: { id: person.id }, data: { lastContactAt: new Date() } });
      }
      await db.task.update({ where: { id: t.id }, data: { autoState: "sent", autoError: r.missing.length ? `Not sent to ${r.missing.join(", ")} (nothing on file)` : null, completedAt: new Date(), completedById: sender.id } });
      await logActivity(sender.id, "create", kind, person.id, `Sent automatically: "${t.title}" to ${r.names.join(", ")}`);
      await advanceAfterDone(t.id, sender.id); // "When done: move deal to…"
      sent++;
    } catch (e) {
      const why = e instanceof UserError ? e.message : "Something went wrong sending it. Send it by hand from the step.";
      if (!(e instanceof UserError)) console.error("Automatic step failed:", t.id, e instanceof Error ? e.name : "error");
      await db.task.update({ where: { id: t.id }, data: { autoState: "failed", autoError: why.slice(0, 300) } });
      // The sender and the person the step is assigned to hear about it; the step stays open to do by hand.
      for (const to of [...new Set([senderId, t.assigneeId].filter((x): x is string => !!x))]) {
        await db.notification.create({ data: { toId: to, personId: t.personId, alert: true, text: `Automatic ${t.kind} "${t.title}" wasn't sent: ${why}` } });
      }
    }
  }
  return sent;
}
