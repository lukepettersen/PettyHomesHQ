"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ReferralRow } from "@/server/referrals";
import { linkReferrals, markNotInHq } from "./actions";

type Pick = { id: string; name: string };

/** Admin → Link referrals: one row per contact with a typed "Referred by"; the suggested match is picked already. */
export function ReferralsClient({ rows }: { rows: ReferralRow[] }) {
  const router = useRouter();
  const [picks, setPicks] = useState<Record<string, Pick | null>>(() => Object.fromEntries(rows.map((r) => [r.id, r.suggested])));
  const [showSkipped, setShowSkipped] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const open = rows.filter((r) => !r.notInHq), skipped = rows.filter((r) => r.notInHq);
  const ready = open.filter((r) => picks[r.id]);

  const link = (list: ReferralRow[]) => start(async () => {
    setError(""); setNote("");
    const res = await linkReferrals({ links: list.flatMap((r) => (picks[r.id] ? [{ personId: r.id, referrerId: picks[r.id]!.id }] : [])) });
    if (!res.ok) { setError(res.error); return; }
    setNote(`Linked ${res.data?.linked ?? 0}.`);
    router.refresh();
  });
  const skip = (r: ReferralRow, on: boolean) => start(async () => {
    setError(""); const res = await markNotInHq({ personId: r.id, on });
    if (!res.ok) setError(res.error); else router.refresh();
  });

  if (!rows.length) return <p className="card p-6 text-sm">Every &quot;Referred by&quot; is linked to a contact. Nothing to do.</p>;
  const list = showSkipped ? skipped : open;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <b>{open.length} to link</b>
        <button type="button" className="btn btn-primary" disabled={pending || !ready.length} onClick={() => link(ready)}>
          {pending ? "Linking…" : `Link all ${ready.length} picked`}
        </button>
        {skipped.length > 0 && (
          <button type="button" className="btn ml-auto text-sm" onClick={() => setShowSkipped(!showSkipped)}>
            {showSkipped ? "Back to the list" : `Not in HQ (${skipped.length})`}
          </button>
        )}
        {note && <span role="status" className="text-sm font-semibold text-accent">{note}</span>}
        {error && <span role="alert" className="text-sm text-bad">{error}</span>}
      </div>
      <div className="card divide-y divide-misty">
        {list.map((r) => (
          <div key={r.id} className="grid grid-cols-1 items-center gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto]">
            <Link href={`/people/${r.id}`} className="font-semibold hover:underline">{r.name}</Link>
            <span className="text-sm"><span className="muted">Referred by </span>&quot;{r.typed}&quot;</span>
            {r.notInHq ? <span className="text-sm muted">Marked not in HQ</span> : <Picker row={r} pick={picks[r.id] ?? null} onPick={(p) => setPicks((x) => ({ ...x, [r.id]: p }))} />}
            <span className="flex gap-1">
              {r.notInHq ? <button type="button" className="btn text-sm" disabled={pending} onClick={() => skip(r, false)}>List again</button> : <>
                <button type="button" className="btn btn-primary text-sm" disabled={pending || !picks[r.id]} onClick={() => link([r])}>Link</button>
                <button type="button" className="btn text-sm" disabled={pending} title="Someone who isn't a contact: keep the typed name" onClick={() => skip(r, true)}>Not in HQ</button>
              </>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

/** The suggested contact, other close matches, or search all contacts. */
function Picker({ row, pick, onPick }: { row: ReferralRow; pick: Pick | null; onPick: (p: Pick | null) => void }) {
  const [searching, setSearching] = useState(!row.matches.length);
  const [q, setQ] = useState(row.typed);
  const [found, setFound] = useState<Pick[]>([]);
  const [done, setDone] = useState(""); // the search the results are for
  const seq = useRef(0);
  useEffect(() => {
    if (!searching) return;
    const n = ++seq.current, term = q.trim();
    const t = setTimeout(async () => {
      if (term.length < 2) { if (n === seq.current) setFound([]); return; }
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { cache: "no-store" });
        const j = r.ok ? ((await r.json()) as { results: Pick[] }) : { results: [] };
        if (n === seq.current) { setFound(j.results.filter((x) => x.id !== row.id).map((x) => ({ id: x.id, name: x.name }))); setDone(term); }
      } catch { /* offline */ }
    }, 200);
    return () => clearTimeout(t);
  }, [q, searching, row.id]);

  if (pick && !searching) return (
    <span className="flex items-center gap-2 text-sm">
      <span className="rounded-md bg-accent-soft px-2 py-1 font-semibold text-accent">→ {pick.name}</span>
      {row.matches.length > 1 && (
        <select aria-label={`Other matches for ${row.name}`} className="input w-auto py-1 text-sm" value={pick.id} onChange={(e) => onPick(row.matches.find((m) => m.id === e.target.value) ?? pick)}>
          {row.matches.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      )}
      <button type="button" className="text-xs muted underline" onClick={() => { setSearching(true); onPick(null); }}>Search</button>
    </span>
  );
  return (
    <span className="relative flex flex-col">
      <input aria-label={`Find the contact who referred ${row.name}`} className="input py-1 text-sm" value={q} placeholder="Search your contacts" onChange={(e) => setQ(e.target.value)} />
      {found.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-auto rounded-md border border-misty bg-white py-1 text-sm">
          {found.map((f) => <li key={f.id}><button type="button" className="w-full px-2.5 py-1 text-left hover:bg-sunken" onClick={() => { onPick(f); setSearching(false); }}>{f.name}</button></li>)}
        </ul>
      )}
      {!found.length && q.trim().length >= 2 && done === q.trim() && <span className="mt-1 text-xs muted">No contact by that name. Mark Not in HQ, or add them first.</span>}
    </span>
  );
}
