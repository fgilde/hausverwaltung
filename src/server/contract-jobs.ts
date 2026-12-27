import { prisma } from "@/lib/prisma";
import { notifyManagers } from "@/lib/notify";
import { paymentOverdue } from "@/lib/contracts";
import { date } from "@/lib/format";

// Fehlende Vertragszahlungen melden: einmal je ausbleibender Zahlung (Dedupe über die Benachrichtigung).

export const overdueTitle = (name: string) => `Zahlung fehlt: ${name}`;

/** Verträge mit Turnus, deren nächste Zahlung (plus Puffer) ausgeblieben ist, an die Verwaltung melden. */
export async function checkContractPayments(now = new Date()) {
  const contracts = await prisma.contract.findMany({
    where: { active: true, interval: { not: null } },
    select: {
      id: true, tenantId: true, name: true, interval: true, startDate: true, endDate: true, active: true,
      payments: { where: { splitFromId: null }, orderBy: { date: "desc" }, take: 1, select: { date: true } },
    },
  });
  let sent = 0;
  for (const c of contracts) {
    const last = c.payments[0]?.date ?? null;
    if (!paymentOverdue(c, last, now)) continue;
    const link = `/contracts/${c.id}`;
    const title = overdueTitle(c.name);
    // schon gemeldet, seit die letzte Zahlung kam?
    const known = await prisma.notification.findFirst({
      where: { tenantId: c.tenantId, link, title, createdAt: { gte: last ?? c.startDate ?? new Date(0) } },
      select: { id: true },
    });
    if (known) continue;
    await notifyManagers(c.tenantId, { title, body: last ? `Letzte Zahlung am ${date(last, "de")}` : "Noch keine Zahlung zugeordnet", link });
    sent++;
  }
  return sent;
}
