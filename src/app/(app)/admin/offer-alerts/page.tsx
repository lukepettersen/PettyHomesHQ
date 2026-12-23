import { adminGate } from "../gate";
import { db } from "@/server/db";
import { cleanOfferAlerts, OFFER_ALERTS_KEY } from "@/lib/offerAlerts";
import { OfferAlertsClient } from "./OfferAlertsClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const denied = await adminGate();
  if (denied) return denied;
  const [saved, team] = await Promise.all([
    db.appSetting.findUnique({ where: { key: OFFER_ALERTS_KEY } }),
    db.user.findMany({ where: { status: { not: "DISABLED" } }, orderBy: [{ isOwner: "desc" }, { name: "asc" }], select: { id: true, name: true, email: true } }),
  ]);
  const a = cleanOfferAlerts(saved?.value);
  return (
    <>
      <h1 className="text-2xl font-extrabold">Offer alerts</h1>
      <p className="mb-4 mt-1 text-sm muted">
        When someone uses <b>Submit offer</b>, HQ emails the people below from the connected Gmail. The subject is
        &quot;New Offer Submitted – <i>client name</i>&quot; and the email has the offer details and a link to the contact.
        The bell and the timeline note don&apos;t change.
      </p>
      <OfferAlertsClient team={team} picked={a.saved ? a.userIds : null} extra={a.extra} />
    </>
  );
}
