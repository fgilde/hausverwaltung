import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, ArrowLeft, Check, ListChecks, SkipForward } from "lucide-react";
import { requireRole, WRITE_ROLES } from "@/lib/rbac";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { accountOptions } from "@/lib/cost-account";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isAssigned, reviewOptions, reviewQueue } from "@/server/payment-review";
import { acceptNewAmount, reviewCharges, reviewCost, reviewDone, reviewMeasure, reviewPartner, reviewSkip, reviewTransfer } from "@/server/actions/payment-review";

const SEL = "flex h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";
const INP = "flex h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

/** Umsatz-Assistent: Bankumsätze nacheinander prüfen und frei zuordnen. */
export default async function PaymentReviewPage({ searchParams }: { searchParams: Promise<{ skip?: string; err?: string; at?: string }> }) {
  const user = await requireRole(WRITE_ROLES);
  const sp = await searchParams;
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const m = (x: number) => money(x, locale, currency);
  const skip = (sp.skip ?? "").split(",").filter(Boolean);
  const { total, auto, next: p } = await reviewQueue(user.tenantId, skip);

  const header = (
    <div className="flex items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t("review.title")}</h1>
      <div className="flex items-center gap-2">
        <Badge variant="secondary" data-testid="review-count">{t("review.open", { count: total })}</Badge>
        {auto > 0 && (
          <Button variant="outline" size="sm" render={<Link href="/finances/review/auto" />} data-testid="review-auto-link">
            <ListChecks className="size-4" />
            {t("review.autoCount", { count: auto })}
          </Button>
        )}
        <Button variant="ghost" size="sm" render={<Link href="/finances?tab=payments" />}>
          <ArrowLeft className="size-4" />
          {t("review.back")}
        </Button>
      </div>
    </div>
  );
  if (!p) {
    return (
      <div className="space-y-6">
        {header}
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground" data-testid="review-empty">
            {total > 0 ? t("review.onlySkipped", { count: total }) : t("review.allDone")}
            {total > 0 && (
              <div className="mt-4">
                <Button variant="outline" size="sm" render={<Link href="/finances/review" />}>{t("review.restart")}</Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const o = await reviewOptions(user.tenantId, p);
  const inbound = p.direction === "EINGANG";
  const amount = Number(p.amount) + p.splits.reduce((s, x) => s + Number(x.amount), 0);
  const hidden = (
    <>
      <input type="hidden" name="paymentId" value={p.id} />
      <input type="hidden" name="skip" value={skip.join(",")} />
    </>
  );
  const accOpts = accountOptions(o.accounts, (k) => t(`costType.${k}`), null, o.types);
  const expected = p.expectedAmount != null ? Number(p.expectedAmount) : null;
  const assigned = isAssigned(p);
  const chargeLabel = (c: { type: string; period: Date; lease: { unit: { label: string } } | null }) =>
    `${t(`chargeType.${c.type}`)} ${date(c.period, df).slice(3)}${c.lease ? ` · ${c.lease.unit.label}` : ""}`;
  const section = (id: string, title: string, open: boolean, body: React.ReactNode) => (
    <details className="rounded-lg border p-3 [&[open]>summary]:mb-3" open={open} data-testid={`review-${id}`}>
      <summary className="cursor-pointer font-medium">{title}</summary>
      {body}
    </details>
  );
  const costForm = (
    <form action={reviewCost} className="grid gap-3 sm:grid-cols-2">
      {hidden}
      <label className="grid gap-1 text-sm">
        {t("review.property")}
        <select name="propertyId" defaultValue={o.suggest.propertyId} required className={SEL}>
          <option value="">—</option>
          {o.properties.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {t("review.costAccount")}
        <select name="account" defaultValue={o.suggest.account} required className={SEL}>
          <option value="">—</option>
          {accOpts.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {t("review.unit")}
        <select name="unitId" defaultValue={o.suggest.unitId} className={SEL}>
          <option value="">{t("review.wholeProperty")}</option>
          {o.units.map((u) => <option key={u.id} value={u.id}>{`${u.property} · ${u.label}`}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {t("review.umlage")}
        <select name="umlagefaehig" defaultValue={o.suggest.umlagefaehig} className={SEL}>
          <option value="">{t("review.byAccount")}</option>
          <option value="1">{t("common.yes")}</option>
          <option value="0">{t("common.no")}</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {t("keys.method")}
        <select name="keyMethod" defaultValue="" className={SEL}>
          <option value="">{t("expenseRule.asAccount")}</option>
          {["AREA", "HEATING_AREA", "ROOMS", "UNITS", "PERSONS", "CONSUMPTION", "MEA"].map((k) => (
            <option key={k} value={k}>{t(`allocationMethod.${k}`)}</option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {t("contracts.contract")}
        <select name="contractId" defaultValue={o.suggest.contractId} className={SEL}>
          <option value="">{t("keys.none")}</option>
          {o.contracts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm sm:col-span-2">
        {t("review.note")}
        <input name="note" className={INP} />
      </label>
      {(p.counterpartyIban || p.counterparty) && (
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="rule" value="1" />
          {t("review.rule")}
        </label>
      )}
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm">{t("review.assign")}</Button>
        {o.suggest.fromLast && <Badge variant="outline">{t("review.fromLast")}</Badge>}
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      {header}
      <Card data-testid="review-payment">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-baseline justify-between gap-2">
            <span className={inbound ? "text-emerald-600" : "text-red-600"}>
              {inbound ? "+" : "−"}{m(amount)}
            </span>
            <span className="text-sm font-normal text-muted-foreground">
              {date(p.date, df)} · {p.account?.name ?? t("common.none")}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <div className="grid grid-cols-[9rem_1fr] gap-2">
            <span className="text-muted-foreground">{inbound ? t("review.payer") : t("review.payee")}</span>
            <span>
              {p.counterparty || "—"}
              {p.counterpartyIban && <span className="block font-mono text-xs text-muted-foreground">{p.counterpartyIban}</span>}
            </span>
            <span className="text-muted-foreground">{t("review.reference")}</span>
            <span className="break-words">{p.reference || "—"}</span>
            {p.note && (
              <>
                <span className="text-muted-foreground">{t("review.note")}</span>
                <span className="italic">{p.note}</span>
              </>
            )}
            {o.contractor && (
              <>
                <span className="text-muted-foreground">{t("review.contractor")}</span>
                <span>{o.contractor.name}</span>
              </>
            )}
          </div>
          {expected != null && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2" data-testid="review-deviation">
              <AlertTriangle className="size-4 text-amber-600" />
              <span>
                {t("review.expected", { amount: m(expected) })}
                {expected !== 0 && ` (${Number(p.amount) > expected ? "+" : ""}${Math.round(((Number(p.amount) - expected) / expected) * 1000) / 10} %)`}
              </span>
              <form action={acceptNewAmount}>
                {hidden}
                <Button type="submit" size="sm" variant="outline" data-testid="review-accept-amount">{t("review.acceptAmount")}</Button>
              </form>
            </div>
          )}
          {p.contract && (
            <div className="grid grid-cols-[9rem_1fr] gap-2">
              <span className="text-muted-foreground">{t("contracts.contract")}</span>
              <Link href={`/contracts/${p.contract.id}`} className="hover:underline">{p.contract.name}</Link>
            </div>
          )}
          {sp.err && sp.at === p.id && <p className="text-destructive" role="alert">{sp.err}</p>}
        </CardContent>
      </Card>

      {assigned ? (
        <Card data-testid="review-assigned">
          <CardHeader>
            <CardTitle className="text-base">{t("review.auto")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ul className="list-disc pl-5">
              {p.charge && <li>{chargeLabel(p.charge)}: {m(Number(p.amount))}</li>}
              {p.splits.map((s, i) => (
                <li key={i}>{s.charge ? chargeLabel(s.charge) : t("review.rest")}: {m(Number(s.amount))}</li>
              ))}
              {p.costEntry && (
                <li>
                  {p.costEntry.account ? `${p.costEntry.account.number ?? ""} ${p.costEntry.account.name}`.trim() : t(`costType.${p.costEntry.type}`)} · {p.costEntry.property.name}
                </li>
              )}
              {p.expenseRule && !p.costEntry && <li>{t("review.ruleHit", { name: p.expenseRule.name })}</li>}
              {p.measureCost && <li>{t("review.measure")}: {p.measureCost.measure.title}</li>}
              {p.partnerEntry && (
                <li>
                  {t(`partners.type.${p.partnerEntry.type}`)} · {[p.partnerEntry.partner.person.firstName, p.partnerEntry.partner.person.lastName].filter(Boolean).join(" ")}
                </li>
              )}
              {p.transferAccount && <li>{t("review.transfer")}: {p.transferAccount.name}</li>}
            </ul>
            <div className="flex gap-2">
              <form action={reviewDone}>
                {hidden}
                <Button type="submit" size="sm" data-testid="review-ok"><Check className="size-4" />{t("review.ok")}</Button>
              </form>
              <Button variant="outline" size="sm" render={<Link href="/finances?tab=payments" />}>{t("review.change")}</Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {inbound &&
            section(
              "charges",
              t("review.charges"),
              o.charges.some((c) => c.payer || c.exact),
              o.charges.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("review.noCharges")}</p>
              ) : (
                <form action={reviewCharges} className="space-y-2">
                  {hidden}
                  <div className="max-h-80 space-y-1 overflow-y-auto">
                    {o.charges.slice(0, 200).map((c, i) => (
                      <label key={c.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-muted">
                        <input type="checkbox" name="chargeId" value={c.id} defaultChecked={i === 0 && (c.payer || c.exact)} />
                        <span className="w-28 shrink-0">{t(`chargeType.${c.type}`)} {date(c.period, df).slice(3)}</span>
                        <span className="flex-1 truncate">{[c.unit, c.who, c.description].filter(Boolean).join(" · ")}</span>
                        {c.payer && <Badge variant="outline">{t("review.payer")}</Badge>}
                        <span className="w-24 shrink-0 text-right tabular-nums">{m(c.open)}</span>
                      </label>
                    ))}
                  </div>
                  <Button type="submit" size="sm">{t("review.assign")}</Button>
                </form>
              ),
            )}
          {section("cost", inbound ? t("review.credit") : t("review.cost"), !inbound, costForm)}
          {!inbound &&
            o.measures.length > 0 &&
            section(
              "measure",
              t("review.measure"),
              false,
              <form action={reviewMeasure} className="flex flex-wrap items-end gap-2">
                {hidden}
                <select name="measureId" required className={`${SEL} sm:w-96`}>
                  <option value="">—</option>
                  {o.measures.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <Button type="submit" size="sm">{t("review.assign")}</Button>
              </form>,
            )}
          {o.partners.length > 0 &&
            section(
              "partner",
              t("review.partner"),
              false,
              <form action={reviewPartner} className="flex flex-wrap items-end gap-2">
                {hidden}
                <select name="partnerId" required className={`${SEL} sm:w-72`}>
                  <option value="">—</option>
                  {o.partners.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <select name="type" defaultValue={inbound ? "EINLAGE" : "ENTNAHME"} className={`${SEL} sm:w-48`}>
                  {(inbound ? ["EINLAGE"] : ["ENTNAHME", "ERSTATTUNG"]).map((k) => (
                    <option key={k} value={k}>{t(`partners.type.${k}`)}</option>
                  ))}
                </select>
                <Button type="submit" size="sm">{t("review.assign")}</Button>
              </form>,
            )}
          {o.ownAccounts.length > 0 &&
            section(
              "transfer",
              t("review.transfer"),
              false,
              <form action={reviewTransfer} className="flex flex-wrap items-end gap-2">
                {hidden}
                <select name="transferAccountId" required className={`${SEL} sm:w-72`} aria-label={t("review.toAccount")}>
                  <option value="">{t("review.toAccount")}</option>
                  {o.ownAccounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
                <Button type="submit" size="sm">{t("review.assign")}</Button>
              </form>,
            )}
          {section(
            "other",
            t("review.other"),
            false,
            <form action={reviewDone} className="flex flex-wrap items-end gap-2">
              {hidden}
              <input name="note" placeholder={t("review.note")} aria-label={t("review.note")} className={`${INP} sm:w-96`} />
              <Button type="submit" size="sm">{t("review.markDone")}</Button>
            </form>,
          )}
        </div>
      )}

      <form action={reviewSkip}>
        {hidden}
        <Button type="submit" variant="outline" size="sm" data-testid="review-skip">
          <SkipForward className="size-4" />
          {t("review.skip")}
        </Button>
      </form>
    </div>
  );
}
