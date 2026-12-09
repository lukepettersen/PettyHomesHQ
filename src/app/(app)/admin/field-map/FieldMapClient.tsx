"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { SaveBar } from "@/components/SaveBar";
import { candidatesFor, currentLinks, FORMS, hqField, HQ_FIELDS, questionsOf, type FormId, type HqField } from "@/lib/fieldMap";
import type { PaSection } from "@/lib/pa";
import { saveFieldMap } from "./actions";

const EDIT_LINK: Record<FormId, string> = { buyerPa: "/admin/forms", sellerPa: "/admin/forms", buyerFile: "/admin/file-forms", listingFile: "/admin/file-forms" };

/** Admin → Field map (SPEC.md §7.5): one row per fact HQ reads, one dropdown per form. */
export function FieldMapClient({ forms }: { forms: Record<FormId, PaSection[]> }) {
  const router = useRouter();
  const initial = useMemo(() => Object.fromEntries(FORMS.map(([f]) => [f, currentLinks(f, forms[f])])) as Record<FormId, Record<string, string>>, [forms]);
  const [picks, setPicks] = useState(initial);
  // After a save the forms come back re-keyed: start the dropdowns over from them (keeps the Saved note).
  const [base, setBase] = useState(initial);
  if (base !== initial) { setBase(initial); setPicks(initial); }
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(picks) !== JSON.stringify(initial);
  const groups = [...new Set(HQ_FIELDS.map((f) => f.group))];
  const labelOf = (form: FormId, key: string) => questionsOf(forms[form]).find((q) => q.key === key)?.label ?? "";

  const pick = (form: FormId, fact: string, q: string) => {
    setNote(""); setError("");
    setPicks((p) => {
      const next = { ...p[form], [fact]: q };
      // The question was supplying another fact: that one is no longer asked.
      if (q) for (const [k, v] of Object.entries(next)) if (k !== fact && v === q) next[k] = "";
      return { ...p, [form]: next };
    });
  };

  const cell = (f: HqField, form: FormId) => {
    const name = FORMS.find(([k]) => k === form)![1];
    if (!f.on.includes(form)) return <span className="text-sm text-misty" aria-label={`${name}: doesn't apply`}>—</span>;
    const value = picks[form][f.key] ?? "";
    const changed = value !== initial[form][f.key];
    if (f.builtIn) {
      const label = labelOf(form, f.key);
      return (
        <span className="text-sm" title="Built in: reword it in Deal questions, but it can't come from another question.">
          {label ? <>🔒 {label}</> : <span className="muted">Not asked</span>}
        </span>
      );
    }
    const opts = candidatesFor(f, forms[form]);
    const owner = (key: string) => Object.entries(picks[form]).find(([k, v]) => v === key && k !== f.key)?.[0];
    return (
      <select aria-label={`${f.label} on the ${name.toLowerCase()}`} value={value} onChange={(e) => pick(form, f.key, e.target.value)}
        className={`w-full rounded-md border px-2 py-1.5 text-sm ${changed ? "border-coral bg-[#fff4ef]" : "border-misty bg-white"} ${!value ? "muted" : ""}`}>
        <option value="">Not asked</option>
        {opts.map((q) => {
          const o = owner(q.key);
          return <option key={q.key} value={q.key}>{q.label}{opts.some((x) => x !== q && x.label === q.label) ? ` · ${q.section}` : ""}{o ? ` (now ${hqField(o)?.label})` : ""}</option>;
        })}
      </select>
    );
  };

  return (
    <>
      {note && <p role="status" className="mb-3 rounded-md bg-accent-soft px-3 py-2 text-sm font-semibold text-accent">{note}</p>}
      <div className="card overflow-hidden">
        <div className="hidden grid-cols-[minmax(240px,1.4fr)_repeat(4,minmax(0,1fr))] gap-3 border-b border-misty bg-[#f7f7f5] px-4 py-2 text-xs font-bold uppercase tracking-wide muted md:grid">
          <span>What HQ needs · what it&apos;s used for</span>
          {FORMS.map(([f, label]) => <Link key={f} href={EDIT_LINK[f]} className="hover:underline">{label}</Link>)}
        </div>
        {groups.map((g) => (
          <section key={g} aria-label={g}>
            <h2 className="border-b border-misty bg-white px-4 pb-1 pt-4 text-sm font-extrabold">{g}</h2>
            {HQ_FIELDS.filter((f) => f.group === g).map((f) => (
              <div key={f.key} className="grid grid-cols-1 gap-2 border-b border-misty px-4 py-3 last:border-b-0 md:grid-cols-[minmax(240px,1.4fr)_repeat(4,minmax(0,1fr))] md:items-center md:gap-3">
                <div>
                  <div className="font-semibold">{f.label}</div>
                  <ul className="mt-1 flex flex-wrap gap-1">
                    {f.uses.map((u) => <li key={u} className="rounded-full bg-accent-soft px-2 text-[11px] font-semibold text-accent">{u}</li>)}
                  </ul>
                </div>
                {FORMS.map(([form, label]) => (
                  <div key={form} className={f.on.includes(form) ? "" : "hidden md:block"}>
                    <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide muted md:hidden">{label}</div>
                    {cell(f, form)}
                  </div>
                ))}
              </div>
            ))}
          </section>
        ))}
      </div>
      <p className="mt-3 text-xs muted">🔒 Built in: stored in its own place (dates on the Under Contract board, address, price, commission). You can reword these questions, not swap them.</p>
      <SaveBar dirty={dirty} pending={pending} error={error}
        onDiscard={() => { setPicks(initial); setError(""); }}
        onSave={() => start(async () => {
          setError("");
          const r = await saveFieldMap({ picks });
          if (!r.ok) { setError(r.error); return; }
          const moved = r.data?.moved ?? 0;
          setNote(`Saved.${moved ? ` Answers moved on ${moved} deal${moved === 1 ? "" : "s"}, and their calendar invites and checklists were updated.` : ""}`);
          router.refresh();
        })} />
    </>
  );
}
