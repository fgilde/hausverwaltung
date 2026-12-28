"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { TextField, SelectField } from "@/components/form-fields";

type Opt = { value: string; label: string };

/** Felder einer Mietanpassung: Indexwerte nur bei Indexmiete, Warnung bei freier Anpassung von Wohnraum (#306). */
export function AdjustmentFields({
  types, residential, labels,
}: {
  types: Opt[];
  residential: boolean;
  labels: { type: string; effectiveDate: string; newRent: string; indexBase: string; indexNew: string; freeResidential: string };
}) {
  const [type, setType] = useState(types[0]?.value ?? "STAFFEL");
  return (
    <>
      <div onChange={(e) => { const el = e.target as unknown as HTMLSelectElement; if (el.name === "type") setType(el.value); }}>
        <SelectField name="type" label={labels.type} options={types} defaultValue={type} />
      </div>
      {type === "FREI" && residential && (
        <p role="alert" className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300" data-testid="free-residential-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {labels.freeResidential}
        </p>
      )}
      <TextField name="effectiveDate" label={labels.effectiveDate} type="date" />
      <TextField name="newRentCold" label={labels.newRent} type="number" step="0.01" />
      {type === "INDEX" && (
        <div className="grid grid-cols-2 gap-4">
          <TextField name="indexBase" label={labels.indexBase} type="number" step="0.01" required={false} />
          <TextField name="indexNew" label={labels.indexNew} type="number" step="0.01" required={false} />
        </div>
      )}
    </>
  );
}
