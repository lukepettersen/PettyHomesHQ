// Custom task repeats (owner request 2026-12-16: "any day of the month or any specific day or weekday"). Stored in
// Task.repeat next to the simple ones (DAILY, WEEKLY, ...) as a short code starting "C:". Pure, tested in repeat.test.ts.
//   C:day:3              every 3 days
//   C:week:1:1,3,5       every week on Mon, Wed, Fri (0 = Sun … 6 = Sat)
//   C:month:1:d15        every month on the 15th (d-1 = the last day)
//   C:month:2:w2-2       every 2 months on the 2nd Tuesday (w-1-5 = the last Friday)
//   C:year:1             every year on the due date

export type Unit = "day" | "week" | "month" | "year";
export type Rule =
  | { unit: "day"; every: number }
  | { unit: "year"; every: number }
  | { unit: "week"; every: number; days: number[] }
  | { unit: "month"; every: number; on: { day: number } | { nth: number; dow: number } };

const DAY = 86400000;
const toMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dowOf = (iso: string) => new Date(toMs(iso)).getUTCDay();
const addDays = (iso: string, n: number) => fromMs(toMs(iso) + n * DAY);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m is 0-based

export const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DOW_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const ordinal = (n: number) => n === -1 ? "last" : `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const MAX_EVERY = 99;

export function parseRule(code: string | null | undefined): Rule | null {
  if (!code?.startsWith("C:")) return null;
  const [, unit, everyS, detail = ""] = code.split(":");
  const every = Number(everyS);
  if (!Number.isInteger(every) || every < 1 || every > MAX_EVERY) return null;
  if (unit === "day" || unit === "year") return { unit, every };
  if (unit === "week") {
    const days = detail ? [...new Set(detail.split(",").map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [];
    return { unit, every, days };
  }
  if (unit === "month") {
    let m = detail.match(/^d(-1|[1-9]|[12]\d|3[01])$/);
    if (m) return { unit, every, on: { day: Number(m[1]) } };
    m = detail.match(/^w(-1|[1-5])-([0-6])$/);
    if (m) return { unit, every, on: { nth: Number(m[1]), dow: Number(m[2]) } };
  }
  return null;
}

export function ruleCode(r: Rule): string {
  if (r.unit === "day" || r.unit === "year") return `C:${r.unit}:${r.every}`;
  if (r.unit === "week") return `C:week:${r.every}:${[...r.days].sort().join(",")}`;
  return `C:month:${r.every}:${"day" in r.on ? `d${r.on.day}` : `w${r.on.nth}-${r.on.dow}`}`;
}

/** The day in month (y, m 0-based) the rule lands on, or null when there isn't one (a 5th Tuesday). */
function dayIn(y: number, m: number, on: { day: number } | { nth: number; dow: number }): number | null {
  const last = lastDay(y, m);
  if ("day" in on) return on.day === -1 ? last : Math.min(on.day, last);
  if (on.nth === -1) { const lastDow = new Date(Date.UTC(y, m, last)).getUTCDay(); return last - ((lastDow - on.dow + 7) % 7); }
  const firstDow = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const d = 1 + ((on.dow - firstDow + 7) % 7) + (on.nth - 1) * 7;
  return d <= last ? d : null;
}

/** The next date after `iso` that the rule lands on. */
export function nextByRule(iso: string, r: Rule): string {
  if (r.unit === "day") return addDays(iso, r.every);
  if (r.unit === "year") {
    const y = +iso.slice(0, 4) + r.every, m = +iso.slice(5, 7) - 1;
    return fromMs(Date.UTC(y, m, Math.min(+iso.slice(8, 10), lastDay(y, m))));
  }
  if (r.unit === "week") {
    if (!r.days.length) return addDays(iso, 7 * r.every);
    const dow = dowOf(iso);
    const later = r.days.find((d) => d > dow);
    if (later !== undefined) return addDays(iso, later - dow); // later this week
    const weekStart = addDays(iso, -dow);
    return addDays(weekStart, 7 * r.every + r.days[0]);
  }
  // Month: this month if the day is still ahead, else `every` months on (skipping months without that day).
  let y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1;
  const here = dayIn(y, m, r.on);
  if (here !== null && fromMs(Date.UTC(y, m, here)) > iso) return fromMs(Date.UTC(y, m, here));
  for (let i = 0; i < 60; i++) {
    m += r.every; y += Math.floor(m / 12); m %= 12;
    const d = dayIn(y, m, r.on);
    if (d !== null) return fromMs(Date.UTC(y, m, d));
  }
  return addDays(iso, 30);
}

/** Does `iso` fit the rule's pattern (the right weekday or day of the month)? Day and year rules fit any date. */
export function fits(iso: string, r: Rule): boolean {
  if (r.unit === "week") return !r.days.length || r.days.includes(dowOf(iso));
  if (r.unit === "month") return dayIn(+iso.slice(0, 4), +iso.slice(5, 7) - 1, r.on) === +iso.slice(8, 10);
  return true;
}
/** The first date on or after `iso` that fits: where the due date moves when a pattern is picked. */
export const firstFit = (iso: string, r: Rule) => fits(iso, r) ? iso : nextByRule(iso, r);

const plural = (n: number, w: string) => n === 1 ? w : `${n} ${w}s`;
export function ruleLabel(r: Rule): string {
  if (r.unit === "day") return r.every === 1 ? "Daily" : `Every ${r.every} days`;
  if (r.unit === "year") return r.every === 1 ? "Yearly" : `Every ${r.every} years`;
  if (r.unit === "week") {
    const days = r.days.join(",") === "1,2,3,4,5" ? "weekday" : r.days.map((d) => DOW_SHORT[d]).join(", ");
    const head = r.every === 1 ? "Every week" : `Every ${plural(r.every, "week")}`;
    return r.days.length ? (r.every === 1 ? `Every ${days}` : `${head} on ${days === "weekday" ? "weekdays" : days}`) : head;
  }
  const on = "day" in r.on ? (r.on.day === -1 ? "the last day" : `the ${ordinal(r.on.day)}`) : `the ${ordinal(r.on.nth)} ${DOW_SHORT[r.on.dow]}`;
  return `${r.every === 1 ? "Monthly" : `Every ${plural(r.every, "month")}`} on ${on}`;
}
