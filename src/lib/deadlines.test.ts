import { describe, expect, it } from "vitest";
import { collectDeadlines, deadlineGroup, earliestRentIncreaseRequest, type DeadlineInput, type DeadlineLease } from "./deadlines";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
const lease = (o: Partial<DeadlineLease> = {}): DeadlineLease => ({
  id: "l1", startDate: d("2023-04-01"), endDate: null, unit: "EG links", property: "Haus A", adjustments: [], ...o,
});
const empty: DeadlineInput = { leases: [], properties: [], insurances: [], tasks: [], maintenance: [] };

describe("earliestRentIncreaseRequest", () => {
  it("ein Jahr nach Vertragsbeginn ohne Anpassung", () => {
    expect(iso(earliestRentIncreaseRequest(lease())!)).toBe("2024-04-01");
  });
  it("ein Jahr nach der letzten angewandten bzw. zugestimmten Erhöhung", () => {
    const l = lease({ adjustments: [
      { type: "ZUSTIMMUNG", effectiveDate: d("2025-07-01"), newRentCold: 900, applied: false, status: "ZUGESTIMMT" },
      { type: "ZUSTIMMUNG", effectiveDate: d("2026-02-01"), newRentCold: 950, applied: false, status: "ABGELEHNT" },
    ] });
    expect(iso(earliestRentIncreaseRequest(l)!)).toBe("2026-07-01");
  });
  it("keine bei Staffel- oder Indexmiete und bei laufender Erhöhung", () => {
    expect(earliestRentIncreaseRequest(lease({ adjustments: [{ type: "STAFFEL", effectiveDate: d("2025-01-01"), newRentCold: 1, applied: true, status: null }] }))).toBeNull();
    expect(earliestRentIncreaseRequest(lease({ adjustments: [{ type: "INDEX", effectiveDate: d("2025-01-01"), newRentCold: 1, applied: false, status: null }] }))).toBeNull();
    expect(earliestRentIncreaseRequest(lease({ adjustments: [{ type: "ZUSTIMMUNG", effectiveDate: d("2026-01-01"), newRentCold: 1, applied: false, status: "ANGEFRAGT" }] }))).toBeNull();
  });
});

