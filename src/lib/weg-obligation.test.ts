import { describe, expect, it } from "vitest";
import { expandObligationBatch, obligationFields } from "./weg-obligation";

const contribution = { type: "RUECKLAGE", period: "2026-12", dueDate: "2027-01-05", amount: "90,56" };

describe("WEG owner obligations", () => {
  it("preserves the amount and a due date in a different year from the obligation month", () => {
    expect(obligationFields.parse(contribution)).toEqual({
      type: "RUECKLAGE",
      period: new Date("2026-12-01T00:00:00Z"),
      dueDate: new Date("2027-01-05T00:00:00Z"),
      amount: "90.56",
    });
  });

  it.each([
    { type: "MIETE" },
    { period: "2026-13" },
    { dueDate: "2026-02-29" },
    { amount: "" },
    { amount: "0.00" },
    { amount: "-1.00" },
    { amount: "90.565" },
    { amount: "10000000000.00" },
    { amount: "1e2" },
  ])("rejects invalid fields: %j", (fields) => {
    expect(obligationFields.safeParse({ ...contribution, ...fields }).success).toBe(false);
  });
});

describe("bulk owner obligations", () => {
  const fields = {
    firstMonth: "2028-01", lastMonth: "2028-12",
    UMLAGEN: "309.72", UMLAGENDay: "3",
    RUECKLAGE: "90,56", RUECKLAGEDay: "31",
  };

  it("creates separate dated rows for both contribution types throughout the year", () => {
    const entries = expandObligationBatch(fields);
    expect(entries).toHaveLength(24);
    expect(entries?.slice(2, 4)).toEqual([
      { type: "UMLAGEN", amount: "309.72", period: new Date("2028-02-01"), dueDate: new Date("2028-02-03") },
      { type: "RUECKLAGE", amount: "90.56", period: new Date("2028-02-01"), dueDate: new Date("2028-02-29") },
    ]);
  });

  it("accepts a partial range for only one type", () => {
    const entries = expandObligationBatch({ ...fields, firstMonth: "2028-11", UMLAGEN: "", UMLAGENDay: "" });
    expect(entries?.map(({ type }) => type)).toEqual(["RUECKLAGE", "RUECKLAGE"]);
  });

  it.each([
    { lastMonth: "2029-01" },
    { firstMonth: "2028-12", lastMonth: "2028-01" },
    { RUECKLAGEDay: "32" },
    { RUECKLAGEDay: "" },
    { UMLAGEN: "", RUECKLAGE: "" },
    { RUECKLAGE: "90.565" },
  ])("rejects invalid batches: %j", (input) => {
    expect(expandObligationBatch({ ...fields, ...input })).toBeNull();
  });
});
