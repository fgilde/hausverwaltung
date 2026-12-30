import "server-only";
import { prisma } from "@/lib/prisma";
import { cleanIban, collectionDate, ibanValid, type SepaEntry, type SepaGroup } from "@/lib/adapters/sepa";
import { paymentAccount } from "@/server/letters";

const NO_CREDITOR = "Gläubiger-ID fehlt (Einstellungen → Mandant)";
const NO_ACCOUNT = "Kein eigenes Bankkonto mit gültiger IBAN hinterlegt";

/** Warum (noch) keine Lastschriftdatei möglich ist; null = möglich. */
export async function sepaMissing(tenantId: string): Promise<string | null> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { sepaCreditorId: true } });
  if (!t?.sepaCreditorId) return NO_CREDITOR;
  const account = await paymentAccount(tenantId);
  return account?.iban && ibanValid(account.iban) ? null : NO_ACCOUNT;
}

/**
 * Lastschriften: bis zum Einzugstag fällige offene Posten der Personen mit aktivem Mandat.
 * Jeder Posten nur einmal, auch wenn mehrere Mieter eines Vertrags ein Mandat haben.
 */
export async function sepaCollection(tenantId: string, now = new Date()): Promise<{ collectAt: Date; groups: SepaGroup[] } | { error: string }> {
  const collectAt = collectionDate(now);
  const [tenant, account, mandates] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    paymentAccount(tenantId),
    prisma.sepaMandate.findMany({
      where: { tenantId, active: true },
      orderBy: { signedDate: "desc" }, // mehrere Mandate einer Person: das jüngste
      include: {
        person: {
          include: {
            renters: {
              include: {
                lease: {
                  include: {
                    unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } },
                    charges: { where: { dueDate: { lte: collectAt } }, include: { payments: { select: { amount: true } } } },
                  },
                },
              },
            },
          },
        },
      },
    }),
  ]);
  if (!account?.iban || !ibanValid(account.iban)) return { error: NO_ACCOUNT };
  const entries: SepaEntry[] = [];
  const done = new Set<string>();
  for (const m of mandates) {
    for (const { lease } of m.person.renters) {
      if (done.has(lease.id)) continue;
      const amount = Math.round(lease.charges.reduce((s, c) => s + Number(c.amount) - c.payments.reduce((a, p) => a + Number(p.amount), 0), 0) * 100) / 100;
      if (amount <= 0) continue;
      done.add(lease.id);
      entries.push({
        mandateRef: m.mandateRef, mandateDate: m.signedDate, iban: m.iban, amount,
        debtorName: `${m.person.firstName} ${m.person.lastName}`.trim(),
        // Eigene Zahlungskennung (VS) des Vertrags anhängen, falls gesetzt (#377): so steht die
        // eigene Bezeichnung im Verwendungszweck und die Zuordnung braucht keine Nachschlagetabelle.
        reference: [`Miete ${lease.unit.building.property.name} ${lease.unit.label}`, lease.paymentReference]
          .filter(Boolean)
          .join(" "),
      });
    }
  }
  return { collectAt, groups: entries.length ? [{ creditorIban: cleanIban(account.iban), creditorName: tenant?.name ?? "", entries }] : [] };
}
