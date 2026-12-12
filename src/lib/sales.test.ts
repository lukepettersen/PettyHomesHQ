import { describe, expect, it } from "vitest";
import { projections, breakdown, clientNameOf, commissionPctOf, compareYears, contactNameFor, dashboard, familyOf, importKeyOf, lenderLabel, matchSale, moneyFor, periodOf,
  readSaleDate, readSalesCsv, sourceLabel, totals, yearSummary, cleanSaleColumns, cleanStartYear, DEFAULT_SALE_COLUMNS, startYearOf, type StatSale } from "./sales";

const s = (closeDate: string | null, o: Partial<StatSale> = {}): StatSale => ({ status: "closed", side: "buyer", closeDate, source: "SPHERE", referredFrom: "", price: 400000, listPrice: 400000, gross: 10800, net: 10152, commissionPaid: true, ...o });

describe("sales math, like the master file's SUMMARY and SALES COMPARE (owner request 2026-11-22)", () => {
  it("totals a set of sales", () => {
    const t = totals([s("2026-01-05"), s("2026-02-01", { price: 600000, listPrice: 500000, gross: 16200, net: 15228 })]);
    expect(t).toMatchObject({ deals: 2, volume: 1000000, avgPrice: 500000, gross: 27000, net: 25380 });
    expect(t.grossPct).toBeCloseTo(2.7); expect(t.splitPct).toBeCloseTo(94); expect(t.netPct).toBeCloseTo(111.11, 1);
  });
  it("summarizes by year, with buyer and seller, counting closed sales only", () => {
    const rows = [s("2025-03-01"), s("2026-01-01", { side: "seller" }), s("2026-05-01"), s(null, { status: "pending" }), s("2026-06-01", { status: "fell_through" })];
    const all = yearSummary(rows);
    expect(all.years.map((y) => [y.year, y.deals])).toEqual([[2025, 1], [2026, 2]]);
    expect(all.career.deals).toBe(3);
    expect(yearSummary(rows, "seller").career.deals).toBe(1);
  });
  it("compares the same month / quarter / year across years", () => {
    const rows = [s("2026-11-20"), s("2026-10-01"), s("2025-11-07"), s("2024-12-01"), s("2023-02-01")];
    const today = "2026-11-22";
    expect(compareYears(rows, periodOf("month", today)).map((y) => [y.year, y.deals])).toEqual([[2026, 1], [2025, 1], [2024, 0], [2023, 0]]);
    expect(compareYears(rows, periodOf("quarter", today)).map((y) => [y.year, y.deals])).toEqual([[2026, 2], [2025, 1], [2024, 1], [2023, 0]]);
    expect(compareYears(rows, periodOf("year", today)).map((y) => y.deals)).toEqual([2, 1, 1, 1]);
    expect(periodOf("quarter", today)).toMatchObject({ quarter: 4, label: "Q4" });
  });
  it("breaks a year down by lead source and referral", () => {
    const rows = [s("2026-01-01", { source: "TEAM LEAD" }), s("2026-02-01", { source: "SPHERE", price: 900000, referredFrom: "AJ Gimme" }), s("2026-03-01", { source: "SPHERE" }), s("2025-01-01")];
    expect(breakdown(rows, "source", periodOf("year", "2026-11-22"), 2026).map((b) => [b.key, b.deals])).toEqual([["SPHERE", 2], ["TEAM LEAD", 1]]);
    expect(breakdown(rows, "referredFrom", periodOf("year", "2026-11-22"), 2026)[0]).toMatchObject({ key: "AJ Gimme", deals: 1 });
    // Initial source: blank counts under the sale's own source.
    const init = breakdown(rows.map((r, i) => ({ ...r, initialSource: i === 0 ? "ZILLOW" : "" })), "initialSource", periodOf("year", "2026-11-22"), 2026);
    expect(init.reduce((n, b) => n + b.deals, 0)).toBe(breakdown(rows, "source", periodOf("year", "2026-11-22"), 2026).reduce((n, b) => n + b.deals, 0));
  });
  it("shows pending, closed in the period and commission still owed", () => {
    const rows = [s(null, { status: "pending", price: 500000, gross: 13500 }), s("2026-11-20", { commissionPaid: false, gross: 17955, net: 16877.7 }), s("2026-03-01")];
    const d = dashboard(rows, periodOf("month", "2026-11-22"));
    expect(d.pending).toMatchObject({ deals: 1, volume: 500000, gross: 13500 });
    expect(d.closed.deals).toBe(1);
    expect(d.outstanding).toMatchObject({ deals: 1, gross: 17955, net: 16877.7 });
  });
});

