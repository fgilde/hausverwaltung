"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";

/** Tabellenzeile zum Aufklappen: `label` und `cells` = Kopfzeile, `children` = Zeilen darunter. */
export function ExpandRow({ label, cells, children, testId }: { label: React.ReactNode; cells?: React.ReactNode; children: React.ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TableRow data-testid={testId}>
        <TableCell>
          <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronRight className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
            {label}
          </button>
        </TableCell>
        {cells}
      </TableRow>
      {open && children}
    </>
  );
}
