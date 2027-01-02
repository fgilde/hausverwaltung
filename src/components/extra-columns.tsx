import { SortHead } from "@/components/data-table";
import { TableCell } from "@/components/ui/table";
import type { SortValue } from "@/lib/data-table";
import { date, decimal, money } from "@/lib/format";
import type { Currency } from "@/lib/currency";
import { componentPartsAt, recurringComponentAmountAt, rentColdAt, type RentComponentLike } from "@/lib/rent-components";

/** Zusätzliche Spalte: zuerst ausgeblendet, über die Spaltenauswahl einblendbar. */
export interface ExtraColumn<T> {
  col: string;
  label: string;
  kind: "text" | "number" | "money" | "date";
  value: (row: T) => string | number | Date | null | undefined;
}

/** Köpfe, Zellen und Sortierwerte zusätzlicher Spalten aus einer Beschreibung. */
export function extraColumns<T>(columns: ExtraColumn<T>[], fmt: { locale: string; currency: Currency; df: string }) {
  const right = (c: ExtraColumn<T>) => c.kind === "number" || c.kind === "money";
  const text = (c: ExtraColumn<T>, v: NonNullable<ReturnType<ExtraColumn<T>["value"]>>) =>
    c.kind === "money" ? money(Number(v), fmt.locale, fmt.currency) : c.kind === "number" ? decimal(Number(v), fmt.locale) : v instanceof Date ? date(v, fmt.df) : String(v);
  return {
    off: columns.map((c) => c.col),
    heads: columns.map((c) => (
      <SortHead key={c.col} col={c.col} firstDir={c.kind === "text" ? "asc" : "desc"} className={right(c) ? "text-right" : undefined}>
        {c.label}
      </SortHead>
    )),
    cells: (row: T) =>
      columns.map((c) => {
        const v = c.value(row);
        return (
          <TableCell key={c.col} col={c.col} className={right(c) ? "text-right tabular-nums" : c.kind === "text" ? "max-w-72 min-w-24 whitespace-pre-line text-muted-foreground" : undefined}>
            {v == null || v === "" ? <span className="text-muted-foreground">–</span> : text(c, v)}
          </TableCell>
        );
      }),
    sort: (row: T): Record<string, SortValue> =>
      Object.fromEntries(columns.map((c) => {
        const v = c.value(row);
        return [c.col, v instanceof Date ? v.getTime() : v || v === 0 ? v : null];
      })),
  };
}

interface LeaseLike {
  startDate: Date;
  rentCold: unknown;
  adjustments: Parameters<typeof rentColdAt>[1];
  components: RentComponentLike[];
}

/** Vorauszahlungen, Stellplatz, Warmmiete und Mietbeginn des laufenden Vertrags einer Einheit. */
export function leaseColumns<T>(t: (key: string) => string, now: Date, leaseOf: (row: T) => LeaseLike | undefined): ExtraColumn<T>[] {
  return [
    ...(["nk", "hk", "parking", "other"] as const).map((k): ExtraColumn<T> => ({
      col: k, label: t(`extraColumns.${k}`), kind: "money",
      value: (row) => {
        const l = leaseOf(row);
        return l && componentPartsAt(l.components, now)[k];
      },
    })),
    {
      col: "warm", label: t("leases.warmRent"), kind: "money",
      value: (row) => {
        const l = leaseOf(row);
        return l && rentColdAt(l.rentCold, l.adjustments, now) + recurringComponentAmountAt(l.components, now);
      },
    },
    { col: "start", label: t("extraColumns.start"), kind: "date", value: (row) => leaseOf(row)?.startDate },
  ];
}

/** Benutzerdefinierte Felder als Zusatzspalten. */
export function customColumns<T extends { custom: unknown }>(defs: { key: string; label: string }[]): ExtraColumn<T>[] {
  return defs.map((d) => ({ col: `x_${d.key}`, label: d.label, kind: "text", value: (row) => (row.custom as Record<string, string> | null)?.[d.key] }));
}
