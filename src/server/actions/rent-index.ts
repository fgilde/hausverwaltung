"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { LOCATIONS, modifierInRange, parseRentIndexCsv } from "@/lib/rent-index";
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
      modifiers: {
        create: parsed.modifiers.map((m, i) => ({
          label: m.label,
          group: m.group,
          kind: m.kind,
          low: m.low as number | null,
          high: m.high as number | null,
          sort: i,
        })),
      },
    },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Wohnlage und Zu-/Abschläge einer Einheit für den Mietspiegel speichern. Merkmale kommen als
 * mod:<id> (Wert, leer = nicht zutreffend); gespeichert nach Bezeichnung, damit sie einen neuen
 * Mietspiegel mit gleichen Merkmalen überdauern.
 */
export async function saveUnitRentTraits(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const unit = await prisma.unit.findFirst({
    where: { id: String(fd.get("unitId") ?? ""), tenantId: user.tenantId },
    select: { id: true, rentIndexModifiers: true },
  });
  if (!unit) return { error: "Einheit nicht gefunden" };
  const index = await prisma.rentIndex.findFirst({
    where: { id: String(fd.get("rentIndexId") ?? ""), tenantId: user.tenantId },
    select: { modifiers: true },
  });
  const wohnlage = String(fd.get("wohnlage") ?? "");
  if (wohnlage && !(LOCATIONS as readonly string[]).includes(wohnlage))
    return { error: "Ungültige Wohnlage" };
  const adjRaw = String(fd.get("rentIndexAdjust") ?? "").trim().replace(",", ".");
  const adjust = adjRaw ? Number(adjRaw) : null;
  if (adjust != null && !Number.isFinite(adjust)) return { error: "Ungültiger Zuschlag" };
  // Merkmale anderer Mietspiegel bleiben erhalten, die dieses Mietspiegels werden ersetzt
  const prev = unit.rentIndexModifiers && typeof unit.rentIndexModifiers === "object" ? { ...(unit.rentIndexModifiers as Record<string, number>) } : {};
  for (const m of index?.modifiers ?? []) {
    delete prev[m.label];
    const raw = String(fd.get(`mod:${m.id}`) ?? "").trim().replace(",", ".");
    if (!raw) continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) return { error: `${m.label}: ungültiger Wert` };
    if (!modifierInRange(m, v)) return { error: `${m.label}: Wert außerhalb der Spanne` };
    prev[m.label] = v;
  }
  await prisma.unit.update({
    where: { id: unit.id },
    data: { wohnlage: wohnlage || null, rentIndexAdjust: adjust, rentIndexModifiers: prev },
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
