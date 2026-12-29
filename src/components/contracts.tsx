import { getLocale, getTranslations } from "next-intl/server";
import { Pencil, Plus } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CrudDialog } from "@/components/crud-dialog";
import { SelectField, TextField } from "@/components/form-fields";
import { saveContract } from "@/server/actions/contracts";
import { CONTRACT_KINDS, noticeDeadline } from "@/lib/contracts";
import { accountOptions } from "@/lib/cost-account";
import { loadCostTypes } from "@/server/cost-types";
import { BuildingField } from "@/components/building-field";
import { buildingOptions } from "@/server/building-options";

type Opt = { value: string; label: string };
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);

export type ContractEdit = {
  id: string; kind: string; name: string; propertyId: string | null; buildingId?: string | null; contractorId: string | null; customerNo: string | null; contractNo: string | null;
  iban: string | null; amount: unknown; interval: number | null; startDate: Date | null; endDate: Date | null; noticeMonths: number | null;
  accountChoice: string | null; note: string | null; active: boolean;
};

/** Vertrag anlegen bzw. bearbeiten. */
export async function ContractDialog({ tenantId, contract, propertyId }: { tenantId: string; contract?: ContractEdit; propertyId?: string }) {
  const t = await getTranslations();
  const [properties, contractors, accounts, types, buildings] = await Promise.all([
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.contractor.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true, trade: true } }),
    prisma.costAccount.findMany({ where: { tenantId }, select: { id: true, number: true, name: true, costType: true, active: true } }),
    loadCostTypes(tenantId),
    buildingOptions(tenantId, { propertyId: contract?.propertyId ?? propertyId }),
  ]);
  const none: Opt = { value: "", label: t("keys.none") };
  return (
    <CrudDialog
      trigger={
        contract ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")} data-testid="contract-edit">
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm" data-testid="contract-add">
            <Plus className="size-4" />
            {t("contracts.add")}
          </Button>
        )
      }
      title={contract ? t("contracts.edit") : t("contracts.add")}
      action={saveContract}
      submitLabel={contract ? t("common.save") : t("common.create")}
    >
      {contract && <input type="hidden" name="id" value={contract.id} />}
      <div className="grid grid-cols-[1fr_12rem] gap-3">
        <TextField name="name" label={t("contracts.name")} defaultValue={contract?.name} />
        <SelectField
          name="kind"
          label={t("contracts.kind")}
          options={CONTRACT_KINDS.filter((k) => k !== "VERSICHERUNG").map((k) => ({ value: k, label: t(`contracts.kinds.${k}`) }))}
          defaultValue={contract?.kind ?? "DIENSTLEISTUNG"}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField name="propertyId" label={t("units.property")} options={[none, ...properties.map((p) => ({ value: p.id, label: p.name }))]} defaultValue={contract?.propertyId ?? propertyId ?? ""} />
        <BuildingField buildings={buildings} defaultValue={contract?.buildingId} />
        <SelectField
          name="contractorId"
          label={t("contracts.provider")}
          options={[none, ...contractors.map((c) => ({ value: c.id, label: c.trade ? `${c.name} (${c.trade})` : c.name }))]}
          defaultValue={contract?.contractorId ?? ""}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField name="customerNo" label={t("contracts.customerNo")} required={false} defaultValue={contract?.customerNo ?? undefined} />
        <TextField name="contractNo" label={t("contracts.contractNo")} required={false} defaultValue={contract?.contractNo ?? undefined} />
      </div>
      <TextField name="iban" label={t("contracts.iban")} required={false} defaultValue={contract?.iban ?? undefined} />
      <div className="grid grid-cols-2 gap-3">
        <TextField name="amount" label={t("contracts.amount")} type="number" step="0.01" required={false} defaultValue={contract?.amount != null ? String(contract.amount) : undefined} />
        <SelectField
          name="interval"
          label={t("contracts.interval")}
          options={[none, ...[1, 2, 3, 6, 12].map((n) => ({ value: String(n), label: t(`contracts.every.${n}`) }))]}
          defaultValue={contract?.interval != null ? String(contract.interval) : ""}
        />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <TextField name="startDate" label={t("contracts.start")} type="date" required={false} defaultValue={iso(contract?.startDate)} />
        <TextField name="endDate" label={t("contracts.end")} type="date" required={false} defaultValue={iso(contract?.endDate)} />
        <TextField name="noticeMonths" label={t("contracts.noticeMonths")} type="number" required={false} defaultValue={contract?.noticeMonths ?? undefined} />
      </div>
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <SelectField
          name="accountChoice"
          label={t("costAccounts.account")}
          options={[none, ...accountOptions(accounts, (k) => t(`costType.${k}`), null, types)]}
          defaultValue={contract?.accountChoice ?? ""}
        />
        <SelectField
          name="active"
          label={t("contracts.active")}
          options={[{ value: "true", label: t("common.yes") }, { value: "false", label: t("common.no") }]}
          defaultValue={String(contract?.active ?? true)}
        />
      </div>
      <TextField name="note" label={t("rentComponent.note")} required={false} defaultValue={contract?.note ?? undefined} />
    </CrudDialog>
  );
}

/** Objekt, bei einem Haus „Objekt · Haus“ (Objekt mit mehreren Häusern). */
const placeName = (property: string | null | undefined, building: string | null | undefined) =>
  property ? (building ? `${property} · ${building}` : property) : null;

