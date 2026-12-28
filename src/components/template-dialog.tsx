import { Plus, Pencil } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { RichTextEditor } from "@/components/rich-text-editor";
import { templateHtml } from "@/lib/mail-html";
import { createTemplate, updateTemplate } from "@/server/actions/templates";

const CATS = ["ANSCHREIBEN", "ABRECHNUNG", "MAHNUNG", "VERTRAG", "PROTOKOLL", "SONSTIGES"];

type TemplateData = {
  id: string;
  category: string;
  name: string;
  subject: string | null;
  body: string;
};

export async function TemplateDialog({ template }: { template?: TemplateData }) {
  const t = await getTranslations();
  const edit = !!template;
  const catOpts = await getTranslations("templateCategory").then((tt) =>
    CATS.map((k) => ({ value: k, label: tt(k) })),
  );
  return (
    <CrudDialog
      trigger={
        edit ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")} data-row-edit="">
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm">
            <Plus className="size-4" />
            {t("templates.new")}
          </Button>
        )
      }
      title={edit ? t("templates.edit") : t("templates.new")}
      action={edit ? updateTemplate : createTemplate}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit && <input type="hidden" name="id" value={template!.id} />}
      <div className="grid grid-cols-2 gap-4">
        <SelectField name="category" label={t("templates.category")} defaultValue={template?.category ?? "ANSCHREIBEN"} options={catOpts} />
        <TextField name="name" label={t("fields.name")} defaultValue={template?.name} />
      </div>
      <TextField name="subject" label={t("templates.subject")} required={false} defaultValue={template?.subject ?? undefined} />
      {/* Formatierung wie im Mail-/Brief-Editor (#98) */}
      <div className="space-y-2">
        <label htmlFor="tplBody" className="text-sm font-medium">{t("templates.body")}</label>
        <RichTextEditor id="tplBody" name="body" initialHtml={template ? templateHtml(template.body) : ""} />
        <p className="text-xs text-muted-foreground">{t("templates.bodyHint")}</p>
      </div>
    </CrudDialog>
  );
}
