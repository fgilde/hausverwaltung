import { describe, expect, it } from "vitest";
import { oldestSync } from "./bank-last-sync";

describe("oldestSync", () => {
  const a = new Date("2026-03-01T08:00:00Z");
  const b = new Date("2026-03-02T08:00:00Z");
  it("nennt den ältesten Abruf", () => expect(oldestSync([{ lastSyncAt: b }, { lastSyncAt: a }])).toEqual(a));
  it("ist leer, wenn ein Konto noch nie abgerufen wurde", () => expect(oldestSync([{ lastSyncAt: b }, { lastSyncAt: null }])).toBeNull());
  it("ist leer ohne Konten", () => expect(oldestSync([])).toBeNull());
});
