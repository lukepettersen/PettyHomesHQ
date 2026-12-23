import { describe, expect, it } from "vitest";
import { cleanOfferAlerts, offerAlertSubject, offerAlertTo, offerAlertUserIds } from "./offerAlerts";

const team = [{ id: "u1", email: "Luke@x.com" }, { id: "u2", email: "alyssa@x.com" }];

describe("offer alerts", () => {
  it("never saved: everyone except whoever submitted it", () => {
    expect(offerAlertTo(cleanOfferAlerts(null), team, "u1")).toEqual(["alyssa@x.com"]);
  });
  it("saved: the picked teammates (the submitter too) and extra addresses, no repeats", () => {
    const a = cleanOfferAlerts({ userIds: ["u1", "u1", "gone"], extra: [" Bot@Inbox.com ", "not an email", "luke@x.com"] });
    expect(a.extra).toEqual(["bot@inbox.com", "luke@x.com"]);
    expect(offerAlertTo(a, team, "u1")).toEqual(["luke@x.com", "bot@inbox.com"]);
  });
  it("saved with nobody picked sends nothing", () => {
    expect(offerAlertTo(cleanOfferAlerts({ userIds: [], extra: [] }), team, "u1")).toEqual([]);
  });
  it("in-app alerts go to the same teammates", () => {
    expect(offerAlertUserIds(cleanOfferAlerts(null), team, "u1")).toEqual(["u2"]);
    expect(offerAlertUserIds(cleanOfferAlerts({ userIds: ["u1"], extra: [] }), team, "u2")).toEqual(["u1"]);
  });
  it("subject", () => { expect(offerAlertSubject("Nicole & Garrett Hess")).toBe("New Offer Submitted – Nicole & Garrett Hess"); });
});
