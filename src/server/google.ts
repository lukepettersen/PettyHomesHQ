import "server-only";
import { db } from "@/server/db";
import { seal, unseal } from "@/server/crypto";
import { isoFromDate } from "@/lib/normalize";
import { contractEvents } from "@/lib/contractInvites";
import { inviteContext, loadInviteRules } from "@/server/contractInvites";
import { acceptForTeam, apptEvent, contractKey, inviteeEmails, type GEvent } from "@/lib/calendar";
import { addressesIn, buildMime, messageFullText, messageText, buildMimeRaw, type Attachment } from "@/lib/email";
import { splitCouple } from "@/lib/normalize";
import { logActivity } from "@/server/activity";
import { callChanged, consultChanged } from "@/server/automation";

// Google Calendar (SPEC.md §12). Off until configured: every call here quietly does nothing when Google
// isn't connected, and a Google error never stops HQ from saving.

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const hasScope = (c: { scopes: string } | null, scope: string) => !!c && c.scopes.split(/\s+/).includes(scope);
export const googleKeysSet = () => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;
export const redirectUri = () => `${(process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "")}/api/google/callback`;

export async function calendarConnection() {
  if (!googleKeysSet()) return null;
  const c = await db.googleConnection.findUnique({ where: { id: "calendar" } });
  // Google doesn't always say which account approved (Calendar events access can't read it): use the HQ user who connected.
  if (c && !c.email) c.email = (await db.user.findUnique({ where: { id: c.userId }, select: { email: true } }))?.email ?? "";
  return c;
}

/** Swaps the one-time code from Google's consent screen for a refresh token, and stores it encrypted. */
export async function connectWithCode(code: string, userId: string, id = "calendar") {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(), grant_type: "authorization_code" }),
  });
  const tok = await r.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!r.ok || !tok.refresh_token || !tok.access_token) throw new Error(tok.error ?? "Google didn't return a refresh token");
  // Which account approved: Gmail's profile when reading Gmail was allowed, else the connecting HQ user (filled in on read).
  const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${tok.access_token}` } }).catch(() => null);
  const email = prof?.ok ? ((await prof.json()) as { emailAddress?: string }).emailAddress ?? "" : "";
  // Your own Gmail (owner request 2026-10-27) must be your own HQ address, so nobody sends as someone else.
  if (id !== "calendar") {
    const me = (await db.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email?.toLowerCase();
    if (!email || email.toLowerCase() !== me) throw new Error("wrong account");
  }
  await db.googleConnection.upsert({ where: { id }, update: { userId, email, refreshToken: seal(tok.refresh_token), scopes: tok.scope ?? "" }, create: { id, userId, email, refreshToken: seal(tok.refresh_token), scopes: tok.scope ?? "" } });
  cached.set(id, { token: tok.access_token, until: Date.now() + (tok.expires_in ?? 3000) * 1000 - 60000 });
  return email;
}

export async function disconnect() {
  const c = await db.googleConnection.findUnique({ where: { id: "calendar" } });
  if (!c) return;
  try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(unseal(c.refreshToken))}`, { method: "POST" }); } catch { /* already revoked */ }
  await db.googleConnection.delete({ where: { id: "calendar" } });
  cached.delete("calendar");
}

// Access tokens per connection: "calendar" (the shared account) or "gmail:<user id>" (someone's own Gmail).
const cached = new Map<string, { token: string; until: number }>();
async function accessToken(id = "calendar"): Promise<string | null> {
  const hit = cached.get(id);
  if (hit && hit.until > Date.now()) return hit.token;
  const c = id === "calendar" ? await calendarConnection() : googleKeysSet() ? await db.googleConnection.findUnique({ where: { id } }) : null;
  if (!c) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: unseal(c.refreshToken), client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, grant_type: "refresh_token" }),
  });
  const tok = await r.json() as { access_token?: string; expires_in?: number };
  if (!r.ok || !tok.access_token) { console.error(`Google (${id === "calendar" ? "shared" : "own Gmail"}): token refresh failed`, r.status); return null; }
  cached.set(id, { token: tok.access_token, until: Date.now() + (tok.expires_in ?? 3000) * 1000 - 60000 });
  return tok.access_token;
}