describe("collectDeadlines", () => {
  it("Vertragsende, offene Staffel und Mieterhöhung im Zeitraum", () => {
    const input: DeadlineInput = {
      ...empty,
      leases: [
        lease({ id: "a", startDate: d("2025-08-15"), endDate: d("2026-09-30") }),
        lease({ id: "b", adjustments: [
          { type: "STAFFEL", effectiveDate: d("2026-03-01"), newRentCold: 1, applied: false, status: null },
          { type: "STAFFEL", effectiveDate: d("2025-03-01"), newRentCold: 1, applied: true, status: null },
        ] }),
      ],
    };
    const r = collectDeadlines(input, d("2026-01-01"), d("2026-12-31"));
    expect(r.map((x) => `${x.kind} ${iso(x.date)} ${x.href}`)).toEqual([
      "RENT_STEP 2026-03-01 /leases/b",
      "RENT_INCREASE 2026-08-15 /leases/a",
      "LEASE_END 2026-09-30 /leases/a",
    ]);
  });
  it("keine Mieterhöhung nach Vertragsende", () => {
    const r = collectDeadlines({ ...empty, leases: [lease({ startDate: d("2026-01-01"), endDate: d("2026-12-31") })] }, d("2026-01-01"), d("2027-12-31"));
    expect(r.map((x) => x.kind)).toEqual(["LEASE_START", "LEASE_END"]);
  });
  it("Abrechnungsfrist 31.12. des Folgejahres, nur Mietobjekte mit Vertrag im Jahr", () => {
    const input: DeadlineInput = {
      ...empty,
      properties: [
        { id: "p1", name: "Haus A", management: "MIET", leases: [{ startDate: d("2024-05-01"), endDate: null }] },
        { id: "p2", name: "WEG B", management: "WEG", leases: [{ startDate: d("2020-01-01"), endDate: null }] },
        { id: "p3", name: "Leer", management: "MIET", leases: [] },
      ],
    };
    const r = collectDeadlines(input, d("2025-01-01"), d("2026-12-31"));
    expect(r.map((x) => `${iso(x.date)} ${x.params.property} ${x.params.year}`)).toEqual([
      "2025-12-31 Haus A 2024",
      "2026-12-31 Haus A 2025",
    ]);
  });
  it("abweichender Abrechnungszeitraum: Frist 12 Monate nach dessen Ende", () => {
    const input: DeadlineInput = {
      ...empty,
      properties: [{ id: "p1", name: "Haus A", management: "MIET", billingStartMonth: 5, leases: [{ startDate: d("2024-05-01"), endDate: null }] }],
    };
    const r = collectDeadlines(input, d("2026-01-01"), d("2027-12-31"));
    expect(r.map((x) => `${iso(x.date)} ${x.params.year}`)).toEqual(["2026-04-30 2024/25", "2027-04-30 2025/26"]);
  });
  it("Versicherung, offene Aufgaben und Wartung; erledigte Aufgaben nicht", () => {
    const input: DeadlineInput = {
      ...empty,
      insurances: [{ id: "i", insurer: "X", property: "Haus A", endDate: d("2026-05-31") }],
      tasks: [
        { id: "t1", title: "Rauchmelder", dueDate: d("2026-04-10"), done: false },
        { id: "t2", title: "erledigt", dueDate: d("2026-04-11"), done: true },
      ],
      maintenance: [{ id: "m", title: "Heizung", property: "Haus A", nextDue: d("2026-10-01") }],
    };
    const r = collectDeadlines(input, d("2026-01-01"), d("2026-12-31"));
    expect(r.map((x) => x.id)).toEqual(["task-t1", "insurance-i", "maintenance-m"]);
  });

  it("Mietbeginn und zugestimmte Erhöhung", () => {
    const l = lease({ startDate: d("2026-05-01"), adjustments: [
      { type: "ZUSTIMMUNG", effectiveDate: d("2026-08-01"), newRentCold: 1, applied: false, status: "ZUGESTIMMT" },
      { type: "ZUSTIMMUNG", effectiveDate: d("2026-09-01"), newRentCold: 1, applied: false, status: "ABGELEHNT" },
    ] });
    expect(collectDeadlines({ ...empty, leases: [l] }, d("2026-01-01"), d("2026-12-31")).map((x) => [x.kind, iso(x.date)])).toEqual([["LEASE_START", "2026-05-01"], ["RENT_NEW", "2026-08-01"]]);
  });
  it("Aufträge, Zinsbindung, Bankzugang; Eichung je Objekt und Tag zusammengefasst", () => {
    const m = (propertyId: string, x: string) => ({ propertyId, property: propertyId, calibratedUntil: d(x) });
    const out = collectDeadlines({
      ...empty,
      tickets: [{ id: "t", title: "Dach & Rinne", dueDate: d("2026-03-05"), reminderDate: null, visitAt: new Date("2026-03-02T09:30:00Z") }],
      loans: [{ id: "k", lender: "Musterbank", propertyId: "p", property: "Haus A", fixedUntil: d("2026-03-31") }],
      meters: [m("p", "2026-03-10"), m("p", "2026-03-10"), m("q", "2026-03-10"), m("p", "2027-03-10")],
      bankLinks: [{ id: "b", bank: "Musterbank", validUntil: d("2026-03-20") }],
      payments: [{ id: "u", title: "Muster GmbH", dueAt: d("2026-03-25") }, { id: "v", title: "Ohne Frist", dueAt: null }],
    }, d("2026-03-01"), d("2026-03-31"));
    expect(out.map((x) => [x.kind, iso(x.date)])).toEqual([
      ["TICKET_VISIT", "2026-03-02"], ["TICKET_DUE", "2026-03-05"], ["METER_CALIBRATION", "2026-03-10"], ["METER_CALIBRATION", "2026-03-10"], ["BANK_CONSENT", "2026-03-20"], ["PAYMENT_REVIEW", "2026-03-25"], ["LOAN_FIXED", "2026-03-31"],
    ]);
    expect(out[2].params).toEqual({ count: 2, property: "p" });
    expect(out[0].href).toBe("/tickets?q=Dach%20%26%20Rinne");
    expect(out[5].href).toBe("/finances/review?view=flagged&id=u");
    expect(out.map((x) => deadlineGroup(x.kind))).toEqual(["maintenance", "maintenance", "deadline", "deadline", "deadline", "deadline", "deadline"]);
  });
});
