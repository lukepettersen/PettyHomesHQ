import Link from "next/link";

type Who = { id: string; name: string };

/** Referrals tile on the right of the contact page (owner request 2026-12-16): who referred this contact, and everyone
 *  they've referred, each a link to that contact. Shown only when there's something in it. Edit Referred by in Details. */
export function ReferralsCard({ referredBy, referrer, referrals }: { referredBy: string; referrer: Who | null; referrals: Who[] }) {
  if (!referredBy && !referrer && !referrals.length) return null;
  const link = (w: Who) => <Link href={`/people/${w.id}`} className="font-semibold text-accent hover:underline">{w.name}</Link>;
  return (
    <section className="card p-4" aria-labelledby="referrals-h">
      <div className="flex items-baseline justify-between">
        <h2 id="referrals-h" className="text-lg font-bold">Referrals</h2>
        {referrals.length > 0 && <span className="text-xs muted">{referrals.length} referred</span>}
      </div>
      {(referrer || referredBy) && (
        <p className="mt-1 text-sm"><span className="muted">Referred by </span>{referrer ? link(referrer) : <b>{referredBy}</b>}</p>
      )}
      {referrals.length > 0 && (
        <>
          <h3 className="mt-2 text-xs font-semibold uppercase tracking-wide muted">Referred</h3>
          <ul className="mt-1">
            {referrals.map((r) => <li key={r.id} className="border-t border-misty/60 py-1.5 text-sm first:border-0">{link(r)}</li>)}
          </ul>
        </>
      )}
    </section>
  );
}
