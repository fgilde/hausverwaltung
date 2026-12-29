import { getTranslations } from "next-intl/server";
import { Camera, Download, FileText, Hammer, Megaphone, MessageSquare, Paperclip, Pencil, Plus, Star, TrendingUp } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import {
  FEATURES,
  FEATURE_GROUPS,
  PROPERTY_FEATURE_GROUPS,
  MEASURE_KINDS,
  MEASURE_TAX,
  energyCertStatus,
  measureTotal,
  spreadPerYear,
  timeline,
  withHouseFeatures,
  buildingFeatures,
  type Features,
} from "@/lib/unit-file";
import { LOCATIONS } from "@/lib/rent-index";
import { loadUnitDossier } from "@/server/unit-dossier";
import { listingFor } from "@/server/unit-dossier-export";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CrudDialog } from "@/components/crud-dialog";
import {
  TextField,
  SelectField,
  TextAreaField,
} from "@/components/form-fields";
import { HouseStatusCard } from "@/components/house-status";
import { LandRegisterCard } from "@/components/land-register";
import { DeleteButton } from "@/components/delete-button";
import {
  addMeasureComment,
  addMeasureCost,
  addMeasureFiles,
  deleteMeasure,
  deleteMeasureComment,
  deleteMeasureCost,
  deletePhoto,
  saveFeatures,
  saveListingText,
  saveMeasure,
  updatePhoto,
  uploadUnitPhotos,
} from "@/server/actions/unit-file";

const iso = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : undefined;
type Fmt = { locale: string; currency: string; df: string };
/** Akte einer Einheit (Wohnungsakte) oder des ganzen Hauses (Hausakte; mit buildingId nur dieses Gebäudes). */
type Scope = { unitId: string } | { propertyId: string; buildingId?: string };
const ScopeInput = ({ scope, noBuilding }: { scope: Scope; noBuilding?: boolean }) =>
  "unitId" in scope ? (
    <input type="hidden" name="unitId" value={scope.unitId} />
  ) : (
    <>
      <input type="hidden" name="propertyId" value={scope.propertyId} />
      {scope.buildingId && !noBuilding && <input type="hidden" name="buildingId" value={scope.buildingId} />}
    </>
  );
type FileProps = { tenantId: string; canWrite: boolean; fmt: Fmt };

/** Wohnungsakte (Issue 07) auf der Einheitenseite. */
export function UnitFile({ unitId, ...rest }: FileProps & { unitId: string }) {
  return <AssetFile scope={{ unitId }} {...rest} />;
}

/** Hausakte auf der Objektseite: Gebäude, Energieausweis, Wohnlage und alle Maßnahmen im Haus; mit buildingId nur dieses Hauses. */
export function PropertyFile({ propertyId, buildingId, ...rest }: FileProps & { propertyId: string; buildingId?: string }) {
  return <AssetFile scope={buildingId ? { propertyId, buildingId } : { propertyId }} {...rest} />;
}

/** Häuser eines Objekts (nur bei mehreren) für die Auswahl in der Maßnahme; Anzeige „nur {Haus}“. */
const houseOptions = (buildings: { id: string; name: string }[]) =>
  buildings.length > 1 ? buildings.map((b) => ({ value: b.id, label: b.name })) : [];

