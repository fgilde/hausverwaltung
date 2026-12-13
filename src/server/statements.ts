import "server-only";
import type { MeterType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildStatement, leaseYearShare, monthsActiveInYear, personSlices, type UnitInput, type CostInput, type StatementItem } from "@/lib/allocation/statement";
import type { Co2Split } from "@/lib/allocation/co2";
import { leaseReadingShares, meterConsumption } from "@/lib/allocation/meter-split";
import type { AllocationMethod } from "@/lib/allocation";
import { FLAT_RATE_TYPE, paidPrepaymentForLeaseYear, prepaymentForLeaseYear } from "@/lib/rent-components";

export { meterConsumption };

export interface StatementUnit {
  key: string; // eindeutig je Zeile (leaseId bzw. unitId bei Leerstand)
  id: string; // Einheit
  label: string;
  leaseId: string | null;
  renterEmails: string[];
  renterNames: string[];
  renterPersonIds: string[];
  allocated: number;
  prepayment: number;
  balance: number; // >0 Guthaben, <0 Nachzahlung
  /** Rechenschritte je Kostenposition für die Einzelabrechnung (#94) */
  items: StatementItem[];
  /** Zeitraum des Mietverhältnisses im Abrechnungsjahr */
  period: { from: Date; to: Date } | null;
  /** aktive Monate im Jahr (Grundlage der Vorauszahlung) */
  monthsActive: number;
  /** Zeitanteil als Text: "7/12" oder bei Ein-/Auszug im Monat "139/365 Tage" (#108) */
  timeShare: string;
  /** Betriebskostenpauschale (#110): keine Abrechnung */
  flatRate: boolean;
}

export interface StatementResult {
  property: {
    id: string; name: string; street: string; zip: string; city: string; tenantName: string;
    /** Eigentümer/Vermieter, wenn nicht der Mandant (#121) */
    landlord: { name: string; address: string | null } | null;
  } | null;
  costs: {
    id: string; type: string; amount: number; method: string; umlagefaehig: boolean; note: string | null; subcommunityId: string | null;
    unitTypes: string[]; consumptionSharePct: number | null; documentCount: number;
    co2Cost: number | null; co2Kg: number | null; externalProvider: string | null; externalDate: Date | null;
    /** Festanteil je Einheit (#120) */
    shares: Record<string, number>;
  }[];
  units: StatementUnit[];
  totalUmlage: number;
  /** CO2-Kostenaufteilung je Heizposition (#125) */
  co2: (Co2Split & { costId: string })[];
}

const HEAT_METERS: MeterType[] = ["WAERME", "WASSER_WARM"];
const WATER_METERS: MeterType[] = ["WASSER_KALT", "WASSER_WARM"];
const WATER_COSTS: string[] = ["WASSER", "ENTWAESSERUNG"];
const WATER_GROUP = "water";

/**
 * Lädt Einheiten, Verträge, Zählerstände und Kosten eines Objekts/Jahres und
 * berechnet die Betriebskostenabrechnung (BetrKV + HeizkostenV). Geteilte Basis
 * für Abrechnungs-Seite, Druckansicht und die Buchungs-/E-Mail-Aktionen.
 */
