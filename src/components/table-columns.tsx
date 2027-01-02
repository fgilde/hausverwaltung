"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Columns3, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColumnsCtx, type ColumnsContext } from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { columnVisible, setColumn, withTablePrefs, type ColumnPrefs, type TableColumns } from "@/lib/table-columns";
import { saveTableColumns } from "@/server/actions/table-columns";

// Spaltenauswahl für alle Tabellen: Köpfe und Zellen mit `col` blenden sich selbst aus (ui/table). Die Auswahl
// gilt je Benutzer und Tabelle und steht im Layout bereit, damit schon die erste Ausgabe stimmt.

const PrefsCtx = createContext<{ all: TableColumns; save: (table: string, prefs: ColumnPrefs) => void } | null>(null);

export function TableColumnsProvider({ value, children }: { value: TableColumns; children: ReactNode }) {
  const t = useTranslations("common");
  const [all, setAll] = useState(value);
  const save = useCallback(
    (table: string, prefs: ColumnPrefs) => {
      setAll((a) => withTablePrefs(a, table, prefs));
      saveTableColumns(table, prefs).catch(() => toast.error(t("actionFailed")));
    },
    [t],
  );
  const ctx = useMemo(() => ({ all, save }), [all, save]);
  return <PrefsCtx.Provider value={ctx}>{children}</PrefsCtx.Provider>;
}

const NO_PREFS: ColumnPrefs = {};

/** Sichtbarkeit und Auswahlknopf einer Tabelle; ohne `name` bleibt alles fest. */
export function useTableColumns(name: string | undefined, off: readonly string[] = []) {
  const store = useContext(PrefsCtx);
  const prefs = (name && store?.all[name]) || NO_PREFS;
  const labels = useRef(new Map<string, string>());
  // als Text, weil `off` je Ausgabe ein neues Array ist
  const offKey = off.join(" ");
  const ctx = useMemo<ColumnsContext | null>(() => {
    if (!name) return null;
    const hidden = offKey ? offKey.split(" ") : [];
    return {
      visible: (col) => columnVisible(prefs, hidden, col),
      register: (col, label) => {
        labels.current.set(col, label);
        return () => void labels.current.delete(col);
      },
    };
  }, [name, prefs, offKey]);

  const picker = name && store ? <Picker prefs={prefs} off={off} labels={labels} save={(p) => store.save(name, p)} /> : null;
  return { ctx, picker };
}

function Picker({
  prefs,
  off,
  labels,
  save,
}: {
  prefs: ColumnPrefs;
  off: readonly string[];
  labels: React.RefObject<Map<string, string>>;
  save: (prefs: ColumnPrefs) => void;
}) {
  const t = useTranslations("common");
  // Spalten der Tabelle erst beim Öffnen lesen: die Köpfe melden sich nach dem Aufbau der Seite an
  const [cols, setCols] = useState<[string, string][]>([]);
  return (
    <DropdownMenu onOpenChange={(open) => open && setCols([...labels.current])}>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label={t("columns")} title={t("columns")} data-testid="column-picker" />}>
        <Columns3 className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        {cols.map(([col, label]) => (
          <DropdownMenuCheckboxItem
            key={col}
            checked={columnVisible(prefs, off, col)}
            onCheckedChange={(on) => save(setColumn(prefs, off, col, !!on))}
            closeOnClick={false}
            data-testid={`col-${col}`}
          >
            {label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!Object.keys(prefs).length} onClick={() => save({})} closeOnClick={false} data-testid="col-reset">
          <RotateCcw className="size-4" />
          {t("columnsReset")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Spaltenauswahl für Tabellen ohne DataTable: TableHead und TableCell bekommen `col`. */
export function ColumnTable({ name, off, children }: { name: string; off?: string[]; children: ReactNode }) {
  const { ctx, picker } = useTableColumns(name, off);
  return (
    <ColumnsCtx.Provider value={ctx}>
      <div className="flex justify-end border-b p-2">{picker}</div>
      {children}
    </ColumnsCtx.Provider>
  );
}