describe("reading the master file and matching contacts", () => {
  const csv = [
    "CLIENT NAME,PROPERTY ADDRESS,City,ZIP Code,CLOSE DATE,DEAL TYPE,MONTH,Month #,QUARTER,YEAR,SOURCE,LENDER,Referred From,SALE PRICE,SELLER CONTRIBUTIONS,NET TO SELLER,LIST PRICE,NET %,COMMISSION %,GROSS COMMISSION,Brokerage Fee,LC,TC,E&O,Media Package,Home Readiness,Z Showcase,Referral Fee,Broker Admin,COMMISION,SPLIT %,DEAL COMPLETED?,COMMISSION PAID?,ON TIME CLOSE?,INITIAL SOURCE",
    'Sharpe/Nguyen,2001 Westwood Hills Drive,Saint Louis Park,55426,11/20/2026,BUYER,November,11,4,2026,PAST CLIENT REFERRAL,BRYAN MEREDITH,Will & Katie Sharpe,"$665,000.00","$10,000.00","$655,000.00","$699,900.00",93.58%,2.70%,"$17,955.00",$0.00,$0,$0,$0,$0,$0,$0,$0,$695,"$16,877.70",94.00%,YES,NO,YES,SPHERE',
    "Cronin,1427 Monroe St NE,Minneapolis,55413,5/18/18,BUYER,May,5,2,2018,SPHERE,OTHER,None,354000,5000,349000,320000,109.06%,2.70%,9558,,,,,,,,,,5734.80,60.00%,YES,YES,YES,SPHERE",
    ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,#REF,,,,",
  ].join("\n");
  it("reads the DATA tab's columns", () => {
    const r = readSalesCsv(csv);
    expect(r.problem).toBeNull();
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ clientName: "Sharpe/Nguyen", closeDate: "2026-11-20", side: "buyer", price: 665000, contributions: 10000, listPrice: 699900, commissionPct: 2.7,
      gross: 17955, fees: 695, net: 16877.7, splitPct: 94, commissionPaid: false, referredFrom: "Will & Katie Sharpe", source: "PAST CLIENT REFERRAL" });
    expect(r.rows[1]).toMatchObject({ closeDate: "2018-05-18", referredFrom: "", commissionPaid: true, fees: 0 });
    expect(readSalesCsv("a,b\n1,2").problem).toMatch(/headings/);
    expect(readSaleDate("2/30/2026")).toBeNull();
    expect(importKeyOf("2026-11-20", "buyer", "2001 Westwood Hills Drive")).toBe("2026-11-20|buyer|2001 westwood");
  });
  it("matches by address and name, and leaves unsure ones for review", () => {
    const people = [
      { id: "a", name: "Will & Katie Sharpe", addresses: ["3344 Alabama Ave S, St. Louis Park"], pastClient: true },
      { id: "b", name: "Tony Wagner & Laura Schmidt", addresses: ["3804 Harriet Ave, Minneapolis"], pastClient: true },
      { id: "c", name: "Brian Brown", addresses: [], pastClient: true },
      { id: "d", name: "Kelly Brown", addresses: [], pastClient: false },
      { id: "e", name: "Pat Weesner", addresses: [], pastClient: false },
      { id: "f", name: "Someone Else", addresses: ["2001 Westwood Hills Dr"], pastClient: false },
    ];
    expect(matchSale({ clientName: "Wagner/Schmidt", address: "3804 Harriet" }, people)).toEqual({ sure: ["b"], maybe: [] });
    expect(matchSale({ clientName: "Sharpe", address: "3344 Alabama Ave S" }, people).sure).toEqual(["a"]);
    expect(matchSale({ clientName: "Wagner/Schmidt", address: "1 Other St" }, people).sure).toEqual(["b"]); // both names, only one contact
    expect(matchSale({ clientName: "Brown", address: "6524 Riverwood Lane" }, people).maybe.map((m) => m.id)).toEqual(["c", "d"]); // two Browns: review
    expect(matchSale({ clientName: "Weesner", address: "4204 19th Ave S" }, people).maybe.map((m) => m.id)).toEqual(["e"]);
    expect(matchSale({ clientName: "Sharpe/Nguyen", address: "2001 Westwood Hills Drive" }, people).maybe.map((m) => [m.id, m.why])).toEqual([["f", "same address"]]);
    expect(matchSale({ clientName: "Zzyzx", address: "9 Nowhere" }, people)).toEqual({ sure: [], maybe: [] });
    expect(familyOf("Honey Brothers 2")).toEqual(["brothers"]);
    expect(contactNameFor("Sharpe/Nguyen")).toBe("Sharpe & Nguyen");
  });
});

