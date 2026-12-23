"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SaveBar } from "@/components/SaveBar";
import { saveOfferAlerts } from "./actions";

type Member = { id: string; name: string; email: string };

/** Checkboxes for the team and a list of extra addresses; Save changes / Discard. */
export function OfferAlertsClient({ team, picked, extra }: { team: Member[]; picked: string[] | null; extra: string[] }) {
  // Never saved: everyone is ticked, and whoever submits is skipped (how it worked before this page).
  const start0 = { ids: picked ?? team.map((t) => t.id), extra: extra.join("\n") };
  const [ids, setIds] = useState(start0.ids);
  const [more, setMore] = useState(start0.extra);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const dirty = picked === null || JSON.stringify([...ids].sort()) !== JSON.stringify([...start0.ids].sort()) || more.trim() !== start0.extra.trim();
  const toggle = (id: string) => setIds((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const save = () => start(async () => {
    setError("");
    const r = await saveOfferAlerts({ userIds: ids, extra: more.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean) });
    if (!r.ok) setError(r.error); else router.refresh();
  });
  return (
    <section className="card max-w-xl space-y-5 p-5">
      {picked === null && <p className="rounded-md bg-sunken px-3 py-2 text-sm">Not set up yet: right now each offer alerts everyone except whoever submitted it. Save to use the choices below.</p>}
      <fieldset>
        <legend className="font-bold">Team</legend>
        <p className="mb-2 text-sm muted">Ticked people get every alert, even when they&apos;re the one who submitted it.</p>
        {team.map((t) => (
          <label key={t.id} className="flex items-center gap-2 py-1">
            <input type="checkbox" checked={ids.includes(t.id)} onChange={() => toggle(t.id)} />
            <span className="font-semibold">{t.name}</span><span className="text-sm muted">{t.email}</span>
          </label>
        ))}
      </fieldset>
      <label className="block">
        <span className="font-bold">Other email addresses</span>
        <span className="mb-2 block text-sm muted">One per line, for example an assistant bot&apos;s inbox.</span>
        <textarea className="input min-h-24 w-full" value={more} onChange={(e) => setMore(e.target.value)} placeholder="name@example.com" />
      </label>
      <SaveBar dirty={dirty} pending={pending} error={error} onDiscard={() => { setIds(start0.ids); setMore(start0.extra); setError(""); }} onSave={save} />
    </section>
  );
}
