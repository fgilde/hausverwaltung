import { expect, it } from "vitest";
import { monthParam, yearParam } from "./period-param";

it("ungültige Jahre und Monate fallen auf den Vorgabewert zurück", () => {
  expect(["2025", "99999", "abc", undefined, "-1", "2025.5"].map((v) => yearParam(v, 2026))).toEqual([2025, 2026, 2026, 2026, 2026, 2026]);
  expect(["0", "11", "12", "2026-13", "", undefined].map((v) => monthParam(v, 5))).toEqual([0, 11, 5, 5, 5, 5]);
});
