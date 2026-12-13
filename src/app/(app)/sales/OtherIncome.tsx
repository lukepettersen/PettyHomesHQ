"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { parseMoney, parseOtherPaste, type OtherIncome } from "@/lib/otherIncome";
import { saveOtherIncomeAction } from "./actions";

// Sales → Other income (SPEC.md §7.6): revenue share, ARG checks, retainers, misc, insurance by year, laid out like
// the owner's yearly sheet. Summary adds it to Commission for Total income.
type Col = { id: number; name: string };
type Draft = { cols: Col[]; rows: { year: number; amounts: Record<number, string> }[] };
const $ = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function toDraft(o: OtherIncome): Draft {
  const cols = o.kinds.map((name, id) => ({ id, name }));
  return { cols, rows: o.rows.map((r) => ({ year: r.year, amounts: Object.fromEntries(cols.filter((c) => r.amounts[c.name]).map((c) => [c.id, String(r.amounts[c.name])])) })) };
}
function fromDraft(d: Draft): OtherIncome {
  return { kinds: d.cols.map((c) => c.name.trim()), rows: d.rows.map((r) => ({ year: r.year, amounts: Object.fromEntries(d.cols.map((c) => [c.name.trim(), parseMoney(r.amounts[c.id] ?? "") ?? 0])) })) };
}
const rowTotal = (d: Draft, r: Draft["rows"][number]) => d.cols.reduce((s, c) => s + (parseMoney(r.amounts[c.id] ?? "") ?? 0), 0);

