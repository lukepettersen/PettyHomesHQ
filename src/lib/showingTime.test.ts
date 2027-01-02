import { describe, expect, it } from "vitest";
import { parseShowingEmail, pickListingTemplate, splitAgent, streetKey, to24, movedFrom } from "./showingTime";

// Shaped like real ShowingTime emails (names, numbers and addresses changed).
const CONFIRMED = `| Showing Confirmed |
| 4385 Trenton Lane N Unit# #212 Plymouth, MN 55442 $199,900 | ACTIVE | ID# 7146362 [](http://maps.apple.com/x) Subdivision: Sagamore Presented by: Luke Pettersen Additional Listing Details[](https://matrix.example/x) |
| Showings by this Agent: 2 |
| Total # of Showings: 7 |
| Appointment Details |
| | Showing |
| | Sunday, November 1, 2026 |
| | 12:30 PM - 1:00 PM |
| | BRUCE NELSON |
| | Bridge Realty, LLC |
| More Details[](https://showingti.me/x) |
| Buyer's Agent Details |
| BRUCE NELSON Bridge Realty, LLC (952) 555-1514[](9525551514) 952-555-0021 (Office Main Line)[](9525550021) brucenelsonrealestate@outlook.com[](brucenelsonrealestate@outlook.com) |
| Listing Contacts |
| Sue Lane (Owner/Occupant) (612) 555-4835 (Mobile Phone)[](6125554835) sue@example.com[](sue@example.com) |
| For questions regarding this appointment, please contact the buyer's agent directly. |
| LA BSQ CONF 899860587 |`;

const RESCHEDULED = `| Showing Rescheduled |
| 9971 Colorado Lane N Brooklyn Park, MINNESOTA 55445 $400,000 | COMING SOON | ID# 7013495 Presented by: Luke Pettersen Additional Listing Details |
| | Showing |
| | Friday, April 17, 2026 |
| | 5:00 PM - 5:45 PM |
| | Friday, April 17, 2026 |
| | 2:30 PM - 3:15 PM |
| | Nick Fradella |
| | Coldwell Banker Realty |
| Buyer's Agent Details |
| Nick Fradella Coldwell Banker Realty 7635559384[](7635559384) 763-555-2882 (Office Main Line) nick.fradella@cbrealty.com |
| Listing Contacts |
| Mary Brown (Owner/Occupant) (612) 555-6452 (Mobile Phone) mb@example.com |
| LA BSQ REQ 866417409 |`;

