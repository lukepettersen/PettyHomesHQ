import { describe, expect, it } from "vitest";
import { referrerBoard, type RefPerson, type RefSale } from "./referralBoard";

const amy = { id: "amy", name: "Amy Ash" };
const people: RefPerson[] = [
  { id: "b1", name: "Bo Buyer", referredBy: "Amy Ash", referrer: amy },
  { id: "b2", name: "Cy Client", referredBy: "Amy", referrer: amy },
  { id: "b3", name: "Di Doe", referredBy: "Joe Lender", referrer: null },
  { id: "b4", name: "Ed Egg", referredBy: "none", referrer: null },
];
const sale = (o: Partial<RefSale>): RefSale => ({ status: "closed", closeDate: "2026-05-01", referredFrom: "", people: [], price: 400000, gross: 10000, net: 8000, ...o });

describe("referrerBoard", () => {
  it("groups by the linked contact, then typed names; skips 'none'", () => {
    const b = referrerBoard(people, []);
    expect(b.map((r) => [r.name, r.personId, r.referred.length])).toEqual([["Amy Ash", "amy", 2], ["Joe Lender", null, 1]]);
  });
  it("credits deals from the people they referred, once per sale", () => {
    const b = referrerBoard(people, [sale({ people: [{ id: "b1" }, { id: "b2" }] }), sale({ status: "pending", people: [{ id: "b2" }] }), sale({ status: "fell_through", people: [{ id: "b1" }] })]);
    expect(b[0]).toMatchObject({ name: "Amy Ash", closed: 1, pending: 1, volume: 400000, gross: 10000, lastClose: "2026-05-01" });
  });
  it("a sale's own Referred from counts when its people have no referrer", () => {
    const b = referrerBoard([], [sale({ referredFrom: "Kim Agent" }), sale({ referredFrom: "kim  agent", closeDate: "2026-07-01" })]);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ name: "Kim Agent", closed: 2, lastClose: "2026-07-01", personId: null });
  });
});
