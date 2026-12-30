import "server-only";
import { getTranslations } from "next-intl/server";
import { date } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { openReport } from "@/server/report-pdf";

export type MeterStatus = "active" | "removed" | "all";
export const meterStatus = (v: string | null | undefined): MeterStatus => (v === "active" || v === "removed" ? v : "all");

/** Zählerstände einer Einheit oder eines ganzen Objekts als PDF: je Zähler alle Ablesungen mit Verbrauch; null = nicht gefunden. */
export async function meterReadingsPdf(tenantId: string, of: { unitId: string } | { propertyId: string }, status: MeterStatus, locale: string, df: string) {
  const unit = "unitId" in of
    ? await prisma.unit.findFirst({ where: { id: of.unitId, tenantId }, select: { id: true, label: true, building: { include: { property: true } } } })
    : null;
  const property = "propertyId" in of ? await prisma.property.findFirst({ where: { id: of.propertyId, tenantId } }) : unit?.building.property;
  if (!property) return null;
  const [t, tenant, meters] = await Promise.all([
    getTranslations({ locale }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    prisma.meter.findMany({
      where: {
        tenantId,
        ...(unit ? { unitId: unit.id } : { OR: [{ propertyId: property.id }, { unit: { building: { propertyId: property.id } } }] }),
        ...(status === "active" ? { removedAt: null } : status === "removed" ? { removedAt: { not: null } } : {}),
      },
      include: {
        unit: { select: { label: true, building: { select: { name: true } } } },
        building: { select: { name: true } },
        readings: { orderBy: { date: "desc" } },
        replaces: { select: { serialNo: true } },
      },
      orderBy: [{ type: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  // Objektzähler zuerst, dann nach Gebäude und Einheit
  const place = (m: (typeof meters)[number]) => (m.unit ? `${m.unit.building.name} ${m.unit.label}` : "");
  if (!unit) meters.sort((a, b) => place(a).localeCompare(place(b), "de", { numeric: true }));

  const day = (d: Date) => date(d, df);
  const num = (x: number) => x.toLocaleString(locale, { maximumFractionDigits: 4 });
  const title = t("meters.pdfTitle", { name: unit?.label ?? property.name });
  const { doc, heading, pairs, table, finish } = openReport({ title, manager: tenant?.name ?? "", page: (n, total) => t("unitDossier.page", { n, of: total }) });
  pairs([
    [t("unitDossier.property"), `${property.name}, ${property.street}, ${property.zip} ${property.city}`],
    ...(unit ? ([[t("unitDossier.unit"), unit.label]] as [string, string][]) : []),
    [t("unitDossier.date"), day(new Date())],
  ]);
  if (!meters.length) doc.moveDown(1).text(t("meters.empty"));
  for (const m of meters) {
    const where = unit ? "" : m.unit ? [m.unit.building.name, m.unit.label].join(", ") : [t("meters.propertyLevel"), m.building?.name].filter(Boolean).join(", ");
    heading([where, `${t(`meterType.${m.type}`)} ${m.serialNo}`, m.location].filter(Boolean).join(" · "));
    const notes = [
      m.calibratedUntil && `${t("meters.calibratedUntil")} ${day(m.calibratedUntil)}`,
      m.replaces && t("unitDetail.replaces", { serialNo: m.replaces.serialNo, date: m.installedAt ? day(m.installedAt) : "" }),
      m.removedAt && t("unitDetail.removedOn", { date: day(m.removedAt) }),
    ].filter(Boolean);
    if (notes.length) doc.fontSize(9).text(notes.join(" · ")).moveDown(0.3);
    if (!m.readings.length) {
      doc.fontSize(9).text(t("unitDetail.noReadings"));
      continue;
    }
    table(
      [{ w: 25 }, { w: 32, align: "right" }, { w: 32, align: "right" }, { w: 81 }],
      [t("fields.date"), t("fields.value"), t("meters.consumption"), t("meters.reason")],
      m.readings.map((r, i) => {
        const prev = m.readings[i + 1]; // neueste zuerst
        return [day(r.date), num(Number(r.value)), prev ? num(Number(r.value) - Number(prev.value)) : "–", [r.reason ? t(`readingReason.${r.reason}`) : "", r.note ?? ""].filter(Boolean).join(" · ")];
      }),
    );
  }
  return { pdf: await finish(), filename: `${title}.pdf` };
}

/** Antwort der beiden Routen (Einheit, Objekt). */
export async function meterReadingsResponse(req: Request, tenantId: string, of: Parameters<typeof meterReadingsPdf>[1], dateLocale: (locale: string) => Promise<string>) {
  const q = new URL(req.url).searchParams;
  const l = q.get("locale");
  const locale = l === "en" || l === "pt-BR" ? l : "de";
  const r = await meterReadingsPdf(tenantId, of, meterStatus(q.get("status")), locale, await dateLocale(locale));
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(r.filename)}` },
  });
}
