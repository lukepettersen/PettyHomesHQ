// What the bottom line of a Pipeline card shows (owner request 2026-12-17): the next task (the default), the file's
// Deal notes, or the answer to any question on the buyer or seller file. Chosen per person, separately for buyers and
// sellers; AppSetting `pipeline.cardLine.<userId>`. Pure, unit tested in cardLine.test.ts.

export type CardLineChoice = "task" | "notes" | `q:${string}`;
export type CardLines = { buyer: CardLineChoice; listing: CardLineChoice };
export const DEFAULT_LINES: CardLines = { buyer: "task", listing: "task" };

/** Questions never offered for a card (money that only some people may see). */
const HIDDEN = /^(commission|bac)$/i;

export const validChoice = (v: unknown): v is CardLineChoice =>
  v === "task" || v === "notes" || (typeof v === "string" && /^q:[\w-]{1,60}$/.test(v) && !HIDDEN.test(v.slice(2)));

export function cleanCardLines(raw: unknown): CardLines {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return { buyer: validChoice(o.buyer) ? o.buyer : "task", listing: validChoice(o.listing) ? o.listing : "task" };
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

/** What the card's bottom line says for a non-task choice; "" when it's blank. */
export function cardLineText(choice: CardLineChoice, file: { notes: string; info: Record<string, string> }, fieldType: (key: string) => string): string {
  if (choice === "notes") return answerText(file.notes, "text");
  if (choice.startsWith("q:")) { const k = choice.slice(2); return answerText(file.info[k], fieldType(k)); }
  return "";
}
