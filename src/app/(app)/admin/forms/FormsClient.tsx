"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SaveBar } from "@/components/SaveBar";
import { AUTOMATION_KEYS, copySection, FIELD_TYPES, KEY_DATES, LOCKED_KEYS, PA_FIELD_TYPES, showIfChoices, type FieldType, type PaField, type PaSection, type Side } from "@/lib/pa";
import { saveForm } from "../../pipeline/paActions";
import { hqField } from "@/lib/fieldMap";

const newKey = (label: string) => `q${label.replace(/[^A-Za-z0-9]/g, "").slice(0, 16)}${Math.random().toString(36).slice(2, 6)}`;

/** Edit sections and questions for each side: add, rename, reorder, remove, type, hint, required, choices, "Show only if" (SPEC.md §7.4). */
export function FormsClient({ forms }: { forms: Record<Side, PaSection[]> }) {
  const [side, setSide] = useState<Side>("buyer");
  return (
    <>
      <div role="tablist" aria-label="Form" className="mb-3 flex gap-1 border-b border-misty">
        {(["buyer", "seller"] as const).map((s) => (
          <button key={s} role="tab" type="button" aria-selected={side === s} onClick={() => setSide(s)}
            className={`-mb-px border-b-[3px] px-3 py-2 ${side === s ? "border-coral font-semibold" : "border-transparent muted"}`}>{s === "buyer" ? "Buyer" : "Seller"}</button>
        ))}
      </div>
      <FormEditor key={side} initial={forms[side]} dateTwins={{ label: side === "buyer" ? "Seller" : "Buyer", fields: dateFields(forms[side === "buyer" ? "seller" : "buyer"]) }} locked={LOCKED_KEYS} automation={AUTOMATION_KEYS} stepLabels types={PA_FIELD_TYPES} copyFrom={side === "seller" ? { label: "Buyer", sections: forms.buyer } : undefined}
        onSave={(sections, renames) => saveForm({ side, sections, renames })} />
    </>
  );
}

type Section = PaSection & { statuses?: string[] };

const DATE_TYPES: FieldType[] = ["date", "date-na", "datetime"];
const dateFields = (secs: PaSection[]) => secs.flatMap((x) => x.fields).filter((f) => DATE_TYPES.includes(f.type)).map((f) => ({ key: f.key, label: f.label }));

