// What a Pipeline card shows under the name (owner request 2026-12-17): up to three things, in order: the next task
// (the default), the file's Deal notes, or the answer to any question on the buyer or seller file. Two money answers
// picked one after the other show as a range ("$500k-$550k"). Chosen per person, separately for buyers and sellers;
// AppSetting `pipeline.cardLine.<userId>`. Pure, unit tested in cardLine.test.ts.

export type CardLineChoice = "task" | "notes" | `q:${string}`;
export type CardLines = { buyer: CardLineChoice[]; listing: CardLineChoice[] };
export const MAX_PICKS = 3;
export const DEFAULT_LINES: CardLines = { buyer: ["task"], listing: ["task"] };

/** Questions never offered for a card (money that only some people may see). */
const HIDDEN = /^(commission|bac)$/i;

export const validChoice = (v: unknown): v is CardLineChoice =>
  v === "task" || v === "notes" || (typeof v === "string" && /^q:[\w-]{1,60}$/.test(v) && !HIDDEN.test(v.slice(2)));

/** One side's picks: valid, no repeats, at most three; nothing picked means the next task. A single pick saved
 *  before picks became a list still works. */
export function cleanPicks(raw: unknown): CardLineChoice[] {
  const list = (Array.isArray(raw) ? raw : [raw]).filter(validChoice);
  const out = [...new Set(list)].slice(0, MAX_PICKS);
  return out.length ? out : ["task"];
}
export function cleanCardLines(raw: unknown): CardLines {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return { buyer: cleanPicks(o.buyer), listing: cleanPicks(o.listing) };
}

type Field = { key: string; label: string; type: string };
/** The picker's choices for one side: Next task, Deal notes, then each question on that side's file form (once). */
export function lineOptions(sections: { name: string; fields: Field[] }[]): { value: CardLineChoice; label: string; group?: string }[] {
  const seen = new Set<string>();
  const qs = sections.flatMap((s) => s.fields.filter((f) => f.type !== "client" && !HIDDEN.test(f.key) && !seen.has(f.key) && seen.add(f.key))
    .map((f) => ({ value: `q:${f.key}` as CardLineChoice, label: f.label, group: s.name })));
  return [{ value: "task", label: "Next task (with due date and who)" }, { value: "notes", label: "Deal notes" }, ...qs];
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** One answer as a short line: dates as "Jan 5", money with $ and commas, line breaks as " · ". */
export function answerText(value: string | undefined, type: string): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  if ((type === "date" || type === "date-na" || type === "datetime") && /^\d{4}-\d{2}-\d{2}/.test(v)) return `${MON[+v.slice(5, 7) - 1]} ${+v.slice(8, 10)}, ${v.slice(0, 4)}`;
  if (type === "money" && /^\d+(\.\d+)?$/.test(v)) return `$${Math.round(+v).toLocaleString("en-US")}`;
  if (type === "yesno") return v === "yes" ? "Yes" : v === "no" ? "No" : v;
  return v.replace(/\s*\n+\s*/g, " · ");
}

/** A price typed any common way ("500000", "$500,000", "500k", "$1.2M") as a number; null when it isn't one. */
const moneyOf = (v: string | undefined) => {
  const m = (v ?? "").trim().replace(/[$,\s]/g, "").match(/^(\d+(?:\.\d+)?)([km])?$/i);
  return m ? Number(m[1]) * (m[2]?.toLowerCase() === "m" ? 1e6 : m[2] ? 1e3 : 1) : null;
};
/** Money questions, and text answers written like a price ("$500k"), can pair up into a range. */
const looksLikeMoney = (v: string | undefined, type: string) => type === "money" || (type === "text" && /^\s*\$/.test(v ?? "") && moneyOf(v) !== null);
const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")}M` : n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${Math.round(n)}`);

/** The line under the name for the picks other than the next task: each answer, " · " between them; two money answers
 *  next to each other show as a range ("$500k–$550k", or one amount if only one is filled in). "" when all are blank. */
export function cardLineText(picks: CardLineChoice[], file: { notes: string; info: Record<string, string> }, fieldType: (key: string) => string): string {
  const items = picks.filter((c) => c !== "task").map((c) => {
    if (c === "notes") return { text: answerText(file.notes, "text"), money: null as number | null, isMoney: false };
    const k = c.slice(2), type = fieldType(k);
    const isMoney = looksLikeMoney(file.info[k], type);
    return { text: answerText(file.info[k], type), money: isMoney ? moneyOf(file.info[k]) : null, isMoney };
  });
  const parts: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i], b = items[i + 1];
    if (a.isMoney && b?.isMoney) {
      const lo = a.money, hi = b.money;
      const range = lo !== null && hi !== null ? (lo === hi ? short(lo) : `${short(lo)}–${short(hi)}`) : lo !== null ? short(lo) : hi !== null ? short(hi) : "";
      if (range) parts.push(range);
      i++;
    } else if (a.text) parts.push(a.text);
  }
  return parts.join(" · ");
}
