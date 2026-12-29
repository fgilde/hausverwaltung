import { getTranslations, getLocale } from "next-intl/server";
import { Plus, Pencil, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { LinkedDocs } from "@/components/document-dialog";
import { ACQUISITION_KINDS } from "@/lib/acquisition-costs";
import { DeleteButton } from "@/components/delete-button";
import { money, date, decimal } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { computePropertyYield } from "@/server/yield";
import { updatePurchase, saveLoan, deleteLoan, saveAcquisitionCost, deleteAcquisitionCost } from "@/server/actions/yield";

const iso = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
const s = (v: unknown) => (v == null ? undefined : String(v));

async function PurchaseDialog({ propertyId, price, buildingShare, purchaseDate }: { propertyId: string; price?: string; buildingShare?: string; purchaseDate?: Date | null }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm" variant="outline">
          <Pencil className="size-4" />
          {t("yield.purchase")}
        </Button>
      }
      title={t("yield.purchase")}
      action={updatePurchase}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      <TextField name="purchasePrice" label={t("yield.purchasePrice")} type="number" step="0.01" required={false} defaultValue={price} />
      <TextField name="purchaseDate" label={t("yield.purchaseDate")} type="date" required={false} defaultValue={iso(purchaseDate)} />
      <TextField name="buildingSharePct" label={t("yield.buildingShare")} type="number" step="0.01" required={false} defaultValue={buildingShare} />
      <p className="text-xs text-muted-foreground">{t("yield.buildingShareHint")}</p>
    </CrudDialog>
  );
}

type AcquisitionData = { id: string; kind: string; date: Date; amount: string; note: string | null; paymentId: string | null };

/** Erwerbsnebenkosten (Grunderwerbsteuer, Notar, Makler …) von Hand; aus der Bank gebuchte nur Art und Notiz. */
async function AcquisitionDialog({ propertyId, item }: { propertyId: string; item?: AcquisitionData }) {
  const t = await getTranslations();
  const fromBank = !!item?.paymentId;
  return (
    <CrudDialog
      trigger={
        item ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm" variant="outline" data-testid="acquisition-add">
            <Plus className="size-4" />
            {t("yield.purchaseCosts")}
          </Button>
        )
      }
      title={t("yield.purchaseCosts")}
      action={saveAcquisitionCost}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <SelectField name="kind" label={t("fields.type")} defaultValue={item?.kind ?? "GRUNDERWERBSTEUER"} options={ACQUISITION_KINDS.map((k) => ({ value: k, label: t(`acquisitionKind.${k}`) }))} />
      {fromBank ? (
        <p className="text-xs text-muted-foreground">{t("yield.fromBankHint")}</p>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <TextField name="date" label={t("fields.date")} type="date" defaultValue={iso(item?.date)} />
          <TextField name="amount" label={t("yield.amount")} type="number" step="0.01" defaultValue={item?.amount} />
        </div>
      )}
      <TextField name="note" label={t("fields.note")} required={false} defaultValue={item?.note ?? undefined} />
    </CrudDialog>
  );
}

type LoanData = { id: string; lender: string; amount: string; interestRate: string; monthlyPayment: string; startDate: Date; fixedUntil: Date | null; note: string | null };

async function LoanDialog({ propertyId, loan }: { propertyId: string; loan?: LoanData }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        loan ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm" variant="outline">
            <Plus className="size-4" />
            {t("yield.addLoan")}
          </Button>
        )
      }
      title={loan ? t("yield.editLoan") : t("yield.addLoan")}
      action={saveLoan}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      {loan && <input type="hidden" name="id" value={loan.id} />}
      <TextField name="lender" label={t("yield.lender")} defaultValue={loan?.lender} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="amount" label={t("yield.loanAmount")} type="number" step="0.01" defaultValue={loan?.amount} />
        <TextField name="interestRate" label={t("yield.interestRate")} type="number" step="0.001" defaultValue={loan?.interestRate} />
        <TextField name="monthlyPayment" label={t("yield.monthlyPayment")} type="number" step="0.01" required={false} defaultValue={loan?.monthlyPayment} />
        <TextField name="initialRepayment" label={t("yield.initialRepayment")} type="number" step="0.01" required={false} />
        <TextField name="startDate" label={t("yield.startDate")} type="date" defaultValue={iso(loan?.startDate)} />
        <TextField name="fixedUntil" label={t("yield.fixedUntil")} type="date" required={false} defaultValue={iso(loan?.fixedUntil)} />
      </div>
    </CrudDialog>
  );
}

