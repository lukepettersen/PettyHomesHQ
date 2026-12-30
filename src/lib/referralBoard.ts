// Sales → Referrals (owner request 2026-12-30): everyone who has referred the owner business, most first, with who
// they referred and the deals that came from it. Pure, tested in referralBoard.test.ts. Owner only (Sales tab).

export type RefPerson = { id: string; name: string; referredBy: string | null; referrer: { id: string; name: string } | null };
export type RefSale = { status: string; closeDate: string | null; referredFrom: string; people: { id: string }[]; price: number; gross: number; net: number };
export type ReferrerRow = {
  key: string; name: string; personId: string | null; // personId null = a typed name not linked to a contact
  referred: { id: string; name: string }[];
  closed: number; pending: number; volume: number; gross: number; net: number; lastClose: string | null;
};

const NOT_A_NAME = /^(none|n\/a|na|-|no|self|sphere|zillow|online|website|other)$/i;
const textKey = (s: string) => `t:${s.trim().toLowerCase().replace(/\s+/g, " ")}`;

export function referrerBoard(people: RefPerson[], sales: RefSale[]): ReferrerRow[] {
  const rows = new Map<string, ReferrerRow>();
  const keyOfPerson = new Map<string, string>();
  const row = (key: string, name: string, personId: string | null) => {
    if (!rows.has(key)) rows.set(key, { key, name, personId, referred: [], closed: 0, pending: 0, volume: 0, gross: 0, net: 0, lastClose: null });
    return rows.get(key)!;
  };
  for (const p of people) {
    const typed = p.referredBy?.trim() ?? "";
    const r = p.referrer ? row(`p:${p.referrer.id}`, p.referrer.name, p.referrer.id) : typed && !NOT_A_NAME.test(typed) ? row(textKey(typed), typed, null) : null;
    if (!r || r.personId === p.id) continue;
    r.referred.push({ id: p.id, name: p.name });
    keyOfPerson.set(p.id, r.key);
  }
  for (const s of sales) {
    if (s.status !== "closed" && s.status !== "pending") continue;
    const keys = new Set(s.people.map((p) => keyOfPerson.get(p.id)).filter((k): k is string => !!k));
    const typed = s.referredFrom.trim();
    if (!keys.size && typed && !NOT_A_NAME.test(typed)) keys.add(row(textKey(typed), typed, null).key);
    for (const k of keys) {
      const r = rows.get(k)!;
      if (s.status === "pending") { r.pending++; continue; }
      r.closed++; r.volume += s.price; r.gross += s.gross; r.net += s.net;
      if (s.closeDate && (!r.lastClose || s.closeDate > r.lastClose)) r.lastClose = s.closeDate;
    }
  }
  return [...rows.values()]
    .map((r) => ({ ...r, referred: r.referred.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => b.closed - a.closed || b.referred.length - a.referred.length || b.volume - a.volume || a.name.localeCompare(b.name));
}
