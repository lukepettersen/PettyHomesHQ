import { COMMISSION_TERMS_FOR_TEAM } from "@/server/permissions";
import "server-only";
import { db } from "@/server/db";
import { hasPermission } from "@/server/permissions";
import type { SessionUser } from "@/server/auth";
import { DEFAULT_FORMS, toPaView, type PaSection, type PaView, type Side } from "@/lib/pa";

export async function loadForm(side: Side): Promise<PaSection[]> {
  const row = await db.paForm.findUnique({ where: { side } });
  return Array.isArray(row?.sections) ? (row.sections as unknown as PaSection[]) : DEFAULT_FORMS[side];
}

export const paInclude = (_user: SessionUser) => ({ commission: COMMISSION_TERMS_FOR_TEAM, partners: { include: { person: { select: { id: true, name: true, emails: { select: { address: true }, orderBy: { position: "asc" as const }, take: 1 }, phones: { select: { number: true }, orderBy: { position: "asc" as const }, take: 1 } } } } } });

export async function loadPersonContracts(personId: string, user: SessionUser): Promise<PaView[]> {
  const rows = await db.purchaseAgreement.findMany({ where: { deletedAt: null, file: { personId, deletedAt: null } }, include: paInclude(user), orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ ...toPaView(r, true), showTotal: hasPermission(user.permissions, "seeCommissions") }));
}
