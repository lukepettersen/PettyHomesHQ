import "server-only";
import { randomBytes } from "node:crypto";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { db } from "@/server/db";
import { logActivity } from "@/server/activity";
import { getFile, putFile, storageConnected } from "@/server/storage";
import { loadPostTemplates } from "@/server/postTemplates";
import { EMAIL_IMAGE_PREFIX } from "@/lib/emailImages";
import { boxText, dealValues, fitText, pickCover, postFileName, POST_FONTS, type PostField, type PostTemplate } from "@/lib/postTemplates";

// "Make post" checklist steps (owner request 2026-12-19): when the step comes due, HQ draws the post on the server
// (the same drawing as Make post on a deal), using the deal's details and the cover photo on the Files card, saves it
// to the Files card and tells whoever the step is for. Run by the minute timer.

const loaded = new Set<string>();
/** The post fonts from Google Fonts, loaded once (a font that can't load falls back to Arial). */
async function loadFont(family: string) {
  if (loaded.has(family) || family === "Arial") return;
  loaded.add(family);
  try {
    // An older browser name gets plain .ttf files, which the drawing library reads.
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700`, { headers: { "User-Agent": "Mozilla/4.0" } }).then((r) => r.text());
    for (const url of css.match(/https:\/\/fonts\.gstatic\.com\/[^)\s]+/g) ?? []) {
      const res = await fetch(url), buf = Buffer.from((await res.arrayBuffer()) as ArrayBuffer);
      GlobalFonts.register(buf, family);
    }
  } catch { loaded.delete(family); }
}

/** Draws a post: the photo covering its box, the Canva design on top, then each text box. Returns a PNG. */
export async function drawPost(t: PostTemplate, photo: Uint8Array | null, values: Partial<Record<PostField, string>>): Promise<Buffer> {
  await Promise.all([...new Set(t.boxes.map((b) => b.font))].filter((f) => (POST_FONTS as readonly string[]).includes(f)).map(loadFont));
  const canvas = createCanvas(t.width, t.height), c = canvas.getContext("2d");
  c.fillStyle = "#ffffff"; c.fillRect(0, 0, t.width, t.height);
  if (photo) {
    const p = await loadImage(Buffer.from(photo)), box = t.photo ?? { x: 0, y: 0, w: t.width, h: t.height };
    const scale = Math.max(box.w / p.width, box.h / p.height), w = p.width * scale, h = p.height * scale;
    c.save(); c.beginPath(); c.rect(box.x, box.y, box.w, box.h); c.clip();
    c.drawImage(p, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h); c.restore();
  }
  const overlay = await getFile(`${EMAIL_IMAGE_PREFIX}${t.overlay.replace(/^\/api\/img\//, "")}`);
  c.drawImage(await loadImage(Buffer.from(overlay)), 0, 0, t.width, t.height);
  for (const b of t.boxes) {
    const text = boxText(b, values).trim();
    if (!text) continue;
    const weight = b.bold ? 700 : 400, fam = `"${b.font}", Arial, sans-serif`;
    const measure = (s: string, size: number) => { c.font = `${weight} ${size}px ${fam}`; return c.measureText(s).width; };
    const { size, lines } = fitText(text, b.w, b.h, b.size, measure);
    c.font = `${weight} ${size}px ${fam}`; c.fillStyle = b.field === "stars" && b.color === "#ffffff" ? "#f5c518" : b.color; c.textBaseline = "top"; c.textAlign = b.align;
    const x = b.align === "left" ? b.x : b.align === "right" ? b.x + b.w : b.x + b.w / 2;
    const top = b.y + (b.h - lines.length * size * 1.2) / 2;
    lines.forEach((l, i) => c.fillText(l, x, top + i * size * 1.2 + size * 0.1));
  }
  return canvas.toBuffer("image/png");
}

const todayUtc = (now: Date) => {
  const iso = now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return new Date(`${iso}T00:00:00Z`);
};

/** Makes the posts for "Make post" steps due today or earlier, from 8am Central (so the ping doesn't come at night).
 *  A step without a photo waits; adding a photo to their Files card starts it again (`retryPosts`). */
export async function makeDuePosts(now = new Date()): Promise<number> {
  if (!storageConnected() || Number(now.toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" })) < 8) return 0;
  const tasks = await db.task.findMany({
    where: { postState: "pending", postTemplate: { not: null }, completedAt: null, deletedAt: null, dueDate: { lte: todayUtc(now) }, personId: { not: null } },
    take: 5, orderBy: { dueDate: "asc" },
  });
  if (!tasks.length) return 0;
  const templates = await loadPostTemplates();
  let made = 0;
  for (const t of tasks) {
    const tpl = templates.find((x) => x.id === t.postTemplate);
    if (!tpl) { await db.task.update({ where: { id: t.id }, data: { postState: "failed", postError: "Its post template was removed." } }); await tellAssignee(t, `"${t.title}": its post template was removed, so HQ couldn't make the post.`); continue; }
    const docs = await db.document.findMany({ where: { personId: t.personId!, deletedAt: null }, select: { id: true, name: true, key: true, cover: true, createdAt: true } });
    const photo = tpl.photo ? pickCover(docs) : null;
    if (tpl.photo && !photo) {
      await db.task.update({ where: { id: t.id }, data: { postState: "nophoto", postError: "Add a house photo to their Files card (star it as the cover) and HQ makes the post." } });
      await tellAssignee(t, `HQ needs a house photo to make "${t.title}". Add one to their Files card.`);
      continue;
    }
    try {
      const [file, pa, person] = await Promise.all([
        t.fileId ? db.clientFile.findUnique({ where: { id: t.fileId }, select: { address: true, price: true, info: true } }) : null,
        t.paId ? db.purchaseAgreement.findUnique({ where: { id: t.paId }, select: { address: true, price: true } }) : null,
        db.person.findUnique({ where: { id: t.personId! }, select: { name: true } }),
      ]);
      const info = file?.info && typeof file.info === "object" && !Array.isArray(file.info) ? (file.info as Record<string, unknown>) : {};
      const values = dealValues({ address: pa?.address ?? file?.address ?? null, price: pa?.price ?? file?.price ?? null, info, personName: person?.name ?? "" });
      const png = await drawPost(tpl, photo ? await getFile(photo.key) : null, values);
      const name = postFileName(tpl.name, values.address ?? "");
      const key = `people/${t.personId}/${randomBytes(9).toString("base64url")}-${name.replace(/ /g, "_")}`;
      await putFile(key, new Uint8Array(png), "image/png");
      const doc = await db.document.create({ data: { personId: t.personId!, name, size: png.length, contentType: "image/png", key } });
      await db.task.update({ where: { id: t.id }, data: { postState: "made", postError: null, notes: `${t.notes ? `${t.notes}\n` : ""}HQ made the post: ${name} (on their Files card).` } });
      const who = t.assigneeId ?? (await db.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id;
      if (who) await logActivity(who, "create", "document", doc.id, `Made post "${name}" for ${person?.name ?? "a contact"}`);
      await tellAssignee(t, `Your post is ready: ${name}${person ? ` · ${person.name}` : ""}`, `/api/documents/${doc.id}`);
      made++;
    } catch (e) {
      await db.task.update({ where: { id: t.id }, data: { postState: "failed", postError: (e instanceof Error ? e.message : "The post couldn't be drawn.").slice(0, 200) } });
      await tellAssignee(t, `HQ couldn't make the post for "${t.title}". Use Make post on the deal instead.`);
    }
  }
  return made;
}

async function tellAssignee(t: { assigneeId: string | null; personId: string | null }, text: string, link?: string) {
  const to = t.assigneeId ?? (await db.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id;
  if (to) await db.notification.create({ data: { toId: to, personId: t.personId, alert: true, text: text.slice(0, 300), link: link ?? (t.personId ? `/people/${t.personId}` : null) } });
}

/** A photo was added or starred on someone's Files card: their posts waiting on a photo try again. */
export async function retryPosts(personId: string) {
  await db.task.updateMany({ where: { personId, postState: "nophoto", completedAt: null, deletedAt: null }, data: { postState: "pending", postError: null } });
}