describe("ShowingTime emails (owner request 2026-11-01)", () => {
  it("reads a showing on our listing", () => {
    const s = parseShowingEmail("SHOWING CONFIRMED | 4385 Trenton Lane N Unit# #212, Plymouth, MN 55442 Sun, 11/1 12:30 PM", CONFIRMED, new Date("2026-10-29T14:50:18Z"))!;
    expect(s).toMatchObject({ kind: "confirmed", address: "4385 Trenton Lane N #212, Plymouth, MN 55442", mlsId: "7146362", date: "2026-11-01", start: "12:30", end: "13:00",
      presentedBy: "Luke Pettersen", key: "st:899860587", total: 7, was: null });
    expect(s.agent).toEqual({ name: "Bruce Nelson", company: "Bridge Realty, LLC", mobile: "(952) 555-1514", office: "952-555-0021", email: "brucenelsonrealestate@outlook.com" });
    expect(s.seller).toEqual({ name: "Sue Lane", phone: "(612) 555-4835", email: "sue@example.com" });
  });
  it("reads a 2nd showing (owner report 2026-11-09)", () => {
    const s = parseShowingEmail("2ND SHOWING CONFIRMED | 4385 Trenton Lane N Unit# #212, Plymouth, MN 55442 Sun, 11/1 12:30 PM", CONFIRMED.replace("Showing Confirmed", "2nd Showing Confirmed"), new Date("2026-10-29T14:50:18Z"))!;
    expect(s.kind).toBe("confirmed");
    expect(s.side).toBe("listing");
    expect(s.address).toBe("4385 Trenton Lane N #212, Plymouth, MN 55442");
    expect(parseShowingEmail("YOUR 3RD SHOWING CONFIRMED | 121 Fox Hollow Drive, Chanhassen, MN 55317 Fri, 10/30 1:15 PM", "", new Date())?.side ?? "buyer").toBe("buyer");
  });
  it("reads a showing we booked for a buyer: the listing agent, and their no-texts note (owner request 2026-11-03)", () => {
    const body = `| In regards to the Showing on 121 Fox Hollow Drive scheduled for Friday, October 30, 2026 1:15 PM - 2:15 PM Click here |
| Showing Confirmed |
| 121 Fox Hollow Drive Chanhassen, MN 55317 $525,000 | ACTIVE | ID# 7144123 [](http://maps.apple.com/x) Subdivision: Fox Hollow Presented by: Dana Lister Additional Listing Details[](https://x) |
| | Friday, October 30, 2026 |
| | 1:15 PM - 2:15 PM |
| | PLEASE REMOVE SHOES. EMAILS ONLY, NO TEXT MESSAGES. |
| Listing Presented By |
| Dana Lister eXp Realty (612) 555-7024 (Mobile Phone)[](6125557024) (320) 555-4397 (Office Main Line)[](3205554397) dana@listerhomes.com[](dana@listerhomes.com) |
| For questions regarding this appointment, please contact eXp Realty directly at (320) 555-4397 |
| SA BSQ CONF 899919775 |`;
    const s = parseShowingEmail("YOUR SHOWING CONFIRMED | 121 Fox Hollow Drive, Chanhassen, MN 55317 Fri, 10/30 1:15 PM", body, new Date("2026-10-29T19:44:28Z"))!;
    expect(s).toMatchObject({ kind: "confirmed", side: "buyer", address: "121 Fox Hollow Drive, Chanhassen, MN 55317", date: "2026-10-30", start: "13:15", end: "14:15", key: "st:899919775", noTexts: true, seller: null });
    expect(s.agent).toEqual({ name: "Dana Lister", company: "eXp Realty", mobile: "(612) 555-7024", office: "(320) 555-4397", email: "dana@listerhomes.com" });
    expect(parseShowingEmail("YOUR SHOWING CONFIRMED | 121 Fox Hollow Drive, Chanhassen, MN 55317 Fri, 10/30 1:15 PM", body.replace("EMAILS ONLY, NO TEXT MESSAGES.", ""), new Date("2026-10-29T19:44:28Z"))!.noTexts).toBe(false);
  });
  it("ignores walk-throughs and feedback", () => {
    for (const subj of ["WALK-THROUGH CONFIRMED | 4425 5th Street NE, Columbia Heights, MN 55421 Fri, 10/16 11:00 AM",
      "FEEDBACK RECEIVED | 4385 Trenton Lane N Unit# #212, Plymouth, MN 55442", "AGENT PREVIEW CONFIRMED | 720 3rd Avenue NE Unit# #211, Minneapolis, MN 55413 Fri, 10/23 4:00 PM"])
      expect(parseShowingEmail(subj, CONFIRMED, new Date())).toBeNull();
  });
  it("reads a cancellation (two spaces in the subject) and a reschedule's old time", () => {
    const c = parseShowingEmail("SHOWING  CANCELLED | 4385 Trenton Lane N Unit# #212, Plymouth, MN 55442 Sun, 11/1 12:30 PM", CONFIRMED.replace("Confirmed", "Cancelled"), new Date("2026-10-31T12:00:00Z"))!;
    expect(c).toMatchObject({ kind: "cancelled", date: "2026-11-01", start: "12:30", key: "4385 trenton lane n #212, plymouth, mn 55442|2026-11-01|12:30" });
    const r = parseShowingEmail("SHOWING RESCHEDULED | 9971 Colorado Lane N, Brooklyn Park, MINNESOTA 55445 Fri, 4/17 5:00 PM", RESCHEDULED, new Date("2026-04-17T02:35:20Z"))!;
    expect(r).toMatchObject({ kind: "rescheduled", address: "9971 Colorado Lane N, Brooklyn Park, MN 55445", date: "2026-04-17", start: "17:00", end: "17:45", was: { date: "2026-04-17", start: "14:30" } });
    expect(r.agent).toMatchObject({ name: "Nick Fradella", company: "Coldwell Banker Realty", mobile: "7635559384", email: "nick.fradella@cbrealty.com" });
  });
  it("reads HQ's own text version of the email (links as \"text (address)\")", () => {
    const html = CONFIRMED.replace(/\[\]\(([^)]*)\)/g, (_, u: string) => (/^\d+$/.test(u) ? ` (tel:${u})` : u.includes("@") ? ` (mailto:${u})` : ` (${u})`));
    const s = parseShowingEmail("SHOWING CONFIRMED | 4385 Trenton Lane N Unit# #212, Plymouth, MN 55442 Sun, 11/1 12:30 PM", html, new Date("2026-10-29T14:50:18Z"))!;
    expect(s.agent).toEqual({ name: "Bruce Nelson", company: "Bridge Realty, LLC", mobile: "(952) 555-1514", office: "952-555-0021", email: "brucenelsonrealestate@outlook.com" });
  });
  it("small pieces", () => {
    expect(to24("12:30 PM")).toBe("12:30"); expect(to24("12:05 AM")).toBe("00:05"); expect(to24("5:00 PM")).toBe("17:00");
    expect(splitAgent("Mary Ann Smith Compass", "maryann.smith@compass.com")).toEqual({ name: "Mary Ann Smith", company: "Compass" });
    expect(splitAgent("JO LEE Edina Realty", "agent123@x.com")).toEqual({ name: "Jo Lee", company: "Edina Realty" });
    expect(streetKey("4385 Trenton Lane N #212, Plymouth, MN 55442")).toBe("4385 Trenton");
    expect(streetKey("720 3rd Avenue NE #211")).toBe("720 3rd");
    expect(streetKey("6710 W 78th St")).toBe("6710 78th");
  });
  it("finds the listing's showing template, not its MLS favorite one", () => {
    const t = [{ name: "SPC 8841 Nicollet Buyer Agent MLS Favorite Text" }, { name: "SPC 8841 Nicollet Buyer Agent Showing Text" }, { name: "SPC Post Showing Feedback Text" }, { name: "SPC 88 Nicollet Showing" }];
    expect(pickListingTemplate(t, "8841 Nicollet Avenue S, Bloomington, MN 55420")?.name).toBe("SPC 8841 Nicollet Buyer Agent Showing Text");
    expect(pickListingTemplate(t, "4385 Trenton Lane N #212")).toBeNull();
  });
  it("reads the \"CANCELLED | Showing | …\" style (owner report 2026-11-13)", () => {
    const c = parseShowingEmail("CANCELLED | Showing | 520 Pleasant View Road, Chanhassen, MN 55317 | Thu, 11/12 3:30 PM", "Showing Cancelled 520 Pleasant View Road Chanhassen, MN 55317 Thursday, November 12, 2026 3:30 PM - 4:30 PM", new Date("2026-11-12T19:31:00Z"))!;
    expect(c.kind).toBe("cancelled");
    expect(c.address).toBe("520 Pleasant View Road, Chanhassen, MN 55317");
    expect([c.date, c.start]).toEqual(["2026-11-12", "15:30"]);
    expect(parseShowingEmail("FEEDBACK | Showing | 520 Pleasant View Road | Thu, 11/12 3:30 PM", "", new Date())).toBeNull();
  });
  it("our own listing's instructions never turn its texts off (owner report 2026-11-15)", () => {
    const s = parseShowingEmail("SHOWING CONFIRMED | 4385 Trenton Lane N Unit# #212, Plymouth, MN 55442 Sun, 11/1 12:30 PM", CONFIRMED + " Please do not text the sellers. No text messages to owner.", new Date("2026-10-29T14:50:18Z"))!;
    expect(s.side).toBe("listing");
    expect(s.noTexts).toBe(false);
  });
});

