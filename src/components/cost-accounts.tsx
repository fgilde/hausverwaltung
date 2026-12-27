import { getLocale, getTranslations } from "next-intl/server";
import { Link2, Pencil, Plus, Upload } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { DeleteButton } from "@/components/delete-button";
import { COST_TYPES, accountDefaults, noteMatches, type KeyDefault, type TypeSetting } from "@/lib/cost-account";
import { money } from "@/lib/format";
import { saveCostAccount, saveCostTypeSetting, deleteCostAccount, importCostAccounts, assignAccountByNote } from "@/server/actions/cost-accounts";
import { KeyInputs } from "@/components/key-inputs";
import { loadCostTypes } from "@/server/cost-types";

type Account = {
  id: string; number: number | null; name: string; costType: string; active: boolean; umlagefaehig: boolean | null; method: string | null;
  method2: string | null; share1Pct: number | null; s35aKind: string | null; s35aPct: number | null;
};

/** Standardkonto (Kostenart): Nummer, Umlagefähigkeit, Schlüssel und § 35a. */
async function TypeDialog({ setting }: { setting: TypeSetting }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")} data-testid={`type-edit-${setting.type}`}>
          <Pencil className="size-4" />
        </Button>
      }
      title={`${t("costAccounts.editType")}: ${t(`costType.${setting.type}`)}`}
      action={saveCostTypeSetting}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="type" value={setting.type} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="number" label={t("costAccounts.number")} type="number" required={false} defaultValue={setting.number ?? undefined} />
        <SelectField
          name="umlagefaehig"
          label={t("costAccounts.umlagefaehig")}
          options={[{ value: "true", label: t("common.yes") }, { value: "false", label: t("common.no") }]}
          defaultValue={String(setting.umlagefaehig)}
        />
      </div>
      <KeyInputs value={setting} s35a="pct" />
    </CrudDialog>
  );
}

async function AccountDialog({ account }: { account?: Account }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        account ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm">
            <Plus className="size-4" />
            {t("costAccounts.new")}
          </Button>
        )
      }
      title={account ? t("costAccounts.edit") : t("costAccounts.new")}
      action={saveCostAccount}
      submitLabel={t("common.save")}
    >
      {account && <input type="hidden" name="id" value={account.id} />}
      <div className="grid grid-cols-3 gap-4">
        <TextField name="number" label={t("costAccounts.number")} type="number" required={false} defaultValue={account?.number ?? undefined} />
        <div className="col-span-2">
          <TextField name="name" label={t("costAccounts.name")} defaultValue={account?.name} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="costType"
          label={t("costAccounts.costType")}
          options={COST_TYPES.map((c) => ({ value: c, label: t(`costType.${c}`) }))}
          defaultValue={account?.costType ?? "SONSTIGE"}
        />
        <SelectField
          name="active"
          label={t("costAccounts.active")}
          options={[{ value: "true", label: t("common.yes") }, { value: "false", label: t("common.no") }]}
          defaultValue={String(account?.active ?? true)}
        />
      </div>
      {/* Vorgaben für neue Kostenpositionen (#206); leer = wie Kostenart */}
      <SelectField
        name="umlagefaehig"
        label={t("costAccounts.umlagefaehig")}
        options={[{ value: "", label: t("costAccounts.inherited") }, { value: "true", label: t("common.yes") }, { value: "false", label: t("common.no") }]}
        defaultValue={account?.umlagefaehig == null ? "" : String(account.umlagefaehig)}
      />
      <KeyInputs
        emptyMethod
        s35a="pct-inherit"
        value={account ? { ...account, s35aKind: account.s35aKind ?? (account.s35aPct === 0 ? "NONE" : null) } : undefined}
      />
    </CrudDialog>
  );
}

async function ImportDialog() {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm" variant="outline">
          <Upload className="size-4" />
          {t("costAccounts.import")}
        </Button>
      }
      title={t("costAccounts.import")}
      action={importCostAccounts}
      submitLabel={t("costAccounts.import")}
    >
      <TextField name="file" label={t("costAccounts.file")} type="file" />
    </CrudDialog>
  );
}

/** Positionen mit „Konto <Nummer>“ in der Notiz zuordnen, mit Vorschau (#203). */
async function AssignDialog({ account, preview }: { account: Account; preview: ReturnType<typeof noteMatches> }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const m = (n: number) => money(n, locale);
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("costAccounts.assign")} title={t("costAccounts.assign")} data-testid={`assign-${account.number}`}>
          <Link2 className="size-4" />
        </Button>
      }
      title={`${t("costAccounts.assign")}: ${account.number} ${account.name}`}
      action={assignAccountByNote}
      submitLabel={t("costAccounts.assign")}
    >
      <input type="hidden" name="id" value={account.id} />
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>{t("costAccounts.assignMatch")}</TableCell>
            <TableCell className="text-right tabular-nums" data-testid="assign-match">{preview.match.length}</TableCell>
            <TableCell className="text-right tabular-nums">{m(preview.matchSum)}</TableCell>
          </TableRow>
          {preview.conflict.length > 0 && (
            <TableRow className="text-destructive">
              <TableCell>{t("costAccounts.assignConflict")}</TableCell>
              <TableCell className="text-right tabular-nums" data-testid="assign-conflict">{preview.conflict.length}</TableCell>
              <TableCell className="text-right tabular-nums">{m(preview.conflictSum)}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </CrudDialog>
  );
}

