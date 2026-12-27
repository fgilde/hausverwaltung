"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Überweisungsträger: Empfänger, IBAN, Betrag, Verwendungszweck (zum Kopieren) und QR-Code (GiroCode). */
export function InvoiceQr({ svg, title, slip }: { svg: string; title: string; slip: { label: string; value: string; mono?: boolean }[] }) {
  const t = useTranslations("invoices");
  const [copied, setCopied] = useState("");
  const copy = (k: string, v: string) => {
    void navigator.clipboard?.writeText(v).then(() => setCopied(k));
  };
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="icon" className="size-8" title={t("slip")} aria-label={t("slip")} data-testid="inv-qr" />}>
        <QrCode className="size-4" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <dl className="divide-y rounded-lg border text-sm" data-testid="inv-slip">
            {slip.filter((x) => x.value).map((x) => (
              <div key={x.label} className="flex items-center gap-2 px-3 py-2">
                <dt className="w-32 shrink-0 text-xs text-muted-foreground">{x.label}</dt>
                <dd className={x.mono ? "min-w-0 flex-1 break-all font-mono" : "min-w-0 flex-1 break-words font-medium"}>{x.value}</dd>
                <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" title={t("copy")} aria-label={t("copy")} onClick={() => copy(x.label, x.value)}>
                  {copied === x.label ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            ))}
          </dl>
          <div className="space-y-2 text-center">
            <div className="rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
            <p className="text-xs text-muted-foreground">{t("qrHint")}</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
