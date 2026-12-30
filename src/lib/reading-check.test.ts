import { beforeEach, expect, it, vi } from "vitest";

const findFirst = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: { meterReading: { findFirst } } }));
import { readingProblem } from "./reading-check";

const now = new Date("2026-06-01T10:00:00Z");
const check = (date: string, value: number) => readingProblem("t", "m", new Date(date), value, undefined, now);
beforeEach(() => findFirst.mockReset().mockResolvedValue(null));

it("Zukunft und zweiter Stand am selben Tag werden abgelehnt", async () => {
  expect(await check("2099-01-01", 5)).toHaveProperty("error");
  findFirst.mockResolvedValueOnce({ date: new Date("2026-01-01"), value: 10 });
  expect(await check("2026-01-01", 12)).toHaveProperty("error");
});

it("rückwärts laufender Stand fragt nach, passender nicht", async () => {
  const before = { date: new Date("2026-01-01"), value: 100 };
  findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(before);
  expect(await check("2026-02-01", 90)).toHaveProperty("confirm");
  findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(before);
  expect(await check("2026-02-01", 100)).toBeNull();
});
