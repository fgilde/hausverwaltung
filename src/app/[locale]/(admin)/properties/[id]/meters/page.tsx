import { ArrowLeft } from "lucide-react";
import { PropertyNav } from "@/components/property-nav";
import { getTranslations, getLocale } from "next-intl/server";
import { date, decimal } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { notFound } from "next/navigation";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvDate, csvNumber, unitSortKey } from "@/lib/data-table";
import { MeterDialog, MeterExchangeDialog, ReadingDialog } from "@/components/entity-dialogs";
import { CalibrationBadge } from "@/components/meter-badges";
import { ImportDialog } from "@/components/import-dialog";

const FILTERS = ["active", "removed", "all"] as const;

/**
 * Zählerübersicht je Objekt (#145): alle Zähler der Einheiten und die Haupt-/Allgemeinzähler direkt am
 * Objekt (#162), aktiv/ausgebaut, Einbauort, Schlagworte, Eichfrist, letzte Ablesung.
 */
export default async function PropertyMetersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const status = (FILTERS as readonly string[]).includes(sp.status ?? "") ? (sp.status as (typeof FILTERS)[number]) : "active";
  const user = await requireUser();
  const t = await getTranslations();
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const locale = await getLocale();
  const df = await getDateLocale(locale);

  const property = await prisma.property.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true, name: true } });
  if (!property) notFound();

  const meters = await prisma.meter.findMany({
    where: {
      tenantId: user.tenantId,
      OR: [{ propertyId: id }, { unit: { building: { propertyId: id } } }],
      ...(status === "active" ? { removedAt: null } : status === "removed" ? { removedAt: { not: null } } : {}),
    },
    include: {
      unit: { select: { id: true, label: true, building: { select: { name: true } } } },
      building: { select: { name: true } }, // Haupt-/Allgemeinzähler eines Gebäudes
      readings: { orderBy: { date: "desc" }, take: 1 },
      _count: { select: { readings: true } },
    },
    orderBy: [{ type: "asc" }, { createdAt: "asc" }],
  });
  // Objektzähler (ohne Einheit) zuerst, dann nach Einheit; Prisma sortiert optionale Relationen nicht mit nulls first
  meters.sort((a, b) => (a.unit?.label ?? "").localeCompare(b.unit?.label ?? "", "de", { numeric: true }));
  const presets = canWrite
    ? (await prisma.importPreset.findMany({ where: { tenantId: user.tenantId, entity: "reading" }, orderBy: { createdAt: "asc" } })).map((p) => ({
        id: p.id, name: p.name, mapping: p.mapping as Record<string, number>,
      }))
    : [];
  const places = [...new Set(meters.flatMap((m) => m.location?.trim() || []))];
  const day = (d: Date) => date(d, df); // Anzeige im Format der Sprache (#162)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" render={<Link href="/properties" />}>
            <ArrowLeft className="size-4" />
            {t("properties.title")}
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">{property.name}</h1>
        </div>
        {canWrite && (
          <div className="flex items-center gap-2">
            <MeterDialog propertyId={id} triggerLabel={t("meters.newPropertyMeter")} />
            <ImportDialog entity="reading" presets={presets} propertyId={id} />
          </div>
        )}
      </div>

      <PropertyNav propertyId={id} active="meters" />
      <div className="flex gap-1 border-b">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/properties/${id}/meters?status=${f}`}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              status === f ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`meters.filter.${f}`)}
          </Link>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          {meters.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("meters.empty")}</p>
          ) : (
            <DataTable csvName={t("meters.title")} defaultSort="unit:asc" filters={[{ col: "type", label: t("fields.meterType"), options: [...new Set(meters.map((x) => x.type))].map((k) => ({ value: k, label: t(`meterType.${k}`) })) }, ...(places.length ? [{ col: "location", label: t("meters.location"), options: places.map((p) => ({ value: p, label: p })) }] : [])]}
              csvColumns={[t("leases.unit"), t("units.building"), t("meters.location"), t("fields.meterType"), t("fields.serialNo"), t("meters.tags"), t("meters.radioId"), t("csv.removedAt"), t("meters.calibratedUntil"), t("fields.date"), t("fields.value"), t("meters.reason")]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="unit">{t("meters.unit")}</SortHead>
                  <SortHead col="type">{t("fields.meterType")}</SortHead>
                  <SortHead col="serial">{t("fields.serialNo")}</SortHead>
                  <SortHead col="calib">{t("meters.calibratedUntil")}</SortHead>
                  <SortHead col="last" firstDir="desc">{t("meters.lastReading")}</SortHead>
                  {canWrite && <SortHead csv={false} className="text-right">{t("common.actions")}</SortHead>}
                </TableRow>
              </TableHeader>
              <DataBody colSpan={6}>
                {meters.map((m) => {
                  const last = m.readings[0];
                  return (
                    <DataRow key={m.id} sort={{ unit: m.unit ? unitSortKey(m.unit.building.name, m.unit.label) : "", type: t(`meterType.${m.type}`), serial: m.serialNo, calib: m.calibratedUntil?.getTime() ?? null, last: last ? last.date.getTime() : null }} search={`${m.unit?.label ?? t("meters.propertyLevel")} ${m.unit?.building.name ?? m.building?.name ?? ""} ${m.location ?? ""} ${t(`meterType.${m.type}`)} ${m.serialNo} ${m.tags.join(" ")} ${m.radioId ?? ""}`} filter={{ type: m.type, location: m.location?.trim() ?? "" }}
                      csv={[
                        m.unit?.label ?? t("meters.propertyLevel"), m.unit?.building.name ?? m.building?.name ?? "", m.location ?? "", t(`meterType.${m.type}`), m.serialNo, m.tags.join(", "), m.radioId ?? "", csvDate(m.removedAt),
                        csvDate(m.calibratedUntil), csvDate(last?.date), last ? csvNumber(Number(last.value), locale) : "", last?.reason ? t(`readingReason.${last.reason}`) : "",
                      ]}>
                      <TableCell>
                        {m.unit ? (
                          <>
                            <Link href={`/units/${m.unit.id}`} className="font-medium hover:underline">
                              {m.unit.label}
                            </Link>
                            <div className="text-xs text-muted-foreground">{m.unit.building.name}</div>
                          </>
                        ) : (
                          <>
                            <span className="font-medium">{t("meters.propertyLevel")}</span>
                            {m.building && <div className="text-xs text-muted-foreground">{m.building.name}</div>}
                          </>
                        )}
                        {m.location && <div className="text-xs text-muted-foreground">{m.location}</div>}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{t(`meterType.${m.type}`)}</Badge>
                      </TableCell>
                      <TableCell>
                        <div>{m.serialNo}</div>
                        {m.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 py-0.5">
                            {m.tags.map((tag) => (<Badge key={tag} variant="outline">{tag}</Badge>))}
                          </div>
                        )}
                        {m.radioId && <div className="text-xs text-muted-foreground">{t("meters.radioId")}: {m.radioId}</div>}
                        {m.removedAt && <Badge variant="outline">{t("unitDetail.removedOn", { date: day(m.removedAt) })}</Badge>}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          {m.calibratedUntil ? day(m.calibratedUntil) : <span className="text-muted-foreground">–</span>}
                          {!m.removedAt && <CalibrationBadge until={m.calibratedUntil} />}
                        </div>
                      </TableCell>
                      <TableCell>
                        {last ? (
                          <>
                            <div>
                              {day(last.date)} · {decimal(Number(last.value), locale)}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {last.reason ? t(`readingReason.${last.reason}`) : ""}
                              {last.reason ? " · " : ""}
                              {t("meters.readingCount", { count: m._count.readings })}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">{t("unitDetail.noReadings")}</span>
                        )}
                      </TableCell>
                      {canWrite && (
                        <TableCell>
                          <div className="flex justify-end gap-1">
                            {!m.removedAt && <ReadingDialog meterId={m.id} meter={m} />}
                            {!m.removedAt && <MeterExchangeDialog meterId={m.id} />}
                            <MeterDialog meter={m} />
                          </div>
                        </TableCell>
                      )}
                    </DataRow>
                  );
                })}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
