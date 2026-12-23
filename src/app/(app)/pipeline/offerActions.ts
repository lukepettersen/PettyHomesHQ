"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded, UserError } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { extractOffer } from "@/server/offer";
import { applyTemplate, factsOf, loadTemplates, moveFile, runTrigger } from "@/server/automation";
import { findMentions } from "@/lib/mentions";
import { emailConnection, sendGmail } from "@/server/google";
import { cleanOfferAlerts, OFFER_ALERTS_KEY, offerAlertSubject, offerAlertTo, offerAlertUserIds } from "@/lib/offerAlerts";
import { isoFromDate, todayCentral } from "@/lib/normalize";
import { normalizeOffer, offerSummary, writtenStatementIncomplete } from "@/lib/offer";

// Submit offer (SPEC.md §7.5), ported from Relay.
const id = z.string().trim().min(1).max(40);

/** Claude organizes what was said, merged into the offer so far. Nothing is saved. */
export async function organizeOffer(input: { transcript: string; current: unknown }) {
  return guarded(null, async () => {
    const transcript = z.string().trim().min(1, "Say or type the offer terms first.").max(8000, "That's a lot at once. Try a shorter recording.").parse(input.transcript);
    return extractOffer(transcript, input.current ? normalizeOffer(input.current) : null, isoFromDate(todayCentral()));
  });
}

const submitSchema = z.object({ personId: id, fileId: id.nullable(), offer: z.unknown() });

/**
 * Saves the offer on the buyer deal (starting one if there's none), puts the offer note on the timeline
 * for the rest of the team (@mention), moves the deal to "Submitting offers", and starts every template
 * set to "When an offer is submitted" (each offer gets its own tasks).
 */
