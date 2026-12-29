import "server-only";
import type { MeterType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addressLine, buildingAddress } from "@/lib/building-address";
import { buildStatement, keyValueInYear, leaseYearShare, monthsActiveInYear, personSlices, type UnitInput, type CostInput, type StatementItem } from "@/lib/allocation/statement";
import type { Co2Split } from "@/lib/allocation/co2";
import { leaseReadingShares, meterConsumption } from "@/lib/allocation/meter-split";
import type { AllocationMethod } from "@/lib/allocation";
import { costScopeUnitIds } from "@/lib/allocation/cost-scope";
import { FLAT_RATE_TYPE, paidPrepaymentForLeaseYear, prepaymentForLeaseYear, warmReductionFraction, warmReductionShare } from "@/lib/rent-components";
import { billingPeriod, serviceShare, type BillingPeriod } from "@/lib/billing-period";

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
  /** Mietminderung auf die Betriebskosten (in `balance` schon berücksichtigt); fehlt in alten festgeschriebenen Ständen */
  reduction?: number;
  /** Rechenschritte je Kostenposition für die Einzelabrechnung (#94) */
  items: StatementItem[];
  /** Anschrift des Hauses der Einheit (eigene Anschrift des Gebäudes, sonst des Objekts); fehlt in alten festgeschriebenen Ständen */
  address?: string;
  /** Zeitraum des Mietverhältnisses im Abrechnungsjahr */
  period: { from: Date; to: Date } | null;
  /** aktive Monate im Jahr (Grundlage der Vorauszahlung) */
  monthsActive: number;
  /** Zeitanteil als Text: "7/12" oder bei Ein-/Auszug im Monat "139/365 Tage" (#108) */
  timeShare: string;
  /** Betriebskostenpauschale (#110): keine Abrechnung */
  flatRate: boolean;
  /** erster und letzter Zählerstand der Einheit im Zeitraum (#283); fehlt in alten festgeschriebenen Ständen */
  meters?: { type: MeterType; serialNo: string; from: { date: Date; value: number }; to: { date: Date; value: number } }[];
  /** alle Mieter ausgezogen, aber der Vertrag hat kein Ende (#287): letzter Auszug */
  movedOut?: Date | null;
}

export interface StatementResult {
  property: {
    id: string; name: string; street: string; zip: string; city: string; tenantName: string;
    /** Eigentümer/Vermieter, wenn nicht der Mandant (#121) */
    landlord: { name: string; address: string | null } | null;
  } | null;
  costs: {
    id: string; type: string; amount: number; method: string; umlagefaehig: boolean; note: string | null; internalNote?: string | null; subcommunityId: string | null;
    buildingId?: string | null; // nur Einheiten dieses Gebäudes; optional für ältere festgeschriebene Abrechnungen
    unitTypes: string[]; consumptionSharePct: number | null; documentCount: number;
    /** eigenes Konto aus dem Kontenplan (#202) */
    accountId: string | null; account: { number: number | null; name: string } | null;
    /** Werbungskosten Anlage V, falls nur ein Teil abziehbar (#205) */
    taxDeductible: number | null;
    /** Einzelbuchungen (#204) */
    bookings: { id: string; date: Date; amount: number; text: string | null }[];
    co2Cost: number | null; co2Kg: number | null; externalProvider: string | null; externalDate: Date | null;
    /** Jahr, unter dem die Position erfasst ist (bei Leistungszeitraum ggf. nicht das Abrechnungsjahr) */
    year: number;
    /** erfasster Betrag; `amount` ist bei Leistungszeitraum nur der Anteil im Abrechnungszeitraum */
    fullAmount: number;
    serviceStart: Date | null;
    serviceEnd: Date | null;
    /** Anteil des Leistungszeitraums im Abrechnungszeitraum, null = ganz */
    serviceShare: { days: number; totalDays: number; text: string } | null;
    /** Festanteil je Einheit (#120) */
    shares: Record<string, number>;
    keyId: string | null; method2: string | null; key2Id: string | null; share1Pct: number | null;
    /** § 35a EStG: Art und Arbeitskosten im Abrechnungszeitraum */
    s35aKind: "DIENSTLEISTUNG" | "HANDWERKER" | null; s35aAmount: number | null;
  }[];
  units: StatementUnit[];
  totalUmlage: number;
  /** Abrechnungszeitraum des Objekts (Startmonat, Label "2025/26", Text "01.05.2025 – 30.04.2026") */
  period: BillingPeriod;
  /** CO2-Kostenaufteilung je Heizposition (#125) */
  co2: (Co2Split & { costId: string })[];
  /** eigene Umlageschlüssel des Objekts (Bezeichnung je keyId) */
  keys: Record<string, { name: string; unitLabel: string | null }>;
}

