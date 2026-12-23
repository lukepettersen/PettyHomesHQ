"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded, UserError } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { cleanOfferAlerts, isEmail, OFFER_ALERTS_KEY } from "@/lib/offerAlerts";

const schema = z.object({ userIds: z.array(z.string().max(40)).max(50), extra: z.array(z.string().max(200)).max(20) });

/** Admin → Offer alerts: who is emailed when an offer is submitted. */
export async function saveOfferAlerts(input: z.input<typeof schema>) {
  return guarded("manageUsers", async (user) => {
    const v = schema.parse(input);
    const bad = v.extra.map((s) => s.trim()).filter((s) => s && !isEmail(s));
    if (bad.length) throw new UserError(`That doesn't look like an email address: ${bad[0]}`);
    const team = await db.user.findMany({ where: { id: { in: v.userIds } }, select: { id: true, name: true } });
    const a = cleanOfferAlerts({ userIds: team.map((t) => t.id), extra: v.extra });
    const value = { userIds: a.userIds, extra: a.extra };
    await db.appSetting.upsert({ where: { key: OFFER_ALERTS_KEY }, create: { key: OFFER_ALERTS_KEY, value }, update: { value } });
    await logActivity(user.id, "update", "setting", null, `Offer alerts: ${[...team.map((t) => t.name.split(" ")[0]), ...a.extra].join(", ") || "nobody"}`);
    revalidatePath("/admin/offer-alerts");
  });
}
