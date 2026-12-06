import Link from "next/link";
import { requireUser } from "@/server/auth";
import { loadReports } from "@/server/errorReports";
import { explain, lower, summarize, type Cause } from "@/lib/errorReports";

export const dynamic = "force-dynamic";

// Admin → Problems (owner request 2026-12-06): each error screen someone saw, HQ restarts and server errors, with the
// likely cause worked out from what happened around the same time. Owner only, checked here on the server.
const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/ (AM|PM)$/, (m) => m.trim().toLowerCase());
const TONE: Record<Cause, string> = {
  connection: "bg-misty", offline: "bg-misty", update: "bg-misty", outdated: "bg-misty",
  restart: "bg-amber-100 text-amber-900", serverBug: "bg-red-100 text-red-900", pageBug: "bg-red-100 text-red-900",
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!(await requireUser()).isOwner) return <div className="card p-6"><h1 className="text-xl font-extrabold">Problems</h1><p className="mt-1 text-sm muted">Only Luke can see this page.</p></div>;
  const sp = await searchParams;
  const days = sp.days === "30" ? 30 : sp.days === "1" ? 1 : 7;
  const all = await loadReports(days);
  const sum = summarize(all);
  const shown = all.filter((r) => sp.all === "1" || r.kind !== "start" || explain(r, all).cause === "restart");
  const pill = (on: boolean) => (on ? "inline-flex rounded-full bg-charcoal px-2.5 py-0.5 text-xs font-semibold text-white" : "chip hover:bg-misty");
  const href = (o: { days?: number; all?: boolean }) => `/admin/problems?days=${o.days ?? days}${(o.all ?? sp.all === "1") ? "&all=1" : ""}`;
  return (
    <>
      <h1 className="text-2xl font-extrabold">Problems</h1>
      <p className="mb-4 mt-1 text-sm muted">When someone hits an error screen, HQ records it here and works out the likely cause. Times are Central.</p>
      <div className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        <Link className={pill(days === 1)} href={href({ days: 1 })}>Today</Link>
        <Link className={pill(days === 7)} href={href({ days: 7 })}>7 days</Link>
        <Link className={pill(days === 30)} href={href({ days: 30 })}>30 days</Link>
        <Link className="ml-auto link text-xs" href={href({ all: sp.all !== "1" })}>{sp.all === "1" ? "Hide updates" : "Show updates too"}</Link>
      </div>
      <div className="card mb-4 p-4">
        <p className="font-bold">{sum.headline}</p>
        {sum.total > 0 && (
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>{sum.byCause.map((c) => `${c.n} × ${lower(c.label)}`).join(" · ")}</span>
            {sum.byPerson.length > 0 && <span className="muted">Error screens: {sum.byPerson.map((p) => `${p.who} ${p.n}`).join(" · ")}</span>}
          </div>
        )}
      </div>
      <div className="card">
        {shown.length ? (
          <ul className="divide-y divide-misty">
            {shown.map((r) => {
              const e = explain(r, all);
              const what = r.kind === "start" ? "HQ's server started" : r.kind === "server" ? "Server error" : `${r.who ?? "Someone"} saw an error screen${r.autoReloaded ? " (it reloaded itself)" : ""}`;
              const details = [r.page && `Page: ${r.page}`, r.device, r.name && r.message ? `${r.name}: ${r.message}` : r.message, r.digest && `Error code: ${r.digest}`, r.memoryMb != null && `Server memory: ${r.memoryMb} MB`].filter(Boolean);
              return (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="muted">{when(r.at)}</span>
                    <b>{what}</b>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[e.cause]}`}>{e.title}</span>
                  </div>
                  <p className="mt-1">{e.why}</p>
                  <p className="mt-0.5 muted">{e.fix}</p>
                  {details.length > 0 && (
                    <details className="mt-1 text-xs muted">
                      <summary className="cursor-pointer">Details</summary>
                      <p className="mt-1 break-words select-all">{details.join(" · ")}</p>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p className="p-6 text-center muted">Nothing recorded in this time. 🎉</p>}
      </div>
      <p className="mt-2 text-xs muted">Kept 30 days. Only the page&apos;s address and the error&apos;s wording are recorded, never what was on the page.</p>
    </>
  );
}