/** Does Google still let HQ in with the shared connection? (Admin → Integrations shows "Reconnect Google" when not.) */
export async function googleWorks(): Promise<boolean> {
  return !!(await accessToken().catch(() => null));
}

async function call(method: string, path: string, body?: unknown): Promise<Response | null> {
  const token = await accessToken();
  if (!token) return null;
  return fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
}

/** Everyone on the team who can sign in, for marking their invites accepted on new events. */
const teamEmailList = async () => (await db.user.findMany({ where: { status: { not: "DISABLED" } }, select: { email: true } })).map((u) => u.email);

/** Creates or updates the event for an HQ item; invites go out to attendees. */
async function upsertEvent(key: string, ev: GEvent) {
  const link = await db.calendarLink.findUnique({ where: { key } });
  if (link) {
    const r = await call("PATCH", `/${encodeURIComponent(link.eventId)}?sendUpdates=all`, ev);
    if (r?.ok) return;
    if (r && r.status !== 404 && r.status !== 410) { console.error("Google Calendar: update failed", r.status); return; }
  }
  const r = await call("POST", "?sendUpdates=all", acceptForTeam(ev, await teamEmailList()));
  if (!r) return;
  if (!r.ok) { console.error("Google Calendar: create failed", r.status); return; }
  const { id } = (await r.json()) as { id: string };
  await db.calendarLink.upsert({ where: { key }, update: { eventId: id }, create: { key, eventId: id } });
}

async function deleteEvent(key: string) {
  const link = await db.calendarLink.findUnique({ where: { key } });
  if (!link) return;
  const r = await call("DELETE", `/${encodeURIComponent(link.eventId)}?sendUpdates=all`);
  if (r && !r.ok && r.status !== 404 && r.status !== 410) { console.error("Google Calendar: delete failed", r.status); return; }
  if (r) await db.calendarLink.delete({ where: { key } });
}

const safely = async (what: string, fn: () => Promise<void>) => {
  try { if (await calendarConnection()) await fn(); } catch (e) { console.error(`Google Calendar: ${what} failed`, e instanceof Error ? e.message : "unknown"); }
};
const team = () => db.user.findMany({ where: { status: { not: "DISABLED" } }, select: { name: true, email: true } });

/** Puts an appointment on the calendar (or removes it if it was deleted). */
export function syncAppointment(id: string) {
  return safely("appointment sync", async () => {
    const a = await db.appointment.findUnique({ where: { id }, include: { person: { include: { emails: { orderBy: { position: "asc" } } } } } });
    if (!a || a.deletedAt || a.person.deletedAt) { await deleteEvent(`appt:${id}`); return; }
    const invitees = Array.isArray(a.invitees) ? (a.invitees as string[]) : [];
    const people = inviteeEmails(invitees, await team(), { firstName: splitCouple(a.person.name)[0].trim(), emails: a.person.emails.map((e) => ({ address: e.address, label: e.label })) });
    await upsertEvent(`appt:${id}`, apptEvent({ title: a.title, date: isoFromDate(a.date), start: a.start, end: a.end, location: a.location }, people, "")); // no description: clients see it (owner 2026-11-03)
  });
}

/**
 * Contract dates on the calendar while the contract is active: inspection appointment, inspection and
 * Written Statement deadlines, Close Date HOLD. Only the team and the client are invited, never partners
 * (lenders, title, the other agent): owner decision 2026-10-14.
 */
