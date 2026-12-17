"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { ALL_FIELDS, type Mapping, suggestMapping } from "@/lib/migrate-fields";
import { MAX_IMPORT_ROWS, readSource, type SourceTable } from "@/lib/migrate-source";
import { runMigration, type MigrateResult } from "@/lib/migrate-run";

// Datenübernahme aus anderen Systemen (Einrichtung und später unter Verwaltung → Datenübernahme).
// Die Datei wird nicht gespeichert: Lesen und Importieren bekommen sie jeweils neu vom Browser.

export type AnalyzedTable = { index: number; name: string; header: string[]; sample: string[][]; rowCount: number; mapping: Mapping };
export type AnalyzeState = { error?: string; tables?: AnalyzedTable[] };
export type MigrateState = { error?: string; result?: MigrateResult; dryRun?: boolean };

async function tablesOf(fd: FormData): Promise<SourceTable[] | string> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return "Keine Datei";
  try {
    const tables = readSource(await file.arrayBuffer(), file.name, String(fd.get("password") ?? "") || undefined).filter((t) => t.rows.length > 1);
    return tables.length ? tables : "Keine Datenzeilen gefunden";
  } catch (e) {
    return e instanceof Error ? e.message : "Datei nicht lesbar";
  }
}

/** Datei lesen: Tabellen mit Kopf, Beispielzeilen und vorgeschlagener Spaltenzuordnung. */
export async function analyzeMigration(fd: FormData): Promise<AnalyzeState> {
  await requireWriter();
  const tables = await tablesOf(fd);
  if (typeof tables === "string") return { error: tables };
  return {
    tables: tables.slice(0, 300).map((t, index) => ({
      index,
      name: t.name,
      header: t.rows[0].slice(0, 250),
      sample: t.rows.slice(1, 6).map((r) => r.slice(0, 250).map((c) => c.slice(0, 80))),
      rowCount: t.rows.length - 1,
      mapping: suggestMapping(t.rows[0]),
    })),
  };
}

function parseMapping(raw: string): Mapping {
  const out: Mapping = {};
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    for (const f of ALL_FIELDS) {
      const n = Number(obj[f]);
      if (obj[f] != null && Number.isInteger(n) && n >= 0) out[f] = n;
    }
  } catch {
    /* leeres Mapping */
  }
  return out;
}

/** Eine Tabelle der Datei übernehmen (dryRun=1: nur prüfen, nichts speichern). */
export async function runMigrationAction(fd: FormData): Promise<MigrateState> {
  const user = await requireWriter();
  const tables = await tablesOf(fd);
  if (typeof tables === "string") return { error: tables };
  const table = tables[Number(fd.get("table") ?? 0)];
  if (!table) return { error: "Tabelle nicht gefunden" };
  if (table.rows.length - 1 > MAX_IMPORT_ROWS) return { error: `Zu viele Zeilen (höchstens ${MAX_IMPORT_ROWS}). Bitte die Datei teilen.` };
  const mapping = parseMapping(String(fd.get("mapping") ?? "{}"));
  if (Object.keys(mapping).length === 0) return { error: "Keine Spalte zugeordnet" };

  const propertyId = String(fd.get("propertyId") ?? "");
  if (propertyId && !(await prisma.property.findFirst({ where: { id: propertyId, tenantId: user.tenantId }, select: { id: true } })))
    return { error: "Objekt nicht gefunden" };
  const dryRun = fd.get("dryRun") === "1";
  const defaultBuilding = (await getTranslations("buildings"))("defaultName");
  try {
    const result = await runMigration(table.rows, mapping, user.tenantId, { defaultBuilding, propertyId: propertyId || null, dryRun });
    if (!dryRun) {
      const c = result.created;
      await audit(user, "CREATE", "Import", null, `Datenübernahme ${String(fd.get("system") ?? "")} „${table.name}“: ${c.properties} Objekte, ${c.units} Einheiten, ${c.persons} Personen, ${c.leases} Verträge, ${c.owners} Eigentümer`);
      revalidatePath("/", "layout");
    }
    return { result, dryRun };
  } catch (e) {
    console.error("[migrate]", e);
    return { error: "Import abgebrochen, es wurde nichts gespeichert. Details im Server-Log." };
  }
}
