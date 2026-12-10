import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { capBaseFor, initialRent } = await import("./rent-increase-db");

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("Bezugsmiete der Kappungsgrenze (#155)", () => {
  const steps = [{ effectiveDate: d("2027-02-01"), newRentCold: 880 }];
  it("vor der ersten Anpassung: Anfangsmiete, solange keine angewandt ist", () => {
    expect(capBaseFor(d("2027-06-01"), steps, initialRent(780, [{ applied: false }]))).toBe(780);
    expect(capBaseFor(d("2027-06-01"), steps, initialRent(880, [{ applied: true }]))).toBeNull();
    expect(capBaseFor(d("2030-06-01"), steps, null)).toBe(880);
    expect(capBaseFor(d("2027-06-01"), steps, null, 700)).toBe(700);
  });
});
