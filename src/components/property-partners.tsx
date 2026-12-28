import { getTranslations } from "next-intl/server";
import { Pencil, Plus, Users } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { money, date } from "@/lib/format";
import { activeAt, partnerBalance, PARTNER_ENTRY_TYPES } from "@/lib/partners";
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
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { DeleteButton } from "@/components/delete-button";
import {
  addPartnerEntry,
  assignPaymentToPartner,
  capitalCall,
  deletePartner,
  deletePartnerEntry,
  savePartner,
} from "@/server/actions/partners";

const iso = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : undefined;
const today = () => new Date().toISOString().slice(0, 10);
const fullName = (p: { firstName: string; lastName: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(" ");
const pct = (n: number) =>
  `${String(Math.round(n * 10000) / 10000).replace(".", ",")} %`;

/**
 * Gesellschafter bzw. Beteiligte am Objekt (Issue 05): Anteile, Konto je Person (Einlagen, Entnahmen,
 * Auslagen, Erstattungen, Einlageforderungen), Kapitalabruf nach Anteilen und die letzten Buchungen.
 */
export async function PropertyPartnersCard({
  propertyId,
  tenantId,
  canWrite,
  locale,
  currency,
  df,
}: {
  propertyId: string;
  tenantId: string;
  canWrite: boolean;
  locale: string;
  currency: string;
  df: string;
}) {
  const t = await getTranslations();
  const m = (x: number) => money(x, locale, currency);
  const [partners, persons, costTypes] = await Promise.all([
    prisma.propertyPartner.findMany({
      where: { propertyId, tenantId },
      include: {
        person: { select: { firstName: true, lastName: true } },
        entries: {
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          include: {
            payment: { select: { id: true } },
            costEntry: { select: { id: true } },
          },
        },
      },
      orderBy: [
        { validFrom: { sort: "asc", nulls: "first" } },
        { createdAt: "asc" },
      ],
    }),
    prisma.person.findMany({
      where: { tenantId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    }),
    getTranslations("costType"),
  ]);
  const personOpts = persons.map((p) => ({
    value: p.id,
    label: [p.lastName, p.firstName].filter(Boolean).join(", "),
  }));
  const now = new Date();
  const partnerOpts = partners.map((p) => ({
    value: p.id,
    label: `${fullName(p.person)} (${pct(Number(p.share))}${activeAt(p, now) ? "" : `, ${t("partners.inactive")}`})`,
  }));
  const activeTotal = partners
    .filter((p) => activeAt(p, now))
    .reduce((s, p) => s + Number(p.share), 0);
  // Stichtag je Kapitalabruf, für „zu Kapitalabruf vom …“ an der Einlage (#311)
  const callDates = new Map(partners.flatMap((p) => p.entries.filter((e) => e.type === "FORDERUNG" && e.callId).map((e) => [e.callId!, e.date] as const)));
  const recent = partners
    .flatMap((p) => p.entries.map((e) => ({ ...e, name: fullName(p.person) })))
    .sort((a, b) => +b.date - +a.date || +b.createdAt - +a.createdAt)
    .slice(0, 15);
  const COST_TYPES = [
    "INSTANDHALTUNG",
    "SONSTIGE",
    "GEBAEUDEREINIGUNG",
    "GARTENPFLEGE",
    "VERSICHERUNG",
    "WASSER",
    "HEIZUNG",
    "MUELL",
    "VERWALTUNG",
  ];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="size-4" />
          {t("partners.title")}
        </CardTitle>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <PartnerDialog propertyId={propertyId} persons={personOpts} />
            {partners.length > 0 && (
              <>
                <CrudDialog
                  trigger={
                    <Button size="sm" variant="outline">
                      {t("partners.addEntry")}
                    </Button>
                  }
                  title={t("partners.addEntry")}
                  action={addPartnerEntry}
                  submitLabel={t("common.save")}
                >
                  <SelectField
                    name="partnerId"
                    label={t("partners.partner")}
                    options={partnerOpts}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <SelectField
                      name="type"
                      label={t("fields.type")}
                      defaultValue="EINLAGE"
                      options={PARTNER_ENTRY_TYPES.map((k) => ({
                        value: k,
                        label: t(`partners.type.${k}`),
                      }))}
                    />
                    <TextField
                      name="date"
                      label={t("fields.date")}
                      type="date"
                      defaultValue={today()}
                    />
                    <TextField
                      name="amount"
                      label={t("fields.amount")}
                      type="number"
                      step="0.01"
                    />
                    <TextField
                      name="note"
                      label={t("partners.note")}
                      required={false}
                    />
                  </div>
                  <fieldset className="space-y-2 rounded-lg border p-2">
                    <legend className="px-1 text-sm font-medium">
                      {t("partners.asCost")}
                    </legend>
                    <div className="grid grid-cols-2 gap-4">
                      <SelectField
                        name="costType"
                        label={t("partners.costType")}
                        defaultValue=""
                        options={[
                          { value: "", label: t("partners.noCost") },
                          ...COST_TYPES.map((k) => ({
                            value: k,
                            label: costTypes(k),
                          })),
                        ]}
                      />
                      <SelectField
                        name="umlagefaehig"
                        label={t("partners.umlagefaehig")}
                        defaultValue="0"
                        options={[
                          { value: "0", label: t("partners.no") },
                          { value: "1", label: t("partners.yes") },
                        ]}
                      />
                    </div>
                  </fieldset>
                </CrudDialog>
                <CrudDialog
                  trigger={
                    <Button size="sm" variant="outline">
                      {t("partners.call")}
                    </Button>
                  }
                  title={t("partners.call")}
                  action={capitalCall}
                  submitLabel={t("common.create")}
                >
                  <input type="hidden" name="propertyId" value={propertyId} />
                  <div className="grid grid-cols-2 gap-4">
                    <TextField
                      name="amount"
                      label={t("partners.callAmount")}
                      type="number"
                      step="0.01"
                    />
                    <TextField
                      name="date"
                      label={t("partners.callDate")}
                      type="date"
                      defaultValue={today()}
                    />
                  </div>
                  <TextField
                    name="note"
                    label={t("partners.note")}
                    required={false}
                    defaultValue={t("partners.callDefaultNote")}
                  />
                </CrudDialog>
              </>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4 p-0 pb-4">
        {partners.length === 0 ? (
          <p className="px-6 text-sm text-muted-foreground">
            {t("partners.empty")}
          </p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("partners.partner")}</TableHead>
                  <TableHead className="text-right">
                    {t("partners.share")}
                  </TableHead>
                  <TableHead>{t("partners.validity")}</TableHead>
                  <TableHead className="text-right">
                    {t("partners.contributions")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("partners.withdrawals")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("partners.openContribution")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("partners.openRefund")}
                  </TableHead>
                  {canWrite && (
                    <TableHead className="w-20 text-right">
                      {t("common.actions")}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {partners.map((p) => {
                  const b = partnerBalance(p.entries);
                  return (
                    <TableRow
                      key={p.id}
                      className={
                        activeAt(p, now) ? "" : "text-muted-foreground"
                      }
                    >
                      <TableCell className="font-medium">
                        {fullName(p.person)}
                        {p.note && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {p.note}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {pct(Number(p.share))}
                      </TableCell>
                      <TableCell>
                        {p.validFrom || p.validTo
                          ? `${p.validFrom ? date(p.validFrom, df) : "…"} – ${p.validTo ? date(p.validTo, df) : "…"}`
                          : t("partners.always")}
                      </TableCell>
                      <TableCell className="text-right">
                        {m(b.einlagen)}
                      </TableCell>
                      <TableCell className="text-right">
                        {m(b.entnahmen)}
                      </TableCell>
                      <TableCell
                        className={`text-right ${b.openContribution > 0 ? "font-medium text-destructive" : ""}`}
                        data-testid="partner-open-contribution"
                      >
                        <OpenAmount open={b.openContribution} owed={b.forderungen} m={m} over={t("partners.overCall", { amount: m(-b.openContribution) })} />
                      </TableCell>
                      <TableCell
                        className={`text-right ${b.openRefund > 0 ? "font-medium text-amber-600" : ""}`}
                      >
                        <OpenAmount open={b.openRefund} owed={b.auslagen} m={m} over={t("partners.overRefund", { amount: m(-b.openRefund) })} />
                      </TableCell>
                      {canWrite && (
                        <TableCell>
                          <div className="flex justify-end">
                            <PartnerDialog
                              propertyId={propertyId}
                              persons={personOpts}
                              partner={{
                                id: p.id,
                                personId: p.personId,
                                share: String(Number(p.share)),
                                validFrom: iso(p.validFrom),
                                validTo: iso(p.validTo),
                                note: p.note ?? undefined,
                              }}
                            />
                            <DeleteButton
                              action={deletePartner}
                              id={p.id}
                              description={t("partners.deleteDesc")}
                            />
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {Math.abs(activeTotal - 100) > 0.0001 && (
              <p className="px-6 text-xs text-amber-600">
                {t("partners.sumWarning", { total: pct(activeTotal) })}
              </p>
            )}
            {recent.length > 0 && (
              <div className="space-y-1 px-6">
                <h3 className="text-sm font-medium">{t("partners.recent")}</h3>
                <ul className="divide-y text-sm">
                  {recent.map((e) => (
                    <li key={e.id} className="flex items-center gap-3 py-1">
                      <span className="w-24 shrink-0 text-muted-foreground">
                        {date(e.date, df)}
                      </span>
                      <span className="min-w-0 flex-1">
                        {e.name} · {t(`partners.type.${e.type}`)}
                        {e.note && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {e.note}
                          </span>
                        )}
                        {e.type === "EINLAGE" && e.callId && callDates.has(e.callId) && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {t("partners.forCall", { date: date(callDates.get(e.callId)!, df) })}
                          </span>
                        )}
                        {e.payment && (
                          <Link href={`/finances/review?id=${e.payment.id}`} className="ml-2" data-testid="partner-entry-bank">
                            <Badge variant="outline" className="hover:bg-muted">
                              {t("partners.bank")}
                            </Badge>
                          </Link>
                        )}
                        {e.costEntry && (
                          <Badge variant="outline" className="ml-2">
                            {t("partners.cost")}
                          </Badge>
                        )}
                      </span>
                      <span className="shrink-0 font-medium">
                        {m(Number(e.amount))}
                      </span>
                      {canWrite && (
                        <DeleteButton action={deletePartnerEntry} id={e.id} />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

async function PartnerDialog({
  propertyId,
  persons,
  partner,
}: {
  propertyId: string;
  persons: { value: string; label: string }[];
  partner?: {
    id: string;
    personId: string;
    share: string;
    validFrom?: string;
    validTo?: string;
    note?: string;
  };
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        partner ? (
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
            {t("partners.add")}
          </Button>
        )
      }
      title={partner ? t("partners.edit") : t("partners.add")}
      action={savePartner}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      {partner && <input type="hidden" name="id" value={partner.id} />}
      <SelectField
        name="personId"
        label={t("partners.partner")}
        options={persons}
        defaultValue={partner?.personId}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          name="share"
          label={t("partners.sharePct")}
          type="number"
          step="0.0001"
          defaultValue={partner?.share}
        />
        <TextField
          name="note"
          label={t("partners.note")}
          required={false}
          defaultValue={partner?.note}
        />
        <TextField
          name="validFrom"
          label={t("partners.validFrom")}
          type="date"
          required={false}
          defaultValue={partner?.validFrom}
        />
        <TextField
          name="validTo"
          label={t("partners.validTo")}
          type="date"
          required={false}
          defaultValue={partner?.validTo}
        />
      </div>
    </CrudDialog>
  );
}

/** Bankbuchung ohne Sollstellung einem Gesellschafter zuordnen (Kontobewegungen, Issue 05). */
export async function PartnerAssignDialog({
  paymentId,
  direction,
  partners,
}: {
  paymentId: string;
  direction: "EINGANG" | "AUSGANG";
  partners: { value: string; label: string }[];
}) {
  const t = await getTranslations();
  const types =
    direction === "EINGANG" ? ["EINLAGE"] : ["ENTNAHME", "ERSTATTUNG"];
  return (
    <CrudDialog
      trigger={
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("partners.assign")}
          title={t("partners.assign")}
        >
          <Users className="size-4" />
        </Button>
      }
      title={t("partners.assign")}
      action={assignPaymentToPartner}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="paymentId" value={paymentId} />
      <SelectField
        name="partnerId"
        label={t("partners.partner")}
        options={partners}
      />
      <SelectField
        name="type"
        label={t("fields.type")}
        defaultValue={types[0]}
        options={types.map((k) => ({
          value: k,
          label: t(`partners.type.${k}`),
        }))}
      />
      <TextField name="note" label={t("partners.note")} required={false} />
    </CrudDialog>
  );
}

/** Auswahl aller Gesellschafter des Mandanten mit Objekt. */
export async function partnerOptions(tenantId: string) {
  const ps = await prisma.propertyPartner.findMany({
    where: { tenantId },
    include: {
      person: { select: { firstName: true, lastName: true } },
      property: { select: { name: true } },
    },
    orderBy: [{ property: { name: "asc" } }, { createdAt: "asc" }],
  });
  return ps.map((p) => ({
    value: p.id,
    label: `${p.property.name} · ${fullName(p.person)} (${pct(Number(p.share))})`,
  }));
}

/**
 * Offener Betrag ohne negatives Vorzeichen (#311): ohne Forderung „—“, bei mehr gezahlt als gefordert 0
 * und darunter der Überschuss.
 */
function OpenAmount({ open, owed, m, over }: { open: number; owed: number; m: (x: number) => string; over: string }) {
  if (!owed && open <= 0) return <span className="text-muted-foreground">—</span>;
  if (open >= 0) return <>{m(open)}</>;
  return (
    <div className="leading-tight">
      {m(0)}
      <div className="text-xs font-normal text-muted-foreground">{over}</div>
    </div>
  );
}
