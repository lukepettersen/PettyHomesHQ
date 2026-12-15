import "server-only";
import webpush from "web-push";
import { db } from "@/server/db";
import { logActivity } from "@/server/activity";
import { seal, unseal } from "@/server/crypto";
import { LIVE_STEPS, scheduledStepIds } from "@/server/tasks";
import { isoFromDate, todayCentral } from "@/lib/normalize";
import { alarmPush, bellPush, cleanPushPrefs, deviceLabel, dueReminder, pushKey, tasksPush, wantsPush, type PushMessage, type PushPrefs } from "@/lib/push";

// Phone notifications (owner request 2026-12-15; SPEC.md §6.6b). Web Push: each phone or computer that turns them on in
// My settings is a PushDevice. HQ's own push keys are made once and kept in AppSetting `push.vapid` (private key
// encrypted), so nothing has to be set up in Railway. Sent by the minute timer: new bell items, task alarms, and the
// daily "tasks not done" reminders.

type Vapid = { publicKey: string; privateKey: string };
let cached: Vapid | null = null;
async function vapid(): Promise<Vapid> {
  if (cached) return cached;
  const row = await db.appSetting.findUnique({ where: { key: "push.vapid" } });
  const v = row?.value as { publicKey?: string; privateKey?: string } | undefined;
  if (v?.publicKey && v.privateKey) { cached = { publicKey: v.publicKey, privateKey: unseal(v.privateKey) }; return cached; }
  const keys = webpush.generateVAPIDKeys();
  // Two servers starting at once: the first one's keys win.
  await db.appSetting.upsert({ where: { key: "push.vapid" }, update: {}, create: { key: "push.vapid", value: { publicKey: keys.publicKey, privateKey: seal(keys.privateKey) } } });
  cached = null;
  return vapid();
}
export async function pushPublicKey(): Promise<string> { return (await vapid()).publicKey; }

const subject = () => { const u = process.env.NEXTAUTH_URL; return u && u.startsWith("https://") ? u : "https://pettyhomes.com"; };

export async function loadPushPrefs(userId: string): Promise<PushPrefs> {
  return cleanPushPrefs((await db.appSetting.findUnique({ where: { key: pushKey(userId) } }))?.value);
}
export async function savePushPrefs(userId: string, input: unknown, by = userId): Promise<PushPrefs> {
  const value = cleanPushPrefs(input);
  await db.appSetting.upsert({ where: { key: pushKey(userId) }, update: { value }, create: { key: pushKey(userId), value } });
  await logActivity(by, "update", "setting", pushKey(userId), `Changed ${by === userId ? "" : "a teammate's "}phone notifications: task reminders ${value.taskTimes.length ? value.taskTimes.join(", ") : "off"}${value.days === "weekdays" ? " (weekdays)" : ""}`);
  return value;
}

export async function listDevices(userId: string) {
  return db.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true, endpoint: true, label: true, createdAt: true, lastOkAt: true } });
}
export async function addDevice(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, ua: string) {
  const label = deviceLabel(ua);
  await db.pushDevice.upsert({ where: { endpoint: sub.endpoint }, update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, label }, create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, label } });
  await logActivity(userId, "create", "setting", "push", `Turned on phone notifications (${label})`);
}
export async function removeDevice(userId: string, id: string) {
  const d = await db.pushDevice.findFirst({ where: { id, userId } });
  if (!d) return;
  await db.pushDevice.delete({ where: { id } });
  await logActivity(userId, "delete", "setting", "push", `Turned off phone notifications (${d.label})`);
}

/** Sends to every device the person turned on. A device that's gone (app removed, permission taken back) is dropped. */
export async function pushTo(userId: string, msg: PushMessage): Promise<number> {
  const devices = await db.pushDevice.findMany({ where: { userId } });
  if (!devices.length) return 0;
  const v = await vapid();
  let sent = 0;
  for (const d of devices) {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(msg), { vapidDetails: { subject: subject(), publicKey: v.publicKey, privateKey: v.privateKey }, TTL: 3600, urgency: "high" });
      await db.pushDevice.update({ where: { id: d.id }, data: { lastOkAt: new Date() } });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.pushDevice.delete({ where: { id: d.id } }).catch(() => null);
      else console.error("Push:", d.label, code ?? (e instanceof Error ? e.name : "error"));
    }
  }
  return sent;
}

