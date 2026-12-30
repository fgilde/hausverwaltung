import { expect, it } from "vitest";
import { collectionDate, isCreditorId } from "./sepa";

it("Gläubiger-ID: Prüfziffer ohne Geschäftsbereichskennung", () => {
  expect(isCreditorId("DE98ZZZ09999999999")).toBe(true);
  expect(isCreditorId("DE98 ABC 09999999999")).toBe(true);
  expect(isCreditorId("DE00ZZZ00000000000")).toBe(false);
  expect(isCreditorId("DE98ZZZ0999999999")).toBe(false);
});

it("Einzugstag überspringt Wochenende und feste Feiertage", () => {
  const at = (d: string) => collectionDate(new Date(`${d}T12:00:00Z`)).toISOString().slice(0, 10);
  expect(at("2026-12-30")).toBe("2026-12-31");
  expect(at("2026-12-31")).toBe("2027-01-04"); // Neujahr ist Freitag
  expect(at("2026-12-24")).toBe("2026-12-28");
});
