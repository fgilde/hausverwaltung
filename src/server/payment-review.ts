import "server-only";
import { prisma } from "@/lib/prisma";
import { openCharges, payerMatches } from "@/lib/bank-booking";
import { bankTerms, matchesTerms } from "@/lib/contractor";
import { loadCostTypes } from "@/server/cost-types";

// Umsatz-Assistent: Bankumsätze nacheinander prüfen und zuordnen.

/** Automatisch übernommen und ohne Abweichung: nicht im Assistenten, sondern in der Liste zum Bestätigen. */
const AUTO_OK = { autoAssigned: true, expectedAmount: null };

/** Noch nicht geprüfte Umsätze (ohne Teilbeträge), älteste zuerst; `skip` = in dieser Runde übersprungen. */
export async function reviewQueue(tenantId: string, skip: string[]) {
  const where = { tenantId, reviewedAt: null, splitFromId: null, NOT: AUTO_OK };
  const [total, auto, next] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.count({ where: { tenantId, reviewedAt: null, splitFromId: null, ...AUTO_OK } }),
    prisma.payment.findFirst({
      where: { ...where, id: { notIn: skip } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      include: {
        account: { select: { id: true, name: true } },
        charge: { select: { id: true, type: true, period: true, lease: { select: { unit: { select: { label: true } } } } } },
        splits: { select: { amount: true, charge: { select: { type: true, period: true, lease: { select: { unit: { select: { label: true } } } } } } } },
        costEntry: { select: { type: true, amount: true, account: { select: { number: true, name: true } }, property: { select: { name: true } } } },
        measureCost: { select: { measure: { select: { title: true } } } },
        partnerEntry: { select: { type: true, partner: { select: { person: { select: { firstName: true, lastName: true } } } } } },
        expenseRule: { select: { id: true, name: true, expectedAmount: true } },
        transferAccount: { select: { name: true } },
        contract: { select: { id: true, name: true } },
      },
    }),
  ]);
  return { total, auto, next };
}

/** Automatisch übernommene Umsätze ohne Abweichung, die noch bestätigt werden können. */
export async function autoAssignedList(tenantId: string) {
  return prisma.payment.findMany({
    where: { tenantId, reviewedAt: null, splitFromId: null, ...AUTO_OK },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 500,
    include: {
      account: { select: { name: true } },
      charge: { select: { type: true, period: true, lease: { select: { unit: { select: { label: true } } } } } },
      splits: { select: { amount: true, charge: { select: { type: true, period: true } } } },
      costEntry: { select: { type: true, account: { select: { number: true, name: true } }, property: { select: { name: true } } } },
      expenseRule: { select: { name: true } },
      contract: { select: { name: true } },
    },
  });
}

export type ReviewPayment = NonNullable<Awaited<ReturnType<typeof reviewQueue>>["next"]>;

/** Ist der Umsatz schon zugeordnet (automatisch beim Abruf oder von Hand)? */
export const isAssigned = (p: ReviewPayment) =>
  !!(p.charge || p.splits.length || p.costEntry || p.measureCost || p.partnerEntry || p.transferAccount || p.expenseRule);

