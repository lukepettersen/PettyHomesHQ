// ShowingTime emails (owner request 2026-11-01). "SHOWING CONFIRMED | <address> <day>, <m/d> <time>" means someone is
// showing one of our listings; "YOUR SHOWING CONFIRMED" is one we booked for a buyer (side "buyer", owner request
// 2026-11-03: its agent is the listing agent, so HQ can ask them about offers). Ignored: walk-throughs,
// agent previews and appraisals. "SHOWING CANCELLED" turns a showing's texts off; "SHOWING RESCHEDULED" is a request,
// so the old time's texts are turned off and the next "SHOWING CONFIRMED" starts fresh. Pure, so it's unit tested.

export type ShowingKind = "confirmed" | "cancelled" | "rescheduled";
export type ShowingEmail = {
  kind: ShowingKind; side: "listing" | "buyer"; address: string; mlsId: string | null; date: string; start: string; end: string | null;
  was: { date: string; start: string } | null; // a reschedule's old time
  presentedBy: string; key: string; total: number | null;
  agent: { name: string; company: string; mobile: string; office: string; email: string }; // listing side: the buyer's agent; buyer side: the listing agent
  noTexts: boolean; // the listing's instructions say no text messages
  seller: { name: string; phone: string; email: string } | null;
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const PHONE = /\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** "12:30 PM" → "12:30". */
export function to24(t: string): string {
  const m = t.trim().match(/^(\d{1,2}):(\d{2})\s*([AP])M$/i);
  if (!m) return "";
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "P") h += 12;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

/** The email as one line: table bars, empty link brackets and extra spaces removed. */
export function flat(text: string): string {
  return text.replace(/\[\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\([^)\s]*https?:\/\/[^)]*\)/g, " ").replace(/\((?:tel|mailto|sms):[^)]*\)/gi, " ")
    .replace(/https?:\/\/\S+/g, " ").replace(/[|*]/g, " ").replace(/\s+/g, " ").trim();
}

const title = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : s);

/** Splits "BRUCE NELSON Bridge Realty, LLC" into name and company: the name is the words found in their email
 *  address ("brucenelsonrealestate@…"), else the first two words. */
export function splitAgent(text: string, email: string): { name: string; company: string } {
  const words = text.trim().split(/\s+/);
  const local = email.split("@")[0].toLowerCase().replace(/[^a-z]/g, "");
  let n = 0;
  for (let k = Math.min(4, words.length - 1); k >= 2; k--) {
    if (words.slice(0, k).every((w) => w.replace(/[^a-z]/gi, "").length > 1 && local.includes(w.toLowerCase().replace(/[^a-z]/g, "")))) { n = k; break; }
  }
  if (!n) n = Math.min(2, words.length);
  return { name: title(words.slice(0, n).join(" ")), company: words.slice(n).join(" ").trim() };
}

