// Admin → Offer alerts (owner request 2026-12-23): who is emailed when an offer is submitted with Submit offer.
// Saved in AppSetting `offer.alerts`. Never saved = everyone on the team except whoever submitted it (the old behavior).
export const OFFER_ALERTS_KEY = "offer.alerts";
export type OfferAlerts = { userIds: string[]; extra: string[]; saved: boolean };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s: string) => EMAIL.test(s.trim());

export function cleanOfferAlerts(v: unknown): OfferAlerts {
  if (!v || typeof v !== "object") return { userIds: [], extra: [], saved: false };
  const o = v as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
  return {
    userIds: [...new Set(list(o.userIds))].slice(0, 50),
    extra: [...new Set(list(o.extra).map((s) => s.trim().toLowerCase()).filter(isEmail))].slice(0, 20),
    saved: true,
  };
}

/** Teammates who get the in-app alerts (bell, pop-up, phone notification): the same people as the email. */
export function offerAlertUserIds(a: OfferAlerts, team: { id: string }[], submitterId: string): string[] {
  return (a.saved ? team.filter((t) => a.userIds.includes(t.id)) : team.filter((t) => t.id !== submitterId)).map((t) => t.id);
}

/** Who gets the email: teammates by id (with their email) and any extra addresses, without repeats. */
export function offerAlertTo(a: OfferAlerts, team: { id: string; email: string }[], submitterId: string): string[] {
  const people = a.saved ? team.filter((t) => a.userIds.includes(t.id)) : team.filter((t) => t.id !== submitterId);
  return [...new Set([...people.map((t) => t.email.toLowerCase()), ...a.extra])];
}

/** "New Offer Submitted – Nicole & Garrett Hess" */
export const offerAlertSubject = (client: string) => `New Offer Submitted – ${client}`;
