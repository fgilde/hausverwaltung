import { getTenantCurrency } from "@/lib/tenant-currency";
import { ArrowLeft, FileText, Gauge, FileSignature } from "lucide-react";
import { getTranslations, getLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { NoteCards, NoteDialog } from "@/components/notes";
import { Link } from "@/i18n/navigation";
import { money, date, decimal } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MeterDialog, MeterExchangeDialog, ReadingDialog } from "@/components/entity-dialogs";
import { LeaseDialog } from "@/components/lease-dialogs";
import { DeleteButton } from "@/components/delete-button";
import { CalibrationBadge } from "@/components/meter-badges";
import { deleteMeter, deleteReading } from "@/server/actions/objects";
import { UnitFile } from "@/components/unit-file";

export default async function UnitDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ meters?: string }>;
}) {
  const { id } = await params;
  const { meters: meterParam } = await searchParams;
  const meterFilter = meterParam === "all" || meterParam === "removed" ? meterParam : "active";
  const user = await requireUser();
  // Notizen (#89)
  const notes = await prisma.note.findMany({
    where: { tenantId: user.tenantId, unitId: id },
    include: { _count: { select: { documents: true } } },
    orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
  });
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);

  const unit = await prisma.unit.findFirst({
    where: { id, tenantId: user.tenantId },
    include: {
      building: { include: { property: true } },
      leases: {
        orderBy: { startDate: "desc" },
        include: { renters: { include: { person: true } } },
      },
      meters: {
        orderBy: { createdAt: "asc" },
        include: { readings: { orderBy: { date: "desc" } }, replaces: { select: { serialNo: true } }, replacedBy: { select: { serialNo: true } } },
      },
    },
  });

  if (!unit) notFound();
  const meters = unit.meters.filter((m) => meterFilter === "all" || (meterFilter === "removed") === !!m.removedAt);

  const [persons, unitDefs, leaseDefs] = await Promise.all([
    prisma.person.findMany({
      where: { tenantId: user.tenantId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.customFieldDef.findMany({
      where: { tenantId: user.tenantId, entity: "UNIT" },
      orderBy: { createdAt: "asc" },
      select: { key: true, label: true },
    }),
    prisma.customFieldDef.findMany({
      where: { tenantId: user.tenantId, entity: "LEASE" },
      orderBy: { createdAt: "asc" },
      select: { key: true, label: true },
    }),
  ]);
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` }));
  const unitCustom = (unit.custom as Record<string, string>) ?? {};

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Button
          variant="ghost"
          size="sm"
          render={<Link href={`/properties/${unit.building.propertyId}`} />}
        >
          <ArrowLeft className="size-4" />
          {unit.building.property.name}
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">{unit.label}</h1>
        <div className="flex flex-wrap gap-2 pt-1 text-sm text-muted-foreground">
          <Badge variant="outline">{t(`unitType.${unit.type}`)}</Badge>
          <span>
            {String(unit.area)} m²
            {unit.rooms ? ` · ${String(unit.rooms)} ${t("fields.rooms")}` : ""}
            {unit.mea != null ? ` · MEA ${decimal(unit.mea, locale)}` : ""}
          </span>
        </div>
      </div>

      {unitDefs.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("customFields.title")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {unitDefs.map((d) => (
              <div key={d.key} className="flex justify-between text-sm">
                <span className="text-muted-foreground">{d.label}</span>
                <span>{unitCustom[d.key] || t("common.none")}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Mietverhältnisse */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileSignature className="size-4" />
            {t("leases.title")}
          </CardTitle>
          <LeaseDialog presetUnitId={unit.id} persons={personOpts} customDefs={leaseDefs} triggerLabel={t("leases.new")} />
        </CardHeader>
        <CardContent className="space-y-2">
          {unit.leases.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("leases.empty")}</p>
          ) : (
            unit.leases.map((l) => (
              <Link
                key={l.id}
                href={`/leases/${l.id}`}
                className="flex items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-muted"
              >
                <span className="font-medium">
                  {l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ") ||
                    t("common.none")}
                </span>
                <span className="text-muted-foreground">
                  {money(Number(l.rentCold), locale, currency)} · {date(l.startDate, df)}
                  {l.endDate ? ` – ${date(l.endDate, df)}` : ""}
                </span>
              </Link>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Gauge className="size-4" />
            {t("unitDetail.meters")}
          </CardTitle>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {unit.meters.some((m) => m.removedAt) && (["active", "removed", "all"] as const).map((k) => (
              <Button key={k} size="sm" variant={k === meterFilter ? "default" : "outline"} aria-current={k === meterFilter} render={<Link href={`/units/${unit.id}${k === "active" ? "" : `?meters=${k}`}`} scroll={false} />}>
                {t(`meters.filter.${k}`)}
              </Button>
            ))}
            {roleAllows(user.role, WRITE_ROLES) && meters.length > 0 && (
              <Button size="sm" variant="outline" render={<a href={`/api/unit-file/${unit.id}/meters?status=${meterFilter}&locale=${locale}`} target="_blank" rel="noopener noreferrer" />} data-testid="meters-pdf">
                <FileText className="size-4" /> {t("meters.pdf")}
              </Button>
            )}
            <MeterDialog unitId={unit.id} />
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {meters.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t(unit.meters.length ? "meters.empty" : "unitDetail.noMeters")}</p>
          ) : (
            meters.map((m) => (
              <div key={m.id} className="rounded-lg border">
                <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{t(`meterType.${m.type}`)}</Badge>
                    <span className="text-sm font-medium">{m.serialNo}</span>
                    {m.location && <span className="text-sm text-muted-foreground">{m.location}</span>}
                    {m.tags.map((tag) => (<Badge key={tag} variant="outline">{tag}</Badge>))}
                    {m.radioId && <span className="text-xs text-muted-foreground">{t("meters.radioId")}: {m.radioId}</span>}
                    {!m.removedAt && <CalibrationBadge until={m.calibratedUntil} />}
                    {/* Zählerwechsel (#141) */}
                    {m.removedAt && (
                      <Badge variant="outline">
                        {t("unitDetail.removedOn", { date: date(m.removedAt, df) })}
                        {m.replacedBy ? ` → ${m.replacedBy.serialNo}` : ""}
                      </Badge>
                    )}
                    {m.replaces && (
                      <span className="text-xs text-muted-foreground">
                        {t("unitDetail.replaces", { serialNo: m.replaces.serialNo, date: m.installedAt ? date(m.installedAt, df) : "" })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {!m.removedAt && <MeterExchangeDialog meterId={m.id} />}
                    <ReadingDialog meterId={m.id} meter={m} />
                    <MeterDialog meter={m} />
                    <DeleteButton action={deleteMeter} id={m.id} />
                  </div>
                </div>
                {m.readings.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-muted-foreground">
                    {t("unitDetail.noReadings")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("fields.date")}</TableHead>
                        <TableHead className="text-right">{t("fields.value")}</TableHead>
                        <TableHead>{t("meters.reason")}</TableHead>
                        <TableHead className="w-16 text-right">{t("common.actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {m.readings.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell>{date(r.date, df)}</TableCell>
                          <TableCell className="text-right">{String(r.value)}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {[r.reason ? t(`readingReason.${r.reason}`) : "", r.note ?? ""].filter(Boolean).join(" · ")}
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-end">
                              <DeleteButton action={deleteReading} id={r.id} />
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Wohnungsakte (Issue 07) */}
      <UnitFile unitId={unit.id} tenantId={user.tenantId} canWrite={roleAllows(user.role, WRITE_ROLES)} fmt={{ locale, currency, df }} />

      {/* Notizen (#89) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("notes.title")}</CardTitle>
          {roleAllows(user.role, WRITE_ROLES) && <NoteDialog preset={{ unitId: id }} />}
        </CardHeader>
        <CardContent>
          <NoteCards
            canWrite={roleAllows(user.role, WRITE_ROLES)}
            notes={notes.map((n) => ({ ...n, documentCount: n._count.documents }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
