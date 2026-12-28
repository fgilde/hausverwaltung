import { describe, expect, it } from "vitest";
import {
  applyTableQuery,
  compareSortValues,
  matchesSearch,
  nextSort,
  parseSort,
  readTableQuery,
  floorRank,
  compareLabels,
  sortOptions,
  toCsv,
  unitSortKey,
  writeTableQuery,
  type TableRowData,
} from "./data-table";

describe("parseSort / nextSort", () => {
  it("liest Spalte und Richtung", () => {
    expect(parseSort("amount:desc")).toEqual({ col: "amount", dir: "desc" });
    expect(parseSort("amount")).toEqual({ col: "amount", dir: "asc" });
    expect(parseSort("")).toBeNull();
    expect(parseSort(null)).toBeNull();
  });
  it("erste Richtung je Spalte: Datum/Betrag absteigend → aufsteigend → Standard", () => {
    expect(nextSort(null, "start", "desc")).toEqual({ col: "start", dir: "desc" });
    expect(nextSort({ col: "start", dir: "desc" }, "start", "desc")).toEqual({ col: "start", dir: "asc" });
    expect(nextSort({ col: "start", dir: "asc" }, "start", "desc")).toBeNull();
  });
  it("Klick: auf → ab → aus, andere Spalte beginnt aufsteigend", () => {
    expect(nextSort(null, "a")).toEqual({ col: "a", dir: "asc" });
    expect(nextSort({ col: "a", dir: "asc" }, "a")).toEqual({ col: "a", dir: "desc" });
    expect(nextSort({ col: "a", dir: "desc" }, "a")).toBeNull();
    expect(nextSort({ col: "a", dir: "desc" }, "b")).toEqual({ col: "b", dir: "asc" });
  });
});

describe("compareSortValues", () => {
  it("Zahlen numerisch, nicht als Text", () => {
    expect(compareSortValues(900, 1000)).toBeLessThan(0);
    expect(compareSortValues(900, 1000, "desc")).toBeGreaterThan(0);
  });
  it("Text natürlich und ohne Groß-/Kleinschreibung", () => {
    expect(compareSortValues("Whg 2", "Whg 10")).toBeLessThan(0);
    expect(compareSortValues("müller", "Meier")).toBeGreaterThan(0);
    expect(compareSortValues("abc", "ABC")).toBe(0);
  });
  it("Datum", () => {
    expect(compareSortValues(new Date("2025-01-02"), new Date("2024-12-31"))).toBeGreaterThan(0);
  });
  it("leere Werte immer am Ende", () => {
    expect(compareSortValues(null, 1)).toBeGreaterThan(0);
    expect(compareSortValues(null, 1, "desc")).toBeGreaterThan(0);
    expect(compareSortValues("", "a", "desc")).toBeGreaterThan(0);
    expect(compareSortValues(undefined, null)).toBe(0);
  });
});

describe("matchesSearch", () => {
  it("alle Wörter, beliebige Reihenfolge, ohne Groß-/Kleinschreibung", () => {
    expect(matchesSearch("Musterstraße 7 · Whg 3 · Anna Beispiel", "beispiel whg 3")).toBe(true);
    expect(matchesSearch("Musterstraße 7 · Whg 3", "whg 4")).toBe(false);
    expect(matchesSearch("irgendwas", "  ")).toBe(true);
  });
  it("Wortanfang statt Teilstring: EG trifft nicht Musterstraße", () => {
    expect(matchesSearch("Musterstraße 7 · 1. OG rechts", "eg")).toBe(false);
    expect(matchesSearch("Musterstraße 7 · EG links", "eg")).toBe(true);
    expect(matchesSearch("Musterstraße 7 · 2. OG rechts", "2. og")).toBe(true);
    expect(matchesSearch("Musterstraße 7 · 2. OG rechts", "muster 7")).toBe(true);
    expect(matchesSearch("Rechnung RE-2025-0417", "0417")).toBe(true);
  });
  it("Akzente egal, Umlaute bleiben unterscheidbar", () => {
    expect(matchesSearch("José", "jose")).toBe(true);
    expect(matchesSearch("Müller", "muller")).toBe(false);
    expect(matchesSearch("Müller", "MÜLL")).toBe(true);
  });
});

