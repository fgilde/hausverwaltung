import { getTranslations } from "next-intl/server";
import { ArrowLeftRight, Calculator, FileText, Pencil } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { date } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CrudDialog } from "@/components/crud-dialog";
import {
  TextField,
  SelectField,
  TextAreaField,
} from "@/components/form-fields";
import {
  saveNewRent,
  startTenantChange,
  updateTenantChange,
} from "@/server/actions/tenant-change";
import { NewRentPicker } from "@/components/new-rent-picker";

const iso = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : undefined;

/** Mieterwechsel starten: laufender Vertrag, Kündigungseingang (Termin wird berechnet) oder Auszug. */
export async function StartChangeDialog({
  leases,
  leaseId,
}: {
  leases: { value: string; label: string }[];
  leaseId?: string;
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm" variant={leaseId ? "outline" : "default"}>
          <ArrowLeftRight className="size-4" />
          {t("tenantChange.start")}
        </Button>
      }
      title={t("tenantChange.start")}
      action={startTenantChange}
      submitLabel={t("tenantChange.startSubmit")}
    >
      {leaseId ? (
        <input type="hidden" name="leaseId" value={leaseId} />
      ) : (
        <SelectField
          name="leaseId"
          label={t("tenantChange.oldLease")}
          options={leases}
        />
      )}
      <div className="grid grid-cols-2 gap-4">
        <TextField
          name="noticeReceived"
          label={t("tenantChange.noticeReceived")}
          type="date"
          required={false}
        />
        <TextField
          name="noticeEnd"
          label={t("tenantChange.noticeEndOverride")}
          type="date"
          required={false}
        />
        <TextField
          name="moveOut"
          label={t("tenantChange.moveOut")}
          type="date"
          required={false}
        />
        <SelectField
          name="setEnd"
          label={t("tenantChange.setEnd")}
          defaultValue="1"
          options={[
            { value: "1", label: t("tenantChange.yes") },
            { value: "0", label: t("tenantChange.no") },
          ]}
        />
      </div>
      <TextAreaField name="note" label={t("tenantChange.note")} rows={2} />
    </CrudDialog>
  );
}

/** Termine, Nachmieter-Vertrag und Notiz ändern. */
export async function EditChangeDialog({
  change,
  newLeases,
}: {
  change: {
    id: string;
    noticeReceived: Date | null;
    noticeEnd: Date | null;
    moveOut: Date | null;
    moveIn: Date | null;
    newLeaseId: string | null;
    note: string | null;
  };
  newLeases: { value: string; label: string }[];
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm" variant="outline">
          <Pencil className="size-4" />
          {t("common.edit")}
        </Button>
      }
      title={t("tenantChange.edit")}
      action={updateTenantChange}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={change.id} />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          name="noticeReceived"
          label={t("tenantChange.noticeReceived")}
          type="date"
          required={false}
          defaultValue={iso(change.noticeReceived)}
        />
        <TextField
          name="noticeEnd"
          label={t("tenantChange.noticeEnd")}
          type="date"
          required={false}
          defaultValue={iso(change.noticeEnd)}
        />
        <TextField
          name="moveOut"
          label={t("tenantChange.moveOut")}
          type="date"
          required={false}
          defaultValue={iso(change.moveOut)}
        />
        <TextField
          name="moveIn"
          label={t("tenantChange.moveIn")}
          type="date"
          required={false}
          defaultValue={iso(change.moveIn)}
        />
      </div>
      <SelectField
        name="newLeaseId"
        label={t("tenantChange.newLease")}
        defaultValue={change.newLeaseId ?? ""}
        options={[
          { value: "", label: t("tenantChange.noNewLease") },
          ...newLeases,
        ]}
      />
      <TextAreaField
        name="note"
        label={t("tenantChange.note")}
        rows={2}
        defaultValue={change.note ?? undefined}
      />
    </CrudDialog>
  );
}

/** Übergabeprotokolle und Mieterwechsel am Mietvertrag (verlinkt). */
export async function LeaseHandoversCard({
  tenantId,
  leaseId,
  df,
}: {
  tenantId: string;
  leaseId: string;
  df: string;
}) {
  const t = await getTranslations();
  const [protocols, changes] = await Promise.all([
    prisma.handoverProtocol.findMany({
      where: { tenantId, leaseId },
      orderBy: { date: "asc" },
    }),
    prisma.tenantChange.findMany({
      where: {
        tenantId,
        OR: [{ oldLeaseId: leaseId }, { newLeaseId: leaseId }],
      },
      select: { id: true, oldLeaseId: true, moveOut: true },
    }),
  ]);
  if (!protocols.length && !changes.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t("tenantChange.handovers")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {changes.map((c) => (
          <div key={c.id}>
            <Link
              href={`/tenant-changes/${c.id}`}
              className="inline-flex items-center gap-1.5 hover:underline"
            >
              <ArrowLeftRight className="size-4" />
              {c.oldLeaseId === leaseId
                ? t("tenantChange.asOld")
                : t("tenantChange.asNew")}
              {c.moveOut
                ? ` · ${t("tenantChange.moveOut")} ${date(c.moveOut, df)}`
                : ""}
            </Link>
          </div>
        ))}
        {protocols.length === 0 ? (
          <p className="text-muted-foreground">
            {t("tenantChange.noProtocols")}
          </p>
        ) : (
          <ul className="space-y-1">
            {protocols.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/tenant-changes/protocol/${p.id}`}
                  className="font-medium hover:underline"
                >
                  {t(`tenantChange.kind.${p.kind}`)} · {date(p.date, df)}
                </Link>
                {p.finalizedAt ? (
                  <Badge variant="outline">{t("tenantChange.finalized")}</Badge>
                ) : (
                  <Badge variant="secondary">{t("tenantChange.draft")}</Badge>
                )}
                {p.documentId && (
                  <a
                    href={`/api/documents/${p.documentId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-muted-foreground hover:underline"
                  >
                    <FileText className="size-4" /> PDF
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Neue Miete festlegen: Assistent mit Vormiete, Mietspiegel und Mietpreisbremse. */
export async function NewRentDialog({
  changeId,
  area,
  prevRent,
  perM2,
  initial,
  locale,
  currency,
}: {
  changeId: string;
  area: number;
  prevRent: number | null;
  perM2: { low: number; mid: number; high: number } | null;
  initial: { rent: number | null; brake: boolean; exempt: string | null };
  locale: string;
  currency: string;
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm" variant="outline">
          <Calculator className="size-4" />
          {t("tenantChange.rent.decide")}
        </Button>
      }
      title={t("tenantChange.rent.title")}
      action={saveNewRent}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={changeId} />
      <NewRentPicker area={area} prevRent={prevRent} perM2={perM2} initial={initial} locale={locale} currency={currency} />
    </CrudDialog>
  );
}
