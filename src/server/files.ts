import "server-only";
import { cleanCardLines, type CardLines } from "@/lib/cardLine";
import { db } from "@/server/db";
import { hasPermission } from "@/server/permissions";
import type { SessionUser } from "@/server/auth";
import { isoFromDate, todayCentral } from "@/lib/normalize";
import { defaultFileForm, toFileView, type FileKind, type FileSection, type FileView } from "@/lib/files";
import { toPaView, ucColumn, type PaView } from "@/lib/pa";
import { LIVE_STEPS } from "@/server/tasks";

export type StatusRow = { id: string; kind: string; name: string; untilDate: string | null };

export async function loadStatuses(): Promise<Record<"buyer" | "listing" | "uc", StatusRow[]>> {
  const rows = await db.pipelineStatus.findMany({ orderBy: [{ kind: "asc" }, { position: "asc" }] });
  const by = (k: string) => rows.filter((r) => r.kind === k).map(({ id, kind, name, untilDate }) => ({ id, kind, name, untilDate }));
  return { buyer: by("buyer"), listing: by("listing"), uc: by("uc") };
}

/** Commission and BAC are only read from the database for users with "See commissions". */
function fileInclude(user: SessionUser) {
  return { person: { select: { name: true } }, status: { select: { name: true } }, commission: hasPermission(user.permissions, "seeCommissions") } as const;
}

export async function loadPersonFiles(personId: string, user: SessionUser): Promise<FileView[]> {
  // Commission % and BAC show on the contact page's deal forms for the whole team (owner 2026-12-22).
  const files = await db.clientFile.findMany({ where: { personId, deletedAt: null }, include: { ...fileInclude(user), commission: true }, orderBy: [{ closedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] });
  return files.map((f) => toFileView(f, true));
}

type Next = { nextTask: { title: string; due: string | null } | null; overdue: number; assignees: string[] };
export type PipelineCard = FileView & Next;
export type ContractCard = PaView & Next & { personId: string; personName: string; columnId: string | null };

/** The Pipeline board: active files without a contract, active contracts by Under Contract column, and closings this year. */
export async function loadPipeline(user: SessionUser): Promise<{ files: PipelineCard[]; contracts: ContractCard[]; closed: ContractCard[] }> {
  const today = todayCentral(), todayIso = isoFromDate(today);
  const can = hasPermission(user.permissions, "seeCommissions");
  const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  const [files, pas, ucCols] = await Promise.all([
    db.clientFile.findMany({ where: { deletedAt: null, closedAt: null, person: { deletedAt: null } }, include: fileInclude(user), orderBy: { statusSince: "asc" } }),
    db.purchaseAgreement.findMany({
      where: { deletedAt: null, file: { deletedAt: null, person: { deletedAt: null } }, OR: [{ state: "active" }, { state: "closed", endedOn: { gte: yearStart } }] },
      include: { commission: can, file: { select: { personId: true, person: { select: { name: true } } } } },
      orderBy: [{ endedOn: "desc" }, { closing: "asc" }],
    }),
    db.pipelineStatus.findMany({ where: { kind: "uc" }, orderBy: { position: "asc" } }),
  ]);
  const personIds = [...new Set([...files.map((f) => f.personId), ...pas.map((p) => p.file.personId)])];
  const tasks = await db.task.findMany({
    where: { personId: { in: personIds }, completedAt: null, deletedAt: null, ...LIVE_STEPS },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { priority: "desc" }],
    include: { assignee: { select: { name: true } } },
  });
  const next = (personId: string): Next => {
    const mine = tasks.filter((t) => t.personId === personId), n = mine[0];
    return {
      nextTask: n ? { title: n.title, due: n.dueDate ? isoFromDate(n.dueDate) : null } : null,
      overdue: mine.filter((t) => t.dueDate && t.dueDate < today).length,
      assignees: [...new Set(mine.map((t) => t.assignee?.name).filter((x): x is string => !!x))],
    };
  };
  const underContract = new Set(pas.filter((p) => p.state === "active").map((p) => p.fileId));
  const card = (p: (typeof pas)[number]): ContractCard => {
    const v = toPaView(p, can);
    return { ...v, ...next(p.file.personId), personId: p.file.personId, personName: p.file.person.name, columnId: p.state === "active" ? ucColumn(ucCols, v, todayIso)?.id ?? null : null };
  };
  return {
    files: files.filter((f) => !underContract.has(f.id)).map((f) => ({ ...toFileView(f, can), ...next(f.personId) })),
    contracts: pas.filter((p) => p.state === "active").map(card),
    closed: pas.filter((p) => p.state === "closed").map(card),
  };
}

/** The buyer or listing form from Admin, or the starting one if it was never saved. */
export async function loadFileForm(kind: FileKind): Promise<FileSection[]> {
  const row = await db.fileFormDef.findUnique({ where: { kind } });
  if (Array.isArray(row?.sections)) return row.sections as unknown as FileSection[];
  return defaultFileForm(kind, await db.pipelineStatus.findMany({ where: { kind }, orderBy: { position: "asc" } }));
}

/** What each person's Pipeline cards show on their bottom line (owner request 2026-12-17; src/lib/cardLine.ts). */
export async function loadCardLines(userId: string): Promise<CardLines> {
  const row = await db.appSetting.findUnique({ where: { key: `pipeline.cardLine.${userId}` } });
  return cleanCardLines(row?.value);
}
export async function saveCardLines(userId: string, lines: CardLines) {
  const value = cleanCardLines(lines);
  await db.appSetting.upsert({ where: { key: `pipeline.cardLine.${userId}` }, update: { value }, create: { key: `pipeline.cardLine.${userId}`, value } });
}

/** The Pipeline ticker (owner request 2026-11-24): which stages a person wants counted across the top, as
 *  "buyer:<statusId>" / "listing:<statusId>" / "uc:<statusId>". AppSetting `pipeline.ticker.<userId>`. */
export async function loadTicker(userId: string): Promise<string[]> {
  const row = await db.appSetting.findUnique({ where: { key: `pipeline.ticker.${userId}` } });
  return Array.isArray(row?.value) ? (row!.value as unknown[]).filter((x): x is string => typeof x === "string" && /^(buyer|listing|uc):[\w-]{1,40}$/.test(x)).slice(0, 30) : [];
}
export async function saveTicker(userId: string, keys: string[]) {
  const valid = new Set((await db.pipelineStatus.findMany({ select: { id: true, kind: true } })).map((s) => `${s.kind}:${s.id}`));
  const value = [...new Set(keys)].filter((k) => valid.has(k)).slice(0, 30);
  await db.appSetting.upsert({ where: { key: `pipeline.ticker.${userId}` }, update: { value }, create: { key: `pipeline.ticker.${userId}`, value } });
}