/** What a ShowingTime email says, or null when HQ should leave it alone. `received` dates the year. */
export function parseShowingEmail(subject: string, body: string, received: Date): ShowingEmail | null {
  const sub = subject.replace(/\s+/g, " ").trim();
  // "2ND SHOWING CONFIRMED" (a second visit by the same agent, owner report 2026-11-09) is a showing like any other.
  const m0 = sub.match(/^(YOUR )?(?:\d+(?:ST|ND|RD|TH) )?SHOWING (CONFIRMED|CANCELL?ED|RESCHEDULED) \| (.+?),? (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*, (\d{1,2})\/(\d{1,2}) (\d{1,2}:\d{2} [AP]M)$/i);
  // Some offices' ShowingTime sends "CANCELLED | Showing | <address> | Thu, 11/12 3:30 PM" (owner report 2026-11-13).
  const m1 = m0 ? null : sub.match(/^(CONFIRMED|CANCELL?ED|RESCHEDULED) \| (?:\d+(?:ST|ND|RD|TH) )?Showing \| (.+?) \| (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*, (\d{1,2})\/(\d{1,2}) (\d{1,2}:\d{2} [AP]M)$/i);
  if (!m0 && !m1) return null; // walk-throughs, previews, appraisals, feedback
  const side = m0 ? (m0[1] ? "buyer" : "listing") : /Listing Presented By/i.test(body) ? "buyer" : /Buyer(?:['’`]?s)? Agent Details/i.test(body) ? "listing" : "buyer";
  const head = m0 ? [m0[0], m0[2], m0[3], m0[4], m0[5], m0[6]] : [m1![0], m1![1], m1![2], m1![3], m1![4], m1![5]];
  const kind: ShowingKind = /^CONF/i.test(head[1]) ? "confirmed" : /^CANC/i.test(head[1]) ? "cancelled" : "rescheduled";
  const t = flat(body);
  // Dates in the body ("Sunday, November 1, 2026") give the year; the subject's month/day is the new time.
  const longDates = [...t.matchAll(/(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, ([A-Z][a-z]+) (\d{1,2}), (\d{4})/g)].map((m) => {
    const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    return mo ? `${m[3]}-${String(mo).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}` : "";
  }).filter(Boolean);
  const ranges = [...t.matchAll(/(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*(\d{1,2}:\d{2}\s*[AP]M)/gi)].map((m) => [to24(m[1]), to24(m[2])] as const);
  const month = Number(head[3]), day = Number(head[4]);
  const guessYear = received.getUTCFullYear() + (month < received.getUTCMonth() + 1 - 6 ? 1 : 0);
  const date = longDates[0] ?? `${guessYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const start = to24(head[5]);
  const end = ranges[0]?.[0] === start ? ranges[0][1] : ranges.find((r) => r[0] === start)?.[1] ?? null;
  const was = kind === "rescheduled" && longDates[1] && ranges[1] ? { date: longDates[1], start: ranges[1][0] } : null;

  const presentedBy = t.match(/Presented by: (.+?) (?:Additional Listing Details|Showings by|$)/)?.[1]?.trim() ?? "";
  const mlsId = t.match(/ID# (\d+)/)?.[1] ?? null;
  const total = Number(t.match(/Total # of Showings: (\d+)/)?.[1]) || null;
  const conf = t.match(/\b(?:LA|SA) [A-Z]+ [A-Z]+ (\d{5,})\b/)?.[1];
  // Only for showings we book on someone else's listing: its instructions are about texting that listing agent. On our
  // own listings the instructions are ours (e.g. "do not text the sellers"), not about the buyer's agent (owner report 2026-11-15).
  const noTexts = side === "buyer" && /\bno text(?:s| messages?)\b|\bdo not text\b|\bemails? only\b/i.test(t);

  // Our listing: the buyer's agent who's coming. A showing we booked: the listing agent ("Listing Presented By").
  const block = side === "buyer" ? (t.match(/Listing Presented By (.+?)(?: For questions| Free Downloadable|$)/)?.[1] ?? "") : (t.match(/Buyer(?:['’`]?s)? Agent(?: Details| Info(?:rmation)?)?:? (.+?)(?: Listing Contacts| For questions| Free Downloadable| Showing Instructions| Feedback|$)/i)?.[1]
      // No buyer's agent section (owner report 2026-11-23): the agent named under Appointment Details, after the time.
      ?? t.match(/\d{1,2}:\d{2}\s*[AP]M\s*-\s*\d{1,2}:\d{2}\s*[AP]M (.+?)(?: More Details| Listing Activity| Buyer| Listing Contacts|$)/i)?.[1] ?? "");
  const email = (block.match(EMAIL)?.[0] ?? "").toLowerCase();
  const phones = [...block.matchAll(PHONE)].map((m) => ({ n: m[0], office: /^\s*\(Office/i.test(block.slice((m.index ?? 0) + m[0].length)) }));
  const firstPhoneAt = block.search(PHONE);
  const who = splitAgent((firstPhoneAt > 0 ? block.slice(0, firstPhoneAt) : block.replace(EMAIL, "")).trim(), email);
  const agent = { ...who, mobile: phones.find((p) => !p.office)?.n ?? "", office: phones.find((p) => p.office)?.n ?? "", email };

  const contacts = side === "buyer" ? "" : t.match(/Listing Contacts (.+?)(?: For questions| Free Downloadable|$)/)?.[1] ?? "";
  const sm = contacts.match(/^(.+?) \((?:Owner|Seller|Occupant|Tenant)[^)]*\)/i);
  const seller = sm ? { name: sm[1].trim(), phone: contacts.match(PHONE)?.[0] ?? "", email: (contacts.match(EMAIL)?.[0] ?? "").toLowerCase() } : null;

  const address = head[2].replace(/\s+Unit#\s*#?/i, " #").replace(/,?\s*MINNESOTA\b/i, ", MN").trim();
  const key = kind === "confirmed" && conf ? `st:${conf}` : `${side === "buyer" ? "buyer|" : ""}${address.toLowerCase()}|${date}|${start}`;
  // A cancellation only needs the place and time to find the showing it's about.
  if (!start || (kind !== "cancelled" && !agent.name)) return null;
  return { kind, side, address, mlsId, date, start, end, was, presentedBy, key, total, agent, seller, noTexts };
}

/** The house number and first street word ("4385 Trenton"), for finding that listing's own text template. */
export function streetKey(address: string): string | null {
  const m = address.match(/^(\d+[A-Za-z]?)\s+(?:(?:N|S|E|W|NE|NW|SE|SW|North|South|East|West)\.?\s+)?([A-Za-z0-9]+)/);
  return m ? `${m[1]} ${m[2]}` : null;
}

/** The template for this listing's pre-showing text: its name has the house number and street, and "showing"
 *  (not "feedback"). Others for the same listing (like "MLS Favorite") are skipped. */
export function pickListingTemplate<T extends { name: string }>(templates: T[], address: string): T | null {
  const k = streetKey(address);
  if (!k) return null;
  const [num, street] = k.toLowerCase().split(" ");
  const forListing = templates.filter((t) => { const n = ` ${t.name.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `; return n.includes(` ${num} `) && n.includes(` ${street} `); });
  return forListing.find((t) => /showing/i.test(t.name) && !/feedback/i.test(t.name)) ?? null;
}

/** Why a showing email couldn't be read, without any of its personal details (owner report 2026-11-23): which parts
 *  HQ found, and which headings the email has. Shown on Admin → Showing emails so the reader can be fixed. */
export function showingReadProblem(subject: string, body: string): string {
  const t = flat(body);
  const has = (re: RegExp) => re.test(t);
  const headings = [["Appointment Details", /Appointment Details/i], ["Buyer's Agent Details", /Buyer(?:['’`]?s)? Agent Details/i], ["Listing Contacts", /Listing Contacts/i],
    ["Listing Presented By", /Listing Presented By/i], ["Presented by", /Presented by:/i], ["a time range", /\d{1,2}:\d{2}\s*[AP]M\s*-\s*\d{1,2}:\d{2}\s*[AP]M/i], ["an email address", new RegExp(EMAIL.source)], ["a phone number", new RegExp(PHONE.source)]] as const;
  const found = headings.filter(([, re]) => has(re)).map(([n]) => n);
  const missing = headings.filter(([, re]) => !has(re)).map(([n]) => n);
  const apostrophe = /Buyer’s/.test(t) ? " (curly apostrophe in Buyer’s)" : "";
  return `Found: ${found.join(", ") || "none"}. Missing: ${missing.join(", ") || "none"}${apostrophe}. Text length ${t.length}${t.length < 200 ? " (the email body looks empty: maybe HTML only)" : ""}.`;
}

/** A second confirmation for the same house, day and side at a different time is the same showing moved
 *  (owner report 2027-01-02: 1031 Victoria was saved at 10:45 and 11:45, so the listing agent was texted twice).
 *  Returns the showing it moves, if any. */
export function movedFrom<T extends { address: string; start: string; status: string }>(sameDay: T[], e: { address: string; start: string }): T | null {
  const k = streetKey(e.address)?.toLowerCase();
  return sameDay.find((x) => x.status === "confirmed" && x.start !== e.start
    && (x.address.toLowerCase() === e.address.toLowerCase() || (!!k && streetKey(x.address)?.toLowerCase() === k))) ?? null;
}