/** Auswahllisten und Vorschläge für einen Umsatz. */
export async function reviewOptions(tenantId: string, p: ReviewPayment) {
  const amount = Number(p.amount);
  const [open, charges, properties, units, accounts, measures, partners, contractors, ownAccounts, last, types, contracts] = await Promise.all([
    p.direction === "EINGANG" ? openCharges(tenantId) : Promise.resolve([]),
    p.direction === "EINGANG"
      ? prisma.charge.findMany({
          where: { tenantId },
          select: {
            id: true, type: true, period: true, description: true,
            lease: { select: { unit: { select: { label: true } }, renters: { select: { person: { select: { firstName: true, lastName: true } } } } } },
            areaAllocation: { select: { person: { select: { firstName: true, lastName: true } } } },
          },
        })
      : Promise.resolve([]),
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.unit.findMany({
      where: { tenantId },
      orderBy: { label: "asc" },
      select: {
        id: true, label: true, building: { select: { propertyId: true, property: { select: { name: true } } } },
        leases: { select: { renters: { select: { person: { select: { firstName: true, lastName: true } } } } } },
      },
    }),
    prisma.costAccount.findMany({ where: { tenantId }, select: { id: true, number: true, name: true, costType: true, active: true, method: true, umlagefaehig: true } }),
    prisma.unitMeasure.findMany({
      where: { tenantId },
      orderBy: { startDate: "desc" },
      take: 100,
      select: { id: true, title: true, unit: { select: { label: true } }, property: { select: { name: true } } },
    }),
    prisma.propertyPartner.findMany({
      where: { tenantId },
      select: { id: true, property: { select: { name: true } }, person: { select: { firstName: true, lastName: true } } },
    }),
    prisma.contractor.findMany({ where: { tenantId, bankName: { not: null } }, select: { id: true, name: true, bankName: true } }),
    prisma.account.findMany({ where: { tenantId, type: { in: ["BANK", "KAUTION", "RUECKLAGE"] }, id: { not: p.accountId ?? "" } }, select: { id: true, name: true } }),
    // „wie zuletzt“: letzte geprüfte Ausgabe an denselben Empfänger mit Kostenposition
    p.counterpartyIban || p.counterparty
      ? prisma.payment.findFirst({
          where: {
            tenantId, direction: p.direction, reviewedAt: { not: null }, id: { not: p.id },
            ...(p.counterpartyIban ? { counterpartyIban: p.counterpartyIban } : { counterparty: p.counterparty }),
            costEntry: { isNot: null },
          },
          orderBy: { date: "desc" },
          select: {
            costEntry: {
              select: { propertyId: true, type: true, accountId: true, umlagefaehig: true, method: true, unitShares: { select: { unitId: true } } },
            },
          },
        })
      : null,
    loadCostTypes(tenantId),
    prisma.contract.findMany({
      where: { tenantId, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, iban: true, property: { select: { name: true } } },
    }),
  ]);

  const name = (x: { firstName: string | null; lastName: string }) => [x.firstName, x.lastName].filter(Boolean).join(" ");
  const openById = new Map(open.map((o) => [o.id, o]));
  // Sollstellungen: offene zuerst die des Zahlers, dann nach Fälligkeit (openCharges ist schon so sortiert)
  const chargeOpts = charges
    .filter((c) => openById.has(c.id))
    .map((c) => {
      const o = openById.get(c.id)!;
      const who = c.lease ? c.lease.renters.map((r) => name(r.person)).join(", ") : c.areaAllocation?.person ? name(c.areaAllocation.person) : "";
      return {
        id: c.id,
        type: c.type,
        period: c.period,
        open: Math.round(o.open * 100) / 100,
        unit: c.lease?.unit.label ?? "",
        who,
        description: c.description,
        payer: o.payers.some((x) => payerMatches(x, p.counterparty, p.counterpartyIban)),
        exact: Math.abs(o.open - amount) < 0.005,
      };
    })
    .sort((a, b) => Number(b.payer) - Number(a.payer) || Number(b.exact) - Number(a.exact) || +a.period - +b.period);

  // Wohnung aus dem Verwendungszweck: Nachname eines (auch früheren) Mieters
  const text = `${p.reference ?? ""} ${p.counterparty ?? ""}`.toLowerCase();
  const unitHit = units.find((u) =>
    u.leases.some((l) => l.renters.some((r) => r.person.lastName.length >= 4 && text.includes(r.person.lastName.toLowerCase()))),
  );
  const contractor = contractors.find((c) => matchesTerms(p, bankTerms(c.bankName))) ?? null;
  const lastCost = last?.costEntry ?? null;

  return {
    charges: chargeOpts,
    properties,
    units: units.map((u) => ({ id: u.id, label: u.label, propertyId: u.building.propertyId, property: u.building.property.name })),
    accounts,
    measures: measures.map((m) => ({ id: m.id, label: [m.title, m.unit?.label ?? m.property.name].join(" · ") })),
    partners: partners.map((x) => ({ id: x.id, label: `${name(x.person)} · ${x.property.name}` })),
    ownAccounts,
    contractor,
    types,
    contracts: contracts.map((c) => ({ id: c.id, label: c.property ? `${c.name} · ${c.property.name}` : c.name })),
    suggest: {
      contractId:
        p.contract?.id ??
        (p.counterpartyIban ? contracts.find((c) => c.iban && c.iban.replace(/\s/g, "").toUpperCase() === p.counterpartyIban!.replace(/\s/g, "").toUpperCase())?.id : undefined) ??
        "",
      propertyId: lastCost?.propertyId ?? (unitHit ? unitHit.building.propertyId : properties.length === 1 ? properties[0].id : ""),
      account: lastCost ? (lastCost.accountId ? `acc:${lastCost.accountId}` : `type:${lastCost.type}`) : "",
      unitId: lastCost?.method === "CUSTOM" && lastCost.unitShares.length === 1 ? lastCost.unitShares[0].unitId : (unitHit?.id ?? ""),
      umlagefaehig: lastCost ? (lastCost.umlagefaehig ? "1" : "0") : "",
      fromLast: !!lastCost,
    },
  };
}

export type ReviewOptions = Awaited<ReturnType<typeof reviewOptions>>;