type Row = {
  key: string; kind: string; name: string; sub: string | null; property: string | null; provider: string | null;
  amount: number | null; per: string | null; end: Date | null; notice: Date | null; next: Date | null; href: string; active: boolean; payments: number;
};

/**
 * Gemeinsame Vertragsliste: eigene Verträge, Versicherungen und Wartungsverträge, filterbar nach Art.
 * Mit `propertyId` nur die des Objekts.
 */
export async function ContractsList({ tenantId, propertyId, kind, canWrite }: { tenantId: string; propertyId?: string; kind?: string; canWrite: boolean }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(tenantId);
  const where = { tenantId, ...(propertyId ? { propertyId } : {}) };
  const [contracts, insurances, maintenance] = await Promise.all([
    prisma.contract.findMany({
      where,
      include: { property: { select: { name: true } }, building: { select: { name: true } }, contractor: { select: { name: true } }, _count: { select: { payments: true } } },
    }),
    prisma.insurance.findMany({ where, include: { property: { select: { name: true } }, building: { select: { name: true } } } }),
    prisma.maintenanceContract.findMany({ where, include: { property: { select: { name: true } }, building: { select: { name: true } }, contractor: { select: { name: true } } } }),
  ]);
  const rows: Row[] = [
    ...contracts.map((c) => ({
      key: c.id, kind: c.kind, name: c.name, sub: c.customerNo ? `${t("contracts.customerNo")} ${c.customerNo}` : null, property: placeName(c.property?.name, c.building?.name),
      provider: c.contractor?.name ?? null, amount: c.amount == null ? null : Number(c.amount), per: c.interval ? t(`contracts.every.${c.interval}`) : null,
      end: c.endDate, notice: c.endDate ? noticeDeadline(c.endDate, c.noticeMonths) : null, next: null, href: `/contracts/${c.id}`, active: c.active, payments: c._count.payments,
    })),
    ...insurances.map((i) => ({
      key: i.id, kind: "VERSICHERUNG", name: t(`insuranceType.${i.type}`), sub: i.policyNo, property: placeName(i.property.name, i.building?.name), provider: i.insurer,
      amount: Number(i.premium), per: t("contracts.every.12"), end: i.endDate, notice: null, next: null, href: "/insurance", active: !i.endDate || i.endDate >= new Date(), payments: 0,
    })),
    ...maintenance.map((m) => ({
      key: m.id, kind: "WARTUNG", name: m.title, sub: null, property: placeName(m.property.name, m.building?.name), provider: m.contractor?.name ?? null,
      amount: null, per: t("contracts.everyN", { n: m.intervalMonths }), end: null, notice: null, next: m.nextDue, href: "/tickets", active: true, payments: 0,
    })),
  ]
    .filter((r) => !kind || r.kind === kind)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const counts = new Map<string, number>();
  for (const r of [...contracts.map((c) => c.kind), ...insurances.map(() => "VERSICHERUNG"), ...maintenance.map(() => "WARTUNG")]) counts.set(r, (counts.get(r) ?? 0) + 1);
  const base = propertyId ? `/properties/${propertyId}/contracts` : "/contracts";
  const now = new Date();

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div className="flex flex-wrap gap-1" data-testid="contract-filter">
          <Button size="sm" variant={!kind ? "secondary" : "ghost"} render={<Link href={base} />}>
            {t("common.all")} ({contracts.length + insurances.length + maintenance.length})
          </Button>
          {CONTRACT_KINDS.filter((k) => counts.get(k)).map((k) => (
            <Button key={k} size="sm" variant={kind === k ? "secondary" : "ghost"} render={<Link href={`${base}?kind=${k}`} />}>
              {t(`contracts.kinds.${k}`)} ({counts.get(k)})
            </Button>
          ))}
        </div>
        {canWrite && <ContractDialog tenantId={tenantId} propertyId={propertyId} />}
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">{t("contracts.empty")}</p>
        ) : (
          <Table data-testid="contract-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("contracts.name")}</TableHead>
                <TableHead>{t("contracts.kind")}</TableHead>
                {!propertyId && <TableHead>{t("units.property")}</TableHead>}
                <TableHead>{t("contracts.provider")}</TableHead>
                <TableHead className="text-right">{t("contracts.amount")}</TableHead>
                <TableHead>{t("contracts.deadline")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const due = r.notice ?? r.next ?? r.end;
                const soon = due && due >= now && +due - +now < 90 * 86_400_000;
                return (
                  <TableRow key={r.key} className={r.active ? undefined : "opacity-60"} data-testid={`contract-row-${r.key}`}>
                    <TableCell>
                      <Link href={r.href} className="font-medium hover:underline">{r.name}</Link>
                      {r.sub && <span className="block text-xs text-muted-foreground">{r.sub}</span>}
                    </TableCell>
                    <TableCell><Badge variant="outline">{t(`contracts.kinds.${r.kind}`)}</Badge></TableCell>
                    {!propertyId && <TableCell>{r.property ?? "–"}</TableCell>}
                    <TableCell>{r.provider ?? "–"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.amount != null ? money(r.amount, locale, currency) : "–"}
                      {r.per && <span className="block text-xs text-muted-foreground">{r.per}</span>}
                    </TableCell>
                    <TableCell className={soon ? "font-medium text-amber-600" : undefined}>
                      {r.notice ? `${t("contracts.noticeBy")} ${date(r.notice, df)}` : r.next ? `${t("contracts.nextDue")} ${date(r.next, df)}` : r.end ? `${t("contracts.endsOn")} ${date(r.end, df)}` : "–"}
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

