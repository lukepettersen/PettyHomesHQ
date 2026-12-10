import { adminGate } from "../gate";
import { loadReferralReview } from "@/server/referrals";
import { ReferralsClient } from "./ReferralsClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const denied = await adminGate();
  if (denied) return denied;
  const rows = await loadReferralReview();
  return (
    <>
      <h1 className="text-2xl font-extrabold">Link referrals</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm muted">
        Contacts whose &quot;Referred by&quot; is a typed name, not yet linked to a contact. HQ suggests a match: check it and press Link,
        or Link all suggestions at once. Pick a different contact or search if the suggestion is wrong, or mark someone Not in HQ.
      </p>
      <ReferralsClient rows={rows} />
    </>
  );
}