async function AssetFile({ scope, tenantId, canWrite, fmt }: FileProps & { scope: Scope }) {
  const isUnit = "unitId" in scope;
  const [unit, property] = await Promise.all([
    isUnit
      ? prisma.unit.findFirst({
          where: { id: scope.unitId, tenantId },
          select: {
            features: true,
            leases: { select: { id: true } },
            building: { select: { features: true, property: { select: { features: true } } } },
          },
        })
      : null,
    isUnit
      ? null
      : prisma.property.findFirst({
          where: { id: scope.propertyId, tenantId },
          select: { features: true, wohnlage: true, buildings: { select: { id: true, name: true, features: true }, orderBy: { createdAt: "asc" } } },
        }),
  ]);
  if (isUnit ? !unit : !property) return null;
  const buildingId = !isUnit ? scope.buildingId : undefined;
  const building = buildingId ? property?.buildings.find((b) => b.id === buildingId) : undefined;
  if (buildingId && !building) return null;
  const own = (scope: "unit" | "property") =>
    ((scope === "unit" ? unit?.features : property?.features) as Features) ?? {};
  // Haus einer Wohnung bzw. gewähltes Gebäude: eigene Angaben, sonst die des Objekts
  const houseOf = (b: { features: unknown }, p: { features: unknown }) =>
    buildingFeatures((b.features as Features) ?? {}, (p.features as Features) ?? {}).features;
  const where = isUnit
    ? { unitId: scope.unitId }
    : buildingId
      ? { propertyId: scope.propertyId, OR: [{ buildingId }, { unit: { buildingId } }] }
      : { propertyId: scope.propertyId };
  // Fotos, Grundrisse, Dokumente am Haus: mit Gebäude nur die dieses Hauses
  const houseDocs = buildingId ? { unitId: null, buildingId } : { unitId: null };
  const [measures, photos, plans, contractors, tickets, payments] =
    await Promise.all([
      prisma.unitMeasure.findMany({
        where: { ...where, tenantId },
        include: {
          costs: { orderBy: { date: "asc" } },
          comments: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
          contractor: { select: { name: true } },
          ticket: { select: { title: true } },
          unit: { select: { id: true, label: true } },
          building: { select: { name: true } },
          documents: { select: { id: true, name: true, category: true, mime: true, photoPhase: true }, orderBy: { createdAt: "asc" } },
        },
        orderBy: { startDate: "desc" },
      }),
      prisma.document.findMany({
        where: isUnit ? { ...where, tenantId, category: "FOTO" } : { propertyId: scope.propertyId, ...houseDocs, tenantId, category: "FOTO" },
        orderBy: [{ coverPhoto: "desc" }, { createdAt: "asc" }],
      }),
      prisma.document.findMany({
        where: isUnit ? { ...where, tenantId, category: "GRUNDRISS" } : { propertyId: scope.propertyId, ...houseDocs, tenantId, category: "GRUNDRISS" },
        orderBy: { createdAt: "desc" },
      }),
      prisma.contractor.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
        select: { id: true, name: true, trade: true },
      }),
      prisma.ticket.findMany({
        where: { tenantId, ...where },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, title: true },
      }),
      prisma.payment.findMany({
        where: {
          tenantId,
          direction: "AUSGANG",
          measureCosts: { none: {} },
          splits: { none: {} },
        },
        orderBy: { date: "desc" },
        take: 200,
        select: {
          id: true,
          date: true,
          amount: true,
          counterparty: true,
          reference: true,
        },
      }),
    ]);
  const leaseIds = unit?.leases.map((l) => l.id) ?? [];
  const documents = await prisma.document.findMany({
    where: {
      tenantId,
      category: { notIn: ["FOTO", "GRUNDRISS"] },
      OR: isUnit
        ? [{ unitId: scope.unitId }, { leaseId: { in: leaseIds } }, { measure: { unitId: scope.unitId } }]
        : [
            { propertyId: scope.propertyId, ...houseDocs, leaseId: null },
            { measure: { propertyId: scope.propertyId, unitId: null, ...(buildingId ? { buildingId } : {}) } },
          ],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, category: true, createdAt: true },
  });
  const t = await getTranslations();
  const m = (x: number) => money(x, fmt.locale, fmt.currency);
  const payOpts = payments.map((p) => ({
    value: p.id,
    label: `${date(p.date, fmt.df)} · ${m(Number(p.amount))} · ${(p.counterparty || p.reference || "").slice(0, 50)}`,
  }));
  const ctx = {
    contractors: contractors.map((c) => ({
      value: c.id,
      label: `${c.name} (${c.trade})`,
    })),
    tickets: tickets.map((x) => ({ value: x.id, label: x.title })),
    buildings: houseOptions(property?.buildings ?? []),
  };

  const unitId = "unitId" in scope ? scope.unitId : null;
  const dossier = unitId && canWrite ? await loadUnitDossier(tenantId, unitId) : null;
  const listing = dossier ? await listingFor(dossier, fmt.currency) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">
          {isUnit ? t("unitFile.title") : t("unitFile.houseTitle")}
          {building && <span className="ml-2 text-sm font-normal text-muted-foreground">{building.name}</span>}
        </h2>
        {dossier && (
          <Button
            variant="outline"
            size="sm"
            data-testid="unit-file-pdf"
            render={<a href={`/api/unit-file/${unitId}/pdf?locale=${fmt.locale}`} />}
          >
            <Download className="size-4" />
            {t("unitDossier.pdf")}
          </Button>
        )}
      </div>
      {isUnit ? (
        <FeaturesCard
          scope={scope}
          own={own("unit")}
          {...withHouseFeatures(own("unit"), houseOf(unit!.building, unit!.building.property))}
          groups={FEATURE_GROUPS}
          canWrite={canWrite}
          df={fmt.df}
        />
      ) : building ? (
        <FeaturesCard
          scope={scope}
          own={(building.features as Features) ?? {}}
          {...buildingFeatures((building.features as Features) ?? {}, own("property"))}
          groups={PROPERTY_FEATURE_GROUPS}
          canWrite={canWrite}
          df={fmt.df}
        />
      ) : (
        <FeaturesCard
          scope={scope}
          own={own("property")}
          features={own("property")}
          inherited={[]}
          groups={PROPERTY_FEATURE_GROUPS}
          wohnlage={property!.wohnlage}
          canWrite={canWrite}
          df={fmt.df}
        />
      )}
      {!isUnit && !building && <LandRegisterCard propertyId={scope.propertyId} tenantId={tenantId} canWrite={canWrite} fmt={fmt} />}
      {dossier && <EconomicsCard e={dossier.economics} m={m} />}
      {dossier && listing && (
        <ListingCard unitId={dossier.unit.id} text={listing.text} edited={dossier.listingText != null} />
      )}
      <HouseStatusCard measures={measures} house={!isUnit} df={fmt.df} />
      <MeasuresCard
        scope={scope}
        measures={measures}
        canWrite={canWrite}
        fmt={fmt}
        payOpts={payOpts}
        ctx={ctx}
      />
      <PhotosCard
        scope={scope}
        photos={photos}
        plans={plans}
        measures={measures.filter((x) => isUnit || !x.unitId).map((x) => ({ value: x.id, label: x.title }))}
        canWrite={canWrite}
        df={fmt.df}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="size-4" />
            {t("unitFile.documents")}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {documents.length === 0 ? (
            <p className="text-muted-foreground">{t("unitFile.noDocuments")}</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {[...new Set(documents.map((d) => d.category))].map((cat) => (
                <div key={cat}>
                  <h3 className="mb-1 font-medium">
                    {t(`documentCategory.${cat}`)}
                  </h3>
                  <ul className="space-y-0.5">
                    {documents
                      .filter((d) => d.category === cat)
                      .map((d) => (
                        <li key={d.id} className="flex gap-2">
                          <span className="w-12 shrink-0 text-muted-foreground">
                            {d.createdAt.getUTCFullYear()}
                          </span>
                          <a
                            href={`/api/documents/${d.id}?inline=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate hover:underline"
                          >
                            {d.name}
                          </a>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

async function FeaturesCard({
  scope,
  own,
  features,
  inherited,
  groups,
  wohnlage,
  canWrite,
  df,
}: {
  scope: Scope;
  /** eigene Angaben (Vorbelegung im Dialog) */
  own: Features;
  /** angezeigte Angaben, bei Einheiten inklusive der vom Haus vererbten */
  features: Features;
  inherited: string[];
  groups: readonly string[];
  /** nur Hausakte */
  wohnlage?: string | null;
  canWrite: boolean;
  df: string;
}) {
  const t = await getTranslations();
  const show = (k: string, v: string | number | boolean) => {
    const def = FEATURES.find((f) => f.key === k)!;
    if (def.type === "bool") return v ? t("unitFile.yes") : t("unitFile.no");
    if (def.type === "select") return t(`unitFile.opt.${k}.${v}`);
    if (def.type === "date") return date(String(v), df);
    if (k === "energyValue") return `${String(v).replace(".", ",")} kWh/(m²·a)`;
    return String(v);
  };
  const cert = energyCertStatus(features, new Date());
  const empty = !Object.keys(features).length && !wohnlage;
  const house = "propertyId" in scope;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{t("unitFile.features")}</CardTitle>
        {canWrite && (
          <CrudDialog
            trigger={
              <Button size="sm" variant="outline">
                <Pencil className="size-4" />
                {t("common.edit")}
              </Button>
            }
            title={t("unitFile.features")}
            action={saveFeatures}
            submitLabel={t("common.save")}
          >
            <ScopeInput scope={scope} />
            {house && (
              <SelectField
                name="wohnlage"
                label={t("rentIndex.location")}
                defaultValue={wohnlage ?? ""}
                options={[{ value: "", label: t("common.none") }, ...LOCATIONS.map((l) => ({ value: l, label: t(`rentIndex.loc.${l}`) }))]}
              />
            )}
            {groups.map((g) => (
              <fieldset key={g} className="space-y-2 rounded-lg border p-2">
                <legend className="px-1 text-sm font-medium">
                  {t(`unitFile.group.${g}`)}
                </legend>
                <div className="grid grid-cols-2 gap-3">
                  {FEATURES.filter((f) => f.group === g).map((f) => {
                    const v = own[f.key];
                    const label = t(`unitFile.feature.${f.key}`);
                    if (f.type === "bool")
                      return (
                        <SelectField
                          key={f.key}
                          name={`f.${f.key}`}
                          label={label}
                          defaultValue={
                            v === true ? "1" : v === false ? "0" : ""
                          }
                          options={[
                            { value: "", label: "–" },
                            { value: "1", label: t("unitFile.yes") },
                            { value: "0", label: t("unitFile.no") },
                          ]}
                        />
                      );
                    if (f.type === "select")
                      return (
                        <SelectField
                          key={f.key}
                          name={`f.${f.key}`}
                          label={label}
                          defaultValue={v != null ? String(v) : ""}
                          options={[
                            { value: "", label: "–" },
                            ...f.options!.map((o) => ({
                              value: o,
                              label: t(`unitFile.opt.${f.key}.${o}`),
                            })),
                          ]}
                        />
                      );
                    return (
                      <TextField
                        key={f.key}
                        name={`f.${f.key}`}
                        label={label}
                        type={
                          f.type === "date"
                            ? "date"
                            : f.type === "text"
                              ? "text"
                              : "number"
                        }
                        step={f.type === "number" ? "0.1" : undefined}
                        required={false}
                        defaultValue={v != null ? String(v) : undefined}
                      />
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </CrudDialog>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {empty ? (
          <p className="text-muted-foreground">{t("unitFile.noFeatures")}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {house && wohnlage && (
              <div>
                <h3 className="mb-1 font-medium">{t("rentIndex.location")}</h3>
                <p>{t(`rentIndex.loc.${wohnlage}`)}</p>
              </div>
            )}
            {groups.map((g) => {
              const items = FEATURES.filter(
                (f) => f.group === g && features[f.key] != null,
              );
              if (!items.length) return null;
              return (
                <div key={g}>
                  <h3 className="mb-1 flex items-center gap-2 font-medium">
                    {t(`unitFile.group.${g}`)}
                    {inherited.includes(g) && (
                      <Badge variant="secondary">{t("unitFile.house")}</Badge>
                    )}
                  </h3>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                    {items.map((f) => (
                      <div key={f.key} className="contents">
                        <dt className="text-muted-foreground">
                          {t(`unitFile.feature.${f.key}`)}
                        </dt>
                        <dd>{show(f.key, features[f.key])}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
          </div>
        )}
        {cert !== "OK" && groups.includes("energy") && (
          <p className="text-xs text-amber-600">{t(`unitFile.cert.${cert}`)}</p>
        )}
      </CardContent>
    </Card>
  );
}

type MeasureRow = Awaited<
  ReturnType<
    typeof prisma.unitMeasure.findMany<{
      include: {
        costs: true;
        comments: true;
        contractor: { select: { name: true } };
        ticket: { select: { title: true } };
        unit: { select: { id: true; label: true } };
        building: { select: { name: true } };
        documents: { select: { id: true; name: true; category: true; mime: true; photoPhase: true } };
      };
    }>
  >
>[number];

async function MeasuresCard({
  scope,
  measures,
  canWrite,
  fmt,
  payOpts,
  ctx,
}: {
  scope: Scope;
  measures: MeasureRow[];
  canWrite: boolean;
  fmt: Fmt;
  payOpts: { value: string; label: string }[];
  ctx: {
    contractors: { value: string; label: string }[];
    tickets: { value: string; label: string }[];
    buildings: { value: string; label: string }[];
  };
}) {
  const t = await getTranslations();
  const m = (x: number) => money(x, fmt.locale, fmt.currency);
  const tl = timeline(measures);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Hammer className="size-4" />
          {t("unitFile.measures")}
        </CardTitle>
        {canWrite && <MeasureDialog scope={scope} ctx={ctx} />}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {measures.length === 0 ? (
          <p className="text-muted-foreground">{t("unitFile.noMeasures")}</p>
        ) : (
          <>
            {/* Zeitleiste: Summe je Jahr und Art */}
            <div className="flex flex-wrap gap-2">
              {tl.map((y) => (
                <div
                  key={y.year}
                  className="rounded-lg border px-3 py-2"
                  title={Object.entries(y.byKind)
                    .map(([k, v]) => `${t(`unitFile.kind.${k}`)}: ${m(v)}`)
                    .join("\n")}
                >
                  <div className="text-xs text-muted-foreground">{y.year}</div>
                  <div className="font-medium">{m(y.total)}</div>
                  <div className="text-xs text-muted-foreground">
                    {t("unitFile.measureCount", { n: y.count })}
                  </div>
                </div>
              ))}
            </div>
            <ul className="divide-y">
              {measures.map((x) => {
                const total = measureTotal(x);
                const spread =
                  x.tax === "VERTEILT"
                    ? spreadPerYear(total, x.spreadYears)
                    : null;
                return (
                  <li key={x.id} id={`measure-${x.id}`} className="scroll-mt-20 space-y-1 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{x.title}</span>
                      {"propertyId" in scope && (
                        <Badge variant="secondary">
                          {x.unit ? x.unit.label : x.building ? x.building.name : t("unitFile.house")}
                        </Badge>
                      )}
                      <Badge variant="outline">
                        {t(`unitFile.kind.${x.kind}`)}
                      </Badge>
                      {x.component && (
                        <Badge variant="secondary">{x.component}</Badge>
                      )}
                      {x.modernization && (
                        <Badge variant="outline">
                          {t("unitFile.modernizationBadge")}
                        </Badge>
                      )}
                      <span className="ml-auto font-medium">{m(total)}</span>
                      {canWrite && (
                        <>
                          <MeasureDialog
                            scope={x.unitId ? { unitId: x.unitId } : scope}
                            ctx={ctx}
                            measure={x}
                          />
                          <DeleteButton
                            action={deleteMeasure}
                            id={x.id}
                            description={t("unitFile.deleteMeasureDesc")}
                          />
                        </>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {date(x.startDate, fmt.df)}
                      {x.endDate ? ` – ${date(x.endDate, fmt.df)}` : ""}
                      {x.contractor && (
                        <>
                          {" · "}
                          <Link href={`/contractors/${x.contractorId}`} className="hover:underline">{x.contractor.name}</Link>
                        </>
                      )}
                      {x.ticket
                        ? ` · ${t("unitFile.ticket")}: ${x.ticket.title}`
                        : ""}
                      {` · ${t(`unitFile.tax.${x.tax}`)}`}
                      {spread != null
                        ? ` (${t("unitFile.spreadInfo", { years: x.spreadYears ?? 0, amount: m(spread) })})`
                        : ""}
                    </div>
                    {x.note && <p className="text-xs">{x.note}</p>}
                    {x.documents.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 py-1 text-xs" data-testid={`files-${x.id}`}>
                        {x.documents.map((d) => (
                          <a
                            key={d.id}
                            href={`/api/documents/${d.id}?inline=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={d.name}
                            className="flex items-center gap-1 hover:underline"
                          >
                            {d.category === "FOTO" ? (
                              // eslint-disable-next-line @next/next/no-img-element -- geschützte Dokument-Route, keine Bildoptimierung
                              <img src={`/api/documents/${d.id}?inline=1`} alt={d.name} loading="lazy" className="h-16 w-20 rounded border object-cover" />
                            ) : (
                              <>
                                <FileText className="size-4" />
                                {t(`documentCategory.${d.category}`)}: {d.name}
                              </>
                            )}
                          </a>
                        ))}
                      </div>
                    )}
                    {x.comments.length > 0 && (
                      <ul className="ml-4 space-y-1 text-xs" data-testid={`comments-${x.id}`}>
                        {x.comments.map((c) => (
                          <li key={c.id} className="flex items-start gap-2">
                            <span className="w-20 shrink-0 text-muted-foreground">{date(c.date, fmt.df)}</span>
                            <span className="flex-1 whitespace-pre-line">
                              {c.text}
                              {c.authorName && <span className="text-muted-foreground"> · {c.authorName}</span>}
                            </span>
                            {canWrite && <DeleteButton action={deleteMeasureComment} id={c.id} />}
                          </li>
                        ))}
                      </ul>
                    )}
                    {x.costs.length > 0 && (
                      <ul className="ml-4 text-xs">
                        {x.costs.map((c) => (
                          <li key={c.id} className="flex items-center gap-2">
                            <span className="w-20 text-muted-foreground">
                              {date(c.date, fmt.df)}
                            </span>
                            <span className="flex-1">
                              {c.note}
                              {c.paymentId && (
                                <Badge variant="outline" className="ml-1">
                                  {t("unitFile.bank")}
                                </Badge>
                              )}
                            </span>
                            <span>{m(Number(c.amount))}</span>
                            {canWrite && (
                              <DeleteButton
                                action={deleteMeasureCost}
                                id={c.id}
                              />
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {canWrite && (
                      <CrudDialog
                        trigger={
                          <Button size="sm" variant="ghost" data-testid={`file-add-${x.id}`}>
                            <Paperclip className="size-4" />
                            {t("unitFile.addFile")}
                          </Button>
                        }
                        title={`${t("unitFile.addFile")}: ${x.title}`}
                        action={addMeasureFiles}
                        submitLabel={t("common.save")}
                      >
                        <input type="hidden" name="measureId" value={x.id} />
                        <div className="space-y-2">
                          <Label htmlFor={`mfiles-${x.id}`}>{t("unitFile.files")}</Label>
                          <Input id={`mfiles-${x.id}`} name="files" type="file" multiple accept="image/*,application/pdf" required />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <SelectField
                            name="category"
                            label={t("fields.type")}
                            defaultValue="FOTO"
                            options={["FOTO", "RECHNUNG", "ANGEBOT", "SONSTIGES"].map((k) => ({ value: k, label: t(`documentCategory.${k}`) }))}
                          />
                          <SelectField
                            name="photoPhase"
                            label={t("unitFile.phase")}
                            defaultValue=""
                            options={[
                              { value: "", label: "–" },
                              { value: "VORHER", label: t("unitFile.before") },
                              { value: "NACHHER", label: t("unitFile.after") },
                            ]}
                          />
                        </div>
                      </CrudDialog>
                    )}
                    {canWrite && (
                      <CrudDialog
                        trigger={
                          <Button size="sm" variant="ghost" data-testid={`comment-add-${x.id}`}>
                            <MessageSquare className="size-4" />
                            {t("unitFile.addComment")}
                          </Button>
                        }
                        title={`${t("unitFile.addComment")}: ${x.title}`}
                        action={addMeasureComment}
                        submitLabel={t("common.save")}
                      >
                        <input type="hidden" name="measureId" value={x.id} />
                        <TextField name="date" label={t("fields.date")} type="date" defaultValue={iso(new Date())} />
                        <TextAreaField name="text" label={t("unitFile.comment")} rows={3} />
                      </CrudDialog>
                    )}
                    {canWrite && (
                      <CrudDialog
                        trigger={
                          <Button size="sm" variant="ghost">
                            <Plus className="size-4" />
                            {t("unitFile.addCost")}
                          </Button>
                        }
                        title={`${t("unitFile.addCost")}: ${x.title}`}
                        action={addMeasureCost}
                        submitLabel={t("common.save")}
                      >
                        <input type="hidden" name="measureId" value={x.id} />
                        <SelectField
                          name="paymentId"
                          label={t("unitFile.fromPayment")}
                          defaultValue=""
                          options={[
                            { value: "", label: t("unitFile.manual") },
                            ...payOpts,
                          ]}
                        />
                        <div className="grid grid-cols-2 gap-4">
                          <TextField
                            name="amount"
                            label={t("fields.amount")}
                            type="number"
                            step="0.01"
                            required={false}
                          />
                          <TextField
                            name="date"
                            label={t("fields.date")}
                            type="date"
                            required={false}
                          />
                        </div>
                        <TextField
                          name="note"
                          label={t("unitFile.costNote")}
                          required={false}
                        />
                      </CrudDialog>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

async function MeasureDialog({
  scope,
  ctx,
  measure,
}: {
  scope: Scope;
  ctx: {
    contractors: { value: string; label: string }[];
    tickets: { value: string; label: string }[];
    buildings: { value: string; label: string }[];
  };
  measure?: MeasureRow;
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        measure ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("common.edit")}
            title={t("common.edit")}
          >
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm">
            <Plus className="size-4" />
            {t("unitFile.newMeasure")}
          </Button>
        )
      }
      title={measure ? t("unitFile.editMeasure") : t("unitFile.newMeasure")}
      action={saveMeasure}
      submitLabel={t("common.save")}
    >
      <ScopeInput scope={scope} noBuilding={"propertyId" in scope && ctx.buildings.length > 0} />
      {measure && <input type="hidden" name="id" value={measure.id} />}
      {/* Maßnahme am Haus: welches Gebäude (Objekt mit mehreren Häusern) */}
      {"propertyId" in scope && ctx.buildings.length > 0 && (
        <SelectField
          name="buildingId"
          label={t("statements.building")}
          defaultValue={measure ? (measure.buildingId ?? "") : (scope.buildingId ?? "")}
          options={[{ value: "", label: t("statements.wholeProperty") }, ...ctx.buildings]}
        />
      )}
      <TextField
        name="title"
        label={t("unitFile.measureTitle")}
        defaultValue={measure?.title}
      />
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="kind"
          label={t("fields.type")}
          defaultValue={measure?.kind ?? "RENOVIERUNG"}
          options={MEASURE_KINDS.map((k) => ({
            value: k,
            label: t(`unitFile.kind.${k}`),
          }))}
        />
        <TextField
          name="component"
          label={t("unitFile.component")}
          required={false}
          defaultValue={measure?.component ?? undefined}
        />
        <TextField
          name="startDate"
          label={t("unitFile.start")}
          type="date"
          defaultValue={iso(measure?.startDate)}
        />
        <TextField
          name="endDate"
          label={t("unitFile.end")}
          type="date"
          required={false}
          defaultValue={iso(measure?.endDate)}
        />
        <SelectField
          name="contractorId"
          label={t("unitFile.contractor")}
          defaultValue={measure?.contractorId ?? ""}
          options={[{ value: "", label: "–" }, ...ctx.contractors]}
        />
        <SelectField
          name="ticketId"
          label={t("unitFile.ticket")}
          defaultValue={measure?.ticketId ?? ""}
          options={[{ value: "", label: "–" }, ...ctx.tickets]}
        />
        <SelectField
          name="tax"
          label={t("unitFile.taxLabel")}
          defaultValue={measure?.tax ?? "SOFORT"}
          options={MEASURE_TAX.map((k) => ({
            value: k,
            label: t(`unitFile.tax.${k}`),
          }))}
        />
        <TextField
          name="spreadYears"
          label={t("unitFile.spreadYears")}
          type="number"
          required={false}
          defaultValue={
            measure?.spreadYears != null
              ? String(measure.spreadYears)
              : undefined
          }
        />
        <SelectField
          name="modernization"
          label={t("unitFile.modernization")}
          defaultValue={measure?.modernization ? "1" : "0"}
          options={[
            { value: "0", label: t("unitFile.no") },
            { value: "1", label: t("unitFile.yes") },
          ]}
        />
      </div>
      <TextAreaField
        name="note"
        label={t("unitFile.note")}
        rows={2}
        defaultValue={measure?.note ?? undefined}
      />
    </CrudDialog>
  );
}

type Doc = {
  id: string;
  name: string;
  mime: string;
  coverPhoto: boolean;
  forListing: boolean;
  photoRoom: string | null;
  photoPhase: string | null;
  photoTakenAt: Date | null;
  createdAt: Date;
};

async function PhotosCard({
  scope,
  photos,
  plans,
  measures,
  canWrite,
  df,
}: {
  scope: Scope;
  photos: Doc[];
  plans: Doc[];
  measures: { value: string; label: string }[];
  canWrite: boolean;
  df: string;
}) {
  const t = await getTranslations();
  const upload = (kind: "FOTO" | "GRUNDRISS") => (
    <CrudDialog
      trigger={
        <Button size="sm" variant="outline">
          <Plus className="size-4" />
          {kind === "FOTO" ? t("unitFile.addPhotos") : t("unitFile.addPlan")}
        </Button>
      }
      title={kind === "FOTO" ? t("unitFile.addPhotos") : t("unitFile.addPlan")}
      action={uploadUnitPhotos}
      submitLabel={t("common.save")}
    >
      <ScopeInput scope={scope} />
      <input type="hidden" name="kind" value={kind} />
      <div className="space-y-2">
        <Label htmlFor={`files-${kind}`}>{t("unitFile.files")}</Label>
        <Input
          id={`files-${kind}`}
          name="files"
          type="file"
          multiple
          accept={kind === "FOTO" ? "image/*" : "image/*,application/pdf"}
          required
        />
      </div>
      {kind === "FOTO" && (
        <div className="grid grid-cols-2 gap-4">
          <TextField
            name="photoRoom"
            label={t("unitFile.room")}
            required={false}
          />
          <TextField
            name="takenAt"
            label={t("unitFile.takenAt")}
            type="date"
            required={false}
          />
          <SelectField
            name="measureId"
            label={t("unitFile.measure")}
            defaultValue=""
            options={[{ value: "", label: "–" }, ...measures]}
          />
          <SelectField
            name="photoPhase"
            label={t("unitFile.phase")}
            defaultValue=""
            options={[
              { value: "", label: "–" },
              { value: "VORHER", label: t("unitFile.before") },
              { value: "NACHHER", label: t("unitFile.after") },
            ]}
          />
          <SelectField
            name="forListing"
            label={t("unitFile.forListing")}
            defaultValue="0"
            options={[
              { value: "0", label: t("unitFile.no") },
              { value: "1", label: t("unitFile.yes") },
            ]}
          />
        </div>
      )}
    </CrudDialog>
  );
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Camera className="size-4" />
          {t("unitFile.photos")}
        </CardTitle>
        {canWrite && (
          <div className="flex gap-2">
            {upload("FOTO")}
            {upload("GRUNDRISS")}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {photos.length === 0 ? (
          <p className="text-muted-foreground">{t("unitFile.noPhotos")}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p) => (
              <figure key={p.id} className="space-y-1">
                <a
                  href={`/api/documents/${p.id}?inline=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- geschützte Dokument-Route, keine Bildoptimierung */}
                  <img
                    src={`/api/documents/${p.id}?inline=1`}
                    alt={p.photoRoom ?? p.name}
                    loading="lazy"
                    className={`aspect-[4/3] w-full rounded-lg border object-cover ${p.coverPhoto ? "ring-2 ring-primary" : ""}`}
                  />
                </a>
                <figcaption className="flex flex-wrap items-center gap-1 text-xs">
                  {p.coverPhoto && <Badge>{t("unitFile.cover")}</Badge>}
                  {p.forListing && (
                    <Badge variant="outline">{t("unitFile.listing")}</Badge>
                  )}
                  {p.photoPhase && (
                    <Badge variant="secondary">
                      {p.photoPhase === "VORHER"
                        ? t("unitFile.before")
                        : t("unitFile.after")}
                    </Badge>
                  )}
                  <span className="text-muted-foreground">
                    {[
                      p.photoRoom,
                      p.photoTakenAt ? date(p.photoTakenAt, df) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </figcaption>
                {canWrite && (
                  <div className="flex items-center gap-1">
                    {!p.coverPhoto && (
                      <form action={updatePhoto}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="cover" value="1" />
                        <Button
                          type="submit"
                          variant="ghost"
                          size="icon"
                          aria-label={t("unitFile.setCover")}
                          title={t("unitFile.setCover")}
                        >
                          <Star className="size-4" />
                        </Button>
                      </form>
                    )}
                    <form action={updatePhoto}>
                      <input type="hidden" name="id" value={p.id} />
                      <input
                        type="hidden"
                        name="listing"
                        value={p.forListing ? "0" : "1"}
                      />
                      <Button type="submit" variant="ghost" size="sm">
                        {p.forListing
                          ? t("unitFile.unlist")
                          : t("unitFile.list")}
                      </Button>
                    </form>
                    <DeleteButton action={deletePhoto} id={p.id} />
                  </div>
                )}
              </figure>
            ))}
          </div>
        )}
        <div className="space-y-1">
          <h3 className="font-medium">{t("unitFile.plans")}</h3>
          {plans.length === 0 ? (
            <p className="text-muted-foreground">{t("unitFile.noPlans")}</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {plans.map((p) => (
                <div key={p.id} className="w-48 space-y-1">
                  <a
                    href={`/api/documents/${p.id}?inline=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block"
                  >
                    {p.mime.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element -- geschützte Dokument-Route
                      <img
                        src={`/api/documents/${p.id}?inline=1`}
                        alt={p.name}
                        loading="lazy"
                        className="aspect-square w-full rounded-lg border bg-white object-contain"
                      />
                    ) : (
                      <span className="flex aspect-square w-full items-center justify-center rounded-lg border text-muted-foreground">
                        <FileText className="size-8" />
                      </span>
                    )}
                  </a>
                  <div className="flex items-center gap-1 text-xs">
                    <span className="flex-1 truncate">{p.name}</span>
                    {canWrite && (
                      <DeleteButton action={deletePhoto} id={p.id} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <p className="text-xs">
          <Link href="/documents" className="hover:underline">
            {t("unitFile.toDocuments")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

async function EconomicsCard({
  e,
  m,
}: {
  e: NonNullable<Awaited<ReturnType<typeof loadUnitDossier>>>["economics"];
  m: (x: number) => string;
}) {
  const t = await getTranslations("unitEconomics");
  const pc = (x: number | null) => (x == null ? "–" : `${x.toFixed(2).replace(".", ",")} %`);
  const rows: [string, string][] = [
    [t("share"), pc(e.share)],
    [t("price"), e.price != null ? m(e.price) : "–"],
    [t("investment"), e.investment != null ? m(e.investment) : "–"],
    [t("rentAnnual"), m(e.rentColdAnnual)],
    [t("costs", { year: e.basisYear ?? "–" }), m(e.costsShare)],
    [t("noi"), m(e.noi)],
    [t("gross"), pc(e.gross)],
    [t("net"), pc(e.net)],
    [t("factor"), e.factor != null ? String(e.factor).replace(".", ",") : "–"],
    [t("measures"), m(e.measureCosts)],
  ];
  return (
    <Card data-testid="unit-economics">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="size-4" />
          {t("title")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-dashed py-0.5">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

async function ListingCard({ unitId, text, edited }: { unitId: string; text: string; edited: boolean }) {
  const t = await getTranslations();
  return (
    <Card data-testid="unit-listing">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="size-4" />
          {t("unitListing.title")}
          {edited && <Badge variant="secondary">{t("unitListing.edited")}</Badge>}
        </CardTitle>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            data-testid="listing-export"
            render={<a href={`/api/unit-file/${unitId}/listing`} />}
          >
            <Download className="size-4" />
            {t("unitListing.export")}
          </Button>
          <CrudDialog
            trigger={
              <Button variant="ghost" size="icon" aria-label={t("unitListing.edit")} title={t("unitListing.edit")}>
                <Pencil className="size-4" />
              </Button>
            }
            title={t("unitListing.edit")}
            action={saveListingText}
            extraActions={
              edited ? (
                <Button type="submit" variant="outline" name="intent" value="reset">
                  {t("unitListing.reset")}
                </Button>
              ) : undefined
            }
          >
            <input type="hidden" name="unitId" value={unitId} />
            <TextAreaField name="listingText" label={t("unitListing.text")} defaultValue={text} rows={16} />
          </CrudDialog>
        </div>
      </CardHeader>
      <CardContent>
        <pre className="whitespace-pre-wrap font-sans text-sm">{text}</pre>
      </CardContent>
    </Card>
  );
}