export function syncContract(paId: string) {
  return safely("contract sync", async () => {
    const pa = await db.purchaseAgreement.findUnique({ where: { id: paId }, include: { file: { include: { person: { include: { emails: true } } } } } });
    const prefix = `pa:${paId}:`;
    const existing = (await db.calendarLink.findMany({ where: { key: { startsWith: prefix } } })).map((l) => l.key);
    const active = pa && pa.state === "active" && !pa.deletedAt && !pa.file.deletedAt && !pa.file.person.deletedAt;
    const wanted = new Map<string, GEvent>();
    if (active) {
      // Which dates, titles, times and guests come from Admin → Calendar invites. Partners are never invited.
      const teamEmails = (await team()).map((t) => ({ email: t.email, name: t.name }));
      const clientEmails = pa.file.person.emails.map((e) => ({ email: e.address, name: pa.file.person.name }));
      for (const e of contractEvents(await loadInviteRules(), inviteContext(pa, pa.file.person.name))) {
        const guests = [...(e.team ? teamEmails : []), ...(e.client ? clientEmails : [])];
        wanted.set(contractKey(paId, e.ruleId), apptEvent({ title: e.title, date: e.date, start: e.start, end: e.end, location: pa.address }, guests, pa.address)); // just the address: clients see it (owner 2026-11-03)
      }
    }
    for (const [key, ev] of wanted) await upsertEvent(key, ev);
    for (const key of existing) if (!wanted.has(key)) await deleteEvent(key);
  });
}

/**
 * An event that isn't about any contact ("dentist Fri 3pm"), from the text assistant (owner request 2026-10-30): goes
 * straight on the connected calendar with the given guests. Returns the Google event id, or null if it couldn't.
 */
export async function addCalendarEvent(e: { title: string; date: string; start: string | null; end: string | null; location: string; guests: { email: string; name: string }[] }): Promise<string | null> {
  try {
    if (!(await calendarConnection())) return null;
    const r = await call("POST", "?sendUpdates=all", acceptForTeam(apptEvent(e, e.guests, ""), await teamEmailList()));
    if (!r?.ok) { if (r) console.error("Google Calendar: create failed", r.status); return null; }
    return ((await r.json()) as { id: string }).id;
  } catch (err) {
    console.error("Google Calendar: create failed", err instanceof Error ? err.message : "unknown");
    return null;
  }
}

export async function removeCalendarEvent(eventId: string): Promise<boolean> {
  try {
    const r = await call("DELETE", `/${encodeURIComponent(eventId)}?sendUpdates=all`);
    return !!r && (r.ok || r.status === 404 || r.status === 410);
  } catch { return false; }
}

/**
 * An appointment deleted in Google Calendar is deleted in HQ too (owner request 2026-11-17). Every 3 minutes, HQ asks
 * the connected calendar for events changed since the last look, including deleted ones; a deleted one that is an HQ
 * appointment is deleted, the same as its Delete button (consult and call checklists react the same way). Only the
 * connected calendar counts: a teammate removing it from their own calendar doesn't. Returns appointments removed.
 */
