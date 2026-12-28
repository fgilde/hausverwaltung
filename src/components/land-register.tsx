import { getTranslations } from "next-intl/server";
import { Landmark, Pencil, Plus } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { date, money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField, TextAreaField } from "@/components/form-fields";
import { DeleteButton } from "@/components/delete-button";
import {
  deleteLandParcel,
  deleteLandRegisterEntry,
  saveAcquisition,
  saveLandParcel,
  saveLandRegisterEntry,
} from "@/server/actions/land-register";

type Fmt = { locale: string; currency: string; df: string };
const ACQ_TYPES = ["KAUF", "SCHENKUNG", "UEBERTRAGUNG", "ERBSCHAFT", "ZWANGSVERSTEIGERUNG", "SONSTIGES"] as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);
const docHref = (id: string) => `/api/documents/${id}?inline=1`;

/** Grundbuch der Hausakte: Erwerb, Flurstücke, Abteilung II und III. */
export async function LandRegisterCard({ propertyId, tenantId, canWrite, fmt }: { propertyId: string; tenantId: string; canWrite: boolean; fmt: Fmt }) {
  const t = await getTranslations();
  const [acq, parcels, entries, docs] = await Promise.all([
    prisma.propertyAcquisition.findUnique({ where: { propertyId }, include: { document: { select: { id: true, name: true } } } }),
    prisma.landParcel.findMany({ where: { propertyId, tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.landRegisterEntry.findMany({
      where: { propertyId, tenantId },
      include: { document: { select: { id: true, name: true } } },
      orderBy: [{ deletedAt: { sort: "asc", nulls: "first" } }, { entryNo: "asc" }, { createdAt: "asc" }],
    }),
    prisma.document.findMany({ where: { propertyId, tenantId, category: { notIn: ["FOTO", "GRUNDRISS"] } }, select: { id: true, name: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const day = (d: Date | null) => (d ? date(d, fmt.df) : "");
  const docOpts = [{ value: "", label: t("common.none") }, ...docs.map((d) => ({ value: d.id, label: d.name }))];
  const amount = (a: unknown, cur: string) => (a == null ? "" : cur === "EUR" ? money(Number(a), fmt.locale, "EUR") : `${Number(a).toLocaleString(fmt.locale)} ${cur}`);
  const L = (k: string) => t(`landRegister.${k}`);

  const parcelDialog = (p?: (typeof parcels)[number]) => (
    <CrudDialog
      key={p?.id ?? "new"}
      trigger={
        p ? (
          <Button size="icon" variant="ghost" className="size-7" aria-label={t("common.edit")} title={t("common.edit")}><Pencil className="size-3.5" /></Button>
        ) : (
          <Button size="sm" variant="outline" data-testid="parcel-new"><Plus className="size-4" />{L("parcel")}</Button>
        )
      }
      title={L("parcel")}
      action={saveLandParcel}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField name="court" label={L("court")} defaultValue={p?.court ?? undefined} required={false} />
        <TextField name="district" label={L("district")} defaultValue={p?.district ?? undefined} required={false} />
        <TextField name="sheet" label={L("sheet")} defaultValue={p?.sheet ?? undefined} required={false} />
        <TextField name="entryNo" label={L("entryNo")} defaultValue={p?.entryNo ?? undefined} required={false} />
        <TextField name="gemarkung" label={L("gemarkung")} defaultValue={p?.gemarkung ?? undefined} required={false} />
        <TextField name="flur" label={L("flur")} defaultValue={p?.flur ?? undefined} required={false} />
        <TextField name="parcel" label={L("parcelNo")} defaultValue={p?.parcel ?? undefined} required={false} />
        <TextField name="area" label={L("area")} defaultValue={p?.area != null ? String(p.area).replace(".", ",") : undefined} required={false} />
      </div>
      <TextField name="use" label={L("use")} defaultValue={p?.use ?? undefined} required={false} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField name="landValue" label={L("landValue")} defaultValue={p?.landValue != null ? String(p.landValue).replace(".", ",") : undefined} required={false} />
        <TextField name="landValueDate" type="date" label={L("landValueDate")} defaultValue={iso(p?.landValueDate)} required={false} />
        <TextField name="landValueZone" label={L("landValueZone")} defaultValue={p?.landValueZone ?? undefined} required={false} />
      </div>
    </CrudDialog>
  );

  const entryDialog = (section: "ABT2" | "ABT3", e?: (typeof entries)[number]) => (
    <CrudDialog
      key={e?.id ?? `new-${section}`}
      trigger={
        e ? (
          <Button size="icon" variant="ghost" className="size-7" aria-label={t("common.edit")} title={t("common.edit")}><Pencil className="size-3.5" /></Button>
        ) : (
          <Button size="sm" variant="outline" data-testid={`entry-new-${section}`}><Plus className="size-4" />{L(`section.${section}`)}</Button>
        )
      }
      title={L(`section.${section}`)}
      action={saveLandRegisterEntry}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="section" value={section} />
      {e && <input type="hidden" name="id" value={e.id} />}
      <div className="grid gap-3 sm:grid-cols-[6rem_1fr]">
        <TextField name="entryNo" label={L("entryNo")} defaultValue={e?.entryNo ?? undefined} required={false} />
        <TextField name="kind" label={L("kind")} defaultValue={e?.kind} />
      </div>
      <TextField name="beneficiary" label={L(section === "ABT3" ? "creditor" : "beneficiary")} defaultValue={e?.beneficiary ?? undefined} required={false} />
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
        <TextField name="amount" label={L("amount")} defaultValue={e?.amount != null ? String(e.amount).replace(".", ",") : undefined} required={false} />
        <SelectField ordered name="currency" label={L("currency")} options={[{ value: "EUR", label: "EUR" }, { value: "DM", label: "DM" }]} defaultValue={e?.currency ?? "EUR"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField name="registeredAt" type="date" label={L("registeredAt")} defaultValue={iso(e?.registeredAt)} required={false} />
        <TextField name="deletedAt" type="date" label={L("deletedAt")} defaultValue={iso(e?.deletedAt)} required={false} />
      </div>
      <SelectField name="documentId" label={L("document")} options={docOpts} defaultValue={e?.documentId ?? ""} />
      <TextAreaField name="note" label={L("note")} defaultValue={e?.note ?? undefined} required={false} />
    </CrudDialog>
  );

  const section = (s: "ABT2" | "ABT3") => {
    const rows = entries.filter((e) => e.section === s);
    return (
      <div className="space-y-2" data-testid={`land-${s}`}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">{L(`section.${s}`)}</h3>
          {canWrite && entryDialog(s)}
        </div>
        {rows.length === 0 ? (
          <p className="text-muted-foreground">{L("none")}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {rows.map((e) => (
              <li key={e.id} className={`flex flex-wrap items-start gap-x-3 gap-y-0.5 px-3 py-2 ${e.deletedAt ? "text-muted-foreground" : ""}`}>
                <span className="w-10 shrink-0 tabular-nums">{e.entryNo ? `Nr. ${e.entryNo}` : ""}</span>
                <span className="min-w-0 flex-1">
                  <span className={e.deletedAt ? "line-through" : "font-medium"}>{e.kind}</span>
                  {e.amount != null && <span className="tabular-nums"> · {amount(e.amount, e.currency)}</span>}
                  {e.beneficiary && <span> · {e.beneficiary}</span>}
                  <span className="block text-xs text-muted-foreground">
                    {[e.registeredAt && `${L("registeredAt")} ${day(e.registeredAt)}`, e.deletedAt && `${L("deletedAt")} ${day(e.deletedAt)}`, e.note].filter(Boolean).join(" · ")}
                    {e.document && (
                      <>
                        {" · "}
                        <a href={docHref(e.document.id)} target="_blank" rel="noopener noreferrer" className="hover:underline">{e.document.name}</a>
                      </>
                    )}
                  </span>
                </span>
                {canWrite && (
                  <span className="flex shrink-0 items-center">
                    {entryDialog(s, e)}
                    <DeleteButton action={deleteLandRegisterEntry} id={e.id} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <Card data-testid="land-register">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Landmark className="size-4" />
          {L("title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <div className="space-y-2" data-testid="land-acquisition">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">{L("acquisition")}</h3>
            {canWrite && (
              <CrudDialog
                trigger={<Button size="sm" variant="outline" data-testid="acquisition-edit"><Pencil className="size-4" />{t("common.edit")}</Button>}
                title={L("acquisition")}
                action={saveAcquisition}
              >
                <input type="hidden" name="propertyId" value={propertyId} />
                <SelectField name="type" label={L("acqType")} options={[{ value: "", label: "—" }, ...ACQ_TYPES.map((k) => ({ value: k, label: L(`acq.${k}`) }))]} defaultValue={acq?.type ?? ""} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="notary" label={L("notary")} defaultValue={acq?.notary ?? undefined} required={false} />
                  <TextField name="deedNo" label={L("deedNo")} defaultValue={acq?.deedNo ?? undefined} required={false} />
                  <TextField name="deedDate" type="date" label={L("deedDate")} defaultValue={iso(acq?.deedDate)} required={false} />
                  <TextField name="possessionDate" type="date" label={L("possessionDate")} defaultValue={iso(acq?.possessionDate)} required={false} />
                </div>
                <SelectField name="documentId" label={L("document")} options={docOpts} defaultValue={acq?.documentId ?? ""} />
                <TextAreaField name="note" label={L("note")} defaultValue={acq?.note ?? undefined} required={false} />
              </CrudDialog>
            )}
          </div>
          {!acq ? (
            <p className="text-muted-foreground">{L("none")}</p>
          ) : (
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr]">
              {acq.type && (<><dt className="text-muted-foreground">{L("acqType")}</dt><dd>{L(`acq.${acq.type}`)}</dd></>)}
              {(acq.notary || acq.deedNo || acq.deedDate) && (
                <><dt className="text-muted-foreground">{L("deed")}</dt><dd>{[acq.notary, acq.deedNo && `${L("deedNo")} ${acq.deedNo}`, day(acq.deedDate)].filter(Boolean).join(" · ")}</dd></>
              )}
              {acq.possessionDate && (<><dt className="text-muted-foreground">{L("possessionDate")}</dt><dd>{day(acq.possessionDate)}</dd></>)}
              {acq.document && (
                <><dt className="text-muted-foreground">{L("document")}</dt><dd><a href={docHref(acq.document.id)} target="_blank" rel="noopener noreferrer" className="hover:underline">{acq.document.name}</a></dd></>
              )}
              {acq.note && (<><dt className="text-muted-foreground">{L("note")}</dt><dd className="whitespace-pre-line">{acq.note}</dd></>)}
            </dl>
          )}
        </div>

        <div className="space-y-2" data-testid="land-parcels">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">{L("parcels")}</h3>
            {canWrite && parcelDialog()}
          </div>
          {parcels.length === 0 ? (
            <p className="text-muted-foreground">{L("none")}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {parcels.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start gap-x-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">
                      {[p.gemarkung && `${L("gemarkung")} ${p.gemarkung}`, p.flur && `${L("flur")} ${p.flur}`, p.parcel && `${L("parcelNo")} ${p.parcel}`].filter(Boolean).join(", ")}
                    </span>
                    {p.area != null && <span className="tabular-nums"> · {Number(p.area).toLocaleString(fmt.locale)} m²</span>}
                    <span className="block text-xs text-muted-foreground">
                      {[p.court && `${L("court")} ${p.court}`, p.district && `${L("district")} ${p.district}`, p.sheet && `${L("sheet")} ${p.sheet}`, p.entryNo && `${L("entryNo")} ${p.entryNo}`, p.use]
                        .filter(Boolean).join(" · ")}
                    </span>
                    {p.landValue != null && (
                      <span className="block text-xs" data-testid="land-value">
                        {L("landValueShort")} {money(Number(p.landValue), fmt.locale, "EUR")}/m²
                        {p.landValueDate && ` (${day(p.landValueDate)})`}
                        {p.landValueZone && ` · ${L("landValueZone")} ${p.landValueZone}`}
                        {p.area != null && ` · ${L("landWorth")} ≈ ${money(Number(p.area) * Number(p.landValue), fmt.locale, "EUR")}`}
                      </span>
                    )}
                  </span>
                  {canWrite && (
                    <span className="flex shrink-0 items-center">
                      {parcelDialog(p)}
                      <DeleteButton action={deleteLandParcel} id={p.id} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {section("ABT2")}
        {section("ABT3")}
      </CardContent>
    </Card>
  );
}