/** Rendite und Finanzierung eines Objekts (Kaufdaten, Darlehen, Ist-Werte je Jahr, Kennzahlen). */
export async function PropertyYieldCard({ tenantId, propertyId, currency, canWrite }: { tenantId: string; propertyId: string; currency: string; canWrite: boolean }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const data = await computePropertyYield(tenantId, propertyId);
  if (!data) return null;
  const { property, loans, years, kpis, basisYear, annualRentPlanned, acquisition, afaSuggestion } = data;
  const m = (n: number) => money(n, locale, currency);
  const pct = (n: number | null) => (n == null ? "–" : `${decimal(n, locale)} %`);
  const now = new Date();
  const kpiTiles = [
    { key: "gross", value: pct(kpis.gross), hint: t("yield.grossHint", { rent: m(annualRentPlanned) }) },
    { key: "net", value: pct(kpis.net), hint: basisYear ? t("yield.basisYear", { year: basisYear }) : "" },
    { key: "roe", value: pct(kpis.roe), hint: kpis.equity != null ? t("yield.equity", { amount: m(kpis.equity) }) : "" },
    { key: "factor", value: kpis.factor == null ? "–" : decimal(kpis.factor, locale), hint: kpis.investment != null ? t("yield.investment", { amount: m(kpis.investment) }) : "" },
  ];
  const rows: { key: string; get: (y: (typeof years)[number]) => number | null; strong?: boolean }[] = [
    { key: "rentCold", get: (y) => y.rentCold },
    { key: "costsOther", get: (y) => -y.costsOther },
    { key: "noi", get: (y) => y.noi, strong: true },
    { key: "nkBalance", get: (y) => y.nkBalance },
    { key: "interest", get: (y) => -y.interest },
    { key: "principal", get: (y) => -y.principal },
    { key: "cashflow", get: (y) => y.cashflow, strong: true },
    { key: "balanceEnd", get: (y) => y.balanceEnd },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="size-4" />
          {t("yield.title")}
        </CardTitle>
        {canWrite && (
          <div className="flex gap-2">
            <PurchaseDialog propertyId={propertyId} price={s(property.purchasePrice)} buildingShare={s(property.buildingSharePct)} purchaseDate={property.purchaseDate} />
            <AcquisitionDialog propertyId={propertyId} />
            <LoanDialog propertyId={propertyId} />
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {property.purchasePrice == null && <p className="text-sm text-muted-foreground">{t("yield.noPurchase")}</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="yield-kpis">
          {kpiTiles.map((k) => (
            <div key={k.key} className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">{t(`yield.kpi.${k.key}`)}</div>
              <div className="text-xl font-semibold">{k.value}</div>
              {k.hint && <div className="text-xs text-muted-foreground">{k.hint}</div>}
            </div>
          ))}
        </div>

        {/* Erwerbsnebenkosten: Teil der Investition, keine laufenden Kosten */}
        {(property.acquisitionCosts.length > 0 || acquisition.total > 0) && (
          <div className="space-y-1.5" data-testid="acquisition-costs">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{t("yield.purchaseCosts")}</span>
              <span className="text-muted-foreground">
                {t("yield.acquisitionTotal", { amount: m(acquisition.total) })}
                {acquisition.financing > 0 && ` · ${t("yield.financingPart", { amount: m(acquisition.financing) })}`}
                {afaSuggestion != null && ` · ${t("yield.afaSuggestion", { amount: m(afaSuggestion) })}`}
              </span>
            </div>
            {property.acquisitionCosts.length === 0 && (
              <div className="rounded-md border px-3 py-1.5 text-sm text-muted-foreground">{t("yield.legacyCosts", { amount: m(acquisition.total) })}</div>
            )}
            {property.acquisitionCosts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
                <span>
                  <span className="font-medium">{t(`acquisitionKind.${a.kind}`)}</span> · {date(a.date, df)}
                  {a.note && <span className="text-muted-foreground"> · {a.note}</span>}
                  {a.paymentId && <Badge variant="outline" className="ml-2">{t("yield.fromBank")}</Badge>}
                </span>
                <span className="flex items-center gap-1">
                  <span className="tabular-nums">{m(Number(a.amount))}</span>
                  {canWrite && (
                    <>
                      <LinkedDocs link={`acquisition:${a.id}`} count={a._count.documents} preset={{ propertyId, category: "RECHNUNG" }} />
                      <AcquisitionDialog propertyId={propertyId} item={{ id: a.id, kind: a.kind, date: a.date, amount: String(a.amount), note: a.note, paymentId: a.paymentId }} />
                      <DeleteButton action={deleteAcquisitionCost} id={a.id} description={a.paymentId ? t("yield.deleteFromBank") : undefined} />
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}

        {loans.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-sm font-medium">{t("yield.loans")}</div>
            {loans.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
                <span>
                  <span className="font-medium">{l.lender}</span> · {m(Number(l.amount))} · {decimal(Number(l.interestRate), locale)} % ·{" "}
                  {Number(l.monthlyPayment) > 0 ? t("yield.ratePerMonth", { rate: m(Number(l.monthlyPayment)) }) : t("yield.interestOnly")}
                  {l.fixedUntil && (
                    <span className={l.fixedUntil.getTime() - now.getTime() < 365 * 86_400_000 ? "ml-1 text-amber-600 dark:text-amber-400" : "ml-1 text-muted-foreground"}>
                      · {t("yield.fixedUntilShort", { date: date(l.fixedUntil, df) })}
                    </span>
                  )}
                </span>
                {canWrite && (
                  <span className="flex items-center">
                    <LoanDialog
                      propertyId={propertyId}
                      loan={{ id: l.id, lender: l.lender, amount: String(l.amount), interestRate: String(l.interestRate), monthlyPayment: String(l.monthlyPayment), startDate: l.startDate, fixedUntil: l.fixedUntil, note: l.note }}
                    />
                    <DeleteButton action={deleteLoan} id={l.id} />
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead />
                {years.map((y) => (
                  <TableHead key={y.year} className="text-right">
                    {y.year}
                    {y.year === now.getUTCFullYear() ? ` (${t("yield.ytd")})` : ""}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} className={r.strong ? "font-medium" : undefined}>
                  <TableCell>{t(`yield.row.${r.key}`)}</TableCell>
                  {years.map((y) => {
                    const v = r.get(y);
                    return (
                      <TableCell key={y.year} className={`text-right tabular-nums ${v != null && v < 0 ? "text-muted-foreground" : ""}`}>
                        {v == null ? "–" : m(v)}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
