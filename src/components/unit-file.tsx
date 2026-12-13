import { getTranslations } from "next-intl/server";
import { Camera, FileText, Hammer, Pencil, Plus, Star } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import {
  FEATURES,
  FEATURE_GROUPS,
  MEASURE_KINDS,
  MEASURE_TAX,
  energyCertStatus,
  measureTotal,
  spreadPerYear,
  timeline,
  type Features,
} from "@/lib/unit-file";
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
import { DeleteButton } from "@/components/delete-button";
import {
  addMeasureCost,
  deleteMeasure,
  deleteMeasureCost,
  deletePhoto,
  saveFeatures,
  saveMeasure,
  updatePhoto,
  uploadUnitPhotos,
} from "@/server/actions/unit-file";

const iso = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : undefined;
type Fmt = { locale: string; currency: string; df: string };

/** Wohnungsakte (Issue 07) auf der Einheitenseite. */
export async function UnitFile({
  unitId,
  tenantId,
  canWrite,
  fmt,
}: {
  unitId: string;
  tenantId: string;
  canWrite: boolean;
  fmt: Fmt;
}) {
  const [unit, measures, photos, plans, contractors, tickets, payments] =
    await Promise.all([
      prisma.unit.findFirst({
        where: { id: unitId, tenantId },
        select: { features: true, leases: { select: { id: true } } },
      }),
      prisma.unitMeasure.findMany({
        where: { unitId, tenantId },
        include: {
          costs: { orderBy: { date: "asc" } },
          contractor: { select: { name: true } },
          ticket: { select: { title: true } },
          _count: { select: { documents: true } },
        },
        orderBy: { startDate: "desc" },
      }),
      prisma.document.findMany({
        where: { unitId, tenantId, category: "FOTO" },
        orderBy: [{ coverPhoto: "desc" }, { createdAt: "asc" }],
      }),
      prisma.document.findMany({
        where: { unitId, tenantId, category: "GRUNDRISS" },
        orderBy: { createdAt: "desc" },
      }),
      prisma.contractor.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
        select: { id: true, name: true, trade: true },
      }),
      prisma.ticket.findMany({
        where: { tenantId, unitId },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, title: true },
      }),
      prisma.payment.findMany({
        where: {
          tenantId,
          direction: "AUSGANG",
          measureCost: null,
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
  if (!unit) return null;
  const leaseIds = unit.leases.map((l) => l.id);
  const documents = await prisma.document.findMany({
    where: {
      tenantId,
      category: { notIn: ["FOTO", "GRUNDRISS"] },
      OR: [{ unitId }, { leaseId: { in: leaseIds } }, { measure: { unitId } }],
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
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold tracking-tight">
        {t("unitFile.title")}
      </h2>
      <FeaturesCard
        unitId={unitId}
        features={(unit.features as Features) ?? {}}
        canWrite={canWrite}
        df={fmt.df}
      />
      <MeasuresCard
        unitId={unitId}
        measures={measures}
        canWrite={canWrite}
        fmt={fmt}
        payOpts={payOpts}
        ctx={ctx}
      />
      <PhotosCard
        unitId={unitId}
        photos={photos}
        plans={plans}
        measures={measures.map((x) => ({ value: x.id, label: x.title }))}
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
          <p className="mt-2 text-xs text-muted-foreground">
            {t("unitFile.documentsHint")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

async function FeaturesCard({
  unitId,
  features,
  canWrite,
  df,
}: {
  unitId: string;
  features: Features;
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
  const empty = !Object.keys(features).length;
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
            <input type="hidden" name="unitId" value={unitId} />
            {FEATURE_GROUPS.map((g) => (
              <fieldset key={g} className="space-y-2 rounded-lg border p-2">
                <legend className="px-1 text-sm font-medium">
                  {t(`unitFile.group.${g}`)}
                </legend>
                <div className="grid grid-cols-2 gap-3">
                  {FEATURES.filter((f) => f.group === g).map((f) => {
                    const v = features[f.key];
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
            {FEATURE_GROUPS.map((g) => {
              const items = FEATURES.filter(
                (f) => f.group === g && features[f.key] != null,
              );
              if (!items.length) return null;
              return (
                <div key={g}>
                  <h3 className="mb-1 font-medium">
                    {t(`unitFile.group.${g}`)}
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
        {cert !== "OK" && (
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
        contractor: { select: { name: true } };
        ticket: { select: { title: true } };
        _count: { select: { documents: true } };
      };
    }>
  >
>[number];

async function MeasuresCard({
  unitId,
  measures,
  canWrite,
  fmt,
  payOpts,
  ctx,
}: {
  unitId: string;
  measures: MeasureRow[];
  canWrite: boolean;
  fmt: Fmt;
  payOpts: { value: string; label: string }[];
  ctx: {
    contractors: { value: string; label: string }[];
    tickets: { value: string; label: string }[];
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
        {canWrite && <MeasureDialog unitId={unitId} ctx={ctx} />}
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
                  <li key={x.id} className="space-y-1 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{x.title}</span>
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
                            unitId={unitId}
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
                      {x.contractor ? ` · ${x.contractor.name}` : ""}
                      {x.ticket
                        ? ` · ${t("unitFile.ticket")}: ${x.ticket.title}`
                        : ""}
                      {` · ${t(`unitFile.tax.${x.tax}`)}`}
                      {spread != null
                        ? ` (${t("unitFile.spreadInfo", { years: x.spreadYears ?? 0, amount: m(spread) })})`
                        : ""}
                      {x._count.documents
                        ? ` · ${t("unitFile.photosLinked", { n: x._count.documents })}`
                        : ""}
                    </div>
                    {x.note && <p className="text-xs">{x.note}</p>}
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
                        <p className="text-xs text-muted-foreground">
                          {t("unitFile.costHint")}
                        </p>
                      </CrudDialog>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <p className="text-xs text-muted-foreground">{t("unitFile.taxHint")}</p>
      </CardContent>
    </Card>
  );
}

async function MeasureDialog({
  unitId,
  ctx,
  measure,
}: {
  unitId: string;
  ctx: {
    contractors: { value: string; label: string }[];
    tickets: { value: string; label: string }[];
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
      <input type="hidden" name="unitId" value={unitId} />
      {measure && <input type="hidden" name="id" value={measure.id} />}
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
  unitId,
  photos,
  plans,
  measures,
  canWrite,
  df,
}: {
  unitId: string;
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
      <input type="hidden" name="unitId" value={unitId} />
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
        <p className="text-xs text-muted-foreground">
          {t("unitFile.photosHint")}{" "}
          <Link href="/documents" className="hover:underline">
            {t("unitFile.toDocuments")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
