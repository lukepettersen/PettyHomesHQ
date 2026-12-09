"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { guarded, UserError } from "@/server/safe";
import { applyRenames, loadAllForms } from "@/server/fieldMap";
import { applyPicks, FORMS, type FormId } from "@/lib/fieldMap";
import type { PaSection } from "@/lib/pa";

const key = z.string().regex(/^[A-Za-z]\w{0,40}$/);
const picksSchema = z.record(z.enum(FORMS.map(([f]) => f) as [FormId, ...FormId[]]), z.record(key, z.union([key, z.literal("")])));
const freshKey = (label: string) => `q${label.replace(/[^A-Za-z0-9]/g, "").slice(0, 16)}${Math.random().toString(36).slice(2, 6)}`;

/** Admin → Field map: save which question supplies each fact on each form (SPEC.md §7.5). */
export async function saveFieldMap(input: { picks: unknown }) {
  return guarded("manageUsers", async (user) => {
    const picks = picksSchema.parse(input.picks);
    const forms = await loadAllForms();
    // Check every form first, so a bad pick changes nothing.
    const plans: { form: FormId; sections: PaSection[]; renames: Record<string, string> }[] = [];
    for (const [form] of FORMS) {
      if (!picks[form]) continue;
      try {
        const p = applyPicks(form, forms[form], picks[form]!, freshKey);
        if (Object.keys(p.renames).length) plans.push({ form, ...p });
      } catch (e) { throw new UserError((e as Error).message); }
    }
    let moved = 0;
    for (const p of plans) {
      const sections = p.sections as never;
      if (p.form === "buyerPa" || p.form === "sellerPa") {
        const side = p.form === "buyerPa" ? "buyer" : "seller";
        await db.paForm.upsert({ where: { side }, update: { sections }, create: { side, sections } });
      } else {
        const kind = p.form === "buyerFile" ? "buyer" : "listing";
        await db.fileFormDef.upsert({ where: { kind }, update: { sections }, create: { kind, sections } });
      }
      moved += (await applyRenames(p.form, p.renames, user.id)).moved;
    }
    for (const path of ["/admin/field-map", "/admin/forms", "/admin/file-forms", "/admin/calendar"]) revalidatePath(path);
    return { changed: plans.length, moved };
  });
}
