import { getLocale, getTranslations } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { PersonDialog } from "@/components/entity-dialogs";
import { ImportDialog } from "@/components/import-dialog";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { getDateLocale } from "@/lib/date-locale";
import { extraColumns, customColumns } from "@/components/extra-columns";
import { DeleteButton } from "@/components/delete-button";
import { deletePerson } from "@/server/actions/persons";
import { PhoneLink } from "@/components/phone-link";
import { unitSortKey } from "@/lib/data-table";

const GROUPS = ["MIETER", "EIGENTUEMER", "INTERESSENT", "HANDWERKER", "MAKLER", "BANK", "SONSTIGE"] as const;
const TENANT_STATUS = ["active", "ended"] as const;
// Ohne Filter in der Adresse öffnet die Liste mit den aktiven Mietern, die meistgesuchte Gruppe;
// "Alle" steht jeweils am Ende und ist ausdrücklich als type=ALL bzw. status=all verlinkt.
const ALL_GROUPS = "ALL";
const ALL_STATUS = "all";

export default async function PersonsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string; propertyId?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);
  const type = sp.type ?? "MIETER";
  const active = GROUPS.includes(type as (typeof GROUPS)[number]) ? type : undefined;
  // Mieter nach Mietverhältnis: aktiv = läuft heute; beendet = hatte eines, aber kein laufendes oder künftiges.
  const status = active === "MIETER" ? TENANT_STATUS.find((s) => s === (sp.status ?? "active")) : undefined;
  const now = new Date();
  const notEnded = { OR: [{ endDate: null }, { endDate: { gte: now } }] };
  const statusWhere =
    status === "active"
      ? { renters: { some: { lease: { startDate: { lte: now }, ...notEnded } } } }
      : status === "ended"
        ? { renters: { some: {}, none: { lease: notEnded } } }
        : {};
  // Objektfilter (#158): Mieter, Eigentümer und Vermieter (Objekt-Eigentümer) des Objekts
  const propertyId = sp.propertyId || undefined;
  const inProperty = { unit: { building: { propertyId } } };
  const propertyWhere = propertyId
    ? { OR: [{ renters: { some: { lease: inProperty } } }, { owners: { some: inProperty } }, { landlordOf: { some: { id: propertyId } } }] }
    : {};
  const keep = propertyId ? { propertyId } : {};
  const unitSelect = {
    select: { id: true, label: true, building: { select: { property: { select: { id: true, name: true } } } } },
  } as const;

  const [persons, customDefs, properties] = await Promise.all([
    prisma.person.findMany({
      where: { tenantId: user.tenantId, ...(active ? { type: active as (typeof GROUPS)[number] } : {}), ...statusWhere, ...propertyWhere },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      include: {
        renters: {
          select: { lease: { select: { endDate: true, unit: unitSelect } } },
          orderBy: { lease: { startDate: "desc" } },
        },
        owners: { select: { unit: unitSelect } },
        landlordOf: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      },
    }),
    prisma.customFieldDef.findMany({
      where: { tenantId: user.tenantId, entity: "PERSON" },
      orderBy: { createdAt: "asc" },
      select: { key: true, label: true },
    }),
    prisma.property.findMany({ where: { tenantId: user.tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const importPresets = (
    await prisma.importPreset.findMany({ where: { tenantId: user.tenantId, entity: "person" }, orderBy: { createdAt: "asc" } })
  ).map((p) => ({ id: p.id, name: p.name, mapping: p.mapping as Record<string, number> }));

  // Objekt und Einheit je Person: gemietete Einheiten (beendete nur, wenn kein Vertrag mehr läuft),
  // eigene Einheiten und Objekte als Vermieter ohne dort schon genannte Einheit.
  const placesOf = (p: (typeof persons)[number]) => {
    const leases = p.renters.map((r) => r.lease);
    const current = leases.filter((l) => !l.endDate || l.endDate >= now);
    const ended = current.length === 0;
    const units = new Map([
      ...(ended ? leases : current).map((l) => [l.unit.id, { unit: l.unit, ended }] as const),
      ...p.owners.map((o) => [o.unit.id, { unit: o.unit, ended: false }] as const),
    ]);
    const places = [...units.values()].map(({ unit, ended }) => ({ property: unit.building.property, unit, ended }));
    const listed = new Set(places.map((x) => x.property.id));
    return [
      ...places,
      ...p.landlordOf.filter((x) => !listed.has(x.id)).map((property) => ({ property, unit: null, ended: false })),
    ];
  };

  // Zusatzspalten, über die Spaltenauswahl einblendbar
  const more = extraColumns<(typeof persons)[number]>([
    { col: "address", label: t("persons.address"), kind: "text", value: (p) => p.address },
    { col: "iban", label: t("fields.iban"), kind: "text", value: (p) => p.iban },
    { col: "holder", label: t("fields.accountHolder"), kind: "text", value: (p) => p.accountHolder },
    { col: "note", label: t("fields.note"), kind: "text", value: (p) => p.note },
    ...customColumns<(typeof persons)[number]>(customDefs),
  ], { locale, currency, df });

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("persons.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("persons.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" render={<a href="/api/export/persons" />}>
            {t("common.exportCsv")}
          </Button>
          <ImportDialog entity="person" presets={importPresets} />
          <PersonDialog customDefs={customDefs} />
        </div>
      </div>

      {/* Adressbuch-Gruppenfilter */}
      <div className="flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <Button
            key={g}
            size="sm"
            variant={active === g ? "default" : "outline"}
            render={<Link href={{ pathname: "/persons", query: { type: g, ...keep } }} />}
          >
            {t(`personType.${g}`)}
          </Button>
        ))}
        <Button
          size="sm"
          variant={!active ? "default" : "outline"}
          render={<Link href={{ pathname: "/persons", query: { type: ALL_GROUPS, ...keep } }} />}
        >
          {t("persons.allGroups")}
        </Button>
        {/* Objektfilter (#158), behält Gruppe und Mieterstatus */}
        {properties.length > 0 && (
          <form className="ml-auto flex items-center gap-2">
            <input type="hidden" name="type" value={active ?? ALL_GROUPS} />
            {active === "MIETER" && <input type="hidden" name="status" value={status ?? ALL_STATUS} />}
            <select
              name="propertyId"
              defaultValue={propertyId ?? ""}
              aria-label={t("units.property")}
              className="flex h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
            >
              <option value="">{t("units.property")}: {t("common.all")}</option>
              {properties.map((x) => (<option key={x.id} value={x.id}>{x.name}</option>))}
            </select>
            <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
          </form>
        )}
      </div>

      {/* Mieter: aktive, beendete oder alle Mietverhältnisse */}
      {active === "MIETER" && (
        <div className="flex flex-wrap gap-2">
          {[...TENANT_STATUS, undefined].map((s) => (
            <Button
              key={s ?? ALL_STATUS}
              size="sm"
              variant={status === s ? "secondary" : "ghost"}
              aria-current={status === s ? "true" : undefined}
              render={<Link href={{ pathname: "/persons", query: { type: "MIETER", status: s ?? ALL_STATUS, ...keep } }} />}
            >
              {s ? t(`leases.${s}`) : t("persons.allGroups")}
            </Button>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {persons.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("persons.empty")}</p>
          ) : (
            <DataTable name="persons" off={more.off} csvName={t("persons.title")} defaultSort="name:asc">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead fixed col="name">{t("fields.lastName")}</SortHead>
                  <SortHead col="first">{t("fields.firstName")}</SortHead>
                  <SortHead col="group">{t("persons.group")}</SortHead>
                  <SortHead col="place">{t("units.property")} / {t("leases.unit")}</SortHead>
                  <SortHead col="email">{t("fields.email")}</SortHead>
                  <SortHead name="phone">{t("fields.phone")}</SortHead>
                  {more.heads}
                  <SortHead className="w-24 text-right" csv={false}>{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7 + more.off.length}>
                {persons.map((p) => {
                  const places = placesOf(p);
                  const placeText = places.map((x) => `${x.property.name}${x.unit ? ` · ${x.unit.label}` : ""}`).join(", ");
                  return (
                  <DataRow
                    key={p.id}
                    sort={{
                      name: `${p.lastName} ${p.firstName}`,
                      first: `${p.firstName} ${p.lastName}`,
                      group: t(`personType.${p.type}`),
                      place: places[0] ? unitSortKey(places[0].property.name, places[0].unit?.label ?? "") : null,
                      email: p.email,
                      ...more.sort(p),
                    }}
                    search={`${p.lastName} ${p.firstName} ${t(`personType.${p.type}`)} ${placeText} ${p.email ?? ""} ${p.phone ?? ""} ${p.iban ?? ""}`}
                  >
                    <TableCell className="font-medium">
                      <Link href={`/persons/${p.id}`} className="hover:underline">
                        {p.lastName}
                      </Link>
                    </TableCell>
                    <TableCell col="first">{p.firstName}</TableCell>
                    <TableCell col="group">
                      <Badge variant="outline">{t(`personType.${p.type}`)}</Badge>
                    </TableCell>
                    <TableCell col="place" className="min-w-48 whitespace-normal">
                      {places.length === 0 && <span className="text-muted-foreground">{t("common.none")}</span>}
                      {places.map(({ property, unit, ended }) => (
                        <div key={unit?.id ?? property.id} className={ended ? "text-muted-foreground" : undefined}>
                          <Link href={`/properties/${property.id}`} className="hover:underline">{property.name}</Link>
                          {unit && <> · <Link href={`/units/${unit.id}`} className="hover:underline">{unit.label}</Link></>}
                          {ended && ` (${t("leases.ended")})`}
                        </div>
                      ))}
                    </TableCell>
                    <TableCell col="email" className="text-muted-foreground">
                      {p.email ? (
                        <Link href={{ pathname: "/communication", query: { to: p.email } }} className="hover:underline">{p.email}</Link>
                      ) : (
                        t("common.none")
                      )}
                    </TableCell>
                    <TableCell col="phone" className="text-muted-foreground">
                      {p.phone ? <PhoneLink phone={p.phone} /> : t("common.none")}
                    </TableCell>
                    {more.cells(p)}
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <PersonDialog
                          customDefs={customDefs}
                          person={{
                            id: p.id,
                            firstName: p.firstName,
                            lastName: p.lastName,
                            salutation: p.salutation,
                            email: p.email,
                            phone: p.phone,
                            type: p.type,
                            note: p.note,
                            iban: p.iban,
                            accountHolder: p.accountHolder,
                            address: p.address,
                            custom: (p.custom as Record<string, string>) ?? {},
                          }}
                        />
                        <DeleteButton action={deletePerson} id={p.id} />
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
