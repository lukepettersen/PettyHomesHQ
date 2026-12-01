"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useSpeech } from "@/components/useSpeech";
import { allTypes, checksOf, paperSteps, paperType, shownFields, type PaperConfig } from "@/lib/paperwork";
import type { TeamMember } from "@/server/tasks";
import { paperworkSetup, submitPaperwork } from "../../pipeline/paperworkActions";
import { personFilesForEmail } from "../emailActions";

// Request paperwork (SPEC.md §7.5b): pick the form, check what HQ filled in from the deal, add notes (or talk),
// and it goes to Alyssa as a task due now, a bell alert and a text.
export function PaperworkModal({ personId, personName, legalNames = "", kind, underContract = false, prefill, team, onClose, onSent }: {
  personId: string; personName: string; legalNames?: string; kind: "buyer" | "listing"; underContract?: boolean; prefill: Record<string, string>; team: TeamMember[]; onClose: () => void; onSent: (msg: string) => void;
}) {
  const router = useRouter();
  const speech = useSpeech();
  const [type, setType] = useState(kind === "listing" ? "listing" : underContract ? "amendment" : "buyerRep");
  const [values, setValues] = useState<Record<string, string>>(prefill);
  const [notes, setNotes] = useState("");
  // Files to go with the request (owner request 2026-12-01): uploaded to their Files card, or picked from it.
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [theirs, setTheirs] = useState<{ id: string; name: string }[] | null>(null);
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true); setError("");
    const next = [...files];
    for (const f of Array.from(list)) {
      const form = new FormData(); form.set("personId", personId); form.set("file", f);
      const r = await fetch("/api/documents", { method: "POST", body: form }).catch(() => null);
      const d = r ? ((await r.json().catch(() => ({}))) as { id?: string; name?: string; error?: string }) : {};
      if (!r?.ok || !d.id) { setError(d.error ?? "A file didn't upload."); continue; }
      next.push({ id: d.id, name: d.name ?? f.name });
    }
    setFiles(next.slice(0, 10)); setUploading(false);
  };
  const pickTheirs = async () => {
    if (theirs) { setTheirs(null); return; }
    const r = await personFilesForEmail(personId);
    if (!r.ok) { setError(r.error); return; }
    setTheirs(r.data!.map((d) => ({ id: d.id, name: d.name })));
  };
  const [toId, setToId] = useState(team.find((t) => !t.isOwner)?.id ?? team[0]?.id ?? "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [cfg, setCfg] = useState<PaperConfig | null>(null);
  useEffect(() => { let on = true; paperworkSetup().then((r) => { if (on && r.ok) setCfg(r.data!); }); return () => { on = false; }; }, []);
  const custom = cfg?.custom ?? [];
  const types = allTypes(custom);
  const t = paperType(type, custom) ?? types[0];
  // The address comes from the deal; it's only asked for when the deal has none (owner 2026-11-05).
  const fromDeal = !!prefill.address?.trim();
  const fields = shownFields(t, values);
  const asked = fields.filter((f) => !(f.key === "address" && fromDeal));
  const checks = checksOf(values);
  const toggle = (k: string) => setValues({ ...values, checks: (checks.includes(k) ? checks.filter((c) => c !== k) : [...checks, k]).join(",") });
  const request = { type: t.key, values: Object.fromEntries([...fields.map((f) => [f.key, values[f.key] ?? ""]), ...(t.options ? [["checks", values.checks ?? ""]] : [])]), notes };
  const steps = cfg ? paperSteps(request, personName, cfg.steps, custom, legalNames) : [];

  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose]);
  // What the mic heard goes into Notes when it stops.
  useEffect(() => {
    if (speech.listening || !speech.text.trim()) return;
    const said = speech.text.trim();
    const h = setTimeout(() => { setNotes((n) => (n ? `${n} ${said}` : said)); speech.clear(); }, 0);
    return () => clearTimeout(h);
  }, [speech.listening, speech.text, speech]);

  const send = () => start(async () => {
    setError("");
    const r = await submitPaperwork({ personId, toId, request, files: files.map((f) => f.id) });
    if (!r.ok) { setError(r.error); return; }
    onSent(`Sent to ${r.data!.to}: a task due now${r.data!.texted ? " and a text" : ""}. You'll get a heads-up when it's ready to sign.`);
    router.refresh();
  });

  const field = "input mt-1 w-full";
  const body = (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={`Request paperwork for ${personName}`}>
      <div className="card w-full max-w-lg p-5">
        <h2 className="text-lg font-extrabold">Request paperwork</h2>
        <p className="text-sm muted">For {personName}{fromDeal && t.fields.some((f) => f.key === "address") ? ` · ${values.address}` : ""}. It goes to ClickContracts to be written up.</p>
        <p className="text-xs muted">{legalNames.trim() ? <>Legal names: <b className="text-charcoal">{legalNames}</b></> : "No legal names on their page yet (Details → Legal names); the steps will ask Alyssa to get them."}</p>
        <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Form">
          {types.map((p) => (
            <button key={p.key} type="button" role="radio" aria-checked={t.key === p.key} onClick={() => setType(p.key)}
              className={`rounded-full border px-3 py-1 text-sm font-semibold ${t.key === p.key ? "border-accent bg-accent text-white" : "border-misty bg-white hover:bg-sunken"}`}>{p.label}</button>
          ))}
        </div>
        {t.options && (
          <fieldset className="mt-3">
            <legend className="text-sm font-semibold">What&apos;s changing?</legend>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {t.options.map((o) => (
                <label key={o.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checks.includes(o.key)} onChange={() => toggle(o.key)} />{o.label}</label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {asked.map((f) => (
            <label key={f.key} className={`text-sm font-semibold ${f.type === "long" || f.key === "address" || f.key === "form" ? "sm:col-span-2" : ""}`}>{f.label}{f.hint && <span className="ml-1 text-xs font-normal muted">{f.hint}</span>}
              {f.type === "long"
                ? <textarea className={field} rows={3} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
                : <input className={field} type={f.type === "date" ? "date" : "text"} inputMode={f.type === "money" ? "decimal" : undefined} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />}
            </label>
          ))}
          <label className="text-sm font-semibold sm:col-span-2">
            <span className="flex items-center justify-between">Notes
              {speech.supported && <button type="button" className="btn py-0.5 text-xs" onClick={() => (speech.listening ? speech.stop() : speech.start())}>{speech.listening ? "■ Stop" : "🎤 Talk"}</button>}
            </span>
            <textarea className={field} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else to know" />
            {speech.listening && <span className="mt-1 block text-xs font-normal muted">Listening… {speech.text}</span>}
          </label>
          <div className="text-sm sm:col-span-2">
            <span className="font-semibold">Files</span>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {files.map((f) => <span key={f.id} className="flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5">📎 {f.name}<button type="button" aria-label={`Remove ${f.name}`} className="px-0.5 hover:text-bad" onClick={() => setFiles(files.filter((x) => x.id !== f.id))}>×</button></span>)}
              <label className={`cursor-pointer font-semibold text-accent hover:underline ${uploading ? "pointer-events-none opacity-60" : ""}`}>{uploading ? "Uploading…" : "📎 Attach file"}
                <input type="file" multiple className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} /></label>
              <button type="button" className="font-semibold text-accent hover:underline" onClick={() => void pickTheirs()} aria-expanded={!!theirs}>📁 From their files</button>
            </div>
            {theirs && (
              <div className="mt-1 max-h-40 overflow-y-auto rounded-md border border-misty bg-white p-1">
                {!theirs.length ? <p className="p-1 text-xs muted">No files on their Files card yet.</p> : theirs.map((d) => (
                  <button key={d.id} type="button" className="block w-full truncate rounded px-2 py-1 text-left hover:bg-sunken" onClick={() => { if (!files.some((f) => f.id === d.id)) setFiles([...files, d].slice(0, 10)); setTheirs(null); }}>📄 {d.name}</button>
                ))}
              </div>
            )}
            <p className="mt-1 text-xs muted">Saved on their Files card; the task lists them so {team.find((m) => m.id === toId)?.name.split(" ")[0] ?? "they"} can open them there.</p>
          </div>
          <label className="text-sm font-semibold sm:col-span-2">Send to
            <select className={field} value={toId} onChange={(e) => setToId(e.target.value)}>
              {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        </div>
        {steps.length > 0 && (
          <details className="mt-3 rounded-lg border border-misty bg-paper px-3 py-2 text-sm">
            <summary className="cursor-pointer font-semibold">Steps on the task ({steps.length})</summary>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">{steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
            <p className="mt-1.5 text-xs muted">Change these in Admin → Paperwork steps.</p>
          </details>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={pending || !toId} onClick={send}>{pending ? "Sending…" : "Send request"}</button>
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}
