"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { loadNotInHq, NOT_IN_HQ_KEY } from "@/server/referrals";

const id = z.string().min(1).max(40);

/** Link each contact's "Referred by" to the contact picked (Admin → Link referrals). */
export async function linkReferrals(input: { links: { personId: string; referrerId: string }[] }) {
  return guarded("manageUsers", async (user) => {
    const links = z.array(z.object({ personId: id, referrerId: id })).max(2000).parse(input.links).filter((l) => l.personId !== l.referrerId);
    const refs = new Map((await db.person.findMany({ where: { id: { in: [...new Set(links.map((l) => l.referrerId))] }, deletedAt: null }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    let n = 0;
    for (const l of links) {
      const name = refs.get(l.referrerId);
      if (!name) continue;
      const r = await db.person.updateMany({ where: { id: l.personId, deletedAt: null }, data: { referredById: l.referrerId, referredBy: name } });
      n += r.count;
    }
    if (n) await logActivity(user.id, "update", "person", null, `Linked "Referred by" to a contact on ${n} contact${n === 1 ? "" : "s"}`);
    revalidatePath("/admin/referrals");
    return { linked: n };
  });
}

/** "Not in HQ": stop listing this one (the typed name stays). */
export async function markNotInHq(input: { personId: string; on: boolean }) {
  return guarded("manageUsers", async (user) => {
    const personId = id.parse(input.personId);
    const list = new Set(await loadNotInHq());
    if (input.on) list.add(personId); else list.delete(personId);
    await db.appSetting.upsert({ where: { key: NOT_IN_HQ_KEY }, update: { value: [...list] }, create: { key: NOT_IN_HQ_KEY, value: [...list] } });
    await logActivity(user.id, "update", "person", personId, input.on ? "Marked \"Referred by\" as someone not in HQ" : "Listed \"Referred by\" for linking again");
    revalidatePath("/admin/referrals");
  });
}
