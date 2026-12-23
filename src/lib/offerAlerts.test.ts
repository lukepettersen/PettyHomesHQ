import { describe, expect, it } from "vitest";
import { cleanOfferAlerts, offerAlertSubject, offerAlertTo } from "./offerAlerts";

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
  it("subject", () => { expect(offerAlertSubject("Nicole & Garrett Hess")).toBe("New Offer Submitted – Nicole & Garrett Hess"); });
});