export async function pullCalendarDeletes(now = new Date()): Promise<number> {
  try {
    const conn = await calendarConnection();
    if (!conn) return 0;
    const KEY = "calendar.pulledAt";
    const row = await db.appSetting.findUnique({ where: { key: KEY } });
    const last = typeof row?.value === "string" ? new Date(row.value) : null;
    if (last && now.getTime() - last.getTime() < SYNC_EVERY) return 0;
    // Claim the run so two tabs don't do it at once.
    if (row) { const c = await db.appSetting.updateMany({ where: { key: KEY, value: { equals: row.value as string } }, data: { value: now.toISOString() } }); if (!c.count) return 0; }
    else if (!(await db.appSetting.create({ data: { key: KEY, value: now.toISOString() } }).then(() => true, () => false))) return 0;
    const since = new Date((last ?? now).getTime() - (last ? 5 * 60000 : 60 * 60000));
    const gone: string[] = [];
    let page: string | undefined;
    for (let i = 0; i < 10; i++) {
      const r = await call("GET", `?${new URLSearchParams({ updatedMin: since.toISOString(), showDeleted: "true", maxResults: "250", fields: "items(id,status),nextPageToken", ...(page ? { pageToken: page } : {}) })}`);
      if (!r?.ok) { if (r) console.error("Google Calendar: reading changes failed", r.status); break; }
      const j = (await r.json()) as { items?: { id: string; status?: string }[]; nextPageToken?: string };
      for (const ev of j.items ?? []) if (ev.status === "cancelled") gone.push(ev.id);
      if (!j.nextPageToken) break;
      page = j.nextPageToken;
    }
    if (!gone.length) return 0;
    const links = await db.calendarLink.findMany({ where: { eventId: { in: gone }, key: { startsWith: "appt:" } } });
    let removed = 0;
    for (const l of links) {
      const id = l.key.slice("appt:".length);
      await db.calendarLink.delete({ where: { key: l.key } }).catch(() => null);
      const a = await db.appointment.findFirst({ where: { id, deletedAt: null } });
      if (!a) continue;
      await db.$transaction(async (tx) => {
        await tx.appointment.update({ where: { id }, data: { deletedAt: new Date() } });
        if (a.type === "buyer" || a.type === "seller") await consultChanged(tx, a.personId, conn.userId);
        if (a.type === "call") await callChanged(tx, a.personId, conn.userId);
      });
      await logActivity(conn.userId, "delete", "appointment", id, `Deleted appointment "${a.title}" (deleted in Google Calendar)`);
      removed++;
    }
    return removed;
  } catch (e) {
    console.error("Google Calendar: reading changes failed", e instanceof Error ? e.message : "unknown");
    return 0;
  }
}


/** Someone's own Gmail, connected by them so their emails go out as them (owner request 2026-10-27). */
export async function ownGmail(userId: string) {
  if (!googleKeysSet()) return null;
  const c = await db.googleConnection.findUnique({ where: { id: `gmail:${userId}` } });
  return hasScope(c, GMAIL_SEND_SCOPE) ? c : null;
}

/** Gmail that sends: with a user, their own Gmail if connected, else the shared account (if it may send email). */
export async function emailConnection(userId?: string) {
  const own = userId ? await ownGmail(userId) : null;
  if (own) return own;
  const c = await calendarConnection();
  return hasScope(c, GMAIL_SEND_SCOPE) ? c : null;
}

export async function disconnectOwnGmail(userId: string) {
  const id = `gmail:${userId}`;
  const c = await db.googleConnection.findUnique({ where: { id } });
  if (!c) return;
  try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(unseal(c.refreshToken))}`, { method: "POST" }); } catch { /* already revoked */ }
  await db.googleConnection.delete({ where: { id } });
  cached.delete(id);
}

async function gmail(path: string, id = "calendar"): Promise<Response | null> {
  const token = await accessToken(id).catch(() => null);
  if (!token) return null;
  return fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${token}` } });
}

const sigCache = new Map<string, { html: string | null; until: number }>();
/** The sending account's Gmail signature (HTML), added to emails sent from HQ. */
async function gmailSignature(c: { id: string; email: string; scopes: string }): Promise<string | null> {
  const email = c.email;
  const hit = sigCache.get(c.id);
  if (hit && hit.until > Date.now()) return hit.html;
  if (!hasScope(c, GMAIL_READ_SCOPE)) return null;
  try {
    const r = await gmail("settings/sendAs", c.id);
    if (!r?.ok) return null;
    const list = ((await r.json()) as { sendAs?: { sendAsEmail: string; isPrimary?: boolean; signature?: string }[] }).sendAs ?? [];
    const html = (list.find((s) => s.sendAsEmail.toLowerCase() === email.toLowerCase()) ?? list.find((s) => s.isPrimary))?.signature || null;
    sigCache.set(c.id, { html, until: Date.now() + 10 * 60000 });
    return html;
  } catch { return null; }
}

