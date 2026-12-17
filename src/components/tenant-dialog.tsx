import { getTranslations } from "next-intl/server";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField } from "@/components/form-fields";
import { createTenant, updateTenant } from "@/server/actions/tenants";

export async function TenantDialog() {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm">
          <Plus className="size-4" />
          {t("tenants.new")}
        </Button>
      }
      title={t("tenants.new")}
      action={createTenant}
      submitLabel={t("common.create")}
    >
      <TextField name="name" label={t("tenants.name")} />
      <TextField name="adminName" label={t("tenants.adminName")} required={false} />
      <TextField name="adminEmail" label={t("tenants.adminEmail")} type="email" />
      <TextField name="adminPassword" label={t("tenants.adminPassword")} type="password" />
    </CrudDialog>
  );
}

/** Mandant bearbeiten (Instanz-Admin): Name, Kontakt-E-Mail für Briefe, Anschrift, Telefon. Trigger ist der Name. */
export async function TenantEditDialog({
  tenant,
}: {
  tenant: { id: string; name: string; email: string | null; address: string | null; phone: string | null };
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="link" className="h-auto p-0 font-medium text-foreground">
          {tenant.name}
        </Button>
      }
      title={t("tenants.edit")}
      action={updateTenant}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={tenant.id} />
      <TextField name="name" label={t("tenants.name")} defaultValue={tenant.name} />
      <TextField name="email" label={t("settings.tenantEmail")} type="email" required={false} defaultValue={tenant.email ?? ""} />
      {/* einzeilig wie unter Einstellungen › Allgemein: „Straße 1, 12345 Ort“ (senderLines trennt am Komma) */}
      <TextField name="address" label={t("settings.tenantAddress")} required={false} defaultValue={tenant.address ?? ""} />
      <TextField name="phone" label={t("settings.tenantPhone")} type="tel" required={false} defaultValue={tenant.phone ?? ""} />
      <p className="text-xs text-muted-foreground">{t("settings.tenantAddressHint")}</p>
    </CrudDialog>
  );
}
