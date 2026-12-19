"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded } from "@/server/safe";
import { logActivity } from "@/server/activity";
import { retryPosts } from "@/server/postMaker";

/** Delete a file from the Files card (to Trash; an Admin can restore it for 30 days). */
export async function deleteDocument(id: string) {
  return guarded(null, async (user) => {
    const d = await db.document.update({ where: { id: z.string().min(1).max(40).parse(id), deletedAt: null }, data: { deletedAt: new Date() }, include: { person: { select: { name: true } } } });
    await logActivity(user.id, "delete", "document", d.id, `Moved "${d.name}" (${d.person.name}) to Trash`);
    revalidatePath(`/people/${d.personId}`);
  });
}

/** Star a photo as the cover: the house photo "Make post" checklist steps use (owner request 2026-12-19). One per person. */
export async function setCoverPhoto(id: string, on: boolean) {
  return guarded(null, async (user) => {
    const d = await db.document.findFirstOrThrow({ where: { id: z.string().min(1).max(40).parse(id), deletedAt: null }, include: { person: { select: { name: true } } } });
    await db.$transaction([
      db.document.updateMany({ where: { personId: d.personId, cover: true }, data: { cover: false } }),
      ...(z.boolean().parse(on) ? [db.document.update({ where: { id: d.id }, data: { cover: true } })] : []),
    ]);
    await logActivity(user.id, "update", "document", d.id, `${on ? "Made" : "Unmade"} "${d.name}" the cover photo for ${d.person.name}`);
    if (on) await retryPosts(d.personId);
    revalidatePath(`/people/${d.personId}`);
  });
}
