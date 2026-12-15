// Phone notifications (owner request 2026-12-15; SPEC.md §6.6b): HQ alerts on a phone's lock screen (or a computer's
// notification area), even when HQ is closed. Each person picks which kinds go to their phone and when the daily
// "tasks not done" reminder comes. Pure, tested in push.test.ts.

import { ALERT_DEFAULTS, ALERT_KINDS, alertHeading, alertKind, type AlertKind } from "@/lib/alerts";

export type PushKind = Exclude<AlertKind, "other"> | "alarm";
export type PushDays = "every" | "weekdays";
export type PushPrefs = { kinds: Record<PushKind, boolean>; taskTimes: string[]; days: PushDays };

/** What can go to the phone, in the order My settings lists them: task alarms first, then the same kinds as pop-ups. */
export const PUSH_KINDS: { key: PushKind; label: string; hint: string }[] = [
  { key: "alarm", label: "Task alarms", hint: "A task with a time comes due" },
  ...ALERT_KINDS.map((k) => ({ key: k.key as PushKind, label: k.label, hint: k.hint })),
];
export const PUSH_DEFAULTS: PushPrefs = {
  kinds: Object.fromEntries(PUSH_KINDS.map((k) => [k.key, k.key === "alarm" ? true : ALERT_DEFAULTS[k.key as AlertKind]])) as Record<PushKind, boolean>,
  taskTimes: ["12:00", "16:00"], // owner request 2026-12-15: "tasks that I have not finished each day at 12pm and at 4pm"
  days: "every",
};
export const pushKey = (userId: string) => `push.${userId}`;
export const MAX_TIMES = 6;

/** Reminder times in 15-minute steps, 6:00am to 10:00pm. */
export const PUSH_TIMES = Array.from({ length: 65 }, (_, i) => { const m = 6 * 60 + i * 15; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; });

/** "16:00" → "4:00pm" */
export function clock(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

export function cleanPushPrefs(v: unknown): PushPrefs {
  const src = (v && typeof v === "object" ? v : {}) as Partial<PushPrefs>;
  const kinds = { ...PUSH_DEFAULTS.kinds };
  for (const { key } of PUSH_KINDS) if (typeof src.kinds?.[key] === "boolean") kinds[key] = src.kinds[key];
  const taskTimes = Array.isArray(src.taskTimes) ? [...new Set(src.taskTimes.filter((t): t is string => typeof t === "string" && PUSH_TIMES.includes(t)))].sort().slice(0, MAX_TIMES) : PUSH_DEFAULTS.taskTimes;
  return { kinds, taskTimes, days: src.days === "weekdays" ? "weekdays" : "every" };
}

/** Which kind a bell item is, for the phone. */
export const pushKindOf = (n: { text: string; link: string | null }): PushKind | "other" => alertKind(n);
/** Whether a bell item goes to this person's phone. Kinds HQ adds later ("other") go unless every kind is off. */
export function wantsPush(n: { text: string; link: string | null }, prefs: PushPrefs): boolean {
  const k = pushKindOf(n);
  return k === "other" ? Object.values(prefs.kinds).some(Boolean) : prefs.kinds[k];
}

export type PushMessage = { title: string; body: string; url: string; tag?: string };
/** A bell item as a phone notification: its heading, the text, and where tapping it goes. */
export function bellPush(n: { id: string; text: string; link: string | null; personId: string | null }): PushMessage {
  const test = n.text.match(/^Test \([a-zA-Z]+\): /);
  return { title: alertHeading(n), body: (test ? n.text.slice(test[0].length) : n.text).slice(0, 240), url: n.link ?? (n.personId ? `/people/${n.personId}` : "/tasks"), tag: `n:${n.id}` };
}

/** Task alarm: "Call back Jen · 2:30pm". */
export function alarmPush(t: { id: string; title: string; time: string; personName: string | null }): PushMessage {
  return { title: `Task due ${clock(t.time)}`, body: t.personName ? `${t.title} · ${t.personName}` : t.title, url: `/tasks?task=${t.id}`, tag: `a:${t.id}` };
}

/** The daily reminder: "3 tasks not done" with the first few titles, overdue ones counted. */
export function tasksPush(tasks: { title: string; overdue: boolean }[], time: string): PushMessage | null {
  if (!tasks.length) return null;
  const late = tasks.filter((t) => t.overdue).length;
  const shown = tasks.slice(0, 3).map((t) => t.title).join(" · ");
  const more = tasks.length > 3 ? ` · +${tasks.length - 3} more` : "";
  return { title: `${tasks.length} task${tasks.length === 1 ? "" : "s"} not done${late ? ` (${late} overdue)` : ""}`, body: `${shown}${more}`, url: "/tasks", tag: `t:${time}` };
}

/**
 * Which reminder time to send now, or null. A time counts from the minute it comes until 15 minutes later (so a late
 * timer tick still sends it), once per day (`lastSent` is "<date> <time>" of the one sent last). Weekdays only skips
 * Saturday and Sunday.
 */
export function dueReminder(prefs: PushPrefs, today: string, nowHm: string, lastSent: string | null): string | null {
  if (prefs.days === "weekdays") { const d = new Date(`${today}T12:00:00Z`).getUTCDay(); if (d === 0 || d === 6) return null; }
  const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const now = toMin(nowHm);
  const t = [...prefs.taskTimes].reverse().find((x) => now >= toMin(x) && now < toMin(x) + 15);
  if (!t) return null;
  const key = `${today} ${t}`;
  return lastSent && lastSent >= key ? null : t;
}

/** A short name for a device from its browser's user agent: "iPhone", "Mac · Chrome". */
export function deviceLabel(ua: string): string {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Device";
  if (os === "iPhone" || os === "iPad") return os;
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${os} · ${browser}` : os;
}
