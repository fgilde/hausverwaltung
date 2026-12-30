import { getTranslations, getLocale } from "next-intl/server";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { money, decimal } from "@/lib/format";
import { rentColdAt } from "@/lib/rent-components";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvMoney, csvNumber, unitSortKey } from "@/lib/data-table";
import { UnitDialog } from "@/components/entity-dialogs";
import { LeaseDialog } from "@/components/lease-dialogs";
import { ImportDialog } from "@/components/import-dialog";
import { DeleteButton } from "@/components/delete-button";
import { deleteUnit } from "@/server/actions/objects";

export default async function UnitsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);

  const [units, customDefs, leaseDefs, persons, properties] = await Promise.all([
    prisma.unit.findMany({
      where: { tenantId: user.tenantId },
      include: {
        building: { include: { property: true } },
        leases: {
          select: {
            startDate: true,
            endDate: true,
            rentCold: true,
            adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
            renters: { include: { person: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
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
    prisma.person.findMany({
      where: { tenantId: user.tenantId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    }),
    prisma.property.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, buildings: { select: { id: true, name: true }, orderBy: { createdAt: "asc" } } },
    }),
  ]);
  // Auswahl für „Neue Einheit“: jedes Gebäude; Objekte ohne Gebäude bekommen beim Anlegen das Standardgebäude.
  const buildingOpts = properties.flatMap((p) =>
    p.buildings.length
      ? p.buildings.map((b) => ({ value: b.id, label: `${p.name} · ${b.name}` }))
      : [{ value: `property:${p.id}`, label: `${p.name} · ${t("buildings.defaultName")}` }],
  );
  const importPresets = (
    await prisma.importPreset.findMany({ where: { tenantId: user.tenantId, entity: "unit" }, orderBy: { createdAt: "asc" } })
  ).map((p) => ({ id: p.id, name: p.name, mapping: p.mapping as Record<string, number> }));

  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() }));
  const now = new Date();
  type LeaseRow = {
    startDate: Date;
    endDate: Date | null;
    rentCold: unknown;
    adjustments: Parameters<typeof rentColdAt>[1];
    renters: { person: { firstName: string; lastName: string } }[];
  };
  const activeLease = (leases: LeaseRow[]) =>
    leases.find((l) => l.startDate <= now && (!l.endDate || l.endDate >= now));
  const occupied = (leases: LeaseRow[]) => !!activeLease(leases);
  const tenantNames = (leases: LeaseRow[]) => {
    const l = activeLease(leases);
    return l ? l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ") : "";
  };
  // Aktuelle Kaltmiete inkl. fälliger Staffel-/Index-/Zustimmungsanpassungen, und je m² Wohnfläche.
  const currentRent = (leases: LeaseRow[]) => {
    const l = activeLease(leases);
    return l ? rentColdAt(l.rentCold, l.adjustments, now) : null;
  };
  const perSqm = (rent: number | null, area: unknown) => (rent != null && Number(area) > 0 ? rent / Number(area) : null);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("units.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("units.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" render={<a href="/api/export/units" />}>
            {t("common.exportCsv")}
          </Button>
          <ImportDialog entity="unit" presets={importPresets} />
          {buildingOpts.length > 0 && <UnitDialog buildings={buildingOpts} customDefs={customDefs} />}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {units.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("units.empty")}</p>
          ) : (
            <DataTable csvName={t("units.title")} csvColumns={[t("units.property"), t("units.building"), t("fields.label"), t("fields.type"), t("fields.area"), t("units.status"), t("units.tenant"), t("units.rentCold"), t("units.rentPerSqm")]} defaultSort="unit:asc" filters={[{ col: "property", label: t("units.property"), options: properties.map((x) => ({ value: x.id, label: x.name })) }, { col: "type", label: t("fields.type"), options: [...new Set(units.map((u) => u.type))].map((k) => ({ value: k, label: t(`unitType.${k}`) })) }, { col: "status", label: t("units.status"), options: [{ value: "occupied", label: t("units.occupied") }, { value: "vacant", label: t("units.vacant") }] }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="unit">{t("fields.label")}</SortHead>
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="property">{t("units.property")}</SortHead>
                  <SortHead col="building">{t("units.building")}</SortHead>
                  <SortHead col="area" firstDir="desc" className="text-right">{t("fields.area")}</SortHead>
                  <SortHead col="status">{t("units.status")}</SortHead>
                  <SortHead col="tenant">{t("units.tenant")}</SortHead>
                  <SortHead col="rent" firstDir="desc" className="text-right">{t("units.rentCold")}</SortHead>
                  <SortHead col="sqm" firstDir="desc" className="text-right">{t("units.rentPerSqm")}</SortHead>
                  <SortHead csv={false} className="w-24 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={10}>
                {units.map((u) => {
                  const rent = currentRent(u.leases);
                  const sqm = perSqm(rent, u.area);
                  return (
                  <DataRow key={u.id} sort={{ unit: unitSortKey(`${u.building.property.name} ${u.building.name}`, u.label), type: t(`unitType.${u.type}`), property: unitSortKey(u.building.property.name, u.label), building: unitSortKey(`${u.building.name}`, u.label), area: Number(u.area), status: occupied(u.leases) ? 0 : 1, tenant: tenantNames(u.leases) || null, rent, sqm }} search={`${u.label} ${u.building.property.name} ${u.building.name} ${t(`unitType.${u.type}`)} ${tenantNames(u.leases)}`} filter={{ property: u.building.property.id, type: u.type, status: occupied(u.leases) ? "occupied" : "vacant" }}
                    csv={[
                      u.building.property.name, u.building.name, u.label, t(`unitType.${u.type}`), csvNumber(Number(u.area), locale),
                      t(occupied(u.leases) ? "units.occupied" : "units.vacant"), tenantNames(u.leases), csvMoney(rent, locale), csvMoney(sqm, locale),
                    ]}>
                    <TableCell className="font-medium">
                      <Link href={`/units/${u.id}`} className="hover:underline">
                        {u.label}
                      </Link>
                    </TableCell>
                    <TableCell>{t(`unitType.${u.type}`)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {u.building.property.name}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{u.building.name}</TableCell>
                    <TableCell className="text-right">{decimal(Number(u.area), locale)}</TableCell>
                    <TableCell>
                      {occupied(u.leases) ? (
                        <Badge variant="secondary">{t("units.occupied")}</Badge>
                      ) : (
                        <Badge variant="outline">{t("units.vacant")}</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {tenantNames(u.leases) || <span className="text-xs">{t("common.none")}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{rent != null ? money(rent, locale, currency) : <span className="text-muted-foreground">–</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{sqm != null ? money(sqm, locale, currency) : <span className="text-muted-foreground">–</span>}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {!occupied(u.leases) && (
                          <LeaseDialog
                            presetUnitId={u.id}
                            persons={personOpts}
                            customDefs={leaseDefs}
                            triggerLabel={t("units.assignTenant")}
                          />
                        )}
                        <UnitDialog
                          buildingId={u.buildingId}
                          customDefs={customDefs}
                          unit={{
                            id: u.id,
                            label: u.label,
                            type: u.type,
                            area: String(u.area),
                            rooms: u.rooms ? String(u.rooms) : undefined,
                            heatingArea: u.heatingArea != null ? String(u.heatingArea) : undefined,
                            mea: u.mea != null ? String(u.mea) : undefined,
                            excludeFromOccupancy: u.excludeFromOccupancy,
                            wohnlage: u.wohnlage,
                            rentIndexAdjust: u.rentIndexAdjust != null ? String(u.rentIndexAdjust) : undefined,
                            rentIndexNote: u.rentIndexNote,
                            custom: (u.custom as Record<string, string>) ?? {},
                          }}
                        />
                        <DeleteButton action={deleteUnit} id={u.id} />
                      </div>
                    </TableCell>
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