describe("a listing email with no Listing Contacts section (owner report 2026-11-23)", () => {
  it("still reads the buyer's agent", async () => {
    const { parseShowingEmail } = await import("./showingTime");
    const body = `8841 Nicollet Avenue S, Bloomington, MN 55420 $324,900 | ACTIVE | ID# 7164074 Subdivision: Nicollet Gardens Presented by: Luke Pettersen Additional Listing Details
Showings by this Agent: 1 Total # of Showings: 4 Appointment Details Showing Monday, November 23, 2026 3:45 PM - 4:45 PM Pahola Clysdale RE/MAX Advantage Plus More Details Listing Activity
Buyer's Agent Details Pahola Clysdale RE/MAX Advantage Plus (651) 398-6250 651-272-4688 (Office Main Line) paholaclysdale@msn.com`;
    const e = parseShowingEmail("SHOWING CONFIRMED | 8841 Nicollet Avenue S, Bloomington, MN 55420 Mon, 11/23 3:45 PM", body, new Date("2026-11-23T19:43:00Z"));
    expect(e).toMatchObject({ kind: "confirmed", side: "listing", date: "2026-11-23", start: "15:45", end: "16:45", presentedBy: "Luke Pettersen",
      agent: { name: "Pahola Clysdale", company: "RE/MAX Advantage Plus", email: "paholaclysdale@msn.com" } });
    expect(e!.agent.mobile).toMatch(/398-6250/);
  });
});

