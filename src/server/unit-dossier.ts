import "server-only";
import { prisma } from "@/lib/prisma";
import { computePropertyYield } from "@/server/yield";
import { monthlyPrepaymentAt, rentColdAt } from "@/lib/rent-components";
import { buildingFeatures, measureTotal, withHouseFeatures, type Features } from "@/lib/unit-file";
import { buildingAddress } from "@/lib/building-address";
import { unitYield } from "@/lib/unit-yield";
import type { ListingData } from "@/lib/listing";

// Wohnungsakte als Ganzes: Wirtschaftlichkeit je Wohnung, Inserat und PDF-Akte.

export async function loadUnitDossier(tenantId: string, unitId: string, now = new Date()) {
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, tenantId },
    include: {
      building: {
        include: {
          property: {
            select: {
              id: true, name: true, street: true, zip: true, city: true, buildYear: true, features: true,
              purchasePrice: true, purchaseCosts: true,
              buildings: { select: { units: { select: { area: true } } } },
            },
          },
        },
      },
      leases: {
        orderBy: { startDate: "desc" },
        include: {
          components: true,
          adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
          renters: { include: { person: { select: { firstName: true, lastName: true } } } },
        },
      },
      tenantChanges: { where: { closedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
      measures: { include: { costs: true, contractor: { select: { name: true } } }, orderBy: { startDate: "desc" } },
    },
  });
  if (!unit) return null;
  const property = unit.building.property;
  // Haus der Wohnung: eigene Angaben des Gebäudes (Energieausweis, Anschrift, Baujahr), sonst die des Objekts
  const house = buildingFeatures((unit.building.features as Features) ?? {}, (property.features as Features) ?? {}).features;
  const { features } = withHouseFeatures((unit.features as Features) ?? {}, house);
  const address = buildingAddress(unit.building);
  const buildYear = unit.building.buildYear ?? property.buildYear;
  const area = Number(unit.area);
  const totalArea = property.buildings.reduce((s, b) => s + b.units.reduce((t, u) => t + Number(u.area), 0), 0);

  const current = unit.leases.find((l) => l.startDate <= now && (!l.endDate || l.endDate >= now)) ?? null;
  const last = current ?? unit.leases.find((l) => l.startDate <= now) ?? null;
  const rentNow = current ? rentColdAt(current.rentCold, current.adjustments, now) : 0;
  const change = unit.tenantChanges[0] ?? null;
  // Inserat: neue Miete aus dem Mieterwechsel, sonst die zuletzt vereinbarte
  const listingRent =
    change?.newRentCold != null ? Number(change.newRentCold) : last ? rentColdAt(last.rentCold, last.adjustments, now) : null;
  const listingPrepay = last ? monthlyPrepaymentAt(last.components, now) || null : null;

  const py = await computePropertyYield(tenantId, property.id, now);
  const basis = py?.years.find((y) => y.year === py.basisYear) ?? null;
  const measuresTotal = unit.measures.reduce((s, m) => s + measureTotal(m), 0);
  const economics = unitYield({
    area,
    totalArea,
    rentColdAnnual: Math.round(rentNow * 12 * 100) / 100,
    purchasePrice: property.purchasePrice != null ? Number(property.purchasePrice) : null,
    purchaseCosts: property.purchaseCosts != null ? Number(property.purchaseCosts) : null,
    costsOther: basis?.costsOther ?? 0,
    measureCosts: measuresTotal,
  });

  const listing: ListingData = {
    unitLabel: unit.label,
    area,
    rooms: unit.rooms != null ? Number(unit.rooms) : null,
    street: address.street,
    zip: address.zip,
    city: address.city,
    buildYear,
    features,
    rentCold: listingRent,
    prepayment: listingPrepay,
    availableFrom: change?.moveIn ?? null,
  };

  return {
    unit,
    property,
    address,
    buildYear,
    features,
    current,
    renters: current?.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()) ?? [],
    rentNow,
    economics: { ...economics, basisYear: py?.basisYear ?? null, rentColdAnnual: Math.round(rentNow * 12 * 100) / 100 },
    listing,
    listingText: unit.listingText,
  };
}

export type UnitDossier = NonNullable<Awaited<ReturnType<typeof loadUnitDossier>>>;
