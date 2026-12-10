// Link referrals (owner request 2026-12-10): suggest which contact a typed "Referred by" name means. Pure, tested in
// referrals.test.ts.

const tokens = (name: string) => name.toLowerCase().replace(/&|\band\b|\+/g, " ").replace(/[^a-z0-9' ]/g, " ").replace(/'/g, "").split(/\s+/).filter(Boolean);

/** How well a contact's name matches the typed name (0 = not at all). */
export function matchScore(typed: string, contact: string): number {
  const t = tokens(typed), c = tokens(contact);
  if (!t.length || !c.length) return 0;
  if (t.join(" ") === c.join(" ")) return 100; // same name
  const ts = new Set(t), cs = new Set(c);
  const tInC = t.every((x) => cs.has(x)), cInT = c.every((x) => ts.has(x));
  if (tInC && cInT) return 90; // "Megan & Devin Morris" = "Devin & Megan Morris"
  if (tInC && t.length >= 2) return 70; // "AJ Gimme" is in "AJ & Sarah Gimme"
  if (cInT && c.length >= 2) return 60; // "Lane O'Donnell" is in "Lane O'Donnell & Sam Chute"
  return 0;
}

export type Candidate = { id: string; name: string };
/** The best matches, best first (up to 5). `suggested` is set when one clearly wins. */
export function suggest(typed: string, people: Candidate[], selfId?: string): { matches: (Candidate & { score: number })[]; suggested: Candidate | null } {
  const matches = people.filter((p) => p.id !== selfId).map((p) => ({ ...p, score: matchScore(typed, p.name) })).filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 5);
  const [a, b] = matches;
  return { matches, suggested: a && (!b || b.score < a.score) ? { id: a.id, name: a.name } : null };
}
