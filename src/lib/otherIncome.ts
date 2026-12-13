// Other income on the Sales tab (owner request 2026-12-12; SPEC.md §7.6): money that isn't a sale's commission
// (revenue share, ARG checks, retainers, misc, insurance), entered by year in columns like the owner's yearly sheet.
// Summary adds it to Commission for "Total income", so HQ's yearly totals match the sheet's TOTAL column.

export type OtherIncome = { kinds: string[]; rows: { year: number; amounts: Record<string, number> }[] };
export const EMPTY_OTHER: OtherIncome = { kinds: [], rows: [] };

const MAX_KINDS = 30;
const okYear = (y: unknown): y is number => typeof y === "number" && Number.isInteger(y) && y >= 1990 && y <= 2100;
const money = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;

/** Tidies a saved or edited table: unique trimmed column names, one row per year (newest first), amounts only for
 *  known columns, zero amounts dropped, empty years dropped. */
export function cleanOther(v: unknown): OtherIncome {
  const o = (v && typeof v === "object" ? v : {}) as Partial<OtherIncome>;
  const kinds: string[] = [];
  for (const k of Array.isArray(o.kinds) ? o.kinds : []) {
    const t = typeof k === "string" ? k.trim().slice(0, 60) : "";
    if (t && !kinds.some((x) => x.toLowerCase() === t.toLowerCase()) && kinds.length < MAX_KINDS) kinds.push(t);
  }
  const byYear = new Map<number, Record<string, number>>();
  for (const r of Array.isArray(o.rows) ? o.rows : []) {
    if (!r || !okYear(r.year)) continue;
    const amounts = byYear.get(r.year) ?? {};
    for (const k of kinds) { const n = money(r.amounts?.[k]); if (n) amounts[k] = n; }
    byYear.set(r.year, amounts);
  }
  const rows = [...byYear].filter(([, a]) => Object.keys(a).length).sort(([a], [b]) => b - a).map(([year, amounts]) => ({ year, amounts }));
  return { kinds, rows };
}

/** Other income per year (all columns added). */
export function otherByYear(o: OtherIncome): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of o.rows) m.set(r.year, money(Object.values(r.amounts).reduce((s, n) => s + n, 0)));
  return m;
}

/** "$1,185.78", "(1,000)", "$ -" and blank all read as money; "-" and blank are 0. */
export function parseMoney(s: string): number | null {
  const t = s.trim().replace(/[$,\s]/g, "");
  if (!t || /^-+$/.test(t)) return 0;
  const neg = /^\(.*\)$/.test(t);
  const n = Number(t.replace(/[()]/g, ""));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** Columns a pasted sheet has that HQ already counts or adds up itself. */
const SKIP = /^(commission|total|year|career)$/i;

/**
 * Reads rows copied from the owner's Google Sheet (tab-separated). The heading row is the one whose first cell is
 * "YEAR"; a heading used twice gets the text above it (e.g. "eXp Misc (EOY NUMBERS)") so both columns stay. Commission
 * and TOTAL are skipped (HQ has commission from the sales), as are rows whose first cell isn't a year (CAREER).
 */
export function parseOtherPaste(text: string): { other: OtherIncome; skipped: string[] } | { error: string } {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.split("\t"));
  const h = lines.findIndex((c) => c[0]?.trim().toUpperCase() === "YEAR");
  if (h < 0) return { error: "Copy the heading row too (the row that starts with YEAR)." };
  const above = h > 0 ? lines[h - 1] : [];
  const heads = lines[h].map((c) => c.trim());
  const cols: { i: number; name: string }[] = [];
  const skipped: string[] = [];
  heads.forEach((name, i) => {
    if (i === 0 || !name) return;
    if (SKIP.test(name)) { if (!/^year$/i.test(name)) skipped.push(name); return; }
    const dup = heads.filter((x) => x.toLowerCase() === name.toLowerCase()).length > 1;
    const note = (above[i] ?? "").trim().replace(/^\(|\)$/g, "");
    let label = dup && heads.findIndex((x) => x.toLowerCase() === name.toLowerCase()) !== i ? `${name} (${note || "2"})` : name;
    while (cols.some((c) => c.name.toLowerCase() === label.toLowerCase())) label += " 2";
    cols.push({ i, name: label });
  });
  if (!cols.length) return { error: "No income columns found next to YEAR." };
  const rows: OtherIncome["rows"] = [];
  for (const c of lines.slice(h + 1)) {
    const year = Number(c[0]?.trim());
    if (!okYear(year)) continue;
    const amounts: Record<string, number> = {};
    for (const col of cols) { const n = parseMoney(c[col.i] ?? ""); if (n) amounts[col.name] = n; }
    rows.push({ year, amounts });
  }
  if (!rows.length) return { error: "No year rows found under the heading." };
  return { other: cleanOther({ kinds: cols.map((c) => c.name), rows }), skipped };
}
