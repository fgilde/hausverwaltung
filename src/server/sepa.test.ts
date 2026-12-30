import { describe, expect, it, vi } from "vitest";

// Verwendungszweck der Lastschrift: Objekt und Einheit, dazu die eigene Zahlungskennung des Vertrags (#377).
vi.mock("server-only", () => ({}));
const lease = vi.hoisted(() => (id: string, paymentReference: string | null) => ({
  lease: {
    id, paymentReference,
    unit: { label: "EG links", building: { property: { name: "Musterhaus" } } },
    charges: [{ amount: 500, payments: [] }],
  },
}));
vi.mock("@/server/letters", () => ({ paymentAccount: async () => ({ iban: "DE89370400440532013000" }) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    tenant: { findUnique: async () => ({ name: "Verwaltung" }) },
    sepaMandate: {
      findMany: async () => [{
        mandateRef: "M1", signedDate: new Date("2026-01-01"), iban: "DE89370400440532013000",
        person: { firstName: "Erika", lastName: "Mustermann", renters: [lease("a", "VS 1203"), lease("b", null)] },
      }],
    },
  },
}));

import { sepaCollection } from "./sepa";

describe("sepaCollection", () => {
  it("hängt die Zahlungskennung des Vertrags an den Verwendungszweck", async () => {
    const r = await sepaCollection("t", new Date("2026-06-01"));
    if ("error" in r) throw new Error(r.error);
    expect(r.groups[0].entries.map((e) => e.reference)).toEqual(["Miete Musterhaus EG links VS 1203", "Miete Musterhaus EG links"]);
  });
});
