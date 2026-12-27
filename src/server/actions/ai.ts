"use server";

import { getLocale } from "next-intl/server";

import { recurringComponentAmountAt } from "@/lib/rent-components";

import { prisma } from "@/lib/prisma";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { isAiConfigured, askAssistant, askWithLookups, lookupsEnabled } from "@/lib/ai";
import type { AiSource } from "@/lib/ai-tools";
import { computeStatement } from "@/server/statements";
import { money } from "@/lib/format";

export type AssistantState = { answer?: string; sources?: AiSource[]; configured?: boolean; error?: string };

/** Baut einen kompakten Bestands-Kontext (nur Kennzahlen, keine PII) für den Assistenten. */
async function buildContext(tenantId: string) {
  const now = new Date();
  const [properties, units, leases, charges, openTickets, dueMaintenance] = await Promise.all([
    prisma.property.findMany({ where: { tenantId }, select: { name: true, city: true, management: true } }),
    prisma.unit.findMany({ where: { tenantId, excludeFromOccupancy: false }, select: { leases: { select: { startDate: true, endDate: true } } } }),
    prisma.lease.findMany({
      where: { tenantId, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
      include: { components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } } },
    }),
    prisma.charge.findMany({ where: { tenantId }, include: { payments: { select: { amount: true } } } }),
    prisma.ticket.count({ where: { tenantId, status: { not: "ERLEDIGT" } } }),
    prisma.maintenanceContract.count({ where: { tenantId, nextDue: { lt: now } } }),
  ]);

  const occupied = units.filter((u) =>
    u.leases.some((l) => l.startDate <= now && (!l.endDate || l.endDate >= now)),
  ).length;
  const monthlyRent = leases.reduce(
    (a, l) => a + Number(l.rentCold) + recurringComponentAmountAt(l.components, now),
    0,
  );
  let totalOpen = 0;
  let overdue = 0;
  for (const c of charges) {
    const open = Number(c.amount) - c.payments.reduce((a, p) => a + Number(p.amount), 0);
    if (open > 0.001) {
      totalOpen += open;
      if (c.dueDate < now) overdue++;
    }
  }

  return {
    properties: properties.length,
    units: units.length,
    rented: occupied,
    vacant: units.length - occupied,
    monthlyRentDue: Math.round(monthlyRent * 100) / 100,
    openItemsTotal: Math.round(totalOpen * 100) / 100,
    overdueReceivables: overdue,
    openTickets: openTickets,
    overdueMaintenance: dueMaintenance,
    propertyList: properties.map((p) => `${p.name} (${p.city}, ${p.management})`),
  };
}

export async function askAssistantAction(_prev: AssistantState, fd: FormData): Promise<AssistantState> {
  const user = await requireUser();
  const question = String(fd.get("question") ?? "").trim();
  if (!question) return { error: "Bitte eine Frage eingeben." };

  const portfolio = await buildContext(user.tenantId);
  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: { aiProvider: true, aiBaseUrl: true, aiApiKey: true, aiModel: true, currency: true },
  });
  const ctx = { ...portfolio, currency: tenant?.currency ?? "EUR" };
  const aiCfg = { provider: tenant?.aiProvider, baseUrl: tenant?.aiBaseUrl, apiKey: tenant?.aiApiKey, model: tenant?.aiModel };
  const configured = isAiConfigured(aiCfg);

  if (!configured) {
    // Regelbasierter Fallback ohne LLM: fasst die Kennzahlen zusammen.
    const answer =
      `KI-Assistent nicht konfiguriert (ANTHROPIC_API_KEY fehlt). Kennzahlen zum Bestand:\n` +
      `• ${ctx.properties} Objekte, ${ctx.units} Einheiten (${ctx.rented} vermietet, ${ctx.vacant} leer)\n` +
      `• Sollmiete/Monat: ${money(ctx.monthlyRentDue, "de", ctx.currency)}\n` +
      `• Offene Posten: ${money(ctx.openItemsTotal, "de", ctx.currency)} (${ctx.overdueReceivables} überfällig)\n` +
      `• ${ctx.openTickets} offene Tickets, ${ctx.overdueMaintenance} fällige Wartungen`;
    return { answer, configured: false };
  }

  try {
    // Nachschlagen liest alle Mandantendaten: nur für Rollen, die sie auch per API lesen dürfen
    if (lookupsEnabled(aiCfg) && roleAllows(user.role, WRITE_ROLES)) {
      return { ...(await askWithLookups(user.tenantId, question, aiCfg, await getLocale())), configured: true };
    }
    const answer = await askAssistant(JSON.stringify(ctx), question, aiCfg, { locale: await getLocale() });
    return { answer, configured: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "KI-Anfrage fehlgeschlagen", configured: true };
  }
}

/** Erklärt die Betriebskostenabrechnung eines Objekts/Jahres in Klartext. */
export async function explainStatement(_p: AssistantState, fd: FormData): Promise<AssistantState> {
  const user = await requireUser();
  const propertyId = String(fd.get("propertyId") ?? "");
  const year = Number(fd.get("year")) || new Date().getFullYear();
  if (!propertyId) return { error: "Kein Objekt" };

  const st = await computeStatement(user.tenantId, propertyId, year);
  const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { aiProvider: true, aiBaseUrl: true, aiApiKey: true, aiModel: true, currency: true } });
  const aiCfg = { provider: tenant?.aiProvider, baseUrl: tenant?.aiBaseUrl, apiKey: tenant?.aiApiKey, model: tenant?.aiModel };

  const ctx = {
    property: st.property?.name,
    currency: tenant?.currency ?? "EUR",
    year: st.period.label,
    billingPeriod: st.period.text,
    recoverableTotal: st.totalUmlage,
    costs: st.costs.map((c) => ({ type: c.type, amount: c.amount, allocationKey: c.method, recoverable: c.umlagefaehig })),
    units: st.units.map((u) => ({ unit: u.label, allocated: u.allocated, prepayment: u.prepayment, balance: u.balance })),
  };

  if (!isAiConfigured(aiCfg)) {
    const answer =
      `KI-Assistent nicht konfiguriert (ANTHROPIC_API_KEY fehlt). Kurzfassung der Abrechnung ${st.period.label}:\n` +
      `• Objekt: ${ctx.property}\n` +
      `• Umlagefähige Kosten gesamt: ${money(st.totalUmlage, "de", ctx.currency)}\n` +
      st.units.map((u) => `• ${u.label}: umgelegt ${money(u.allocated, "de", ctx.currency)}, VZ ${money(u.prepayment, "de", ctx.currency)}, Saldo ${money(u.balance, "de", ctx.currency)} ${u.balance >= 0 ? "(Guthaben)" : "(Nachzahlung)"}`).join("\n");
    return { answer, configured: false };
  }
  try {
    const answer = await askAssistant(
      JSON.stringify(ctx),
      "Erkläre diese Betriebskostenabrechnung einem Mieter in einfachen, freundlichen Worten: was wurde nach welchem Schlüssel umgelegt, und wie kommt der Saldo je Einheit zustande. Kurz und verständlich.",
      aiCfg,
      { locale: await getLocale(), fixedLanguage: true },
    );
    return { answer, configured: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "KI-Anfrage fehlgeschlagen", configured: true };
  }
}