/** Sends a plain-text email from the connected Gmail account. It lands in that account's Sent folder. */
export async function sendGmail(m: { to: string[]; replyTo?: string | null; subject: string; body: string; signature?: boolean; pixelUrl?: string | null; attachments?: Attachment[]; asUserId?: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  // asUserId: the team member sending, from their own Gmail when they've connected it.
  const c = await emailConnection(m.asUserId);
  if (!c) return { ok: false, error: "Gmail isn't connected. An Admin can reconnect Google in Admin → Integrations." };
  const token = await accessToken(c.id).catch(() => null);
  if (!token) return { ok: false, error: "Google didn't let HQ in. An Admin can reconnect Google in Admin → Integrations." };
  let raw: string;
  // "Luke Pettersen <luke@pettyhomes.com>": a real name as the sender looks less like a bulk mailer.
  const name = (await db.user.findUnique({ where: { id: c.userId }, select: { name: true } }))?.name?.replace(/["<>\r\n]/g, "").trim();
  const from = name ? (/^[\x20-\x7e]*$/.test(name) ? `"${name}" <${c.email}>` : `=?UTF-8?B?${Buffer.from(name).toString("base64")}?= <${c.email}>`) : c.email;
  const withFiles = !!m.attachments?.length;
  try {
    const mime = { from, ...m, signatureHtml: m.signature === false ? null : await gmailSignature(c) };
    raw = withFiles ? buildMimeRaw(mime) : buildMime(mime);
  } catch (e) { return { ok: false, error: (e as Error).message }; }
  try {
    // With attachments the whole email goes to Gmail's upload address (up to 35 MB); otherwise the JSON one.
    const r = withFiles
      ? await fetch("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "message/rfc822" }, body: raw,
      })
      : await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw }),
      });
    if (!r.ok) {
      return { ok: false, error: await gmailError(r, "send") };
    }
    return { ok: true, id: ((await r.json()) as { id?: string }).id ?? "" };
  } catch {
    return { ok: false, error: "Couldn't reach Gmail. Try again in a minute." };
  }
}

type GMsg = { id: string; internalDate?: string; labelIds?: string[]; payload?: { headers?: { name: string; value: string }[] } & Parameters<typeof messageText>[0] };
const SYNC_EVERY = 3 * 60000, FIRST_LOOKBACK = 30 * 86400000;

/**
 * Emails to or from a person's saved addresses go on their timeline (SPEC.md §12). Runs at most every
 * 3 minutes for the team (whoever has HQ open triggers it); never fails loudly.
 */
export async function syncGmail(): Promise<number> {
  // The shared account plus anyone's own Gmail, so replies to Alyssa land on timelines too (owner request 2026-10-27).
  const shared = await calendarConnection().catch(() => null);
  const own = googleKeysSet() ? await db.googleConnection.findMany({ where: { id: { startsWith: "gmail:" } } }).catch(() => []) : [];
  let added = 0;
  for (const c of [...(shared ? [shared] : []), ...own]) added += await syncOne(c);
  // One-time catch-up (owner report 2026-11-09): "2ND SHOWING CONFIRMED" emails weren't read before, so read the last
  // 3 days again. Showings already in HQ and emails already on a timeline are skipped, so nothing doubles.
  // Each catch-up runs once; a new name runs it again (owner report 2026-11-15: a showing email was missed).
  const flag = "gmail.rescan.2026-11-15";
  if (!(await db.appSetting.findUnique({ where: { key: flag } }))) {
    const mine = await db.appSetting.create({ data: { key: flag, value: new Date().toISOString() } }).then(() => true, () => false);
    if (mine) for (const c of [...(shared ? [shared] : []), ...own]) {
      if (hasScope(c, GMAIL_READ_SCOPE)) added += await syncSince(Date.now() - 3 * 86400000, c.email, c.userId, c.id).catch(() => 0);
    }
  }
  for (const c of [...(shared ? [shared] : []), ...own]) await removeSyncedDrafts(c).catch(() => null);
  return added;
}

/**
 * One-time clean-up (owner report 2026-12-17): drafts were read as sent emails, so one email showed up five times.
 * Each synced outgoing email from the last 35 days is checked once with Gmail: a draft, or one that no longer exists
 * (a draft Gmail replaced when it was sent), comes off the timeline. Only the IDs are kept in the log, no message text.
 */