const centralHm = (now = new Date()) => now.toLocaleTimeString("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hour12: false });

/** Minute timer: new bell items, task alarms and daily task reminders, to the people who turned phone notifications on. */
export async function sendDuePushes(now = new Date()): Promise<number> {
  const users = [...new Set((await db.pushDevice.findMany({ select: { userId: true } })).map((d) => d.userId))];
  // Where the bell sweep is up to; the first run starts from now (nothing old is sent).
  const sweepRow = await db.appSetting.findUnique({ where: { key: "push.sweep" } });
  const since = typeof sweepRow?.value === "string" ? new Date(sweepRow.value) : now;
  let sent = 0;
  const items = users.length ? await db.notification.findMany({ where: { toId: { in: users }, createdAt: { gt: since } }, orderBy: { createdAt: "asc" }, take: 200 }) : [];
  const upTo = items.length ? items[items.length - 1].createdAt : (sweepRow ? since : now);
  await db.appSetting.upsert({ where: { key: "push.sweep" }, update: { value: (upTo > since ? upTo : since).toISOString() }, create: { key: "push.sweep", value: upTo.toISOString() } });
  const prefs = new Map<string, PushPrefs>();
  for (const u of users) prefs.set(u, await loadPushPrefs(u));
  for (const n of items) if (wantsPush(n, prefs.get(n.toId)!)) sent += await pushTo(n.toId, bellPush(n));

  if (!users.length) return sent;
  const today = todayCentral(now), todayIso = isoFromDate(today), hm = centralHm(now);
  const hidden = await scheduledStepIds();

  // Task alarms: today's timed tasks that came due in the last 10 minutes, once each.
  const alarmUsers = users.filter((u) => prefs.get(u)!.kinds.alarm);
  if (alarmUsers.length) {
    const memo = await db.appSetting.findUnique({ where: { key: "push.alarms" } });
    const m = memo?.value as { date?: string; ids?: string[] } | undefined;
    const done = new Set(m?.date === todayIso ? m.ids ?? [] : []);
    const back = centralHm(new Date(now.getTime() - 10 * 60000));
    const tasks = await db.task.findMany({
      where: { assigneeId: { in: alarmUsers }, dueDate: today, dueTime: { lte: hm, ...(back < hm ? { gte: back } : {}) }, completedAt: null, deletedAt: null, id: { notIn: hidden }, ...LIVE_STEPS, OR: [{ askState: null }, { askState: { notIn: ["pending", "asked"] } }] },
      include: { person: { select: { name: true } } },
    });
    const fresh = tasks.filter((t) => !done.has(t.id));
    for (const t of fresh) { done.add(t.id); sent += await pushTo(t.assigneeId!, alarmPush({ id: t.id, title: t.title, time: t.dueTime!, personName: t.person?.name ?? null })); }
    if (fresh.length || m?.date !== todayIso) await db.appSetting.upsert({ where: { key: "push.alarms" }, update: { value: { date: todayIso, ids: [...done] } }, create: { key: "push.alarms", value: { date: todayIso, ids: [...done] } } });
  }

  // Daily reminders: open tasks due today or earlier, assigned to them.
  for (const u of users) {
    const p = prefs.get(u)!;
    if (!p.taskTimes.length) continue;
    const lastKey = `push.sent.${u}`;
    const last = (await db.appSetting.findUnique({ where: { key: lastKey } }))?.value;
    const t = dueReminder(p, todayIso, hm, typeof last === "string" ? last : null);
    if (!t) continue;
    await db.appSetting.upsert({ where: { key: lastKey }, update: { value: `${todayIso} ${t}` }, create: { key: lastKey, value: `${todayIso} ${t}` } });
    const open = await db.task.findMany({
      where: { assigneeId: u, dueDate: { lte: today }, completedAt: null, deletedAt: null, id: { notIn: hidden }, AND: [{ OR: [{ personId: null }, { person: { deletedAt: null } }] }, ...LIVE_STEPS.AND] },
      orderBy: [{ dueDate: "asc" }, { priority: "desc" }, { dueTime: "asc" }], select: { title: true, dueDate: true }, take: 200,
    });
    const msg = tasksPush(open.map((x) => ({ title: x.title, overdue: x.dueDate! < today })), t);
    if (msg) sent += await pushTo(u, msg);
  }
  return sent;
}
