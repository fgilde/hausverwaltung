import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DeleteButton } from "@/components/delete-button";
import { PropertyNav } from "@/components/property-nav";
import { KeyDialog, KeySettingDialog, KeyValueDialog, PersonsDialog, fixed } from "@/components/allocation-keys";
import { deleteAllocationKey } from "@/server/actions/allocation-keys";
import { loadKeyOverview } from "@/server/key-overview";
import { loadAccountContext } from "@/server/cost-types";
import { accountDefaults, accountOptions, defaultValues, type KeyDefault } from "@/lib/cost-account";

export default async function PropertyKeysPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ at?: string }> }) {
  const { id } = await params;
  const { at: atParam } = await searchParams;
  const user = await requireUser();
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const property = await prisma.property.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true, name: true } });
  if (!property) notFound();

  const parsed = atParam ? new Date(`${atParam}T00:00:00Z`) : null;
  const at = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const [ov, ctx] = await Promise.all([loadKeyOverview(user.tenantId, id, at), loadAccountContext(user.tenantId, id)]);

  const n = (v: number | null | undefined, digits = 2) => (v == null ? "–" : fixed(v, locale, digits));
  const pct = (v: number | null | undefined, total: number) => (v != null && total > 0 ? `${fixed((v / total) * 100, locale, 1)} %` : "");
  const Cell = ({ v, total, digits, children }: { v: number | null | undefined; total: number; digits?: number; children?: React.ReactNode }) => (
    <TableCell className="text-right">
      <div className="tabular-nums">{children ?? n(v, digits)}</div>
      <div className="text-xs text-muted-foreground tabular-nums">{pct(v, total)}</div>
    </TableCell>
  );

  // Schlüssel je Konto: Vorgabe laut Kontenplan und wirksam in diesem Objekt
  const base = accountDefaults(ctx.accounts, ctx.types);
  const keyNames = new Map(ctx.keys.map((k) => [k.id, k.name]));
  const keyLabel = (enc: string | null | undefined) =>
    !enc ? "–" : enc.startsWith("KEY:") ? (keyNames.get(enc.slice(4)) ?? t("allocationMethod.KEY")) : t(`allocationMethod.${enc}`);
  const keyText = (d: KeyDefault | undefined) => {
    if (!d?.method) return "–";
    if (!d.method2) return keyLabel(d.method);
    const p = Number(d.share1Pct ?? 50);
    return `${p} % ${keyLabel(d.method)} / ${100 - p} % ${keyLabel(d.method2)}`;
  };
  const overridden = new Set(ctx.overrides.map((o) => o.choice));
  const accounts = accountOptions(ctx.accounts, (k) => t(`costType.${k}`), null, ctx.types);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Button variant="ghost" size="sm" render={<Link href="/properties" />}>
          <ArrowLeft className="size-4" />
          {t("properties.title")}
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">{property.name}</h1>
      </div>
      <PropertyNav propertyId={id} active="keys" />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("propertyNav.keys")}</CardTitle>
          {canWrite && <KeyDialog propertyId={id} />}
        </CardHeader>
        <CardContent className="p-0">
          <Table data-testid="key-list">
            <TableHeader>
              <TableRow>
                <TableHead>{t("allocKeys.key")}</TableHead>
                <TableHead>{t("allocKeys.unitLabel")}</TableHead>
                <TableHead className="text-right">{t("allocKeys.total")}</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                { label: t("allocationMethod.AREA"), unit: "m²", total: n(ov.totals.area) },
                { label: t("allocationMethod.HEATING_AREA"), unit: "m²", total: n(ov.totals.heatingArea) },
                { label: t("allocationMethod.ROOMS"), unit: "", total: n(ov.totals.rooms, 1) },
                { label: t("allocationMethod.UNITS"), unit: "", total: String(ov.totals.units) },
                { label: t("allocationMethod.PERSONS"), unit: "", total: n(ov.totals.persons, 0) },
                { label: t("allocationMethod.MEA"), unit: "", total: ov.totals.mea > 0 ? n(ov.totals.mea) : "–" },
              ].map((k) => (
                <TableRow key={k.label}>
                  <TableCell className="font-medium">{k.label}</TableCell>
                  <TableCell className="text-muted-foreground">{k.unit}</TableCell>
                  <TableCell className="text-right tabular-nums">{k.total}</TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {ov.keys.map((k) => (
                <TableRow key={k.id} data-testid={`key-own-${k.id}`}>
                  <TableCell className="font-medium">
                    {k.name}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">{t("allocKeys.ownBadge")}</span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{k.unitLabel}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(ov.totals.keys[k.id], k.decimals)}</TableCell>
                  <TableCell>
                    {canWrite && (
                      <div className="flex justify-end">
                        <KeyDialog propertyId={id} value={k} />
                        <DeleteButton action={deleteAllocationKey} id={k.id} description={k.used ? t("allocKeys.deleteUsed", { count: k.used }) : undefined} />
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{t("allocKeys.values")}</CardTitle>
          <form className="flex items-center gap-2 text-sm">
            <label htmlFor="at" className="text-muted-foreground">{t("allocKeys.at")}</label>
            <input id="at" name="at" type="date" defaultValue={at.toISOString().slice(0, 10)} className="h-8 rounded-md border bg-transparent px-2" />
            <Button type="submit" size="sm" variant="outline">{t("common.apply")}</Button>
          </form>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table data-testid="key-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("allocKeys.unit")}</TableHead>
                <TableHead className="text-right">{t("allocationMethod.AREA")}</TableHead>
                <TableHead className="text-right">{t("allocationMethod.HEATING_AREA")}</TableHead>
                <TableHead className="text-right">{t("allocationMethod.ROOMS")}</TableHead>
                <TableHead className="text-right">{t("allocationMethod.UNITS")}</TableHead>
                <TableHead className="text-right">{t("allocationMethod.PERSONS")}</TableHead>
                <TableHead className="text-right">{t("allocationMethod.MEA")}</TableHead>
                {ov.keys.map((k) => (
                  <TableHead key={k.id} className="text-right">
                    {k.name}
                    {k.unitLabel && <span className="font-normal text-muted-foreground"> ({k.unitLabel})</span>}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ov.rows.map((r) => (
                <TableRow key={r.id} data-testid={`key-row-${r.id}`}>
                  <TableCell>
                    <Link href={`/units/${r.id}`} className="font-medium hover:underline">{r.label}</Link>
                    <div className="text-xs text-muted-foreground">{r.lease ? r.lease.renters || t("allocKeys.leased") : t("allocKeys.vacant")}</div>
                  </TableCell>
                  <Cell v={r.area} total={ov.totals.area} />
                  <Cell v={r.heatingArea ?? r.area} total={ov.totals.heatingArea}>
                    {r.heatingArea == null ? <span className="text-muted-foreground">{n(r.area)}</span> : n(r.heatingArea)}
                  </Cell>
                  <Cell v={r.rooms} total={ov.totals.rooms} digits={1} />
                  <Cell v={1} total={ov.totals.units} digits={0} />
                  <Cell v={r.persons} total={ov.totals.persons} digits={0}>
                    {r.lease && canWrite ? (
                      <PersonsDialog lease={r.lease} current={r.persons} title={`${t("allocationMethod.PERSONS")} · ${r.label}`} df={df} />
                    ) : (
                      n(r.persons, 0)
                    )}
                  </Cell>
                  <Cell v={r.mea} total={ov.totals.mea} />
                  {ov.keys.map((k) => (
                    <Cell key={k.id} v={r.keys[k.id]?.value} total={ov.totals.keys[k.id]} digits={k.decimals}>
                      {canWrite ? (
                        <KeyValueDialog
                          keyId={k.id} unitId={r.id} title={`${k.name} · ${r.label}`} history={r.keys[k.id]?.history ?? []}
                          current={r.keys[k.id]?.value ?? null} decimals={k.decimals} df={df} locale={locale}
                        />
                      ) : (
                        n(r.keys[k.id]?.value, k.decimals)
                      )}
                    </Cell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>{t("allocKeys.total")}</TableCell>
                <TableCell className="text-right tabular-nums">{n(ov.totals.area)}</TableCell>
                <TableCell className="text-right tabular-nums">{n(ov.totals.heatingArea)}</TableCell>
                <TableCell className="text-right tabular-nums">{n(ov.totals.rooms, 1)}</TableCell>
                <TableCell className="text-right tabular-nums">{ov.totals.units}</TableCell>
                <TableCell className="text-right tabular-nums">{n(ov.totals.persons, 0)}</TableCell>
                <TableCell className="text-right tabular-nums">{n(ov.totals.mea)}</TableCell>
                {ov.keys.map((k) => (
                  <TableCell key={k.id} className="text-right tabular-nums">{n(ov.totals.keys[k.id], k.decimals)}</TableCell>
                ))}
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>

      <details className="rounded-xl border" data-testid="key-accounts-box">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{t("allocKeys.perAccount")}</summary>
        <div className="border-t">
          <Table data-testid="key-accounts">
            <TableHeader>
              <TableRow>
                <TableHead>{t("costAccounts.account")}</TableHead>
                <TableHead>{t("allocKeys.planDefault")}</TableHead>
                <TableHead>{t("allocKeys.inProperty")}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((a) => {
                const own = overridden.has(a.value);
                return (
                  <TableRow key={a.value} data-testid={`keyacc-${a.value}`}>
                    <TableCell>{a.label}</TableCell>
                    <TableCell className="text-muted-foreground">{keyText(base[a.value])}</TableCell>
                    <TableCell>
                      {own ? (
                        <span className="inline-flex items-center gap-1.5">
                          {keyText(ctx.defaults[a.value])}
                          <Badge variant="secondary">{t("allocKeys.overridden")}</Badge>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{t("allocKeys.asPlan")}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {canWrite && (
                        <KeySettingDialog
                          propertyId={id} choice={a.value} title={a.label} keys={ctx.keys}
                          value={defaultValues(ctx.defaults[a.value]) ?? {}} overridden={own}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </details>
    </div>
  );
}
