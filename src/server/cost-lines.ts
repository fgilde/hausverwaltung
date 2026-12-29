import type { AllocationMethodDb, CostType, Prisma, S35aKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { billingYearOf } from "@/lib/billing-period";
import { accountChoice, parseKey } from "@/lib/cost-account";
import { resolveAccountDefault } from "@/server/cost-types";

// Eine Bankbuchung als Kosten erfassen, ganz oder aufgeteilt auf mehrere Konten.

/** Ein Teil der Buchung; Betrag negativ = Gutschrift. */
export type CostLine = {
  propertyId: string; costType: CostType; accountId: string | null; unitId: string | null; amount: number;
  /** nur Einheiten dieses Hauses (ohne Wohnung); leer = ganzes Objekt */
  buildingId?: string | null;
  /** Festlegung von Hand statt laut Kontenplan */
  umlagefaehig?: boolean; method?: string;
};

/** Umsatz für die Transaktion sperren; false, wenn er inzwischen schon als Kosten gebucht ist (zwei Läufe gleichzeitig). */
export async function lockUnbooked(tx: Prisma.TransactionClient, paymentId: string): Promise<boolean> {
  await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
  return !(await tx.costEntry.count({ where: { paymentId } })) && !(await tx.costBooking.count({ where: { paymentId } }));
}

/** Schlüssel, Umlagefähigkeit und § 35a eines Teils laut Kontenplan bzw. Objekt. */
async function entryData(tenantId: string, l: CostLine) {
  const d = await resolveAccountDefault(tenantId, l.propertyId, accountChoice({ accountId: l.accountId, type: l.costType }));
  const chosen = parseKey(l.method ?? "");
  const k1 = chosen ?? parseKey(d?.method ?? "");
  const k2 = chosen ? null : parseKey(d?.method2 ?? "");
  const pct = d?.s35aKind ? Number(d.s35aPct ?? 100) : null;
  return {
    tenantId, propertyId: l.propertyId, buildingId: l.unitId ? null : (l.buildingId ?? null), type: l.costType, accountId: l.accountId, amount: l.amount,
    umlagefaehig: l.umlagefaehig ?? d?.umlagefaehig !== "false",
    ...(l.unitId
      ? { method: "CUSTOM" as AllocationMethodDb, unitShares: { create: [{ unitId: l.unitId, value: l.amount }] } }
      : {
          method: (k1?.method ?? "AREA") as AllocationMethodDb, keyId: k1?.keyId ?? null,
          method2: (k2?.method ?? null) as AllocationMethodDb | null, key2Id: k2?.keyId ?? null, share1Pct: k2 ? Number(d?.share1Pct ?? 50) : null,
        }),
    ...(d?.s35aKind ? { s35aKind: d.s35aKind as S35aKind, s35aAmount: pct != null && pct < 100 ? Math.round(l.amount * pct) / 100 : null } : {}),
  };
}

/**
 * Bereitet die Kostenpositionen einer Buchung vor und liefert das Anlegen für die Transaktion. Ein Teil: Position
 * direkt an der Buchung. Mehrere: je Teil eine Position mit einer Einzelbuchung, die auf die Buchung verweist.
 */
export async function prepareCostLines(tenantId: string, p: { id: string; date: Date }, lines: CostLine[], note: string | null) {
  const months = new Map(
    (await prisma.property.findMany({ where: { tenantId, id: { in: lines.map((l) => l.propertyId) } }, select: { id: true, billingStartMonth: true } })).map((x) => [x.id, x.billingStartMonth]),
  );
  const rows: Awaited<ReturnType<typeof entryData>>[] = [];
  for (const l of lines) rows.push(await entryData(tenantId, l));
  return async (tx: Prisma.TransactionClient) => {
    for (const r of rows)
      await tx.costEntry.create({
        data: {
          ...r, note, year: billingYearOf(p.date, months.get(r.propertyId) ?? 1),
          ...(rows.length === 1
            ? { paymentId: p.id }
            : { bookings: { create: [{ tenantId, date: p.date, amount: r.amount, text: note, paymentId: p.id }] } }),
        },
      });
  };
}