async function removeSyncedDrafts(c: { id: string; userId: string; scopes: string }) {
  if (!hasScope(c, GMAIL_READ_SCOPE)) return;
  const flag = `gmail.draftCleanup.2026-12-17.${c.id}`;
  if (await db.appSetting.findUnique({ where: { key: flag } })) return;
  const mine = await db.appSetting.create({ data: { key: flag, value: new Date().toISOString() } }).then(() => true, () => false);
  if (!mine) return;
  const rows = await db.timelineEntry.findMany({
    where: { kind: "email", authorId: c.userId, lineUserId: c.userId, gmailId: { not: null }, createdAt: { gte: new Date(Date.now() - 35 * 86400000) } },
    select: { id: true, gmailId: true, personId: true }, take: 2000,
  });
  const byMsg = new Map<string, typeof rows>();
  for (const r of rows) { const k = r.gmailId!.split(":")[0]; byMsg.set(k, [...(byMsg.get(k) ?? []), r]); }
  let removed = 0;
  for (const [msgId, entries] of byMsg) {
    const r = await gmail(`messages/${msgId}?format=minimal`, c.id);
    if (!r) return; // not connected any more
    const gone = r.status === 404 || (r.ok && ((await r.json()) as GMsg).labelIds?.includes("DRAFT"));
    if (!gone) continue;
    await db.timelineEntry.deleteMany({ where: { id: { in: entries.map((e) => e.id) } } });
    removed += entries.length;
  }
  await db.appSetting.update({ where: { key: flag }, data: { value: { at: new Date().toISOString(), checked: byMsg.size, removed } } });
  if (removed) await logActivity(c.userId, "delete", "timelineEntry", c.id, `Removed ${removed} Gmail draft${removed === 1 ? "" : "s"} that showed as sent emails`);
}

async function syncOne(c: { id: string; email: string; userId: string; scopes: string; gmailSyncedAt: Date | null }): Promise<number> {
  try {
    if (!hasScope(c, GMAIL_READ_SCOPE)) return 0;
    const now = Date.now(), last = c.gmailSyncedAt;
    if (last && now - last.getTime() < SYNC_EVERY) return 0;
    // Claim this run so two tabs don't sync at the same time.
    const claimed = await db.googleConnection.updateMany({ where: { id: c.id, gmailSyncedAt: last }, data: { gmailSyncedAt: new Date(now) } });
    if (!claimed.count) return 0;
    try { const n = await syncSince(last ? last.getTime() - 10 * 60000 : now - FIRST_LOOKBACK, c.email, c.userId, c.id); await gmailStatus(c.id, null); return n; }
    catch (e) { await db.googleConnection.update({ where: { id: c.id }, data: { gmailSyncedAt: last } }); await gmailStatus(c.id, e instanceof Error ? e.message : "unknown error"); throw e; }
  } catch (e) {
    console.error("Gmail: sync failed", e instanceof Error ? e.message : "unknown");
    return 0;
  }
}

