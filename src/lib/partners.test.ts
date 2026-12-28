import { describe, expect, it } from "vitest";
import {
  activeAt,
  bankDirectionFor,
  distributeByShare,
  openCallId,
  partnerBalance,
  shareOverflow,
} from "./partners";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("distributeByShare", () => {
  it("verteilt centgenau nach Anteilen", () => {
    const r = distributeByShare(10000, [
      { share: 20 },
      { share: 20 },
      { share: 60 },
    ]);
    expect(r.map((x) => x.amount)).toEqual([2000, 2000, 6000]);
  });
  it("Restcents nach größtem Rest, Summe stimmt", () => {
    const r = distributeByShare(100, [
      { share: 1 },
      { share: 1 },
      { share: 1 },
    ]);
    expect(r.map((x) => x.amount)).toEqual([33.34, 33.33, 33.33]);
    const s = distributeByShare(1234.57, [
      { share: 33.3333 },
      { share: 33.3333 },
      { share: 33.3334 },
    ]);
    expect(Math.round(s.reduce((a, x) => a + x.amount, 0) * 100) / 100).toBe(
      1234.57,
    );
  });
  it("leer ohne Anteile", () => {
    expect(distributeByShare(100, [])).toEqual([]);
    expect(distributeByShare(100, [{ share: 0 }])).toEqual([]);
  });
});

describe("partnerBalance", () => {
  it("rechnet Einlagepflicht, Erstattung und Kapital", () => {
    const b = partnerBalance([
      { type: "FORDERUNG", amount: "2000" },
      { type: "EINLAGE", amount: 1500 },
      { type: "AUSLAGE", amount: 320.5 },
      { type: "ERSTATTUNG", amount: 300 },
      { type: "ENTNAHME", amount: 100 },
    ]);
    expect(b).toMatchObject({
      openContribution: 500,
      openRefund: 20.5,
      netCapital: 1400,
      einlagen: 1500,
    });
  });
});

describe("Anteile und Zeiträume", () => {
  it("activeAt mit offenen Grenzen", () => {
    expect(activeAt({ validFrom: null, validTo: null }, d("2025-01-01"))).toBe(
      true,
    );
    expect(
      activeAt({ validFrom: d("2025-02-01"), validTo: null }, d("2025-01-31")),
    ).toBe(false);
    expect(
      activeAt({ validFrom: null, validTo: d("2025-01-31") }, d("2025-01-31")),
    ).toBe(true);
  });
  it("shareOverflow erkennt mehr als 100 %", () => {
    expect(
      shareOverflow([
        { share: 50, validFrom: null, validTo: null },
        { share: 50, validFrom: null, validTo: null },
      ]),
    ).toBeNull();
    // Anteilswechsel: Alt bis 30.6., neu ab 1.7. → kein Überlauf
    expect(
      shareOverflow([
        { share: 60, validFrom: null, validTo: d("2025-06-30") },
        { share: 60, validFrom: d("2025-07-01"), validTo: null },
        { share: 40, validFrom: null, validTo: null },
      ]),
    ).toBeNull();
    expect(
      shareOverflow([
        { share: 60, validFrom: null, validTo: null },
        { share: 50, validFrom: d("2025-01-01"), validTo: null },
      ]),
    ).toEqual({ at: d("2025-01-01"), total: 110 });
  });
  it("Bankrichtung je Buchungsart", () => {
    expect(bankDirectionFor("EINLAGE")).toBe("EINGANG");
    expect(bankDirectionFor("ENTNAHME")).toBe("AUSGANG");
    expect(bankDirectionFor("AUSLAGE")).toBeNull();
  });
  it("openCallId: ältester nicht voll eingezahlter Kapitalabruf (#311)", () => {
    const d = (m: number) => new Date(Date.UTC(2026, m, 1));
    const e = (type: string, amount: number, callId: string | null, m: number) => ({ type, amount, callId, date: d(m) });
    expect(openCallId([])).toBeNull();
    // Einlage ohne Abruf: nichts offen
    expect(openCallId([e("EINLAGE", 8000, null, 2)])).toBeNull();
    const calls = [e("FORDERUNG", 3000, "b", 5), e("FORDERUNG", 2000, "a", 1)];
    expect(openCallId(calls)).toBe("a");
    expect(openCallId([...calls, e("EINLAGE", 2000, "a", 3)])).toBe("b");
    expect(openCallId([...calls, e("EINLAGE", 1500, "a", 3)])).toBe("a");
    expect(openCallId([...calls, e("EINLAGE", 2000, "a", 3), e("EINLAGE", 3000, "b", 6)])).toBeNull();
  });
});
