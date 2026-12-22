"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { TemplateSearch, useSlashTemplates } from "@/components/TemplateSearch";
import { formatPhone } from "@/lib/normalize";
import { MAX_TEXT } from "@/lib/texting";
import { fillTextTemplate, sendText, sendTextGroup } from "@/app/(app)/messages/actions";
import { AddRecipient, ExtraChips, type Extra } from "@/components/AddRecipient";
import { EmojiButton } from "@/components/EmojiButton";
import { TextPhotoButton, TextPhotoPreviews } from "@/components/TextPhotos";
import { ScheduleText } from "@/components/ScheduleText";

/**
 * Write and send a text from your own business number (SPEC.md §11): a template (optional, or "/name" in the
 * message), then Send. `blocked` explains why texting isn't available (not connected, no number, they replied STOP…).
 */
export function TextComposer({ personId, phones, phoneLabels = {}, templates, from, blocked, taskId, initial = "", compact, onSent, groupsOn, autoExtras = [], line, fromName, lines = [] }: {
  personId: string | null; phones: string[]; phoneLabels?: Record<string, string>; templates: { id: string; name: string }[]; from: string | null; blocked: string | null;
  taskId?: string | null; initial?: string; compact?: boolean; onSent?: (name: string) => void; groupsOn?: boolean; autoExtras?: Extra[];
  /** Whose HQ number it goes from (the owner can pick a teammate's: `lines`, owner request 2026-11-21). */
  line?: string; fromName?: string | null; lines?: { userId: string; name: string; number: string }[];
}) {
  const router = useRouter();
  const [as, setAs] = useState(line ?? lines[0]?.userId ?? "");
  const picked = lines.find((l) => l.userId === as);
  const sendLine = picked ? picked.userId : line;
  const fromNumber = picked?.number ?? from;
  const fromLabel = picked ? picked.name.replace(/^Your number$/, "your number") : fromName ?? "your number";
  const ownLine = !picked ? !fromName : picked.userId === lines[0]?.userId;
  // Every number on the contact starts ticked; × leaves one out (owner request 2026-10-28).
  const [skip, setSkip] = useState<string[]>([]);
  const chosen = phones.filter((n) => !skip.includes(n));
  const to = chosen[0] ?? "";
  // Each number shows whose it is; only when two would read the same is the number added.
  const nameFor = (n: string) => { const nm = phoneLabels[n]; return nm && phones.filter((x) => phoneLabels[x] === nm).length === 1 ? nm : nm ? `${nm} · ${formatPhone(n)}` : formatPhone(n); };
  // Others to send the same text to: one group text when group texting is on (starting with the contact's other
  // numbers and the owner's cell), otherwise each gets their own text.
  const [extras, setExtras] = useState<Extra[]>(autoExtras);
  const [templateId, setTemplateId] = useState("");
  const [body, setBody] = useState(initial);
  const [photos, setPhotos] = useState<string[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [sureBlank, setSureBlank] = useState(false); // blank merge fields: Send asks once (owner 2026-12-22)
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  // The one-line box shrinks back after sending.
  useEffect(() => { if (compact && !body && box.current) box.current.style.height = ""; }, [compact, body]);
  const slash = useSlashTemplates({ box, value: body, templates, onChoose: (tid, a, b) => start(async () => {
    const r = await fillTextTemplate({ personId, templateId: tid });
    if (!r.ok) { setError(r.error); return; }
    const next = body.slice(0, a) + r.data!.body + body.slice(b);
    setBody(next); setTemplateId(tid); setMissing(r.data!.missing);
    const at = a + r.data!.body.length;
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(at, at); });
  }) });

  if (blocked) return <p className="mt-2 rounded-md bg-sunken px-3 py-2 text-sm muted">{blocked}</p>;
  if (!phones.length) return <p className="mt-2 rounded-md bg-sunken px-3 py-2 text-sm muted">No phone number on file. Add one to their contact first.</p>;

  const pick = (tid: string) => {
    setTemplateId(tid); setError("");
    if (!tid) return;
    start(async () => {
      const r = await fillTextTemplate({ personId, templateId: tid });
      if (!r.ok) { setError(r.error); return; }
      setBody(r.data!.body); setMissing(r.data!.missing);
    });
  };
  const send = () => {
    if (missing.length && !sureBlank) { setSureBlank(true); return; }
    setSureBlank(false); sendNow();
  };
  const sendNow = () => start(async () => {
    setError(""); setNotice("");
    if (!to) { setError("Pick at least one of their numbers."); return; }
    if (groupsOn && chosen.length + extras.length > 1) {
      const g = await sendTextGroup({ numbers: [...chosen, ...extras.map((x) => x.value)], body, personId, taskId: taskId ?? null, media: photos, line: sendLine });
      if (!g.ok) { setError(g.error); return; }
      setNotice(`Sent as a group text to ${chosen.length + extras.length} people.`);
      setBody(""); setPhotos([]); setTemplateId(""); setMissing([]); router.refresh(); onSent?.("the group");
      return;
    }
    const r = await sendText({ personId, to, body, taskId: taskId ?? null, media: photos, line: sendLine });
    if (!r.ok) { setError(r.error); return; }
    const names = [r.data!.name], failed: string[] = [];
    for (const n of chosen.slice(1)) {
      const e = await sendText({ personId, to: n, body, media: photos, line: sendLine });
      if (e.ok) names.push(formatPhone(n)); else failed.push(`${formatPhone(n)}: ${e.error}`);
    }
    for (const x of extras) {
      const e = await sendText({ personId: x.personId, to: x.value, body, typed: !x.personId, media: photos, line: sendLine });
      if (e.ok) names.push(e.data!.name); else failed.push(`${x.label}: ${e.error}`);
    }
    setNotice(`Sent to ${names.join(", ")}.`); if (failed.length) setError(`Not sent to ${failed.join("; ")}`);
    setBody(""); setPhotos([]); setTemplateId(""); setMissing([]); setExtras([]); router.refresh(); onSent?.(r.data!.name);
  });
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    slash.onKeyDown(e);
    // Ctrl/⌘ + Enter sends, like most chat apps; plain Enter makes a new line.
    if (!e.defaultPrevented && e.key === "Enter" && (e.metaKey || e.ctrlKey) && (body.trim() || photos.length) && !pending) { e.preventDefault(); send(); }
  };
  const recipients = (
    <div className="flex flex-wrap items-center gap-1.5">
      {phones.length > 1 && <span className="text-sm font-semibold">To</span>}
      {phones.length > 1 && phones.map((n) => skip.includes(n)
        ? <button key={n} type="button" className="rounded-full border border-dashed border-misty px-2 py-0.5 text-sm muted hover:text-charcoal" onClick={() => setSkip(skip.filter((x) => x !== n))} title={`Add ${formatPhone(n)} back`}>+ {nameFor(n)}</button>
        : <span key={n} title={formatPhone(n)} className="flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-sm font-semibold text-accent">{nameFor(n)}
            <button type="button" aria-label={`Remove ${nameFor(n)}`} className="px-0.5 hover:text-bad" onClick={() => setSkip([...skip, n])}>×</button></span>)}
      <ExtraChips extras={extras} onRemove={(v) => setExtras(extras.filter((x) => x.value !== v))} />
      {!compact && <AddRecipient mode="phone" exclude={[...phones, ...extras.map((x) => x.value)]} onAdd={(x) => setExtras([...extras, x])} />}
      {chosen.length + extras.length > 1 && <span className="text-xs muted">{groupsOn ? "Sends as one group text; everyone sees the replies." : "Each person gets their own text; replies come back separately."}</span>}
    </div>
  );
  const count = body.length > 160 ? `${body.length} characters (${Math.ceil(body.length / 153)} texts)` : `${body.length}/160`;
  const buttons = (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {compact && <span className="w-48 max-md:hidden"><TemplateSearch templates={templates} value={templateId} disabled={pending} onPick={pick} emptyLabel="Template" noneLabel="No text templates yet" /></span>}
      <TextPhotoButton photos={photos} onChange={setPhotos} disabled={pending} />
      <EmojiButton box={box} value={body} onChange={setBody} />
      {body && <button type="button" className="btn" disabled={pending} onClick={() => { setBody(""); setTemplateId(""); setMissing([]); }}>Clear</button>}
      {/* Scheduled texts go from your own number, so Schedule is only offered there. */}
      {<ScheduleText line={sendLine ?? null} numbers={[...chosen, ...extras.map((x) => x.value)]} body={body} media={photos} personId={personId} taskId={taskId} disabled={pending || !to || !body.trim()}
        onScheduled={(when) => { setNotice(`Scheduled for ${when}.`); setBody(""); setPhotos([]); setTemplateId(""); setMissing([]); router.refresh(); }} />}
      <button type="button" className="btn btn-primary" disabled={pending || (!body.trim() && !photos.length) || !to} onClick={send} onBlur={() => setSureBlank(false)}>{pending ? "Sending…" : sureBlank ? "Send anyway?" : compact ? "Send" : "Send text"}</button>
    </span>
  );
  return (
    <div className={`flex flex-col gap-2 ${compact ? "" : "mt-2"}`}>
      {/* Messages uses the compact version: one message box, then one row of tools (owner-approved cleanup 2026-10-28). */}
      {(!compact || phones.length > 1 || extras.length > 0) && recipients}
      {!compact && <label className="label">Template<TemplateSearch templates={templates} value={templateId} disabled={pending} onPick={pick} noneLabel="No text templates yet" /></label>}
      {/* Messages: a one-line box that grows as you type (up to about 6 lines), tools beside it (owner request 2026-10-28). */}
      <div className={compact ? "flex flex-wrap items-end gap-2" : ""}>
        <div className={`relative ${compact ? "min-w-[240px] flex-1" : ""}`}>
          <textarea ref={box} aria-label="Text message" placeholder={compact ? "Write your text… (type / for a template)" : "Write a text, or type / and a template name"} className={`input w-full font-normal ${compact ? "max-h-40 min-h-[40px] resize-none py-2 max-md:rounded-[20px] max-md:text-[16px]" : "min-h-24"}`} rows={compact ? 1 : undefined} value={body} maxLength={MAX_TEXT}
            onChange={(e) => { setBody(e.target.value); slash.track(); if (compact) { e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`; } }} onKeyDown={onKey} onKeyUp={slash.track} onClick={slash.track} />
          {slash.menu}
        </div>
        {compact && buttons}
      </div>
      <TextPhotoPreviews photos={photos} onChange={setPhotos} />
      {missing.length > 0 && <p role="alert" className="rounded-md bg-[#fdf3dc] px-3 py-2 text-sm font-semibold text-[#9a6400]">⚠ Missing (nothing on file): {missing.join(", ")}. Those lines were left out. Fill them in and pick the template again, or send without them.</p>}
      {/* Phone (owner request 2026-11-02): Messages keeps just the message box and one row of buttons; "/" still finds templates. */}
      <div className={`flex flex-wrap items-center justify-between gap-2 ${compact ? "max-md:hidden" : ""}`}>
        <span className="flex flex-wrap items-center gap-x-2 text-xs muted">
          {lines.length > 1
            ? <label className="flex items-center gap-1">From<select aria-label="Send from" className="rounded border border-misty bg-white px-1 py-0.5 text-xs font-semibold text-charcoal" value={as} onChange={(e) => setAs(e.target.value)}>
                {lines.map((l) => <option key={l.userId} value={l.userId}>{l.name} {formatPhone(l.number)}</option>)}
              </select></label>
            : <>From {fromLabel} {fromNumber ? formatPhone(fromNumber) : ""}</>} · {count}
          {compact && <AddRecipient mode="phone" exclude={[...phones, ...extras.map((x) => x.value)]} onAdd={(x) => setExtras([...extras, x])} />}
        </span>
        {!compact && buttons}
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
    </div>
  );
}
