import { describe, it, expect, vi } from "vitest";
import { pickContract } from "./contract-match";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

// Beispieldaten frei erfunden
const IBAN = "DE89370400440532013000";
const c = (id: string, o: Partial<{ iban: string | null; customerNo: string | null; contractNo: string | null; amount: number | null }> = {}) =>
  ({ id, iban: IBAN, customerNo: null, contractNo: null, amount: null, ...o });
const wasser = c("wasser", { customerNo: "40100777123", amount: 120 });
const abwasser = c("abwasser", { customerNo: "41200888456", amount: 90 });
const pay = (reference: string, amount = 100, counterpartyIban: string | null = IBAN) => ({ reference, amount, counterpartyIban });

describe("Vertrag zur Kontobewegung", () => {
  it("Kundennummer im Verwendungszweck, auch mit führender Null und Umbruch", () => {
    expect(pickContract([wasser, abwasser], pay("VK:041200 888456/ Musterweg 1/ Abschlag"))?.id).toBe("abwasser");
    expect(pickContract([wasser, abwasser], pay("VK:040100777123/ Abschlag", 150))?.id).toBe("wasser");
  });
  it("Vertragsnummer mit Buchstaben", () => {
    const k = c("k", { iban: null, contractNo: "AB-2024/77" });
    expect(pickContract([wasser, k], pay("Beitrag AB2024 77 Januar", 10, null))?.id).toBe("k");
  });
  it("ohne Nummer: gleiche IBAN und gleicher Betrag, sonst erster mit gleicher IBAN", () => {
    expect(pickContract([wasser, abwasser], pay("Abschlag", -90))?.id).toBe("abwasser");
    expect(pickContract([wasser, abwasser], pay("Abschlag", 55))?.id).toBe("wasser");
  });
  it("kein Treffer bei fremder IBAN und ohne Nummer; kurze Nummern zählen nicht", () => {
    expect(pickContract([wasser], pay("Abschlag", 120, "DE75512108001245126199"))).toBeUndefined();
    expect(pickContract([c("x", { iban: null, customerNo: "123" })], pay("Rechnung 123", 1, null))).toBeUndefined();
  });
});