describe("more listing email layouts (owner report 2026-11-23)", () => {
  it("reads a curly apostrophe, or the agent under Appointment Details", async () => {
    const { parseShowingEmail, showingReadProblem } = await import("./showingTime");
    const sub = "SHOWING CONFIRMED | 8841 Nicollet Avenue S, Bloomington, MN 55420 Mon, 11/23 3:45 PM";
    const at = new Date("2026-11-23T19:43:00Z");
    const curly = "Presented by: Luke Pettersen Appointment Details Showing Monday, November 23, 2026 3:45 PM - 4:45 PM Pahola Clysdale RE/MAX Advantage Plus More Details Buyer’s Agent Details Pahola Clysdale RE/MAX Advantage Plus (651) 398-6250 paholaclysdale@msn.com";
    expect(parseShowingEmail(sub, curly, at)?.agent).toMatchObject({ name: "Pahola Clysdale", email: "paholaclysdale@msn.com" });
    const noSection = "Presented by: Luke Pettersen Appointment Details Showing Monday, November 23, 2026 3:45 PM - 4:45 PM Pahola Clysdale RE/MAX Advantage Plus More Details Listing Activity";
    expect(parseShowingEmail(sub, noSection, at)?.agent).toMatchObject({ name: "Pahola Clysdale", company: "RE/MAX Advantage Plus" });
    expect(showingReadProblem(sub, "")).toMatch(/looks empty/);
    expect(showingReadProblem(sub, curly)).not.toMatch(/Pahola|398|msn/); // no personal details
  });
});

describe("movedFrom", () => {
  const rows = [{ address: "1031 Victoria Street N, Saint Paul, MN 55103", start: "11:45", status: "confirmed" }, { address: "5420 30th Avenue S, Minneapolis", start: "12:45", status: "confirmed" }];
  it("the same house at another time that day is the showing moved", () => {
    expect(movedFrom(rows, { address: "1031 Victoria St N, Saint Paul, MN 55103", start: "10:45" })?.start).toBe("11:45");
  });
  it("not a different house, the same time, or a cancelled one", () => {
    expect(movedFrom(rows, { address: "1033 Victoria Street N", start: "10:45" })).toBeNull();
    expect(movedFrom(rows, { address: "1031 Victoria Street N", start: "11:45" })).toBeNull();
    expect(movedFrom([{ ...rows[0], status: "cancelled" }], { address: "1031 Victoria Street N", start: "10:45" })).toBeNull();
  });
});
