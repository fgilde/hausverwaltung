"use server";

import { Prisma } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import type { ActionState } from "@/lib/schemas";
import { expandObligationBatch, obligationFields } from "@/lib/weg-obligation";

async function obligationOwner(tenantId: string, propertyId: string, ownerId: string) {
  const owner = await prisma.owner.findFirst({
    where: {
      id: ownerId,
      tenantId,
      unit: { tenantId, building: { propertyId, property: { tenantId, management: "WEG" } } },
      person: { tenantId },
    },
    select: {
      unit: { select: { id: true, label: true } },
      person: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  return owner && {
    propertyId,
    unitId: owner.unit.id,
    unitLabel: owner.unit.label,
    personId: owner.person.id,
    ownerName: `${owner.person.firstName} ${owner.person.lastName}`.trim(),
  };
}

export async function saveWegObligation(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const t = await getTranslations("weg.obligations");
  const parsed = obligationFields.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: t("invalidFields") };

  const propertyId = String(fd.get("propertyId") ?? "");
  const property = { tenantId: user.tenantId, management: "WEG" } as const;
  const id = String(fd.get("id") ?? "");
  try {
    if (id) {
      const result = await prisma.wegOwnerObligation.updateMany({
        where: { id, propertyId, property },
        data: parsed.data,
      });
      if (!result.count) return { error: t("missing") };
    } else {
      const owner = await obligationOwner(user.tenantId, propertyId, String(fd.get("ownerId") ?? ""));
      if (!owner) return { error: t("invalidOwner") };
      await prisma.wegOwnerObligation.create({ data: { ...parsed.data, ...owner } });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: t("duplicate") };
    }
    throw error;
  }
  return { ok: true };
}

export async function createWegObligations(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const t = await getTranslations("weg.obligations");
  const rows = expandObligationBatch(Object.fromEntries(fd));
  if (!rows) return { error: t("invalidBatch") };
  const owner = await obligationOwner(user.tenantId, String(fd.get("propertyId") ?? ""), String(fd.get("ownerId") ?? ""));
  if (!owner) return { error: t("invalidOwner") };

  // Der eindeutige Schlüssel schützt auch bei parallelen oder wiederholten Läufen.
  const { count } = await prisma.wegOwnerObligation.createMany({
    data: rows.map((row) => ({ ...row, ...owner })),
    skipDuplicates: true,
  });
  return { ok: true, error: t("batchResult", { created: count, skipped: rows.length - count }) };
}

export async function deleteWegObligation(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.wegOwnerObligation.deleteMany({
    where: {
      id: String(fd.get("id") ?? ""),
      property: { tenantId: user.tenantId, management: "WEG" },
    },
  });
}
