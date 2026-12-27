import { getTranslations } from "next-intl/server";
import { MailCheck, Pencil, Plus } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { accountLabel } from "@/lib/cost-account";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { DeleteButton } from "@/components/delete-button";
import { deleteInboundRule, saveInboundRule } from "@/server/actions/inbound";

// Belege per Mail: Regeln je Absender (Einstellungen → E-Mail).

const CATEGORIES = ["RECHNUNG", "ERECHNUNG", "VERTRAG", "ABRECHNUNG", "BRIEF", "SONSTIGES"];

export async function InboundRulesCard({ tenantId }: { tenantId: string }) {
  const t = await getTranslations();
  const [rules, properties, accounts] = await Promise.all([
    prisma.inboundRule.findMany({
      where: { tenantId }, orderBy: { sender: "asc" },
      include: { property: { select: { name: true } }, account: { select: { number: true, name: true } } },
    }),
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.costAccount.findMany({ where: { tenantId, active: true }, orderBy: [{ number: "asc" }, { name: "asc" }], select: { id: true, number: true, name: true } }),
  ]);
  const none = { value: "", label: "—" };
  const propOpts = [none, ...properties.map((p) => ({ value: p.id, label: p.name }))];
  const accOpts = [none, ...accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))];
  const catOpts = CATEGORIES.map((c) => ({ value: c, label: t(`documentCategory.${c}`) }));
  type Rule = (typeof rules)[number];
  const dialog = (rule?: Rule) => (
    <CrudDialog
      trigger={
        rule ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}><Pencil className="size-4" /></Button>
        ) : (
          <Button size="sm" variant="outline" data-testid="inbound-rule-new"><Plus className="size-4" />{t("inboundRule.new")}</Button>
        )
      }
      title={rule ? t("inboundRule.edit") : t("inboundRule.new")}
      action={saveInboundRule}
      submitLabel={t("common.save")}
    >
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <TextField name="sender" label={t("inboundRule.sender")} defaultValue={rule?.sender} />
      <SelectField name="category" label={t("inboundRule.category")} options={catOpts} defaultValue={rule?.category ?? "RECHNUNG"} />
      <SelectField name="propertyId" label={t("inboundRule.property")} options={propOpts} defaultValue={rule?.propertyId ?? (properties.length === 1 ? properties[0].id : "")} />
      <SelectField name="accountId" label={t("inboundRule.account")} options={accOpts} defaultValue={rule?.accountId ?? ""} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="autoImport" value="1" defaultChecked={rule?.autoImport ?? true} className="size-4 accent-primary" />
        {t("inboundRule.autoImport")}
      </label>
    </CrudDialog>
  );

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base"><MailCheck className="size-4" /> {t("inboundRule.title")}</CardTitle>
        {dialog()}
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {rules.length === 0 && <p className="text-muted-foreground">{t("inboundRule.empty")}</p>}
        {rules.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-2 border-b py-1.5 last:border-0" data-testid={`inbound-rule-${r.id}`}>
            <span className="font-medium">{r.sender}</span>
            <span className="text-muted-foreground">
              {[t(`documentCategory.${r.category}`), r.property?.name, r.account && accountLabel(r.account)].filter(Boolean).join(" · ")}
            </span>
            {!r.autoImport && <Badge variant="outline">{t("inboundRule.off")}</Badge>}
            <span className="ml-auto flex items-center gap-1">
              {dialog(r)}
              <DeleteButton action={deleteInboundRule} id={r.id} />
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
