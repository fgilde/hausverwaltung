import { describe, expect, it } from "vitest";
import {
  CHECKLIST,
  currentPhase,
  defects,
  dueFor,
  easterSunday,
  isWorkday,
  lostRent,
  noticeEnd,
  parseKeys,
  parseMeterValues,
  parseRooms,
  prefillFrom,
  vacancyDays,
} from "./tenant-change";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

describe("Kündigungstermin § 573c BGB", () => {
  it("Ostern", () => {
    expect(iso(easterSunday(2025))).toBe("2025-04-20");
    expect(iso(easterSunday(2027))).toBe("2027-03-28");
  });
  it("Werktage: Samstag zählt, Sonntag und Feiertage nicht", () => {
    expect(isWorkday(d("2025-03-01"))).toBe(true); // Samstag
    expect(isWorkday(d("2025-03-02"))).toBe(false); // Sonntag
    expect(isWorkday(d("2025-01-01"))).toBe(false); // Neujahr
    expect(isWorkday(d("2025-03-03"))).toBe(true);
  });
  it("Zugang bis zum 3. Werktag → Ende des übernächsten Monats", () => {
    // März 2025: 1. Sa zählt mit, 2. So → Werktage 1., 3., 4.
    expect(iso(noticeEnd(d("2025-03-04")))).toBe("2025-05-31");
    expect(iso(noticeEnd(d("2025-03-05")))).toBe("2025-06-30");
  });
  it("Feiertag verschiebt den 3. Werktag; ein Samstag als dritter Werktag zählt nicht (Januar 2025: 2., 3., 6.)", () => {
    expect(iso(noticeEnd(d("2025-01-06")))).toBe("2025-03-31");
    expect(iso(noticeEnd(d("2025-01-07")))).toBe("2025-04-30");
  });
  it("Ostermontag am Monatsanfang (April 2024: 1. Ostermontag → 2., 3., 4.)", () => {
    expect(iso(noticeEnd(d("2024-04-04")))).toBe("2024-06-30");
  });
  it("vertragliche Frist 1 Monat", () => {
    expect(iso(noticeEnd(d("2025-03-03"), 1))).toBe("2025-03-31");
    expect(iso(noticeEnd(d("2025-12-15"), 3))).toBe("2026-03-31");
  });
});

describe("Checkliste und Leerstand", () => {
  const dates = {
    received: d("2025-03-03"),
    moveOut: d("2025-05-31"),
    moveIn: null,
  };
  it("Fälligkeiten", () => {
    const due = (k: string) =>
      iso(
        dueFor(
          CHECKLIST.find((c) => c.key === k)!,
          dates,
        )!,
      );
    expect(due("confirmNotice")).toBe("2025-03-10");
    expect(due("protocolOut")).toBe("2025-05-31");
    expect(due("protocolIn")).toBe("2025-06-01"); // ohne Einzug: Tag nach Auszug
    expect(due("depositSettlement")).toBe("2025-11-27");
  });
  it("Phase = erste mit offenen Punkten", () => {
    expect(
      currentPhase([
        { phase: "KUENDIGUNG", done: true },
        { phase: "AUSZUG", done: false },
      ]),
    ).toBe("AUSZUG");
    expect(currentPhase([{ phase: "NACHLAUF", done: true }])).toBeNull();
  });
  it("Leerstand und entgangene Miete", () => {
    expect(vacancyDays(d("2025-05-31"), d("2025-06-15"), d("2025-07-01"))).toBe(
      14,
    );
    expect(vacancyDays(d("2025-05-31"), null, d("2025-06-10"))).toBe(10);
    expect(lostRent(730, 14)).toBe(336);
  });
});

describe("Protokoll", () => {
  it("parseRooms filtert und begrenzt", () => {
    const r = parseRooms(
      JSON.stringify([
        {
          name: " Bad ",
          items: [
            { part: "Boden", rating: "MANGEL", note: "Fliese gesprungen" },
            { part: "", rating: "GUT" },
            { part: "Wand", rating: "XX" },
          ],
        },
        { name: "" },
      ]),
    );
    expect(r).toEqual([
      {
        name: "Bad",
        items: [
          {
            part: "Boden",
            rating: "MANGEL",
            note: "Fliese gesprungen",
            ticketId: null,
          },
          { part: "Wand", rating: "", note: "", ticketId: null },
        ],
      },
    ]);
    expect(parseRooms("kein json")).toEqual([]);
  });
  it("parseMeterValues", () => {
    expect(
      parseMeterValues(
        [
          ["meter.a", "1.234,5".replace(".", "")],
          ["meter.b", ""],
          ["meter.x", "5"],
          ["note", "1"],
        ],
        ["a", "b"],
      ),
    ).toEqual([{ meterId: "a", value: 1234.5 }]);
    expect(parseMeterValues([["meter.a", "-3"]], ["a"])).toEqual({
      error: "Ungültiger Zählerstand: -3",
    });
  });
  it("parseKeys", () => {
    expect(
      parseKeys(
        JSON.stringify([
          { kind: "Haustür", number: "12", count: "2", returned: "" },
        ]),
      ),
    ).toEqual([{ kind: "Haustür", number: "12", count: 2, returned: null }]);
  });
  it("Einzug aus Auszug vorbelegen, Mängel", () => {
    const rooms = parseRooms(
      JSON.stringify([
        {
          name: "Bad",
          items: [
            { part: "Boden", rating: "MANGEL", note: "Fliese" },
            { part: "Wand", rating: "GUT", note: "frisch" },
          ],
        },
      ]),
    );
    const p = prefillFrom(rooms, [
      { kind: "Wohnung", number: "1", count: 3, returned: 2 },
    ]);
    expect(p.rooms[0].items.map((i) => i.note)).toEqual(["Fliese", ""]);
    expect(p.keys[0]).toEqual({
      kind: "Wohnung",
      number: "1",
      count: 2,
      returned: null,
    });
    expect(defects(rooms)).toHaveLength(1);
  });
});
