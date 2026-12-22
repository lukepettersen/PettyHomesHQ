"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { RichBox } from "@/components/RichBox";
import { EmailPreview } from "@/components/EmailPreview";
import { TemplateSearch } from "@/components/TemplateSearch";
import { fillEmailTemplate, sendEmail } from "../emailActions";
import { ScheduleEmail } from "@/components/ScheduleText";
import { AddRecipient, ExtraChips, PartyChecks, type Extra } from "@/components/AddRecipient";
import { AttachFiles, withTemplateFiles, type Attached } from "@/components/AttachFiles";

/** Timeline → Email: pick a template (optional), check it over, send from the connected Gmail (SPEC.md §12). */
export function EmailComposer({ personId, emails, templates, sendsFrom, onSent, suggest = [], ownGmail = false, canConnect = false, initialSubject = "", initialTo }: { personId: string; emails: string[]; templates: { id: string; name: string }[]; sendsFrom: string | null; onSent?: () => void; suggest?: Extra[]; ownGmail?: boolean; canConnect?: boolean; initialSubject?: string; initialTo?: Extra }) {
  const router = useRouter();
  const [to, setTo] = useState<string[]>(initialTo ? [] : emails); // Email from a deal's People row: just that person
  const [extras, setExtras] = useState<Extra[]>(initialTo ? [initialTo] : []); // other contacts or typed addresses (owner request 2026-10-20)
  const all = [...to, ...extras.map((x) => x.value)];
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState(initialSubject); // "Re: …" from Reply on the timeline
  const [body, setBody] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  const [signature, setSignature] = useState(true);
  const [files, setFiles] = useState<Attached[]>([]);
  const [tplKeys, setTplKeys] = useState<string[]>([]); // files that came with the picked template
  const [confirmClear, setConfirmClear] = useState(false);

  const clear = () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setConfirmClear(false); setSubject(""); setBody(""); setTemplateId(""); setFiles([]); setTplKeys([]); setMissing([]); setConfirm(false); setError(""); setNotice("");
  };
  if (!sendsFrom) return <p className="mt-2 rounded-md bg-sunken px-3 py-2 text-sm muted">Gmail isn&apos;t connected yet. {canConnect && <><ConnectMyGmail /> or a</>}{canConnect ? "n" : "An"} Admin can connect it in Admin → Integrations (Connect Google), then emails send from here and show on the timeline.</p>;

  const pick = (id: string) => {
    setTemplateId(id); setError(""); setConfirm(false);
    if (!id) return;
    start(async () => {
      const r = await fillEmailTemplate({ personId, templateId: id });
      if (!r.ok) { setError(r.error); return; }
      setSubject(r.data!.subject); setBody(r.data!.body); setMissing(r.data!.missing);
      setFiles((f) => withTemplateFiles(f, tplKeys, r.data!.attachments));
      setTplKeys(r.data!.attachments.map((a) => a.key));
    });
  };
  const send = () => {
    // One click sends (owner request 2026-10-27); with blank merge fields it asks first (owner 2026-12-22).
    if (missing.length && !confirm) { setConfirm(true); return; }
    setConfirm(false); setError("");
    start(async () => {
      const r = await sendEmail({ personId, to: all, subject, body, signature, attachments: files });
      if (!r.ok) { setError(r.error); return; }
      setNotice(`Sent to ${all.join(", ")}.`); setSubject(""); setBody(""); setTemplateId(""); setMissing([]); setExtras([]); setFiles([]); setTplKeys([]); router.refresh(); onSent?.();
    });
  };
  return (
    <div className="mt-2 flex flex-col gap-2">
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <legend className="sr-only">Send to</legend>
        <b>To:</b>
        {emails.map((e) => (
          <label key={e} className="flex items-center gap-1"><input type="checkbox" checked={to.includes(e)} onChange={(x) => { setConfirm(false); setTo(x.target.checked ? [...to, e] : to.filter((y) => y !== e)); }} /> {e}</label>
        ))}
        {!emails.length && <span className="muted">No email on file for them.</span>}
        <ExtraChips extras={extras.filter((x) => !(suggest).some((p) => p.value === x.value))} onRemove={(v) => { setConfirm(false); setExtras(extras.filter((x) => x.value !== v)); }} />
        <AddRecipient mode="email" exclude={all.map((x) => x.toLowerCase())} onAdd={(x) => { setConfirm(false); setExtras([...extras, x]); }} />
      </fieldset>
      <PartyChecks parties={suggest} chosen={extras.map((x) => x.value)} onToggle={(x, on) => { setConfirm(false); setExtras(on ? [...extras, x] : extras.filter((y) => y.value !== x.value)); }} />
      <label className="label">Template
        <TemplateSearch templates={templates} value={templateId} disabled={pending} onPick={pick} noneLabel="No email templates yet" />
      </label>
      <label className="label">Subject<input className="input" value={subject} onChange={(e) => { setConfirm(false); setSubject(e.target.value); }} /></label>
      <div className="label">Message
        <div>
          <RichBox value={body} onChange={(v) => { setConfirm(false); setBody(v); }} placeholder="Write here, or pick a template above" />
        </div>
      </div>
      <AttachFiles files={files} onChange={setFiles} personId={personId} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={signature} onChange={(e) => setSignature(e.target.checked)} /> Add my Gmail signature</label>
      {missing.length > 0 && <p role="alert" className="rounded-md bg-[#fdf3dc] px-3 py-2 text-sm font-semibold text-[#9a6400]">⚠ Missing (nothing on file): {missing.join(", ")}. Those lines were left out. Fill them in on the deal and pick the template again, or send without them.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs muted">Sends from {sendsFrom}{ownGmail ? " (your Gmail)" : ""}. A copy is in its Gmail Sent folder and here on the timeline.{!ownGmail && canConnect && <> <ConnectMyGmail /></>}</span>
        <span className="flex flex-wrap justify-end gap-2">
        {(subject || body || templateId) && <button type="button" className="btn" disabled={pending} onClick={clear} onBlur={() => setConfirmClear(false)}>{confirmClear ? "Click again to clear" : "Clear"}</button>}
        <EmailPreview body={body} subject={subject} to={all} signature={signature} from={sendsFrom} />
        <ScheduleEmail email={{ personId, to: all, subject, body, signature, attachments: files }} disabled={pending || !all.length || !subject.trim() || !body.trim()}
          onScheduled={(when) => { setNotice(`Scheduled for ${when}.`); setSubject(""); setBody(""); setTemplateId(""); setMissing([]); setExtras([]); setFiles([]); router.refresh(); }} />
        <button type="button" className="btn btn-primary" disabled={pending || !all.length || !subject.trim() || !body.trim()} onClick={send} onBlur={() => setConfirm(false)}>
          {pending ? "Sending…" : confirm ? "Send anyway?" : "Send email"}
        </button>
        </span>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
    </div>
  );
}

/** Send from your own Gmail (owner request 2026-10-27): Google asks once, then your emails go out as you. */
function ConnectMyGmail() {
  const [note, setNote] = useState("");
  const [back, setBack] = useState("/people");
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("gmail");
    setTimeout(() => setBack(window.location.pathname), 0);
    const msg = r === "connected" ? "Your Gmail is connected. Emails you send from HQ now go out as you." : r === "wrongaccount" ? "That wasn't your own pettyhomes.com Google account. Try again and pick yours." : r ? "Gmail didn't connect. Try again." : "";
    const t = setTimeout(() => setNote(msg), 0);
    return () => clearTimeout(t);
  }, []);
  return <>
    <a className="font-semibold text-accent hover:underline" href={`/api/google/connect?mine=1&back=${encodeURIComponent(back)}`}>Send from my own Gmail</a>
    {note && <span role="status" className="block font-semibold text-accent">{note}</span>}
  </>;
}
