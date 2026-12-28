"use client";

import { useRef, useState, useTransition, type KeyboardEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Mehrfachauswahl in Listen (#330): Shift-Klick wählt den Bereich, Strg+A alle sichtbaren Zeilen,
 * Entf löscht nach Rückfrage. Die Kästchen sind normale Formularfelder `name` in den Zeilen.
 */
export function RowSelection({
  name,
  deleteAction,
  children,
}: {
  name: string;
  /** bekommt die gewählten IDs als mehrfaches Feld `id` */
  deleteAction?: (fd: FormData) => Promise<void>;
  children: React.ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<number | null>(null);
  const [count, setCount] = useState(0);
  const [ask, setAsk] = useState(false);
  const [pending, start] = useTransition();

  // nur sichtbare Zeilen: ausgefilterte DataRows hängen nicht im DOM
  const boxes = () => [...(ref.current?.querySelectorAll<HTMLInputElement>(`tbody input[type=checkbox][name="${name}"]`) ?? [])];
  const sync = () => {
    const all = boxes();
    const n = all.filter((b) => b.checked).length;
    setCount(n);
    const head = ref.current?.querySelector<HTMLInputElement>("[data-select-all]");
    if (head) {
      head.checked = n > 0 && n === all.length;
      head.indeterminate = n > 0 && n < all.length;
    }
  };
  const setAll = (on: boolean) => {
    for (const b of boxes()) b.checked = on;
    sync();
  };

  function onClick(e: MouseEvent<HTMLDivElement>) {
    const el = e.target as HTMLInputElement;
    if (el.matches?.("[data-select-all]")) return setAll(el.checked);
    if (!el.matches?.(`input[type=checkbox][name="${name}"]`)) return;
    const all = boxes();
    const i = all.indexOf(el);
    if (e.shiftKey && last.current !== null && i >= 0) {
      const [a, b] = [Math.min(last.current, i), Math.max(last.current, i)];
      for (const box of all.slice(a, b + 1)) box.checked = el.checked;
    }
    last.current = i;
    sync();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const el = e.target as HTMLElement;
    if (el.closest("input:not([type=checkbox]), textarea, select, [contenteditable=true], [role=dialog], [role=alertdialog]")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setAll(true);
    } else if ((e.key === "Delete" || e.key === "Backspace") && deleteAction && boxes().some((b) => b.checked)) {
      e.preventDefault();
      setAsk(true);
    } else if (e.key === "Escape" && count > 0) {
      setAll(false);
    }
  }

  function remove() {
    const fd = new FormData();
    for (const b of boxes()) if (b.checked) fd.append("id", b.value);
    start(async () => {
      try {
        await deleteAction!(fd);
        setAsk(false);
        setCount(0);
        toast.success(t("common.deleted"));
        router.refresh();
      } catch {
        toast.error(t("common.deleteFailed"));
      }
    });
  }

  return (
    <div ref={ref} tabIndex={-1} className="outline-none" onClick={onClick} onKeyDown={onKeyDown} data-selection="">
      {children}
      {count > 0 && deleteAction && (
        <div className="flex items-center justify-end gap-2 border-t px-3 py-2 text-sm" data-testid="selection-bar">
          <span className="text-muted-foreground">{t("table.selected", { count })}</span>
          <Button size="sm" variant="outline" type="button" onClick={() => setAsk(true)} data-testid="selection-delete">
            <Trash2 className="size-4" />
            {t("common.delete")}
          </Button>
        </div>
      )}
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("table.deleteSelected", { count })}</AlertDialogTitle>
            <AlertDialogDescription>{t("common.deleteDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction type="button" onClick={remove} disabled={pending} className="bg-destructive text-white hover:bg-destructive/90" data-testid="selection-confirm">
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Kästchen im Tabellenkopf: alle sichtbaren Zeilen an/aus. */
export function SelectAllBox() {
  const t = useTranslations("table");
  return <input type="checkbox" className="size-4" data-select-all="" aria-label={t("selectAll")} title={t("selectAll")} />;
}