export async function computeStatement(
  tenantId: string,
  propertyId: string,
  year: number,
): Promise<StatementResult> {
  const yStart = new Date(Date.UTC(year, 0, 1));
  const yEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
  // ponytail: Pauschale gilt fürs ganze Jahr, sobald sie im Jahr irgendwann gilt; Wechsel Pauschale ↔
  // Vorauszahlung im laufenden Jahr bräuchte eine Aufteilung der Abrechnung nach Zeiträumen.
  const isFlatRate = (components: { type: string; effectiveDate: Date | null; endDate: Date | null }[]) =>
    components.some((c) => c.type === FLAT_RATE_TYPE && (!c.effectiveDate || c.effectiveDate <= yEnd) && (!c.endDate || c.endDate >= yStart));

  const [property, dbUnits, costs] = await Promise.all([
    prisma.property.findFirst({
      where: { id: propertyId, tenantId },
      include: {
        tenant: { select: { name: true, heatingConsumptionPct: true, paidPrepayments: true } },
        landlord: { select: { firstName: true, lastName: true, address: true } },
      },
    }),
    prisma.unit.findMany({
      where: { tenantId, building: { propertyId } },
      include: {
        // ALLE Mietverhältnisse im Jahr (Mieterwechsel!) — nicht nur das neueste.
        leases: {
          where: { startDate: { lte: yEnd }, OR: [{ endDate: null }, { endDate: { gte: yStart } }] },
          include: {
            components: true, renters: { include: { person: true } }, occupancies: true,
            // für „tatsächlich gezahlte Vorauszahlungen“ (#113)
            charges: {
              where: { dueDate: { gte: yStart, lte: yEnd }, type: { in: ["MIETE", "NEBENKOSTEN"] } },
              select: { type: true, dueDate: true, amount: true, description: true, payments: { select: { amount: true } } },
            },
          },
          orderBy: { startDate: "asc" },
        },
        meters: {
          where: { type: { in: [...HEAT_METERS, ...WATER_METERS] } },
          include: { readings: { where: { date: { gte: yStart, lte: yEnd } }, orderBy: { value: "asc" } } },
        },
      },
    }),
    prisma.costEntry.findMany({
      where: { tenantId, propertyId, year },
      include: { _count: { select: { documents: true } }, unitShares: { select: { unitId: true, value: true } } },
      orderBy: { type: "asc" },
    }),
  ]);

  const inputs: UnitInput[] = dbUnits.map((u) => {
    const heat = u.meters.filter((m) => HEAT_METERS.includes(m.type));
    const water = u.meters.filter((m) => WATER_METERS.includes(m.type));
    const consumption = meterConsumption(heat);
    // Zwischenablesung bei Mieterwechsel (#145): Verbrauch je Mietverhältnis statt nach Zeitanteil
    const periods = u.leases.map((l) => ({
      id: l.id, from: l.startDate > yStart ? l.startDate : yStart, to: l.endDate && l.endDate < yEnd ? l.endDate : yEnd,
    }));
    const readingShares: Record<string, Record<string, number>> = {};
    for (const [g, ms] of [["", heat], [WATER_GROUP, water]] as const) {
      const r = leaseReadingShares(ms, periods);
      if (r) readingShares[g] = r;
    }
    return {
      id: u.id,
      label: u.label,
      area: Number(u.area),
      persons: u.leases.at(-1)?.personCount ?? 1,
      // Personen tagesgenau je Mietverhältnis und Änderung (#90), nicht mehr die des letzten Vertrags
      personSlices: personSlices(u.leases, year),
      mea: u.mea ?? undefined,
      consumption,
      consumptionBy: { [WATER_GROUP]: meterConsumption(water) },
      readingShares,
      leases: u.leases.map((l) => ({
        id: l.id,
        monthsActive: monthsActiveInYear(l.startDate, l.endDate, year),
        fraction: leaseYearShare(l.startDate, l.endDate, year).fraction,
        prepayment: property?.tenant.paidPrepayments
          ? paidPrepaymentForLeaseYear(l.components, l.startDate, l.endDate, year, l.charges.map((c) => ({
              type: c.type, dueDate: c.dueDate, amount: Number(c.amount), description: c.description,
              paid: c.payments.reduce((s, p) => s + Number(p.amount), 0),
            })))
          : prepaymentForLeaseYear(l.components, l.startDate, l.endDate, year),
        flatRate: isFlatRate(l.components),
      })),
    };
  });

  // HeizkostenV-Verbrauchsanteil: je Position, sonst Mandanten-Standard, sonst 70 %.
  const tenantPct = property?.tenant.heatingConsumptionPct ?? null;
  const costInputs: CostInput[] = costs.map((c) => {
    const heating = c.type === "HEIZUNG" || c.type === "WARMWASSER";
    const pct = c.consumptionSharePct ?? tenantPct;
    return {
      id: c.id,
      amount: Number(c.amount),
      method: c.method as AllocationMethod,
      umlagefaehig: c.umlagefaehig,
      heating,
      // Wasser/Abwasser nach Verbrauch: Wasserzähler statt Heiz-/Warmwasserzähler (#145)
      ...(WATER_COSTS.includes(c.type) ? { meterGroup: WATER_GROUP } : {}),
      consumptionShare: heating && pct != null ? pct / 100 : undefined,
      ...(c.method === "CUSTOM" ? { shares: Object.fromEntries(c.unitShares.map((s) => [s.unitId, Number(s.value)])) } : {}),
      ...(heating && c.co2Cost != null ? { co2: { cost: Number(c.co2Cost), kg: c.co2Kg ?? 0, nonResidential: property?.type === "GEWERBE" } } : {}),
      // Untergemeinschaft (#42) und Einheitstypen (#105): nur diese Einheiten tragen die Position.
      unitIds:
        c.subcommunityId || c.unitTypes.length
          ? dbUnits
              .filter((u) => (!c.subcommunityId || u.subcommunityId === c.subcommunityId) && (!c.unitTypes.length || c.unitTypes.includes(u.type)))
              .map((u) => u.id)
          : undefined,
    };
  });

  const { lines, totalUmlage, co2 } = buildStatement(inputs, costInputs, { meaTotal: property?.meaTotal });

  // Nachschlage-Tabellen: Lease → Mieter, Einheit → Vertragsanzahl (für Label).
  const leaseById = new Map(dbUnits.flatMap((u) => u.leases.map((l) => [l.id, l] as const)));
  const leaseCountByUnit = new Map(dbUnits.map((u) => [u.id, u.leases.length] as const));
  const unitLabelById = new Map(dbUnits.map((u) => [u.id, u.label] as const));

  const units: StatementUnit[] = lines.map((line) => {
    const lease = line.leaseId ? leaseById.get(line.leaseId) : undefined;
    const renters = lease?.renters ?? [];
    const names = renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim());
    // Bei Mieterwechsel Einheit mit Mieter/Zeitraum kennzeichnen, sonst nur Label.
    const multi = (leaseCountByUnit.get(line.unitId) ?? 0) > 1;
    const baseLabel = unitLabelById.get(line.unitId) ?? line.label;
    const label = multi && names.length ? `${baseLabel} · ${names.join(", ")}` : baseLabel;
    return {
      key: line.leaseId ?? line.unitId,
      id: line.unitId,
      label,
      leaseId: line.leaseId,
      renterEmails: renters.map((r) => r.person.email).filter((e): e is string => !!e),
      renterNames: names,
      renterPersonIds: renters.map((r) => r.person.id),
      allocated: line.allocated,
      prepayment: line.prepayment,
      balance: line.balance,
      items: line.items,
      period: lease
        ? {
            from: lease.startDate > yStart ? lease.startDate : yStart,
            to: lease.endDate && lease.endDate < yEnd ? lease.endDate : yEnd,
          }
        : null,
      monthsActive: lease ? monthsActiveInYear(lease.startDate, lease.endDate, year) : 0,
      timeShare: lease ? leaseYearShare(lease.startDate, lease.endDate, year).label : "",
      flatRate: !!line.flatRate,
    };
  });

  return {
    property: property
      ? {
          id: property.id, name: property.name, street: property.street, zip: property.zip, city: property.city, tenantName: property.tenant.name,
          landlord: property.landlord
            ? { name: `${property.landlord.firstName} ${property.landlord.lastName}`.trim(), address: property.landlord.address }
            : null,
        }
      : null,
    costs: costs.map((c) => ({
      id: c.id, type: c.type, amount: Number(c.amount), method: c.method, umlagefaehig: c.umlagefaehig, note: c.note,
      subcommunityId: c.subcommunityId, unitTypes: c.unitTypes, consumptionSharePct: c.consumptionSharePct,
      documentCount: c._count.documents,
      co2Cost: c.co2Cost == null ? null : Number(c.co2Cost), co2Kg: c.co2Kg, externalProvider: c.externalProvider, externalDate: c.externalDate,
      shares: Object.fromEntries(c.unitShares.map((s) => [s.unitId, Number(s.value)])),
    })),
    units,
    totalUmlage,
    co2,
  };
}
