import { describe, expect, it } from "vitest";
import { cleanOther, otherByYear, parseMoney, parseOtherPaste } from "./otherIncome";

describe("parseMoney", () => {
  it("reads sheet money", () => {
    expect(parseMoney("$1,185.78")).toBe(1185.78);
    expect(parseMoney(" $ - ")).toBe(0);
    expect(parseMoney("")).toBe(0);
    expect(parseMoney("(250)")).toBe(-250);
    expect(parseMoney("abc")).toBeNull();
  });
});

describe("parseOtherPaste", () => {
  const sheet = [
    "\t\t(EOY NUMBERS)\t\t\t",
    "YEAR\teXp Misc\teXp Misc\tCommission\tARG Q1\tTOTAL",
    "2019\t$1,185.78\t$ -\t$50,000.00\t$300.00\t$51,485.78",
    "2021\t$1,107.00\t$1,056.69\t$80,000.00\t\t$82,163.69",
    "CAREER\t$2,292.78\t$1,056.69\t$130,000.00\t$300.00\t$133,649.47",
  ].join("\n");
  it("keeps income columns, skips Commission, TOTAL and CAREER, names a repeated heading", () => {
    const r = parseOtherPaste(sheet);
    if ("error" in r) throw new Error(r.error);
    expect(r.other.kinds).toEqual(["eXp Misc", "eXp Misc (EOY NUMBERS)", "ARG Q1"]);
    expect(r.skipped).toEqual(["Commission", "TOTAL"]);
    expect(r.other.rows).toEqual([
      { year: 2021, amounts: { "eXp Misc": 1107, "eXp Misc (EOY NUMBERS)": 1056.69 } },
      { year: 2019, amounts: { "eXp Misc": 1185.78, "ARG Q1": 300 } },
    ]);
    expect(otherByYear(r.other).get(2021)).toBe(2163.69);
  });
  it("needs the heading row", () => {
    expect(parseOtherPaste("2019\t5")).toEqual({ error: expect.stringContaining("YEAR") });
  });
});

describe("cleanOther", () => {
  it("dedupes columns, merges a repeated year, drops unknown columns and empty years", () => {
    const o = cleanOther({ kinds: [" ARG ", "arg", "Insurance", ""], rows: [{ year: 2024, amounts: { ARG: 5, Other: 9 } }, { year: 2024, amounts: { Insurance: 3 } }, { year: 2023, amounts: { ARG: 0 } }, { year: 12, amounts: { ARG: 1 } }] });
    expect(o).toEqual({ kinds: ["ARG", "Insurance"], rows: [{ year: 2024, amounts: { ARG: 5, Insurance: 3 } }] });
  });
});