const HEAT_METERS: MeterType[] = ["WAERME", "WASSER_WARM"];
const WATER_METERS: MeterType[] = ["WASSER_KALT", "WASSER_WARM"];
const WATER_COSTS: string[] = ["WASSER", "ENTWAESSERUNG"];
const WATER_GROUP = "water";

/** Letzter Auszug, wenn alle Mieter bis `until` ausgezogen sind, sonst null. */
function lastMoveOut(renters: { moveOut: Date | null }[], until: Date): Date | null {
  if (!renters.length || renters.some((r) => !r.moveOut || r.moveOut > until)) return null;
  return new Date(Math.max(...renters.map((r) => +r.moveOut!)));
}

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
  // Abrechnungszeitraum: 12 Monate ab dem Startmonat des Objekts (1 = Kalenderjahr)
  const periodSource = await prisma.property.findFirst({ where: { id: propertyId, tenantId }, select: { billingStartMonth: true } });
  const period = billingPeriod(year, periodSource?.billingStartMonth ?? 1);
  const sm = period.startMonth;
  const yStart = period.start;
  const yEnd = period.end;
  // ponytail: Pauschale gilt fürs ganze Jahr, sobald sie im Jahr irgendwann gilt; Wechsel Pauschale ↔
  // Vorauszahlung im laufenden Jahr bräuchte eine Aufteilung der Abrechnung nach Zeiträumen.
  const isFlatRate = (components: { type: string; effectiveDate: Date | null; endDate: Date | null }[]) =>
    components.some((c) => c.type === FLAT_RATE_TYPE && (!c.effectiveDate || c.effectiveDate <= yEnd) && (!c.endDate || c.endDate >= yStart));

  const [property, dbUnits, costs, keys] = await Promise.all([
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
            components: true, renters: { include: { person: true } }, occupancies: true, adjustments: true, reductions: true,
            // für „tatsächlich gezahlte Vorauszahlungen“ (#113)
            charges: {
              where: { dueDate: { gte: yStart, lte: yEnd }, type: { in: ["MIETE", "NEBENKOSTEN"] } },
              select: { type: true, dueDate: true, amount: true, description: true, payments: { select: { amount: true } } },
            },
          },
          orderBy: { startDate: "asc" },
        },
        keyValues: { select: { keyId: true, validFrom: true, value: true } },
        building: { select: { street: true, zip: true, city: true } },
        meters: {
          where: { type: { in: [...HEAT_METERS, ...WATER_METERS] } },
          include: { readings: { where: { date: { gte: yStart, lte: yEnd } }, orderBy: { value: "asc" } } },
        },
      },
    }),
    prisma.costEntry.findMany({
      // ohne Leistungszeitraum: Abrechnungsjahr; mit: jede Position, deren Zeitraum den Abrechnungszeitraum überschneidet
      where: {
        tenantId, propertyId,
        OR: [{ serviceStart: null, year }, { serviceStart: { lte: yEnd }, serviceEnd: { gte: yStart } }],
      },
      include: {
        _count: { select: { documents: true } }, unitShares: { select: { unitId: true, value: true } },
        account: { select: { number: true, name: true } },
        bookings: { select: { id: true, date: true, amount: true, text: true }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
      },
      orderBy: { type: "asc" },
    }),
    prisma.allocationKey.findMany({ where: { tenantId, propertyId }, select: { id: true, name: true, unitLabel: true } }),
  ]);

  // Stellplätze und Keller zählen bei der Umlage nach Personen nicht mit (#281), außer das Objekt hat nur solche
  const noPersons = (type: string) => type === "STELLPLATZ" || type === "KELLER";
  const homes = dbUnits.some((u) => !noPersons(u.type));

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
      ...(u.heatingArea != null ? { heatingArea: Number(u.heatingArea) } : {}),
      rooms: u.rooms == null ? 0 : Number(u.rooms),
      keys: Object.fromEntries(
        keys.map((k) => [k.id, keyValueInYear(u.keyValues.filter((v) => v.keyId === k.id).map((v) => ({ validFrom: v.validFrom, value: Number(v.value) })), year, sm)]),
      ),
      persons: u.leases.at(-1)?.personCount ?? 1,
      // Personenmonate je Mietverhältnis und Änderung (#90), nicht mehr die des letzten Vertrags
      personSlices: homes && noPersons(u.type) ? [] : personSlices(u.leases, year, sm),
      mea: u.mea ?? undefined,
      consumption,
      consumptionBy: { [WATER_GROUP]: meterConsumption(water) },
      readingShares,
      leases: u.leases.map((l) => ({
        id: l.id,
        monthsActive: monthsActiveInYear(l.startDate, l.endDate, year, sm),
        fraction: leaseYearShare(l.startDate, l.endDate, year, sm).fraction,
        prepayment: property?.tenant.paidPrepayments
          ? paidPrepaymentForLeaseYear(l.components, l.startDate, l.endDate, year, l.charges.map((c) => ({
              type: c.type, dueDate: c.dueDate, amount: Number(c.amount), description: c.description,
              paid: c.payments.reduce((s, p) => s + Number(p.amount), 0),
            })), sm, (m) => warmReductionFraction(l, year, m))
          : prepaymentForLeaseYear(l.components, l.startDate, l.endDate, year, sm, (m) => warmReductionFraction(l, year, m)),
        flatRate: isFlatRate(l.components),
        reductionShare: warmReductionShare(l, year, sm),
      })),
    };
  });

  // Leistungszeitraum: nur der Anteil der Tage im Abrechnungszeitraum zählt (z. B. Versicherung 2025 bei Mai–April: 245/365)
  const shareOf = new Map(
    costs.map((c) => [c.id, c.serviceStart && c.serviceEnd ? serviceShare(c.serviceStart, c.serviceEnd, period) : null] as const),
  );
  const factor = (id: string) => shareOf.get(id)?.fraction ?? 1;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const amountOf = (c: { id: string; amount: unknown }) => r2(Number(c.amount) * factor(c.id));

  // HeizkostenV-Verbrauchsanteil: je Position, sonst Mandanten-Standard, sonst 70 %.
  const tenantPct = property?.tenant.heatingConsumptionPct ?? null;
  const costInputs: CostInput[] = costs.map((c) => {
    const heating = c.type === "HEIZUNG" || c.type === "WARMWASSER";
    const pct = c.consumptionSharePct ?? tenantPct;
    return {
      id: c.id,
      amount: amountOf(c),
      method: c.method as AllocationMethod,
      ...(c.keyId ? { keyId: c.keyId } : {}),
      ...(c.method2 ? { second: { method: c.method2 as AllocationMethod, ...(c.key2Id ? { keyId: c.key2Id } : {}), share: (c.share1Pct ?? 50) / 100 } } : {}),
      umlagefaehig: c.umlagefaehig,
      heating,
      // Wasser/Abwasser nach Verbrauch: Wasserzähler statt Heiz-/Warmwasserzähler (#145)
      ...(WATER_COSTS.includes(c.type) ? { meterGroup: WATER_GROUP } : {}),
      consumptionShare: heating && pct != null ? pct / 100 : undefined,
      ...(c.method === "CUSTOM" ? { shares: Object.fromEntries(c.unitShares.map((s) => [s.unitId, Number(s.value)])) } : {}),
      ...(heating && c.co2Cost != null ? { co2: { cost: r2(Number(c.co2Cost) * factor(c.id)), kg: c.co2Kg ?? 0, nonResidential: property?.type === "GEWERBE" } } : {}),
      // Untergemeinschaft (#42), Gebäude und Einheitstypen (#105): nur diese Einheiten tragen die Position.
      unitIds: costScopeUnitIds(dbUnits, c),
    };
  });

  const { lines, totalUmlage, co2 } = buildStatement(inputs, costInputs, { meaTotal: property?.meaTotal });

  // Nachschlage-Tabellen: Lease → Mieter, Einheit → Vertragsanzahl (für Label).
  const leaseById = new Map(dbUnits.flatMap((u) => u.leases.map((l) => [l.id, l] as const)));
  const leaseCountByUnit = new Map(dbUnits.map((u) => [u.id, u.leases.length] as const));
  const unitLabelById = new Map(dbUnits.map((u) => [u.id, u.label] as const));
  const unitAddress = (unitId: string) => {
    const b = dbUnits.find((u) => u.id === unitId)?.building;
    return b && property ? addressLine(buildingAddress({ ...b, property })) : undefined;
  };

  // Zählerstände der Einheit im Abrechnungszeitraum (#283)
  const meterReadings = (unitId: string) =>
    (dbUnits.find((u) => u.id === unitId)?.meters ?? []).flatMap((m) => {
      const rs = [...m.readings].sort((a, b) => +a.date - +b.date);
      return rs.length < 2 ? [] : [{
        type: m.type, serialNo: m.serialNo,
        from: { date: rs[0].date, value: Number(rs[0].value) }, to: { date: rs[rs.length - 1].date, value: Number(rs[rs.length - 1].value) },
      }];
    });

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
      ...(line.reduction ? { reduction: line.reduction } : {}),
      items: line.items,
      period: lease
        ? {
            from: lease.startDate > yStart ? lease.startDate : yStart,
            to: lease.endDate && lease.endDate < yEnd ? lease.endDate : yEnd,
          }
        : null,
      address: unitAddress(line.unitId),
      monthsActive: lease ? monthsActiveInYear(lease.startDate, lease.endDate, year, sm) : 0,
      timeShare: lease ? leaseYearShare(lease.startDate, lease.endDate, year, sm).label : "",
      flatRate: !!line.flatRate,
      meters: meterReadings(line.unitId),
      movedOut: lease && !lease.endDate ? lastMoveOut(lease.renters, yEnd) : null,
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
      id: c.id, type: c.type, amount: amountOf(c), method: c.method, umlagefaehig: c.umlagefaehig, note: c.note, internalNote: c.internalNote,
      year: c.year, fullAmount: Number(c.amount), serviceStart: c.serviceStart, serviceEnd: c.serviceEnd,
      serviceShare: (() => {
        const s = shareOf.get(c.id);
        return s && s.fraction < 1 ? { days: s.days, totalDays: s.totalDays, text: s.text } : null;
      })(),
      subcommunityId: c.subcommunityId, buildingId: c.buildingId, unitTypes: c.unitTypes, consumptionSharePct: c.consumptionSharePct,
      documentCount: c._count.documents,
      accountId: c.accountId, account: c.account,
      bookings: c.bookings.map((b) => ({ id: b.id, date: b.date, amount: Number(b.amount), text: b.text })),
      taxDeductible: c.taxDeductible == null ? null : Number(c.taxDeductible),
      co2Cost: c.co2Cost == null ? null : Number(c.co2Cost), co2Kg: c.co2Kg, externalProvider: c.externalProvider, externalDate: c.externalDate,
      shares: Object.fromEntries(c.unitShares.map((s) => [s.unitId, Number(s.value)])),
      keyId: c.keyId, method2: c.method2, key2Id: c.key2Id, share1Pct: c.share1Pct,
      s35aKind: c.s35aKind,
      s35aAmount: c.s35aKind ? r2((c.s35aAmount == null ? Number(c.amount) : Number(c.s35aAmount)) * factor(c.id)) : null,
    })),
    units,
    totalUmlage,
    co2,
    period,
    keys: Object.fromEntries(keys.map((k) => [k.id, { name: k.name, unitLabel: k.unitLabel }])),
  };
}
