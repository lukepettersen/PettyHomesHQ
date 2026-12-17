import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { logActivity } from "@/server/activity";
import { cleanAddresses } from "@/lib/addresses";
import { formatPhone } from "@/lib/normalize";
import { changedList, hasChanges, resolveContactFields, withMailingAddress, type ContactChanges, type ContactOptions } from "@/lib/contactFields";

// Saves contact fields from the Claude app connector (add_contact extras, update_contact; owner request 2026-12-17)
// the same way the contact page does: Details (stage, follow-up, assigned to, type) like updateDetails, the address
// as the mailing address mirrored into Person.address like updateContactInfo. Never deletes a contact.

export async function contactOptions(): Promise<ContactOptions> {
  const [stages, follow, team] = await Promise.all([
    db.stage.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true } }),
    db.followUpOption.findMany({ orderBy: { position: "asc" }, select: { days: true } }),
    db.user.findMany({ where: { status: { not: "DISABLED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { stages, followUpDays: follow.map((f) => f.days), team };
}

/** Checks the fields against HQ's own values; an error string when one doesn't exist. */
export async function checkContactFields(a: Record<string, unknown>, forUpdate: boolean) {
  return resolveContactFields(a, await contactOptions(), forUpdate);
}

/** Applies checked changes to one contact. Returns what was done, or an error the owner can act on. */
export async function applyContactChanges(userId: string, personId: string, c: ContactChanges, how: string): Promise<{ ok: true; text: string } | { ok: false; text: string }> {
  const p = await db.person.findFirst({ where: { id: personId, deletedAt: null },
    include: { phones: { orderBy: { position: "asc" } }, emails: { orderBy: { position: "asc" } }, addresses: { orderBy: { position: "asc" } } } });
  if (!p) return { ok: false, text: "Unknown contact id: use find_people first." };
  if (!hasChanges(c)) return { ok: true, text: `Nothing to change on ${p.name}.` };

  // A phone or email that's already on someone else would make a duplicate.
  if (c.phone && !p.phones.some((x) => x.normalized === c.phone)) {
    const other = await db.person.findFirst({ where: { deletedAt: null, id: { not: p.id }, phones: { some: { normalized: c.phone } } }, select: { name: true, id: true } });
    if (other) return { ok: false, text: `Not changed: ${formatPhone(c.phone)} is already on ${other.name} (id ${other.id}).` };
  }
  if (c.email && !p.emails.some((x) => x.normalized === c.email)) {
    const other = await db.person.findFirst({ where: { deletedAt: null, id: { not: p.id }, emails: { some: { normalized: c.email } } }, select: { name: true, id: true } });
    if (other) return { ok: false, text: `Not changed: ${c.email} is already on ${other.name} (id ${other.id}).` };
  }

  const ops = [];
  // Phone / email: the new one becomes the main (first) one; an existing match just moves to the top. Others stay.
  if (c.phone) {
    const had = p.phones.find((x) => x.normalized === c.phone);
    const first = p.phones[0];
    if (had) { if (first && first.id !== had.id) ops.push(db.phone.update({ where: { id: had.id }, data: { position: -1 } })); }
    else if (first) ops.push(db.phone.update({ where: { id: first.id }, data: { number: formatPhone(c.phone), normalized: c.phone } }));
    else ops.push(db.phone.create({ data: { personId: p.id, label: "Mobile", number: formatPhone(c.phone), normalized: c.phone, position: 0 } }));
  }
  if (c.email) {
    const had = p.emails.find((x) => x.normalized === c.email);
    const first = p.emails[0];
    if (had) { if (first && first.id !== had.id) ops.push(db.email.update({ where: { id: had.id }, data: { position: -1 } })); }
    else if (first) ops.push(db.email.update({ where: { id: first.id }, data: { address: c.email, normalized: c.email } }));
    else ops.push(db.email.create({ data: { personId: p.id, label: "", address: c.email, normalized: c.email, position: 0 } }));
  }
  let address: string | null | undefined;
  if (c.address) {
    const addr = cleanAddresses(withMailingAddress(p.addresses.map((r) => ({ label: r.label, value: r.value, mailing: r.mailing })), c.address));
    address = addr.primary;
    ops.push(db.address.deleteMany({ where: { personId: p.id } }), db.address.createMany({ data: addr.rows.map((r) => ({ ...r, personId: p.id })) }));
  }
  ops.push(db.person.update({ where: { id: p.id }, data: {
    ...(c.name !== undefined ? { name: c.name } : {}),
    ...(c.stageId !== undefined ? { stageId: c.stageId } : {}),
    ...(c.followUpDays !== undefined ? { followUpDays: c.followUpDays } : {}),
    ...(c.assignedToId !== undefined ? { assignedToId: c.assignedToId } : {}),
    ...(c.partnerType !== undefined ? { partnerType: c.partnerType } : {}),
    ...(address !== undefined ? { address } : {}),
  } }));
  await db.$transaction(ops);
  const what = changedList(c);
  await logActivity(userId, "update", "person", p.id, `Updated ${what} for ${c.name ?? p.name} ${how}`);
  revalidatePath(`/people/${p.id}`);
  return { ok: true, text: `✓ Updated ${what} for ${c.name ?? p.name} (id ${p.id}).` };
}