/** How each inbox's last Gmail read went (Admin → Showing emails, owner request 2026-11-23): AppSetting `gmail.status.<id>`. */
async function gmailStatus(connId: string, error: string | null) {
  const key = `gmail.status.${connId}`;
  const prev = await db.appSetting.findUnique({ where: { key } }).catch(() => null);
  const p = (prev?.value ?? {}) as { okAt?: string };
  const value = error ? { okAt: p.okAt ?? null, errorAt: new Date().toISOString(), error: error.slice(0, 200) } : { okAt: new Date().toISOString(), errorAt: null, error: null };
  await db.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } }).catch(() => null);
}
export async function loadGmailStatus() {
  const shared = await calendarConnection().catch(() => null);
  const own = googleKeysSet() ? await db.googleConnection.findMany({ where: { id: { startsWith: "gmail:" } } }) : [];
  const conns = [...(shared ? [shared] : []), ...own];
  const rows = await db.appSetting.findMany({ where: { key: { in: conns.map((c) => `gmail.status.${c.id}`) } } });
  return conns.map((c) => {
    const v = (rows.find((r) => r.key === `gmail.status.${c.id}`)?.value ?? {}) as { okAt?: string | null; errorAt?: string | null; error?: string | null };
    return { email: c.email, reads: hasScope(c, GMAIL_READ_SCOPE), shared: c.id === shared?.id, okAt: v.okAt ?? null, errorAt: v.errorAt ?? null, error: v.error ?? null };
  });
}
/** "Look again": read the last `days` days of every connected inbox now (showings and emails already in HQ are skipped). */
export async function rereadGmail(days = 3): Promise<number> {
  const shared = await calendarConnection().catch(() => null);
  const own = googleKeysSet() ? await db.googleConnection.findMany({ where: { id: { startsWith: "gmail:" } } }) : [];
  let n = 0;
  for (const c of [...(shared ? [shared] : []), ...own]) {
    if (!hasScope(c, GMAIL_READ_SCOPE)) continue;
    try { n += await syncSince(Date.now() - days * 86400000, c.email, c.userId, c.id); await gmailStatus(c.id, null); }
    catch (e) { await gmailStatus(c.id, e instanceof Error ? e.message : "unknown error"); }
  }
  return n;
}

/** A ShowingTime email HQ couldn't handle: the owner hears about it in the bell (owner report 2026-11-15), so a showing
 *  is never missed silently. Only the subject and the error are kept, never the email itself. */
async function showingEmailFailed(subject: string, e: unknown, inbox = "") {
  const why = e instanceof Error ? e.message.split("\n").filter(Boolean).slice(-1)[0]?.slice(0, 160) ?? e.name : "unknown error";
  await (await import("@/server/showings")).logShowingEmail({ received: new Date().toISOString(), subject, inbox, result: "failed", why });
  console.error("ShowingTime email:", e instanceof Error ? e.name : "error");
  const owner = await db.user.findFirst({ where: { isOwner: true }, select: { id: true } }).catch(() => null);
  if (owner) await db.notification.create({ data: { toId: owner.id, alert: true, text: `HQ couldn't read a ShowingTime email ("${subject.slice(0, 90)}"): ${why}. Tell Claude so it can be fixed.` } }).catch(() => null);
}