export function OtherIncomeTab({ other }: { other: OtherIncome }) {
  const router = useRouter();
  const [base, setBase] = useState(other);
  const [draft, setDraft] = useState(() => toDraft(other));
  const [dirty, setDirty] = useState(false);
  if (base !== other) { setBase(other); setDraft(toDraft(other)); setDirty(false); }
  const [newCol, setNewCol] = useState("");
  const [newYear, setNewYear] = useState("");
  const [paste, setPaste] = useState("");
  const [showPaste, setShowPaste] = useState(!other.rows.length);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const edit = (d: Draft) => { setDraft(d); setDirty(true); setNote(""); setError(""); };
  const nextId = () => Math.max(-1, ...draft.cols.map((c) => c.id)) + 1;
  const bad = draft.rows.some((r) => draft.cols.some((c) => parseMoney(r.amounts[c.id] ?? "") === null)) || draft.cols.some((c) => !c.name.trim());

  const addCol = () => { const name = newCol.trim(); if (!name || draft.cols.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) return; edit({ ...draft, cols: [...draft.cols, { id: nextId(), name }] }); setNewCol(""); };
  const addYear = () => { const y = Number(newYear); if (!Number.isInteger(y) || y < 1990 || y > 2100 || draft.rows.some((r) => r.year === y)) return; edit({ ...draft, rows: [...draft.rows, { year: y, amounts: {} }].sort((a, b) => b.year - a.year) }); setNewYear(""); };
  const fillFromPaste = () => {
    const r = parseOtherPaste(paste);
    if ("error" in r) { setError(r.error); return; }
    edit(toDraft(r.other));
    setPaste(""); setShowPaste(false);
    setNote(`Filled ${r.other.rows.length} years and ${r.other.kinds.length} columns${r.skipped.length ? ` (left out ${r.skipped.join(" and ")}: HQ already has commission from your sales and adds the total itself)` : ""}. Check it, then Save.`);
  };
  const save = () => start(async () => {
    const r = await saveOtherIncomeAction(fromDraft(draft));
    if (!r.ok) { setError(r.error); return; }
    setDirty(false); setNote("Saved. Summary now shows Other income and Total income."); router.refresh();
  });
  const cancel = () => { setDraft(toDraft(other)); setDirty(false); setNote(""); setError(""); };

  const grand = draft.rows.reduce((s, r) => s + rowTotal(draft, r), 0);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm muted">Money that isn&apos;t a sale&apos;s commission: revenue share, ARG checks, retainers, misc, insurance. Summary adds it to your commission as Total income. Leave out anything already counted as a sale&apos;s commission.</p>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => setShowPaste((v) => !v)} aria-expanded={showPaste}>Paste from your sheet</button>
        <label className="flex items-center gap-1 text-sm">Add year <input className="input w-24 py-1" inputMode="numeric" value={newYear} onChange={(e) => setNewYear(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addYear()} placeholder="2027" /></label>
        <button type="button" className="btn btn-secondary" onClick={addYear}>Add</button>
        <label className="flex items-center gap-1 text-sm">Add column <input className="input w-40 py-1" value={newCol} onChange={(e) => setNewCol(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCol()} placeholder="Revenue share" maxLength={60} /></label>
        <button type="button" className="btn btn-secondary" onClick={addCol}>Add</button>
      </div>

      {showPaste && (
        <div className="card flex flex-col gap-2 p-3">
          <label htmlFor="other-paste" className="text-sm font-semibold">In your Google Sheet, select from the YEAR heading row down to the last year, copy, and paste here.</label>
          <textarea id="other-paste" className="input min-h-28 font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <p className="text-xs muted">This replaces the table below (nothing is saved until you press Save). Commission and TOTAL columns are left out.</p>
          <div><button type="button" className="btn btn-primary" disabled={!paste.trim()} onClick={fillFromPaste}>Fill the table</button></div>
        </div>
      )}

      <section className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs muted">
            <th className="px-3 py-1">Year</th>
            {draft.cols.map((c) => (
              <th key={c.id} className="py-1 pr-2 align-bottom">
                <span className="flex items-center gap-1">
                  <input className="input min-w-28 py-0.5 text-xs font-semibold" aria-label="Column name" value={c.name} maxLength={60} onChange={(e) => edit({ ...draft, cols: draft.cols.map((x) => x.id === c.id ? { ...x, name: e.target.value } : x) })} />
                  <button type="button" className="rounded px-1 hover:bg-sunken" aria-label={`Remove column ${c.name}`} onClick={() => edit({ cols: draft.cols.filter((x) => x.id !== c.id), rows: draft.rows })}>×</button>
                </span>
              </th>
            ))}
            <th className="py-1 pr-3 text-right">Total</th><th className="py-1 pr-3"><span className="sr-only">Remove</span></th>
          </tr></thead>
          <tbody>
            {!draft.rows.length && <tr><td colSpan={draft.cols.length + 3} className="px-3 py-2 muted">No other income yet. Paste from your sheet, or add a year and a column.</td></tr>}
            {draft.rows.map((r) => (
              <tr key={r.year} className="border-t border-misty/60">
                <td className="px-3 py-1 font-semibold">{r.year}</td>
                {draft.cols.map((c) => {
                  const v = r.amounts[c.id] ?? "";
                  return <td key={c.id} className="py-1 pr-2"><input className={`input w-full min-w-24 py-0.5 text-right ${parseMoney(v) === null ? "border-coral" : ""}`} inputMode="decimal" aria-label={`${r.year} ${c.name}`} value={v}
                    onChange={(e) => edit({ ...draft, rows: draft.rows.map((x) => x.year === r.year ? { ...x, amounts: { ...x.amounts, [c.id]: e.target.value } } : x) })} /></td>;
                })}
                <td className="py-1 pr-3 text-right font-semibold">{$(rowTotal(draft, r))}</td>
                <td className="py-1 pr-3"><button type="button" className="rounded px-1 hover:bg-sunken" aria-label={`Remove ${r.year}`} onClick={() => edit({ ...draft, rows: draft.rows.filter((x) => x.year !== r.year) })}>×</button></td>
              </tr>
            ))}
            {draft.rows.length > 0 && <tr className="border-t border-misty/60 bg-sunken font-bold"><td className="px-3 py-1">CAREER</td>
              {draft.cols.map((c) => <td key={c.id} className="py-1 pr-2 text-right">{$(draft.rows.reduce((s, r) => s + (parseMoney(r.amounts[c.id] ?? "") ?? 0), 0))}</td>)}
              <td className="py-1 pr-3 text-right">{$(grand)}</td><td /></tr>}
          </tbody>
        </table>
      </section>

      {error && <p className="text-sm text-coral" role="alert">{error}</p>}
      {note && <p className="text-sm" role="status">{note}</p>}
      {bad && <p className="text-sm text-coral">Fix the outlined amounts (numbers only) and give every column a name.</p>}
      {dirty && <div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={pending || bad} onClick={save}>{pending ? "Saving…" : "Save"}</button><button type="button" className="btn btn-secondary" disabled={pending} onClick={cancel}>Cancel</button></div>}
    </div>
  );
}
