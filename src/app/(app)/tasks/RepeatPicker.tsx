"use client";

import { REPEATS } from "@/lib/tasks";
import { DOW_LONG, DOW_SHORT, firstFit, ordinal, parseRule, ruleCode, ruleLabel, type Rule, type Unit } from "@/lib/repeat";

// Repeat in the task window (owner request 2026-12-16): the usual choices, "Every weekday", and Custom… for any day of
// the month, the 2nd Tuesday, specific weekdays, or every N days/weeks/months/years. Picking a pattern moves the due
// date onto it (shown before Save).
const WEEKDAYS = "C:week:1:1,2,3,4,5";
const CUSTOM = "custom";
const small = "rounded-md border border-misty bg-paper px-2 py-1 text-sm";
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** A starting custom rule from the due date: monthly on that day. */
function starter(due: string): Rule {
  const day = due ? Number(due.slice(8, 10)) : 1;
  return { unit: "month", every: 1, on: { day } };
}

export function RepeatPicker({ value, due, today, field, onChange }: {
  value: string; due: string; today: string; field: string;
  onChange: (repeat: string, due: string) => void;
}) {
  const rule = parseRule(value);
  const custom = !!rule && value !== WEEKDAYS;
  const apply = (r: Rule) => { const code = ruleCode(r); onChange(code, firstFit(due || today, r)); };
  const pick = (v: string) => {
    if (v === CUSTOM) return apply(starter(due || today));
    const r = parseRule(v);
    if (r) return onChange(v, firstFit(due || today, r));
    onChange(v, due);
  };
  const dueDow = new Date(`${due || today}T12:00:00Z`).getUTCDay();
  const setUnit = (unit: Unit) => {
    const every = rule?.every ?? 1;
    if (unit === "week") apply({ unit, every, days: [dueDow] });
    else if (unit === "month") apply({ ...starter(due || today), every });
    else apply({ unit, every });
  };
  return (
    <>
      <select id="d-repeat" className={field} value={custom ? CUSTOM : value} onChange={(e) => pick(e.target.value)}>
        <option value="">Never</option>
        {REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        <option value={WEEKDAYS}>Every weekday (Mon–Fri)</option>
        <option value={CUSTOM}>{custom ? ruleLabel(rule) : "Custom…"}</option>
      </select>
      {custom && rule && (
        <div className="col-span-2 rounded-lg bg-sunken p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span>Every</span>
            <input type="number" min={1} max={99} aria-label="How many" className={`${small} w-16`} value={rule.every}
              onChange={(e) => { const n = Math.max(1, Math.min(99, Number(e.target.value) || 1)); apply({ ...rule, every: n } as Rule); }} />
            <select aria-label="Days, weeks, months or years" className={small} value={rule.unit} onChange={(e) => setUnit(e.target.value as Unit)}>
              {(["day", "week", "month", "year"] as Unit[]).map((u) => <option key={u} value={u}>{u}{rule.every === 1 ? "" : "s"}</option>)}
            </select>
          </div>
          {rule.unit === "week" && (
            <fieldset className="mt-2">
              <legend className="text-xs font-semibold muted">On</legend>
              <div className="mt-1 flex flex-wrap gap-1">
                {DOW_SHORT.map((l, i) => {
                  const on = rule.days.includes(i);
                  return <button key={l} type="button" aria-pressed={on} aria-label={DOW_LONG[i]} onClick={() => { const days = on ? rule.days.filter((x) => x !== i) : [...rule.days, i]; if (days.length) apply({ ...rule, days }); }}
                    className={`h-8 w-11 rounded-full border text-xs font-semibold ${on ? "border-accent bg-accent text-white" : "border-misty bg-white hover:bg-sunken"}`}>{l}</button>;
                })}
              </div>
            </fieldset>
          )}
          {rule.unit === "month" && (
            <div className="mt-2 flex flex-col gap-2">
              <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="repeat-on" checked={"day" in rule.on} onChange={() => apply({ ...rule, on: { day: Number((due || today).slice(8, 10)) } })} />
                On day
                <select aria-label="Day of the month" className={small} disabled={!("day" in rule.on)} value={"day" in rule.on ? rule.on.day : 1}
                  onChange={(e) => apply({ ...rule, on: { day: Number(e.target.value) } })}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  <option value={-1}>Last day</option>
                </select>
              </label>
              <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="repeat-on" checked={"nth" in rule.on} onChange={() => apply({ ...rule, on: { nth: Math.min(4, Math.ceil(Number((due || today).slice(8, 10)) / 7)), dow: dueDow } })} />
                On the
                <select aria-label="Which week" className={small} disabled={!("nth" in rule.on)} value={"nth" in rule.on ? rule.on.nth : 1}
                  onChange={(e) => "nth" in rule.on && apply({ ...rule, on: { ...rule.on, nth: Number(e.target.value) } })}>
                  {[1, 2, 3, 4, 5, -1].map((n) => <option key={n} value={n}>{ordinal(n)}</option>)}
                </select>
                <select aria-label="Weekday" className={small} disabled={!("nth" in rule.on)} value={"nth" in rule.on ? rule.on.dow : dueDow}
                  onChange={(e) => "nth" in rule.on && apply({ ...rule, on: { ...rule.on, dow: Number(e.target.value) } })}>
                  {DOW_LONG.map((l, i) => <option key={l} value={i}>{l}</option>)}
                </select>
              </label>
            </div>
          )}
          {due && <p className="mt-2 text-xs muted">Next one due {longDate(due)}.</p>}
        </div>
      )}
    </>
  );
}
