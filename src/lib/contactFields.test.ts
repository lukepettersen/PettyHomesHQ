import { describe, expect, it } from "vitest";
import { changedList, formatAddress, resolveContactFields, withMailingAddress, type ContactOptions } from "./contactFields";

const o: ContactOptions = {
  stages: [{ id: "s1", name: "FSBO" }, { id: "s2", name: "Past client" }],
  followUpDays: [7, 30, 90],
  team: [{ id: "u1", name: "Luke Pettersen" }, { id: "u2", name: "Alyssa Carlson" }],
};
const ok = (a: Record<string, unknown>, upd = false) => { const r = resolveContactFields(a, o, upd); if ("error" in r) throw new Error(r.error); return r.changes; };
const err = (a: Record<string, unknown>, upd = false) => { const r = resolveContactFields(a, o, upd); return "error" in r ? r.error : ""; };

describe("resolveContactFields", () => {
  it("matches HQ's own stages, follow-ups, teammates and types", () => {
    expect(ok({ stage: "fsbo", follow_up_days: 7, assigned_to: "alyssa", type: "Client / sphere" })).toEqual({ stageId: "s1", followUpDays: 7, assignedToId: "u2", partnerType: null });
    expect(ok({ type: "Lender" }).partnerType).toBe("lender");
    expect(ok({ type: "transaction coordinator" }).partnerType).toBe("tc");
    expect(ok({ assigned_to: "Luke Pettersen", follow_up_days: "30" })).toEqual({ assignedToId: "u1", followUpDays: 30 });
    expect(ok({ stage: "none", follow_up_days: 0 })).toEqual({ stageId: null, followUpDays: null });
  });
  it("leaves out what wasn't sent", () => {
    expect(ok({ stage: "", name: "Ann", phone: "" })).toEqual({});
    expect(ok({ name: "Ann  Lee", phone: "(612) 555-0100", email: "Ann@X.com" }, true)).toEqual({ name: "Ann Lee", phone: "6125550100", email: "ann@x.com" });
  });
  it("says clearly when a value doesn't exist", () => {
    expect(err({ stage: "Hot lead" })).toBe('There\'s no stage called "Hot lead" in HQ. Stages: "FSBO", "Past client".');
    expect(err({ follow_up_days: 14 })).toContain("Options: 7, 30, 90 days");
    expect(err({ assigned_to: "Bob" })).toContain('no teammate called "Bob"');
    expect(err({ type: "Plumber" })).toContain('Types: "Client / sphere", "Realtor"');
    expect(err({ phone: "555" }, true)).toContain("doesn't look like a phone number");
    expect(err({ email: "nope" }, true)).toContain("isn't a valid email");
    expect(err({ address: { city: "Edina" } })).toBe("The address needs a street.");
  });
});

describe("addresses", () => {
  it("formats the parts the way HQ shows them", () => {
    expect(formatAddress({ street: "123 Main St", city: "Edina", state: "mn", zip: "55436" })).toBe("123 Main St, Edina, MN 55436");
    expect(formatAddress({ street: "123 Main St" })).toBe("123 Main St");
    expect(formatAddress({ street: "1 A St", state: "Minnesota" })).toEqual({ error: '"Minnesota" isn\'t a state; use the 2-letter code, like MN.' });
  });
  it("makes the new address the mailing one and keeps the others", () => {
    expect(withMailingAddress([], "1 A St")).toEqual([{ label: "Home", value: "1 A St", mailing: true }]);
    const rows = [{ label: "Home", value: "1 A St", mailing: true }, { label: "Cabin", value: "9 Lake Rd", mailing: false }];
    expect(withMailingAddress(rows, "2 B St")).toEqual([{ label: "Home", value: "2 B St", mailing: true }, { label: "Cabin", value: "9 Lake Rd", mailing: false }]);
    expect(withMailingAddress(rows, "9 lake rd")).toEqual([{ label: "Home", value: "1 A St", mailing: false }, { label: "Cabin", value: "9 Lake Rd", mailing: true }]);
  });
  it("names what changed", () => {
    expect(changedList({ stageId: "s1", followUpDays: 7, address: "x" })).toBe("stage, follow-up and address");
    expect(changedList({ name: "A" })).toBe("name");
  });
});
