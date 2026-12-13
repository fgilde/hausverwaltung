import { describe, it, expect } from "vitest";
import { nextMonthStart, offsetCredit, prepaymentProposal, reviveStatement, settlementDue, statementDeadline } from "./statement-run";
import { coveredDays, statementChecks, type CheckCost } from "./statement-checks";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("Ablauf nach der Abrechnung", () => {
  it("Frist § 556 Abs. 3: zwölf Monate nach Ende des Zeitraums", () => {
    expect(statementDeadline(d("2025-12-31"))).toEqual(d("2026-12-31"));
    expect(statementDeadline(d("2026-04-30"))).toEqual(d("2027-04-30"));
    expect(statementDeadline(d("2024-02-29"))).toEqual(d("2025-02-28"));
  });

  it("Fälligkeit: Zugang, sonst Versand, sonst heute + 30 Tage", () => {
    expect(settlementDue({ deliveredAt: d("2026-03-03"), sentAt: d("2026-03-01") })).toEqual(d("2026-04-02"));
    expect(settlementDue({ sentAt: d("2026-03-01") })).toEqual(d("2026-03-31"));
    expect(settlementDue({}, d("2026-01-15"))).toEqual(d("2026-02-14"));
    expect(nextMonthStart(d("2026-12-13"))).toEqual(d("2027-01-01"));
  });

  it("neue Vorauszahlung je aktivem Monat, aufgerundet, Heizung getrennt", () => {
    const type = (id: string) => ({ h: "HEIZUNG", w: "WARMWASSER", g: "GRUNDSTEUER" })[id];
    const items = [{ costId: "h", amount: 600 }, { costId: "w", amount: 120.5 }, { costId: "g", amount: 1200 }];
    expect(prepaymentProposal(items, type, 12)).toEqual({ heating: 61, other: 100, total: 161 });
    expect(prepaymentProposal(items, type, 6)).toEqual({ heating: 121, other: 200, total: 321 });
    expect(prepaymentProposal(items, type, 0)).toBeNull();
  });

  it("Guthaben verrechnen: älteste offene Posten zuerst, nur wenn es reicht", () => {
    const charges = [
      { id: "feb", dueDate: d("2026-02-03"), open: 800 },
      { id: "jan", dueDate: d("2026-01-03"), open: 50.25 },
    ];
    expect(offsetCredit(100, charges)).toEqual([{ chargeId: "jan", amount: 50.25 }, { chargeId: "feb", amount: 49.75 }]);
    expect(offsetCredit(900, charges)).toBeNull();
  });

  it("Snapshot: Datumswerte kommen als Date zurück", () => {
    const st = reviveStatement<{ period: { start: Date }; n: number; s: string }>(
      JSON.parse(JSON.stringify({ period: { start: d("2025-01-01") }, n: 1, s: "2025" })),
    );
    expect(st.period.start).toBeInstanceOf(Date);
    expect(+st.period.start).toBe(+d("2025-01-01"));
    expect(st.s).toBe("2025");
  });
});

const cost = (type: string, amount: number, from?: string, to?: string): CheckCost => ({
  type, amount, umlagefaehig: true, serviceStart: from ? d(from) : null, serviceEnd: to ? d(to) : null,
});
const period = { start: d("2025-01-01"), end: d("2025-12-31") };

describe("Plausibilitätsprüfung", () => {
  it("abgedeckte Tage: Lücken und Überschneidungen", () => {
    expect(coveredDays([cost("STROM", 1)], period.start, period.end)).toBe(365);
    expect(coveredDays([cost("STROM", 1, "2025-01-01", "2025-06-30"), cost("STROM", 1, "2025-06-01", "2025-11-30")], period.start, period.end)).toBe(334);
    expect(coveredDays([cost("STROM", 1, "2024-07-01", "2025-06-30"), cost("STROM", 1, "2025-07-01", "2026-06-30")], period.start, period.end)).toBe(365);
  });

  it("Vorjahr: fehlende und stark veränderte Kostenarten", () => {
    const checks = statementChecks({
      costs: [cost("WASSER", 1500), cost("MUELL", 410)],
      prevCosts: [cost("WASSER", 1000), cost("MUELL", 400), cost("GRUNDSTEUER", 300)],
      period, sentAt: null, units: [], now: d("2026-02-01"),
    });
    expect(checks.map((c) => c.code).sort()).toEqual(["changedType", "missingType"]);
    expect(checks.find((c) => c.code === "changedType")?.params).toMatchObject({ type: "WASSER", pct: 50 });
  });

  it("Frist: abgelaufen bzw. bald, nicht nach Versand", () => {
    const base = { costs: [], prevCosts: null, period, units: [] };
    expect(statementChecks({ ...base, sentAt: null, now: d("2027-01-05") })[0]).toMatchObject({ level: "error", code: "deadlinePassed" });
    expect(statementChecks({ ...base, sentAt: null, now: d("2026-11-15") })[0]).toMatchObject({ code: "deadlineSoon" });
    expect(statementChecks({ ...base, sentAt: d("2026-05-01"), now: d("2027-01-05") })).toEqual([]);
  });

  it("laufender Zeitraum: kein Vorjahresvergleich, keine Lücken", () => {
    const checks = statementChecks({
      costs: [cost("WASSER", 500, "2025-01-01", "2025-06-30")],
      prevCosts: [cost("WASSER", 1000), cost("GRUNDSTEUER", 300)],
      period, sentAt: null, now: d("2025-07-01"),
      units: [{ label: "EG", leaseId: "l1", prepayment: 0, flatRate: false }],
    });
    expect(checks.map((c) => c.code)).toEqual(["noPrepayment"]);
  });

  it("Lücke im Leistungszeitraum und Vertrag ohne Vorauszahlung", () => {
    const checks = statementChecks({
      costs: [cost("STROM", 100, "2025-01-01", "2025-11-30")], prevCosts: null, period, sentAt: null, now: d("2026-02-01"),
      units: [{ label: "EG", leaseId: "l1", prepayment: 0, flatRate: false }, { label: "OG", leaseId: "l2", prepayment: 0, flatRate: true }],
    });
    expect(checks.map((c) => c.code)).toEqual(["serviceGap", "noPrepayment"]);
  });
});