describe("applyTableQuery", () => {
  const rows: TableRowData[] = [
    { sort: { name: "B", amount: 900 }, search: "B aktiv", filter: { status: "active" } },
    { sort: { name: "a", amount: 1000 }, search: "a beendet", filter: { status: "ended" } },
    { sort: { name: "C", amount: null }, search: "C aktiv", filter: { status: "active", tags: ["x", "y"] } },
    { sort: { name: "D", amount: 900 }, search: "D", filter: { status: "active", tags: ["y"] } },
  ];
  const q = (p: Partial<Parameters<typeof applyTableQuery>[1]>) => ({ sort: null, q: "", filters: {}, ...p });

  it("ohne Abfrage: Reihenfolge des Servers", () => {
    expect(applyTableQuery(rows, q({}))).toEqual([0, 1, 2, 3]);
  });
  it("sortiert stabil, leere Werte zuletzt", () => {
    expect(applyTableQuery(rows, q({ sort: { col: "amount", dir: "asc" } }))).toEqual([0, 3, 1, 2]);
    expect(applyTableQuery(rows, q({ sort: { col: "amount", dir: "desc" } }))).toEqual([1, 0, 3, 2]);
    expect(applyTableQuery(rows, q({ sort: { col: "name", dir: "asc" } }))).toEqual([1, 0, 2, 3]);
  });
  it("Suche und Spaltenfilter (auch Mehrfachwerte)", () => {
    expect(applyTableQuery(rows, q({ q: "aktiv" }))).toEqual([0, 2]);
    expect(applyTableQuery(rows, q({ filters: { status: "active" } }))).toEqual([0, 2, 3]);
    expect(applyTableQuery(rows, q({ filters: { tags: "y" } }))).toEqual([2, 3]);
    expect(applyTableQuery(rows, q({ filters: { status: "" } }))).toEqual([0, 1, 2, 3]);
  });
});

describe("URL-Zustand", () => {
  it("liest und schreibt mit Präfix, andere Parameter bleiben", () => {
    const p = new URLSearchParams("propertyId=x&leases.sort=start:desc&leases.q=anna&leases.f.status=active&sort=foo");
    expect(readTableQuery(p, "leases")).toEqual({ sort: { col: "start", dir: "desc" }, q: "anna", filters: { status: "active" } });
    expect(readTableQuery(p).sort).toEqual({ col: "foo", dir: "asc" });
    const out = writeTableQuery(p, { sort: null, q: " ", filters: { status: "" } }, "leases");
    expect(out.toString()).toBe("propertyId=x&sort=foo");
  });
});

describe("toCsv", () => {
  it("Semikolon, Anführungszeichen nur wenn nötig", () => {
    expect(toCsv(["A", "B"], [["1;2", 'x"y'], ["z", "w"]])).toBe('A;B\r\n"1;2";"x""y"\r\nz;w');
  });
});

describe("Etagen", () => {
  it("Rang aus der Bezeichnung", () => {
    expect(floorRank("Keller 2")).toBe(-1);
    expect(floorRank("EG links")).toBe(0);
    expect(floorRank("1. OG rechts")).toBe(1);
    expect(floorRank("3.OG rechts hinten")).toBe(3);
    expect(floorRank("DG")).toBe(90);
    expect(floorRank("Stellplatz 4")).toBeNull();
  });
  it("Einheiten in Hausreihenfolge", () => {
    const labels = ["2. OG links", "EG rechts", "DG", "1. OG rechts", "Stellplatz 1", "EG links", "10. OG"];
    const sorted = [...labels].sort((a, b) => compareSortValues(unitSortKey("Haus", a), unitSortKey("Haus", b)));
    expect(sorted).toEqual(["EG links", "EG rechts", "1. OG rechts", "2. OG links", "10. OG", "DG", "Stellplatz 1"]);
  });
});

describe("Filter mit Standardwert", () => {
  it("ohne Parameter gilt der Standard, * heißt alle", async () => {
    const { withFilterDefaults, filterParam, FILTER_ALL } = await import("./data-table");
    expect(withFilterDefaults({}, { status: "active" })).toEqual({ status: "active" });
    expect(withFilterDefaults({ status: FILTER_ALL }, { status: "active" })).toEqual({ status: "" });
    expect(withFilterDefaults({ status: "ended", property: "p1" }, { status: "active" })).toEqual({ status: "ended", property: "p1" });
    expect(filterParam("active", "active")).toBe("");
    expect(filterParam("", "active")).toBe(FILTER_ALL);
    expect(filterParam("ended", "active")).toBe("ended");
    expect(filterParam("", undefined)).toBe("");
  });
});

describe("compareLabels / sortOptions (#336)", () => {
  it("sortiert alphabetisch, Zahlen natürlich, Etagen in Hausreihenfolge", () => {
    const l = ["DG", "2. OG links", "EG rechts", "Keller 2", "10. OG", "1. OG", "Stellplatz 4", "Stellplatz 12"];
    expect([...l].sort(compareLabels)).toEqual(["Keller 2", "EG rechts", "1. OG", "2. OG links", "10. OG", "DG", "Stellplatz 4", "Stellplatz 12"]);
    expect(["Haus B · EG", "Haus A · 1. OG", "Haus A · EG"].sort(compareLabels)).toEqual(["Haus A · EG", "Haus A · 1. OG", "Haus B · EG"]);
    expect(["Zahnarzt", "Ärger", "apfel"].sort(compareLabels)).toEqual(["apfel", "Ärger", "Zahnarzt"]);
  });
  it("Leer-Option bleibt vorn", () => {
    const o = sortOptions([{ value: "", label: "— keine —" }, { value: "b", label: "Vertrag" }, { value: "a", label: "Rechnung" }]);
    expect(o.map((x) => x.value)).toEqual(["", "a", "b"]);
  });
});
