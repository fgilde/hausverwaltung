import "server-only";
import { prisma } from "@/lib/prisma";

/** Wert, der an `at` gilt: letzter Eintrag mit validFrom ≤ at. */
function valueAt<T extends { validFrom: Date }>(rows: T[], at: Date): T | null {
  let hit: T | null = null;
  for (const r of rows) if (r.validFrom <= at && (!hit || r.validFrom > hit.validFrom)) hit = r;
  return hit;
}

/**
 * Umlageschlüssel eines Objekts zum Stichtag: je Einheit Wohn-/Heizfläche, Zimmer, Personen (laufender
 * Vertrag samt Änderungen), MEA und die Werte der eigenen Schlüssel mit Verlauf.
 */
export async function loadKeyOverview(tenantId: string, propertyId: string, at: Date) {
  const [keys, units] = await Promise.all([
    prisma.allocationKey.findMany({
      where: { tenantId, propertyId },
      orderBy: { name: "asc" },
      include: { _count: { select: { costs: true, costs2: true, settings: true, settings2: true } } },
    }),
    prisma.unit.findMany({
      where: { tenantId, building: { propertyId } },
      orderBy: [{ building: { createdAt: "asc" } }, { createdAt: "asc" }],
      include: {
        building: { select: { name: true } },
        keyValues: { orderBy: { validFrom: "asc" } },
        leases: {
          where: { startDate: { lte: at }, OR: [{ endDate: null }, { endDate: { gte: at } }] },
          orderBy: { startDate: "desc" },
          take: 1,
          include: {
            occupancies: { orderBy: { validFrom: "asc" } },
            renters: { include: { person: { select: { firstName: true, lastName: true } } } },
            residents: { where: { OR: [{ moveOut: null }, { moveOut: { gte: at } }] }, select: { id: true } },
          },
        },
      },
    }),
  ]);

  const rows = units.map((u) => {
    const lease = u.leases[0] ?? null;
    const occ = lease ? valueAt(lease.occupancies, at) : null;
    return {
      id: u.id,
      label: u.label,
      building: u.building.name,
      type: u.type,
      area: Number(u.area),
      heatingArea: u.heatingArea == null ? null : Number(u.heatingArea),
      rooms: u.rooms == null ? null : Number(u.rooms),
      mea: u.mea,
      // Stellplatz und Keller zählen in der Abrechnung nicht nach Personen (#281)
      persons: lease && u.type !== "STELLPLATZ" && u.type !== "KELLER" ? (occ?.persons ?? lease.personCount) : null,
      lease: lease
        ? {
            id: lease.id,
            renters: lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", "),
            startDate: lease.startDate,
            personCount: lease.personCount,
            occupancies: lease.occupancies.map((o) => ({ id: o.id, validFrom: o.validFrom, persons: o.persons, note: o.note })),
          }
        : null,
      keys: Object.fromEntries(
        keys.map((k) => {
          const history = u.keyValues.filter((v) => v.keyId === k.id);
          const cur = valueAt(history, at);
          return [k.id, {
            value: cur ? Number(cur.value) : null,
            history: history.map((v) => ({ id: v.id, validFrom: v.validFrom, value: Number(v.value), note: v.note })),
          }];
        }),
      ),
    };
  });

  const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);
  const totals = {
    area: sum(rows.map((r) => r.area)),
    heatingArea: sum(rows.map((r) => r.heatingArea ?? r.area)),
    rooms: sum(rows.map((r) => r.rooms)),
    units: rows.length,
    persons: sum(rows.map((r) => r.persons)),
    mea: sum(rows.map((r) => r.mea)),
    keys: Object.fromEntries(keys.map((k) => [k.id, sum(rows.map((r) => r.keys[k.id]?.value))])),
  };

  return {
    keys: keys.map((k) => ({
      id: k.id, name: k.name, unitLabel: k.unitLabel, decimals: k.decimals,
      used: k._count.costs + k._count.costs2 + k._count.settings + k._count.settings2,
    })),
    rows,
    totals,
  };
}
