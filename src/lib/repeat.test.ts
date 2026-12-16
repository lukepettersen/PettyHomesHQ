import { describe, expect, it } from "vitest";
import { firstFit, nextByRule, parseRule, ruleCode, ruleLabel } from "./repeat";
import { nextDue, repeatLabel } from "./tasks";

const r = (code: string) => parseRule(code)!;

describe("custom repeats", () => {
  it("round-trips codes and rejects junk", () => {
    for (const c of ["C:day:3", "C:week:1:1,3,5", "C:month:1:d15", "C:month:1:d-1", "C:month:2:w2-2", "C:month:1:w-1-5", "C:year:1"]) expect(ruleCode(r(c))).toBe(c);
    expect(parseRule("C:month:1:d32")).toBeNull();
    expect(parseRule("C:week:0:1")).toBeNull();
    expect(parseRule("MONTHLY")).toBeNull();
  });
  it("every N days / years", () => {
    expect(nextByRule("2026-12-30", r("C:day:3"))).toBe("2027-01-02");
    expect(nextByRule("2028-02-29", r("C:year:1"))).toBe("2029-02-28");
  });
  it("specific weekdays", () => {
    // 2026-12-16 is a Wednesday
    expect(nextByRule("2026-12-16", r("C:week:1:1,3,5"))).toBe("2026-12-18"); // Fri
    expect(nextByRule("2026-12-18", r("C:week:1:1,3,5"))).toBe("2026-12-21"); // Mon
    expect(nextByRule("2026-12-14", r("C:week:2:1"))).toBe("2026-12-28"); // every other Monday
    expect(nextByRule("2026-12-18", r("C:week:1:1,2,3,4,5"))).toBe("2026-12-21"); // weekdays skip the weekend
  });
  it("day of the month, including the last day", () => {
    expect(nextByRule("2026-12-20", r("C:month:1:d20"))).toBe("2027-01-20");
    expect(nextByRule("2026-12-05", r("C:month:1:d20"))).toBe("2026-12-20");
    expect(nextByRule("2027-01-31", r("C:month:1:d-1"))).toBe("2027-02-28");
    expect(nextByRule("2027-02-28", r("C:month:1:d31"))).toBe("2027-03-31"); // no drift after a short month
    expect(nextByRule("2026-12-15", r("C:month:3:d1"))).toBe("2027-03-01");
  });
  it("nth weekday of the month", () => {
    expect(nextByRule("2026-12-16", r("C:month:1:w2-2"))).toBe("2027-01-12"); // 2nd Tue (Dec's was the 8th)
    expect(nextByRule("2026-12-01", r("C:month:1:w2-2"))).toBe("2026-12-08");
    expect(nextByRule("2026-12-01", r("C:month:1:w-1-5"))).toBe("2026-12-25"); // last Friday
  });
  it("moves a due date onto the pattern", () => {
    expect(firstFit("2026-12-16", r("C:week:1:1,5"))).toBe("2026-12-18");
    expect(firstFit("2026-12-18", r("C:week:1:1,5"))).toBe("2026-12-18");
    expect(firstFit("2026-12-16", r("C:month:1:d15"))).toBe("2027-01-15");
  });
  it("labels", () => {
    const L = (c: string) => ruleLabel(r(c));
    expect(L("C:week:1:1,3,5")).toBe("Every Mon, Wed, Fri");
    expect(L("C:week:1:1,2,3,4,5")).toBe("Every weekday");
    expect(L("C:week:2:1")).toBe("Every 2 weeks on Mon");
    expect(L("C:month:1:d15")).toBe("Monthly on the 15th");
    expect(L("C:month:1:d-1")).toBe("Monthly on the last day");
    expect(L("C:month:2:w2-2")).toBe("Every 2 months on the 2nd Tue");
    expect(L("C:day:3")).toBe("Every 3 days");
  });
  it("tasks use them", () => {
    expect(nextDue("2026-12-16", "C:week:1:1,3,5")).toBe("2026-12-18");
    expect(nextDue("2026-12-15", "MONTHLY")).toBe("2027-01-15");
    expect(repeatLabel("C:month:1:d-1")).toBe("Monthly on the last day");
    expect(repeatLabel("WEEKLY")).toBe("Weekly");
  });
});
