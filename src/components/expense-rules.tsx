import { getTranslations, getLocale } from "next-intl/server";
import { Plus, Pencil, Repeat, FileCheck } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { BuildingField } from "@/components/building-field";
import { buildingOptions } from "@/server/building-options";
import { DeleteButton } from "@/components/delete-button";
import { ApplyExpenseRulesButton } from "@/components/expense-rules-apply";
import { expenseRuleStats } from "@/server/expense-rules";
import { saveExpenseRule, deleteExpenseRule, bookAnnualInvoice } from "@/server/actions/expense-rules";
import { accountChoice, accountLabel, accountOptions, numbered, type CostAccountLike, type TypeSetting } from "@/lib/cost-account";
import { KeyInputs } from "@/components/key-inputs";
import { RuleParts } from "@/components/rule-parts";
import { loadCostTypes } from "@/server/cost-types";

type Rule = Awaited<ReturnType<typeof loadRules>>[number];
const loadRules = (tenantId: string) =>
  prisma.expenseRule.findMany({
    where: { tenantId },
    include: {
      property: { select: { name: true } }, building: { select: { name: true } }, account: { select: { number: true, name: true } }, contract: { select: { id: true, name: true } },
      key: { select: { id: true, name: true } }, key2: { select: { id: true, name: true } },
      parts: { orderBy: { position: "asc" }, include: { account: { select: { number: true, name: true } }, unit: { select: { label: true } } } },
    },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
  });

type Opt = { value: string; label: string };

async function RuleDialog({ rule, properties, buildings, accounts, types, contracts, units }: { rule?: Rule; properties: Opt[]; buildings: Opt[]; accounts: CostAccountLike[]; types: TypeSetting[]; contracts: Opt[]; units: Opt[] }) {
  const t = await getTranslations();
  const costLabel = (k: string) => t(`costType.${k}`);
  const accountOpts = accountOptions(rule ? accounts.map((a) => (rule.parts.some((x) => x.accountId === a.id) ? { ...a, active: true } : a)) : accounts, costLabel, rule?.accountId, types);
  // eigene Schlüssel nur für das Objekt der Regel (ändert sich das Objekt, gilt wieder „wie Konto“)
  const keys = [rule?.key, rule?.key2].filter((k): k is { id: string; name: string } => !!k);
  return (
    <CrudDialog
      trigger={
        rule ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm" variant="outline">
            <Plus className="size-4" />
            {t("expenseRule.new")}
          </Button>
        )
      }
      title={rule ? t("expenseRule.edit") : t("expenseRule.new")}
      action={saveExpenseRule}
      submitLabel={t("common.save")}
    >
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <TextField name="name" label={t("expenseRule.name")} defaultValue={rule?.name} />
      <SelectField name="propertyId" label={t("units.property")} options={properties} defaultValue={rule?.propertyId} />
      <BuildingField buildings={buildings} defaultValue={rule?.buildingId} hint={t("expenseRule.buildingHint")} />
      <RuleParts
        accounts={accountOpts} units={units}
        initial={rule?.parts.length
          ? rule.parts.map((x) => ({ account: accountChoice({ accountId: x.accountId, type: x.costType }), unitId: x.unitId ?? "", amount: String(rule.parts.length > 1 ? x.amount : (rule.expectedAmount ?? "")) }))
          : [{ account: rule ? accountChoice({ accountId: rule.accountId, type: rule.costType }) : "type:SONSTIGE", unitId: "", amount: rule?.expectedAmount != null ? String(rule.expectedAmount) : "" }]}
      />
      <KeyInputs keys={keys} emptyMethod inheritLabel={t("expenseRule.asAccount")} value={!rule || rule.keyFromAccount ? undefined : rule} />
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="umlagefaehig"
          label={t("expenseRule.umlagefaehig")}
          options={[{ value: "true", label: t("expenseRule.yes") }, { value: "false", label: t("expenseRule.no") }]}
          defaultValue={String(rule?.umlagefaehig ?? true)}
        />
        <SelectField name="contractId" label={t("contracts.contract")} options={[{ value: "", label: t("keys.none") }, ...contracts]} defaultValue={rule?.contractId ?? ""} />
      </div>
      <SelectField
        name="provisional"
        label={t("expenseRule.kind")}
        options={[{ value: "false", label: t("expenseRule.kindFinal") }, { value: "true", label: t("expenseRule.kindProvisional") }]}
        defaultValue={String(rule?.provisional ?? false)}
      />
      <p className="text-xs font-medium">{t("expenseRule.matchTitle")}</p>
      <TextField name="matchIban" label={t("expenseRule.matchIban")} required={false} defaultValue={rule?.matchIban ?? undefined} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="matchName" label={t("expenseRule.matchName")} required={false} defaultValue={rule?.matchName ?? undefined} />
        <TextField name="matchText" label={t("expenseRule.matchText")} required={false} defaultValue={rule?.matchText ?? undefined} />
        <TextField name="tolerancePct" label={t("expenseRule.tolerancePct")} type="number" required={false} defaultValue={rule?.tolerancePct ?? undefined} />
        <SelectField
          name="active"
          label={t("expenseRule.active")}
          options={[{ value: "true", label: t("expenseRule.yes") }, { value: "false", label: t("expenseRule.no") }]}
          defaultValue={String(rule?.active ?? true)}
        />
      </div>
    </CrudDialog>
  );
}

