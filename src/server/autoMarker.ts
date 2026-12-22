import "server-only";
import { db } from "@/server/db";

// The ⚡ marker on texts HQ sent on its own (owner request 2026-12-22) started with new texts. This marks the ones
// sent before it, once, by matching each text to what sent it: a scheduled text or event reminder (same words, sent
// within minutes of it), a mass text (same sender, while the job ran, with its opening words or the STOP line) or a
// checklist step (same sender and contact, in the minutes before the step was checked off as sent).
const FLAG = "texts.autoMarker.backfill";
const MIN = 60_000;

export async function markPastAutoTextsOnce(): Promise<number> {
  if (await db.appSetting.findUnique({ where: { key: FLAG } })) return 0;
  const claimed = await db.appSetting.create({ data: { key: FLAG, value: new Date().toISOString() } }).then(() => true, () => false);
  if (!claimed) return 0;
  let n = 0;
  const out = { direction: "out", kind: "sms", auto: null };

  for (const s of await db.scheduledText.findMany({ where: { status: "sent", sentAt: { not: null } } })) {
    const start = s.body.trim().slice(0, 60);
    if (!start) continue;
    n += (await db.textMessage.updateMany({ where: { ...out, body: { startsWith: start }, createdAt: { gte: new Date(s.sentAt!.getTime() - 5 * MIN), lte: new Date(s.sentAt!.getTime() + MIN) } },
      data: { auto: s.eventKey ? "event" : "scheduled" } })).count;
  }

  for (const j of await db.bulkTextJob.findMany()) {
    const start = j.body.split("{")[0].trim().slice(0, 60);
    const words = [{ body: { contains: "reply stop", mode: "insensitive" as const } }, ...(start.length >= 12 ? [{ body: { startsWith: start } }] : [])];
    n += (await db.textMessage.updateMany({ where: { ...out, sentById: j.userId, createdAt: { gte: new Date(j.createdAt.getTime() - MIN), lte: new Date(j.updatedAt.getTime() + 5 * MIN) }, OR: words },
      data: { auto: "mass" } })).count;
  }

  for (const t of await db.task.findMany({ where: { autoState: "sent", kind: "text", completedAt: { not: null }, completedById: { not: null } }, select: { personId: true, completedAt: true, completedById: true } })) {
    n += (await db.textMessage.updateMany({ where: { ...out, sentById: t.completedById, createdAt: { gte: new Date(t.completedAt!.getTime() - 5 * MIN), lte: t.completedAt! },
      OR: [{ personId: t.personId }, { theirNumber: { startsWith: "CH" } }] }, data: { auto: "checklist" } })).count;
  }
  return n;
}
