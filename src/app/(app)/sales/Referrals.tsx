"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { referrerBoard, type RefPerson, type ReferrerRow } from "@/lib/referralBoard";
import type { SaleView } from "@/server/sales";

// Sales → Referrals (owner request 2026-12-30; SPEC.md §7.6): everyone who has sent the owner business, most deals first.
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const day = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");

export function ReferralsTab({ people, rows }: { people: RefPerson[]; rows: SaleView[] }) {
  const board = useMemo(() => referrerBoard(people, rows), [people, rows]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();
  const shown = board.filter((r) => !needle || `${r.name} ${r.referred.map((x) => x.name).join(" ")}`.toLowerCase().includes(needle));
  const unlinked = board.filter((r) => !r.personId).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <input className="input w-64" placeholder="Search referrers or clients" aria-label="Search referrals" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-sm muted">{board.length} people have referred you · {board.reduce((s, r) => s + r.closed, 0)} closed deals from referrals</span>
      </div>
      {unlinked > 0 && (
        <p className="text-sm muted">
          {unlinked} are typed names not linked to a contact yet. <Link href="/admin/referrals" className="font-semibold text-accent hover:underline">Link referrals</Link> joins them up so their counts are complete.
        </p>
      )}
      {!board.length ? (
        <p className="card p-6 text-sm">No referrals yet. Fill in &quot;Referred by&quot; on a contact&apos;s Details and they&apos;ll show up here.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wider muted">
                <th className="px-3 py-2">Referred by</th>
                <th className="px-3 py-2 text-right">People referred</th>
                <th className="px-3 py-2 text-right">Closed</th>
                <th className="px-3 py-2 text-right">Pending</th>
                <th className="px-3 py-2 text-right">Volume</th>
                <th className="px-3 py-2 text-right">Gross commission</th>
                <th className="px-3 py-2">Last closing</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => <Row key={r.key} r={r} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Row({ r, open, onToggle }: { r: ReferrerRow; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="border-b border-line align-top">
        <td className="px-3 py-2">
          {r.personId
            ? <Link href={`/people/${r.personId}`} className="font-semibold text-accent hover:underline">{r.name}</Link>
            : <span className="font-semibold">{r.name} <span className="font-normal muted">(not linked)</span></span>}
        </td>
        <td className="px-3 py-2 text-right">
          {r.referred.length
            ? <button type="button" className="font-semibold text-accent hover:underline" aria-expanded={open} onClick={onToggle}>{r.referred.length} {open ? "▴" : "▾"}</button>
            : "—"}
        </td>
        <td className="px-3 py-2 text-right">{r.closed || "—"}</td>
        <td className="px-3 py-2 text-right">{r.pending || "—"}</td>
        <td className="px-3 py-2 text-right">{r.volume ? money(r.volume) : "—"}</td>
        <td className="px-3 py-2 text-right">{r.gross ? money(r.gross) : "—"}</td>
        <td className="px-3 py-2">{day(r.lastClose)}</td>
      </tr>
      {open && (
        <tr className="border-b border-line">
          <td colSpan={7} className="px-3 py-2">
            <span className="muted">Referred: </span>
            {r.referred.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/people/${p.id}`} className="text-accent hover:underline">{p.name}</Link></span>)}
          </td>
        </tr>
      )}
    </>
  );
}