async function InvoiceDialog({ rule, year, sum }: { rule: Rule; year: number; sum: number }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("expenseRule.invoice")} title={t("expenseRule.invoice")}>
          <FileCheck className="size-4" />
        </Button>
      }
      title={`${t("expenseRule.invoice")}: ${rule.name}`}
      action={bookAnnualInvoice}
      submitLabel={t("common.create")}
    >
      <input type="hidden" name="ruleId" value={rule.id} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="year" label={t("expenseRule.year")} type="number" defaultValue={year} />
        <TextField name="amount" label={t("expenseRule.invoiceAmount")} type="number" step="0.01" defaultValue={sum ? sum.toFixed(2) : undefined} />
      </div>
    </CrudDialog>
  );
}

/** Wiederkehrende Ausgaben (Issue 03): Regeln, Zuordnungen des Jahres, Jahresrechnung für Abschläge. */
export async function ExpenseRulesCard({ tenantId, currency }: { tenantId: string; currency: string }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const costLabel = (k: string) => t(`costType.${k}`);
  const year = new Date().getUTCFullYear();
  const [rules, properties, accounts, stats, lastStats, types, contracts, unitRows, buildings] = await Promise.all([
    loadRules(tenantId),
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.costAccount.findMany({ where: { tenantId }, select: { id: true, number: true, name: true, costType: true, active: true, method: true, umlagefaehig: true } }),
    expenseRuleStats(tenantId, year),
    expenseRuleStats(tenantId, year - 1),
    loadCostTypes(tenantId),
    prisma.contract.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true, property: { select: { name: true } } } }),
    prisma.unit.findMany({ where: { tenantId }, orderBy: { label: "asc" }, select: { id: true, label: true, building: { select: { property: { select: { name: true } } } } } }),
    buildingOptions(tenantId, { costs: true }),
  ]);
  const propOpts = properties.map((p) => ({ value: p.id, label: p.name }));
  const units = unitRows.map((u) => ({ value: u.id, label: properties.length > 1 ? `${u.building.property.name} · ${u.label}` : u.label }));
  const contractOpts = contracts.map((c) => ({ value: c.id, label: c.property ? `${c.name} · ${c.property.name}` : c.name }));
  const typeNo = new Map(types.map((x) => [x.type as string, x.number]));
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Repeat className="size-4" />
            {t("expenseRule.title")}
          </CardTitle>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rules.length > 0 && <ApplyExpenseRulesButton />}
          {propOpts.length > 0 && <RuleDialog properties={propOpts} buildings={buildings} accounts={accounts} types={types} contracts={contractOpts} units={units} />}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {rules.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">{t("expenseRule.empty")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("expenseRule.name")}</TableHead>
                <TableHead>{t("units.property")}</TableHead>
                <TableHead>{t("costAccounts.account")}</TableHead>
                <TableHead>{t("expenseRule.matchTitle")}</TableHead>
                <TableHead className="text-right">{year - 1}</TableHead>
                <TableHead className="text-right">{year}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => {
                const cur = stats.get(r.id);
                const last = lastStats.get(r.id);
                const cell = (s?: { count: number; sum: number }) => (s ? `${money(s.sum, locale, currency)} (${s.count}×)` : "–");
                return (
                  <TableRow key={r.id} className={r.active ? undefined : "opacity-60"}>
                    <TableCell className="font-medium">
                      {r.name}
                      {r.provisional && <Badge variant="outline" className="ml-2">{t("expenseRule.provisionalBadge")}</Badge>}
                    </TableCell>
                    <TableCell>
                      {r.property.name}
                      {r.building && <span className="block text-xs text-muted-foreground">{t("statements.onlyBuilding", { name: r.building.name })}</span>}
                    </TableCell>
                    <TableCell>
                      {(r.parts.length ? r.parts : [{ id: r.id, account: r.account, costType: r.costType, unit: null, amount: null }]).map((x) => (
                        <span key={x.id} className="block">
                          {x.account ? accountLabel(x.account) : numbered(typeNo.get(x.costType), costLabel(x.costType))}
                          {x.unit && ` · ${x.unit.label}`}
                          {r.parts.length > 1 && <span className="tabular-nums text-muted-foreground"> {money(Number(x.amount), locale, currency)}</span>}
                        </span>
                      ))}
                      {r.contract && <span className="block text-xs text-muted-foreground">{r.contract.name}</span>}
                      {!r.umlagefaehig && <span className="text-xs text-muted-foreground"> · {t("expenseRule.notAllocable")}</span>}
                    </TableCell>
                    <TableCell className="max-w-64 truncate text-xs text-muted-foreground">
                      {[r.matchIban, r.matchName, r.matchText && `„${r.matchText}“`].filter(Boolean).join(" · ")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{cell(last)}</TableCell>
                    <TableCell className="text-right tabular-nums">{cell(cur)}</TableCell>
                    <TableCell className="text-right">
                      <span className="inline-flex items-center">
                        {r.provisional && <InvoiceDialog rule={r} year={year - 1} sum={last?.sum ?? 0} />}
                        <RuleDialog rule={r} properties={propOpts} buildings={buildings} accounts={accounts} types={types} contracts={contractOpts} units={units} />
                        <DeleteButton action={deleteExpenseRule} id={r.id} />
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
