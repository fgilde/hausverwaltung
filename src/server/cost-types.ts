import { prisma } from "@/lib/prisma";
import { accountDefaults, effectiveTypes, type PropertyOverride } from "@/lib/cost-account";

/** Standardkonten (Kostenarten) des Mandanten mit Nummer und Vorgaben laut Kontenplan. */
export async function loadCostTypes(tenantId: string) {
  const [settings, accounts] = await Promise.all([
    prisma.costTypeSetting.findMany({ where: { tenantId } }),
    prisma.costAccount.findMany({ where: { tenantId }, select: { number: true } }),
  ]);
  return effectiveTypes(settings, accounts);
}

const ACCOUNT_SELECT = {
  id: true, number: true, name: true, costType: true, active: true, method: true, umlagefaehig: true,
  method2: true, share1Pct: true, s35aKind: true, s35aPct: true,
} as const;

/**
 * Alles, was ein Formular mit Kontenauswahl braucht: Konten, Standardkonten und Vorgaben je Konto,
 * für ein Objekt mit dessen Übersteuerungen; dazu die eigenen Schlüssel des Objekts.
 */
export async function loadAccountContext(tenantId: string, propertyId?: string | null) {
  const [accounts, types, overrides, keys] = await Promise.all([
    prisma.costAccount.findMany({ where: { tenantId }, select: ACCOUNT_SELECT }),
    loadCostTypes(tenantId),
    propertyId ? prisma.propertyKeySetting.findMany({ where: { tenantId, propertyId } }) : Promise.resolve([] as PropertyOverride[]),
    propertyId
      ? prisma.allocationKey.findMany({ where: { tenantId, propertyId }, select: { id: true, name: true, unitLabel: true }, orderBy: { name: "asc" } })
      : Promise.resolve([] as { id: string; name: string; unitLabel: string | null }[]),
  ]);
  return { accounts, types, keys, overrides, defaults: accountDefaults(accounts, types, overrides) };
}

/** Wirksame Vorgabe eines Kontos (Auswahlwert) in einem Objekt, für Server-Aktionen. */
export async function resolveAccountDefault(tenantId: string, propertyId: string, choice: string) {
  const { defaults } = await loadAccountContext(tenantId, propertyId);
  return defaults[choice] ?? null;
}
