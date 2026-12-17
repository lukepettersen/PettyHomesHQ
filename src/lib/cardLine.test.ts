import { describe, expect, it } from "vitest";
import { answerText, cardLineText, cleanCardLines, lineOptions, validChoice } from "./cardLine";

describe("card line setting", () => {
  it("keeps good choices and falls back to the next task", () => {
    expect(cleanCardLines({ buyer: "notes", listing: "q:sellerNotes" })).toEqual({ buyer: "notes", listing: "q:sellerNotes" });
    expect(cleanCardLines({ buyer: "q:bad key!", listing: 4 })).toEqual({ buyer: "task", listing: "task" });
    expect(cleanCardLines(null)).toEqual({ buyer: "task", listing: "task" });
  });
  it("never offers commission or BAC", () => {
    expect(validChoice("q:commission")).toBe(false);
    expect(validChoice("q:BAC")).toBe(false);
    const opts = lineOptions([{ name: "Listing", fields: [{ key: "commission", label: "Commission", type: "pct" }, { key: "notes2", label: "Seller notes", type: "text" }, { key: "who", label: "Client", type: "client" }] },
      { name: "Again", fields: [{ key: "notes2", label: "Seller notes", type: "text" }] }]);
    expect(opts.map((o) => o.value)).toEqual(["task", "notes", "q:notes2"]);
    expect(opts[2]).toEqual({ value: "q:notes2", label: "Seller notes", group: "Listing" });
  });
  it("shows answers as one short line", () => {
    expect(answerText("2027-01-05", "date")).toBe("Jan 5, 2027");
    expect(answerText("450000", "money")).toBe("$450,000");
    expect(answerText("yes", "yesno")).toBe("Yes");
    expect(answerText("Paint first\n\nThen photos", "text")).toBe("Paint first · Then photos");
    expect(answerText("  ", "text")).toBe("");
  });
  it("reads the chosen answer off the file", () => {
    const f = { notes: "Wants to list in March", info: { sellerNotes: "Waiting on roof", listDate: "2027-03-01" } };
    const type = (k: string) => (k === "listDate" ? "date" : "text");
    expect(cardLineText("notes", f, type)).toBe("Wants to list in March");
    expect(cardLineText("q:sellerNotes", f, type)).toBe("Waiting on roof");
    expect(cardLineText("q:listDate", f, type)).toBe("Mar 1, 2027");
    expect(cardLineText("q:missing", f, type)).toBe("");
  });
});
