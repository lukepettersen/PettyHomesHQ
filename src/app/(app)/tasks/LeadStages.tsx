"use client";

import { useState, useTransition } from "react";
import { saveLeadStages } from "./actions";

/** Leads column: which stages show here (FSBO, Canceled…). Everyone else due for a touch stays in Due for a touch. */
export function LeadStages({ stages, picked, onSaved }: { stages: string[]; picked: string[]; onSaved: (message: string) => void }) {
  const [open, setOpen] = useState(!picked.length);
  const [sel, setSel] = useState(picked);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!open) return (
    <p className="mb-2 text-sm muted">Stages in this column: <b className="text-charcoal">{picked.join(", ")}</b> · <button type="button" className="font-semibold text-accent hover:underline" onClick={() => setOpen(true)}>Change</button></p>
  );
  return (
    <section className="card mb-3 p-4">
      <h3 className="font-bold">Which stages go in Leads?</h3>
      <p className="mb-2 text-sm muted">People due for a touch in these stages show here instead of Due for a touch.</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {stages.map((s) => (
          <label key={s} className="flex items-center gap-1.5">
            <input type="checkbox" checked={sel.includes(s)} onChange={() => setSel((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))} /> {s}
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn" disabled={pending} onClick={() => { setSel(picked); setError(""); setOpen(false); }}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(async () => {
          const r = await saveLeadStages(sel);
          if (!r.ok) { setError(r.error); return; }
          setOpen(false); onSaved(sel.length ? `Leads now shows ${sel.join(", ")}.` : "No stages picked: everyone stays in Due for a touch.");
        })}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </section>
  );
}
