"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Ban, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { waiveCharges } from "@/server/actions/finances";

export type WaiveItem = { id: string; label: string; open: number; amount: string; checked: boolean };

/** Offene Reste auswählen und mit Notiz als „nicht verfolgt“ abschließen. */
export function WaiveDialog({ items, label, icon, testId, total }: {
  items: WaiveItem[]; label: string; /** nur Symbol, z. B. in Tabellenzeilen */ icon?: boolean; testId: string; /** Summe der Auswahl formatieren */ total: { locale: string; currency: string };
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const preset = () => new Set(items.filter((i) => i.checked).map((i) => i.id));
  const [chosen, setChosen] = useState(preset);
  const [note, setNote] = useState("");
  const list = items.filter((i) => chosen.has(i.id));
  const sum = new Intl.NumberFormat(total.locale, { style: "currency", currency: total.currency }).format(list.reduce((s, i) => s + i.open, 0));
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    for (const i of list) fd.append("id", i.id);
    fd.set("note", note);
    start(async () => {
      const r = await waiveCharges(fd);
      if (r.error) {
        toast.error(r.error);
        return;
      }
      toast.success(t("finances.waiveDone", { count: r.count ?? 0 }));
      setOpen(false);
      router.refresh();
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setChosen(preset());
          setNote("");
        }
      }}
    >
      <DialogTrigger
        render={
          icon ? (
            <Button variant="ghost" size="icon" aria-label={label} title={label} data-testid={testId}><Ban className="size-4" /></Button>
          ) : (
            <Button variant="outline" size="sm" data-testid={testId}>{label}</Button>
          )
        }
      />
      <DialogContent>
        <form onSubmit={save} className="grid min-w-0 gap-4" data-testid="waive-form">
          <DialogHeader><DialogTitle>{t("finances.waive")}</DialogTitle></DialogHeader>
          <div className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
            {items.length > 1 && (
              <label className="flex items-center gap-3 bg-muted/40 px-3 py-2 text-sm font-medium">
                <input
                  type="checkbox" className="size-4" checked={list.length === items.length} data-testid="waive-all"
                  onChange={() => setChosen(list.length === items.length ? new Set() : new Set(items.map((i) => i.id)))}
                />
                {t("finances.waiveAll")}
              </label>
            )}
            {items.map((i) => (
              <label key={i.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <input type="checkbox" className="size-4 shrink-0" checked={chosen.has(i.id)} onChange={() => toggle(i.id)} data-testid={`waive-${i.id}`} />
                <span className="min-w-0 flex-1">{i.label}</span>
                <span className="whitespace-nowrap tabular-nums">{i.amount}</span>
              </label>
            ))}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="waive-note">{t("review.note")}</Label>
            <Input id="waive-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} data-testid="waive-note" />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || !list.length} data-testid="waive-save">{t("finances.waiveSave", { amount: sum })}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Abgeschlossenen Rest wieder als offen führen. */
export function ResumeButton({ id }: { id: string }) {
  const t = useTranslations("finances");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost" size="icon" disabled={pending} aria-label={t("waiveResume")} title={t("waiveResume")} data-testid={`resume-${id}`}
      onClick={() => {
        const fd = new FormData();
        fd.set("id", id);
        fd.set("resume", "1");
        start(async () => {
          const r = await waiveCharges(fd);
          if (r.error) toast.error(r.error);
          else router.refresh();
        });
      }}
    >
      <Undo2 className="size-4" />
    </Button>
  );
}