describe("a sale from a purchase agreement", () => {
  it("fills in the master file's columns", () => {
    expect(commissionPctOf("2.7", 400000)).toBe(2.7);
    expect(commissionPctOf("$5,000", 400000)).toBe(1.25);
    expect(commissionPctOf("", 400000)).toBe(0);
    expect(lenderLabel("seller", "", "")).toBe("N/A");
    expect(lenderLabel("buyer", "Cash", "")).toBe("CASH");
    expect(lenderLabel("buyer", "Conventional", "Bryan Meredith")).toBe("BRYAN MEREDITH");
    expect(sourceLabel("Zillow Preferred")).toBe("ZILLOW");
    expect(sourceLabel("Sphere Referral")).toBe("SPHERE REFERRAL");
    expect(clientNameOf("Will & Katie Sharpe")).toBe("Sharpe");
    expect(clientNameOf("Tony Wagner & Laura Schmidt")).toBe("Wagner/Schmidt");
    expect(moneyFor(665000, 2.7, 94)).toEqual({ gross: 17955, net: 16877.7 });
  });
});

describe("All sales columns", () => {
  it("keeps known columns in the usual order, always with Client", () => {
    expect(cleanSaleColumns(null)).toEqual(DEFAULT_SALE_COLUMNS);
    expect(cleanSaleColumns(["net", "bogus", "address"])).toEqual(["client", "address", "net"]);
  });
});

describe("dashboard cards", () => {
  it("keeps known cards and sizes, and fills in the default", async () => {
    const { cleanDashboard, DEFAULT_DASHBOARD, byMonth } = await import("./sales");
    expect(cleanDashboard(null)).toEqual(DEFAULT_DASHBOARD);
    expect(cleanDashboard([{ id: "a", kind: "monthly", size: "half" }, { id: "a", kind: "net", size: "huge" }, { kind: "nope" }])).toEqual([
      { id: "a", kind: "monthly", size: "half" }, { id: "net-1", kind: "net", size: "small" }]);
    expect(cleanDashboard([])).toEqual([]);
    const m = byMonth([s("2026-03-02"), s("2026-03-20", { price: 100000 }), s("2025-03-01")], 2026);
    expect(m[2]).toEqual({ month: 3, deals: 2, volume: 500000 });
  });
});

describe("summary by quarter and month", () => {
  it("groups closed sales and limits to one year", async () => {
    const { summaryBy } = await import("./sales");
    const rows = [s("2026-11-02"), s("2026-10-20", { side: "seller" }), s("2026-03-01"), s("2025-11-01"), s(null, { status: "pending" })];
    expect(summaryBy(rows, "quarter").rows.map((r) => [r.label, r.deals])).toEqual([["Q4 2025", 1], ["Q1 2026", 1], ["Q4 2026", 2]]);
    expect(summaryBy(rows, "month", undefined, 2026).rows.map((r) => r.label)).toEqual(["Mar 2026", "Oct 2026", "Nov 2026"]);
    expect(summaryBy(rows, "month", "seller", 2026).total.deals).toBe(1);
    expect(summaryBy(rows, "year").total.deals).toBe(4);
  });
});

describe("tile lines", () => {
  it("keeps a line only where it fits the tile", async () => {
    const { cleanDashboard } = await import("./sales");
    expect(cleanDashboard([{ id: "g", kind: "gross", size: "small", sub: "perSale" }, { id: "o", kind: "owed", size: "small", sub: "perSale" }, { id: "n", kind: "net", size: "small", sub: "usual" }]))
      .toEqual([{ id: "g", kind: "gross", size: "small", sub: "perSale" }, { id: "o", kind: "owed", size: "small" }, { id: "n", kind: "net", size: "small" }]);
  });
});