/** Shared by the purchase agreement and buyer/listing forms. With `statuses`, each section picks the statuses it shows at. */
export function FormEditor({ initial, onSave, locked, automation, statuses, stepLabels, types = FIELD_TYPES, copyFrom, dateTwins }: {
  initial: Section[]; onSave: (sections: Section[], renames: Record<string, string>) => Promise<{ ok: true } | { ok: false; error: string }>;
  locked: string[]; automation: string[]; statuses?: { id: string; name: string }[]; stepLabels?: boolean; types?: [FieldType, string][];
  /** "Copy from Buyer" on the seller form (owner request 2026-10-29): replaces these questions with a copy to edit. */
  copyFrom?: { label: string; sections: Section[] };
  /** The other side's date questions (owner request 2026-12-09): a date question here can be "the same date" as one there,
   *  so Admin → Calendar invites lists it once and one invite covers both sides. */
  dateTwins?: { label: string; fields: { key: string; label: string }[] };
}) {
  const LOCKED_KEYS = locked, AUTOMATION_KEYS = automation;
  const router = useRouter();
  const [secs, setSecs] = useState<Section[]>(initial);
  const [error, setError] = useState("");
  const [copyConfirm, setCopyConfirm] = useState(false);
  const [copyNote, setCopyNote] = useState("");
  // Questions re-matched with the date dropdown (saved key → new key), so saved contracts' answers move with them.
  const [renames, setRenames] = useState<Record<string, string>>({});
  const rekey = (i: number, fi: number, to: string) => {
    const from = secs[i].fields[fi].key;
    const orig = Object.keys(renames).find((k) => renames[k] === from) ?? from;
    const next = { ...renames };
    if (orig === to) delete next[orig]; else next[orig] = to;
    setRenames(next); patchField(i, fi, { key: to });
  };
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(secs) !== JSON.stringify(initial);
  const conds = showIfChoices(secs);
  // A locked question (address, price) can sit in two sections; only the last copy is locked (owner 2026-10-29).
  const copies = (key: string) => secs.reduce((n, x) => n + x.fields.filter((f) => f.key === key).length, 0);
  const isLocked = (key: string) => LOCKED_KEYS.includes(key) && copies(key) === 1;
  const firstLabel = (key: string, notIn: number) => secs.find((x, j) => j !== notIn && x.fields.some((f) => f.key === key))?.fields.find((f) => f.key === key)?.label;
  const patchSec = (i: number, p: Partial<Section>) => setSecs(secs.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const patchField = (i: number, fi: number, p: Partial<PaField>) => patchSec(i, { fields: secs[i].fields.map((f, j) => (j === fi ? { ...f, ...p } : f)) });
  const moveSec = (i: number, d: number) => { const n = [...secs]; [n[i], n[i + d]] = [n[i + d], n[i]]; setSecs(n); };
  const moveField = (i: number, fi: number, d: number) => { const f = [...secs[i].fields]; [f[fi], f[fi + d]] = [f[fi + d], f[fi]]; patchSec(i, { fields: f }); };

  return (
    <div className="flex flex-col gap-4">
      {copyFrom && (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-misty px-3 py-2 text-sm">
          <span className="muted">Copy from the {copyFrom.label.toLowerCase()} form, then edit anything: names, questions, order. Nothing changes until you save.</span>
          <span className="flex flex-wrap items-center gap-2">
            {/* One section at a time, added at the bottom; questions this form already asks are left out. */}
            <select className="input w-auto" aria-label={`Copy a section from ${copyFrom.label}`} value="" onChange={(e) => {
              const src = copyFrom.sections.find((x) => x.id === e.target.value);
              if (!src) return;
              const { section, skipped } = copySection(src, secs, newKey("section"));
              setSecs([...secs, section]); setError("");
              setCopyNote(`Added "${src.name}" at the bottom${skipped ? ` (${skipped} question${skipped === 1 ? "" : "s"} left out: this form already asks ${skipped === 1 ? "it" : "them"})` : ""}. Edit it below.`);
            }}>
              <option value="">Copy a section from {copyFrom.label}…</option>
              {copyFrom.sections.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.fields.length} question{x.fields.length === 1 ? "" : "s"})</option>)}
            </select>
            <button type="button" className="btn" onBlur={() => setCopyConfirm(false)} onClick={() => {
              if (!copyConfirm) { setCopyConfirm(true); return; }
              setSecs(JSON.parse(JSON.stringify(copyFrom.sections))); setCopyConfirm(false); setError(""); setCopyNote(`Copied the whole ${copyFrom.label.toLowerCase()} form. Edit it below.`);
            }}>{copyConfirm ? "Click again to replace all these questions" : `Copy everything from ${copyFrom.label}`}</button>
          </span>
          {copyNote && <span role="status" className="text-accent">{copyNote}</span>}
        </div>
      )}
      {secs.map((s, i) => (
        <section key={s.id} className="card">
          <div className="flex flex-wrap items-center gap-2 border-b border-misty px-4 py-3">
            {stepLabels && <span className="text-xs font-semibold muted">{i === 0 ? "Step 2" : "Step 3"}</span>}
            <input aria-label="Section name" className="input min-w-[180px] flex-1 font-semibold" value={s.name} onChange={(e) => patchSec(i, { name: e.target.value })} />
            <select aria-label={`Show ${s.name} only if`} className="input w-auto" value={s.showIf ?? ""} onChange={(e) => patchSec(i, { showIf: e.target.value || undefined })}>
              <option value="">Always shown</option>
              {conds.map(([k, l]) => <option key={k} value={k}>Only if {l}</option>)}
            </select>
            {statuses && <ShownAt statuses={statuses} value={s.statuses ?? []} onChange={(v) => patchSec(i, { statuses: v.length ? v : undefined })} />}
            {!statuses && <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={!!s.people} onChange={(e) => patchSec(i, { people: e.target.checked || undefined })} /> People section</label>}
            <span className="flex gap-1">
              <button type="button" className="btn px-2" aria-label={`Move section ${s.name} up`} disabled={i === 0} onClick={() => moveSec(i, -1)}>↑</button>
              <button type="button" className="btn px-2" aria-label={`Move section ${s.name} down`} disabled={i === secs.length - 1} onClick={() => moveSec(i, 1)}>↓</button>
              <button type="button" className="btn px-2 text-bad" aria-label={`Remove section ${s.name}`} disabled={s.fields.some((f) => isLocked(f.key))} onClick={() => setSecs(secs.filter((_, j) => j !== i))}>×</button>
            </span>
          </div>
          <ul>
            {s.fields.map((f, fi) => {
              const locked = isLocked(f.key), auto = AUTOMATION_KEYS.includes(f.key);
              const twin = copies(f.key) > 1 ? firstLabel(f.key, i) : undefined;
              return (
                <li key={f.key} className="flex flex-wrap items-center gap-2 border-b border-misty/60 px-4 py-2 last:border-0">
                  <input aria-label="Question" className="input min-w-[160px] flex-1" value={f.label} onChange={(e) => patchField(i, fi, { label: e.target.value })} />
                  <select aria-label={`Type of ${f.label}`} className="input w-auto" value={f.type} disabled={LOCKED_KEYS.includes(f.key)} onChange={(e) => patchField(i, fi, { type: e.target.value as FieldType, options: e.target.value === "choice" ? f.options ?? ["Option 1", "Option 2"] : undefined })}>
                    {types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  {f.type === "choice" && (
                    <input aria-label={`Choices for ${f.label}`} className="input min-w-[160px] flex-1" defaultValue={(f.options ?? []).join(", ")} placeholder="Choices, separated by commas"
                      onBlur={(e) => patchField(i, fi, { options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
                  )}
                  {dateTwins && DATE_TYPES.includes(f.type) && !LOCKED_KEYS.includes(f.key) && (() => {
                    // Only dates this form doesn't already ask (a key can be asked once per form).
                    const here = new Set(secs.flatMap((x) => x.fields.map((y) => y.key)));
                    // A date HQ itself uses can't be pointed at a question of the other form's own.
                    const opts = dateTwins.fields.filter((t) => t.key === f.key || (!here.has(t.key) && !AUTOMATION_KEYS.includes(f.key)));
                    const linked = opts.some((t) => t.key === f.key);
                    // The contract's key dates (closing, deadlines…) drive the timeline, so their match can't change.
                    // So does a date HQ already uses (e.g. Inspection appointment): pointing it at another question would
                    // cut it off from its checklists and invites. Link the other side's copy to it instead.
                    const fixed = KEY_DATES.some(([k]) => k === f.key) || AUTOMATION_KEYS.includes(f.key);
                    return (
                      <select aria-label={`Calendar date for ${f.label}`} className="input w-auto" disabled={fixed}
                        title={fixed ? "HQ's own date: it can't point elsewhere. Match the other form's question to this one instead." : "Same date on both forms: listed once in Admin → Calendar invites, and one invite covers both sides"}
                        value={linked ? f.key : ""} onChange={(e) => rekey(i, fi, e.target.value || newKey(f.label))}>
                        <option value="">Its own date</option>
                        {opts.map((t) => <option key={t.key} value={t.key}>Same as {dateTwins.label}: {t.label}</option>)}
                      </select>
                    );
                  })()}
                  <input aria-label={`Hint for ${f.label}`} className="input w-36" placeholder="Hint" value={f.hint ?? ""} onChange={(e) => patchField(i, fi, { hint: e.target.value || undefined })} />
                  <select aria-label={`Show ${f.label} only if`} className="input w-auto" value={f.showIf ?? ""} onChange={(e) => patchField(i, fi, { showIf: e.target.value || undefined })}>
                    <option value="">Always</option>
                    {conds.filter(([k]) => !k.startsWith(`${f.key}=`)).map(([k, l]) => <option key={k} value={k}>Only if {l}</option>)}
                  </select>
                  <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={!!f.required} disabled={LOCKED_KEYS.includes(f.key)} onChange={(e) => patchField(i, fi, { required: e.target.checked || undefined })} /> Required</label>
                  {(auto || hqField(f.key)) && (
                    <Link href="/admin/field-map" className="rounded-full bg-accent-soft px-2 text-[11px] font-semibold text-accent hover:underline"
                      title={`${hqField(f.key)?.uses.join(" · ") ?? "Used by HQ"}${locked ? " · Can't be removed" : " · Removing it makes what depends on it wait"}`}>
                      HQ uses this: {hqField(f.key)?.label ?? f.label}
                    </Link>
                  )}
                  {twin && <span className="w-full text-xs text-[#9a4f2e]">Same question (and answer) as &quot;{twin}&quot; in another section. Remove this copy with × and add a new question if you meant something else.</span>}
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="btn px-2" aria-label={`Move ${f.label} up`} disabled={fi === 0} onClick={() => moveField(i, fi, -1)}>↑</button>
                    <button type="button" className="btn px-2" aria-label={`Move ${f.label} down`} disabled={fi === s.fields.length - 1} onClick={() => moveField(i, fi, 1)}>↓</button>
                    <button type="button" className="btn px-2 text-bad" aria-label={`Remove ${f.label}`} disabled={locked} onClick={() => patchSec(i, { fields: s.fields.filter((_, j) => j !== fi) })}>×</button>
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-misty px-4 py-2">
            <button type="button" className="btn" onClick={() => patchSec(i, { fields: [...s.fields, { key: newKey("New question"), label: "New question", type: "text" }] })}>+ Add question</button>
          </div>
        </section>
      ))}
      <button type="button" className="btn self-start" onClick={() => setSecs([...secs, { id: newKey("section"), name: "New section", fields: [] }])}>+ Add section</button>
      <SaveBar dirty={dirty} pending={pending} error={error} onDiscard={() => { setSecs(initial); setError(""); }}
        onSave={() => start(async () => { setError(""); const r = await onSave(secs, renames); if (!r.ok) setError(r.error); else { setRenames({}); router.refresh(); } })} />
    </div>
  );
}

/** "Shown at": every status, or only the ticked ones. */
function ShownAt({ statuses, value, onChange }: { statuses: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const label = !value.length ? "Shown at every status" : `Shown at ${value.length} status${value.length === 1 ? "" : "es"}`;
  return (
    <div className="relative">
      <button type="button" className="input w-auto text-left" aria-expanded={open} onClick={() => setOpen(!open)}>{label} ▾</button>
      {open && (
        <div className="absolute left-0 top-full z-20 mt-1 flex w-64 flex-col gap-1 rounded-lg border border-misty bg-white p-2 text-sm shadow-xl">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!value.length} onChange={() => onChange([])} /> Every status</label>
          {statuses.map((st) => (
            <label key={st.id} className="flex items-center gap-2">
              <input type="checkbox" checked={value.includes(st.id)} onChange={(e) => onChange(e.target.checked ? [...value, st.id] : value.filter((x) => x !== st.id))} /> {st.name}
            </label>
          ))}
          <button type="button" className="btn mt-1 self-end px-2 py-0.5" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
    </div>
  );
}