export async function submitOffer(input: z.input<typeof submitSchema>) {
  return guarded(null, async (user) => {
    const v = submitSchema.parse(input);
    const offer = normalizeOffer(v.offer);
    if (!offer.propertyAddress) throw new UserError("Say which property the offer is for.");
    if (offer.purchasePrice == null) throw new UserError("Say the purchase price.");
    if (writtenStatementIncomplete(offer)) throw new UserError("The written statement clause needs its date and who gets the earnest money before and after closing.");
    const person = await db.person.findFirst({ where: { id: v.personId, deletedAt: null }, select: { id: true, name: true } });
    if (!person) throw new UserError("That person was deleted.");

    const statuses = await db.pipelineStatus.findMany({ where: { kind: "buyer" }, orderBy: { position: "asc" } });
    const offerStatus = statuses.find((s) => /submitting offers?/i.test(s.name)) ?? null;
    const open = await db.clientFile.findMany({ where: { personId: person.id, kind: "buyer", deletedAt: null, closedAt: null }, include: { status: true }, orderBy: { createdAt: "desc" } });
    let file = v.fileId ? open.find((f) => f.id === v.fileId) : open.length === 1 ? open[0] : undefined;
    if (v.fileId && !file) throw new UserError("That buyer deal is closed or was deleted.");
    if (!file && open.length > 1) throw new UserError("Pick which buyer deal this offer is for.");

    const today = isoFromDate(todayCentral());
    let started = false;
    if (!file) {
      // No buyer deal yet: start one, tagged Buyer, at Submitting offers (or the first buyer status).
      const status = offerStatus ?? statuses[0];
      if (!status) throw new UserError("Add buyer statuses in Admin → Pipeline stages first.");
      const created = await db.$transaction(async (tx) => {
        const f = await tx.clientFile.create({ data: { personId: person.id, kind: "buyer", statusId: status.id, info: {}, createdById: user.id } });
        const tag = await tx.tag.upsert({ where: { name: "Buyer" }, update: {}, create: { name: "Buyer" } });
        await tx.personTag.upsert({ where: { personId_tagId: { personId: person.id, tagId: tag.id } }, update: {}, create: { personId: person.id, tagId: tag.id } });
        await runTrigger(tx, `status:${status.id}`, { personId: person.id, fileId: f.id, start: today, facts: {} }, user.id);
        return f;
      });
      file = { ...created, status };
      started = true;
      await logActivity(user.id, "create", "clientFile", created.id, `Started a buyer for ${person.name} at ${status.name} (offer submitted)`);
    }

    const summary = offerSummary(offer);
    const team = await db.user.findMany({ where: { status: { not: "DISABLED" } }, select: { id: true, name: true } });
    const others = team.filter((t) => t.id !== user.id);
    const body = `${summary}\n\n${others.map((t) => `@${t.name.split(/\s+/)[0]}`).join(" ")}`.trim();
    const mentioned = findMentions(body, others);
    const fin = offer.financingType === "fha" ? "FHA" : offer.financingType === "va" ? "VA" : offer.financingType ? "Other" : undefined;
    const offerTemplates = (await loadTemplates()).filter((t) => t.trigger === "offer");
    const fileId = file.id;

    // Admin → Offer alerts (owner 2026-12-23): the ticked teammates get the bell, pop-up and phone alert, and the email.
    const alertSetting = cleanOfferAlerts((await db.appSetting.findUnique({ where: { key: OFFER_ALERTS_KEY } }))?.value);
    const alertTeam = await db.user.findMany({ where: { status: { not: "DISABLED" } }, select: { id: true, email: true } });
    const alertIds = offerAlertUserIds(alertSetting, alertTeam, user.id);
    const { offerId, tasks } = await db.$transaction(async (tx) => {
      const o = await tx.offer.create({ data: { fileId, personId: person.id, data: offer, summary, createdById: user.id } });
      await tx.timelineEntry.create({ data: { personId: person.id, kind: "note", body, authorId: user.id } });
      for (const toId of alertIds) {
        await tx.notification.create({ data: { toId, fromId: user.id, personId: person.id, alert: true, text: `${user.name.split(" ")[0]} submitted an offer for ${person.name}: ${offer.propertyAddress} · $${offer.purchasePrice!.toLocaleString("en-US")}` } });
      }
      // Every offer gets its own set of offer tasks (unlike status templates, which run once per deal).
      let n = 0;
      for (const t of offerTemplates) n += await applyTemplate(tx, t, { personId: person.id, fileId, start: today, facts: { ...factsOf(file!.info), ...(fin ? { fin } : {}) } }, user.id);
      return { offerId: o.id, tasks: n };
    });

    // An existing deal before "Submitting offers" moves there (its status templates run as usual).
    let moved: string | null = null;
    if (!started && offerStatus && file.statusId !== offerStatus.id && (file.status?.position ?? -1) < offerStatus.position) {
      await moveFile(file.id, offerStatus.id, user.id);
      moved = offerStatus.name;
    }

    // Email the offer note to the people picked in Admin → Offer alerts (owner 2026-12-23), from the connected Gmail,
    // subject "New Offer Submitted – <client>" so an inbox bot can start on it. A failed email never undoes the offer.
    const emailed: string[] = [];
    const recipients = offerAlertTo(alertSetting, alertTeam, user.id);
    if (recipients.length && (await emailConnection())) {
      const link = `${(process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "")}/people/${person.id}`;
      for (const to of recipients) {
        const r = await sendGmail({ to: [to], subject: offerAlertSubject(person.name), body: `${user.name.split(" ")[0]} submitted an offer for ${person.name} on ${offer.propertyAddress}.\n\nOpen in HQ: ${link}\n\n${summary}`, signature: false });
        if (r.ok) emailed.push(to);
      }
    }
    await logActivity(user.id, "create", "offer", offerId, `Submitted an offer for ${person.name}: ${offer.propertyAddress}${tasks ? ` (${tasks} tasks)` : ""}`);
    revalidatePath(`/people/${person.id}`); revalidatePath("/pipeline"); revalidatePath("/tasks");
    return { fileId, started, moved, tasks, emailed, mentioned: mentioned.map((m) => m.name.split(" ")[0]) };
  });
}