describe("a new year shows as soon as a sale is dated in it (owner request 2026-11-25)", () => {
  it("lists 2027 with its pending sale everywhere", async () => {
    const { saleYears, summaryBy, compareYears, periodOf } = await import("./sales");
    const rows = [s("2026-03-01"), s("2027-02-10", { status: "pending", price: 500000 }), s("2028-01-01", { status: "fell_through" })];
    expect(saleYears(rows, "2026-11-25")).toEqual([2027, 2026]);
    const y = summaryBy(rows, "year");
    // Pending sales count in deals, volume and income too; Pending says how many of them haven't closed yet.
    expect(y.rows.map((r) => [r.key, r.deals, r.volume, r.pending])).toEqual([["2026", 1, 400000, 0], ["2027", 1, 500000, 1]]);
    expect(y.total).toMatchObject({ deals: 2, volume: 900000, pending: 1, pendingVolume: 500000 });
    expect(compareYears(rows, periodOf("year", "2026-11-25")).map((r) => [r.year, r.deals, r.pending])).toEqual([[2027, 1, 1], [2026, 1, 0]]);
  });
});

describe("commission not paid / paid (owner request 2026-11-25)", () => {
  it("counts pending sales as not paid, for the period", () => {
    const rows = [s("2027-02-01", { status: "pending", net: 10751, gross: 11438 }), s("2027-03-01", { commissionPaid: false, net: 5000, gross: 6000 }), s("2027-04-01", { net: 7000, gross: 8000 }), s("2026-05-01", { commissionPaid: false })];
    const d = dashboard(rows, periodOf("year", "2027-06-01"));
    expect(d.notPaid).toMatchObject({ deals: 2, pending: 1, net: 15751, gross: 17438 });
    expect(d.paid).toMatchObject({ deals: 1, net: 7000 });
  });
});

describe("sales, closed and pending tiles (owner request 2026-11-25)", () => {
  it("splits the period into closed and pending", () => {
    const rows = [s("2027-02-01", { status: "pending", price: 457500 }), s("2027-03-01", { price: 300000 }), s(null, { status: "pending" })];
    const d = dashboard(rows, periodOf("year", "2027-06-01"));
    expect([d.closed.deals, d.closedOnly.deals, d.pendingNow.deals, d.pending.deals]).toEqual([2, 1, 1, 2]);
    expect(d.closedOnly.volume).toBe(300000);
  });
});

describe("Future projections (owner's master file, 2026-12-02)", () => {
  it("year so far, last 12 months, last 6 × 2, last 3 × 4; future and fell-through sales don't count", () => {
    const sale = (closeDate: string, status = "closed") => ({ status, side: "buyer", closeDate, source: "", referredFrom: "", price: 100000, listPrice: 0, gross: 3000, net: 2000, commissionPaid: false });
    const r = projections([sale("2025-12-20"), sale("2026-03-01"), sale("2026-07-01"), sale("2026-10-15"), sale("2026-11-01", "fell_through"), sale("2026-12-20", "pending")], "2026-12-02");
    // This year: 2026-03-01, 07-01, 10-15 and the pending 12-20 = 4 × 365 ÷ (335 + 30) = 4.
    expect(r.map((x) => x.sales)).toEqual([4, 4, 4, 4]);
    expect(r[2]).toMatchObject({ label: "6 month", volume: 400000, income: 8000 });
  });
});

describe("referralPctOf", () => {
  it("reads the contract's Referral % answer", async () => {
    const { referralPctOf } = await import("./sales");
    expect(referralPctOf({ referral: "Yes", referralPct: "25%" })).toBe(25);
    expect(referralPctOf({ referral: "No" })).toBe(0);
  });
});

describe("dashboard start year", () => {
  it("opens on this year, next year or a fixed year", () => {
    expect(startYearOf(cleanStartYear(undefined), "2026-12-12")).toBe(2026);
    expect(startYearOf(cleanStartYear("next"), "2026-12-12")).toBe(2027);
    expect(startYearOf(cleanStartYear(2025), "2027-03-01")).toBe(2025);
    expect(cleanStartYear("junk")).toBe("current");
  });
});
