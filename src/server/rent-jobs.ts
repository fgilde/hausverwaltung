import "server-only";
import { prisma } from "@/lib/prisma";
import { date, money } from "@/lib/format";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { notifyByEmail } from "@/lib/notify";
import { DAY_MS } from "@/lib/notify-kinds";
import { recurringComponentAmountAt } from "@/lib/rent-components";
import { chargeMonth } from "@/lib/api-ops";
import { withinLease } from "@/lib/lease-end";

// Miet-Automatik: Staffelmiete ankündigen und zum Datum anwenden (#151), Sollstellungen monatlich (#150).

/** So viele Tage vor einer Staffel bekommen die Mieter die E-Mail. */
export const RENT_NOTICE_DAYS = 14;

/** Mieter-Mail bei Mietänderung (#151). */
export function rentChangeMail(o: { date: string; unit: string; property: string; rentCold: string; total: string; debit: boolean }) {
  return {
    title: `Ihre Miete ändert sich ab ${o.date}`,
    body: [
      "Guten Tag,",
      "",
      `ab ${o.date} gilt für ${o.unit} (${o.property}) laut Staffelmietvereinbarung eine neue Kaltmiete von ${o.rentCold}. ` +
        `Ihre monatliche Zahlung beträgt dann ${o.total}.`,
      "",
      o.debit
        ? "Wir ziehen ab dann den neuen Betrag per Lastschrift ein, Sie müssen nichts tun."
        : "Bitte passen Sie Ihren Dauerauftrag an bzw. überweisen Sie ab dann den neuen Betrag.",
      "",
      "Mit freundlichen Grüßen",
    ].join("\n"),
  };
}

const systemLog = (tenantId: string, entity: string, entityId: string | null, summary: string) =>
  prisma.auditLog.create({ data: { tenantId, userId: null, userName: "System", action: "UPDATE", entity, entityId, summary } }).catch(() => {});

/** Mieter vor einer Staffel informieren, wenn die Benachrichtigung RENT_CHANGED an ist. Ältere als 7 Tage nicht nachmelden. */
async function announceRentSteps(now: Date) {
  const enabled = new Set(
    (await prisma.tenant.findMany({ where: { notifyEmail: { has: "RENT_CHANGED" } }, select: { id: true } })).map((t) => t.id),
  );
  if (enabled.size === 0) return;
  const steps = await prisma.rentAdjustment.findMany({
    where: {
      tenantId: { in: [...enabled] },
      type: "STAFFEL",
      notifiedAt: null,
      effectiveDate: { gte: new Date(now.getTime() - 7 * DAY_MS), lte: new Date(now.getTime() + RENT_NOTICE_DAYS * DAY_MS) },
    },
    include: {
      lease: {
        select: {
          endDate: true,
          components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } },
          unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } },
          renters: { select: { person: { select: { email: true, mandates: { where: { active: true }, select: { id: true } } } } } },
        },
      },
    },
  });
  for (const st of steps) {
    const l = st.lease;
    if (!l.endDate || l.endDate >= st.effectiveDate) {
      const currency = await getTenantCurrency(st.tenantId);
      const rent = Number(st.newRentCold);
      const mail = rentChangeMail({
        date: date(st.effectiveDate, "de"),
        unit: l.unit.label,
        property: l.unit.building.property.name,
        rentCold: money(rent, "de", currency),
        total: money(rent + recurringComponentAmountAt(l.components, st.effectiveDate), "de", currency),
        debit: l.renters.some((r) => r.person.mandates.length > 0),
      });
      await notifyByEmail(st.tenantId, "RENT_CHANGED", l.renters.map((r) => r.person.email ?? ""), mail);
    }
    await prisma.rentAdjustment.update({ where: { id: st.id }, data: { notifiedAt: now } });
  }
}

/** Fällige Staffeln und zugestimmte Mieterhöhungen (#155) anwenden: Kaltmiete am Vertrag setzen (wie „Anwenden“ von Hand). */
async function applyRentSteps(now: Date) {
  const due = await prisma.rentAdjustment.findMany({
    where: { OR: [{ type: "STAFFEL" }, { type: "ZUSTIMMUNG", status: "ZUGESTIMMT" }], applied: false, effectiveDate: { lte: now } },
    orderBy: { effectiveDate: "asc" }, // mehrere fällige: die jüngste gilt zuletzt
    include: { lease: { select: { endDate: true } } },
  });
  for (const a of due) {
    if (!withinLease(a.effectiveDate, a.lease.endDate)) continue; // Vertrag vorher beendet
    await prisma.$transaction([
      prisma.lease.update({ where: { id: a.leaseId }, data: { rentCold: a.newRentCold } }),
      prisma.rentAdjustment.update({ where: { id: a.id }, data: { applied: true } }),
    ]);
    const what = a.type === "ZUSTIMMUNG" ? "Mieterhöhung (Zustimmung)" : "Staffelmiete";
    await systemLog(a.tenantId, "Lease", a.leaseId, `${what} ab ${date(a.effectiveDate, "de")} angewandt: ${Number(a.newRentCold)}`);
  }
}

/** Sollstellungen des laufenden Monats einmal je Monat anlegen (#150); ein Lauf je Mandant und Monat. */
async function autoCharges(now: Date) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const month = `${y}-${String(m).padStart(2, "0")}`;
  const open = { autoCharges: true, OR: [{ autoChargesMonth: null }, { autoChargesMonth: { not: month } }] };
  for (const t of await prisma.tenant.findMany({ where: open, select: { id: true } })) {
    // beanspruchen, damit ein zweiter Lauf nicht doppelt anlegt; im Monat gelöschte Sollstellungen bleiben gelöscht
    const { count } = await prisma.tenant.updateMany({ where: { id: t.id, ...open }, data: { autoChargesMonth: month } });
    if (!count) continue;
    const created = await chargeMonth(t.id, y, m);
    if (created) await systemLog(t.id, "Charge", null, `Sollstellungslauf ${month} automatisch: ${created} angelegt`);
  }
}

export async function runRentJobs(now = new Date()) {
  for (const job of [announceRentSteps, applyRentSteps, autoCharges]) {
    try {
      await job(now);
    } catch (e) {
      console.warn(`[rent] ${job.name} fehlgeschlagen:`, e instanceof Error ? e.message : e);
    }
  }
}
