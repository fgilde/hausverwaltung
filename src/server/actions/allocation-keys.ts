"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { parseDecimal, type ActionState } from "@/lib/schemas";
import { parseAccountChoice } from "@/lib/cost-account";
import { parseKeyFields } from "@/server/key-fields";

const fail = (error = "Ungültige Eingabe"): ActionState => ({ error });
const done = (): ActionState => {
  revalidatePath("/", "layout");
  return { ok: true };
};
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const day = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function ownProperty(tenantId: string, propertyId: string) {
  return !!(await prisma.property.findFirst({ where: { id: propertyId, tenantId }, select: { id: true } }));
}

/** Eigenen Umlageschlüssel anlegen oder umbenennen. */
export async function saveAllocationKey(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = str(fd, "id");
  const propertyId = str(fd, "propertyId");
  const name = str(fd, "name");
  const unitLabel = str(fd, "unitLabel") || null;
  const decimals = Number(str(fd, "decimals") || "2");
  if (!name) return fail("Bezeichnung fehlt");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 3) return fail("Nachkommastellen 0–3");
  if (!(await ownProperty(user.tenantId, propertyId))) return fail("Objekt nicht gefunden");
  const clash = await prisma.allocationKey.findFirst({ where: { propertyId, name, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) return fail(`Schlüssel „${name}“ gibt es schon`);
  if (id) {
    const r = await prisma.allocationKey.updateMany({ where: { id, tenantId: user.tenantId, propertyId }, data: { name, unitLabel, decimals } });
    if (!r.count) return fail("Schlüssel nicht gefunden");
  } else {
    await prisma.allocationKey.create({ data: { tenantId: user.tenantId, propertyId, name, unitLabel, decimals } });
  }
  return done();
}

/** Schlüssel löschen; Kosten und Vorgaben, die ihn nutzen, fallen auf Wohnfläche zurück. */
export async function deleteAllocationKey(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = str(fd, "id");
  const key = await prisma.allocationKey.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true } });
  if (!key) return;
  await prisma.$transaction([
    prisma.costEntry.updateMany({ where: { keyId: id }, data: { method: "AREA" } }),
    prisma.costEntry.updateMany({ where: { key2Id: id }, data: { method2: null, share1Pct: null } }),
    prisma.expenseRule.updateMany({ where: { keyId: id }, data: { method: "AREA" } }),
    prisma.expenseRule.updateMany({ where: { key2Id: id }, data: { method2: null, share1Pct: null } }),
    prisma.propertyKeySetting.deleteMany({ where: { keyId: id } }),
    prisma.propertyKeySetting.updateMany({ where: { key2Id: id }, data: { method2: null, share1Pct: null } }),
    prisma.allocationKey.delete({ where: { id } }),
  ]);
  revalidatePath("/", "layout");
}

/** Wert eines Schlüssels für eine Einheit ab Datum; gleiches Datum überschreibt. */
export async function addKeyValue(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const keyId = str(fd, "keyId");
  const unitId = str(fd, "unitId");
  const validFrom = day(str(fd, "validFrom"));
  const value = parseDecimal(str(fd, "value"));
  const note = str(fd, "note") || null;
  if (!validFrom) return fail("Datum fehlt");
  if (!Number.isFinite(value) || value < 0) return fail("Wert muss 0 oder größer sein");
  const key = await prisma.allocationKey.findFirst({ where: { id: keyId, tenantId: user.tenantId }, select: { propertyId: true } });
  if (!key) return fail("Schlüssel nicht gefunden");
  const unit = await prisma.unit.findFirst({ where: { id: unitId, tenantId: user.tenantId, building: { propertyId: key.propertyId } }, select: { id: true } });
  if (!unit) return fail("Einheit nicht gefunden");
  await prisma.allocationKeyValue.upsert({
    where: { keyId_unitId_validFrom: { keyId, unitId, validFrom } },
    create: { keyId, unitId, validFrom, value, note },
    update: { value, note },
  });
  return done();
}

export async function deleteKeyValue(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.allocationKeyValue.deleteMany({ where: { id: str(fd, "id"), key: { tenantId: user.tenantId } } });
  revalidatePath("/", "layout");
}

/** Schlüssel eines Kontos in diesem Objekt; intent=reset nimmt wieder die Vorgabe aus dem Kontenplan. */
export async function saveKeySetting(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const propertyId = str(fd, "propertyId");
  const choice = str(fd, "account");
  if (!(await ownProperty(user.tenantId, propertyId))) return fail("Objekt nicht gefunden");
  const parsed = parseAccountChoice(choice);
  if (!parsed) return fail("Konto fehlt");
  if ("accountId" in parsed && !(await prisma.costAccount.findFirst({ where: { id: parsed.accountId, tenantId: user.tenantId }, select: { id: true } }))) {
    return fail("Konto nicht gefunden");
  }
  if (str(fd, "intent") === "reset") {
    await prisma.propertyKeySetting.deleteMany({ where: { tenantId: user.tenantId, propertyId, choice } });
    return done();
  }
  const keys = await parseKeyFields(fd, user.tenantId, propertyId);
  if ("error" in keys) return fail(keys.error);
  const data = { ...keys.data, method: keys.data.method as Exclude<typeof keys.data.method, "CUSTOM"> };
  await prisma.propertyKeySetting.upsert({
    where: { propertyId_choice: { propertyId, choice } },
    create: { tenantId: user.tenantId, propertyId, choice, ...data },
    update: data,
  });
  return done();
}
