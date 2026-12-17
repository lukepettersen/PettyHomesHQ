// Contact fields the Claude app connector can set (owner request 2026-12-17): stage, follow-up, assigned to, type,
// address, plus name / phone / email on update_contact. Checks each value against what HQ already has (stages,
// follow-up options, teammates, contact types) and says clearly when one doesn't exist. Pure, tested in
// contactFields.test.ts; saved by src/server/contactFields.ts the same way the contact page's Details save does.
import { PARTNER_TYPES } from "./partners";
import { normalizeEmail, normalizePhone } from "./normalize";

export const CLIENT_TYPE = "Client / sphere";

export type ContactOptions = {
  stages: { id: string; name: string }[];
  followUpDays: number[];
  team: { id: string; name: string }[];
};

export type AddressIn = { street?: unknown; city?: unknown; state?: unknown; zip?: unknown };

/** What to change; a key that's missing means leave it alone. partnerType null = Client / sphere. */
export type ContactChanges = {
  name?: string; phone?: string; email?: string;
  stageId?: string | null; followUpDays?: number | null; assignedToId?: string; partnerType?: string | null; address?: string;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const given = (a: Record<string, unknown>, k: string) => a[k] !== undefined && a[k] !== null && !(typeof a[k] === "string" && (a[k] as string).trim() === "");
const list = (xs: string[]) => xs.map((x) => `"${x}"`).join(", ");
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** "123 Main St", "Edina", "MN", "55436" → "123 Main St, Edina, MN 55436" (the way addresses read in HQ). */
export function formatAddress(a: AddressIn): string | { error: string } {
  const street = str(a.street), city = str(a.city), state = str(a.state).toUpperCase(), zip = str(a.zip);
  if (!street) return { error: "The address needs a street." };
  if (state && !/^[A-Z]{2}$/.test(state)) return { error: `"${a.state}" isn't a state; use the 2-letter code, like MN.` };
  if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) return { error: `"${a.zip}" isn't a ZIP code.` };
  const tail = [state, zip].filter(Boolean).join(" ");
  return [street, city, tail].filter(Boolean).join(", ").slice(0, 300);
}

/**
 * Checks what Claude sent and turns it into changes. Only fields that were sent are included. `forUpdate` also allows
 * name, phone and email (add_contact handles those itself). Returns an error naming the bad value and the choices.
 */
export function resolveContactFields(a: Record<string, unknown>, o: ContactOptions, forUpdate: boolean): { changes: ContactChanges } | { error: string } {
  const c: ContactChanges = {};
  if (forUpdate) {
    if (given(a, "name")) { const n = str(a.name).replace(/\s+/g, " "); if (n.length > 160) return { error: "That name is too long." }; c.name = n; }
    if (given(a, "phone")) { const n = normalizePhone(str(a.phone)); if (n.length !== 10) return { error: `"${str(a.phone)}" doesn't look like a phone number.` }; c.phone = n; }
    if (given(a, "email")) { const e = str(a.email); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { error: `"${e}" isn't a valid email.` }; c.email = normalizeEmail(e); }
  }
  if (given(a, "stage")) {
    const want = str(a.stage);
    if (/^(none|no stage|not set)$/i.test(want)) c.stageId = null;
    else {
      const s = o.stages.find((x) => key(x.name) === key(want));
      if (!s) return { error: `There's no stage called "${want}" in HQ. Stages: ${list(o.stages.map((x) => x.name))}.` };
      c.stageId = s.id;
    }
  }
  if (given(a, "follow_up_days")) {
    const n = typeof a.follow_up_days === "number" ? a.follow_up_days : Number(str(a.follow_up_days));
    if (n === 0) c.followUpDays = null;
    else if (!Number.isInteger(n) || !o.followUpDays.includes(n)) return { error: `Follow up every ${a.follow_up_days} days isn't an option in HQ. Options: ${o.followUpDays.join(", ")} days (or 0 for none).` };
    else c.followUpDays = n;
  }
  if (given(a, "assigned_to")) {
    const want = str(a.assigned_to).toLowerCase();
    const hits = o.team.filter((t) => t.name.toLowerCase() === want || t.name.toLowerCase().split(/\s+/)[0] === want || t.name.toLowerCase().startsWith(want));
    if (hits.length !== 1) return { error: `${hits.length ? `"${str(a.assigned_to)}" matches more than one teammate` : `There's no teammate called "${str(a.assigned_to)}"`}. Team: ${list(o.team.map((t) => t.name))}.` };
    c.assignedToId = hits[0].id;
  }
  if (given(a, "type")) {
    const want = key(str(a.type));
    if (want === key(CLIENT_TYPE) || want === "client" || want === "sphere") c.partnerType = null;
    else {
      const t = PARTNER_TYPES.find(([k, label]) => key(k) === want || key(label) === want);
      if (!t) return { error: `There's no contact type "${str(a.type)}" in HQ. Types: ${list([CLIENT_TYPE, ...PARTNER_TYPES.map(([, l]) => l)])}.` };
      c.partnerType = t[0];
    }
  }
  if (a.address !== undefined && a.address !== null && a.address !== "") {
    if (typeof a.address !== "object" || Array.isArray(a.address)) return { error: "Give the address as street, city, state and zip." };
    const f = formatAddress(a.address as AddressIn);
    if (typeof f !== "string") return f;
    c.address = f;
  }
  return { changes: c };
}

/** Whether anything would change. */
export const hasChanges = (c: ContactChanges) => Object.keys(c).length > 0;

/** "stage, follow-up and address" for the reply and the activity log (no personal details). */
export function changedList(c: ContactChanges): string {
  const names: Record<keyof ContactChanges, string> = { name: "name", phone: "phone", email: "email", stageId: "stage", followUpDays: "follow-up", assignedToId: "assigned to", partnerType: "type", address: "address" };
  const xs = (Object.keys(c) as (keyof ContactChanges)[]).map((k) => names[k]);
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** Puts the new address in as the mailing address: an address already on file becomes the mailing one; otherwise it
 *  replaces the current mailing address (or is added as Home when there are none). Other addresses stay. */
export function withMailingAddress(rows: { label: string; value: string; mailing: boolean }[], value: string) {
  const same = rows.findIndex((r) => key(r.value) === key(value));
  if (same >= 0) return rows.map((r, i) => ({ ...r, mailing: i === same }));
  if (!rows.length) return [{ label: "Home", value, mailing: true }];
  const main = Math.max(0, rows.findIndex((r) => r.mailing));
  return rows.map((r, i) => (i === main ? { ...r, value, mailing: true } : { ...r, mailing: false }));
}
