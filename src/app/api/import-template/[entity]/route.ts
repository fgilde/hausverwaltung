import { getTranslations } from "next-intl/server";
import { auth } from "@/auth";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { actingTenantId } from "@/lib/acting-tenant";
import { prisma } from "@/lib/prisma";
import { csvResponse, toCsv } from "@/lib/csv";

// CSV-Vorlagen für den Import (#33): zeigen die erwartete Spaltenstruktur mit einer
// Beispielzeile. Semikolon + BOM, damit deutsches Excel die Spalten sauber trennt.
// Deutsche Header werden vom Import ebenfalls akzeptiert.
const HEADERS: Record<string, string[]> = {
  person: ["firstName", "lastName", "email", "phone", "type", "note"],
  property: ["name", "street", "zip", "city", "type", "management"],
  unit: ["property", "building", "label", "type", "area", "rooms", "mea"],
  reading: ["meter", "date", "value", "reason", "note"],
};

export async function GET(_req: Request, { params }: { params: Promise<{ entity: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const { entity } = await params;
  const headers = HEADERS[entity];
  if (!headers) return new Response("Not found", { status: 404 });

  let example: string[];
  if (entity === "person") example = ["Max", "Mustermann", "max@example.de", "+49 30 1234", "MIETER", ""];
  else if (entity === "property") example = ["Beispielobjekt", "Hauptstr. 1", "12345", "Berlin", "WOHNEN", "MIET"];
  else if (entity === "reading") {
    // Zählerstände (#146): vorhandene Zählernummer, damit die Vorlage direkt importierbar ist
    const m = await prisma.meter.findFirst({
      where: { tenantId: await actingTenantId(session.user), removedAt: null },
      orderBy: { createdAt: "asc" },
      select: { serialNo: true },
    });
    example = [m?.serialNo ?? "12345678", new Date().toISOString().slice(0, 10), "1234,5", "JAHRESABLESUNG", ""];
  } else {
    // Einheiten verweisen per Name auf ein Objekt: ein vorhandenes nehmen, damit die Vorlage direkt importierbar ist.
    const prop = await prisma.property.findFirst({
      where: { tenantId: await actingTenantId(session.user) },
      orderBy: { createdAt: "asc" },
      select: { name: true, buildings: { select: { name: true }, orderBy: { createdAt: "asc" }, take: 1 } },
    });
    const building = prop?.buildings[0]?.name ?? (await getTranslations("buildings"))("defaultName");
    example = [prop?.name ?? "Beispielobjekt", building, "Whg 1", "WOHNUNG", "60,5", "3", ""];
  }
  return csvResponse(`havewa-${entity}-template.csv`, toCsv(headers, [example]));
}
