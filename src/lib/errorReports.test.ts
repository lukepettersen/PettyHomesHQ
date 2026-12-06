import { describe, expect, it } from "vitest";
import { cleanPage, deviceOf, explain, scrub, summarize, type Report } from "./errorReports";

const base: Report = { id: "1", at: new Date("2026-12-05T22:36:00Z"), kind: "page", who: "Alyssa", page: "/people", name: "TypeError", message: "network error", digest: null, online: true, autoReloaded: false, device: "Android · Chrome", deploy: null, prevDeploy: null, downSec: null, lastMemoryMb: null, memoryMb: null };
const at = (iso: string) => new Date(iso);

describe("explain", () => {
  it("a dropped connection with no restart is the device's connection", () => {
    expect(explain(base, [base]).cause).toBe("connection");
    expect(explain({ ...base, online: false }, [base]).cause).toBe("offline");
  });
  it("a dropped connection right when the server restarted on its own blames the restart", () => {
    const start: Report = { ...base, id: "s", kind: "start", at: at("2026-12-05T22:35:10Z"), message: null, deploy: "a", prevDeploy: "a", downSec: 40, lastMemoryMb: 980 };
    const e = explain(base, [base, start]);
    expect(e.cause).toBe("restart");
    expect(e.why).toContain("980 MB");
  });
  it("a restart with a new version is an update", () => {
    const start: Report = { ...base, id: "s", kind: "start", message: null, deploy: "b", prevDeploy: "a" };
    expect(explain(start, [start]).cause).toBe("update");
  });
  it("matches a page error to the server error with the same code", () => {
    const server: Report = { ...base, id: "x", kind: "server", digest: "123", message: "Cannot read properties of undefined" };
    const page: Report = { ...base, message: "An error occurred in the Server Components render", digest: "123" };
    const e = explain(page, [page, server]);
    expect(e.cause).toBe("serverBug");
    expect(e.why).toContain("Cannot read properties");
  });
  it("out-of-date pages and plain page bugs", () => {
    expect(explain({ ...base, name: "ChunkLoadError", message: "Loading chunk 5 failed" }, []).cause).toBe("outdated");
    expect(explain({ ...base, message: "x is not a function" }, []).cause).toBe("pageBug");
  });
});

describe("summarize", () => {
  it("says when it's mostly one person's connection", () => {
    const s = summarize([base, { ...base, id: "2" }, { ...base, id: "3" }]);
    expect(s.total).toBe(3);
    expect(s.headline).toContain("Alyssa");
    expect(s.byCause[0].cause).toBe("connection");
  });
  it("counts a restart once even when an error screen came with it", () => {
    const start: Report = { ...base, id: "s", kind: "start", at: new Date("2026-12-05T22:35:30Z"), message: null, deploy: "a", prevDeploy: "a" };
    const s = summarize([base, start]);
    expect(s.headline).toContain("once");
    expect(s.byCause).toEqual([{ cause: "restart", label: "HQ restarted on its own", n: 1 }]);
    expect(s.byPerson).toEqual([{ who: "Alyssa", n: 1 }]);
  });
  it("doesn't count updates as problems", () => {
    const start: Report = { ...base, kind: "start", message: null, deploy: "b", prevDeploy: "a" };
    expect(summarize([start]).total).toBe(0);
  });
});

describe("cleaning", () => {
  it("strips contact details and query strings", () => {
    expect(scrub("failed for jo@x.com at 612-555-1234")).toBe("failed for [email] at [number]");
    expect(cleanPage("/people?q=Smith")).toBe("/people");
  });
  it("names devices", () => {
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1")).toBe("iPhone · Safari");
    expect(deviceOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36")).toBe("Mac · Chrome");
  });
});
