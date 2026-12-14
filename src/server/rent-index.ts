import { prisma } from "@/lib/prisma";
import { rentColdAt } from "@/lib/rent-components";
import { lastRentChange, type RentStep } from "@/lib/rent-increase";
import { capBaseFor, initialRent } from "@/lib/rent-increase-db";
import {
  appliedModifiers,
  comparativeRent,
  findRentIndexField,
  suggestRent,
} from "@/lib/rent-index";

const addMonths = (d: Date, n: number) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate()));

/** Gültiger Mietspiegel für einen Ort an einem Tag (neuester zuerst). */
export async function rentIndexFor(tenantId: string, city: string, at: Date) {
  return prisma.rentIndex.findFirst({
    where: {
      tenantId,
      city: { equals: city.trim(), mode: "insensitive" },
      validFrom: { lte: at },
      OR: [{ validTo: null }, { validTo: { gte: at } }],
    },
    include: { fields: true, modifiers: { orderBy: { sort: "asc" } } },
    orderBy: { validFrom: "desc" },
  });
}

const leaseSelect = {
  id: true,
  startDate: true,
  endDate: true,
  rentCold: true,
  renters: {
    select: { person: { select: { firstName: true, lastName: true } } },
  },
  adjustments: {
    select: {
      type: true,
      effectiveDate: true,
      newRentCold: true,
      applied: true,
      status: true,
    },
  },
  unit: {
    select: {
      id: true,
      label: true,
      type: true,
      area: true,
      wohnlage: true,
      rentIndexAdjust: true,
      rentIndexModifiers: true,
      building: {
        select: {
          property: {
            select: {
              id: true,
              name: true,
              city: true,
              buildYear: true,
              rentCapPercent: true,
              management: true,
              wohnlage: true,
            },
          },
        },
      },
    },
  },
} as const;

type LeaseRow = NonNullable<Awaited<ReturnType<typeof loadLease>>>;
const loadLease = (tenantId: string, id: string) =>
  prisma.lease.findFirst({ where: { id, tenantId }, select: leaseSelect });

/**
 * Prüfung einer Mieterhöhung nach § 558 BGB für einen Vertrag: aktuelle Miete, Vergleichsmiete laut
 * Mietspiegel, Sperrfristen, Kappungsgrenze und Vorschlag. Null bei Indexmiete (§ 557b) und während einer
 * laufenden Staffelmiete (§ 557a Abs. 2); nach der letzten Staffelstufe ist § 558 wieder möglich, die Stufen
 * zählen dann für Sperrfrist und Kappungsgrenze.
 */
function evaluate(
  l: LeaseRow,
  index: Awaited<ReturnType<typeof rentIndexFor>>,
  now: Date,
) {
  if (l.adjustments.some((a) => a.type === "INDEX" || (a.type === "STAFFEL" && a.effectiveDate > now)))
    return null;
  const p = l.unit.building.property;
  const area = Number(l.unit.area);
  const current = rentColdAt(l.rentCold, l.adjustments, now);
  const steps: RentStep[] = l.adjustments
    .filter(
      (a) =>
        a.applied || a.type === "STAFFEL" || (a.type === "ZUSTIMMUNG" && a.status === "ZUGESTIMMT"),
    )
    .map((a) => ({
      effectiveDate: a.effectiveDate,
      newRentCold: Number(a.newRentCold),
    }));
  const last = lastRentChange(l.startDate, steps, new Date(8.64e15));
  const requestFrom = addMonths(last, 12); // Verlangen frühestens (§ 558 Abs. 1 S. 2)
  // Wirksam frühestens: Sperrfrist 15 Monate, und nach Zugang 3. Monat (bei Zugang heute)
  const inThree = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 1),
  );
  const lockEnd = addMonths(last, 15);
  const effectiveFrom = lockEnd > inThree ? lockEnd : inThree;
  const capBase = capBaseFor(
    effectiveFrom,
    steps,
    initialRent(Number(l.rentCold), l.adjustments),
  );
  const capMax =
    capBase != null
      ? Math.floor(capBase * (100 + p.rentCapPercent)) / 100
      : null;
  const pending = l.adjustments.some(
    (a) =>
      a.type === "ZUSTIMMUNG" &&
      (a.status === "ENTWURF" || a.status === "ANGEFRAGT"),
  );
  const traits = { buildYear: p.buildYear, area, location: l.unit.wohnlage ?? p.wohnlage };
  const field = index ? findRentIndexField(index.fields, traits) : null;
  const adjust =
    l.unit.rentIndexAdjust != null ? Number(l.unit.rentIndexAdjust) : null;
  const modifiers = index ? appliedModifiers(index.modifiers, l.unit.rentIndexModifiers) : [];
  const comp = field ? comparativeRent(field, area, adjust, modifiers) : null;
  return {
    lease: l,
    area,
    current,
    perM2: area > 0 ? Math.round((current / area) * 100) / 100 : null,
    lastChange: last,
    requestFrom,
    effectiveFrom,
    capBase,
    capMax,
    pending,
    index,
    field,
    adjust,
    modifiers,
    traits,
    comp,
    suggestion: comp ? suggestRent(current, comp.monthly.mid, capMax) : null,
  };
}

export type RentCheck = NonNullable<ReturnType<typeof evaluate>>;

export async function rentCheckForLease(
  tenantId: string,
  leaseId: string,
  now = new Date(),
): Promise<RentCheck | null> {
  const l = await loadLease(tenantId, leaseId);
  if (
    !l ||
    !["WOHNUNG", "ZIMMER"].includes(l.unit.type) ||
    l.unit.building.property.management !== "MIET"
  )
    return null;
  return evaluate(
    l,
    await rentIndexFor(tenantId, l.unit.building.property.city, now),
    now,
  );
}

/** Alle laufenden Wohnraum-Mietverträge mit Prüfung, sortiert nach möglichem Mehrbetrag. */
export async function rentIncreaseCandidates(
  tenantId: string,
  now = new Date(),
): Promise<RentCheck[]> {
  const leases = await prisma.lease.findMany({
    where: {
      tenantId,
      startDate: { lte: now },
      OR: [{ endDate: null }, { endDate: { gte: now } }],
      unit: {
        type: { in: ["WOHNUNG", "ZIMMER"] },
        building: { property: { management: "MIET" } },
      },
    },
    select: leaseSelect,
  });
  const indexes = new Map<string, Awaited<ReturnType<typeof rentIndexFor>>>();
  const out: RentCheck[] = [];
  for (const l of leases) {
    const city = l.unit.building.property.city.trim().toLowerCase();
    if (!indexes.has(city))
      indexes.set(city, await rentIndexFor(tenantId, city, now));
    const r = evaluate(l, indexes.get(city)!, now);
    if (r) out.push(r);
  }
  const gain = (r: RentCheck) => (r.suggestion ?? r.current) - r.current;
  return out.sort(
    (a, b) => gain(b) - gain(a) || +a.requestFrom - +b.requestFrom,
  );
}
