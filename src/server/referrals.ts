import "server-only";
import { db } from "@/server/db";
import { suggest, type Candidate } from "@/lib/referrals";

// Admin → Link referrals (owner request 2026-12-10): contacts whose "Referred by" is typed text, with a suggested contact.
export const NOT_IN_HQ_KEY = "referrals.notInHq";

export async function loadNotInHq(): Promise<string[]> {
  const row = await db.appSetting.findUnique({ where: { key: NOT_IN_HQ_KEY } });
  return Array.isArray(row?.value) ? (row.value as unknown[]).filter((x): x is string => typeof x === "string") : [];
}

export type ReferralRow = { id: string; name: string; typed: string; matches: (Candidate & { score: number })[]; suggested: Candidate | null; notInHq: boolean };

export async function loadReferralReview(): Promise<ReferralRow[]> {
  const [todo, people, skipped] = await Promise.all([
    db.person.findMany({ where: { deletedAt: null, referredById: null, referredBy: { not: null } }, select: { id: true, name: true, referredBy: true }, orderBy: { name: "asc" } }),
    db.person.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    loadNotInHq(),
  ]);
  const skip = new Set(skipped);
  return todo.filter((p) => (p.referredBy ?? "").trim() && !/^none$/i.test(p.referredBy!.trim()))
    .map((p) => ({ id: p.id, name: p.name, typed: p.referredBy!.trim(), notInHq: skip.has(p.id), ...suggest(p.referredBy!, people, p.id) }))
    // Ready to link first, then ones with a few possible matches, then ones to search for.
    .sort((a, b) => Number(!a.suggested) - Number(!b.suggested) || Number(!a.matches.length) - Number(!b.matches.length));
}
