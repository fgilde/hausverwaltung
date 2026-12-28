"use client";

import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { CrudDialog } from "@/components/crud-dialog";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { intlLocale, money } from "@/lib/format";
import { expandObligationBatch, obligationTypes } from "@/lib/weg-obligation";
import { createWegObligations } from "@/server/actions/weg-obligations";

type Option = { value: string; label: string };
type OwnerOption = Option & { existing: string[] };

export function WegObligationBatch({ propertyId, months, owners, dateLocale, currency }: {
  propertyId: string;
  months: Option[];
  owners: OwnerOption[];
  dateLocale: string;
  currency: string;
}) {
  const t = useTranslations("weg.obligations");
  return (
    <CrudDialog title={t("batch")} action={createWegObligations}
      trigger={<Button size="sm" variant="outline"><CalendarPlus className="size-4" />{t("batch")}</Button>}
      submitLabel={t("createBatch")}>
      <input type="hidden" name="propertyId" value={propertyId} />
      <BatchFields months={months} owners={owners} dateLocale={dateLocale} currency={currency} />
    </CrudDialog>
  );
}

function BatchFields({ months, owners, dateLocale, currency }: { months: Option[]; owners: OwnerOption[]; dateLocale: string; currency: string }) {
  const t = useTranslations("weg.obligations");
  const locale = useLocale();
  const [fields, setFields] = useState<Record<string, FormDataEntryValue>>({});
  const owner = owners.find(({ value }) => value === fields.ownerId);
  const existing = new Set(owner?.existing);
  const rows = owner ? expandObligationBatch(fields)?.map((row) => {
    const month = row.period.toISOString().slice(0, 7);
    const key = `${month}:${row.type}`;
    return { ...row, month, key, skip: existing.has(key) };
  }) : undefined;
  const skipped = rows?.filter((row) => row.skip).length ?? 0;
  const dueFormat = new Intl.DateTimeFormat(intlLocale(dateLocale === "iso" ? locale : dateLocale), { timeZone: "UTC" });

  return (
    <div className="space-y-4" onChange={(event) => {
      const form = event.currentTarget.closest("form");
      if (form) setFields(Object.fromEntries(new FormData(form)));
    }}>
      <SelectField name="ownerId" label={t("unitOwner")}
        options={[{ value: "", label: t("selectOwner") }, ...owners]}
        defaultValue={owners.length === 1 ? owners[0].value : ""} />
      <div className="grid grid-cols-2 gap-3">
        <SelectField ordered name="firstMonth" label={t("firstMonth")} options={months} />
        <SelectField ordered name="lastMonth" label={t("lastMonth")} options={months} defaultValue={months.at(-1)?.value} />
      </div>
      <p className="text-xs text-muted-foreground">{t("batchHint")}</p>
      {obligationTypes.map((type) => (
        <div className="grid grid-cols-2 gap-3" key={type}>
          <TextField name={type} label={t("monthlyAmount", { type: t(type) })} type="number" step="0.01" required={false} />
          <TextField name={`${type}Day`} label={t("dueDay", { type: t(type) })} type="number" step="1" required={false} />
        </div>
      ))}
      {rows && (
        <div className="space-y-2">
          <div>
            <p className="text-sm font-medium">{t("batchPreview")}</p>
            <p className="text-xs text-muted-foreground">{t("previewCount", { created: rows.length - skipped, skipped })}</p>
          </div>
          <div className="max-h-56 overflow-auto rounded-md border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>{t("month")}</TableHead>
                <TableHead>{t("dueDate")}</TableHead>
                <TableHead>{t("amount")}</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rows.map(({ type, month, key, skip, amount, dueDate }) => (
                  <TableRow key={key}>
                    <TableCell>{months.find(({ value }) => value === month)?.label}<br />{t(type)}</TableCell>
                    <TableCell>{skip ? "—" : dateLocale === "iso" ? dueDate.toISOString().slice(0, 10) : dueFormat.format(dueDate)}</TableCell>
                    <TableCell>{skip ? t("alreadyRecorded") : money(amount, locale, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
