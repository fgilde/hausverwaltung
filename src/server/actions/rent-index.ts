"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { parseRentIndexCsv } from "@/lib/rent-index";
import type { ActionState } from "@/lib/schemas";

const day = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(+d) ? null : d;
};

/** Mietspiegel anlegen: Kopfdaten plus Felder aus einer CSV-Datei (1:1 übernommen, keine Schätzung). */
export async function createRentIndex(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const name = String(fd.get("name") ?? "").trim();
  const city = String(fd.get("city") ?? "").trim();
  const validFrom = day(fd.get("validFrom"));
  const validTo = fd.get("validTo") ? day(fd.get("validTo")) : null;
  if (!name || !city || !validFrom)
    return { error: "Name, Ort und „gültig ab“ sind Pflicht" };
  if (fd.get("validTo") && String(fd.get("validTo")).trim() && !validTo)
    return { error: "Ungültiges Datum „gültig bis“" };
  if (validTo && validTo < validFrom)
    return { error: "„Gültig bis“ liegt vor „gültig ab“" };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0)
    return { error: "Bitte eine CSV-Datei wählen" };
  if (file.size > 1_000_000) return { error: "Datei zu groß (max. 1 MB)" };
  const parsed = parseRentIndexCsv(await file.text());
  if ("error" in parsed) return { error: parsed.error };
  await prisma.rentIndex.create({
    data: {
      tenantId: user.tenantId,
      name,
      city,
      validFrom,
      validTo,
      qualified: fd.get("qualified") === "1",
      fields: {
        create: parsed.fields.map((f) => ({
          yearFrom: f.yearFrom,
          yearTo: f.yearTo,
          areaFrom: f.areaFrom as number | null,
          areaTo: f.areaTo as number | null,
          location: f.location,
          low: Number(f.low),
          mid: Number(f.mid),
          high: Number(f.high),
        })),
      },
    },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteRentIndex(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.rentIndex.deleteMany({
    where: { id: String(fd.get("id")), tenantId: user.tenantId },
  });
  revalidatePath("/", "layout");
}