async function syncSince(fromMs: number, accountEmail: string, accountUserId: string, connId = "calendar"): Promise<number> {
  const ids: string[] = [];
  let page = "";
  for (let i = 0; i < 5; i++) {
    const r = await gmail(`messages?maxResults=100&q=${encodeURIComponent(`after:${Math.floor(fromMs / 1000)} -in:chats -in:spam -in:trash -in:drafts`)}${page ? `&pageToken=${page}` : ""}`, connId);
    if (!r) throw new Error("list: no token");
    if (!r.ok) throw new Error(`list: ${await gmailError(r, "sync")}`);
    const j = (await r.json()) as { messages?: { id: string }[]; nextPageToken?: string };
    ids.push(...(j.messages ?? []).map((m) => m.id));
    if (!j.nextPageToken) break;
    page = j.nextPageToken;
  }
  if (!ids.length) return 0;
  // Skip messages already on a timeline (sent from HQ, or synced before).
  const seen = new Set((await db.timelineEntry.findMany({ where: { OR: ids.map((id) => ({ gmailId: { startsWith: `${id}:` } })) }, select: { gmailId: true } })).map((e) => e.gmailId!.split(":")[0]));
  const team = new Set((await db.user.findMany({ select: { email: true } })).map((u) => u.email.toLowerCase()).concat(accountEmail.toLowerCase()));
  let added = 0;
  for (const id of ids.filter((x) => !seen.has(x))) {
    const r = await gmail(`messages/${id}?format=full`, connId);
    if (!r?.ok) continue;
    const m = (await r.json()) as GMsg;
    // Drafts aren't emails yet (owner report 2026-12-17: each auto-save of a draft showed as another sent email).
    if (m.labelIds?.includes("DRAFT")) continue;
    const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
    const from = addressesIn(h("from")), to = addressesIn(`${h("to")}, ${h("cc")}`);
    const outbound = from.some((a) => team.has(a));
    // ShowingTime emails about showings on our listings (owner request 2026-11-01). Never stops the sync.
    if (from.some((a) => a.endsWith("@showingtime.com"))) await (await import("@/server/showings")).onShowingEmail(id, h("subject"), messageFullText(m.payload ?? {}), new Date(Number(m.internalDate) || Date.now()), accountEmail).catch((e) => showingEmailFailed(h("subject"), e, accountEmail));
    const theirs = [...from, ...to].filter((a) => !team.has(a));
    if (!theirs.length) continue;
    const matches = await db.email.findMany({ where: { normalized: { in: theirs }, person: { deletedAt: null } }, select: { personId: true, normalized: true } });
    const people = [...new Set(matches.map((x) => x.personId))];
    if (!people.length) continue;
    const at = new Date(Number(m.internalDate) || Date.now());
    const subject = h("subject").replace(/[\r\n]+/g, " ").slice(0, 300) || "(no subject)";
    const text = messageText(m.payload ?? {});
    for (const personId of people) {
      const mine = matches.filter((x) => x.personId === personId).map((x) => x.normalized);
      const line = outbound ? `To ${to.filter((a) => mine.includes(a)).join(", ") || mine[0]}` : `From ${from[0]}`;
      // The same email can be in two team mailboxes (Luke cc'd on Alyssa's): keep one copy on the timeline.
      const twin = await db.timelineEntry.findFirst({ where: { personId, kind: "email", createdAt: { gte: new Date(at.getTime() - 120000), lte: new Date(at.getTime() + 120000) }, body: { contains: ` · ${subject}\n` } }, select: { id: true } });
      if (twin) continue;
      try {
        await db.timelineEntry.create({ data: { personId, kind: "email", gmailId: `${id}:${personId}`, body: `${line} · ${subject}\n\n${text}`, createdAt: at, authorId: outbound ? accountUserId : null, lineUserId: accountUserId } });
        await db.person.updateMany({ where: { id: personId, OR: [{ lastContactAt: null }, { lastContactAt: { lt: at } }] }, data: { lastContactAt: at } });
        added++;
        // From a client to this mailbox, received in the last hour (a re-read of older mail doesn't alert).
        if (!outbound && Date.now() - at.getTime() < 3600000) {
          const name = (await db.person.findUnique({ where: { id: personId }, select: { name: true } }))?.name ?? from[0];
          await (await import("@/server/sounds")).alertIfWanted("email", [accountUserId], { personId, text: `Email from ${name}: ${subject.slice(0, 120)}` });
        }
      } catch { /* already added by another run */ }
    }
  }
  return added;
}

/** Google's reason for saying no, in plain words. Logged without any message content. */
async function gmailError(r: Response, what: string): Promise<string> {
  let reason = "", message = "";
  try {
    const j = (await r.json()) as { error?: { message?: string; status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };
    reason = j.error?.errors?.[0]?.reason ?? j.error?.details?.find((d) => d.reason)?.reason ?? j.error?.status ?? "";
    message = (j.error?.message ?? "").slice(0, 300);
  } catch { /* not JSON */ }
  console.error(`Gmail: ${what} failed`, r.status, reason, message);
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason) || /has not been used|is disabled/i.test(message))
    return "The Gmail API is off in Google Cloud (or was just turned on: give it 5 minutes). Turn it on in the same Google Cloud project as the HQ sign-in, then try again.";
  if (/insufficient|SCOPE/i.test(reason + message))
    return "Google didn't give HQ permission to send. In Admin → Integrations click Reconnect Google, and leave every box ticked on Google's screen.";
  if (r.status === 401) return "Google signed HQ out. An Admin can click Reconnect Google in Admin → Integrations.";
  if (r.status === 429) return "Gmail's sending limit was reached. Try again later.";
  return `Gmail didn't send it (${r.status}${message ? `: ${message}` : ""}). Try again in a minute.`;
}
