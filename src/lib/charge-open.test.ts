import { describe, expect, it } from "vitest";
import { chargeOpen, isSmallRest, isWaived, smallRests } from "@/lib/charge-open";

const c = (amount: number, paid: number[], waivedAmount: number | null = null) => ({ amount, waivedAmount, payments: paid.map((a) => ({ amount: a })) });

describe("chargeOpen", () => {
  it("rechnet Zahlungen und erlassenen Rest ab", () => {
    expect(chargeOpen(c(100, [90]))).toBe(10);
    expect(chargeOpen(c(100, [90], 10))).toBe(0);
    expect(isWaived(c(100, [90], 10))).toBe(true);
  });
  it("wird die Zahlung gelöst, ist nur deren Teil wieder offen", () => expect(chargeOpen(c(100, [], 10))).toBe(90));
  it("zahlt der Mieter später doch, bleibt die Überzahlung unverändert", () => {
    expect(chargeOpen(c(100, [90, 10], 10))).toBe(0);
    expect(isWaived(c(100, [90, 10], 10))).toBe(false);
    expect(chargeOpen(c(100, [110], 10))).toBe(-10);
  });
  it("Centbeträge ohne Rundungsrest", () => expect(chargeOpen(c(0.3, [0.1, 0.2]))).toBe(0));
});

describe("geringer Rest", () => {
  it("bis 10 % der Monatsmiete", () => {
    expect(isSmallRest(60, 600)).toBe(true);
    expect(isSmallRest(61, 600)).toBe(false);
    expect(isSmallRest(0, 600)).toBe(false);
  });
  const i = (id: string, group: string | null, type: string, due: number, open: number, overdue = true) => ({ id, group, type, due, open, overdue });
  it("zählt den ganzen Monat, nicht den einzelnen Posten", () => {
    // 50 € Nebenkosten ganz offen, aber nur 8 % der Monatsmiete
    expect(smallRests([i("a", "x", "MIETE", 575, 0), i("b", "x", "NEBENKOSTEN", 50, 50)]).map((x) => x.id)).toEqual(["b"]);
    expect(smallRests([i("a", "x", "MIETE", 500, 40), i("b", "x", "NEBENKOSTEN", 100, 40)])).toEqual([]);
  });
  it("ohne Kaution, ohne Vertrag und ohne noch nicht Fälliges", () => {
    expect(smallRests([i("a", "x", "KAUTION", 900, 5), i("b", null, "MIETE", 500, 5), i("c", "y", "MIETE", 500, 5, false)])).toEqual([]);
  });
});
