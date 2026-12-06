// Admin → Problems (owner request 2026-12-06): when someone hits an error screen, HQ records it and explains the
// likely cause in plain words, using what else happened around the same time (server restarts, updates, server errors).
import { z } from "zod";
import { isConnectionError, isStaleVersionError } from "@/lib/staleVersion";

export const KEEP_DAYS = 30;

/** What a browser sends when its error screen shows. Short and free of personal data (no page contents). */
export const clientReportSchema = z.object({
  at: z.number().int().positive(),
  page: z.string().max(300),
  name: z.string().max(80).optional(),
  message: z.string().max(2000).optional(),
  digest: z.string().max(80).optional(),
  online: z.boolean().optional(),
  autoReloaded: z.boolean().optional(),
});
export type ClientReport = z.infer<typeof clientReportSchema>;

/** Keep error text short and strip things that look like contact details (emails, phone numbers, long numbers). */
export function scrub(text: string | null | undefined, max = 300): string {
  const first = (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2).join(" · ");
  return first
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{8,}\d/g, "[number]")
    .slice(0, max);
}

/** Only the path: query strings can hold searches (names, phone numbers). */
export const cleanPage = (page: string) => (page.split(/[?#]/)[0] || "/").slice(0, 200);

/** "iPhone · Safari", "Mac · Chrome"… from the browser's user agent. */
export function deviceOf(ua: string | null | undefined): string {
  const s = ua ?? "";
  const os = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android" : /CrOS/.test(s) ? "Chromebook" : /Mac OS X|Macintosh/.test(s) ? "Mac" : /Windows/.test(s) ? "Windows" : "";
  const br = /Edg\//.test(s) ? "Edge" : /CriOS|Chrome\//.test(s) ? "Chrome" : /FxiOS|Firefox\//.test(s) ? "Firefox" : /Safari\//.test(s) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ") || "Unknown device";
}

export type Report = {
  id: string; at: Date; kind: string; who: string | null; page: string | null; name: string | null; message: string | null;
  digest: string | null; online: boolean | null; autoReloaded: boolean; device: string | null;
  deploy: string | null; prevDeploy: string | null; downSec: number | null; lastMemoryMb: number | null; memoryMb: number | null;
};

export type Cause = "update" | "restart" | "outdated" | "connection" | "offline" | "serverBug" | "pageBug";
export type Explained = { cause: Cause; title: string; why: string; fix: string };

export const CAUSE_LABEL: Record<Cause, string> = {
  update: "HQ was updated",
  restart: "HQ restarted on its own",
  outdated: "Page out of date after an update",
  connection: "Connection dropped",
  offline: "No internet on their device",
  serverBug: "Error on HQ's server",
  pageBug: "Error in the page",
};

const NEAR = 3 * 60_000;
/** "Connection dropped" → "connection dropped", but "HQ" stays capitalized. */
export const lower = (label: string) => (label.startsWith("HQ") ? label : label[0].toLowerCase() + label.slice(1));
const mins = (sec: number) => (sec < 90 ? `${Math.max(1, Math.round(sec))} seconds` : `${Math.round(sec / 60)} minutes`);

/** The server start closest in time to a report (within 3 minutes), if any. */
export function nearestStart(r: Report, all: Report[]): Report | undefined {
  const t = r.at.getTime();
  return all.filter((o) => o.kind === "start" && Math.abs(o.at.getTime() - t) <= NEAR).sort((a, b) => Math.abs(a.at.getTime() - t) - Math.abs(b.at.getTime() - t))[0];
}

/** The likely cause of one report, using the other reports (restarts, server errors) around it. */
export function explain(r: Report, all: Report[]): Explained {
  if (r.kind === "start") {
    const down = r.downSec != null && r.downSec > 90 ? ` HQ was unreachable for about ${mins(r.downSec)}.` : "";
    const mem = r.lastMemoryMb ? ` It was using ${r.lastMemoryMb} MB of memory a minute before.` : "";
    if (r.deploy && r.prevDeploy && r.deploy !== r.prevDeploy) {
      return { cause: "update", title: CAUSE_LABEL.update, why: `A new version went live, so the server restarted.${down}`, fix: "Nothing to do. Open pages reload themselves." };
    }
    return {
      cause: "restart", title: CAUSE_LABEL.restart,
      why: `The server restarted without an update.${down}${mem} Usually this means it ran out of memory or Railway moved it.`,
      fix: "If this happens more than once in a while, ask Claude to look at HQ's memory use. Railway → HQ service → Metrics shows memory.",
    };
  }
  if (r.kind === "server") {
    return { cause: "serverBug", title: CAUSE_LABEL.serverBug, why: r.message ? `The server hit an error: ${r.message}` : "The server hit an error.", fix: "A bug in HQ. Send this to Claude to fix." };
  }
  const t = r.at.getTime();
  const restart = nearestStart(r, all);
  const serverErr = r.digest ? all.find((o) => o.kind === "server" && o.digest === r.digest) : undefined;
  if (serverErr) {
    return { cause: "serverBug", title: CAUSE_LABEL.serverBug, why: `The page asked the server for something and the server failed: ${serverErr.message ?? "no details"}`, fix: "A bug in HQ. Send this to Claude to fix." };
  }
  const err = { name: r.name ?? undefined, message: r.message ?? undefined };
  if (isConnectionError(err) || (!r.message && restart)) {
    if (restart) {
      const what = explain(restart, all);
      return { cause: what.cause, title: what.title, why: `${what.why} Their page was loading at that moment, so the connection was cut.`, fix: what.fix };
    }
    if (r.online === false) return { cause: "offline", title: CAUSE_LABEL.offline, why: "Their device said it had no internet when this happened.", fix: "Nothing wrong with HQ. Check their Wi-Fi or signal." };
    return {
      cause: "connection", title: CAUSE_LABEL.connection,
      why: "The connection between their device and HQ dropped while a page was loading, and HQ's server didn't restart then. Usually a weak phone signal or a Wi-Fi switch.",
      fix: "Nothing wrong with HQ. If it happens to one person a lot, it's their connection (or their phone putting the browser to sleep).",
    };
  }
  if (isStaleVersionError(err)) {
    return { cause: "outdated", title: CAUSE_LABEL.outdated, why: "Their HQ tab was opened before an update, so it asked for page files that no longer exist.", fix: "Nothing to do. The page reloads itself." };
  }
  return { cause: "pageBug", title: CAUSE_LABEL.pageBug, why: r.message ? `The page's code failed: ${r.message}` : "The page's code failed with no message.", fix: "A bug in HQ. Send this to Claude to fix." };
}

export type Summary = { total: number; byCause: { cause: Cause; label: string; n: number }[]; byPerson: { who: string; n: number }[]; headline: string };

/** The big picture over the reports shown: what's causing most of the trouble, in one sentence. */
export function summarize(all: Report[]): Summary {
  const problems = all.filter((r) => r.kind !== "start" || explain(r, all).cause === "restart");
  const causes = new Map<Cause, number>(), people = new Map<string, number>();
  for (const r of problems) {
    const c = explain(r, all).cause;
    // An error screen caused by a restart is already counted with that restart.
    const fromRestart = r.kind === "page" && (c === "restart" || c === "update") && nearestStart(r, all);
    if (!fromRestart) causes.set(c, (causes.get(c) ?? 0) + 1);
    if (r.kind === "page") people.set(r.who ?? "Someone", (people.get(r.who ?? "Someone") ?? 0) + 1);
  }
  const byCause = [...causes].map(([cause, n]) => ({ cause, label: CAUSE_LABEL[cause], n })).sort((a, b) => b.n - a.n);
  const byPerson = [...people].map(([who, n]) => ({ who, n })).sort((a, b) => b.n - a.n);
  const pages = problems.filter((r) => r.kind === "page");
  let headline = "No problems. 🎉";
  if (problems.length && byCause.length) {
    const top = byCause[0];
    const one = byPerson.length === 1 || (byPerson[0] && pages.length && byPerson[0].n / pages.length >= 0.8) ? byPerson[0]?.who : null;
    headline =
      top.cause === "connection" || top.cause === "offline" ? `Mostly dropped connections${one ? `, almost all for ${one}` : ""}: their device lost touch with HQ, not an HQ problem.`
      : top.cause === "restart" ? `HQ's server restarted on its own ${top.n === 1 ? "once" : `${top.n} times`}. That's worth a look: likely memory.`
      : top.cause === "update" ? "Mostly HQ updates: pages left open needed a reload."
      : top.cause === "outdated" ? "Mostly pages left open across an update. They reload themselves now."
      : `Mostly ${lower(top.label)}: a bug to fix. Send the details to Claude.`;
  }
  return { total: problems.length, byCause, byPerson, headline };
}
