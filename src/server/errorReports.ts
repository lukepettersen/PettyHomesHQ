import { db } from "@/server/db";
import { cleanPage, deviceOf, KEEP_DAYS, scrub, type ClientReport, type Report } from "@/lib/errorReports";

// Admin → Problems (owner request 2026-12-06). Records error screens, server errors and server starts, plus a
// once-a-minute heartbeat (time, memory, version) so a restart can say how long HQ was down and how much memory it used.
const HEARTBEAT = "health.heartbeat";
type Beat = { at: number; rssMb: number; deploy: string | null };
const deployId = () => process.env.RAILWAY_DEPLOYMENT_ID || process.env.RAILWAY_GIT_COMMIT_SHA || null;
const rssMb = () => Math.round(process.memoryUsage().rss / 1048576);
const g = globalThis as unknown as { __hqErrCount?: { hour: number; n: number } };

/** At most 200 server errors an hour, so a loop can't fill the table. */
function underLimit(): boolean {
  const hour = Math.floor(Date.now() / 3600_000);
  if (g.__hqErrCount?.hour !== hour) g.__hqErrCount = { hour, n: 0 };
  return ++g.__hqErrCount.n <= 200;
}

/** From the minute timer: "still alive", with memory in use. Also clears reports older than 30 days. */
export async function heartbeat(): Promise<number> {
  const beat: Beat = { at: Date.now(), rssMb: rssMb(), deploy: deployId() };
  await db.appSetting.upsert({ where: { key: HEARTBEAT }, create: { key: HEARTBEAT, value: beat }, update: { value: beat } });
  await db.errorReport.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 86400_000) } } });
  return 1;
}

/** When the server starts: was it an update (new version) or a restart on its own, and how long was it down? */
export async function recordStart(): Promise<void> {
  const row = await db.appSetting.findUnique({ where: { key: HEARTBEAT } });
  const prev = row?.value as Beat | undefined;
  if (!prev?.at) return; // first start with this feature: nothing to compare with
  const deploy = deployId();
  await db.errorReport.create({
    data: {
      kind: "start", deploy, prevDeploy: prev.deploy ?? null, memoryMb: rssMb(), lastMemoryMb: prev.rssMb ?? null,
      // The last heartbeat can be up to a minute before the server stopped; count the rest as down time.
      downSec: Math.max(0, Math.round((Date.now() - prev.at) / 1000) - 30),
    },
  });
  await db.appSetting.update({ where: { key: HEARTBEAT }, data: { value: { at: Date.now(), rssMb: rssMb(), deploy } } });
}

/** An error while the server built a page or ran an action (from Next's onRequestError). */
export async function recordServerError(err: unknown, path: string): Promise<void> {
  const e = err as { name?: string; message?: string; digest?: string } | null;
  if (!e || String(e.digest ?? "").startsWith("NEXT_") || !underLimit()) return; // redirects / not found aren't errors
  await db.errorReport.create({
    data: { kind: "server", page: cleanPage(path), name: scrub(e.name, 80) || null, message: scrub(e.message) || null, digest: e.digest ? String(e.digest).slice(0, 80) : null, memoryMb: rssMb(), deploy: deployId() },
  });
}

/** An error screen someone saw. At most 30 an hour per person. */
export async function recordClientReport(userId: string, r: ClientReport, userAgent: string | null): Promise<boolean> {
  const recent = await db.errorReport.count({ where: { kind: "page", userId, createdAt: { gte: new Date(Date.now() - 3600_000) } } });
  if (recent >= 30) return false;
  // The browser's clock can be off; trust it only within a day, so a report saved offline keeps roughly the right time.
  const at = Math.abs(Date.now() - r.at) < 86400_000 ? new Date(r.at) : new Date();
  await db.errorReport.create({
    data: {
      kind: "page", userId, createdAt: at, page: cleanPage(r.page), name: scrub(r.name, 80) || null, message: scrub(r.message) || null,
      digest: r.digest?.slice(0, 80) || null, online: r.online ?? null, autoReloaded: !!r.autoReloaded, device: deviceOf(userAgent), memoryMb: rssMb(), deploy: deployId(),
    },
  });
  return true;
}

/** Reports for the Problems page, newest first, with each person's name. Owner check is the caller's. */
export async function loadReports(days: number): Promise<Report[]> {
  const rows = await db.errorReport.findMany({ where: { createdAt: { gte: new Date(Date.now() - days * 86400_000) } }, orderBy: { createdAt: "desc" }, take: 1000 });
  const ids = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const name = new Map(users.map((u) => [u.id, u.name.split(" ")[0]]));
  return rows.map((r) => ({
    id: r.id, at: r.createdAt, kind: r.kind, who: r.userId ? name.get(r.userId) ?? "Someone" : null, page: r.page, name: r.name, message: r.message, digest: r.digest,
    online: r.online, autoReloaded: r.autoReloaded, device: r.device, deploy: r.deploy, prevDeploy: r.prevDeploy, downSec: r.downSec, lastMemoryMb: r.lastMemoryMb, memoryMb: r.memoryMb,
  }));
}
