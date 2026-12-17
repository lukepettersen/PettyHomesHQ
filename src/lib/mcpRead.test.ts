import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { TOOLS } from "./mcp";
import { READ_TOOLS, READ_TOOL_NAMES, boardForClaude, daysBetween, groupPipeline, labelAnswers, safeInfo, sideArg, type PipeFile } from "./mcpRead";

const stages = { listing: [{ id: "l1", name: "Coming soon" }, { id: "l2", name: "Active" }], buyer: [{ id: "b1", name: "Consult" }, { id: "b2", name: "Searching" }] };
const file = (o: Partial<PipeFile>): PipeFile => ({ id: "f", kind: "listing", personId: "p", personName: "Pat", statusId: null, status: null, statusSince: "2026-12-01T12:00:00.000Z", address: null, price: null, info: {}, contractId: null, ...o });

describe("read-only tools", () => {
  it("are all marked read-only and are in the connector's list", () => {
    for (const t of READ_TOOLS) {
      expect(t.annotations.readOnlyHint, t.name).toBe(true);
      expect(t.annotations.destructiveHint, t.name).toBe(false);
      expect(TOOLS.some((x) => x.name === t.name), t.name).toBe(true);
    }
    expect([...READ_TOOL_NAMES].sort()).toEqual(["event_waitlist", "file_details", "list_appointments", "list_contacts", "list_documents", "list_events", "list_listings", "list_notes", "list_sales", "list_showings", "list_tasks", "list_transactions", "read_document", "read_whiteboard", "sales_pipeline", "transaction_details"]);
  });
  it("never write: the server code has no create, update, delete, activity log or sends", () => {
    const src = readFileSync(new URL("../server/mcpRead.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
    for (const bad of [".create(", ".createMany(", ".update(", ".updateMany(", ".upsert(", ".delete(", ".deleteMany(", "$executeRaw", "$queryRaw", "$transaction", "logActivity", "sendText", "sendGmail", "runAssistantTool", "putFile", "removeFile", "addBoardNote", "removeBoardNote", "saveItems", "saveBoard"])
      expect(src.includes(bad), bad).toBe(false);
  });
});

describe("groupPipeline", () => {
  const files = [
    file({ id: "a", status: "Active", statusId: "l2", address: "1 Elm St", price: 450000, info: { active: "2026-12-10", commission: "3%" } }),
    file({ id: "b", status: "Coming soon", statusId: "l1", address: "2 Oak Ave", contractId: "pa1" }),
    file({ id: "c", kind: "buyer", status: "Searching", statusId: "b2", info: { areas: "Edina", range: "$400–500k" } }),
    file({ id: "d", kind: "buyer" }),
  ];
  it("groups sellers then buyers by stage in board order, with list date and days on market", () => {
    const g = groupPipeline(files, stages, "2026-12-17", { side: null, stage: "" });
    expect(g.map((x) => x.side)).toEqual(["seller", "buyer"]);
    expect(g[0].stages.map((x) => x.stage)).toEqual(["Coming soon", "Active"]);
    expect(g[0].stages[1].files[0]).toMatchObject({ file_id: "a", address: "1 Elm St", list_price: 450000, list_date: "2026-12-10", days_on_market: 7, days_in_stage: 16, under_contract: false });
    expect(g[0].stages[0].files[0]).toMatchObject({ under_contract: true, transaction_id: "pa1" });
    expect(g[1].stages.map((x) => x.stage)).toEqual(["Searching", "No stage"]);
    expect(g[1].stages[0].files[0]).toMatchObject({ looking_for: "Edina · $400–500k" });
  });
  it("never includes commission", () => {
    expect(JSON.stringify(groupPipeline(files, stages, "2026-12-17", { side: null, stage: "" }))).not.toContain("3%");
  });
  it("filters by side and stage", () => {
    expect(groupPipeline(files, stages, "2026-12-17", { side: "buyer", stage: "" }).map((x) => x.side)).toEqual(["buyer"]);
    const g = groupPipeline(files, stages, "2026-12-17", { side: null, stage: "active" });
    expect(g[0].stages.map((x) => x.stage)).toEqual(["Active"]);
    expect(g[1].stages).toEqual([]);
  });
});

describe("helpers", () => {
  it("labels answers in form order, keeps unknown keys, drops commission and blanks", () => {
    const form = [{ name: "Terms", fields: [{ key: "earnest", label: "Earnest money" }, { key: "commission", label: "Commission" }] }, { name: "Dates", fields: [{ key: "earnest", label: "dup" }] }];
    expect(labelAnswers(form, { earnest: "$5,000", commission: "2.5%", bac: "2%", extra: "x", blank: " " })).toEqual([
      { section: "Terms", question: "Earnest money", answer: "$5,000" }, { section: "Other", question: "extra", answer: "x" },
    ]);
  });
  it("safeInfo and small parsers", () => {
    expect(safeInfo(null)).toEqual({});
    expect(safeInfo({ a: "1", bac: "2", n: 3 })).toEqual({ a: "1" });
    expect(daysBetween("2026-12-10", "2026-12-17")).toBe(7);
    expect(daysBetween(null, "2026-12-17")).toBeNull();
    expect(sideArg("seller")).toBe("seller");
    expect(sideArg("both")).toBeNull();
  });
});

describe("boardForClaude", () => {
  it("reads the board top to bottom, left to right, with colors and contacts", () => {
    const colors = ["#y", "#g"];
    const out = boardForClaude([
      { id: "a", kind: "note", x: 500, y: 10, text: "**Call** Sue", color: "#g" },
      { id: "b", kind: "text", x: 0, y: 30, text: "Goals" },
      { id: "c", kind: "person", x: 0, y: 400, text: "", personId: "p1", group: "g1" },
      { id: "d", kind: "note", x: 0, y: 800, text: "   ", color: "#y" },
    ], new Map([["p1", "Pat Lee"]]), colors, (t) => t.replace(/\*\*/g, ""));
    expect(out).toEqual([
      { kind: "text", text: "Goals", color: undefined, group: undefined },
      { kind: "sticky note", text: "Call Sue", color: "green", group: undefined },
      { kind: "contact", name: "Pat Lee", person_id: "p1", group: "g1" },
    ]);
  });
});