/** Kontenplan (#202): Standardkonten der Kostenarten und eigene Konten, gemeinsam nach Nummer. */
export async function CostAccountsTab({ tenantId }: { tenantId: string }) {
  const t = await getTranslations();
  const [accounts, usage, typeUsage, open, types] = await Promise.all([
    prisma.costAccount.findMany({ where: { tenantId }, orderBy: [{ number: "asc" }, { name: "asc" }] }),
    prisma.costEntry.groupBy({ by: ["accountId"], where: { tenantId, accountId: { not: null } }, _count: true }),
    prisma.costEntry.groupBy({ by: ["type"], where: { tenantId, accountId: null }, _count: true }),
    // Positionen ohne Konto mit Kontonummer in der Notiz (Import aus Altprogramm, #203)
    prisma.costEntry.findMany({ where: { tenantId, accountId: null, note: { startsWith: "Konto " } }, select: { id: true, note: true, type: true, amount: true } }),
    loadCostTypes(tenantId),
  ]);
  const used = new Map(usage.map((u) => [u.accountId, u._count]));
  const typeUsed = new Map(typeUsage.map((u) => [u.type as string, u._count]));
  const openCosts = open.map((c) => ({ ...c, amount: Number(c.amount) }));
  const defaults = accountDefaults(accounts, types);
  const key = (m: string | null) => (m ? t(`allocationMethod.${m}`) : "–");
  const keyText = (d: KeyDefault | undefined) =>
    !d?.method ? "–" : d.method2 ? `${d.share1Pct ?? 50} % ${key(d.method)} / ${100 - Number(d.share1Pct ?? 50)} % ${key(d.method2)}` : key(d.method);
  const s35aText = (d: KeyDefault | undefined) =>
    d?.s35aKind ? `${t(`keys.${d.s35aKind}`)}${d.s35aPct && d.s35aPct !== "100" ? ` (${d.s35aPct} %)` : ""}` : "–";
  const yesNo = (v: string | null | undefined) => (v == null ? "–" : v === "true" ? t("common.yes") : t("common.no"));
  // eine Liste: Standardkonten und eigene Konten nach Nummer, ohne Nummer zuletzt
  const rows = [
    ...types.map((x) => ({ kind: "type" as const, n: x.number, name: t(`costType.${x.type}`), x })),
    ...accounts.map((a) => ({ kind: "acc" as const, n: a.number, name: a.name, a })),
  ].sort((p, q) => (p.n ?? Infinity) - (q.n ?? Infinity) || p.name.localeCompare(q.name));
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">{t("costAccounts.title")}</CardTitle>
        <div className="flex gap-2">
          <ImportDialog />
          <AccountDialog />
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <Table data-testid="chart-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">{t("costAccounts.number")}</TableHead>
              <TableHead>{t("costAccounts.name")}</TableHead>
              <TableHead>{t("costAccounts.costType")}</TableHead>
              <TableHead>{t("costAccounts.umlagefaehig")}</TableHead>
              <TableHead>{t("costAccounts.method")}</TableHead>
              <TableHead>{t("costAccounts.s35a")}</TableHead>
              <TableHead className="text-right">{t("costAccounts.entries")}</TableHead>
              <TableHead className="w-24 text-right">{t("common.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              if (r.kind === "type") {
                const d = defaults[`type:${r.x.type}`];
                return (
                  <TableRow key={`type:${r.x.type}`} data-testid={`chart-type-${r.x.type}`}>
                    <TableCell className="tabular-nums">{r.x.number ?? "–"}</TableCell>
                    <TableCell className="whitespace-normal font-medium">
                      <a href={`?tab=ea&g=${encodeURIComponent(`type:${r.x.type}`)}#ea-journal`} className="hover:underline">{r.name}</a>{" "}
                      <Badge variant="outline">{t("costAccounts.standard")}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.name}</TableCell>
                    <TableCell>{yesNo(d?.umlagefaehig)}</TableCell>
                    <TableCell>{keyText(d)}</TableCell>
                    <TableCell className="whitespace-normal">{s35aText(d)}</TableCell>
                    <TableCell className="text-right tabular-nums">{typeUsed.get(r.x.type) ?? 0}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <TypeDialog setting={r.x} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              }
              const a = r.a;
              const d = defaults[`acc:${a.id}`];
              const inh = "text-muted-foreground";
              return (
                <TableRow key={a.id} className={a.active ? "" : "text-muted-foreground"} data-testid={`chart-acc-${a.number ?? a.id}`}>
                  <TableCell className="tabular-nums">{a.number ?? "–"}</TableCell>
                  <TableCell className="whitespace-normal font-medium">
                    <a href={`?tab=ea&g=${encodeURIComponent(`acc:${a.id}`)}#ea-journal`} className="hover:underline" data-testid={`account-detail-${a.number ?? a.id}`}>
                      {a.name}
                    </a>{" "}
                    {!a.active && <Badge variant="outline">{t("costAccounts.inactive")}</Badge>}
                  </TableCell>
                  <TableCell>{t(`costType.${a.costType}`)}</TableCell>
                  <TableCell className={a.umlagefaehig == null ? inh : ""}>{yesNo(d?.umlagefaehig)}</TableCell>
                  <TableCell className={a.method == null ? inh : ""}>{keyText(d)}</TableCell>
                  <TableCell className={`whitespace-normal ${a.s35aKind == null && a.s35aPct == null ? inh : ""}`}>{s35aText(d)}</TableCell>
                  <TableCell className="text-right tabular-nums">{used.get(a.id) ?? 0}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      {(() => {
                        const preview = noteMatches(a, openCosts);
                        return preview.match.length + preview.conflict.length > 0 ? <AssignDialog account={a} preview={preview} /> : null;
                      })()}
                      <AccountDialog account={a} />
                      <DeleteButton action={deleteCostAccount} id={a.id} />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
