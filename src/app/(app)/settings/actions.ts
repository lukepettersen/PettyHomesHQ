"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded, UserError } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { saveAlertPrefs, saveSoundPrefs } from "@/server/sounds";
import { ALERT_KINDS, testText, type AlertKind } from "@/lib/alerts";
import type { SessionUser } from "@/server/auth";
import { addDevice, listDevices, pushPublicKey, pushTo, removeDevice, savePushPrefs } from "@/server/push";
import { MAX_TIMES } from "@/lib/push";

const schema = z.object({ alerts: z.number().min(0).max(200), alarms: z.number().min(0).max(200), calls: z.number().min(0).max(200) });
const alertSchema = z.object(Object.fromEntries(ALERT_KINDS.map((k) => [k.key, z.boolean()])) as Record<string, z.ZodBoolean>);
const idSchema = z.string().min(1).max(40).optional();

/** Whose settings: your own, or (the owner only, owner request 2026-11-19) a teammate's. */
async function whose(user: SessionUser, forId: unknown): Promise<string> {
  const id = idSchema.parse(forId ?? undefined);
  if (!id || id === user.id) return user.id;
  if (!user.isOwner) throw new UserError("Only the owner can change someone else's settings.");
  const u = await db.user.findFirst({ where: { id, status: { not: "DISABLED" } }, select: { id: true } });
  if (!u) throw new UserError("That teammate can't sign in any more.");
  return u.id;
}

/** My settings: sound volumes (yours, or the owner for a teammate). */
export async function saveSounds(input: z.input<typeof schema>, forId?: string) {
  return guarded(null, async (user) => {
    const id = await whose(user, forId);
    const r = await saveSoundPrefs(id, schema.parse(input), user.id);
    revalidatePath("/", "layout");
    return r;
  });
}

/** My settings: which alerts pop up with a chime (yours, or the owner for a teammate). */
export async function saveAlerts(input: Record<string, boolean>, forId?: string) {
  return guarded(null, async (user) => {
    const id = await whose(user, forId);
    const r = await saveAlertPrefs(id, alertSchema.parse(input), user.id);
    revalidatePath("/", "layout");
    return r;
  });
}

/** Sends a test alert of one kind to yourself (or, the owner, to a teammate): it pops up on their HQ like the real one. */
export async function sendTestAlert(kind: string, forId?: string) {
  return guarded(null, async (user) => {
    const k = z.enum(ALERT_KINDS.map((x) => x.key) as [AlertKind, ...AlertKind[]]).parse(kind);
    const id = await whose(user, forId);
    await db.notification.create({ data: { toId: id, fromId: user.id, alert: true, text: testText(k, user.name.split(" ")[0]) } });
    await logActivity(user.id, "create", "notification", null, `Sent a test alert (${k})${id !== user.id ? " to a teammate" : ""}`);
  });
}

// Phone notifications (owner request 2026-12-15; SPEC.md §6.6b).
const pushPrefsSchema = z.object({
  kinds: z.record(z.string().max(20), z.boolean()),
  taskTimes: z.array(z.string().regex(/^\d{2}:\d{2}$/)).max(MAX_TIMES),
  days: z.enum(["every", "weekdays"]),
});
const subSchema = z.object({ endpoint: z.string().url().max(1000).refine((u) => u.startsWith("https://"), "Not a push address"), keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }) });

/** HQ's public push key, for this device to subscribe with. */
export async function pushKeyAction() {
  return guarded(null, async () => pushPublicKey());
}
/** Turns phone notifications on for this device (always your own: a device belongs to whoever is signed in on it). */
export async function addPushDevice(sub: unknown, ua: string) {
  return guarded(null, async (user) => {
    if (user.viewAsBy) throw new UserError("Not while viewing as a teammate.");
    await addDevice(user.id, subSchema.parse(sub), z.string().max(400).parse(ua));
    return listDevices(user.id);
  });
}
export async function removePushDevice(id: string) {
  return guarded(null, async (user) => { await removeDevice(user.id, z.string().min(1).max(40).parse(id)); return listDevices(user.id); });
}
/** Which kinds go to the phone and when the daily task reminders come (yours, or the owner for a teammate). */
export async function savePushSettings(input: unknown, forId?: string) {
  return guarded(null, async (user) => { const id = await whose(user, forId); return savePushPrefs(id, pushPrefsSchema.parse(input), user.id); });
}
/** Sends a test notification to your own devices. */
export async function testPush() {
  return guarded(null, async (user) => {
    const n = await pushTo(user.id, { title: "HQ test", body: "Phone notifications are working.", url: "/settings", tag: "test" });
    if (!n) throw new UserError("No device got it. Turn notifications on for this device first.");
    return n;
  });
}
